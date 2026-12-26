import { isPro, PLANS } from "../functions/src/schema/plans.js";
import { monthKeyFor } from "../functions/src/usage/counters.js";
import { project } from "./firestore.js";

const model = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const defaultLimit = PLANS.free.limits.aiRequestsPerMonth;
const maxChars = 24000;
// JSON can escape each UTF-16 unit as six ASCII bytes.
const maxBytes = 6 * maxChars + 256;
const reply = (status, body) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const failure = (status, code, error, limit) => reply(status, { error, code: "functions/" + code, limit });

async function readPrompt(request) {
  if (!request.body || Number(request.headers.get("Content-Length")) > maxBytes) return null;
  const bytes = new Uint8Array(maxBytes);
  let offset = 0;
  for await (const chunk of request.body) {
    if (offset + chunk.length > maxBytes) return null;
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const body = JSON.parse(new TextDecoder().decode(bytes.subarray(0, offset)));
  if (body?.consent !== true || Object.keys(body).length !== 2) return null;
  const prompt = body.prompt;
  return typeof prompt === "string" && prompt.trim() && prompt.length <= maxChars ? prompt : null;
}

async function monthlyLimit(uid, token, send) {
  const base = "https://firestore.googleapis.com/v1/projects/" + project + "/databases/(default)/documents/";
  async function fields(path) {
    const response = await send(base + path, {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404) return {};
    if (!response.ok) throw new Error("Plan unavailable");
    return (await response.json()).fields ?? {};
  }
  const [billing, free] = await Promise.all([
    fields("billing/" + encodeURIComponent(uid)), fields("planLimits/free"),
  ]);
  if (isPro({
    planId: billing.planId?.stringValue,
    grantedProUntil: { toMillis: () => Date.parse(billing.grantedProUntil?.timestampValue) },
  })) return null;
  const configured = free.limits?.mapValue?.fields?.aiRequestsPerMonth;
  const cap = Number(configured?.integerValue ?? configured?.doubleValue);
  return free.enforced?.booleanValue === true && Number.isSafeInteger(cap) && cap >= 0 ? cap : defaultLimit;
}

// The router verifies the Firebase token before providing its subject. Neither
// account identity nor consent is inferred from the prompt.
export async function askAssistant(request, env, uid, token, send = fetch) {
  if (request.method !== "POST") return failure(405, "invalid-argument", "POST required.");
  if (!uid || !token || uid.includes("/") || uid === "." || uid === "..")
    return failure(401, "unauthenticated", "Sign in to use the assistant.");
  const prompt = await readPrompt(request).catch(() => null);
  if (!prompt) return failure(400, "invalid-argument", "A valid prompt and explicit consent are required.");
  if (!env.AI || !env.AI_METER)
    return failure(503, "failed-precondition", "The assistant is not configured.");

  try {
    const cap = await monthlyLimit(uid, token, send).catch(() => defaultLimit);
    const meter = env.AI_METER.getByName(uid);
    const response = await meter.fetch("https://meter.internal/", {
      method: "POST", body: JSON.stringify({ cap }),
    });
    if (response.status === 429) {
      const { monthly } = await response.json();
      if (monthly) return failure(429, "resource-exhausted",
        "You've reached your monthly assistant limit.", "aiRequestsPerMonth");
      return failure(429, "resource-exhausted", "You've reached the hourly assistant limit.");
    }
    if (response.status !== 204) throw new Error("Meter unavailable");
    const result = await env.AI.run(model, {
      messages: [{ role: "user", content: prompt }],
      temperature: 0.2,
      max_tokens: 1536,
    });
    if (typeof result?.response === "string" && result.response.trim())
      return reply(200, { text: result.response });
  } catch {
    // Neither prompts nor upstream error details belong in logs or responses.
  }
  return failure(503, "unavailable", "The assistant is temporarily unavailable.");
}

// One SQLite row per account. Only usage counters and the latest 30 timestamps
// are stored. Charge an attempt before inference, including on upstream failure.
export class AssistantMeter {
  constructor(state) {
    this.storage = state.storage;
    this.sql = state.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS meter (id INTEGER PRIMARY KEY, month TEXT, used INTEGER, recent TEXT)");
  }

  async fetch(request) {
    if (request.method === "DELETE" && new URL(request.url).pathname === "/erase") {
      this.sql.exec("DELETE FROM meter");
      return new Response(null, { status: 204 });
    }
    const { cap } = await request.json();
    if (cap !== null && (!Number.isSafeInteger(cap) || cap < 0)) return new Response(null, { status: 400 });
    return this.storage.transactionSync(() => {
      const now = Date.now();
      const month = monthKeyFor(new Date(now));
      const row = this.sql.exec("SELECT month, used, recent FROM meter WHERE id = 1").toArray()[0];
      const used = row?.month === month ? row.used : 0;
      if (cap !== null && used >= cap) return reply(429, { monthly: true });
      const recent = JSON.parse(row?.recent ?? "[]").filter(time => time > now - 3600000);
      if (recent.length >= 30) return reply(429, { monthly: false });
      recent.push(now);
      this.sql.exec("INSERT OR REPLACE INTO meter (id, month, used, recent) VALUES (1, ?, ?, ?)",
        month, used + 1, JSON.stringify(recent));
      return new Response(null, { status: 204 });
    });
  }
}

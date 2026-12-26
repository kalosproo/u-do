import { scrubReport } from "./errorsScrub.js";

const HOUR = 3_600_000;
const RETENTION = 30 * 24 * HOUR;
const MAX_BYTES = 24 * 1024;
const reply = (status, body) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function readReport(request) {
  if (!request.body || Number(request.headers.get("Content-Length")) > MAX_BYTES) return null;
  const bytes = new Uint8Array(MAX_BYTES);
  let size = 0;
  for await (const chunk of request.body) {
    if (size + chunk.length > MAX_BYTES) return null;
    bytes.set(chunk, size);
    size += chunk.length;
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
}

async function digest(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes, 0, 16), b => b.toString(16).padStart(2, "0")).join("");
}

export async function reportError(request, env, uid) {
  if (!uid) return reply(401, { ok: false });
  if (request.method !== "POST") return reply(405, { ok: false });
  const entry = scrubReport(await readReport(request).catch(() => null), uid);
  if (!entry) return reply(400, { ok: false });
  const frame = entry.stack.split("\n").find(line => /\bat\b|@/.test(line))?.trim() || "";
  const fingerprint = await digest(JSON.stringify([entry.message, frame]));
  const account = await digest(uid);
  return env.ERROR_STORE.getByName("errors").fetch("https://errors.internal/report", {
    method: "POST", body: JSON.stringify({ entry, fingerprint, account }),
  });
}

// Money that needs a person to look at it. Shows in the admin site under Errors.
export async function logServer(env, source, message) {
  const entry = { message, stack: "", source, route: "/", userAgent: "" };
  await env.ERROR_STORE?.getByName("errors").fetch("https://errors.internal/report", {
    method: "POST", body: JSON.stringify({ entry, fingerprint: await digest(source + message), account: "server" }),
  }).catch(() => {});
}

export async function listErrors(env) {
  return env.ERROR_STORE.getByName("errors").fetch("https://errors.internal/list");
}

export class ErrorStore {
  constructor(state) {
    this.storage = state.storage;
    this.sql = state.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS quota (account TEXT PRIMARY KEY, expires INTEGER, n INTEGER) WITHOUT ROWID");
    this.sql.exec(`CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY, payload TEXT, firstSeenAt INTEGER, createdAt INTEGER, count INTEGER)`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS recent ON reports(createdAt)");
  }

  async fetch(request) {
    if (request.method === "GET") {
      const rows = this.sql.exec(
        "SELECT * FROM reports WHERE createdAt > ? ORDER BY createdAt DESC, rowid DESC LIMIT 100",
        Date.now() - RETENTION,
      ).toArray();
      return reply(200, { errors: rows.map(({ payload, ...row }) => ({ ...JSON.parse(payload), ...row })) });
    }
    const { account, fingerprint, entry } = await request.json();
    const now = Date.now();
    const id = fingerprint + "_" + new Date(now).toISOString().slice(0, 10);
    const allowed = this.storage.transactionSync(() => {
      const quota = this.sql.exec("SELECT * FROM quota WHERE account = ? AND expires > ?", account, now).toArray()[0];
      if (quota?.n >= 20) return false;
      this.sql.exec("INSERT OR REPLACE INTO quota VALUES (?, ?, ?)", account, quota?.expires ?? now + HOUR, (quota?.n ?? 0) + 1);
      this.sql.exec(`INSERT INTO reports VALUES (?, ?, ?, ?, 1)
        ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, createdAt=excluded.createdAt, count=count+1`,
        id, JSON.stringify({ ...entry, fingerprint, severity: "error" }), now, now);
      // Bound stored history even during a burst of unique reports.
      this.sql.exec("DELETE FROM reports WHERE rowid = (SELECT rowid FROM reports ORDER BY createdAt DESC, rowid DESC LIMIT 1 OFFSET 500)");
      return true;
    });
    if (!allowed) return reply(429, { ok: false, limited: true });
    if (await this.storage.getAlarm() === null) await this.storage.setAlarm(now + HOUR);
    return reply(200, { ok: true });
  }

  async alarm() {
    const now = Date.now();
    this.sql.exec("DELETE FROM quota WHERE expires <= ?", now);
    this.sql.exec("DELETE FROM reports WHERE createdAt <= ?", now - RETENTION);
    if (this.sql.exec("SELECT 1 FROM reports LIMIT 1").toArray().length)
      await this.storage.setAlarm(now + HOUR);
  }
}

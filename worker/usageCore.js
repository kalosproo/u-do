import { monthKeyFor, monthRange } from "../functions/src/usage/counters.js";
import { project } from "./firestore.js";

const root = "projects/" + project + "/databases/(default)/documents";
const documents = "https://firestore.googleapis.com/v1/" + root;
const lookup = "https://identitytoolkit.googleapis.com/v1/projects/" + project + "/accounts:lookup";
const reply = (status, body) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const post = body => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const string = stringValue => ({ stringValue });
const nil = { nullValue: null };
const stamp = fieldPath => ({ fieldPath, setToServerValue: "REQUEST_TIME" });
const filter = (fieldPath, op, value) => ({ fieldFilter: { field: { fieldPath }, op, value } });

async function read(response, optional = false) {
  if (optional && response.status === 404) return null;
  if (!response.ok) throw new Error("Usage data unavailable");
  return response.json();
}

export async function refreshUsage(request, claims, send, welcome = () => {}) {
  if (request.method !== "POST") return reply(405, { error: "POST required." });
  const uid = claims?.sub;
  if (!uid || typeof uid !== "string" || uid.includes("/") || uid === "." || uid === "..")
    return reply(401, { error: "Sign in required." });

  const key = encodeURIComponent(uid);
  const month = monthKeyFor();
  const { from, to } = monthRange(month);
  const monthly = { compositeFilter: { op: "AND", filters: [
    filter("date", "GREATER_THAN_OR_EQUAL", string(from)), filter("date", "LESS_THAN_OR_EQUAL", string(to)),
  ] } };
  async function count(collectionId, where) {
    const parent = collectionId === "friends" ? "profiles" : "users";
    const result = await read(await send(documents + "/" + parent + "/" + key + ":runAggregationQuery", post({
      structuredAggregationQuery: {
        structuredQuery: { from: [{ collectionId }], where },
        aggregations: [{ alias: "total", count: {} }],
      },
    })));
    const value = result.find(row => row.result)?.result?.aggregateFields?.total?.integerValue;
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error("Missing count");
    return Number(value);
  }

  try {
    const previous = await read(await send(documents + "/usageCounters/" + key), true);
    const last = Date.parse(previous?.fields?.lastActiveAt?.timestampValue);
    if (Date.now() - last < 15 * 60000 && previous?.fields?.monthKey?.stringValue === month)
      return reply(200, { ok: true, skipped: true });

    const users = await read(await send(lookup, post({ localId: [uid] })));
    const account = users.users?.find(user => user.localId === uid);
    if (!account || account.disabled || Number(account.validSince) > claims.auth_time)
      return reply(403, { error: "Sign in again." });

    const [billing, tasks, done, habits, financeEntriesPerMonth, plannerEventsPerMonth, friends] = await Promise.all([
      send(documents + "/billing/" + key).then(r => read(r, true)),
      count("tasks"), count("tasks", filter("completed", "EQUAL", { booleanValue: true })),
      count("habits"), count("expenses", monthly), count("planner", monthly), count("friends"),
    ]);

    // One atomic commit. A simultaneous signup, admin edit or account deletion
    // must never be overwritten by the slower refresh.
    const writes = [];
    if (!billing) {
      const createdAt = new Date(Number(account.createdAt)).toISOString();
      writes.push({
        update: { name: root + "/billing/" + uid, fields: {
          uid: string(uid), email: account.email ? string(account.email) : nil,
          planId: string("free"), subscriptionStatus: nil, subscriptionId: nil, provider: nil,
          disabled: { booleanValue: false }, currentPeriodEnd: nil, grantedProUntil: nil,
          createdAt: { timestampValue: createdAt }, source: string("signup"),
        } },
        currentDocument: { exists: false }, updateTransforms: [stamp("updatedAt")],
      });
    }
    const counters = { tasksActive: Math.max(0, tasks - done), habits, financeEntriesPerMonth, plannerEventsPerMonth, friends };
    const fields = Object.fromEntries(Object.entries(counters).map(([name, value]) =>
      [name, { integerValue: String(value) }]));
    writes.push({
      update: { name: root + "/usageCounters/" + uid, fields: {
        uid: string(uid), monthKey: string(month), counters: { mapValue: { fields } },
      } },
      updateMask: { fieldPaths: ["uid", "monthKey", ...Object.keys(counters).map(name => "counters." + name)] },
      currentDocument: previous ? { updateTime: previous.updateTime } : { exists: false },
      updateTransforms: [stamp("lastActiveAt"), stamp("updatedAt")],
    });
    await read(await send(documents + ":commit", post({ writes })));
    // First visit of a new account. Whoever wrote the billing record is the only one to say hello.
    if (!billing && Date.now() - Number(account.createdAt) < 600000) await welcome(account);
    return reply(200, { ok: true });
  } catch {
    return reply(503, { error: "Usage sync unavailable." });
  }
}

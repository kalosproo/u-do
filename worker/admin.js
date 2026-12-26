import { googleFetch } from "./google.js";
import { project } from "./firestore.js";
import { PLANS, LIMIT_FIELDS, DEFAULT_USAGE } from "../functions/src/schema/plans.js";
import { monthKeyFor } from "../functions/src/usage/counters.js";

const root = "projects/" + project + "/databases/(default)/documents";
const fs = "https://firestore.googleapis.com/v1/" + root;
const auth = "https://identitytoolkit.googleapis.com/v1/projects/" + project + "/accounts:";
const roles = ["support", "admin", "owner"];
const routes = {
  listAdminUsers: 0, findAdminUser: 0, getAdminUserDetail: 0,
  setUserPlan: 1, setUserDisabled: 1,
  setAdminClaim: 2, backfillBilling: 2, seedPlanLimits: 2, updatePlans: 2,
};
class Refusal extends Error {}
function requireThat(valid, message, status = 400) {
  if (!valid) throw Object.assign(new Refusal(message), { status });
}
function checkUid(id) {
  requireThat(typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id), "Invalid account ID.");
  return id;
}

function fields(data) {
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, encode(value)]));
}
function encode(value) {
  if (value == null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  if (typeof value === "object") return { mapValue: { fields: fields(value) } };
  if (typeof value === "number") return { integerValue: String(value) };
  if (typeof value === "boolean") return { booleanValue: value };
  return { stringValue: value };
}
function decode(value) {
  if (value.mapValue) return unpack(value.mapValue);
  if (value.timestampValue) return Date.parse(value.timestampValue);
  if (value.integerValue != null) return Number(value.integerValue);
  return value.stringValue ?? value.booleanValue ?? value.doubleValue ?? null;
}
function unpack(doc) {
  return Object.fromEntries(Object.entries(doc?.fields || {}).map(([key, value]) => [key, decode(value)]));
}
function write(path, data, existing) {
  return {
    update: { name: root + "/" + path, fields: fields(data) },
    updateMask: { fieldPaths: Object.keys(data) },
    currentDocument: existing ? { updateTime: existing.updateTime } : { exists: false },
  };
}
function counters(usage) {
  const result = { ...DEFAULT_USAGE };
  for (const key of Object.keys(result)) {
    const count = usage.counters?.[key];
    if (Number.isSafeInteger(count)) result[key] = count;
  }
  const month = monthKeyFor();
  if (usage.monthKey !== month) result.financeEntriesPerMonth = result.plannerEventsPerMonth = 0;
  if (usage.aiMonthKey !== month) result.aiRequestsPerMonth = 0;
  return result;
}
function userRow(uid, billing, profile, usage) {
  return {
    uid, email: billing.email ?? null, displayName: profile.displayName ?? null, username: profile.username ?? null,
    planId: billing.planId === "pro" || billing.grantedProUntil > Date.now() ? "pro" : "free",
    subscriptionStatus: billing.subscriptionStatus ?? null, disabled: billing.disabled === true,
    createdAt: billing.createdAt ?? null, lastActiveAt: usage.lastActiveAt ?? null, usage: counters(usage),
  };
}

export async function handleAdmin(request, env, claims, send = googleFetch) {
  const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  try {
    const method = new URL(request.url).pathname.slice(1);
    const role = claims?.adminRole ?? "support";
    requireThat(request.method === "POST" && Object.hasOwn(routes, method), "Unknown operation.", 404);
    requireThat(claims?.admin === true && claims.firebase?.sign_in_second_factor === "totp" &&
      roles.indexOf(role) >= routes[method], "Insufficient admin access.", 403);
    const actor = checkUid(claims.sub);
    const input = await request.json().catch(() => null);
    requireThat(input && typeof input === "object" && !Array.isArray(input), "Expected a JSON object.");
    const requestId = crypto.randomUUID();
    async function call(url, body) {
      const res = await send(env, url, body ? { method: "POST", body: JSON.stringify(body) } : { method: "GET" });
      if (!res.ok) throw new Error("Provider request failed");
      return res.json();
    }
    const audit = (action, targetUid = null, metadata = {}, outcome = "success") =>
      write("adminAuditLogs/" + crypto.randomUUID(), {
        adminUid: actor, adminRole: role, adminEmail: claims.email ?? null,
        action, targetUid, metadata, outcome, requestId, createdAt: new Date(),
      });
    const commit = writes => call(fs + ":commit", { writes });
    async function batch(paths) {
      const map = new Map();
      if (!paths.length) return map;
      const rows = await call(fs + ":batchGet", { documents: paths.map(path => root + "/" + path) });
      for (const row of rows) {
        const name = row.found?.name || row.missing;
        if (!name?.startsWith(root + "/")) throw new Error();
        map.set(name.slice(root.length + 1), row.found ?? null);
      }
      if (paths.some(path => !map.has(path))) throw new Error();
      return map;
    }
    async function query(collectionId, options) {
      const rows = await call(fs + ":runQuery", { structuredQuery: { from: [{ collectionId }], ...options } });
      if (!rows.length || rows.some(row => !row.document && !row.readTime)) throw new Error();
      return rows.filter(row => row.document).map(row => row.document);
    }
    const newest = { field: { fieldPath: "createdAt" }, direction: "DESCENDING" };
    const byUid = uid => ({ fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: encode(uid) } });
    const lookup = async selector => (await call(auth + "lookup", selector)).users?.[0];

    if (method === "listAdminUsers") {
      const size = Math.min(50, Math.max(1, Number.parseInt(input.limit, 10) || 25));
      const cursor = input.cursor;
      if (cursor) requireThat(typeof cursor.time === "string" && Number.isFinite(Date.parse(cursor.time)), "Invalid pagination cursor.");
      const docs = await query("billing", {
        orderBy: [newest, { field: { fieldPath: "__name__" }, direction: "DESCENDING" }],
        startAt: cursor ? { before: false, values: [{ timestampValue: cursor.time },
          { referenceValue: root + "/billing/" + checkUid(cursor.uid) }] } : undefined,
        limit: size + 1,
      });
      const page = docs.slice(0, size);
      const ids = page.map(doc => checkUid(doc.name.split("/").pop()));
      const extra = await batch(ids.flatMap(id => ["profiles/" + id, "usageCounters/" + id]));
      const users = ids.map((id, index) => userRow(id, unpack(page[index]),
        unpack(extra.get("profiles/" + id)), unpack(extra.get("usageCounters/" + id))));
      const nextCursor = docs.length > size ? { time: page.at(-1).fields.createdAt.timestampValue, uid: ids.at(-1) } : null;
      return reply({ users, nextCursor });
    }

    if (method === "backfillBilling") {
      const params = new URLSearchParams({ maxResults: "50" });
      if (input.pageToken) params.set("nextPageToken", input.pageToken);
      const result = await call(auth + "batchGet?" + params);
      const users = result.users ?? [];
      const rows = await batch(users.flatMap(user => {
        const uid = checkUid(user.localId);
        return ["billing/" + uid, "usageCounters/" + uid];
      }));
      const writes = [];
      let created = 0;
      for (const user of users) {
        const uid = user.localId;
        if (!rows.get("billing/" + uid)) {
          writes.push(write("billing/" + uid, {
            uid, email: user.email || null, planId: "free", subscriptionStatus: null, subscriptionId: null,
            provider: null, disabled: user.disabled === true, currentPeriodEnd: null, grantedProUntil: null,
            createdAt: new Date(Number(user.createdAt) || Date.now()), updatedAt: new Date(), source: "backfill",
          }));
          created++;
        }
        if (!rows.get("usageCounters/" + uid)) writes.push(write("usageCounters/" + uid, {
          uid, counters: DEFAULT_USAGE, monthKey: monthKeyFor(), lastActiveAt: null, updatedAt: new Date(),
        }));
      }
      const stats = { scanned: users.length, created };
      await commit([...writes, audit("billing.backfill", null, stats)]);
      return reply({ ok: true, ...stats, nextPageToken: result.nextPageToken || null });
    }

    if (method === "seedPlanLimits" || method === "updatePlans") {
      const seed = method === "seedPlanLimits";
      const planIds = Object.keys(PLANS);
      const docs = await batch(planIds.map(id => "planLimits/" + id));
      const pro = unpack(docs.get("planLimits/pro"));
      const limits = { friends: null };
      if (!seed) {
        requireThat(input.priceMinor == null && !input.enforced && pro.priceMinor == null && !pro.razorpayPlanId,
          "Paid plans and limit enforcement are unavailable.", 409);
        for (const key of LIMIT_FIELDS) {
          const value = input.limits?.[key];
          requireThat(value === null || (Number.isSafeInteger(value) && value >= 0 && value <= 100000), "Invalid plan limit.");
          limits[key] = value;
        }
      }
      const writes = planIds.map(id => {
        const path = "planLimits/" + id;
        const doc = docs.get(path);
        const previous = unpack(doc);
        const defaults = Object.fromEntries(Object.entries(PLANS[id]).filter(([key]) => !(key in previous)));
        const data = { ...defaults, updatedAt: new Date() };
        if (seed) data.limits = { ...PLANS[id].limits, ...previous.limits, friends: null };
        else if (id === "free") Object.assign(data, { limits, enforced: false });
        else {
          const sellerKeys = ["legalName", "address", "phone", "email", "grievanceOfficer", "auditedOn", "gstin"];
          if (input.seller) data.seller = Object.fromEntries(sellerKeys.map(key =>
            [key, String(input.seller[key] ?? "").trim().slice(0, 300)]));
        }
        return write(path, data, doc);
      });
      await commit([...writes, seed ? audit("plans.seed", null, { planIds })
        : audit("plans.update", null, { priceMinor: null, enforced: false, limits, testMode: false })]);
      return reply(seed ? { ok: true, planIds } : { ok: true, testMode: false });
    }

    const searching = method === "findAdminUser";
    const term = searching ? String(input.term ?? "").trim() : method === "setAdminClaim" ? input.targetUid : input.uid;
    const emailSearch = searching && term.includes("@");
    const user = await lookup(emailSearch ? { email: [term] } : { localId: [checkUid(term)] });
    if (searching && !user) return reply({ users: [], nextCursor: null });
    requireThat(user && (emailSearch || user.localId === term), "No matching account.", 404);
    const uid = checkUid(user.localId);
    const custom = JSON.parse(user.customAttributes || "{}");
    const revokeTokens = { validSince: String(Math.floor(Date.now() / 1000)) };
    // An intent entry survives a failure between the two Google services.
    async function changeAuth(action, values, metadata = {}, writes = []) {
      await commit([audit(action, uid, metadata, "pending")]);
      await call(auth + "update", { localId: uid, ...values });
      await commit([...writes, audit(action, uid, metadata)]);
      return reply({ ok: true });
    }
    if (method === "setAdminClaim") {
      const grant = input.role ?? "admin";
      const revoke = input.revoke === true;
      requireThat(uid !== actor, "You cannot change your own admin access.", 403);
      requireThat(roles.includes(grant) && (input.revoke === undefined || typeof input.revoke === "boolean"), "Invalid role.");
      const next = { ...custom, admin: !revoke, adminRole: revoke ? null : grant };
      await changeAuth(revoke ? "admin.revoke" : "admin.grant",
        { customAttributes: JSON.stringify(next), ...revokeTokens }, { role: next.adminRole, targetEmail: user.email || null });
      return reply({ ok: true, targetUid: uid, admin: next.admin, adminRole: next.adminRole });
    }
    const path = "billing/" + uid;
    const reading = searching || method === "getAdminUserDetail";
    const docs = await batch(reading ? [path, "profiles/" + uid, "usageCounters/" + uid] : [path]);
    const bill = docs.get(path);
    const billing = unpack(bill);
    if (reading) {
      const profile = unpack(docs.get("profiles/" + uid));
      const usage = unpack(docs.get("usageCounters/" + uid));
      const row = userRow(uid, bill ? billing : user, profile, usage);
      if (searching) return reply({ users: [row], nextCursor: null });
      const options = { where: byUid(uid), orderBy: [newest], limit: 10 };
      const [subs, payments, counts] = await Promise.all([
        query("subscriptions", options), query("payments", options),
        call(fs + "/profiles/" + uid + ":runAggregationQuery", { structuredAggregationQuery: {
          structuredQuery: { from: [{ collectionId: "friends" }] }, aggregations: [{ alias: "total", count: {} }],
        } }),
      ]);
      const friendsCount = Number(counts.find(item => item.result)?.result.aggregateFields.total.integerValue);
      if (!Number.isSafeInteger(friendsCount)) throw new Error();
      const pick = (doc, keys) => {
        const values = unpack(doc);
        return { id: doc.name.split("/").pop(), ...Object.fromEntries(keys.map(key => [key, values[key] ?? null])) };
      };
      await commit([audit("user.view", uid, { surface: "user-detail" })]);
      return reply({
        account: { uid, email: user.email || null, displayName: user.displayName || row.displayName,
          disabled: !!user.disabled, createdAt: Number(user.createdAt) || null, lastSignInAt: Number(user.lastLoginAt) || null,
          providers: (user.providerUserInfo || []).map(info => info.providerId) },
        billing: bill ? { planId: row.planId, cancelAtPeriodEnd: billing.cancelAtPeriodEnd === true,
          subscriptionStatus: row.subscriptionStatus, currentPeriodEnd: billing.currentPeriodEnd ?? null,
          grantedProUntil: billing.grantedProUntil > Date.now() ? billing.grantedProUntil : null } : null,
        usage: { counters: row.usage, lastActiveAt: row.lastActiveAt, monthKey: usage.monthKey ?? null },
        friendsCount,
        subscriptions: subs.map(doc => pick(doc, ["status", "provider", "planId", "currentStart", "currentEnd", "createdAt"])),
        payments: payments.map(doc => pick(doc, ["status", "amountMinor", "currency", "method", "createdAt"])),
      });
    }

    requireThat(bill, "Run Backfill billing first.", 404);
    requireThat(billing.planId === "free" && !billing.subscriptionId && !billing.subscriptionStatus &&
      !(await query("subscriptions", { where: byUid(uid), limit: 1 })).length,
    "Subscription changes are unavailable.", 409);
    const update = data => write(path, { ...data, updatedAt: new Date() }, bill);
    if (method === "setUserPlan") {
      const months = input.months;
      requireThat([0, 1, 3, 12].includes(months), "Choose 0, 1, 3 or 12 months.");
      const until = new Date();
      until.setUTCMonth(until.getUTCMonth() + months);
      await commit([update({ grantedProUntil: months ? until : null }), audit(months ? "plan.grant" : "plan.ungrant", uid, { months })]);
      return reply({ ok: true });
    }
    requireThat(typeof input.disabled === "boolean" && uid !== actor, "Invalid account change.");
    requireThat(!custom.admin || role === "owner", "Only an owner can block another admin.", 403);
    const disabled = input.disabled;
    return await changeAuth(disabled ? "account.block" : "account.unblock",
      { disableUser: disabled, ...(disabled ? revokeTokens : {}) }, {}, [update({ disabled })]);
  } catch (error) {
    return error instanceof Refusal ? reply({ error: error.message }, error.status)
      : reply({ error: "Admin operation incomplete. Refresh the account and check the audit log." }, 503);
  }
}

import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, SignJWT } from "jose";
import { api } from "./index.js";

const { publicKey, privateKey } = await generateKeyPair("RS256");
const origin = "https://admin.example.org";
const env = { ADMIN_ORIGINS: origin };
const now = Math.floor(Date.now() / 1000);
const token = overrides => new SignJWT({
  sub: "admin123", aud: "u-do-0", iss: "https://securetoken.google.com/u-do-0",
  exp: now + 300, iat: now, auth_time: now, admin: true, adminRole: "owner",
  firebase: { sign_in_second_factor: "totp" }, ...overrides,
}).setProtectedHeader({ alg: "RS256", kid: "test" }).sign(privateKey);

function invoke(jwt, path = "getAdminIdentity", send, method = "POST", site = origin) {
  return api(publicKey, send)(new Request("https://worker.example.org/" + path, {
    method, headers: { Origin: site, Authorization: "Bearer " + jwt },
  }), env);
}

test("restricts origins, methods and routes before any database call", async () => {
  assert.equal((await invoke("", undefined, undefined, "OPTIONS")).status, 204);
  assert.equal((await invoke("", undefined, undefined, "POST", origin + ".invalid")).status, 403);
  assert.equal((await invoke("", undefined, undefined, "GET")).status, 405);
  assert.equal((await invoke("", "unknown")).status, 404);
  assert.equal((await invoke("", "setAdminClaim")).status, 401);
});

test("requires the correct project, signature, time, admin role and TOTP", async () => {
  assert.equal((await invoke("invalid")).status, 401);
  for (const claims of [{ aud: "other" }, { iss: "other" }, { exp: now - 1 }, { auth_time: now + 600 }, { sub: "" }])
    assert.equal((await invoke(await token(claims))).status, 401);
  for (const claims of [{ admin: false }, { adminRole: "other" }, { firebase: {} }])
    assert.equal((await invoke(await token(claims))).status, 403);
  const response = await invoke(await token());
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { uid: "admin123", email: null, role: "owner" });
});

test("counts with the caller's token, preserves partial results and computes MRR", async () => {
  const jwt = await token();
  const requests = [];
  const response = await invoke(jwt, "getAdminOverview", async (url, init) => {
    requests.push([url, init]);
    if (url.endsWith("/planLimits/pro"))
      return Response.json({ fields: { priceMinor: { integerValue: "1000" } } });
    const query = JSON.parse(init.body).structuredAggregationQuery.structuredQuery;
    if (query.from[0].collectionId === "payments") return new Response(null, { status: 403 });
    return Response.json([{ result: { aggregateFields: { total: { integerValue: "3" } } } }]);
  });
  const data = await response.json();
  assert.equal(requests.length, 24);
  assert.ok(requests.every(([url, init]) => url.startsWith("https://firestore.googleapis.com/v1/projects/u-do-0/") &&
    init.headers.Authorization === "Bearer " + jwt));
  assert.equal(data.growth.value.length, 14);
  assert.equal(data.users.total.value, 3);
  assert.equal(data.revenue.mrr.value.amountMinor, 3000);
  assert.equal(data.payments.failedLast24h.supported, false);
});

test("does not turn a Firestore outage into zero users", async () => {
  const response = await invoke(await token(), "getAdminOverview", () => new Response(null, { status: 503 }));
  assert.equal(response.status, 503);
});

test("allows all three admin roles and denies unverified dashboard requests before reads", async () => {
  for (const role of ["owner", "admin", "support"]) {
    const response = await invoke(await token({ adminRole: role }));
    assert.equal((await response.json()).role, role);
  }
  let reads = 0;
  for (const claims of [{ admin: "true" }, { firebase: { sign_in_second_factor: "phone" } }]) {
    const response = await invoke(await token(claims), "getAdminOverview", () => { reads++; });
    assert.equal(response.status, 403);
  }
  assert.equal(reads, 0);
});

test("zero counts are valid but a missing plan or unset price does not imply zero revenue", async () => {
  for (const plan of [null, { fields: { priceMinor: { nullValue: null } } }]) {
    const response = await invoke(await token(), "getAdminOverview", url => {
      if (url.endsWith("/planLimits/pro"))
        return plan ? Response.json(plan) : new Response(null, { status: 404 });
      return Response.json([{ readTime: new Date().toISOString() },
        { result: { aggregateFields: { total: { integerValue: "0" } } } }]);
    });
    const data = await response.json();
    assert.deepEqual(data.users.total, { supported: true, value: 0 });
    assert.deepEqual(data.conversionPercent, { supported: true, value: 0 });
    assert.equal(data.revenue.mrr.supported, false);
    assert.equal(data.revenue.mrr.value, null);
  }
});

test("signup counts use contiguous half-open IST days and reject a missing count", async () => {
  const windows = [];
  const response = await invoke(await token(), "getAdminOverview", (url, init) => {
    if (url.endsWith("/planLimits/pro")) return new Response(null, { status: 404 });
    const query = JSON.parse(init.body).structuredAggregationQuery.structuredQuery;
    if (query.from[0].collectionId === "billing") {
      if (!query.where) return Response.json([{ result: { aggregateFields: {} } }]);
      if (query.where.compositeFilter) windows.push(query.where.compositeFilter);
    }
    return Response.json([{ result: { aggregateFields: { total: { integerValue: "1" } } } }]);
  });
  const data = await response.json();
  assert.equal(data.users.total.supported, false);
  assert.equal(data.conversionPercent.supported, false);
  assert.equal(windows.length, 14);
  let previousEnd;
  for (const [index, window] of windows.entries()) {
    assert.equal(window.op, "AND");
    const [start, end] = window.filters.map(filter => filter.fieldFilter);
    assert.equal(start.field.fieldPath, "createdAt");
    assert.equal(end.field.fieldPath, "createdAt");
    assert.equal(start.op, "GREATER_THAN_OR_EQUAL");
    assert.equal(end.op, "LESS_THAN");
    const from = Date.parse(start.value.timestampValue);
    const to = Date.parse(end.value.timestampValue);
    if (index) assert.equal(from, previousEnd);
    assert.equal(from, Date.parse(data.growth.value[index].date + "T00:00:00+05:30"));
    assert.equal(to - from, 86400000);
    previousEnd = to;
  }
});

test("consumer and admin origins and privileges stay separate", async () => {
  const app = "https://app.example.org";
  const config = { ...env, APP_ORIGINS: app };
  const invokeAs = (path, site, jwt = "") => api(publicKey)(new Request("https://worker.example.org/" + path, {
    method: "POST", headers: { Origin: site, Authorization: "Bearer " + jwt },
    body: JSON.stringify({ mode: "signup", email: "bad" }),
  }), config);
  const user = await token({ admin: false, firebase: {} });
  assert.equal((await invokeAs("listErrors", app, user)).status, 403);
  assert.equal((await invokeAs("listErrors", origin, user)).status, 403);
  assert.equal((await invokeAs("reportClientError", origin, user)).status, 403);
  assert.equal((await invokeAs("reportClientError", app)).status, 401);
  assert.equal((await invokeAs("askAssistant", app)).status, 401);
  const invalid = await invokeAs("authorizeAuthAttempt", app);
  assert.equal(invalid.headers.get("Access-Control-Allow-Origin"), app);
  assert.equal((await invalid.json()).policyCode, "INVALID_EMAIL");
});

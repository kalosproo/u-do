import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { authorizeAttempt } from "./authGuard.js";

const { rewrites: [route] } = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url)));
const input = { email: "sample@example.org", mode: "signup" };

function hosted(t) {
  const previous = globalThis.location;
  globalThis.location = { hostname: "u-do-sigma.vercel.app" };
  t.after(() => { globalThis.location = previous; });
}

test("sends only email, mode and device ID directly to the Worker", async t => {
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
  await authorizeAttempt({ ...input, password: "excluded" });
  assert.equal(request.mock.callCount(), 1);
  const [url, init] = request.mock.calls[0].arguments;
  assert.equal(url, route.destination);
  assert.equal(init.method, "POST");
  assert.equal(init.credentials, "omit");
  const data = JSON.parse(init.body);
  assert.equal(typeof data.deviceId, "string");
  assert.deepEqual(data, { ...input, deviceId: data.deviceId });
});

test("never retries a rate limit response", async t => {
  hosted(t);
  const request = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ policyCode: "RATE_LIMITED" }, { status: 429 }));
  await assert.rejects(authorizeAttempt(input), { policyCode: "RATE_LIMITED" });
  assert.equal(request.mock.callCount(), 1);
});

test("on a hosted network failure retries through Vercel and respects its decision", async t => {
  hosted(t);
  const request = t.mock.method(globalThis, "fetch", async url => {
    if (url === route.destination) throw new TypeError("Network error");
    return Response.json({ policyCode: "INVALID_EMAIL" }, { status: 400 });
  });
  await assert.rejects(authorizeAttempt(input), { policyCode: "INVALID_EMAIL" });
  const calls = request.mock.calls.map(call => call.arguments);
  assert.deepEqual(calls.map(([url]) => url), [route.destination, route.source]);
  assert.equal(calls[0][1].body, calls[1][1].body);
});

test("unreachable or invalid responses let Firebase Auth proceed", async t => {
  hosted(t);
  t.mock.method(console, "warn", () => {});
  const request = t.mock.method(globalThis, "fetch", async () => { throw new TypeError("offline"); });
  await authorizeAttempt({ email: "", mode: "google" });
  assert.equal(request.mock.callCount(), 2);
  request.mock.mockImplementation(async () => new Response("unavailable", { status: 503 }));
  await authorizeAttempt(input);
  assert.equal(request.mock.callCount(), 3);
});

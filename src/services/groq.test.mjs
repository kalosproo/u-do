import test from "node:test";
import assert from "node:assert/strict";
import { createAssistant } from "./groq.js";

function setup(t, config = {}) {
  const previous = globalThis.window;
  const confirm = t.mock.fn(() => true);
  globalThis.window = { confirm };
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  const send = t.mock.method(globalThis, "fetch", async () => Response.json({ text: "answer" }));
  const getIdToken = t.mock.fn(async () => "session");
  const auth = { currentUser: { uid: "first", getIdToken } };
  const announceLimit = t.mock.fn();
  const options = { auth, announceLimit, origin: "https://u-do-sigma.vercel.app", ...config };
  return { ask: createAssistant(options), options, confirm, send, getIdToken, auth, announceLimit };
}

test("cancel sends nothing and asks again next time", async t => {
  const { ask, confirm, getIdToken, send } = setup(t);
  confirm.mock.mockImplementationOnce(() => false);
  await assert.rejects(ask("private content"), { assistant: true, message: /Cancelled/ });
  const notice = confirm.mock.calls[0].arguments[0];
  assert.match(notice, /Cloudflare Workers AI/);
  assert.match(notice, /financial records/);
  assert.doesNotMatch(notice, /private content/);
  assert.equal(getIdToken.mock.callCount(), 0);
  assert.equal(send.mock.callCount(), 0);
  assert.equal(await ask("new request"), "answer");
  assert.equal(confirm.mock.callCount(), 2);
});

test("web consent covers follow-up requests only for this user and page session", async t => {
  const { ask, options, confirm, send, auth, getIdToken } = setup(t);
  await ask("first");
  await ask("next");
  assert.equal(confirm.mock.callCount(), 1);
  const [url, init] = send.mock.calls[0].arguments;
  assert.equal(url, "/api/askAssistant");
  assert.equal(init.method, "POST");
  assert.equal(init.headers.Authorization, "Bearer session");
  assert.equal(init.credentials, "omit");
  assert.equal(init.redirect, "error");
  assert.deepEqual(JSON.parse(init.body), { prompt: "first", consent: true });
  auth.currentUser = { uid: "second", getIdToken };
  await ask("second user");
  assert.equal(confirm.mock.callCount(), 2);
  await createAssistant(options)("new page");
  assert.equal(confirm.mock.callCount(), 3);
});

test("signed-out users and account changes during authentication block the request", async t => {
  const { ask, auth, confirm, send, getIdToken } = setup(t);
  const user = auth.currentUser;
  auth.currentUser = null;
  await assert.rejects(ask("signed out"), /Sign in/);
  assert.equal(confirm.mock.callCount(), 0);
  auth.currentUser = user;
  getIdToken.mock.mockImplementationOnce(async () => {
    auth.currentUser = null;
    return "old";
  });
  await assert.rejects(ask("changing account"), /Sign in/);
  assert.equal(send.mock.callCount(), 0);
});

test("Android uses the direct Worker and never retries a failed request elsewhere", async t => {
  const { ask, send } = setup(t, { app: true, origin: "https://localhost" });
  send.mock.mockImplementationOnce(async () => { throw new Error("offline"); });
  await assert.rejects(ask("hello"), /could not be reached/);
  assert.equal(send.mock.callCount(), 1);
  assert.equal(send.mock.calls[0].arguments[0], "https://udo-admin-api.udo-admin-worker.workers.dev/askAssistant");
});

test("other web origins cannot receive assistant content", async t => {
  const { ask, confirm, send } = setup(t, { origin: "https://preview.example.org" });
  await assert.rejects(ask("hello"), /isn't set up/);
  assert.equal(confirm.mock.callCount(), 0);
  assert.equal(send.mock.callCount(), 0);
});

test("emulator retains the local callable format and identifies the local provider", async t => {
  const { ask, confirm, send } = setup(t, { emulator: true, app: true });
  send.mock.mockImplementationOnce(async () => Response.json({ result: { text: "local" } }));
  assert.equal(await ask("hello"), "local");
  assert.match(confirm.mock.calls[0].arguments[0], /Groq/);
  const [url, init] = send.mock.calls[0].arguments;
  assert.equal(url, "http://127.0.0.1:5001/u-do-0/us-central1/askAssistant");
  assert.deepEqual(JSON.parse(init.body), { data: { prompt: "hello" } });
});

test("plan limits and callable-style errors keep their user-facing messages", async t => {
  const { ask, send, announceLimit } = setup(t);
  send.mock.mockImplementationOnce(async () => Response.json({
    code: "functions/resource-exhausted", error: "Monthly limit reached.", limit: true,
  }, { status: 429 }));
  await assert.rejects(ask("hello"), { assistant: true, message: "Monthly limit reached." });
  assert.deepEqual(announceLimit.mock.calls[0].arguments, ["Monthly limit reached."]);
  send.mock.mockImplementationOnce(async () => Response.json({
    code: "functions/unauthenticated", error: "Auth failed",
  }, { status: 401 }));
  await assert.rejects(ask("hello"), { assistant: true, message: /Sign in/ });
});

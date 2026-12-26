import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, SignJWT } from "jose";
import { ROOT } from "./documents.js";
import { googleFetch } from "./google.js";
import { api } from "./index.js";
import { testDatabase } from "./testDatabase.js";

const server = { server: true };
const s = stringValue => ({ stringValue });
const put = (path, fields, extra) => ({ update: { name: ROOT + "/" + path, fields }, ...extra });
const read = async (ask, path) => (await ask(server, path, "get")).json();

test("a batch is saved whole or not at all, and says so without revealing what is stored", async () => {
  const { ask } = testDatabase();
  await ask(server, "", "commit", { writes: [put("billing/ann", { planId: s("free") })] });
  const half = { writes: [put("users/ann/exams/a", { title: s("Maths"), date: s("2026-12-30") }), put("billing/ann", { planId: s("pro") })] };
  assert.equal((await ask({ uid: "ann", token: {} }, "", "commit", half)).status, 403);
  assert.equal((await ask(server, "users/ann/exams/a", "get")).status, 404);
  assert.equal((await read(ask, "billing/ann")).fields.planId.stringValue, "free");
  const [taken, open] = ["bob", "cat"].map(id => ({ writes: [put("billing/" + id, {}, { currentDocument: { exists: id === "cat" } })] }));
  assert.equal((await ask({ uid: "ann", token: {} }, "", "commit", taken)).status, 403);
  assert.equal((await ask({ uid: "ann", token: {} }, "", "commit", open)).status, 403);
});

test("a repeated request with an id counts once", async () => {
  const { ask } = testDatabase();
  const more = { id: "one", writes: [put("users/ann/focus/2026-12-26", { date: s("2026-12-26") }, {
    updateMask: { fieldPaths: ["date"] },
    updateTransforms: ["minutes", "sessions"].map(fieldPath => ({ fieldPath, increment: { integerValue: "25" } })),
  })] };
  const ann = { uid: "ann", token: {} };
  for (const id of ["one", "one", "two"]) assert.equal((await ask(ann, "", "commit", { ...more, id })).status, 200);
  assert.equal((await read(ask, "users/ann/focus/2026-12-26")).fields.minutes.integerValue, "50");
});

test("two changes based on the same reading can't both win", async () => {
  const { ask } = testDatabase();
  await ask(server, "", "commit", { writes: [put("billing/ann", { n: s("1") })] });
  const { updateTime } = await read(ask, "billing/ann");
  const answers = await Promise.all(["2", "3"].map(n =>
    ask(server, "", "commit", { writes: [put("billing/ann", { n: s(n) }, { currentDocument: { updateTime } })] })));
  assert.deepEqual(answers.map(answer => answer.status), [200, 400]);
});

test("the newest-first lists stop reading when the page is full", async () => {
  const { ask, db } = testDatabase();
  const writes = Array.from({ length: 300 }, (_, i) => put("billing/u" + i, {
    createdAt: { timestampValue: new Date(1.7e12 + i * 1000).toISOString() },
  }));
  await ask(server, "", "commit", { writes });
  const newest = field => [{ field: { fieldPath: field }, direction: "DESCENDING" }];
  const rows = await (await ask(server, "", "runQuery", { structuredQuery: {
    from: [{ collectionId: "billing" }], orderBy: [...newest("createdAt"), ...newest("__name__")], limit: 2,
  } })).json();
  assert.deepEqual(rows.map(row => row.document.name.split("/").pop()), ["u299", "u298"]);
  const plan = db.prepare("EXPLAIN QUERY PLAN SELECT * FROM docs WHERE parent = ? AND at IS NOT NULL ORDER BY at DESC, id DESC").all("billing");
  assert.match(plan[0].detail, /newest/);
  assert.equal(plan.length, 1);
});

test("the switch decides where the server reads, and who may use the address", async () => {
  const { env, ask } = testDatabase();
  await ask(server, "", "commit", { writes: [put("users/ann/exams/a", { title: s("Maths") })] });
  const url = "https://firestore.googleapis.com/v1/" + ROOT + "/users/ann/exams/a";
  assert.equal((await (await googleFetch(env, url)).json()).fields.title.stringValue, "Maths");
  await assert.rejects(googleFetch({ ...env, DATABASE_ENABLED: undefined }, url), /unavailable/);

  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const now = Math.floor(Date.now() / 1000);
  const token = sub => new SignJWT({ sub, aud: "u-do-0", iss: "https://securetoken.google.com/u-do-0",
    exp: now + 300, iat: now, auth_time: now }).setProtectedHeader({ alg: "RS256", kid: "test" }).sign(privateKey);
  const from = async (sub, Origin = "https://app.example.org", on = "true") => {
    const headers = { Origin, ...(sub && { Authorization: "Bearer " + (sub === "bad" ? "x.y.z" : await token(sub)) }) };
    const body = JSON.stringify({ action: "runQuery", path: "users/ann", request: { structuredQuery: { from: [{ collectionId: "exams" }] } } });
    return (await api(publicKey)(new Request("https://worker.example.org/database", { method: "POST", headers, body }),
      { ...env, APP_ORIGINS: "https://app.example.org", ADMIN_ORIGINS: "https://admin.example.org", DATABASE_ENABLED: on })).status;
  };
  assert.equal(await from("ann"), 200);
  assert.equal(await from("ann", "https://admin.example.org"), 200);
  assert.equal(await from("bob"), 403);
  assert.equal(await from(), 403);
  assert.equal(await from("bad"), 401);
  assert.equal(await from("ann", "https://evil.example.org"), 403);
  assert.notEqual(await from("ann", undefined, "false"), 200);
});

test("nothing outside can claim to be the server, or copy over a live database", async () => {
  const { ask } = testDatabase({ DATABASE_ENABLED: "true" });
  assert.equal((await ask({ uid: "ann", token: {} }, "", "copy", {})).status, 400);
  assert.equal((await ask(server, "", "copy", {})).status, 409);
  assert.equal((await ask({ uid: "ann", token: {} }, "", "constructor", {})).status, 400);
});

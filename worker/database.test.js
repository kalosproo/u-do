import test from "node:test";
import assert from "node:assert/strict";
import { exportPKCS8, generateKeyPair, SignJWT } from "jose";
import { handleAdmin } from "./admin.js";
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
  assert.equal(await from("ann", undefined, "false"), 404);
  });

test("nothing outside can claim to be the server", async () => {
  const { ask } = testDatabase();
  assert.equal((await ask({ uid: "ann", token: {} }, "", "move", {})).status, 400);
  assert.equal((await ask({ uid: "ann", token: {} }, "", "constructor", {})).status, 400);
});

test("moves over and back with nothing lost, and goes live only right after a matching check", async t => {
  const { privateKey } = await generateKeyPair("RS256", { extractable: true });
  const env = { GOOGLE_SERVICE_ACCOUNT: JSON.stringify({ project_id: "u-do-0", client_email: "udo-workers@u-do-0.iam.gserviceaccount.com",
    private_key: await exportPKCS8(privateKey) }) };
  const firebase = testDatabase();
  const ours = testDatabase(env);
  const names = () => firebase.db.prepare("SELECT parent || '/' || id AS path FROM docs").all().map(row => row.path).sort();
  t.mock.method(globalThis, "fetch", async (input, { body }) => {
    const url = String(input);
    if (url.startsWith("https://oauth2.googleapis.com/")) return Response.json({ access_token: "test", expires_in: 3600 });
    if (!url.endsWith(":runQuery")) return firebase.answer(server, url, body);
    const { startAt, limit } = JSON.parse(body).structuredQuery;
    const after = startAt?.values[0].referenceValue.slice(ROOT.length + 1) ?? "";
    return Response.json(await Promise.all(names().filter(path => path > after).slice(0, limit)
      .map(async path => ({ document: await read(firebase.ask, path) }))));
  });
  const move = async how => {
    let part = { cursor: null };
    do {
      const response = await ours.ask(server, "", "move", { how, cursor: part.cursor });
      if (!response.ok) return response.status;
      part = await response.json();
    } while (part.cursor);
    return part;
  };
  const save = (where, id, text) => where.ask(server, "", "commit", { writes: [put("users/ann/exams/" + id, { title: s(text) })] });
  const title = async (where, id) => (await read(where.ask, "users/ann/exams/" + id)).fields?.title.stringValue;
  for (let first = 0; first < 4500; first += 500) await firebase.ask(server, "", "commit", { writes:
    Array.from({ length: 500 }, (_, i) => put(`users/u${(first + i) % 7}/tasks/t${first + i}`, { title: s("T" + i) })) });
  await save(firebase, "a", "Maths");

  assert.equal((await move("copy")).stored, 4501, "more than fits in one run");
  assert.deepEqual([(await move("check")).different, await move("back")], [0, 409]);
  env.DATABASE_ENABLED = "true";
  assert.equal((await ours.ask(server, "users/ann/exams/a", "get")).status, 503, "that check was only a rehearsal");
  assert.equal(await move("copy"), 409);

  Object.assign(env, { DATABASE_ENABLED: "", DATABASE_PAUSED: "true" });
  assert.equal((await googleFetch(env, "https://firestore.googleapis.com/v1/" + ROOT + ":commit", { method: "POST" })).status, 503);
  await save(firebase, "a", "Maths again");
  assert.equal((await move("check")).different, 1);
  env.DATABASE_ENABLED = "true";
  assert.equal((await ours.ask(server, "users/ann/exams/a", "get")).status, 503, "it didn't match");
  env.DATABASE_ENABLED = "";
  await move("copy");
  assert.equal((await move("check")).different, 0);
  Object.assign(env, { DATABASE_ENABLED: "true", DATABASE_PAUSED: "" });
  assert.equal(await title(ours, "a"), "Maths again");

  await save(ours, "a", "Saved after the switch");
  await save(ours, "b", "New");
  await ours.ask(server, "", "commit", { writes: [{ delete: ROOT + "/users/u0/tasks/t0" }] });
  assert.equal(await move("back"), 409, "saving has to be paused");
  env.DATABASE_PAUSED = "true";
  assert.equal((await save(ours, "c", "Too late")).status, 503);
  await move("back");
  assert.deepEqual([await title(firebase, "a"), await title(firebase, "b")], ["Saved after the switch", "New"]);
  assert.equal(names().length, 4501);
  assert.equal(names().includes("users/u0/tasks/t0"), false);
  assert.equal((await ours.ask(server, "users/ann/exams/a", "get")).status, 503, "Firebase has it now");
});

test("restoring doesn't bring deleted accounts back", async t => {
  const code = "0000007b-0000b26e-00001538-0c3e87bb37b3db5cc52eedb93cd3b96b";
  const asked = [];
  const bob = ["billing/bob", "users/bob/tasks/1", "profiles/ann/friends/bob", "rooms/r", "rooms/r/links/ann",
    "profiles/ann/studyInvites/r", "usernames/bobby", "payments/p"];
  const kept = ["billing/ann", "billing/bo", "users/ann/tasks/1", "users/bob_2/tasks/1", "payments/p"];
  const store = testDatabase({ DATABASE_ENABLED: "true" }, {
    getBookmarkForTime: async time => String(time).padStart(40, "0"),
    onNextSessionRestoreBookmark: async bookmark => { asked.push(bookmark); return code; },
    abort: () => { for (const path of [...bob, ...kept]) add(path, { uid: s("bob"), host: s("bob") }); },
  });
  const add = (path, fields) => store.db.prepare("INSERT OR REPLACE INTO docs VALUES (?, ?, ?, '', '', NULL)")
    .run(path.slice(0, path.lastIndexOf("/")), path.slice(path.lastIndexOf("/") + 1), JSON.stringify(fields));
  store.db.prepare("INSERT INTO notes VALUES ('matched', ?)").run(String(Date.now()));
  assert.equal((await store.ask(server, "billing/ann", "get")).status, 404);
  t.mock.method(globalThis, "setTimeout", run => run());
  let audit;
  const restore = async (at, role = "owner") => (await handleAdmin(
    new Request("https://worker.test/restoreDatabase", { method: "POST", body: JSON.stringify({ at }) }), store.env,
    { sub: "boss", admin: true, adminRole: role, firebase: { sign_in_second_factor: "totp" } }, async (_, url, init) => {
      const body = JSON.parse(init.body);
      if (url.endsWith(":commit")) { audit = body.writes[0].update.fields; return Response.json({}); }
      return Response.json({ users: body.localId.filter(id => id !== "bob").map(localId => ({ localId })) });
    })).json();
  assert.match((await restore(new Date().toISOString(), "admin")).error, /access/);
  assert.match((await restore("2020-01-01T00:00:00.000Z")).error, /between/);
  assert.deepEqual(asked, []);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 3_600_000 });
  assert.deepEqual(await restore(new Date(Date.now() - 60_000).toISOString()), { ok: true, undo: code, removed: 1 });
  assert.equal(audit.action.stringValue, "database.restore");
  assert.deepEqual(store.db.prepare("SELECT parent || '/' || id AS path FROM docs").all().map(row => row.path).sort(), kept.sort());
  await restore(code);
  assert.equal(asked.at(-1), code);
});

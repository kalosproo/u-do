// The app's offline copy, against the real database and its rules.
import test from "node:test";
import assert from "node:assert/strict";
import { offlineCopy } from "../src/services/offline.js";
import { ROOT } from "./documents.js";
import { testDatabase } from "./testDatabase.js";

const exam = title => ({ title: { stringValue: title }, date: { stringValue: "2026-12-30" } });
const put = (id, title, extra) => ({ writes: [{ update: { name: `${ROOT}/users/ann/exams/${id}`, fields: exam(title) }, ...extra }] });
const drop = id => ({ writes: [{ delete: `${ROOT}/users/ann/exams/${id}` }] });

function phone() {
  const { ask } = testDatabase();
  const kept = new Map();
  const net = { up: true, loseAnswer: false, calls: 0 };
  const disk = { load: async uid => structuredClone(kept.get(uid)), save: async record => { kept.set(record.uid, structuredClone(record)); } };
  const reach = async (uid, path, action, request) => {
    net.calls++;
    if (!net.up) return null;
    const answer = await ask({ uid, token: {} }, path, action, request);
    return net.loseAnswer ? null : { status: answer.status, data: await answer.json() };
  };
  const open = () => {
    const copy = offlineCopy(disk, reach);
    return {
      copy, save: request => copy.ask("ann", "", "commit", request),
      async titles(uid = "ann") {
        const answer = await copy.ask(uid, "users/ann", "runQuery", { structuredQuery: { from: [{ collectionId: "exams" }] } });
        return answer?.status === 200 ? answer.data.flatMap(row => row.document?.fields.title.stringValue ?? []) : answer?.status ?? null;
      },
    };
  };
  return { net, disk, ask, open };
}

test("changes made with no internet show at once, survive a restart, and arrive later in order", async () => {
  const { net, open } = phone();
  let app = open();
  await app.save(put("a", "Maths"));
  await app.save(put("b", "Physics"));
  assert.deepEqual(await app.titles(), ["Maths", "Physics"]);
  net.up = false;
  assert.equal((await app.save(put("a", "Maths 2"))).status, 200);
  assert.equal((await app.save(drop("b"))).status, 200);
  assert.equal((await app.save(put("c", "Art", { currentDocument: { exists: false } }))).status, 200);
  assert.deepEqual(await app.titles(), ["Maths 2", "Art"]);
  app = open();
  assert.deepEqual(await app.titles(), ["Maths 2", "Art"]);
  net.up = true;
  assert.equal(await app.copy.sendWaiting("ann"), true);
  assert.deepEqual(await open().titles(), ["Maths 2", "Art"]);
  assert.equal(await app.copy.sendWaiting("ann"), false);
});

test("an answer lost on the way back doesn't count a focus session twice", async () => {
  const { net, ask, open } = phone();
  const app = open();
  const session = { id: "session-1", writes: [{ update: { name: ROOT + "/users/ann/focus/2026-12-26", fields: { date: { stringValue: "2026-12-26" } } },
    updateMask: { fieldPaths: ["date"] }, updateTransforms: ["minutes", "sessions"].map(fieldPath => ({ fieldPath, increment: { integerValue: "5" } })) }] };
  net.loseAnswer = true;
  assert.equal((await app.save(session)).status, 200);
  net.loseAnswer = false;
  await app.copy.sendWaiting("ann");
  const saved = await (await ask({ server: true }, "users/ann/focus/2026-12-26", "get")).json();
  assert.equal(saved.fields.minutes.integerValue, "5");
});

test("what another device removed goes, and nothing is guessed", async () => {
  const { net, ask, open } = phone();
  const app = open();
  assert.equal(net.calls, 0);
  net.up = false;
  assert.equal(await app.titles(), null, "never loaded, so it can't say there is nothing");
  net.up = true;
  await app.copy.sendWaiting("ann");
  await new Promise(done => setTimeout(done, 5100));
  await app.save(put("a", "Maths"));
  await app.save(put("b", "Physics"));
  await app.titles();
  await ask({ server: true }, "", "commit", drop("a"));
  assert.deepEqual(await app.titles(), ["Physics"]);
  net.up = false;
  await app.copy.ask("ann", "users/ann", "runQuery", { structuredQuery: { from: [{ collectionId: "exams" }] } });
  assert.deepEqual(await app.titles(), ["Physics"]);
});

test("refusals are told, and some things have to wait for the internet", async () => {
  const { net, disk, open } = phone();
  const app = open();
  assert.equal((await app.save({ writes: [{ update: { name: ROOT + "/billing/ann", fields: {} } }] })).status, 403);
  await app.save(put("a", "Maths"));
  await app.titles();
  net.up = false;
  const claim = { writes: [{ update: { name: ROOT + "/usernames/ann", fields: { uid: { stringValue: "ann" } } }, currentDocument: { exists: false } }] };
  assert.equal(await app.save(claim), null);
  assert.equal((await app.save(put("a", "Again", { currentDocument: { exists: false } }))).status, 409);
  disk.save = async () => { throw new Error("The phone is full"); };
  assert.equal(await app.save(put("a", "Lost")), null, "a change that isn't kept isn't called saved");
  assert.deepEqual(await app.titles(), ["Maths"]);
  assert.equal(await app.titles("bob"), null, "another account sees none of it");
});

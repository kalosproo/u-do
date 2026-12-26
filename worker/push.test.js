import assert from "node:assert/strict";
import test from "node:test";
import { pushService } from "./pushService.js";

const enabled = { booleanValue: true };
const subscription = { name: "pushSubscriptions/alex", updateTime: "2026-01-01T00:00:00Z", fields: {
  uid: { stringValue: "ignored" }, enabled, timeZone: { stringValue: "UTC" },
  tokens: { mapValue: { fields: { phone: enabled } } },
} };

test("test push uses verified user and conditionally prunes unregistered devices", async () => {
  const requests = [];
  const service = pushService(async (url, init) => {
    requests.push([url, init]);
    if (url.endsWith(":commit")) return Response.json({});
    if (url.includes("workerPushTests")) return Response.json({}, { status: 404 });
    if (url.includes("messages:send"))
      return Response.json({ error: { details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 });
    return Response.json(subscription);
  });
  assert.equal((await service.test("../")).status, 401);
  assert.equal(requests.length, 0);
  assert.deepEqual(await (await service.test("alex")).json(), { devices: 1, sent: 0, pruned: 1 });
  assert.ok(requests[1][0].endsWith("pushSubscriptions/alex"));
  const written = index => JSON.parse(requests[index][1].body).writes[0];
  assert.deepEqual(written(2).currentDocument, { exists: false });
  assert.equal(JSON.parse(requests[3][1].body).message.token, "phone");
  assert.deepEqual(written(4).currentDocument, { updateTime: subscription.updateTime });
  assert.deepEqual(written(4).updateMask.fieldPaths, ["tokens.`phone`"]);
});

test("recent test blocks delivery", async () => {
  const service = pushService(async () => Response.json({ updateTime: new Date().toISOString() }));
  assert.equal((await service.test("alex")).status, 429);
});

test("scheduled reminders combine tasks with friend updates, outside window only friends", async () => {
  const messages = [];
  const service = pushService(async (url, init) => {
    if (url.includes("workerPushState") || url.endsWith(":commit")) return Response.json({});
    if (url.includes("messages:send")) {
      messages.push(JSON.parse(init.body).message.data);
      return Response.json({ name: "success" });
    }
    const name = JSON.parse(init.body).structuredQuery.from[0].collectionId;
    if (name === "pushSubscriptions") return Response.json([{ document: subscription }]);
    if (name === "requests") return Response.json([{ document: { name: "requests/sam" } }]);
    if (name === "tasks") {
      assert.ok(url.includes("/users/alex:runQuery"));
      return Response.json([{ document: { name: "tasks/1", fields: {
        title: { stringValue: "Study" }, dueDate: { stringValue: "2026-01-01" },
      } } }]);
    }
    return Response.json([]);
  });
  await service.run(Date.UTC(2026, 0, 1, 8));
  await service.run(Date.UTC(2026, 0, 1, 23));
  assert.equal(messages.length, 2);
  assert.match(messages[0].body, /Due today/);
  assert.equal(messages[1].url, "/friends");
});

test("each minute reminds the next four people, once each half hour, forty at most", async () => {
  let people = "abcdef".split("").map(id => ({ name: "pushSubscriptions/" + id, updateTime: "v1", fields: subscription.fields }));
  let state = null;
  let reads = 0;
  const reminded = [];
  const wake = time => pushService(async (url, init) => {
    if (url.endsWith(":commit")) {
      state = { updateTime: "v2", fields: JSON.parse(init.body).writes[0].update.fields };
      return Response.json({});
    }
    if (url.includes("workerPushState")) {
      reads++;
      return state ? Response.json(state) : Response.json({}, { status: 404 });
    }
    const query = JSON.parse(init.body).structuredQuery;
    if (query.from[0].collectionId !== "pushSubscriptions") {
      const uid = url.match(/profiles\/(\w)/)?.[1];
      if (uid && query.from[0].collectionId === "requests") reminded.push(uid);
      return Response.json([]);
    }
    const after = query.startAt?.values[0].referenceValue.at(-1) ?? "";
    return Response.json(people.filter(({ name }) => name.at(-1) > after).slice(0, 4).map(document => ({ document })));
  }).run(time);
  const night = Date.UTC(2026, 0, 1, 23);
  for (let minute = 0; minute < 4; minute++) await wake(night + minute * 60000);
  assert.deepEqual(reminded, [..."abcdef"]);
  assert.equal(reads, 4); // One read a minute, even when there is nothing left to do.
  await wake(night + 30 * 60000);
  assert.equal(reminded.length, 10);

  // Past forty, the next half hour carries on where this one stopped.
  const all = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuv"];
  people = all.map(id => ({ ...people[0], name: "pushSubscriptions/" + id }));
  state = null;
  reminded.length = 0;
  for (let minute = 60; minute < 90; minute++) await wake(night + minute * 60000);
  assert.deepEqual(reminded, all.slice(0, 40));
  await wake(night + 90 * 60000);
  await wake(night + 91 * 60000);
  assert.deepEqual(reminded, all);
});

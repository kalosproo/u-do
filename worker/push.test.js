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
    if (init.method === "PATCH") return Response.json({});
    if (url.includes("workerPushTests")) return Response.json({}, { status: 404 });
    if (url.includes("messages:send"))
      return Response.json({ error: { details: [{ errorCode: "UNREGISTERED" }] } }, { status: 404 });
    return Response.json(subscription);
  });
  assert.equal((await service.test("../")).status, 401);
  assert.equal(requests.length, 0);
  assert.deepEqual(await (await service.test("alex")).json(), { devices: 1, sent: 0, pruned: 1 });
  assert.ok(requests[1][0].endsWith("pushSubscriptions/alex"));
  assert.ok(requests[2][0].includes("currentDocument.exists=false"));
  assert.equal(JSON.parse(requests[3][1].body).message.token, "phone");
  assert.ok(requests[4][0].includes("currentDocument.updateTime="));
});

test("recent test blocks delivery", async () => {
  const service = pushService(async () => Response.json({ updateTime: new Date().toISOString() }));
  assert.equal((await service.test("alex")).status, 429);
});

test("scheduled reminders combine tasks with friend updates, outside window only friends", async () => {
  const messages = [];
  const service = pushService(async (url, init) => {
    if (url.includes("workerPushState")) return Response.json({});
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

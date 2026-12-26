import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { CalendarStore, handleCalendar, eraseCalendar } from "./calendar.js";

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const id = "a".repeat(64);
  const instance = new CalendarStore({ id, storage: {
    sql: { exec(query, ...args) {
      const rows = db.prepare(query).all(...args);
      return { toArray: () => rows };
    } },
    setAlarm: () => {},
    deleteAll: () => db.exec("DROP TABLE IF EXISTS feed"),
  } });
  const env = { CALENDAR_STORE: { idFromName: () => id, idFromString: value => value, get: () => ({
    fetch: (url, init) => instance.fetch(new Request(url, init)),
  }) } };
  const post = (action, other = {}, uid = "alice") => handleCalendar(new Request("https://test/getCalendarFeedUrl", {
    method: "POST", body: JSON.stringify({ action, events: [], ...other }),
  }), env, uid);
  const get = url => handleCalendar(new Request(url.replace("/api/", "/")), env, null);
  return { post, get, env };
}

test("only a signed-in user can publish, rotate and permanently revoke the private feed", async t => {
  const { post, get, env } = fixture(t);
  assert.equal((await post("enable", {}, null)).status, 401);
  const { url, generation } = await (await post("enable")).json();
  assert.equal((await get(url)).status, 200);
  assert.equal((await get(url + "x")).status, 404);
  const rotated = await (await post("reset")).json();
  assert.equal((await get(url)).status, 404);
  assert.equal((await post("refresh", { generation })).status, 410);
  assert.equal((await get(rotated.url)).status, 200);
  await eraseCalendar(env, "alice");
  assert.equal((await get(rotated.url)).status, 404);
  assert.equal((await post("refresh", { generation: rotated.generation })).status, 410);
});

test("calendar refresh emits bounded escaped iCalendar fields and expires after 30 days", async t => {
  const { post, get } = fixture(t);
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const { url, generation } = await (await post("enable")).json();
  const events = [{ id: "abc", date: "2027-01-01", time: "23:50", title: "Hi\r\nBEGIN:VEVENT" + "🌟".repeat(50) }];
  assert.equal((await post("refresh", { generation, events })).status, 200);
  const response = await get(url);
  assert.match(response.headers.get("Content-Type"), /text\/calendar/);
  const lines = (await response.text()).split("\r\n");
  assert.equal(lines.filter(line => line === "BEGIN:VEVENT").length, 1);
  assert.ok(lines.includes("DTSTART:20270101T235000"));
  assert.ok(lines.every(line => new TextEncoder().encode(line).length <= 75));
  now += 31 * 86400000;
  assert.equal((await get(url)).status, 404);
});

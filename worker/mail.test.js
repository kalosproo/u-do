import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { unsubscribeSignature } from "../functions/src/email/emailCore.js";
import { MailMeter, mailService } from "./mail.js";

const env = {
  GOOGLE_SERVICE_ACCOUNT: "test", RESEND_API_KEY: "re_test", EMAIL_ENABLED: "true",
  EMAIL_FROM: "team@example.org", EMAIL_LINK_SECRET: "test-only-placeholder",
  MAIL_METER: { getByName: () => ({ fetch: async () => new Response() }) },
};
function request(kind) {
  const body = JSON.stringify({ kind, email: "typed@example.org" });
  return new Request("https://example.org/sendAccountEmail", { method: "POST",
    headers: { "Content-Length": String(body.length), "CF-Connecting-IP": "192.0.2.1" }, body });
}

test("disabled or unconfigured mail never reaches external services", async () => {
  for (const key of ["GOOGLE_SERVICE_ACCOUNT","RESEND_API_KEY","EMAIL_ENABLED","EMAIL_FROM","EMAIL_LINK_SECRET"]) {
    const service = mailService({ ...env, [key]: undefined }, assert.fail, assert.fail);
    assert.deepEqual(await (await service.handle(request("confirm"), { sub: "alex" })).json(), { sent: false });
    await service.run(Date.now());
  }
});

test("verification messages go only to the signed-in account", async () => {
  let sent;
  const service = mailService(env, async (_, url, init) => {
    if (url.endsWith(":lookup")) {
      assert.deepEqual(JSON.parse(init.body), { localId: ["alex"] });
      return Response.json({ users: [{ email: "own@example.org" }] });
    }
    assert.equal(JSON.parse(init.body).returnOobLink, true);
    return Response.json({ oobLink: "https://example.org/confirm" });
  }, async (_, init) => { sent = JSON.parse(init.body); return new Response(); });
  assert.deepEqual(await (await service.handle(request("confirm"), null)).json(), { sent: false });
  await service.handle(request("confirm"), { sub: "alex" });
  assert.deepEqual(sent.to, ["own@example.org"]);
  assert.match(sent.html, /https:\/\/example.org\/confirm/);
});

test("password reset response is independent of registration", async () => {
  for (const users of [[], [{ email: "typed@example.org" }]]) {
    const service = mailService(env, async (_, url) => Response.json(url.endsWith(":lookup") ?
      { users } : { oobLink: "https://example.org/reset" }), async () => new Response());
    const jobs = [];
    const res = await service.handle(request("reset"), null, { waitUntil: p => jobs.push(p) });
    assert.deepEqual(await res.json(), { sent: true });
    assert.equal(jobs.length, 1);
    await Promise.all(jobs);
  }
});

test("unsubscribe verifies the signature and clears both preference flags", async () => {
  let update;
  const service = mailService(env, async (_, url, init) => {
    assert.match(url, /:commit$/);
    [update] = JSON.parse(init.body).writes;
    assert.deepEqual(update.currentDocument, { exists: true });
    assert.deepEqual(update.updateMask.fieldPaths, ["daily", "monthly"]);
    update = update.update;
    return Response.json({});
  }, assert.fail);
  const link = "https://example.org/emailUnsubscribe?u=alex&s=";
  assert.equal((await service.handle(new Request(link + "invalid"))).status, 400);
  assert.equal(update, undefined);
  await service.handle(new Request(link + unsubscribeSignature("alex", env.EMAIL_LINK_SECRET)));
  assert.equal(update.fields.daily.booleanValue, false);
  assert.equal(update.fields.monthly.booleanValue, false);
  update = undefined;
  const button = new Request(link + unsubscribeSignature("alex", env.EMAIL_LINK_SECRET), { method: "POST", body: "List-Unsubscribe=One-Click" });
  assert.equal((await service.handle(button)).status, 200);
  assert.equal(update.fields.daily.booleanValue, false);
});

test("emails about paying go only to a confirmed address, and never break what caused them", async () => {
  const sent = [];
  for (const user of [{ emailVerified: true }, { emailVerified: false }, { emailVerified: true, disabled: true }]) {
    const service = mailService(env, async () => Response.json({ users: [{ email: "own@example.org", ...user }] }),
      async (_, init) => { sent.push(JSON.parse(init.body)); return new Response(); });
    await service.billing("alex", "started", { amountMinor: 9900, currency: "INR", paidAtMs: 1e12, renewsAtMs: 2e12, paymentId: "pay_1" });
  }
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /99/);
  const broken = mailService(env, () => { throw new Error("offline"); }, assert.fail);
  await broken.billing("alex", "ended", {});
  assert.equal(await broken.news("own@example.org", null, "key"), false);
  assert.equal(await mailService({}, assert.fail, assert.fail).news("own@example.org", {}, "key"), false);
});

test("mail meter rejects requests at the account cap", async t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const meter = new MailMeter({ storage: {
    sql: { exec(sql, ...args) { const rows = db.prepare(sql).all(...args); return { toArray: () => rows }; } },
    transactionSync: fn => fn(), getAlarm: () => 1,
  } });
  const attempt = () => meter.fetch(
    new Request("https://example.org/", { method: "POST", body: JSON.stringify([["account", 1, 10000]]) }));
  assert.equal((await attempt()).status, 204);
  assert.equal((await attempt()).status, 429);
});

test("verified opt-in at the chosen time claims a daily digest and sends an unsubscribe link", async () => {
  let claimed = false;
  let sent = false;
  const service = mailService(env, async (_, url, init) => {
    if (url.endsWith(":commit")) { claimed = true; return Response.json({}); }
    if (url.endsWith(":lookup")) return Response.json({ users: [{ emailVerified: true, email: "own@example.org" }] });
    const name = JSON.parse(init.body).structuredQuery.from[0].collectionId;
    if (name === "emailPrefs") return Response.json([{ document: { name: "emailPrefs/alex", updateTime: "test",
      fields: { daily: { booleanValue: true }, timeZone: { stringValue: "UTC" } } } }]);
    if (name === "habits") return Response.json([{ document: { fields: { title: { stringValue: "Study" } } } }]);
    return Response.json([]);
  }, async (_, init) => {
    sent = claimed && JSON.parse(init.body).headers["List-Unsubscribe"].includes("emailUnsubscribe") &&
      JSON.parse(init.body).headers["List-Unsubscribe-Post"] === "List-Unsubscribe=One-Click";
    return new Response();
  });
  await service.run(Date.UTC(2026, 0, 4, 7, 35));
  assert.ok(sent);
});

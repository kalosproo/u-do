import { composeMessages, minutesOf, RUN_MINUTES, windowOffset } from "../functions/src/notifications/cadence.js";
import { composeExamNudge, shiftDay } from "../functions/src/notifications/examNudge.js";

const root = "projects/u-do-0/databases/(default)/documents";
const base = "https://firestore.googleapis.com/v1/" + root;
const fcm = "https://fcm.googleapis.com/v1/projects/u-do-0/messages:send";
const interval = RUN_MINUTES * 60000;
const valid = uid => typeof uid === "string" && /^[\w-]{1,128}$/.test(uid);
const encode = data => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
const unpack = fields => Object.fromEntries(Object.entries(fields ?? {}).map(([k,v]) => [k, value(v)]));
function value(v) {
  if (v.mapValue) return unpack(v.mapValue.fields);
  if (v.arrayValue) return (v.arrayValue.values ?? []).map(value);
  if (v.integerValue != null) return Number(v.integerValue);
  return v.stringValue ?? v.booleanValue ?? v.doubleValue ?? v.timestampValue;
}

function filter(fieldPath, op, value) {
  return { fieldFilter: { field: { fieldPath }, op, value: typeof value === "string" ? { stringValue: value } : value } };
}

export function pushService(send) {
  let calls = 0;
  async function fetchGoogle(url, init = {}) {
    if (++calls > 44) throw new Error("Push budget exhausted");
    const response = await send(url, init);
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 404 && !init.method) return null;
      if (url === fcm && data.error?.details?.some(d => d.errorCode === "UNREGISTERED")) return false;
      throw new Error("Push service unavailable");
    }
    return data;
  }
  async function query(path, collectionId, filters, limit, extra = {}) {
    const where = filters.length === 1 ? filters[0] : { compositeFilter: { op: "AND", filters } };
    const rows = await fetchGoogle(base + path + ":runQuery", encode({
      structuredQuery: { from: [{ collectionId }], ...(filters.length && { where }), limit, ...extra },
    }));
    return rows.flatMap(row => row.document ? [{ id: row.document.name.split("/").at(-1), ...row.document }] : []);
  }
  // Server-only documents. Precondition prevents overlapping cron runs and concurrent test sends.
  const write = (path, fields, currentDocument, updateMask) => fetchGoogle(base + ":commit",
    encode({ writes: [{ update: { name: root + path, fields }, updateMask, currentDocument }] }));
  const claim = (path, previous, fields) =>
    write(path, fields, previous ? { updateTime: previous.updateTime } : { exists: false });
  async function deliver(uid, doc, messages, cap) {
    const tokens = Object.entries(unpack(doc?.fields).tokens ?? {}).filter(([, on]) => on === true).map(([token]) => token);
    const dead = new Set();
    let sent = 0;
    let failed = 0;
    let attempts = 0;
    for (const { title, body, url, tag } of messages) {
      for (const token of tokens) {
        if (dead.has(token) || attempts >= cap) continue;
        attempts++;
        try {
          const result = await fetchGoogle(fcm, encode({ message: {
            token, data: { title: String(title).slice(0, 150), body: String(body).slice(0, 350), url, tag },
            webpush: { headers: { TTL: "14400", Urgency: "normal" } },
          } }));
          if (result) sent++;
          else if (/^[\w:-]{1,1500}$/.test(token)) dead.add(token);
        } catch { failed++; }
      }
    }
    if (dead.size) {
      await write("/pushSubscriptions/" + uid, {}, { updateTime: doc.updateTime },
        { fieldPaths: [...dead].map(token => "tokens.`" + token + "`") });
    }
    if (failed && !sent) throw new Error("Push delivery failed");
    return { devices: tokens.length, sent, pruned: dead.size };
  }
  async function test(uid) {
    if (!valid(uid)) return Response.json({ error: "Sign in first." }, { status: 401 });
    const path = "/workerPushTests/" + uid;
    const last = await fetchGoogle(base + path);
    if (Date.now() - Date.parse(last?.updateTime) < 30000)
      return Response.json({ error: "Wait 30 seconds." }, { status: 429 });
    const doc = await fetchGoogle(base + "/pushSubscriptions/" + uid);
    if (!doc) return Response.json({ devices: 0, sent: 0, pruned: 0 });
    await claim(path, last, { last: { timestampValue: new Date().toISOString() } });
    return Response.json(await deliver(uid, doc, [{
      title: "U.Do reminders work", body: "This is a test. Real reminders arrive inside the window you set.",
      url: "/profile", tag: "udo-test",
    }], 10));
  }

  async function gather(uid, sub, now) {
    const messages = [];
    const types = sub.types ?? {};
    if (types.friends !== false) {
      for (const [name, field, title] of [["requests", "createdAt", "New friend request"], ["friends", "since", "You're now friends"]]) {
        const rows = await query("/profiles/" + uid, name, [
          filter(field, "GREATER_THAN_OR_EQUAL", { timestampValue: new Date(now - interval).toISOString() }),
          filter(field, "LESS_THAN", { timestampValue: now.toISOString() }),
        ], 1, { select: { fields: [{ fieldPath: field }] } });
        if (rows.length) messages.push({ title, body: "Open Friends to see updates.", tag: "udo-" + name, url: "/friends" });
      }
    }
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: sub.timeZone || "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(now);
    const p = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const dayKey = [p.year, p.month, p.day].join("-");
    const current = Number(p.hour) * 60 + Number(p.minute);
    const offset = windowOffset(current, minutesOf(sub.start || sub.time, 480), minutesOf(sub.end, 1260));
    if (offset === null) return messages;
    const columns = {
      tasks: ["title", "status", "completed", "dueDate", "dueTime", "leadMinutes"],
      habits: ["title", "logs", "completedDays"], planner: ["title", "completed"],
      exams: ["title", "subject", "date"], focus: ["subjects"],
    };
    const read = async (name, filters, limit = 25, extra) =>
      (await query("/users/" + uid, name, filters, limit, {
        ...extra,
        select: { fields: columns[name].map(fieldPath => ({ fieldPath })) },
      })).map(doc => unpack(doc.fields));
    const first = offset < RUN_MINUTES;
    const tasks = types.tasks === false ? [] : await read("tasks", [
      filter("dueDate", "GREATER_THAN", ""), filter("dueDate", "LESS_THAN_OR_EQUAL", dayKey),
      // Newest first, or finished tasks from long ago would hide today's.
    ], 20, { orderBy: [{ field: { fieldPath: "dueDate" }, direction: "DESCENDING" }] });
    const habits = types.habits === false || offset % 60 >= RUN_MINUTES ? [] : await read("habits", []);
    const plans = !first || types.planner === false ? [] : await read("planner", [filter("date", "EQUAL", dayKey)]);
    messages.push(...composeMessages({
      dayKey, tasks: tasks.filter(t => t.status !== "done" && t.completed !== true),
      habits: habits.filter(h => (h.logs || h.completedDays || {})[dayKey] !== true),
      plans: plans.filter(p => p.completed !== true),
    }, types, offset, current));
    if (first && types.exams !== false) {
      const exams = await read("exams", [filter("date", "GREATER_THAN_OR_EQUAL", dayKey),
        filter("date", "LESS_THAN_OR_EQUAL", shiftDay(dayKey, 7))]);
      if (exams.length) {
        const focusDays = await read("focus", [filter("date", "GREATER_THAN_OR_EQUAL", shiftDay(dayKey, -13))]);
        const nudge = composeExamNudge({ dayKey, exams, focusDays });
        if (nudge) messages.push(nudge);
      }
    }
    return messages;
  }

  // Woken every minute, four accounts at a time, until everyone has had this half hour's turn.
  // shortcut: 40 accounts per half hour, the rest take turns. Each one costs 500 to 1,000
  // database reads a day, and past 50,000 the free plan stops the whole app. Raise it on a paid plan.
  async function run(time) {
    const now = new Date(Math.floor(time / interval) * interval);
    const path = "/workerPushState/schedule";
    const state = await fetchGoogle(base + path);
    const { slot, cursor, pagesLeft = 0 } = unpack(state?.fields);
    const started = slot === now.getTime();
    if (slot > now.getTime() || (started && !pagesLeft)) return;
    const page = async after => query("", "pushSubscriptions", [filter("enabled", "EQUAL", { booleanValue: true })], 4, {
      orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
      ...(after && { startAt: { before: false, values: [{ referenceValue: root + "/pushSubscriptions/" + after }] } }),
    });
    const docs = await page(cursor);
    const more = docs.length === 4;
    await claim(path, state, {
      slot: { integerValue: String(now.getTime()) }, cursor: { stringValue: more ? docs.at(-1).id : "" },
      pagesLeft: { integerValue: String(more ? (started ? pagesLeft : 10) - 1 : 0) },
    });
    for (const doc of docs) {
      const sub = unpack(doc.fields);
      if (!valid(doc.id) || sub.enabled !== true || !Object.values(sub.tokens || {}).includes(true)) continue;
      try {
        const messages = await gather(doc.id, sub, now);
        const digest = messages.length > 1 ? [{
          title: "U.Do reminders", body: messages.map(m => m.title).join(" · "), url: "/", tag: "udo-summary",
        }] : messages;
        await deliver(doc.id, doc, digest, 2);
      } catch { console.warn("Skipped a push subscription after a delivery or configuration error."); }
    }
  }
  return { test, run };
}

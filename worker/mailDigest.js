import { composeDigest, isSendTime, minutesOfTime, unsubscribeSignature } from "../functions/src/email/emailCore.js";
import { previousMonth, composeMonthly, countMonth } from "../functions/src/email/monthlyCore.js";

const unpack = fields => Object.fromEntries(Object.entries(fields ?? {}).map(([k,v]) => [k,
  v.mapValue ? unpack(v.mapValue.fields) : v.integerValue != null ? Number(v.integerValue) :
    v.stringValue ?? v.booleanValue ?? v.timestampValue ?? v.doubleValue]));
const filter = (fieldPath, op, value) => ({ fieldFilter: { field: { fieldPath }, op, value } });
const range = (key, from, to) => [filter(key, "GREATER_THAN_OR_EQUAL", from), filter(key, "LESS_THAN_OR_EQUAL", to)];

export async function digests({ api, lookup, deliver, reserve, fs, secret }, time) {
  const query = async (path, collectionId, filters, limit, op = "AND", orderBy = undefined) => {
    const structuredQuery = { from: [{ collectionId }], limit, orderBy };
    if (filters.length) structuredQuery.where = filters.length === 1 ? filters[0] : { compositeFilter: { op, filters } };
    const rows = await api(fs + path + ":runQuery", { structuredQuery });
    return rows.filter(row => row.document).map(row => row.document);
  };
  const docs = await query("", "emailPrefs", ["daily","monthly"].map(key =>
    filter(key, "EQUAL", { booleanValue: true })), 100, "OR");
  let budget = 3;
  for (const doc of docs) {
    const uid = doc.name.split("/").at(-1);
    if (!/^[\w-]{1,128}$/.test(uid)) continue;
    try {
      const prefs = unpack(doc.fields);
      const zone = prefs.timeZone || "Asia/Kolkata";
      const format = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hourCycle: "h23",
        year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
      const parts = Object.fromEntries(format.formatToParts(time).map(p => [p.type,p.value]));
      const current = 60 * Number(parts.hour) + Number(parts.minute);
      const chosen = minutesOfTime(prefs.time);
      // Three people a run, so a popular time takes a few runs. Never past midnight, or it would be tomorrow's.
      // shortcut: 54 people per chosen time, move to a queue when more share one.
      if (current < chosen || !isSendTime(current, chosen, 180)) continue;
      const dayKey = [parts.year, parts.month, parts.day].join("-");
      const month = prefs.monthly === true ? previousMonth(dayKey) : null;
      const daily = prefs.daily === true && prefs.lastSentDay !== dayKey;
      const monthly = month && prefs.lastMonthlySent !== month.monthKey;
      if (!daily && !monthly) continue;
      // Each full daily + monthly pass costs at most 13 subrequests.
      if (budget-- <= 0) return;
      const user = await lookup({ localId: [uid] });
      if (!user?.email || user.disabled || !user.emailVerified) continue;
      const unsubscribeUrl = "https://udo-admin-api.udo-admin-worker.workers.dev/emailUnsubscribe?u=" +
        uid + "&s=" + unsubscribeSignature(uid, secret);
      const common = { name: user.displayName, unsubscribeUrl };
      // Claimed before anything is read, so one account that fails can't use up every run. Tied to this
      // exact version of the preferences, so an opt-out wins over a stale scan.
      const fields = { ...(daily && { lastSentDay: { stringValue: dayKey } }),
        ...(monthly && { lastMonthlySent: { stringValue: month.monthKey } }) };
      const params = new URLSearchParams({ "currentDocument.updateTime": doc.updateTime });
      for (const name of Object.keys(fields)) params.append("updateMask.fieldPaths", name);
      await api(fs + "/emailPrefs/" + uid + "?" + params, { fields }, "PATCH");
      const read = async (name, filters = []) => {
        const rows = await query("/users/" + uid, name, filters, 501);
        if (rows.length > 500) throw new Error("Digest scan limit exceeded");
        return rows.map(row => unpack(row.fields));
      };
      const habits = await read("habits");
      const out = [];
      if (daily) {
        // Newest first, or fifty finished tasks from long ago would hide today's.
        const tasks = (await query("/users/" + uid, "tasks", [filter("dueDate", "GREATER_THAN", { stringValue: "" }),
          filter("dueDate", "LESS_THAN_OR_EQUAL", { stringValue: dayKey })], 50, "AND",
        [{ field: { fieldPath: "dueDate" }, direction: "DESCENDING" }])).map(row => unpack(row.fields));
        const plans = await read("planner", [filter("date", "EQUAL", { stringValue: dayKey })]);
        out.push(composeDigest({ ...common, dayKey,
          tasks: tasks.filter(item => item.status !== "done" && !item.completed),
          habits: habits.filter(item => !(item.logs || item.completedDays || {})[dayKey]),
          plans: plans.filter(item => !item.completed),
        }));
      }
      if (monthly) {
        const dated = name => read(name, range("date", { stringValue: month.start }, { stringValue: month.end }));
        const tasks = await read("tasks", range("completedAt",
          { timestampValue: new Date(Date.parse(month.start) - 14 * 3600000).toISOString() },
          { timestampValue: new Date(Date.parse(month.end) + 38 * 3600000).toISOString() }));
        const counts = countMonth({ tasksDone: tasks.filter(t => t.completed || t.status === "done").length,
          habits, plans: await dated("planner"), expenses: await dated("expenses"), focusDays: await dated("focus") }, month);
        out.push(composeMonthly({ ...common, counts, label: month.label }));
      }
      for (const [i, content] of out.entries()) {
        if (content && await reserve()) await deliver(user.email, content, [uid, dayKey, i].join(":"), unsubscribeUrl);
      }
    } catch { console.warn("Skipped an email digest after a data or delivery error."); }
  }
}

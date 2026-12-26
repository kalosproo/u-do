// firestore.rules, for the database on Cloudflare. The two say the same thing and the same tests run
// against both (npm run test:rules, and rules.test.js here), so change them together.

const has = (fields, name) => Object.hasOwn(fields, name);
const only = (fields, ...names) => Object.keys(fields).every(name => names.includes(name));
const text = value => value?.stringValue;
const isText = value => typeof value?.stringValue === "string";
const isInt = value => value?.integerValue !== undefined;
const isNumber = value => isInt(value) || value?.doubleValue !== undefined;
const isBool = value => typeof value?.booleanValue === "boolean";
const isNull = value => value?.nullValue === null;
const number = value => Number(value.integerValue ?? value.doubleValue);
const entries = value => value?.mapValue ? value.mapValue.fields ?? {} : null;
const mapSize = value => Object.keys(entries(value)).length;

const matches = (value, pattern) => isText(value) && pattern.test(value.stringValue);
const between = (value, least, most) => isText(value) && value.stringValue.length >= least && value.stringValue.length <= most;
const label = (data, name, most) => !has(data, name) || between(data[name], 0, most);
const kinds = { bool: isBool, number: isNumber, map: value => entries(value) !== null };
const optional = (data, name, kind) => !has(data, name) || isNull(data[name]) || kinds[kind](data[name]);

const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const CLOCK = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

function expense(data) {
  return isInt(data.amountMinor) && number(data.amountMinor) > 0 && number(data.amountMinor) <= 10000000000
    && isNumber(data.amount) && number(data.amount) > 0 && number(data.amount) <= 100000000
    && text(data.currency) === "INR" && ["expense", "income"].includes(text(data.type))
    && between(data.title, 1, 120) && between(data.category, 1, 60) && matches(data.date, DAY);
}
function exam(data) {
  return only(data, "title", "date", "subject", "createdAt", "updatedAt")
    && between(data.title, 1, 80) && matches(data.date, DAY) && label(data, "subject", 40);
}
function lesson(data) {
  return only(data, "subject", "day", "start", "end", "room", "createdAt", "updatedAt")
    && between(data.subject, 1, 40) && isInt(data.day) && number(data.day) >= 0 && number(data.day) <= 6
    && matches(data.start, CLOCK) && matches(data.end, CLOCK) && text(data.end) > text(data.start)
    && label(data, "room", 30);
}
function grade(data) {
  return only(data, "subject", "title", "score", "outOf", "weight", "date", "createdAt", "updatedAt")
    && between(data.subject, 1, 40) && label(data, "title", 80)
    && isNumber(data.score) && number(data.score) >= 0
    && isNumber(data.outOf) && number(data.outOf) > 0 && number(data.outOf) <= 1000 && number(data.score) <= number(data.outOf)
    && (!has(data, "weight") || (isNumber(data.weight) && number(data.weight) > 0 && number(data.weight) <= 100))
    && (!has(data, "date") || matches(data.date, DAY));
}
function focusDay(data, day) {
  return only(data, "date", "minutes", "sessions", "subjects", "updatedAt") && DAY.test(day) && text(data.date) === day
    && isInt(data.minutes) && number(data.minutes) >= 0 && number(data.minutes) <= 1440
    && isInt(data.sessions) && number(data.sessions) >= 0 && number(data.sessions) <= 200
    && (!has(data, "subjects") || (entries(data.subjects) !== null && mapSize(data.subjects) <= 30));
}
const bounded = data => Object.keys(data).length <= 40;
function task(data) {
  return bounded(data) && label(data, "title", 500) && label(data, "status", 20) && label(data, "priority", 20)
    && label(data, "dueDate", 10) && label(data, "dueTime", 5)
    && (!has(data, "seriesId") || isNull(data.seriesId) || label(data, "seriesId", 100))
    && optional(data, "completed", "bool") && optional(data, "leadMinutes", "number") && optional(data, "repeat", "map")
    && (!has(data, "subtasks") || (data.subtasks.arrayValue?.values ?? (data.subtasks.arrayValue && []))?.length <= 30)
    && (!has(data, "repeat") || isNull(data.repeat) || mapSize(data.repeat) <= 10);
}
function plan(data) {
  return bounded(data) && label(data, "title", 500) && label(data, "date", 10) && label(data, "priority", 20)
    && optional(data, "completed", "bool") && optional(data, "order", "number");
}
function habit(data) {
  return bounded(data) && label(data, "title", 500) && label(data, "frequency", 20) && optional(data, "logs", "map")
    && (!has(data, "logs") || isNull(data.logs) || mapSize(data.logs) <= 4000);
}
function emailPrefs(data, uid) {
  return only(data, "uid", "daily", "monthly", "time", "timeZone", "updatedAt", "lastSentDay", "lastMonthlySent")
    && text(data.uid) === uid && isBool(data.daily) && (!has(data, "monthly") || isBool(data.monthly))
    && (!has(data, "time") || matches(data.time, /^[0-9]{2}:[0-9]{2}$/)) && label(data, "timeZone", 64);
}

// What each part of someone's workspace must look like, and the Free limit a new one counts toward.
const workspace = {
  expenses: { valid: expense, counts: "financeEntriesPerMonth", monthly: true },
  tasks: { valid: task, counts: "tasksActive" },
  planner: { valid: plan, counts: "plannerEventsPerMonth", monthly: true },
  habits: { valid: habit, counts: "habits" },
  exams: { valid: exam }, classes: { valid: lesson }, grades: { valid: grade }, focus: { valid: focusDay },
};

/** Free's limits. Anything missing means "allowed", so nobody is locked out by a record not written yet. */
function roomFor(uid, { counts, monthly }, read, now) {
  const free = read("planLimits/free");
  if (free?.enforced?.booleanValue !== true) return true;
  const billing = read("billing/" + uid);
  if (text(billing?.planId) === "pro" || Date.parse(billing?.grantedProUntil?.timestampValue) > now) return true;
  const cap = entries(free.limits)?.[counts];
  const usage = read("usageCounters/" + uid);
  if (!isInt(cap) || !usage) return true;
  // Months are counted on India's clock.
  const month = new Date(now + 330 * 60_000).toISOString().slice(0, 7);
  if (monthly && text(usage.monthKey) !== month) return true;
  return number(entries(usage.counters)?.[counts] ?? { integerValue: "0" }) < number(cap);
}

/**
 * Whether this caller may do this. `op` is get, list, create, update or delete; `parts` is the path, without
 * the last id for a list; `before` and `after` are the document's fields around a write; `read` looks up
 * another document's fields as they were before the write.
 */
export function allowed({ uid, token }, op, [top, id, sub, child, ...deeper], { before, after, read, now }) {
  if (deeper.length) return false;
  const signedIn = typeof uid === "string";
  const reading = op === "get" || op === "list";
  const saving = op === "create" || op === "update";
  const owner = signedIn && id === uid;

  if (sub !== undefined) {
    if (top === "users") {
      if (!owner || !Object.hasOwn(workspace, sub)) return false;
      if (!saving) return true;
      const rule = workspace[sub];
      return rule.valid(after, child) && (op === "update" || !rule.counts
        // Ticking a repeating task adds its next one, which is not something new.
        || (sub === "tasks" && isText(after.seriesId)) || roomFor(uid, rule, read, now));
    }
    if (top !== "profiles" || !signedIn) return false;
    const about = child === uid;
    const friend = () => read("profiles/" + id + "/friends/" + uid) !== null;
    if (sub === "shared") return owner || (reading && friend());
    if (sub === "requests") {
      if (reading) return owner;
      return op === "create" ? about && !owner && text(after.uid) === uid : op === "delete" && (owner || about);
    }
    if (sub === "outgoing") {
      if (reading) return owner;
      return saving ? owner && text(after.uid) === child : owner || about;
    }
    if (sub === "friends") {
      if (reading) return owner || about || friend();
      // The other half of an accept: only while their request to you is still there to prove they asked.
      return owner || (about && (op === "delete" || (op === "create" && read("profiles/" + uid + "/requests/" + id) !== null)));
    }
    return false;
  }

  // Every admin also signs in with a code from an authenticator app, which Firebase records on the token.
  const admin = signedIn && token?.admin === true && token.firebase?.sign_in_second_factor === "totp";
  switch (top) {
    case "users": return owner;
    case "profiles": {
      if (reading) return signedIn;
      // A card may only show a username and an invite code this account really holds.
      const holds = (name, ledger) => !has(after, name) || text(after[name]) === ""
        || (/^[^/]+$/.test(text(after[name]) ?? "") && text(read(ledger + "/" + text(after[name]))?.uid) === uid);
      return owner && saving && holds("username", "usernames") && holds("inviteCode", "inviteCodes");
    }
    case "usernames":
    case "inviteCodes": {
      if (!signedIn || reading) return signedIn;
      if (op !== "create" && text(before?.uid) !== uid) return false;
      return op === "delete" || (only(after, "uid") && text(after.uid) === uid
        && (op === "update" || top === "inviteCodes" || /^[a-z0-9_]{3,20}$/.test(id)));
    }
    case "consents":
      return reading ? owner || admin : saving && owner && text(after.uid) === uid && isInt(after.privacyVersion);
    case "appConfig": return reading && signedIn;
    case "emailPrefs": return owner && (!saving || emailPrefs(after, uid));
    case "pushSubscriptions": return owner && (!saving || text(after.uid) === uid);
    case "billing":
    case "usageCounters": return reading && (owner || admin);
    case "planLimits": return reading;
    case "subscriptions":
    case "payments":
    case "stats":
    case "activityEvents":
    case "errorLogs":
    case "webhookEvents":
    case "adminAuditLogs": return reading && admin;
    default: return false;
  }
}

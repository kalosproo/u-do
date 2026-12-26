const base = "https://u-do-sigma.vercel.app/api/calendarFeed";
const lifetime = 30 * 86400000;
const maxBytes = 128 * 1024;
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const json = (body, status = 200) => Response.json(body, { status, headers });
const missing = () => new Response("Not found", { status: 404, headers });
const random = () => crypto.randomUUID().replaceAll("-", "");

export async function handleCalendar(request, env, uid) {
  const url = new URL(request.url);
  const store = env.CALENDAR_STORE;
  if (request.method === "GET" && url.pathname === "/calendarFeed") {
    const id = url.searchParams.get("i");
    const key = url.searchParams.get("k");
    if (!/^[a-f0-9]{64}$/.test(id) || !/^[a-f0-9]{32}$/.test(key)) return missing();
    let objectId;
    try {
      objectId = store.idFromString(id);
    } catch {
      return missing();
    }
    return store.get(objectId).fetch("https://internal/?k=" + key);
  }
  if (request.method !== "POST" || url.pathname !== "/getCalendarFeedUrl") return missing();
  if (!uid) return json({ error: "Sign in required." }, 401);
  const length = Number(request.headers.get("content-length"));
  if (length > maxBytes) return json({ error: "Calendar too large." }, 413);
  const chunks = [];
  let bytes = 0;
  if (request.body) for await (const chunk of request.body) {
    bytes += chunk.byteLength;
    if (bytes > maxBytes) return json({ error: "Calendar too large." }, 413);
    chunks.push(chunk);
  }
  return store.get(store.idFromName(uid)).fetch("https://internal/", { method: "POST", body: new Blob(chunks) });
}

function escapeText(text) {
  return text.replace(/\p{Cc}/gu, " ").replace(/[\\,;]/g, "\\$&");
}

// Fold by UTF-8 byte length without splitting a Unicode code point.
function fold(line) {
  if (line.length <= 18) return line;
  let output = "", width = 0;
  for (const char of line) {
    const code = char.codePointAt(0);
    const length = code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
    if (width + length > 75) {
      output += "\r\n ";
      width = 1;
    }
    width += length;
    output += char;
  }
  return output;
}

function render(events) {
  if (!Array.isArray(events) || events.length > 500) throw new Error();
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//U.Do//Calendar feed//EN",
    "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:U.Do", "X-PUBLISHED-TTL:PT4H"];
  for (const { id, title, date, time, exam, completed } of events) {
    if (typeof id !== "string" || !id || id.length > 128 || typeof title !== "string" ||
      !title.trim() || title.length > 512 || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      new Date(date).toISOString().slice(0, 10) !== date) throw new Error();
    lines.push("BEGIN:VEVENT", "UID:" + (exam ? "exam-" : "plan-") + encodeURIComponent(id) + "@u-do", "DTSTAMP:" + stamp);
    const day = date.replaceAll("-", "");
    if (!exam && typeof time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      lines.push("DTSTART:" + day + "T" + time.replace(":", "") + "00", "DURATION:PT30M");
    } else lines.push("DTSTART;VALUE=DATE:" + day, "DURATION:P1D");
    lines.push("SUMMARY:" + (exam ? "Exam: " : completed ? "✓ " : "") + escapeText(title),
      "TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

// The public key is independent of the authenticated device's sync generation.
// A stale device cannot republish a revoked feed.
export class CalendarStore {
  constructor(state) {
    this.id = state.id.toString();
    this.storage = state.storage;
    this.sql = state.storage.sql;
  }

  async fetch(request) {
    if (request.method === "GET") {
      if (!this.sql.exec("SELECT 1 FROM sqlite_master WHERE name='feed'").toArray().length) return missing();
      const row = this.sql.exec("SELECT ics FROM feed WHERE key=? AND expires>?",
        new URL(request.url).searchParams.get("k"), Date.now()).toArray()[0];
      return row ? new Response(row.ics, { headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="u-do.ics"' } }) : missing();
    }
    const body = await request.json().catch(() => null);
    if (!["enable", "reset", "disable", "refresh"].includes(body?.action))
      return json({ error: "Unknown calendar action." }, 400);
    if (body.action === "disable") {
      await this.storage.deleteAll();
      return json({ ok: true });
    }
    this.sql.exec("CREATE TABLE IF NOT EXISTS feed (id INTEGER PRIMARY KEY, key TEXT, generation TEXT, ics TEXT, expires INTEGER)");
    const row = this.sql.exec("SELECT key, generation FROM feed WHERE expires>?", Date.now()).toArray()[0];
    if (body.action === "refresh" && (!row || row.generation !== body.generation))
      return json({ error: "Calendar expired or revoked." }, 410);
    let ics;
    try { ics = render(body.events); }
    catch { return json({ error: "Invalid or oversized calendar." }, 400); }
    const rotate = !row || body.action === "reset";
    const key = rotate ? random() : row.key;
    const generation = rotate ? random() : row.generation;
    const expires = Date.now() + lifetime;
    this.sql.exec("INSERT OR REPLACE INTO feed VALUES (1, ?, ?, ?, ?)", key, generation, ics, expires);
    await this.storage.setAlarm(expires);
    return body.action === "refresh" ? json({ ok: true }) : json({ url: base + "?i=" + this.id + "&k=" + key, generation });
  }

  async alarm() {
    if (!this.sql.exec("SELECT 1 FROM sqlite_master WHERE name='feed'").toArray().length) return;
    const row = this.sql.exec("SELECT expires FROM feed").toArray()[0];
    if (row && row.expires > Date.now()) await this.storage.setAlarm(row.expires);
    else await this.storage.deleteAll();
  }
}

export async function eraseCalendar(env, uid) {
  const store = env.CALENDAR_STORE;
  const response = await store.get(store.idFromName(uid)).fetch("https://internal/", {
    method: "POST", body: JSON.stringify({ action: "disable" }),
  });
  if (!response.ok) throw new Error("Calendar deletion failed.");
}

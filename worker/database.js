import { isDeepStrictEqual } from "node:util";
import { allowed } from "./databaseRules.js";
import {
  applyWrite, checkPrecondition, cleanFields, countAnswer, locate, orders, pathOf, Refusal, required, ROOT, runQuery, timestamp,
} from "./documents.js";
import { googleFetch } from "./google.js";

// U.Do's own database, on Cloudflare. It answers the same questions as Firestore, in the same words, so
// everything that used Firestore can use it. Nothing does until DATABASE_ENABLED is "true".
export const databaseOn = env => env.DATABASE_ENABLED === "true";
/** While everything is copied from one to the other, the server saves to neither. */
export const savingPaused = env => env.DATABASE_PAUSED === "true";

const store = env => env.DATABASE.getByName("main", { locationHint: "apac" });
const ask = (env, caller, body) => store(env).fetch("https://database.internal/", {
  method: "POST", body, headers: { "X-Caller": encodeURIComponent(JSON.stringify(caller)) },
});

/** A signed-in person's own access, from a token that has already been checked. */
export const personOf = claims => ({ uid: claims.sub, token: {
  admin: claims.admin, firebase: { sign_in_second_factor: claims.firebase?.sign_in_second_factor },
} });

/** From a browser or the Android app. No claims means signed out. */
export const askFromApp = (request, env, claims) => ask(env, claims ? personOf(claims) : {}, request.body);

/** From the server, which writes in Firestore addresses. Without a person, the privacy rules don't apply. */
export function askFromServer(env, url, { body } = {}, person = { server: true }) {
  const { path, action } = locate(new URL(url).pathname);
  return ask(env, person, `{"path":${JSON.stringify(path)},"action":"${action}","request":${body || "null"}}`);
}

const OWNER = ["move", "restore", "people", "forget"];
/** The owner's jobs from the admin site. */
export const runDatabase = (env, action, request) => ask(env, { server: true }, JSON.stringify({ action, request }));

const words = { 400: "INVALID_ARGUMENT", 403: "PERMISSION_DENIED", 404: "NOT_FOUND", 409: "ALREADY_EXISTS", 413: "INVALID_ARGUMENT" };
export const refuse = (code, message) => Response.json({ error: { code, message, status: words[code] ?? "UNAVAILABLE" } }, { status: code });
const forbidden = () => new Refusal(403, "Missing or insufficient permissions.");
const split = path => [path.slice(0, path.lastIndexOf("/")), path.slice(path.lastIndexOf("/") + 1)];
const HOUR = 3_600_000;
const WEEK = 168 * HOUR;

async function readBody(request, most) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > most) throw new Refusal(413, "Too much at once.");
    chunks.push(chunk);
  }
  return JSON.parse(await new Blob(chunks).text());
}

export class Database {
  constructor(state, env) {
    this.env = env;
    this.storage = state.storage;
    this.restart = () => state.abort("Restoring");
    this.sql = state.storage.sql;
    this.clock = 0;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS docs (parent TEXT, id TEXT, fields TEXT NOT NULL,
      created TEXT NOT NULL, updated TEXT NOT NULL, at TEXT, PRIMARY KEY (parent, id)) WITHOUT ROWID`);
    // The admin's lists are newest first. Without this, each look would read a whole collection.
    this.sql.exec("CREATE INDEX IF NOT EXISTS newest ON docs (parent, at) WHERE at IS NOT NULL");
    this.sql.exec("CREATE TABLE IF NOT EXISTS seen (week INTEGER, id TEXT, PRIMARY KEY (week, id)) WITHOUT ROWID");
    this.sql.exec("CREATE TABLE IF NOT EXISTS notes (name TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID");
    this.live = this.note("live");
  }

  note(name, value) {
    if (value !== undefined) this.sql.exec("INSERT OR REPLACE INTO notes VALUES (?, ?)", name, JSON.stringify(value));
    const [row] = this.sql.exec("SELECT value FROM notes WHERE name = ?", name);
    return row ? JSON.parse(row.value) : null;
  }

  /** Goes live only right after a check found every record the same while saving was paused. */
  mayAnswer() {
    if (!databaseOn(this.env) || this.live) return true;
    if (Date.now() - this.note("matched") > HOUR) return false;
    this.live = this.note("live", Date.now());
    return true;
  }

  async fetch(request) {
    try {
      const caller = JSON.parse(decodeURIComponent(request.headers.get("X-Caller")));
      const known = caller.server || caller.uid;
      const { path = "", action, request: body } = await readBody(request, known ? 10_000_000 : 10_000);
      if (OWNER.includes(action) && caller.server) return Response.json(await this[action](body));
      if (typeof path !== "string" || !["get", "batchGet", "commit", "runQuery", "runAggregationQuery"].includes(action))
        throw new Refusal(this.mayAnswer() ? 400 : 503, "Unknown operation.");
      if (!this.mayAnswer()) throw new Refusal(503, "This database hasn't been copied and checked.");
      return Response.json(this[action](caller, body ?? {}, path));
    } catch (error) {
      if (error instanceof Refusal) return refuse(error.status, error.message);
      if (error instanceof SyntaxError || error instanceof URIError) return refuse(400, "Invalid request.");
      console.error("Database failed", error?.message);
      return refuse(503, "The database is unavailable.");
    }
  }

  /** The time of this write. Always later than the last one, so every version of a document has its own. */
  tick() {
    this.clock = Math.max(Date.now() * 1000, this.clock + 1);
    return timestamp(new Date(Math.floor(this.clock / 1000)).toISOString().slice(0, 23) +
      String(this.clock % 1000).padStart(3, "0") + "Z");
  }

  unpack({ parent, id, fields, created, updated }) {
    return { name: ROOT + "/" + parent + "/" + id, fields: JSON.parse(fields), createTime: created, updateTime: updated };
  }

  read(path) {
    const [row] = this.sql.exec("SELECT * FROM docs WHERE parent = ? AND id = ?", ...split(path));
    return row ? this.unpack(row) : null;
  }

  save(path, { fields, createTime, updateTime }) {
    const json = JSON.stringify(fields);
    if (json.length > 600_000 && new TextEncoder().encode(json).length > 1_900_000)
      throw new Refusal(400, "The document is too large.");
    const [parent, id] = split(path);
    // Only top collections are ever listed by time. A date that isn't one sorts first, like Firestore's null.
    const at = parent.includes("/") || !fields.createdAt ? null : fields.createdAt.timestampValue ?? "";
    this.sql.exec("INSERT OR REPLACE INTO docs VALUES (?, ?, ?, ?, ?, ?)", parent, id, json, createTime, updateTime, at);
  }

  check(caller, op, parts, around = {}) {
    if (!caller.server && !allowed(caller, op, parts, {
      now: Date.now(), read: path => this.read(path)?.fields ?? null, ...around,
    })) throw forbidden();
  }

  get(caller, _, path) {
    pathOf(ROOT + "/" + path);
    this.check(caller, "get", path.split("/"));
    const doc = this.read(path);
    if (!doc) throw new Refusal(404, "Document not found.");
    return doc;
  }

  batchGet(caller, { documents }) {
    if (!Array.isArray(documents) || documents.length > 1000) throw new Refusal(400, "Invalid documents.");
    const readTime = this.tick();
    return documents.map(name => {
      const path = pathOf(name);
      this.check(caller, "get", path.split("/"));
      const found = this.read(path);
      return found ? { found, readTime } : { missing: name, readTime };
    });
  }

  /** All of the writes or none of them. Nothing else can run in between, so no lock is needed. */
  commit(caller, { writes, id }) {
    if (!Array.isArray(writes) || writes.length > 500) throw new Refusal(400, "Invalid writes.");
    if (savingPaused(this.env)) throw new Refusal(503, "Saving is paused for a few minutes.");
    const time = this.tick();
    const week = Math.floor(Date.now() / WEEK);
    const once = typeof id === "string" && id.length <= 64;
    if (once && this.sql.exec("SELECT 1 FROM seen WHERE week IN (?, ?) AND id = ?", week, week - 1, caller.uid + "/" + id).toArray().length)
      return { writeResults: writes.map(() => ({ updateTime: time })), commitTime: time };

    const staged = new Map();
    const conditions = [];
    const writeResults = writes.map(write => {
      const path = pathOf(write?.update?.name ?? write?.delete ?? write?.verify);
      const before = staged.has(path) ? staged.get(path) : this.read(path);
      const { fields, results } = applyWrite(before, write, time);
      const op = write.verify !== undefined ? "get" : !fields ? "delete" : before ? "update" : "create";
      this.check(caller, op, path.split("/"), { before: before?.fields ?? null, after: fields });
      conditions.push([before, write.currentDocument]);
      const same = before && fields && JSON.stringify(before.fields) === JSON.stringify(fields);
      if (!same) staged.set(path, fields && { name: before?.name, fields, createTime: before?.createTime ?? time, updateTime: time });
      return { updateTime: same ? before.updateTime : time, ...(results.length && { transformResults: results }) };
    });
    // After every privacy check, so a refusal never hints at what is stored.
    for (const [before, condition] of conditions) checkPrecondition(before, condition);
    this.storage.transactionSync(() => {
      for (const [path, doc] of staged) {
        if (doc) this.save(path, doc);
        else this.sql.exec("DELETE FROM docs WHERE parent = ? AND id = ?", ...split(path));
      }
      if (once) {
        this.sql.exec("DELETE FROM seen WHERE week < ?", week - 1);
        this.sql.exec("INSERT INTO seen VALUES (?, ?)", week, caller.uid + "/" + id);
      }
    });
    return { writeResults, commitTime: time };
  }

  /** The stored rows a query has to look at, as few as possible, and whether they come in its order. */
  * rows(parent, query) {
    const sort = orders(query);
    const [{ path, down }, second] = sort;
    const start = query.startAt?.values?.[0];
    const where = ["parent = ?"];
    const values = [parent];
    const add = (condition, value) => { where.push(condition); values.push(value); };
    let order = "";
    if (path === "__name__") {
      order = down ? "id DESC" : "id";
      if (start?.referenceValue) add(down ? "id <= ?" : "id >= ?", split(pathOf(start.referenceValue))[1]);
    } else if (path === "createdAt" && !parent.includes("/") && sort.length === 2 && second.down === down) {
      where.push("at IS NOT NULL");
      order = down ? "at DESC, id DESC" : "at, id";
      if (start?.timestampValue) add(down ? "at <= ?" : "at >= ?", timestamp(start.timestampValue));
      for (const { field, op, value } of required(query.where)) {
        if (field?.fieldPath !== "createdAt" || !value?.timestampValue || op === "EQUAL") continue;
        add(op.startsWith("GREATER") ? "at >= ?" : "at <= ?", timestamp(value.timestampValue));
      }
    }
    yield order !== "";
    // shortcut: any other query reads the whole collection, add an index if one passes 10,000 documents.
    for (const row of this.sql.exec(`SELECT * FROM docs WHERE ${where.join(" AND ")} ${order && "ORDER BY " + order}`, ...values))
      yield this.unpack(row);
  }

  /** Every document in collections of this name, wherever they are. Only account deletion asks for these. */
  * group(name) {
    for (const top of ["profiles", "rooms"]) {
      for (const row of this.sql.exec("SELECT * FROM docs WHERE parent > ? AND parent < ? AND parent LIKE ?",
        top + "/", top + "0", "%/" + name)) yield this.unpack(row);
    }
  }

  find(caller, query, path) {
    const [{ collectionId, allDescendants } = {}, ...more] = query?.from ?? [];
    if (more.length || typeof collectionId !== "string" || !collectionId || collectionId.includes("/"))
      throw new Refusal(400, "Invalid query.");
    if (path) pathOf(ROOT + "/" + path);
    if (allDescendants) {
      if (!caller.server || path) throw forbidden();
      return runQuery(this.group(collectionId), query);
    }
    const parent = path ? path + "/" + collectionId : collectionId;
    this.check(caller, "list", parent.split("/"));
    const rows = this.rows(parent, query);
    const inOrder = rows.next().value;
    return runQuery(rows, query, inOrder);
  }

  runQuery(caller, { structuredQuery }, path) {
    const readTime = this.tick();
    const found = this.find(caller, structuredQuery, path);
    return found.length ? found.map(document => ({ document, readTime })) : [{ readTime }];
  }

  runAggregationQuery(caller, { structuredAggregationQuery }, path) {
    const count = this.find(caller, structuredAggregationQuery?.structuredQuery, path).length;
    return [{ result: { aggregateFields: countAnswer(structuredAggregationQuery, count) }, readTime: this.tick() }];
  }

  /** Firebase itself, whichever database is live. */
  async firebase(action, body) {
    const response = await googleFetch({ GOOGLE_SERVICE_ACCOUNT: this.env.GOOGLE_SERVICE_ACCOUNT },
      "https://firestore.googleapis.com/v1/" + ROOT + ":" + action, { method: "POST", body: JSON.stringify(body) });
    if (!response.ok) throw new Refusal(503, "Firebase didn't answer. Nothing is lost: run this again.");
    return response.json();
  }

  /** Puts everything back as it was at a moment since the switch. Restoring the bookmark it gives undoes that. */
  async restore({ at }) {
    const undoing = /^[\w-]{40,200}$/.test(at);
    const time = Date.parse(at);
    if (!databaseOn(this.env) || !this.live || !(undoing || (time > this.live && time < Date.now())))
      throw new Refusal(409, "Choose a time between the switch and now.");
    if (!undoing && Date.now() - time > 29 * 24 * HOUR) throw new Refusal(409, "Only the last 29 days can be restored.");
    const bookmark = undoing ? at : await this.storage.getBookmarkForTime(time);
    const undo = await this.storage.onNextSessionRestoreBookmark(bookmark);
    setTimeout(this.restart, 1000);
    return { undo };
  }

  /** Everyone with something stored under their account. */
  people() {
    return this.sql.exec(`SELECT DISTINCT id FROM docs WHERE parent IN ('billing', 'consents', 'profiles', 'usageCounters', 'users')
      UNION SELECT DISTINCT substr(parent, 7, instr(substr(parent, 7), '/') - 1) FROM docs WHERE parent GLOB 'users/*/*'`)
      .toArray().map(({ id }) => id);
  }

  /** Removes what a restore brought back of deleted accounts, as worker/accountCore.js did. Payment records stay. */
  forget(gone) {
    this.storage.transactionSync(() => {
      for (const uid of gone) {
        const rooms = this.sql.exec("SELECT id FROM docs WHERE parent = 'rooms' AND json_extract(fields, '$.host.stringValue') = ?", uid)
          .toArray().map(({ id }) => id);
        for (const parent of ["users/" + uid, "profiles/" + uid, ...rooms.map(id => "rooms/" + id)])
          this.sql.exec("DELETE FROM docs WHERE parent = ? OR (parent > ? AND parent < ?)", parent, parent + "/", parent + "0");
        for (const id of [uid, ...rooms]) this.sql.exec("DELETE FROM docs WHERE id = ?", id);
        this.sql.exec(`DELETE FROM docs WHERE parent IN ('usernames', 'inviteCodes', 'activityEvents')
          AND json_extract(fields, '$.uid.stringValue') = ?`, uid);
      }
    });
    return {};
  }

  // Cloudflare allows 50 outside calls a run on the free plan. The admin site asks again from the cursor.
  async move({ cursor, how }) {
    if (how === "copy" && databaseOn(this.env))
      throw new Refusal(409, "This database is live, so Firebase's copy can't replace it.");
    if (how === "back" && !(databaseOn(this.env) && savingPaused(this.env)))
      throw new Refusal(409, "Copying back needs this database to be live, with saving paused.");
    if (!cursor) {
      this.note("report", { read: 0, different: 0 });
      this.note("matched", 0);
      if (how === "copy") {
        this.live = this.note("live", false);
        this.sql.exec("DELETE FROM docs");
      }
    }
    const report = this.note("report");
    const next = how === "back" && cursor !== "sent" && !cursor?.startsWith(ROOT)
      ? await this.sendBack(cursor ?? "", report) ?? "sent" : await this.readFirebase(cursor, how, report);
    this.note("report", report);
    const [{ stored }] = this.sql.exec("SELECT COUNT(*) AS stored FROM docs");
    const same = !report.different && report.read === stored;
    if (!next && how === "check" && same && savingPaused(this.env) && !databaseOn(this.env)) this.note("matched", Date.now());
    // Firebase has it all now, so this one mustn't be used again without a new check.
    if (!next && how === "back") this.live = this.note("live", false);
    return { ...report, stored, cursor: next, paused: savingPaused(this.env) };
  }

  /** Goes through Firebase's documents: keeps them, compares them, or removes the ones we no longer have. */
  async readFirebase(cursor, how, report) {
    let last = cursor?.startsWith(ROOT) ? ROOT + "/" + pathOf(cursor) : null;
    for (let page = 0; page < 20; page++) {
      const rows = await this.firebase("runQuery", { structuredQuery: {
        from: [{ allDescendants: true }], orderBy: [{ field: { fieldPath: "__name__" } }], limit: 200,
        startAt: last ? { before: false, values: [{ referenceValue: last }] } : undefined,
      } });
      const docs = rows.flatMap(row => row.document ?? []);
      const other = [];
      this.storage.transactionSync(() => {
        for (const doc of docs) {
          const path = pathOf(doc.name);
          const fields = cleanFields(doc.fields);
          const ours = how === "copy" ? null : this.read(path);
          if (how === "copy") this.save(path, { fields, createTime: timestamp(doc.createTime), updateTime: timestamp(doc.updateTime) });
          else if (!ours || (how === "check" && !isDeepStrictEqual(ours.fields, fields))) other.push({ delete: doc.name });
        }
      });
      if (how === "back" && other.length) await this.firebase("commit", { writes: other });
      report.read += docs.length;
      report.different += other.length;
      last = docs.at(-1)?.name;
      if (docs.length < 200) return null;
    }
    return last;
  }

  /** Writes our documents to Firebase, only the ones it doesn't have the same. */
  async sendBack(after, report) {
    for (let page = 0; page < 20; page++) {
      const docs = [...this.sql.exec("SELECT * FROM docs WHERE (parent, id) > (?, ?) ORDER BY parent, id LIMIT 100", ...split(after))]
        .map(row => this.unpack(row));
      if (!docs.length) return null;
      const answers = await this.firebase("batchGet", { documents: docs.map(doc => doc.name) });
      const theirs = new Map(answers.flatMap(({ found }) => found ? [[found.name, cleanFields(found.fields)]] : []));
      const writes = docs.filter(({ name, fields }) => !isDeepStrictEqual(theirs.get(name), fields))
        .map(({ name, fields }) => ({ update: { name, fields } }));
      if (writes.length) await this.firebase("commit", { writes });
      report.different += writes.length;
      after = pathOf(docs.at(-1).name);
    }
    return after;
  }
}

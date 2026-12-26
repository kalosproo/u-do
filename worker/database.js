import { isDeepStrictEqual } from "node:util";
import { allowed } from "./databaseRules.js";
import {
  applyWrite, checkPrecondition, cleanFields, countAnswer, locate, orders, pathOf, Refusal, required, ROOT, runQuery, timestamp,
} from "./documents.js";
import { googleFetch } from "./google.js";

// U.Do's own database, on Cloudflare. It answers the same questions as Firestore, in the same words, so
// everything that used Firestore can use it. Nothing does until DATABASE_ENABLED is "true".
export const databaseOn = env => env.DATABASE_ENABLED === "true";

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

/** Copies everything from Firestore, or compares the two, a part at a time. */
export const copyDatabase = (env, request) => ask(env, { server: true }, JSON.stringify({ action: "copy", request }));

const words = { 400: "INVALID_ARGUMENT", 403: "PERMISSION_DENIED", 404: "NOT_FOUND", 409: "ALREADY_EXISTS", 413: "INVALID_ARGUMENT" };
const refuse = (code, message) => Response.json({ error: { code, message, status: words[code] ?? "UNAVAILABLE" } }, { status: code });
const forbidden = () => new Refusal(403, "Missing or insufficient permissions.");
const split = path => [path.slice(0, path.lastIndexOf("/")), path.slice(path.lastIndexOf("/") + 1)];
const WEEK = 7 * 86_400_000;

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
    this.sql = state.storage.sql;
    this.clock = 0;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS docs (parent TEXT, id TEXT, fields TEXT NOT NULL,
      created TEXT NOT NULL, updated TEXT NOT NULL, at TEXT, PRIMARY KEY (parent, id)) WITHOUT ROWID`);
    // The admin's lists are newest first. Without this, each look would read a whole collection.
    this.sql.exec("CREATE INDEX IF NOT EXISTS newest ON docs (parent, at) WHERE at IS NOT NULL");
    this.sql.exec("CREATE TABLE IF NOT EXISTS seen (week INTEGER, id TEXT, PRIMARY KEY (week, id)) WITHOUT ROWID");
  }

  async fetch(request) {
    try {
      const caller = JSON.parse(decodeURIComponent(request.headers.get("X-Caller")));
      const known = caller.server || caller.uid;
      const { path = "", action, request: body } = await readBody(request, known ? 10_000_000 : 10_000);
      if (action === "copy" && caller.server) return Response.json(await this.copy(body));
      if (typeof path !== "string" || !["get", "batchGet", "commit", "runQuery", "runAggregationQuery"].includes(action))
        throw new Refusal(400, "Unknown operation.");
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

  async copy({ cursor, check }) {
    if (databaseOn(this.env)) throw new Refusal(409, "This database is live, so Firebase's copy can't replace it.");
    if (!cursor && !check) this.sql.exec("DELETE FROM docs");
    const report = { read: 0, different: 0, cursor: null };
    let last = cursor && ROOT + "/" + pathOf(cursor);
    // Cloudflare allows 50 outside calls a run on the free plan. The admin site asks again from the cursor.
    for (let page = 0; page < 20; page++) {
      const response = await googleFetch(this.env, "https://firestore.googleapis.com/v1/" + ROOT + ":runQuery", {
        method: "POST", body: JSON.stringify({ structuredQuery: {
          from: [{ allDescendants: true }], orderBy: [{ field: { fieldPath: "__name__" } }], limit: 200,
          startAt: last ? { before: false, values: [{ referenceValue: last }] } : undefined,
        } }),
      });
      if (!response.ok) throw new Refusal(503, "Couldn't read from Firebase.");
      const docs = (await response.json()).flatMap(row => row.document ?? []);
      this.storage.transactionSync(() => {
        for (const doc of docs) {
          const path = pathOf(doc.name);
          const fields = cleanFields(doc.fields);
          if (!check) this.save(path, { fields, createTime: timestamp(doc.createTime), updateTime: timestamp(doc.updateTime) });
          else if (!isDeepStrictEqual(this.read(path)?.fields, fields)) report.different++;
        }
      });
      report.read += docs.length;
      last = docs.at(-1)?.name;
      report.cursor = docs.length === 200 ? last : null;
      if (!report.cursor) break;
    }
    return { ...report, stored: this.sql.exec("SELECT COUNT(*) AS n FROM docs").one().n };
  }
}

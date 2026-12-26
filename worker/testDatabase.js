import { DatabaseSync } from "node:sqlite";
import { Database } from "./database.js";
import { locate } from "./documents.js";

/** The real database class on Node's own SQLite, for tests. */
export function testDatabase(env = {}, { abort, ...history } = {}) {
  const db = new DatabaseSync(":memory:");
  const store = new Database({ abort, storage: {
    ...history,
    sql: { exec(sql, ...values) {
      const rows = db.prepare(sql).all(...values);
      return Object.assign(rows, { toArray: () => rows, one: () => rows[0] });
    } },
    transactionSync: run => run(),
  } }, env);
  const ask = (caller, path, action, request) => store.fetch(new Request("https://database.internal/", {
    method: "POST", headers: { "X-Caller": encodeURIComponent(JSON.stringify(caller)) },
    body: JSON.stringify({ path, action, request }),
  }));
  return {
    db, ask, env: { DATABASE_ENABLED: "true", DATABASE: { getByName: () => ({
      fetch: (url, init) => store.fetch(new Request(url, { ...init, duplex: "half" })),
    }) } },
    /** For Firebase's own library: `caller` is who the request comes from. */
    answer(caller, url, body) {
      const { path, action } = locate(new URL(url).pathname);
      return ask(caller, path, action, JSON.parse(body));
    },
  };
}

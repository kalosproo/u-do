// Stands in for the emulator in rules.test.js: the same functions, answered by our own database.
import { deleteApp, initializeApp } from "firebase/app";
import { initializeFirestore, setLogLevel } from "firebase/firestore/lite";
import { testDatabase } from "./testDatabase.js";

export * from "firebase/firestore/lite";

setLogLevel("silent");
const { db, answer } = testDatabase();
const callers = [];
const apps = [];
globalThis.fetch = (url, { body }) => answer(callers[Number(new URL(url).port) - 1000], url, body);

function as(caller) {
  const host = "localhost:" + (999 + callers.push(caller));
  const app = initializeApp({ projectId: "u-do-0" }, host);
  apps.push(app);
  const firestore = initializeFirestore(app, { host, ssl: false });
  return { firestore: () => firestore };
}

export const initializeTestEnvironment = async () => ({
  authenticatedContext: (uid, token = {}) => as({ uid, token }),
  unauthenticatedContext: () => as({}),
  withSecurityRulesDisabled: run => run(as({ server: true })),
  clearFirestore: async () => db.exec("DELETE FROM docs"),
  cleanup: () => Promise.all(apps.map(deleteApp)),
});
export const assertSucceeds = promise => promise;
export async function assertFails(promise) {
  const error = await promise.then(() => null, reason => reason);
  if (error?.code !== "permission-denied") throw new Error("Expected a refusal, got " + (error ?? "success"));
}

// The same functions as "firebase/firestore", on U.Do's own database, so no page has to know. Firebase's light
// library still turns calls into requests; they go to our server instead of Google's. Sign-in stays with Firebase.
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import * as lite from "firebase/firestore/lite";

import { locate, pathOf } from "../../worker/documents.js";
import { ADDRESS, changeDatabase } from "./databaseSwitch.js";
import { offlineCopy, onlyOnce, unreachable } from "./offline.js";

export * from "firebase/firestore/lite";

// Firestore pushed changes at once. This looks again when something here changes, when the tab is
// opened, and this often in between.
const EVERY = 1000 * (import.meta.env.VITE_LIVE_SECONDS || 300);
const browserFetch = window.fetch.bind(window);

let account;
let offline;
let localAnswers = 0;

export function initializeFirestore(app, { localCache } = {}) {
  account = app;
  if (localCache) offline = offlineCopy(disk, send);
  // Under its own name the library finds no sign-in to wait for. send() adds it.
  return lite.getFirestore(initializeApp(app.options, "database"));
}
export const getFirestore = app => initializeFirestore(app);
export const persistentLocalCache = () => true;

async function signedIn() {
  const auth = getAuth(account);
  await auth.authStateReady();
  return auth.currentUser;
}

async function send(uid, path, action, request) {
  try {
    const user = await signedIn();
    // Someone else has signed in since, and this isn't theirs to send.
    if ((user?.uid ?? null) !== uid) return null;
    const response = await browserFetch(ADDRESS, {
      method: "POST", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(12_000),
      headers: { "Content-Type": "application/json", ...(user && { Authorization: "Bearer " + await user.getIdToken() }) },
      body: JSON.stringify({ path, action, request }),
    });
    const data = await response.json();
    // The server itself says this, not the database behind it: we are back on Firebase.
    if (response.status === 404 && typeof data.error === "string") {
      changeDatabase(false);
      return null;
    }
    return { status: response.status, data };
  } catch (error) {
    return error.code?.startsWith("auth/") && error.code !== "auth/network-request-failed"
      ? { status: 401, data: { error: { message: "Sign in again." } } } : null;
  }
}

async function answer(url, body) {
  const { path, action } = locate(new URL(url).pathname);
  const request = JSON.parse(body);
  const uid = (await signedIn())?.uid ?? null;
  const commit = action === "commit";
  if (commit && onlyOnce(request.writes)) request.id = crypto.randomUUID();
  let result;
  if (offline && uid) {
    result = await offline.ask(uid, path, action, request);
  } else {
    result = await send(uid, path, action, request);
    if (unreachable(result)) result = await send(uid, path, action, request);
  }
  if (!result) result = { status: 503, data: { error: { message: "The server can't be reached." } } };
  if (result.local) localAnswers++;
  if (commit && result.status === 200)
    for (const write of request.writes) changed(pathOf(write.update?.name ?? write.delete ?? write.verify));
  // The library tries a transaction again after a conflict, but only knows one by this number.
  const conflict = commit && result.status === 400 && request.writes.some(write => write.currentDocument?.updateTime);
  return new Response(JSON.stringify(result.data), {
    status: conflict ? 409 : result.status, headers: { "Content-Type": "application/json" },
  });
}

let hurryUntil = 0;
window.fetch = async (input, init) => {
  const url = String(input);
  if (url.startsWith("https://firestore.googleapis.com/v1/")) return answer(url, init.body);
  const response = await browserFetch(input, init);
  // These change someone's plan or counts on the server, and Razorpay confirms a little later.
  const [, name] = /\/(syncUsage|createProSubscription|confirmProSubscription|cancelProSubscription)$/.exec(url) ?? [];
  if (name) {
    if (name !== "syncUsage") hurryUntil = Date.now() + 5 * 60_000;
    for (const listener of listeners) if (listener.plan) listener.look();
  }
  return response;
};

const places = new WeakMap();
export function query(from, ...conditions) {
  const result = lite.query(from, ...conditions);
  places.set(result, places.get(from) ?? from.path);
  return result;
}

const listeners = new Set();
function changed(path) {
  for (const listener of listeners)
    if (listener.path === path || listener.path === path.slice(0, path.lastIndexOf("/"))) listener.look();
}
function lookAgain(older) {
  if (document.visibilityState !== "visible") return;
  for (const listener of listeners) {
    const wait = listener.lost ? Math.min(older, 15_000) : listener.plan && Date.now() < hurryUntil ? 5000 : older;
    if (Date.now() - listener.at >= wait) listener.look();
  }
}
let ticking;
async function tick() {
  if (offline) {
    const uid = (await signedIn())?.uid;
    if (uid && await offline.sendWaiting(uid)) lookAgain(0);
  }
  lookAgain(EVERY);
}
function start() {
  ticking ??= setInterval(tick, 5000);
  document.addEventListener("visibilitychange", () => lookAgain(30_000));
  window.addEventListener("online", () => { tick(); lookAgain(0); });
}

const REFUSED = ["permission-denied", "unauthenticated", "invalid-argument"];

export function onSnapshot(target, ...rest) {
  const { includeMetadataChanges } = typeof rest[0] === "function" ? {} : rest.shift();
  const [show, fail = console.error] = rest;
  const path = places.get(target) ?? target.path;
  let last = null;
  let turn = 0;
  const present = (snapshot, fromCache) => {
    const same = last && lite.snapshotEqual(last, snapshot);
    if (same && (!includeMetadataChanges || last.metadata.fromCache === fromCache)) return;
    last = Object.assign(snapshot, { metadata: { fromCache, hasPendingWrites: fromCache } });
    show(last);
  };
  const listener = {
    path, at: 0, lost: false, plan: /^(billing|usageCounters)\//.test(path),
    async look() {
      const mine = ++turn;
      const before = localAnswers;
      listener.at = Date.now();
      try {
        const snapshot = await (target.type === "document" ? lite.getDoc(target) : lite.getDocs(target));
        if (mine !== turn) return;
        listener.lost = localAnswers !== before;
        present(snapshot, listener.lost);
      } catch (error) {
        if (mine !== turn) return;
        if (REFUSED.includes(error.code)) {
          stop();
          fail(error);
          return;
        }
        listener.lost = true;
        if (last && !last.metadata.fromCache) present(Object.create(last), true);
      }
    },
  };
  const stop = () => {
    turn++;
    listeners.delete(listener);
  };
  if (!ticking) start();
  listeners.add(listener);
  listener.look();
  return stop;
}

/** For what has to be the server's own answer. Another read answered from the phone meanwhile fails it too. */
async function fromServer(read) {
  const before = localAnswers;
  const result = await read();
  if (localAnswers !== before) throw new lite.FirestoreError("unavailable", "The server can't be reached.");
  return result;
}
export const getDocsFromServer = wanted => fromServer(() => lite.getDocs(wanted));
export const getCountFromServer = lite.getCount;
export const runTransaction = (db, change, options) =>
  lite.runTransaction(db, transaction => fromServer(() => change(transaction)), options);

let opening;
async function onDisk(mode, run) {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("udo", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("accounts", { keyPath: "uid" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const transaction = (await opening).transaction("accounts", mode);
  const request = run(transaction.objectStore("accounts"));
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}
const disk = {
  load: uid => onDisk("readonly", store => store.get(uid)),
  save: record => onDisk("readwrite", store => store.put(record)),
};

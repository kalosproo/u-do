import { getDocsFromServer, limit, onSnapshot, query, where } from "firebase/firestore";
import { auth } from "./firebase";
import { examsCollection, plannerCollection } from "./paths";

const endpoint = import.meta.env.MODE === "app"
  ? "https://udo-admin-api.udo-admin-worker.workers.dev/getCalendarFeedUrl"
  : "/api/getCalendarFeedUrl";
const storageKey = uid => "udo-calendar:" + uid;
const change = "udo-calendar-change";
function remember(uid, generation) {
  if (generation) localStorage.setItem(storageKey(uid), generation);
  else localStorage.removeItem(storageKey(uid));
  window.dispatchEvent(new Event(change));
}

async function post(user, data) {
  if (!user || user !== auth.currentUser || import.meta.env.VITE_USE_EMULATORS === "true")
    throw new Error("Calendar sync requires a live session.");
  const token = await user.getIdToken();
  const response = await fetch(endpoint, {
    method: "POST", credentials: "omit", redirect: "error", signal: AbortSignal.timeout(20000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (auth.currentUser !== user) throw new Error("Session changed.");
  if (response.status === 410) {
    if (localStorage.getItem(storageKey(user.uid)) === data.generation) remember(user.uid, null);
    return;
  }
  if (!response.ok) throw new Error("Calendar sync unavailable.");
  return response.json();
}

function sources(uid) {
  const date = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  return [examsCollection(uid), plannerCollection(uid)].map(source =>
    query(source, where("date", ">=", date(-30)), where("date", "<=", date(180)), limit(501)));
}

function events(snapshots) {
  return snapshots.flatMap((snapshot, index) => snapshot.docs.map(doc => {
    const { title, date, time, completed } = doc.data();
    return { id: doc.id, title, date, time: index ? time : undefined, completed: !!completed, exam: index === 0 };
  }));
}

export async function getCalendarFeedUrl({ reset = false } = {}) {
  const user = auth.currentUser;
  const snapshots = await Promise.all(sources(user.uid).map(source => getDocsFromServer(source)));
  const data = await post(user, { action: reset ? "reset" : "enable", events: events(snapshots) });
  remember(user.uid, data.generation);
  return data.url;
}

export async function disableCalendar() {
  const user = auth.currentUser;
  await post(user, { action: "disable" });
  remember(user.uid, null);
}

// Only this browser's explicit opt-in installs Firestore listeners. Wait for
// both confirmed snapshots before replacing a calendar, even after reconnect.
export function watchCalendar(user) {
  let cleanup;
  function subscribe() {
    cleanup?.();
    let generation;
    try { generation = localStorage.getItem(storageKey(user.uid)); } catch { return; }
    if (!generation) return;
    let timer, stopped = false, sending = false, dirty = false;
    const snapshots = [null, null];
    async function flush() {
      if (stopped || sending || !snapshots.every(Boolean)) return;
      sending = true;
      dirty = false;
      try { await post(user, { action: "refresh", generation, events: events(snapshots) }); }
      catch { /* Retry on the next change or page load. */ }
      sending = false;
      if (dirty) flush();
    }
    const stops = sources(user.uid).map((source, i) => onSnapshot(source,
      { includeMetadataChanges: true }, snapshot => {
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        snapshots[i] = snapshot;
        dirty = true;
        clearTimeout(timer);
        timer = setTimeout(flush, 1000);
      }, () => { snapshots[i] = null; }));
    cleanup = () => {
      stopped = true;
      clearTimeout(timer);
      stops.forEach(stop => stop());
    };
  }
  const storage = event => { if (event.key === storageKey(user.uid) || !event.key) subscribe(); };
  window.addEventListener(change, subscribe);
  window.addEventListener("storage", storage);
  subscribe();
  return () => {
    cleanup?.();
    window.removeEventListener(change, subscribe);
    window.removeEventListener("storage", storage);
  };
}

export const webcalUrl = url => url.replace(/^https:\/\//, "webcal://");
export const googleCalendarUrl = url =>
  "https://calendar.google.com/calendar/r?cid=" + encodeURIComponent(webcalUrl(url));

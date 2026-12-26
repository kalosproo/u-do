import { auth } from "./firebase";

const interval = 30 * 60000;
const endpoint = import.meta.env.MODE === "app"
  ? "https://udo-admin-api.udo-admin-worker.workers.dev/syncUsage" : "/api/syncUsage";

export function watchUsage(user) {
  if (import.meta.env.VITE_USE_EMULATORS === "true") return;
  let last = 0;
  const controller = new AbortController();
  async function refresh() {
    if (document.visibilityState !== "visible" || !navigator.onLine || Date.now() - last < interval) return;
    last = Date.now();
    try {
      const token = await user.getIdToken();
      if (auth.currentUser !== user || controller.signal.aborted) return;
      const response = await fetch(endpoint, {
        method: "POST", credentials: "omit", redirect: "error",
        headers: { Authorization: "Bearer " + token },
        signal: controller.signal,
      });
      if (!response.ok) last -= interval - 5 * 60000;
    } catch {
      last -= interval - 5 * 60000;
    }
  }
  const timer = setInterval(refresh, 5 * 60000);
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("online", refresh);
  refresh();
  return () => {
    controller.abort();
    clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("online", refresh);
  };
}

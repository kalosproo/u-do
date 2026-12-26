import { IN_APP } from "../app/inApp";

/**
 * Installing U.Do.
 *
 * Android phones are offered the app itself. Chrome and Edge on a computer fire
 * `beforeinstallprompt`; it is kept here (the listener is registered when this
 * module first loads, from main.jsx) so a button can show the browser's own
 * install dialog later. Safari on iPhone has no such event — there the app
 * explains Share → Add to Home Screen.
 */

// shortcut: names one GitHub release, change it once a newer one is published.
export const APK_VERSION = "1.2";
export const APK_URL = `https://github.com/kalosproo/u-do/releases/download/v${APK_VERSION}/U.Do-${APK_VERSION}.apk`;

const DISMISS_KEY = "u_do_install_dismissed";
// Its own, so having closed the add-to-home-screen card doesn't hide the app.
export const APK_DISMISS_KEY = "u_do_apk_dismissed";
const QUIET_DAYS = 14;

export const dismissedRecently = (key = DISMISS_KEY) => {
  try {
    const at = Number(localStorage.getItem(key) || 0);
    return Date.now() - at < QUIET_DAYS * 86_400_000;
  } catch {
    return false;
  }
};

export const rememberDismissal = (key = DISMISS_KEY) => {
  try {
    localStorage.setItem(key, String(Date.now()));
  } catch {
    /* Hidden for this visit anyway. */
  }
};

let deferred = null;
const listeners = new Set();
const notify = () => listeners.forEach((listener) => listener());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    notify();
  });
}

export const subscribeInstall = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const isInstalled = () =>
  IN_APP ||
  (typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true));

export const isAndroid = () => typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

export const isIOS = () =>
  typeof navigator !== "undefined" &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

export const canPromptInstall = () => Boolean(deferred);

/** Shows the browser's install dialog. Resolves true if the person installed. */
export const promptInstall = async () => {
  if (!deferred) return false;
  const event = deferred;
  deferred = null;
  notify();
  event.prompt();
  const choice = await event.userChoice.catch(() => null);
  return choice?.outcome === "accepted";
};

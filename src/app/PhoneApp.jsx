import { useEffect } from "react";
import { App } from "@capacitor/app";
import { SystemBars, SystemBarsStyle } from "@capacitor/core";
import { useLocation, useNavigate } from "react-router-dom";

import { useAuth } from "../hooks/useAuth";
import { useFocus } from "../hooks/useFocus";
import { useTheme } from "../hooks/useTheme";
import { endOfStretch } from "../utils/focusTimer";
import "./browserGaps";
import { Phone } from "./phone";
import { askOnce, followReminders } from "./reminders";

/** Pressing Back closes whatever is open on top, as the Escape key does. */
const closeTop = () => {
  if (document.fullscreenElement) {
    document.exitFullscreen();
    return true;
  }
  const top = [...document.querySelectorAll("dialog[open], [role='dialog'], [role='menu'], .is-open")].at(-1);
  if (!top) return false;
  // A key made by a script doesn't close a native dialog; its own cancel event does.
  if (top.matches("dialog")) top.dispatchEvent(new Event("cancel", { cancelable: true }));
  else {
    const from = top.contains(document.activeElement) ? document.activeElement : top;
    from.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  }
  return true;
};

/** Everything that makes this an app rather than a page. Only in the app's own build. */
export default function PhoneApp() {
  const { user } = useAuth();
  const { theme } = useTheme();
  const session = useFocus()?.session;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const uid = user?.uid;

  useEffect(() => {
    Phone.ready();
    const opened = Phone.addListener("open", ({ url }) => navigate(url));
    return () => {
      opened.then((listener) => listener.remove());
    };
  }, [navigate]);

  useEffect(() => {
    const back = App.addListener("backButton", ({ canGoBack }) => {
      if (closeTop()) return;
      if (pathname !== "/" && canGoBack) navigate(-1);
      else App.minimizeApp();
    });
    return () => {
      back.then((listener) => listener.remove());
    };
  }, [navigate, pathname]);

  // The clock and battery: light on a dark page, dark on a light one.
  useEffect(() => {
    const dark = document.documentElement.dataset.theme === "dark";
    SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light });
  }, [theme]);

  useEffect(() => {
    if (!uid) {
      Phone.setReminders({ items: [] });
      return undefined;
    }
    askOnce(uid);
    return followReminders(uid);
  }, [uid]);

  useEffect(() => {
    if (!session || session.paused) Phone.setTimer({});
    else
      Phone.setTimer({
        label: session.phase === "break" ? "Break" : session.subject || "Focus",
        end: { at: session.endsAt, tag: "udo-focus", url: "/focus", ...endOfStretch(session) },
      });
  }, [session]);

  return null;
}

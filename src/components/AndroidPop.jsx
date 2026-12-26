import { useState } from "react";
import { useLocation } from "react-router-dom";
import { FiDownload, FiX } from "react-icons/fi";

import { APK_DISMISS_KEY, APK_URL, APK_VERSION, dismissedRecently, isAndroid, rememberDismissal } from "../services/install";
import "../styles/install.css";

/**
 * "Get the U.Do app", over / on Android phones, signed in or out, and for people
 * who only added the website to their home screen. Closing or
 * using it keeps it away for two weeks; the download is always in Settings.
 */
function AndroidPop() {
  const { pathname } = useLocation();
  const [hidden, setHidden] = useState(() => dismissedRecently(APK_DISMISS_KEY));
  const [started, setStarted] = useState(false);

  if (hidden || pathname !== "/" || !isAndroid()) return null;

  return (
    <section className="toast android-pop" aria-label="U.Do for Android">
      <img src="/icon-192.png" alt="" className="android-pop-icon" />
      <span className="toast-text" role="status">
        <strong>{started ? "Now open the file" : "Get the U.Do app"}</strong>
        <span>
          {started
            ? "It's in your downloads. If your phone asks, allow installs from this browser."
            : `Version ${APK_VERSION} for Android. Reminders pop up on time, even when it's closed.`}
        </span>
      </span>
      <button
        type="button"
        className="btn btn-icon"
        aria-label="Close"
        onClick={() => {
          rememberDismissal(APK_DISMISS_KEY);
          setHidden(true);
        }}
      >
        <FiX />
      </button>
      {started ? null : (
        <a
          className="btn btn-primary"
          href={APK_URL}
          onClick={() => {
            rememberDismissal(APK_DISMISS_KEY);
            setStarted(true);
          }}
        >
          <FiDownload /> Download APK
        </a>
      )}
    </section>
  );
}

export default AndroidPop;

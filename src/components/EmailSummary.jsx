import { useEffect, useState } from "react";

import { useAuth } from "../hooks/useAuth";
import { emailAvailable, readEmailPrefs, saveEmailPrefs } from "../services/emailPrefs";
import SettingRow from "./SettingRow";

const DEFAULT_TIME = "07:30";

/**
 * The opt-in morning summary email. Hidden until the deployment has email
 * switched on (appConfig/email), so nobody turns on something that can't send.
 * Works on any phone: unlike web push, email needs no home-screen install.
 */
function EmailSummary() {
  const { user } = useAuth();
  const [state, setState] = useState({ uid: null, available: false, daily: false, monthly: false, time: DEFAULT_TIME });
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    (async () => {
      const available = await emailAvailable();
      const prefs = available ? await readEmailPrefs(user.uid).catch(() => null) : null;
      if (!cancelled) {
        setState({ uid: user.uid, available, daily: prefs?.daily === true, monthly: prefs?.monthly === true, time: prefs?.time || DEFAULT_TIME });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  if (!user || state.uid !== user.uid || !state.available) return null;

  const google = (user.providerData || []).some((p) => p.providerId === "google.com");
  const confirmed = user.emailVerified || google;

  const save = async (patch) => {
    const next = { ...state, ...patch };
    setState(next);
    setNote("");
    try {
      await saveEmailPrefs(user.uid, next);
      if (patch.daily === true) setNote(`Done. The first one arrives tomorrow around ${next.time}.`);
      if (patch.monthly === true) setNote(`Done. The next one arrives on the 1st around ${next.time}.`);
    } catch {
      setNote("Couldn't save that. Try again.");
    }
  };

  if (!confirmed) {
    return (
      <SettingRow
        label="Morning email"
        help="Confirm your email address first. The banner at the top of the app sends the link."
      />
    );
  }

  return (
    <>
      <div className="setting-set">
        <SettingRow
          as="label"
          label="Email me a daily summary"
          help={`What's due, overdue and planned, and the habits to tick. Only on days with something on. Sent to ${user.email}, with a one-tap unsubscribe.`}
        >
          <input type="checkbox" checked={state.daily} onChange={(event) => save({ daily: event.target.checked })} />
        </SettingRow>
        <SettingRow
          as="label"
          label="Email me a monthly report"
          help="On the 1st: last month's tasks, focus time, habits and money."
        >
          <input type="checkbox" checked={state.monthly} onChange={(event) => save({ monthly: event.target.checked })} />
        </SettingRow>
      </div>
      {state.daily || state.monthly ? (
        <SettingRow label="Send it at">
          <span className="setting-times">
            <input type="time" value={state.time} aria-label="Summary time" onChange={(event) => save({ time: event.target.value || DEFAULT_TIME })} />
          </span>
        </SettingRow>
      ) : null}
      {note ? <p className="setting-status" role="status">{note}</p> : null}
    </>
  );
}

export default EmailSummary;

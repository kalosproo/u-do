import { IN_APP } from "../app/inApp";
import { usePush } from "../hooks/usePush";
import InstallCard from "./InstallCard";
import SettingRow from "./SettingRow";

/**
 * Each reminder has its own rhythm, and the copy says what it is.
 *
 * A switch labelled only "Tasks" gives no way to predict what turning it on
 * costs you. One that says "every 30 minutes until they're done" does, which
 * is the difference between a reminder someone keeps and one they block.
 */
const TYPES = [
  {
    key: "tasks",
    label: "Tasks",
    note: "Every 30 minutes until everything due is done. Overdue tasks count.",
  },
  {
    key: "habits",
    label: "Habits",
    note: "Every hour until the day's habits are ticked.",
  },
  {
    key: "planner",
    label: "Today's plan",
    note: "Once, when the window opens, listing what you planned for today.",
  },
  {
    key: "exams",
    label: "Exams",
    note: "Once a day, a week, three days, two days and a day before each exam, with your study time for it.",
  },
  {
    key: "friends",
    label: "Friends",
    note: "Friend requests, as they happen. Ignores the window.",
  },
].filter(({ key }) => !IN_APP || key !== "friends"); // These come from the server, which can't reach the app yet.

function NotificationSettings() {
  const {
    loading,
    availability,
    enabled,
    start,
    end,
    types,
    busy,
    error,
    enable,
    disable,
    update,
    device,
    test,
    sendTest,
  } = usePush();

  if (loading) return <p className="setting-wait panel-note">Checking reminders on this device…</p>;

  const problem = error ? <p className="page-error" role="alert">{error}</p> : null;

  if (availability !== "available") {
    return (
      <>
        <SettingRow label="Reminders" help={unavailableCopy(availability)}>
          {availability === "ios-not-installed" ? <InstallCard inline /> : null}
        </SettingRow>
        {problem}
      </>
    );
  }

  return (
    <>
      <SettingRow
        label="Reminders"
        help={
          IN_APP
            ? "Nudges that keep coming until the thing is actually done, inside a window you set. This phone rings them itself, even with no internet. Ticked something on another device? Open the app once so it knows."
            : "Nudges that keep coming until the thing is actually done, inside a window you set. Turning this off deletes the token your browser gave us."
        }
      >
        <button
          type="button"
          className={enabled ? "btn" : "btn btn-primary"}
          onClick={enabled ? disable : enable}
          disabled={busy}
        >
          {busy ? "Working…" : enabled ? "Turn reminders off" : "Turn reminders on"}
        </button>
      </SettingRow>

      {problem}

      {enabled && device === "needs-permission" ? (
        <SettingRow
          label="This device"
          help="Reminders are on for your account, but this device hasn't been allowed to show them yet."
        >
          <button type="button" className="btn btn-primary" onClick={enable} disabled={busy}>
            Turn on for this device
          </button>
        </SettingRow>
      ) : null}

      {enabled ? (
        <>
          <SettingRow
            label="Remind me between"
            help="Nothing is sent outside this. Repeating reminders without an end is how you get a notification at 3am."
          >
            <span className="setting-times">
              <input
                type="time"
                value={start}
                aria-label="Reminders start"
                onChange={(event) => update({ start: event.target.value })}
              />
              <span aria-hidden="true">and</span>
              <input
                type="time"
                value={end}
                aria-label="Reminders end"
                onChange={(event) => update({ end: event.target.value })}
              />
            </span>
          </SettingRow>

          <div className="setting-set">
            {TYPES.map(({ key, label, note }) => (
              <SettingRow key={key} as="label" label={label} help={note}>
                <input
                  type="checkbox"
                  checked={types[key] !== false}
                  onChange={(event) => update({ types: { ...types, [key]: event.target.checked } })}
                />
              </SettingRow>
            ))}
          </div>

          <SettingRow
            label="Check they reach you"
            help={test.state === "done" ? <span role="status">{testCopy(test.result)}</span> : "Sends one notification now."}
          >
            <button type="button" className="btn" onClick={sendTest} disabled={test.state === "sending"}>
              {test.state === "sending" ? "Sending…" : "Send a test"}
            </button>
          </SettingRow>
        </>
      ) : null}
    </>
  );
}

function testCopy(result) {
  if (!result) return "";
  if (result.ok && result.sent > 0) {
    const devices = result.sent === 1 ? "1 device" : `${result.sent} devices`;
    return `Sent to ${devices}. It should appear within a minute. If it doesn't, check that notifications for U.Do (or your browser) are allowed in your phone's settings, and that Focus or Do Not Disturb is off.`;
  }
  if (result.ok && result.devices === 0) {
    return "No device is registered for reminders. Turn reminders off, then on again on this device.";
  }
  if (result.ok) {
    return "The devices on record no longer accept notifications, so they were removed. Turn reminders off, then on again on this device.";
  }
  if (result.reason === "too-soon") return "Give it a few seconds before sending another test.";
  if (result.reason === "server") return "Couldn't reach U.Do's reminder service right now. Try again in a little while.";
  return result.message || "The test couldn't be sent.";
}

function unavailableCopy(availability) {
  switch (availability) {
    case "ios-not-installed":
      return "On iPhone and iPad, Safari only delivers notifications once U.Do is on your Home Screen. Tap Share, then Add to Home Screen, open U.Do from there, and this will be ready to switch on.";
    case "not-configured":
      return "Reminders aren't set up on this deployment yet: it's missing its web push key.";
    default:
      return "This browser doesn't support web notifications. Chrome, Edge, Firefox and Safari 16.4+ all do.";
  }
}

export default NotificationSettings;

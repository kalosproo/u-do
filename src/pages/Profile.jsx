import { useMemo, useRef, useState } from "react";
import { FiDownload } from "react-icons/fi";
import { IN_APP } from "../app/inApp";
import { APK_URL, APK_VERSION, isIOS } from "../services/install";
import { useAuth } from "../hooks/useAuth";
import { useAuthGuard } from "../hooks/useAuthGuard";
import { useFocus } from "../hooks/useFocus";
import { useTheme } from "../hooks/useTheme";
import { todayKey } from "../utils/dateKeys";
import { resolveUserPhoto } from "../utils/profilePhoto";
import { saveFile } from "../utils/saveFile";
import {
  clearWorkspace,
  exportWorkspace,
  importWorkspace,
  inspectBackup,
} from "../services/workspace";
import NotificationSettings from "../components/NotificationSettings";
import DeleteAccount from "../components/DeleteAccount";
import PlanCard from "../components/PlanCard";
import SecurityCard from "../components/SecurityCard";
import EmailSummary from "../components/EmailSummary";
import CalendarSync from "../components/CalendarSync";
import AchievementsPanel from "../components/AchievementsPanel";
import InstallCard from "../components/InstallCard";
import SettingRow from "../components/SettingRow";
import { readLimits } from "../services/planLimits";
import "../styles/profile.css";

const IMPORT_MODE_OPTIONS = [
  ["merge", "Keep newer", "Existing entries stay if they were changed more recently than the backup."],
  ["replace", "Overwrite", "The backup wins for every entry it contains."],
];

const PALETTE_OPTIONS = [
  ["mono", "Monochrome"],
  ["colour", "Colour"],
];

const SECTIONS = [
  ["you", "You"],
  ["look", "Appearance"],
  ["reminders", "Reminders and email"],
  ["devices", "App and devices"],
  ["plan", "Plan"],
  ["data", "Your data"],
  ["security", "Security"],
  ["leaving", "Clear or delete"],
];

const Group = ({ id, title, children }) => (
  <section className="panel settings" id={id} aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`}>{title}</h2>
    {children}
  </section>
);

const SECTION_LABEL = {
  tasks: "Tasks",
  planner: "Planner entries",
  expenses: "Transactions",
  habits: "Habits",
};

function Profile() {
  const { user } = useAuth();
  const requireUser = useAuthGuard();
  const { palette, setPalette } = useTheme();
  const fileInputRef = useRef(null);

  const [status, setStatus] = useState({ tone: "", text: "", at: "data" });
  const [busyAction, setBusyAction] = useState("");
  const [pendingImport, setPendingImport] = useState(null);
  const [importMode, setImportMode] = useState("merge");

  const userName = user?.displayName || user?.email?.split("@")[0] || "U.Do User";
  const photo = useMemo(() => resolveUserPhoto(user), [user]);
  const avatarFallback = userName.trim().charAt(0).toUpperCase();

  const since = user?.metadata?.creationTime
    ? new Date(user.metadata.creationTime).toLocaleDateString(undefined, { month: "long", year: "numeric" })
    : "";
  const focusLog = useFocus()?.log;
  const focusHours = useMemo(
    () => Math.floor(Object.values(focusLog || {}).reduce((sum, day) => sum + (day.minutes || 0), 0) / 60),
    [focusLog]
  );

  // `at` is the group that acted, so the answer shows up beside the button.
  const say = (tone, text, at = "data") => setStatus({ tone, text, at });
  const statusFor = (group) =>
    status.text && status.at === group ? (
      <p className={`setting-status ${status.tone ? `is-${status.tone}` : ""}`} role="status">{status.text}</p>
    ) : null;

  const handleExport = async () => {
    const currentUser = requireUser();
    if (!currentUser) return;

    setBusyAction("export");
    say("", "Preparing your backup…");

    try {
      const payload = {
        exportedAt: new Date().toISOString(),
        user: { uid: currentUser.uid, name: userName, email: currentUser.email || "" },
        data: await exportWorkspace(currentUser.uid),
      };

      await saveFile(`u-do-backup-${currentUser.uid}-${todayKey()}.json`, JSON.stringify(payload, null, 2), "application/json");

      say("success", IN_APP ? "Your backup is ready." : "Export complete. Check your downloads.");
    } catch (error) {
      say("error", error?.message || "Failed to export your data.");
    } finally {
      setBusyAction("");
    }
  };

  // Read and validate first; nothing is written until the summary is confirmed.
  const handleFileChosen = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!requireUser() || !file) return;

    if (!/\.json$/i.test(file.name)) {
      say("error", "Pick the .json backup file that Export produced.");
      return;
    }

    try {
      const raw = await file.text();
      setPendingImport({ raw, name: file.name, ...inspectBackup(raw) });
      say("", "");
    } catch (error) {
      setPendingImport(null);
      say("error", error?.message || "Couldn't read that file.");
    }
  };

  const confirmImport = async () => {
    const currentUser = requireUser();
    if (!currentUser || !pendingImport) return;

    setBusyAction("import");

    try {
      const result = await importWorkspace(currentUser.uid, pendingImport.raw, { mode: importMode });
      setPendingImport(null);

      const kept = result.skippedTotal
        ? `, kept ${result.skippedTotal} newer local ${result.skippedTotal === 1 ? "entry" : "entries"}`
        : "";
      // Dropping a row without saying so would be worse than refusing the file.
      const refused = result.rejectedTotal
        ? `, skipped ${result.rejectedTotal} ${result.rejectedTotal === 1 ? "entry" : "entries"} that couldn't be stored`
        : "";
      say("success", `Imported ${result.total} record${result.total === 1 ? "" : "s"}${kept}${refused}.`);
    } catch (error) {
      const atLimit = error?.code === "permission-denied" && readLimits().some(({ used, cap }) => used >= cap);
      say("error", atLimit
        ? "You've reached a Free limit, so not everything was imported."
        : error?.message || "Import failed. Nothing else was changed.");
    } finally {
      setBusyAction("");
    }
  };

  const handleClear = async () => {
    const currentUser = requireUser();
    if (!currentUser) return;

    const typed = window.prompt(
      "This permanently deletes every task, habit, planner entry and transaction in this account, on every device. It can't be undone.\n\nType DELETE to confirm."
    );

    if (typed !== "DELETE") {
      if (typed !== null) say("", "Nothing was deleted.", "leaving");
      return;
    }

    setBusyAction("clear");
    say("", "Clearing your workspace…", "leaving");

    try {
      await clearWorkspace(currentUser.uid);
      say("success", "All workspace data cleared.", "leaving");
    } catch (error) {
      say("error", error?.message || "Failed to clear your data.", "leaving");
    } finally {
      setBusyAction("");
    }
  };

  const busy = busyAction !== "";

  return (
    <section className="page profile-page settle">
      <header className="person" id="you">
        {photo ? (
          <img src={photo} alt="" className="person-photo" />
        ) : (
          <span className="person-photo" aria-hidden="true">{avatarFallback}</span>
        )}
        <div className="person-text">
          <h1>{userName}</h1>
          <p>{user?.email || "Signed in"}</p>
          {since ? (
            <p>
              Here since {since}
              {focusHours ? `, with ${focusHours} hour${focusHours === 1 ? "" : "s"} of focus so far` : ""}.
            </p>
          ) : null}
        </div>
      </header>

      <AchievementsPanel />

      <div className="profile-body">
        <nav className="profile-nav" aria-label="Settings">
          {SECTIONS.map(([id, label]) => (
            <a key={id} href={`#${id}`}>{label}</a>
          ))}
        </nav>

        <div className="profile-groups">
          <Group id="look" title="Appearance">
            <SettingRow
              label="Colours"
              help={`The theme bar in the menu has ${palette === "colour" ? "Dark, Light and Glass, in soft colour" : "Black, White and Glass"}. Kept on this device.`}
            >
              <div className="toolbar" role="group" aria-label="Colours">
                {PALETTE_OPTIONS.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={palette === value}
                    className={`chip ${palette === value ? "active" : ""}`}
                    onClick={(event) => setPalette(value, event.currentTarget)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </SettingRow>
          </Group>

          <Group id="reminders" title="Reminders and email">
            <NotificationSettings />
            <EmailSummary />
          </Group>

          <Group id="devices" title="App and devices">
            {IN_APP || isIOS() ? null : (
              <SettingRow
                label={`Android app ${APK_VERSION}`}
                help="Reminders pop up on time, even with U.Do closed. Download it on your phone, then open the file."
              >
                <a className="btn" href={APK_URL}>
                  <FiDownload /> Download APK
                </a>
              </SettingRow>
            )}
            <InstallCard row />
            <CalendarSync />
          </Group>

          <PlanCard />

          <Group id="data" title="Your data">
            <SettingRow label="Export" help="Saves a JSON backup of your tasks, habits, planner and transactions.">
              <button type="button" className="btn" onClick={handleExport} disabled={busy}>
                {busyAction === "export" ? "Exporting…" : "Export data"}
              </button>
            </SettingRow>

            <SettingRow
              label="Import"
              help="Restores a backup into this account. You see what's in it, and choose what happens to entries you already have, before anything is written."
            >
              <button
                type="button"
                className="btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
              >
                Import data
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="upload-input"
                onChange={handleFileChosen}
              />
            </SettingRow>

            {pendingImport ? (
              <div className="import">
                <div className="setting-text">
                  <strong>{pendingImport.name}</strong>
                  {pendingImport.exportedAt ? (
                    <span className="panel-note">
                      Exported {new Date(pendingImport.exportedAt).toLocaleString()}
                    </span>
                  ) : null}
                </div>

                <dl className="facts">
                  {Object.entries(pendingImport.counts).map(([name, count]) => (
                    <div key={name}>
                      <dt>{SECTION_LABEL[name] || name}</dt>
                      <dd>{count}</dd>
                    </div>
                  ))}
                </dl>

                <div className="field">
                  <span>If an entry already exists</span>
                  <div className="toolbar">
                    {IMPORT_MODE_OPTIONS.map(([value, label, hint]) => (
                      <button
                        key={value}
                        type="button"
                        title={hint}
                        aria-pressed={importMode === value}
                        className={`chip ${importMode === value ? "active" : ""}`}
                        onClick={() => setImportMode(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="panel-note">
                    {IMPORT_MODE_OPTIONS.find(([value]) => value === importMode)?.[2]}
                  </p>
                </div>

                <div className="setting-actions">
                  <button type="button" className="btn btn-primary" onClick={confirmImport} disabled={busy}>
                    {busyAction === "import"
                      ? "Importing…"
                      : `Import ${pendingImport.total} record${pendingImport.total === 1 ? "" : "s"}`}
                  </button>
                  <button type="button" className="btn" onClick={() => setPendingImport(null)} disabled={busy}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}

            {statusFor("data")}
          </Group>

          <Group id="security" title="Security">
            <SecurityCard />
          </Group>

          <Group id="leaving" title="Clear or delete">
            <SettingRow
              label="Clear all data"
              help="Permanently removes every task, habit, planner entry and transaction in this account, on every device. Your account, friends and plan stay. It can't be undone, and we can't restore it for you, so export your data first if you might want any of it back."
            >
              <button type="button" className="btn btn-danger" onClick={handleClear} disabled={busy}>
                {busyAction === "clear" ? "Clearing…" : "Clear all data"}
              </button>
            </SettingRow>
            {statusFor("leaving")}

            <DeleteAccount />
          </Group>
        </div>
      </div>
    </section>
  );
}

export default Profile;

import { useEffect, useState } from "react";
import { FiDownload, FiX } from "react-icons/fi";

import { canPromptInstall, isInstalled, isIOS, promptInstall, subscribeInstall } from "../services/install";
import InstallGuide from "./InstallGuide";
import SettingRow from "./SettingRow";
import "../styles/install.css";

const DISMISS_KEY = "u_do_install_dismissed";
const QUIET_DAYS = 14;
const HELP = "Opens full screen like an app, and lets reminders reach you.";

const dismissedRecently = () => {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return Date.now() - at < QUIET_DAYS * 86_400_000;
  } catch {
    return false;
  }
};

const onPhone = () => typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches;

/**
 * "Install U.Do", on Home, on phones that haven't installed it. Android gets
 * the browser's own install dialog; iPhone gets the three-step guide. Closing
 * it keeps it away for two weeks. Profile shows it whenever installing is
 * possible: `inline` is just the button, inside Reminders on iPhone, where push
 * needs the install; `row` is a setting of its own everywhere else.
 */
function InstallCard({ inline = false, row = false }) {
  const settled = inline || row;
  const [, setTick] = useState(0);
  const [hidden, setHidden] = useState(() => !settled && dismissedRecently());
  const [guide, setGuide] = useState(false);

  useEffect(() => subscribeInstall(() => setTick((n) => n + 1)), []);

  const ios = isIOS();
  const promptable = canPromptInstall();
  if (isInstalled() || hidden || (!ios && !promptable) || (!settled && !onPhone()) || (row && ios)) return null;

  const install = async () => {
    if (ios) setGuide(true);
    else await promptInstall();
  };

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* Hidden for this visit anyway. */
    }
    setHidden(true);
  };

  const button = (
    <button type="button" className="btn btn-primary" onClick={install}>
      <FiDownload /> {ios ? "Show me how" : "Install U.Do"}
    </button>
  );

  return (
    <>
      {inline ? (
        button
      ) : row ? (
        <SettingRow label="Install U.Do" help={HELP}>{button}</SettingRow>
      ) : (
        <section className="panel install-card" aria-label="Install U.Do">
          <img src="/icon-192.png" alt="" className="install-card-icon" />
          <div className="install-card-copy">
            <strong>Install U.Do on your phone</strong>
            <span className="panel-note">{HELP}</span>
          </div>
          <div className="install-card-actions">
            {button}
            <button type="button" className="btn btn-icon" onClick={dismiss} aria-label="Not now">
              <FiX />
            </button>
          </div>
        </section>
      )}
      {guide ? <InstallGuide onClose={() => setGuide(false)} /> : null}
    </>
  );
}

export default InstallCard;

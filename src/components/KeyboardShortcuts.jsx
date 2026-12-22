import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import Sheet from "./Sheet";

const isTypingTarget = (target) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
const destinations = { t: "/tasks", h: "/habits", p: "/planner", f: "/finance", r: "/friends" };
const MOD = /Mac|iP/.test(navigator.platform) ? "⌘" : "Ctrl";
const SHORTCUTS = [
  [[MOD, "K"], "Open command palette"],
  [["G", "T"], "Go to Tasks"],
  [["G", "H"], "Go to Habits"],
  [["G", "P"], "Go to Planner"],
  [["G", "F"], "Go to Finance"],
  [["G", "R"], "Go to Friends"],
  [["Esc"], "Close a dialog"],
];

export default function KeyboardShortcuts() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const pendingGo = useRef(false);
  const close = () => setOpen(false);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (isTypingTarget(event.target)) return;
      if (event.key === "Escape") { pendingGo.current = false; close(); return; }
      if (event.key === "?" && !event.metaKey && !event.ctrlKey) { event.preventDefault(); setOpen(true); return; }
      if (pendingGo.current) {
        pendingGo.current = false;
        const path = destinations[event.key.toLowerCase()];
        if (path) { event.preventDefault(); navigate(path); }
        return;
      }
      if (event.key.toLowerCase() === "g" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        pendingGo.current = true;
        window.setTimeout(() => { pendingGo.current = false; }, 900);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  if (!open) return null;
  return (
    <Sheet label="Keyboard shortcuts" onClose={close} line={<h2>Move through U.Do faster</h2>}>
      <dl className="shortcut-list">
        {SHORTCUTS.map(([keys, does]) => (
          <div key={does}>
            <dt>{does}</dt>
            <dd>{keys.map((key) => <kbd key={key}>{key}</kbd>)}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}

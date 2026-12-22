import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import Sheet from "./Sheet";

const NAVIGATION = [
  ["Home", "/", "Overview of your life"],
  ["Tasks", "/tasks", "All tasks and priorities"],
  ["Habits", "/habits", "Recurring progress"],
  ["Planner", "/planner", "Your schedule"],
  ["Finance", "/finance", "Transactions and spending"],
  ["Friends", "/friends", "Accountability with friends"],
  ["Profile", "/profile", "Profile and account"],
];

export default function CommandPalette() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const commands = useMemo(
    () => [
      { label: "Capture something", hint: "Task, habit, or transaction", run: () => window.dispatchEvent(new Event("udo:quick-capture")) },
      { label: "Create a task", hint: "Open Tasks", run: () => navigate("/tasks") },
      { label: "Create a habit", hint: "Open Habits", run: () => navigate("/habits") },
      { label: "Add a transaction", hint: "Open Finance", run: () => navigate("/finance") },
      { label: "Create a plan", hint: "Open Planner", run: () => navigate("/planner") },
      ...NAVIGATION.map(([label, path, hint]) => ({ label: `Go to ${label}`, hint, run: () => navigate(path) })),
    ],
    [navigate]
  );
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return term ? commands.filter((command) => `${command.label} ${command.hint}`.toLowerCase().includes(term)) : commands;
  }, [commands, query]);

  const close = () => { setOpen(false); setQuery(""); setActiveIndex(0); };
  const execute = (command) => { close(); command.run(); };

  useEffect(() => {
    const onOpen = () => setOpen(true);
    const onKeyDown = (event) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      onOpen();
    };
    window.addEventListener("udo:command-palette", onOpen);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("udo:command-palette", onOpen);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  if (!open) return null;

  const selectedIndex = Math.min(activeIndex, Math.max(matches.length - 1, 0));
  const onKeyDown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex(Math.min(selectedIndex + 1, matches.length - 1));
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(Math.max(selectedIndex - 1, 0));
    }
    if (event.key === "Enter" && matches[selectedIndex]) execute(matches[selectedIndex]);
  };

  return (
    <Sheet
      label="Command palette"
      onClose={close}
      line={
        <input
          role="combobox"
          aria-expanded="true"
          aria-controls="command-results"
          aria-activedescendant={matches.length ? `command-${selectedIndex}` : undefined}
          aria-label="Search commands"
          placeholder="Where to?"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
      }
    >
      <div id="command-results" className="command-results" role="listbox" aria-label="Commands">
        {matches.map((command, index) => (
          <button
            key={command.label}
            id={`command-${index}`}
            ref={index === selectedIndex ? (row) => row?.scrollIntoView({ block: "nearest" }) : undefined}
            type="button"
            className={`command-item ${index === selectedIndex ? "is-active" : ""}`}
            role="option"
            aria-selected={index === selectedIndex}
            onMouseMove={() => setActiveIndex(index)}
            onClick={() => execute(command)}
          >
            {command.label}
            <small>{command.hint}</small>
          </button>
        ))}
        {!matches.length ? <p className="empty">Nothing matches “{query.trim()}”.</p> : null}
      </div>
    </Sheet>
  );
}

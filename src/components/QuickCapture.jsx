import { useCallback, useEffect, useState } from "react";
import { FiCheck } from "react-icons/fi";
import { getDocs, updateDoc } from "firebase/firestore";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "../config/financeCategories";
import { parseQuickCapture } from "../services/quickCapture";
import { useAuthGuard } from "../hooks/useAuthGuard";
import { requireRoom } from "../services/planLimits";
import { buildExpense } from "../utils/financeReport";
import { habitDoc, habitsCollection } from "../services/paths";
import { createHabit } from "../services/habits";
import { createTask } from "../services/tasks";
import { readCachedExpenses, saveExpense, writeCachedExpenses } from "../services/finance";
import Sheet from "./Sheet";

const TYPE_OPTIONS = ["expense", "income", "task", "habit"];

async function saveEntry(entry, user) {
  if (["expense", "income"].includes(entry.type)) {
    requireRoom("financeEntriesPerMonth");
    const expense = buildExpense(entry);
    await saveExpense(user.uid, expense);
    writeCachedExpenses(user.uid, [...readCachedExpenses(user.uid), expense]);
    return "Finance";
  }

  if (entry.type === "task") {
    await createTask(user.uid, {
      title: entry.title,
      dueDate: entry.date || "",
      priority: entry.priority || "medium",
    });
    return "Tasks";
  }

  // Capturing a habit you already track updates it rather than duplicating it.
  const habits = await getDocs(habitsCollection(user.uid));
  const existing = habits.docs.find(
    (item) => (item.data()?.title || "").trim().toLowerCase() === entry.title.trim().toLowerCase()
  );

  if (existing) {
    await updateDoc(habitDoc(user.uid, existing.id), { frequency: entry.frequency || "daily" });
  } else {
    await createHabit(user.uid, { title: entry.title, frequency: entry.frequency || "daily" });
  }

  return "Habits";
}

/** Opens on the "udo:quick-capture" event: say it in one line, check it, save it. */
export default function QuickCapture() {
  const requireUser = useAuthGuard();
  const [isOpen, setIsOpen] = useState(false);
  const [note, setNote] = useState("");
  const [entry, setEntry] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [saved, setSaved] = useState("");

  const reset = useCallback(() => {
    setNote("");
    setEntry(null);
    setStatus("");
    setSaved("");
  }, []);
  const close = () => {
    setIsOpen(false);
    reset();
  };

  useEffect(() => {
    const open = () => setIsOpen(true);
    window.addEventListener("udo:quick-capture", open);
    return () => window.removeEventListener("udo:quick-capture", open);
  }, []);

  const capture = async (event) => {
    event.preventDefault();
    if (!note.trim() || loading) return;
    setLoading(true);
    setStatus("");
    setSaved("");
    const parsed = await parseQuickCapture(note);
    setEntry(parsed.entry);
    setStatus(parsed.error || "");
    setLoading(false);
  };

  const confirm = async (event) => {
    event.preventDefault();
    const user = requireUser();
    if (!user || !entry) return;
    setSaving(true);
    setStatus("");
    try {
      const destination = await saveEntry(entry, user);
      setSaved(`Saved to ${destination}${entry.type === "income" ? " (income)" : ""}.`);
      setEntry(null);
      setNote("");
    } catch (error) {
      setStatus(error?.message || "Couldn't save that. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const change = (field) => (event) => setEntry((current) => ({ ...current, [field]: event.target.value }));
  const money = ["expense", "income"].includes(entry?.type);

  return (
    <Sheet
      label="Quick capture"
      onClose={close}
      line={
        entry ? (
          <h2>Is this right?</h2>
        ) : (
          <input
            autoFocus
            form="capture-note"
            aria-label="What do you need to capture?"
            placeholder="What do you need to do?"
            autoComplete="off"
            enterKeyHint="go"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        )
      }
    >
      {status ? <p className="sheet-error" role="alert">{status}</p> : null}
      {entry ? (
        <form className="capture-check" onSubmit={confirm}>
          <div className="toolbar" role="group" aria-label="What it is">
            {TYPE_OPTIONS.map((type) => (
              <button
                key={type}
                type="button"
                className={`chip ${entry.type === type ? "active" : ""}`}
                aria-pressed={entry.type === type}
                onClick={() => setEntry((current) => ({ ...current, type }))}
              >
                {type}
              </button>
            ))}
          </div>

          <input aria-label="Title" placeholder="Title" value={entry.title} onChange={change("title")} />

          {money ? (
            <div className="capture-pair">
              <input type="number" aria-label="Amount" placeholder="Amount" value={entry.amount} onChange={change("amount")} />
              <select aria-label="Category" value={entry.category} onChange={change("category")}>
                {(entry.type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </select>
            </div>
          ) : null}
          {entry.type === "task" ? (
            <div className="capture-pair">
              <input type="date" aria-label="Due date" value={entry.date} onChange={change("date")} />
              <select aria-label="Priority" value={entry.priority} onChange={change("priority")}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
          ) : null}
          {entry.type === "habit" ? (
            <select aria-label="How often" value={entry.frequency} onChange={change("frequency")}>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
            </select>
          ) : null}

          {entry.clarification ? <p className="panel-note">{entry.clarification}</p> : null}

          <div className="sheet-foot">
            <button type="button" className="btn" onClick={reset} disabled={saving}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving} autoFocus>{saving ? "Saving…" : "Save"}</button>
          </div>
        </form>
      ) : (
        <form id="capture-note" className="sheet-foot" onSubmit={capture}>
          <p className={saved ? "capture-saved" : "panel-note"} role="status">
            {saved ? <><FiCheck /> {saved}</> : "Type it like you'd say it: “spent 20 on juice”, “call mom tomorrow”, “meditate daily”."}
          </p>
          <button type="submit" className="btn btn-primary" disabled={loading || !note.trim()}>
            {loading ? "Reading…" : "Capture"}
          </button>
        </form>
      )}
    </Sheet>
  );
}

import { useState } from "react";
import { FiTrash2 } from "react-icons/fi";

import { useAuth } from "../hooks/useAuth";
import PlannerSheet from "./PlannerSheet";
import { addClass, deleteClass } from "../services/timetable";
import { classesOn, validateClass, WEEKDAYS } from "../utils/timetable";
import { friendlyError } from "../utils/friendlyError";

const EMPTY = { subject: "", day: 1, start: "09:00", end: "10:00", room: "" };

/**
 * Add and remove classes in the weekly timetable. The Planner shows them in
 * each day's column; Home shows what's on now or next.
 */
function TimetableManager({ classes, onChange, onClose }) {
  const { user } = useAuth();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async (event) => {
    event.preventDefault();
    const problem = validateClass(form);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const created = await addClass(user.uid, form);
      onChange([...classes, created]);
      // Keep the day and times: the next class is usually the same day.
      setForm((current) => ({ ...current, subject: "", room: "", start: current.end, end: nextHour(current.end) }));
    } catch (saveError) {
      setError(friendlyError(saveError, "Couldn't save that class."));
    }
    setBusy(false);
  };

  const remove = async (cls) => {
    onChange(classes.filter((item) => item.id !== cls.id));
    try {
      await deleteClass(user.uid, cls.id);
    } catch (removeError) {
      onChange(classes);
      setError(friendlyError(removeError, "Couldn't remove that class."));
    }
  };

  return (
    <PlannerSheet title="Timetable" onClose={onClose}>
      <form className="autoplan-form" onSubmit={add}>
        <label className="field is-wide">
          <span>Subject</span>
          <input placeholder="Physics" maxLength={40} value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} />
        </label>
        <label className="field">
          <span>Day</span>
          <select value={form.day} onChange={(event) => setForm({ ...form, day: Number(event.target.value) })}>
            {WEEKDAYS.map((day) => (
              <option key={day.value} value={day.value}>
                {day.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Room</span>
          <input placeholder="Optional" maxLength={30} value={form.room} onChange={(event) => setForm({ ...form, room: event.target.value })} />
        </label>
        <label className="field">
          <span>Starts</span>
          <input type="time" value={form.start} onChange={(event) => setForm({ ...form, start: event.target.value })} />
        </label>
        <label className="field">
          <span>Ends</span>
          <input type="time" value={form.end} onChange={(event) => setForm({ ...form, end: event.target.value })} />
        </label>
        {error ? <p className="autoplan-status is-wide" role="alert">{error}</p> : null}
        <button type="submit" className="btn btn-primary is-wide" disabled={busy}>
          Add class
        </button>
      </form>

      {classes.length ? (
        WEEKDAYS.map((day) => {
          const list = classesOn(classes, day.value);
          if (!list.length) return null;
          return (
            <div key={day.value}>
              <h3>{day.label}</h3>
              <ul className="autoplan-rows">
                {list.map((cls) => (
                  <li key={cls.id}>
                    <span>
                      {cls.start}–{cls.end}
                    </span>
                    <strong>
                      {cls.subject}
                      {cls.room ? <small>{cls.room}</small> : null}
                    </strong>
                    <button type="button" className="planner-delete" aria-label={`Remove ${cls.subject} on ${day.label}`} onClick={() => remove(cls)}>
                      <FiTrash2 aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })
      ) : (
        <p className="autoplan-muted">No classes yet. Each one you add shows up on its day, every week.</p>
      )}
    </PlannerSheet>
  );
}

const nextHour = (time) => {
  const [h, m] = time.split(":").map(Number);
  return `${String(Math.min(23, h + 1)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
};

export default TimetableManager;

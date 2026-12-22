import { useEffect, useMemo, useState } from "react";
import { FiChevronDown, FiPlus, FiTrash2 } from "react-icons/fi";

import { useAuth } from "../hooks/useAuth";
import { addGrade, deleteGrade, listGrades } from "../services/grades";
import { toDateKey } from "../utils/dateKeys";
import { gradeSummary, percentOf, validateGrade } from "../utils/grades";
import { friendlyError } from "../utils/friendlyError";

const EMPTY = { subject: "", title: "", score: "", outOf: "100" };
const pct = (n) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;

/**
 * Marks per subject: an average for each and overall, the latest result and
 * how it moved. Tap a subject for its marks.
 */
function GradesCard() {
  const { user } = useAuth();
  const [state, setState] = useState({ uid: null, grades: [] });
  const [form, setForm] = useState(null);
  const [open, setOpen] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    listGrades(user.uid)
      .then((grades) => !cancelled && setState({ uid: user.uid, grades }))
      .catch(() => !cancelled && setState({ uid: user.uid, grades: [] }));
    return () => {
      cancelled = true;
    };
  }, [user]);

  const grades = user && state.uid === user.uid ? state.grades : null;
  const summary = useMemo(() => gradeSummary(grades || []), [grades]);
  if (!user || grades === null) return null;

  const save = async (event) => {
    event.preventDefault();
    const problem = validateGrade(form);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    try {
      const created = await addGrade(user.uid, { ...form, date: toDateKey(new Date()) });
      setState({ uid: user.uid, grades: [...grades, created] });
      setForm((current) => ({ ...EMPTY, subject: current.subject, outOf: current.outOf }));
    } catch (saveError) {
      setError(friendlyError(saveError, "Couldn't save that mark."));
    }
  };

  const remove = async (grade) => {
    setState({ uid: user.uid, grades: grades.filter((item) => item.id !== grade.id) });
    try {
      await deleteGrade(user.uid, grade.id);
    } catch (removeError) {
      setState({ uid: user.uid, grades });
      setError(friendlyError(removeError, "Couldn't remove that mark."));
    }
  };

  const field = (key, label, props) => (
    <label className="field">
      <span>{label}</span>
      <input value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} {...props} />
    </label>
  );

  return (
    <section className="panel grades" aria-label="Grades">
      <div className="panel-head">
        <h3 className="panel-title">
          Grades
          {summary.overall === null ? null : <span className="panel-note"> average {pct(summary.overall)}</span>}
        </h3>
        {form ? null : (
          <button type="button" className="btn btn-sm" onClick={() => setForm(EMPTY)}>
            <FiPlus aria-hidden="true" /> Add mark
          </button>
        )}
      </div>

      {form ? (
        <form className="grades-form" onSubmit={save}>
          {field("subject", "Subject", { list: "grade-subjects", placeholder: "Physics", maxLength: 40, autoFocus: true })}
          <datalist id="grade-subjects">
            {summary.subjects.map((s) => (
              <option key={s.subject} value={s.subject} />
            ))}
          </datalist>
          {field("title", "Test or assignment", { placeholder: "Optional", maxLength: 80 })}
          {field("score", "Score", { type: "number", inputMode: "decimal", min: "0", step: "any" })}
          {field("outOf", "Out of", { type: "number", inputMode: "decimal", min: "1", step: "any" })}
          <div className="focus-form-actions">
            <button type="button" className="btn" onClick={() => { setForm(null); setError(""); }}>
              Done
            </button>
            <button type="submit" className="btn btn-primary">
              Save
            </button>
          </div>
        </form>
      ) : null}
      {error ? <p className="page-error" role="alert">{error}</p> : null}

      {summary.subjects.length ? (
        <ul className="grades-list">
          {summary.subjects.map((s) => (
            <li key={s.subject}>
              <button type="button" className="grades-row" aria-expanded={open === s.subject} onClick={() => setOpen(open === s.subject ? "" : s.subject)}>
                <span className="grades-name">
                  <strong>{s.subject}</strong>
                  <small>
                    {s.count} {s.count === 1 ? "mark" : "marks"}, latest {pct(s.latest)}
                    {s.change ? (
                      <span className={s.change > 0 ? "is-up" : "is-down"}>
                        {s.change > 0 ? " up " : " down "}
                        {Math.abs(s.change)}
                      </span>
                    ) : null}
                  </small>
                </span>
                <span className="grades-avg">{pct(s.average)}</span>
                <FiChevronDown aria-hidden="true" />
              </button>
              {open === s.subject ? (
                <ul className="grades-marks">
                  {[...s.marks].reverse().map((mark) => (
                    <li key={mark.id}>
                      <span>{mark.title || "Mark"}</span>
                      <span className="grades-score">
                        {mark.score}/{mark.outOf}, {pct(Math.round(percentOf(mark) * 10) / 10)}
                      </span>
                      <button type="button" className="btn btn-icon" aria-label={`Remove ${mark.title || "mark"}`} onClick={() => remove(mark)}>
                        <FiTrash2 />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : form ? null : (
        <p className="panel-note">Add a test or assignment mark to see your average per subject and whether it&apos;s going up.</p>
      )}
    </section>
  );
}

export default GradesCard;

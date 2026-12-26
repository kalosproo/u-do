import { formatCount } from "../utils/format.js";

/**
 * Renders a metric, an "in progress" state, or the reason it cannot be
 * computed. There is no fourth branch that guesses a number.
 */
export default function Figure({ label, metric, loading, meta, format = formatCount }) {
  const value = metric?.supported ? format(metric.value) : "—";
  const note = metric ? (metric.supported ? meta : metric.reason) : loading ? null : "Not loaded";

  return (
    <div className="stat">
      <span className="label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {note ? <span className="panel-note">{note}</span> : null}
    </div>
  );
}

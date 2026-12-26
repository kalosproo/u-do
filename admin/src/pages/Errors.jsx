import { useEffect, useState } from "react";
import { collection } from "firebase/firestore";

import Feed from "../components/Feed.jsx";
import { workerOrigin, workerRead } from "../services/adminApi.js";
import { db } from "../services/firebase.js";
import { readableError, timeAgo } from "../utils/format.js";

/**
 * Crash reports from the app and the server. One row per distinct error per
 * day, with a count — a crash that hit a hundred people is one line.
 * Reports carry no account id and are pruned after 30 days.
 */
export default function Errors() {
  if (workerOrigin) return <WorkerErrors />;
  return (
    <Feed
      title="Errors"
      note="Crashes in the app and on the server. Kept 30 days, without names."
      collectionRef={db ? collection(db, "errorLogs") : null}
      filterField="severity"
      filterLabel="Filter by severity"
      empty="Nothing has crashed in the last 30 days."
      renderRow={renderError}
    />
  );
}

function renderError(entry) {
  return (
    <details className="row-details" key={entry.id}>
      <summary className="row">
        <span className="row-main">
          {entry.severity === "critical" ? <span className="tag" data-tone="bad">Critical</span> : null}{" "}
          {entry.message || "Error"}
          <span className="row-id">
            {" "}· {entry.source || "unknown"}
            {entry.route ? ` · ${entry.route}` : ""}
            {entry.count > 1 ? ` · ×${entry.count}` : ""}
          </span>
        </span>
        <span className="row-time">{timeAgo(entry.createdAt)}</span>
      </summary>
      {entry.stack ? <pre className="stack">{entry.stack}</pre> : <p className="panel-note">No stack trace.</p>}
    </details>
  );
}

function WorkerErrors() {
  const [reports, setReports] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [request, setRequest] = useState(0);

  useEffect(() => {
    let cancelled = false;
    workerRead("listErrors")
      .then(data => {
        if (!Array.isArray(data?.errors)) throw new Error("Invalid error report response.");
        if (!cancelled) setReports(data.errors);
      })
      .catch(cause => {
        if (!cancelled) setError(readableError(cause, "Could not load error reports."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [request]);

  function refresh() {
    setLoading(true);
    setError(null);
    setRequest(previous => previous + 1);
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Errors</h1>
          <p className="page-sub">The latest 100 reports received by the Worker. Expand a report to see its stack trace.</p>
        </div>
        <div className="head-tools">
          <button type="button" className="btn" onClick={refresh} disabled={loading}>
            {loading ? "Refreshing…" : error ? "Retry" : "Refresh"}
          </button>
        </div>
      </div>
      {error ? <p className="page-error" role="alert">{error}</p> : null}
      <section className="panel" aria-busy={loading}>
        <header className="panel-head">
          <h2 className="panel-title">{error && reports.length ? "Last loaded reports" : "Latest reports"}</h2>
          <span className="panel-count">{reports.length}</span>
        </header>
        {!loading && !error && !reports.length ? <p className="empty">No error reports yet.</p> : null}
        {reports.map(renderError)}
      </section>
    </>
  );
}

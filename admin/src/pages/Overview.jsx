import { useAdminAuth } from "../hooks/useAdminAuth.js";
import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, limit, orderBy, query, where } from "firebase/firestore";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

import ConnectionBadge from "../components/ConnectionBadge.jsx";
import Figure from "../components/Figure.jsx";
import { db } from "../services/firebase.js";
import { getAdminOverview } from "../services/adminApi.js";
import { useConnectionState } from "../hooks/useConnectionState.js";
import { useLiveCollection } from "../hooks/useLiveCollection.js";
import { describe } from "../utils/errors.js";
import {
  formatCount,
  formatMoney,
  readableError,
  shortId,
  timeAgo,
  words,
} from "../utils/format.js";

/** "2026-12-25" as "25 Dec". */
const DAY = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const formatDay = (day) => DAY.format(new Date(day));

/**
 * Two kinds of data meet here.
 *
 * The figures are count() aggregations computed server-side, because asking a
 * browser to count users means reading every user. They refresh on load and on
 * demand, not on a timer.
 *
 * The three streams below them are live Firestore listeners, which is what
 * makes this a console rather than a report.
 *
 * Each figure carries its own supported/unsupported verdict, so a query the
 * server could not run costs one tile rather than the page.
 */
export default function Overview() {
  const { readOnly } = useAdminAuth();
  const [metrics, setMetrics] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [refreshing, setRefreshing] = useState(true);

  const connection = useConnectionState();

  const signupsQuery = useMemo(
    () => query(collection(db, "billing"), orderBy("createdAt", "desc"), limit(8)),
    [],
  );
  const activityQuery = useMemo(
    () => query(collection(db, "activityEvents"), orderBy("createdAt", "desc"), limit(10)),
    [],
  );
  const alertsQuery = useMemo(
    () => query(collection(db, "errorLogs"), where("severity", "==", "critical"), orderBy("createdAt", "desc"), limit(6)),
    [],
  );

  const signups = useLiveCollection(signupsQuery);
  const activity = useLiveCollection(activityQuery);
  const alerts = useLiveCollection(alertsQuery);

  const settle = useCallback(
    (promise) =>
      promise
        .then((data) => {
          setMetrics(data);
          setLoadError(null);
        })
        .catch((error) => {
          setLoadError(readableError(error, "Could not load overview figures."));
        })
        .finally(() => setRefreshing(false)),
    [],
  );

  // Click handler, so setting state up front is fine here.
  const refresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    settle(getAdminOverview());
  };

  useEffect(() => {
    let cancelled = false;

    getAdminOverview()
      .then((data) => {
        if (!cancelled) {
          setMetrics(data);
          setLoadError(null);
        }
      })
      .catch((error) => {
        if (!cancelled) setLoadError(readableError(error, "Could not load overview figures."));
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="page-sub">{readOnly
            ? "Read-only. User counts and signups include only accounts with billing records. Activity may be incomplete."
            : "How U.Do is doing right now."}</p>
        </div>

        <div className="head-tools">
          <ConnectionBadge state={connection} />
          <button
            type="button"
            className="btn"
            onClick={refresh}
            aria-disabled={refreshing}
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {loadError ? <p className="page-error">{loadError}</p> : null}

      <div className="figures">
        <Figure label="Total users" metric={metrics?.users.total} loading={refreshing} />
        <Figure
          label="Active, last 7 days"
          metric={metrics?.users.activeLast7Days}
          loading={refreshing}
        />
        <Figure label="New today" metric={metrics?.users.newToday} loading={refreshing} />
        <Figure
          label="On Pro"
          metric={metrics?.users.pro}
          loading={refreshing}
          meta={metrics?.users.free.supported ? `${formatCount(metrics.users.free.value)} on Free` : null}
        />
        <Figure
          label="Recurring a month"
          metric={metrics?.revenue.mrr}
          loading={refreshing}
          format={formatMoney}
        />
        <Figure
          label="Active subscriptions"
          metric={metrics?.subscriptions.active}
          loading={refreshing}
        />
        <Figure
          label="Free to Pro"
          metric={metrics?.conversionPercent}
          loading={refreshing}
          format={(value) => `${value}%`}
        />
        <Figure label="Failed payments, 24h" metric={metrics?.payments.failedLast24h} loading={refreshing} />
      </div>

      <div className="columns">
        <section className="panel">
          <header className="panel-head">
            <h2 className="panel-title">Signups, last 14 days</h2>
            {metrics?.growth.supported ? (
              <span className="panel-count">{formatCount(metrics.growth.value.reduce((sum, day) => sum + day.signups, 0))}</span>
            ) : null}
          </header>
          <GrowthChart metric={metrics?.growth} loading={refreshing} />
        </section>

        <section className="panel">
          <header className="panel-head">
            <h2 className="panel-title">Needs attention</h2>
            {alerts.status === "live" ? null : <ConnectionBadge state={alerts.status} />}
          </header>
          <div>
            {alerts.docs.length === 0 ? (
              <p className="empty">{alerts.error ? describe(alerts.error) : alerts.status === "live" ? "All clear. No critical errors." : "Checking…"}</p>
            ) : (
              alerts.docs.map((entry) => (
                <div className="row" key={entry.id}>
                  <span className="row-main">{entry.message || entry.code || "Error"}</span>
                  <span className="row-time">{timeAgo(entry.createdAt)}</span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <div className="columns">
        <section className="panel">
          <header className="panel-head">
            <h2 className="panel-title">Recent activity</h2>
            {activity.status === "live" ? null : <ConnectionBadge state={activity.status} />}
          </header>
          <div>
            {activity.docs.length === 0 ? (
              <p className="empty">Nothing yet. Events show up here as people use the app.</p>
            ) : (
              activity.docs.map((entry) => (
                <div className="row" key={entry.id}>
                  <span className="row-main">
                    {words(entry.type)}
                    <span className="row-id"> · {shortId(entry.uid)}</span>
                  </span>
                  <span className="row-time">{timeAgo(entry.createdAt)}</span>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="panel">
          <header className="panel-head">
            <h2 className="panel-title">Recent signups</h2>
            {signups.status === "live" ? null : <ConnectionBadge state={signups.status} />}
          </header>
          <div>
            {signups.docs.length === 0 ? (
              <p className="empty">No accounts yet. If people have signed up already, an owner can run Backfill billing in Settings.</p>
            ) : (
              signups.docs.map((entry) => (
                <div className="row" key={entry.id}>
                  <span className="row-main">
                    {entry.email || shortId(entry.id)}
                    <span className="row-id"> · {entry.planId === "pro" ? "Pro" : "Free"}</span>
                  </span>
                  <span className="row-time">{timeAgo(entry.createdAt)}</span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </>
  );
}

function GrowthChart({ metric, loading }) {
  if (loading && !metric) return <p className="panel-note">Loading…</p>;
  if (!metric) return <p className="panel-note">Not loaded.</p>;
  if (!metric.supported) return <p className="panel-note">{metric.reason}</p>;

  const points = metric.value || [];
  if (points.length === 0) return <p className="panel-note">No data yet.</p>;

  const total = points.reduce((sum, point) => sum + point.signups, 0);

  if (total === 0) {
    return (
      <p className="empty">Nobody signed up in the last 14 days.</p>
    );
  }

  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart title="Signups, last 14 days" data={points} margin={{ top: 6, right: 4, bottom: 0, left: 4 }}>
          {/* Axis and grid colours come from CSS so they follow the theme; only
              the series itself is set here, because recharts needs the value. */}
          <XAxis
            dataKey="date"
            tickFormatter={formatDay}
            axisLine={{ stroke: "var(--border)" }}
            tickLine={false}
            interval="preserveStartEnd"
          />
          <Tooltip labelFormatter={formatDay} />
          <Bar dataKey="signups" name="Signups" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

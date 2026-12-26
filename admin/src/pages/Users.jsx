import { useAdminAuth } from "../hooks/useAdminAuth.js";
import { useCallback, useEffect, useRef, useState } from "react";

import UserDetail from "../components/UserDetail.jsx";
import { findAdminUser, listAdminUsers } from "../services/adminApi.js";
import { auth } from "../services/firebase.js";
import { formatDate, readableError, shortId, timeAgo } from "../utils/format.js";

export default function Users() {
  const { readOnly } = useAdminAuth();
  return readOnly ? <BillingRecords /> : <UserDirectory />;
}

const PAGE_SIZE = 25;

// Firestore's REST projection keeps names, emails and payment details out of
// the response. Authenticated requests still go through Firestore rules.
async function readBillingPage(cursor, signal) {
  const user = auth.currentUser;
  if (!user) throw new Error("Sign in again to view accounts.");
  const host = import.meta.env.VITE_USE_EMULATORS === "true"
    ? "http://127.0.0.1:8080" : "https://firestore.googleapis.com";
  const project = auth.app.options.projectId;
  const endpoint = `${host}/v1/projects/${project}/databases/(default)/documents:runQuery`;
  const response = await fetch(endpoint, {
    method: "POST",
    signal,
    redirect: "error",
    headers: { Authorization: "Bearer " + await user.getIdToken(), "Content-Type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: "billing" }],
        select: { fields: [{ fieldPath: "createdAt" }, { fieldPath: "planId" }] },
        orderBy: ["createdAt", "__name__"].map(fieldPath => ({ field: { fieldPath }, direction: "DESCENDING" })),
        startAt: cursor ? { values: cursor, before: false } : undefined,
        limit: PAGE_SIZE + 1,
      },
    }),
  });
  if (!response.ok) throw new Error("Could not load billing records. Check your access and try again.");
  const results = await response.json();
  if (auth.currentUser !== user) throw new Error("Your session changed. Sign in again.");
  const docs = results.filter(row => row.document).map(row => row.document);
  const last = docs[PAGE_SIZE - 1];
  return {
    rows: docs.slice(0, PAGE_SIZE).map(({ name, fields }) => ({
      id: name.split("/").pop(),
      createdAt: Date.parse(fields.createdAt?.timestampValue),
      plan: fields.planId?.stringValue,
    })),
    // The document name breaks ties when several accounts share a timestamp.
    next: docs.length > PAGE_SIZE ? [last.fields.createdAt, { referenceValue: last.name }] : null,
  };
}

function BillingRecords() {
  const [page, setPage] = useState({ rows: [], next: null });
  const [request, setRequest] = useState({ cursor: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    readBillingPage(request.cursor, signal)
      .then(({ rows, next }) => {
        if (!signal.aborted) setPage(previous => ({ rows: [...previous.rows, ...rows], next }));
      })
      .catch(cause => {
        if (!signal.aborted) setError(readableError(cause, "Could not load billing records."));
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [request]);

  function loadMore() {
    setError(null);
    setLoading(true);
    setRequest({ cursor: page.next });
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Users</h1>
          <p className="page-sub">Read-only. Only accounts with a dated billing record appear here.</p>
        </div>
      </div>
      <section className="panel" aria-busy={loading}>
        <header className="panel-head">
          <h2 className="panel-title">Newest billing records</h2>
          <span className="panel-count">{page.rows.length} shown</span>
        </header>
        {page.rows.map(row => (
          <div key={row.id} className="row">
            <span className="row-main">Account {shortId(row.id)}</span>
            <span className="tag" data-plan={row.plan}>
              {row.plan === "pro" ? "Pro" : row.plan === "free" ? "Free" : "Unknown plan"}
            </span>
            <span className="row-time">{formatDate(row.createdAt)}</span>
          </div>
        ))}
        {loading ? <p className="panel-note" role="status">Loading records…</p> : null}
        {error ? <p className="page-error" role="alert">{error}</p> : null}
        {!loading && !error && !page.rows.length ? <p className="empty">No dated billing records yet.</p> : null}
        {page.next || error ? (
          <div className="panel-foot">
            <button type="button" className="btn" disabled={loading} onClick={loadMore}>
              {error ? "Retry" : "Load more"}
            </button>
          </div>
        ) : null}
      </section>
    </>
  );
}

/**
 * The account list.
 *
 * Two modes rather than one filtered list. Browsing pages `billing` by
 * createdAt cursor, so page 40 costs the same as page 1. Searching goes
 * straight to Auth by email or UID, because a substring search across every
 * account is a scan, and a scan is the thing this console is built to avoid.
 */
function UserDirectory() {
  const [rows, setRows] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [term, setTerm] = useState("");
  const [searched, setSearched] = useState(null);
  // An object, so picking the same account again still counts as a new pick.
  const [picked, setPicked] = useState(null);
  const selected = picked?.uid ?? null;
  const list = useRef(null);

  // "Load more" only — a click handler, where setting state up front is fine.
  const loadMore = useCallback(async (from) => {
    setLoading(true);
    try {
      const page = await listAdminUsers({ cursor: from });
      setRows((current) => [...current, ...page.users]);
      setCursor(page.nextCursor);
      setError(null);
    } catch (cause) {
      setError(readableError(cause, "Could not load the user list."));
    } finally {
      setLoading(false);
    }
  }, []);

  // The first page is fetched inline rather than through loadMore, so nothing
  // sets state synchronously inside the effect. `loading` already starts true,
  // which is what the initial render needs anyway.
  useEffect(() => {
    let cancelled = false;

    listAdminUsers({})
      .then((page) => {
        if (cancelled) return;
        setRows(page.users);
        setCursor(page.nextCursor);
        setError(null);
      })
      .catch((cause) => {
        if (!cancelled) setError(readableError(cause, "Could not load the user list."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const search = async (event) => {
    event.preventDefault();
    if (loading) return;
    const query = term.trim();

    if (!query) {
      setSearched(null);
      setError(null);
      return;
    }

    setLoading(true);
    try {
      const result = await findAdminUser({ term: query });
      setSearched(result.users);
      setPicked(result.users[0] ? { uid: result.users[0].uid } : null);
      setError(result.users.length === 0 ? "No account matches that email or UID." : null);
    } catch (cause) {
      setSearched([]);
      setError(readableError(cause, "Search failed."));
    } finally {
      setLoading(false);
    }
  };

  const clear = (event) => {
    event.currentTarget.form.elements[0].focus();
    setTerm("");
    setSearched(null);
    setError(null);
  };

  // From the account back to its row in the list above it, on a phone.
  const back = () => {
    const row = list.current.querySelector("[data-selected]");
    row?.focus({ preventScroll: true });
    (row || list.current).scrollIntoView({ behavior: "smooth", block: row ? "center" : "start" });
  };

  // Keeps the row's tags right after its account is changed on the right.
  const sync = useCallback((change) => {
    const apply = (list) => list?.map((row) => (row.uid === change.uid ? { ...row, ...change } : row));
    setRows(apply);
    setSearched((list) => apply(list) ?? null);
  }, []);

  const visible = searched ?? rows;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Users</h1>
          <p className="page-sub">You can see how much someone uses U.Do, never what they wrote.</p>
        </div>

        <form className="search" onSubmit={search}>
          <input
            type="search"
            value={term}
            onChange={(event) => setTerm(event.target.value)}
            placeholder="Email or UID"
            aria-label="Search by email or UID"
          />
          <button type="submit" className="btn" aria-disabled={loading}>
            Search
          </button>
          {searched ? (
            <button type="button" className="btn" onClick={clear}>
              Clear
            </button>
          ) : null}
        </form>
      </div>

      {error ? <p className="page-error" role="alert">{error}</p> : null}

      <div className="split">
        <section ref={list} className="panel">
          <header className="panel-head">
            <h2 className="panel-title">{searched ? "Search result" : "Newest first"}</h2>
            <span className="panel-count">{visible.length}</span>
          </header>

          <div>
            {visible.length === 0 && !loading && (searched || !error) ? (
              <p className="empty">{searched ? "No accounts here." : "Nobody here yet. People appear the next time they open U.Do. To add everyone now, an owner can run Backfill billing in Settings."}</p>
            ) : (
              visible.map((row) => (
                <button
                  type="button"
                  key={row.uid}
                  className="user-row"
                  data-selected={row.uid === selected ? "true" : undefined}
                  aria-current={row.uid === selected ? "true" : undefined}
                  onClick={() => setPicked({ uid: row.uid })}
                >
                  <span className="user-row-main">
                    <span className="user-row-name">
                      {row.displayName || row.email || shortId(row.uid)}
                    </span>
                    <span className="user-row-meta">
                      {row.username ? `@${row.username}` : shortId(row.uid)}
                      {" · "}
                      joined {formatDate(row.createdAt)}
                    </span>
                  </span>

                  <span className="user-row-tags">
                    <span className="tag" data-plan={row.planId}>
                      {row.planId === "pro" ? "Pro" : "Free"}
                    </span>
                    {row.disabled ? <span className="tag" data-tone="bad">Disabled</span> : null}
                    <span className="row-time">
                      {row.lastActiveAt ? timeAgo(row.lastActiveAt) : "never"}
                    </span>
                  </span>
                </button>
              ))
            )}

            {loading ? <p className="panel-note">Loading…</p> : null}
          </div>

          {!searched && cursor ? (
            <div className="panel-foot">
              <button
                type="button"
                className="btn"
                onClick={() => loadMore(cursor)}
                disabled={loading}
              >
                Load more
              </button>
            </div>
          ) : null}
        </section>

        <UserDetail uid={selected} picked={picked} onChanged={sync} onBack={back} />
      </div>
    </>
  );
}

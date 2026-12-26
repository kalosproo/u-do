import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import UserDetail from "../components/UserDetail.jsx";
import { findAdminUser, listAdminUsers, workerOrigin } from "../services/adminApi.js";
import { formatDate, readableError, shortId, timeAgo } from "../utils/format.js";

export default function Users() {
  if (!workerOrigin) return <UserDirectory />;
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Users</h1>
          <p className="page-sub">The user directory, account search and account changes are unavailable in read-only mode.</p>
        </div>
      </div>
      <section className="panel">
        <p className="panel-note">
          See <Link to="/">Overview</Link> for recent signups or <Link to="/usage">Usage</Link> for account activity counts.
        </p>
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
            {visible.length === 0 && !loading ? (
              <p className="empty">No accounts here.</p>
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

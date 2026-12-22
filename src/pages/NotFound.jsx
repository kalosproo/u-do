import { Link, useLocation } from "react-router-dom";

import "../styles/notfound.css";

const LINKS = [
  ["/tasks", "Tasks"],
  ["/planner", "Planner"],
  ["/habits", "Habits"],
  ["/focus", "Focus"],
  ["/finance", "Finance"],
  ["/friends", "Friends"],
];

/** Shown for any address that isn't a real page, rather than a silent redirect. */
function NotFound() {
  const location = useLocation();

  return (
    <section className="page lost">
      <p className="lost-code" aria-hidden="true">404</p>

      <div className="lost-ground">
        <h1 className="page-title">There&apos;s no page here</h1>
        <p className="page-sub">
          Nothing is served at <code>{location.pathname}</code>. It may have been renamed, or the
          link was mistyped.
        </p>
        <Link to="/" className="btn btn-primary">
          Back to Home
        </Link>
        <nav className="lost-links" aria-label="Other pages">
          {LINKS.map(([to, label]) => (
            <Link key={to} to={to}>
              {label}
            </Link>
          ))}
        </nav>
      </div>
    </section>
  );
}

export default NotFound;

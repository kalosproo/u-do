import { collection } from "firebase/firestore";

import Feed from "../components/Feed.jsx";
import { db } from "../services/firebase.js";
import { formatDate, shortId, timeAgo, words } from "../utils/format.js";

/** Pro subscriptions, newest first, filterable by status. */
export default function Subscriptions() {
  return (
    <Feed
      title="Subscriptions"
      note="Everyone who started buying Pro. Pending means they haven't paid yet."
      collectionRef={db ? collection(db, "subscriptions") : null}
      filterField="status"
      filterLabel="Filter by status"
      empty="Nobody has subscribed yet."
      renderRow={(entry) => (
        <div className="row" key={entry.id}>
          <span className="row-main">
            <span className="tag" data-tone={entry.status === "halted" ? "bad" : undefined}>{words(entry.status) || "Unknown"}</span>{" "}
            {shortId(entry.uid)}
            <span className="row-id">
              {entry.provider ? ` · ${entry.provider}` : ""}
              {entry.currentPeriodEnd ? ` · renews ${formatDate(entry.currentPeriodEnd)}`.replace(/ (?=[\dA-Z])/g, "\u00a0") : ""}
            </span>
          </span>
          <span className="row-time">{timeAgo(entry.createdAt)}</span>
        </div>
      )}
    />
  );
}

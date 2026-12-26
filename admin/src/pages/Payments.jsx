import { collection } from "firebase/firestore";

import Feed from "../components/Feed.jsx";
import { db } from "../services/firebase.js";
import { formatMoney, shortId, timeAgo, words } from "../utils/format.js";

/** Every payment attempt, newest first, filterable by status. */
export default function Payments() {
  return (
    <Feed
      title="Payments"
      note="Every payment people tried to make."
      collectionRef={db ? collection(db, "payments") : null}
      filterField="status"
      filterLabel="Filter by status"
      empty="No payments yet."
      renderRow={(entry) => (
        <div className="row" key={entry.id}>
          <span className="row-main">
            <span className="tag" data-tone={entry.status === "failed" ? "bad" : undefined}>{words(entry.status) || "Unknown"}</span>{" "}
            {formatMoney(entry)}
            <span className="row-id"> · {shortId(entry.uid)}</span>
          </span>
          <span className="row-time">{timeAgo(entry.createdAt)}</span>
        </div>
      )}
    />
  );
}

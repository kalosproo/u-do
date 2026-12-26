import { collection } from "firebase/firestore";

import Feed from "../components/Feed.jsx";
import { db } from "../services/firebase.js";
import { timeAgo, words } from "../utils/format.js";

/**
 * Receipts for incoming payment-provider webhooks: event id, type, status and
 * retries. The signed payload itself is never stored.
 */
export default function Webhooks() {
  return (
    <Feed
      title="Webhooks"
      note="Messages from Razorpay about payments. Any we couldn't handle are in Errors."
      collectionRef={db ? collection(db, "webhookEvents") : null}
      filterField="status"
      filterLabel="Filter by status"
      empty="Nothing from Razorpay yet."
      renderRow={(entry) => (
        <div className="row" key={entry.id}>
          <span className="row-main">
            <span className="tag" data-tone={entry.status === "failed" ? "bad" : undefined}>{words(entry.status || "received")}</span>{" "}
            {words(entry.type || entry.eventType || "event")}
            <span className="row-id">{entry.retries ? ` · ${entry.retries} ${entry.retries === 1 ? "retry" : "retries"}` : ""}</span>
          </span>
          <span className="row-time">{timeAgo(entry.createdAt)}</span>
        </div>
      )}
    />
  );
}

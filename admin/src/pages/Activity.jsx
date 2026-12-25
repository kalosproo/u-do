import { collection } from "firebase/firestore";

import Feed from "../components/Feed.jsx";
import { db } from "../services/firebase.js";
import { shortId, timeAgo, words } from "../utils/format.js";

/** The event feed. An event carries a type and an account, and has no field that could hold what someone wrote. */
export default function Activity() {
  return (
    <Feed
      title="Activity"
      note="What people did in the app, as it happens. Never what they wrote."
      collectionRef={db ? collection(db, "activityEvents") : null}
      filterField="type"
      filterLabel="Filter by event type"
      empty="Nothing yet. Events show up here the moment people use the app."
      renderRow={(entry) => (
        <div className="row" key={entry.id}>
          <span className="row-main">
            {words(entry.type) || "Event"}
            <span className="row-id"> · {shortId(entry.uid)}</span>
          </span>
          <span className="row-time">{timeAgo(entry.createdAt)}</span>
        </div>
      )}
    />
  );
}

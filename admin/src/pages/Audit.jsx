import { collection } from "firebase/firestore";

import Feed from "../components/Feed.jsx";
import { db } from "../services/firebase.js";
import { shortId, timeAgo, words } from "../utils/format.js";

/**
 * Every admin action, append-only. The rules refuse every client write and
 * nothing in the codebase edits or deletes an entry, so this is the record of
 * who did what to which account — including who looked at whom.
 */
export default function Audit() {
  return (
    <Feed
      title="Audit"
      note="Everything an admin has done here, including every account they opened. Nobody can edit it."
      collectionRef={db ? collection(db, "adminAuditLogs") : null}
      filterField="action"
      filterLabel="Filter by action"
      empty="Nothing yet. Opening an account, changing a plan or blocking someone all land here."
      renderRow={(entry) => (
        <div className="row" key={entry.id}>
          <span className="row-main">
            {words(entry.action)}
            {entry.outcome && entry.outcome !== "success" ? <> <span className="tag" data-tone="bad">{words(entry.outcome)}</span></> : null}
            <span className="row-id">
              {" "}· {entry.adminEmail || shortId(entry.adminUid)}
              {entry.targetUid ? ` →\u00a0${shortId(entry.targetUid)}` : ""}
            </span>
          </span>
          <span className="row-time">{timeAgo(entry.createdAt)}</span>
        </div>
      )}
    />
  );
}

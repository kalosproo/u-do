import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiChevronDown } from "react-icons/fi";
import { listFriends } from "../services/friends";
import { useAuth } from "../hooks/useAuth";
import { byStreak, cardAge, friendWeek, habitWeek, keepsDays, streakUnit, unitFor } from "../utils/friendWeek";
import "../styles/friend-streaks.css";

/**
 * Seven days as beads on a string, today last: a bigger bead is a fuller day,
 * and the string holds between days in a row. `days` are 0 to 1, or null for a
 * day the friend's card says nothing about.
 */
export function WeekChain({ days, unit = "days" }) {
  const kept = days.filter((share) => share > 0).length;

  return (
    <span className="week-chain" role="img" aria-label={`Kept ${kept} of the last 7 ${unit}`}>
      {days.map((share, index) => (
        <i
          key={index}
          className={share > 0 ? `is-kept${days[index - 1] > 0 ? " is-linked" : ""}` : share === null ? "is-unknown" : ""}
          style={share > 0 ? { "--share": Number(share) } : undefined}
        />
      ))}
    </span>
  );
}

function FriendLine({ friend }) {
  const { summary } = friend;
  const tracks = summary?.totalCount > 0;

  return (
    <>
      {friend.photoURL ? (
        <img src={friend.photoURL} alt="" className="friend-avatar friend-avatar-image" />
      ) : (
        <span className="friend-avatar" aria-hidden="true">
          {(friend.displayName || friend.username || "U").trim().charAt(0).toUpperCase()}
        </span>
      )}
      <strong className="friend-streak-name">{friend.displayName}</strong>
      <span className="friend-streak-note">
        {tracks
          ? `${summary.doneCount} of ${summary.totalCount} done`
          : summary
            ? "No habits tracked yet"
            : "Nothing shared yet"}
      </span>
      {tracks ? (
        <>
          {keepsDays(summary) ? <WeekChain days={friendWeek(summary)} /> : null}
          <span className="friend-streak-figure">
            <strong>{summary.longestStreak}</strong>
            <small>{streakUnit(summary)}</small>
          </span>
        </>
      ) : null}
    </>
  );
}

/**
 * Friends' shared habit cards, for any page that wants them.
 *
 * This used to live only on the Friends page, so accepting someone and then
 * going to Habits or the dashboard showed nothing of theirs. The read is the
 * same one Friends makes — a friend's card is only readable while their own
 * friend list names you, so this grants no extra visibility.
 *
 * `limit` trims the list for the dashboard; `compact` leaves out the per-habit
 * rows that otherwise open under each friend.
 */
function FriendStreaks({ limit = 0, compact = false }) {
  const { user } = useAuth();
  const [friends, setFriends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }

    try {
      setFriends(await listFriends(user.uid));
      setFailed(false);
    } catch {
      // A friends read can fail on its own (rules, network). That must not
      // take down the page this is embedded in.
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  if (loading) return <p className="panel-note">Loading friends...</p>;

  if (failed) {
    return <p className="panel-note">Couldn&apos;t load your friends right now.</p>;
  }

  if (friends.length === 0) {
    return (
      <p className="panel-note friend-streak-empty">
        No friends yet. <Link to="/friends">Add someone</Link> to compare streaks.
      </p>
    );
  }

  const sorted = [...friends].sort(byStreak);
  const shown = limit ? sorted.slice(0, limit) : sorted;

  return (
    <ul className="friend-streaks">
      {shown.map((friend) => (
        <li key={friend.uid}>
          {compact || !friend.summary?.totalCount ? (
            <div className="friend-streak">
              <FriendLine friend={friend} />
            </div>
          ) : (
            <details open={friends.length <= 2}>
              <summary className="friend-streak is-foldable">
                <FriendLine friend={friend} />
                <FiChevronDown aria-hidden="true" />
              </summary>
              <ul className="friend-streak-habits">
                {friend.summary.habits.map((habit) => (
                  <li key={habit.id}>
                    <span>{habit.title}</span>
                    <WeekChain
                      days={habitWeek(habit, cardAge(friend.summary))}
                      unit={habit.frequency === "weekly" ? "weeks" : "days"}
                    />
                    <span className="friend-streak-rate">{habit.completionRate}%</span>
                    <span className="friend-streak-count">
                      {habit.streak} {unitFor(habit.streak, habit.frequency)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}

export default FriendStreaks;

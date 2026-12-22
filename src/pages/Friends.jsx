import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuthGuard } from "../hooks/useAuthGuard";
import { FiCheck, FiChevronDown, FiCopy, FiRefreshCw, FiSearch, FiShare2, FiUserPlus, FiX } from "react-icons/fi";
import { useAuth } from "../hooks/useAuth";
import {
  CLAIM_ERRORS,
  RELATIONSHIP,
  acceptFriendRequest,
  cancelFriendRequest,
  clearFriendGraph,
  buildInviteLink,
  claimUsername,
  declineFriendRequest,
  findUserByInviteCode,
  findUserByUsername,
  getFriendSummary,
  getMyProfile,
  getRelationship,
  mutualFriendsWith,
  listFriends,
  listIncomingRequests,
  listOutgoingRequests,
  normalizeInviteCode,
  normalizeUsername,
  removeFriend,
  sendFriendRequest,
  validateUsername,
} from "../services/friends";
import { fetchHabits } from "../services/habits";
import ClearDataButton from "../components/ClearDataButton";
import PageMenu, { PageMenuLabel } from "../components/PageMenu";
import FriendsFocusing from "../components/focus/FriendsFocusing";
import { WeekChain } from "../components/FriendStreaks";
import UndoToast from "../components/UndoToast";
import { byStreak, cardAge, checkedIn, friendWeek, habitWeek, keepsDays, streakUnit, unitFor } from "../utils/friendWeek";
import "../styles/friends.css";

const RATE_SPAN = { daily: "30 days", weekly: "12 weeks" };
const NO_DAYS = Array(7).fill(null);

const mutualLine = ({ count, names }) =>
  `${count} mutual ${count === 1 ? "friend" : "friends"} · ${names.join(", ")}${count > names.length ? " and more" : ""}`;

function Avatar({ person }) {
  const label = person.displayName || person.username || "U";

  if (person.photoURL) {
    return <img src={person.photoURL} alt="" className="friend-avatar friend-avatar-image" />;
  }

  return (
    <span className="friend-avatar" aria-hidden="true">
      {label.trim().charAt(0).toUpperCase()}
    </span>
  );
}

function Who({ person, note }) {
  return (
    <span className="friends-who">
      <strong>{person.displayName || "U.Do user"}</strong>
      {person.username ? <small>@{person.username}</small> : null}
      {note ? <small>{note}</small> : null}
    </span>
  );
}

/** The last seven dates, today last, heading the column every string of beads hangs in. */
function WeekHead() {
  const today = new Date();
  return (
    <div className="person-cols people-week" aria-hidden="true">
      <span className="people-week-days">
        {NO_DAYS.map((_, index) => {
          const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + index);
          return <span key={index}>{date.toLocaleDateString("en", { weekday: "narrow" })}</span>;
        })}
      </span>
    </div>
  );
}

/** Rows with nobody in them: the shape of the list while it loads, or before anyone joins. */
function EmptySeats({ count }) {
  return Array.from({ length: count }, (_, index) => (
    <li key={index} className="person is-empty" aria-hidden="true">
      <div className="person-cols person-line">
        <span className="friend-avatar" />
        <span className="friends-who">
          <i />
          <i />
        </span>
        <WeekChain days={NO_DAYS} />
      </div>
    </li>
  ));
}

/** Friends you share with someone already on your list, looked up when their row opens. */
function Mutuals({ uid, friendUid }) {
  const [mutuals, setMutuals] = useState(null);

  useEffect(() => {
    let cancelled = false;
    mutualFriendsWith(uid, friendUid)
      .then((found) => !cancelled && setMutuals(found))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uid, friendUid]);

  return mutuals?.count ? <span>{mutualLine(mutuals)}</span> : null;
}

/**
 * One person: their week and streak on the line, their habits underneath in
 * the same columns when it is open.
 */
function Person({ person, isMe = false, isNew = false, open, onToggle, children }) {
  const { summary } = person;
  const tracks = summary?.totalCount > 0;

  return (
    <li className={`person${isMe ? " is-me" : ""}${isNew ? " is-new" : ""}${open ? " is-open" : ""}`}>
      <button type="button" className="person-cols person-line" onClick={onToggle} aria-expanded={open}>
        <Avatar person={person} />
        <Who person={isMe ? { ...person, displayName: "You" } : person} note={isMe ? "What friends see" : checkedIn(summary)} />
        {tracks ? (
          <>
            {keepsDays(summary) ? <WeekChain days={friendWeek(summary)} /> : <span className="person-quiet">Weekly habits</span>}
            <span className="person-streak">
              <strong>{summary.longestStreak}</strong>
              <small>{streakUnit(summary)}</small>
              <span className="sr-only">best streak</span>
            </span>
          </>
        ) : (
          <span className="person-quiet">{summary ? "No habits yet" : "Nothing shared yet"}</span>
        )}
        <FiChevronDown className="person-chevron" aria-hidden="true" />
      </button>

      {open ? (
        <div className="person-body">
          {!summary ? (
            <p className="panel-note">
              {isMe ? (
                <>
                  Friends see nothing yet. {person.username ? "Open" : "Pick a username, then open"}{" "}
                  <Link to="/habits">Habits</Link> once and your week shows up here.
                </>
              ) : (
                "Nothing shared yet. They need to open their Habits page once."
              )}
            </p>
          ) : !tracks ? (
            <p className="panel-note">No habits tracked yet.</p>
          ) : (
            <ul className="person-habits">
              {summary.habits.map((habit) => (
                <li key={habit.id} className="person-cols">
                  <span className="person-habit-title">
                    {habit.title}
                    <small>
                      {habit.completionRate}% of the last {RATE_SPAN[habit.frequency] || RATE_SPAN.daily}
                    </small>
                  </span>
                  <WeekChain
                    days={habitWeek(habit, cardAge(summary))}
                    unit={habit.frequency === "weekly" ? "weeks" : "days"}
                  />
                  <span className="person-streak">
                    {habit.streak} <small>{unitFor(habit.streak, habit.frequency)}</small>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {children}
        </div>
      ) : null}
    </li>
  );
}

const UNDO_MS = 10000;

function Friends() {
  const navigate = useNavigate();
  const requireUser = useAuthGuard();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();

  const [profile, setProfile] = useState(null);
  const [usernameInput, setUsernameInput] = useState("");
  const [savingUsername, setSavingUsername] = useState(false);

  const [mySummary, setMySummary] = useState(null);
  const [profileReady, setProfileReady] = useState(false);
  const [arrivedByLink, setArrivedByLink] = useState(false);
  const [joinedUid, setJoinedUid] = useState("");
  const [listFailed, setListFailed] = useState(false);

  const [searchMode, setSearchMode] = useState("username");
  const [searchValue, setSearchValue] = useState("");
  const [searchResult, setSearchResult] = useState(null);
  const [searchRelationship, setSearchRelationship] = useState(RELATIONSHIP.NONE);
  const [searchMutuals, setSearchMutuals] = useState(null);
  const [searching, setSearching] = useState(false);

  const [requests, setRequests] = useState([]);
  const [outgoing, setOutgoing] = useState([]);
  const [friends, setFriends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState("");
  const [status, setStatus] = useState("");
  const [friendFilter, setFriendFilter] = useState("");
  const [toggled, setToggled] = useState(() => new Set());

  // A deleted request or removed friend waits UNDO_MS before it really goes,
  // so a mis-tap can be taken back. The ref is what the timer and exits read.
  const [pendingDelete, setPendingDelete] = useState(null);
  const pendingRef = useRef(null);
  const isPending = (kind, uid) => pendingRef.current?.kind === kind && pendingRef.current.person.uid === uid;
  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const inviteLink = useMemo(
    () => (profile?.inviteCode ? buildInviteLink(profile.inviteCode) : ""),
    [profile]
  );

  const refresh = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }

    setLoading(true);

    // Settled, not all: these are three independent reads, and one of them
    // failing must not blank the other two. A rejected Promise.all here meant
    // a permissions error on the sent-list wiped the incoming requests off the
    // page, so a request you could plainly reach by search never showed up.
    const [incoming, sent, mine] = await Promise.allSettled([
      listIncomingRequests(user.uid),
      listOutgoingRequests(user.uid),
      listFriends(user.uid),
    ]);

    if (incoming.status === "fulfilled") {
      setRequests(incoming.value.filter((item) => !isPending("request", item.uid)));
    }
    if (sent.status === "fulfilled") setOutgoing(sent.value);
    setListFailed(mine.status === "rejected");
    if (mine.status === "fulfilled") setFriends(mine.value.filter((item) => !isPending("friend", item.uid)));

    // Name what actually failed rather than blaming the whole page.
    const failed = [
      incoming.status === "rejected" && "incoming requests",
      sent.status === "rejected" && "sent requests",
      mine.status === "rejected" && "your friends list",
    ].filter(Boolean);

    setStatus(
      failed.length
        ? `Couldn't load ${failed.join(" or ")}. Check your connection and refresh.`
        : ""
    );
    setLoading(false);
  }, [user]);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }

    let cancelled = false;

    getMyProfile(user.uid)
      .then((myProfile) => {
        if (cancelled) return;
        setProfile(myProfile);
        setUsernameInput(myProfile?.username || "");
      })
      .catch(() => {})
      .finally(() => !cancelled && setProfileReady(true));

    // Your own card, the very one friends are shown.
    getFriendSummary(user.uid)
      .then((mine) => !cancelled && setMySummary(mine))
      .catch(() => {});

    refresh();

    return () => {
      cancelled = true;
    };
  }, [refresh, user]);

  const runSearch = useCallback(
    async (mode, value) => {
      setSearching(true);
      setSearchResult(null);
      setStatus("");

      try {
        const found =
          mode === "code" ? await findUserByInviteCode(value) : await findUserByUsername(value);

        if (!found) {
          setStatus(mode === "code" ? "No account uses that invite code." : "No account uses that username.");
          return;
        }

        // Resolve what we already are to them, so the row offers the right
        // action instead of always offering to send.
        const [relationship, mutuals] = user
          ? await Promise.all([
              getRelationship(user.uid, found.uid),
              mutualFriendsWith(user.uid, found.uid).catch(() => null),
            ])
          : [RELATIONSHIP.NONE, null];
        setSearchRelationship(relationship);
        setSearchMutuals(mutuals);
        setSearchResult(found);
      } catch (error) {
        setStatus(error?.message || "Search failed. Please try again.");
      } finally {
        setSearching(false);
      }
    },
    [user]
  );

  // An invite link lands here as /friends?add=CODE.
  const invitedCode = searchParams.get("add");
  useEffect(() => {
    if (!invitedCode || !user) return;

    const code = normalizeInviteCode(invitedCode);
    setArrivedByLink(true);
    setSearchMode("code");
    setSearchValue(code);
    runSearch("code", code);

    searchParams.delete("add");
    setSearchParams(searchParams, { replace: true });
  }, [invitedCode, runSearch, searchParams, setSearchParams, user]);

  const handleClaimUsername = async () => {
    const currentUser = requireUser();
    if (!currentUser) return;

    const validationError = validateUsername(usernameInput);
    if (validationError) {
      setStatus(validationError);
      return;
    }

    setSavingUsername(true);
    setStatus("");

    try {
      const { profile: saved, alreadyYours, previousUsername } = await claimUsername(
        currentUser,
        usernameInput
      );

      setProfile(saved);
      setUsernameInput(saved.username);

      // publishHabitSummary no-ops for anyone without a handle, so an account
      // that claims one has nothing shared until it next opens the Habits
      // page — friends would just see "Nothing shared yet". Publishing here
      // means a newly findable account is immediately readable by friends.
      fetchHabits(currentUser).catch(() => {});

      if (alreadyYours) {
        setStatus(`@${saved.username} is already your handle.`);
      } else if (previousUsername) {
        setStatus(`Changed from @${previousUsername} to @${saved.username}. The old handle is free again.`);
      } else {
        setStatus(`@${saved.username} is yours.`);
      }
    } catch (error) {
      // Each failure reads differently, so say which one it was.
      switch (error?.reason) {
        case CLAIM_ERRORS.TAKEN:
          setStatus(`@${normalizeUsername(usernameInput)} is already taken — try another.`);
          break;
        case CLAIM_ERRORS.INVALID:
          setStatus(error.message);
          break;
        case CLAIM_ERRORS.DENIED:
          setStatus(error.message);
          break;
        case CLAIM_ERRORS.UNAVAILABLE:
          setStatus(error.message);
          break;
        default:
          setStatus(error?.message || "Couldn't save that username.");
      }
    } finally {
      setSavingUsername(false);
    }
  };

  const handleSendRequest = async (targetUid) => {
    const currentUser = requireUser();
    if (!currentUser) return;

    setBusyUid(targetUid);
    setStatus("");

    try {
      const outcome = await sendFriendRequest(currentUser, targetUid);

      if (outcome === RELATIONSHIP.FRIENDS) {
        // They had already asked us, so this became an accept.
        setStatus("You're now friends — they'd already sent you a request.");
      } else {
        setStatus("Request sent. They'll see it on their Friends page.");
      }

      setSearchRelationship(outcome);
      await refresh();
    } catch (error) {
      setStatus(error?.message || "Couldn't send that request.");
    } finally {
      setBusyUid("");
    }
  };

  const handleCancelRequest = async (targetUid) => {
    const currentUser = requireUser();
    if (!currentUser) return;

    setBusyUid(targetUid);
    try {
      await cancelFriendRequest(currentUser, targetUid);
      setOutgoing((current) => current.filter((item) => item.uid !== targetUid));
      if (searchResult?.uid === targetUid) setSearchRelationship(RELATIONSHIP.NONE);
      setStatus("Request withdrawn.");
    } catch (error) {
      setStatus(error?.message || "Couldn't withdraw that request.");
    } finally {
      setBusyUid("");
    }
  };

  const handleAccept = async (requesterUid) => {
    const currentUser = requireUser();
    if (!currentUser) return;

    setBusyUid(requesterUid);
    try {
      await acceptFriendRequest(currentUser, requesterUid);
      if (searchResult?.uid === requesterUid) setSearchRelationship(RELATIONSHIP.FRIENDS);
      await refresh();
    } catch (error) {
      setStatus(error?.message || "Couldn't accept that request.");
    } finally {
      setBusyUid("");
    }
  };

  // Really does whatever is waiting. Safe to call twice.
  const commitDelete = useCallback(() => {
    const pending = pendingRef.current;
    const currentUser = userRef.current;
    pendingRef.current = null;
    setPendingDelete(null);
    if (!pending || !currentUser) return;

    const isRequest = pending.kind === "request";
    const work = isRequest
      ? declineFriendRequest(currentUser, pending.person.uid)
      : removeFriend(currentUser, pending.person.uid);
    work.catch((error) => {
      setStatus(error?.message || (isRequest ? "Couldn't delete that request." : "Couldn't remove that friend."));
      const setList = isRequest ? setRequests : setFriends;
      setList((current) => [pending.person, ...current.filter((item) => item.uid !== pending.person.uid)]);
    });
  }, []);

  useEffect(() => {
    if (!pendingDelete) return undefined;
    const timer = setTimeout(commitDelete, UNDO_MS);
    return () => clearTimeout(timer);
  }, [pendingDelete, commitDelete]);

  // Leaving the page, closing the tab or switching away from the app doesn't
  // cancel what you meant to do: it happens then instead of after the wait.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") commitDelete();
    };
    window.addEventListener("pagehide", commitDelete);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("pagehide", commitDelete);
      document.removeEventListener("visibilitychange", onHidden);
      commitDelete();
    };
  }, [commitDelete]);

  const startPending = (kind, person, list, setList) => {
    if (pendingRef.current) commitDelete();

    const pending = { kind, person, index: list.findIndex((item) => item.uid === person.uid), id: Date.now() };
    pendingRef.current = pending;
    setPendingDelete(pending);
    setList((current) => current.filter((item) => item.uid !== person.uid));
    if (searchResult?.uid === person.uid) setSearchRelationship(RELATIONSHIP.NONE);
  };

  const handleDecline = (request) => {
    if (!requireUser()) return;
    startPending("request", request, requests, setRequests);
  };

  const handleRemove = (friend) => {
    if (!requireUser()) return;
    startPending("friend", friend, friends, setFriends);
  };

  const handleUndoDelete = () => {
    const pending = pendingRef.current;
    pendingRef.current = null;
    setPendingDelete(null);
    if (!pending) return;

    const setList = pending.kind === "request" ? setRequests : setFriends;
    setList((current) => {
      const rest = current.filter((item) => item.uid !== pending.person.uid);
      rest.splice(Math.max(0, Math.min(pending.index, rest.length)), 0, pending.person);
      return rest;
    });
    if (searchResult?.uid === pending.person.uid) {
      setSearchRelationship(pending.kind === "request" ? RELATIONSHIP.INCOMING : RELATIONSHIP.FRIENDS);
    }
  };

  const copyToClipboard = async (value, label) => {
    try {
      await navigator.clipboard.writeText(value);
      setStatus(`${label} copied.`);
    } catch {
      setStatus(`Couldn't copy automatically — select and copy it manually.`);
    }
  };

  /**
   * The phone's own share sheet where there is one (WhatsApp, Messages…),
   * otherwise the link is copied. Backing out of the sheet is not an error.
   */
  const shareInvite = async () => {
    if (!inviteLink) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Join me on U.Do",
          text: "Add me on U.Do so we can keep each other's streaks going.",
          url: inviteLink,
        });
        return;
      } catch (error) {
        if (error?.name === "AbortError") return;
      }
    }
    copyToClipboard(inviteLink, "Invite link");
  };

  // A note says its piece and goes, rather than sitting there for the rest
  // of the visit.
  useEffect(() => {
    if (!status) return undefined;
    const timer = setTimeout(() => setStatus(""), 5000);
    return () => clearTimeout(timer);
  }, [status]);

  if (!user) {
    return (
      <section className="page friends-page">
        <header className="page-head">
          <h1 className="page-title">Friends</h1>
        </header>
        <article className="panel friends-signed-out">
          <p>Log in to share your streaks and follow your friends&apos; habits.</p>
          <button type="button" className="btn btn-primary" onClick={() => navigate("/login")}>
            Log in
          </button>
        </article>
      </section>
    );
  }

  const query = friendFilter.trim().toLowerCase();
  const me = { uid: user.uid, displayName: user.displayName, photoURL: user.photoURL, username: profile?.username, summary: mySummary };
  // Longest streak first: the list reads as who's keeping it up, not as an
  // address book. You sit wherever your own streak puts you.
  const shownPeople = friends
    .filter((friend) =>
      !query ||
      String(friend.displayName || "").toLowerCase().includes(query) ||
      String(friend.username || "").toLowerCase().includes(query)
    )
    .concat(query ? [] : me)
    .sort(byStreak);
  const keptToday = friends.filter((friend) => friendWeek(friend.summary)[6] > 0).length;

  // With one or two friends everything is open; past that, cards start
  // folded so the list stays scannable. Tapping flips just that one.
  const startsOpen = (uid) => friends.length <= 2 && uid !== user.uid;
  const isOpen = (uid) => toggled.has(uid) !== startsOpen(uid);
  const toggle = (uid) =>
    setToggled((current) => {
      const next = new Set(current);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });

  const focusField = (id) => {
    const input = document.getElementById(id);
    input?.scrollIntoView({ behavior: "smooth", block: "center" });
    input?.focus({ preventScroll: true });
  };

  const accept = (uid) => {
    setJoinedUid(uid);
    handleAccept(uid);
  };

  const switchSearchMode = () => {
    setSearchMode(searchMode === "code" ? "username" : "code");
    setSearchValue("");
    setSearchResult(null);
  };

  const waysIn = (
    <>
      {inviteLink ? (
        <button type="button" className="btn btn-primary" onClick={shareInvite}>
          <FiShare2 aria-hidden="true" /> Share your link
        </button>
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => focusField("friends-handle-input")}>
          Pick a username
        </button>
      )}
      <button type="button" className="btn" onClick={() => focusField("friends-add-input")}>
        <FiUserPlus aria-hidden="true" /> Add someone
      </button>
    </>
  );

  const handleField = (
    <>
      <div className="friends-field">
        <span className="friends-at" aria-hidden="true">@</span>
        <input
          id="friends-handle-input"
          placeholder="yourname"
          value={usernameInput}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck="false"
          aria-label="Your username"
          onChange={(event) => setUsernameInput(normalizeUsername(event.target.value))}
          onKeyDown={(event) => {
            if (event.key === "Enter") handleClaimUsername();
          }}
        />
        <button type="button" className="btn btn-primary" onClick={handleClaimUsername} disabled={savingUsername}>
          {savingUsername ? "Saving..." : profile?.username ? "Change" : "Claim"}
        </button>
      </div>
      <p className="panel-note">
        Letters, numbers and underscores, 3 to 20 characters.
        {profile?.username ? " Changing it frees the old one." : ""}
      </p>
    </>
  );

  return (
    <>
      <section className={`page friends-page settle${arrivedByLink ? " is-invited" : ""}${profileReady && !profile?.username ? " is-unnamed" : ""}`}>
        <header className="page-head">
          <div className="page-head-row">
            <div>
              <h1 className="page-title">Friends</h1>
              <p className="page-sub">
                Friends see your habit names, streaks and when you last checked in. Never your tasks, plans or money.
              </p>
            </div>

            <PageMenu label="Friend actions">
              <PageMenuLabel>Danger zone</PageMenuLabel>
              <ClearDataButton
                label="Remove all friends"
                noun="friendships and pending requests"
                count={friends.length + requests.length}
                clear={clearFriendGraph}
                onCleared={refresh}
              />
            </PageMenu>
          </div>

          {/* Where the page is one column, inviting sits below the whole list. */}
          {profileReady && friends.length > 0 ? <div className="friends-ways is-shortcut">{waysIn}</div> : null}
        </header>

        <div className="friends-main">
          {/* Only when there is something to answer, and then first. */}
          {requests.length > 0 ? (
            <section className="panel friends-asking">
              <h2 className="panel-title">
                {requests.length === 1 ? "1 friend request" : `${requests.length} friend requests`}
              </h2>
              <ul>
                {requests.map((request) => (
                  <li key={request.uid} className="friends-person">
                    <Avatar person={request} />
                    <Who person={request} />
                    <span className="friends-answers">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => accept(request.uid)}
                        disabled={busyUid === request.uid}
                        aria-label={`Accept request from ${request.displayName || "them"}`}
                      >
                        <FiCheck aria-hidden="true" /> {busyUid === request.uid ? "Accepting..." : "Accept"}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => handleDecline(request)}
                        disabled={busyUid === request.uid}
                        aria-label={`Delete request from ${request.displayName || "them"}`}
                      >
                        Delete
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <FriendsFocusing compact />

          <section className="panel people" aria-busy={loading}>
            <div className="people-head">
              <h2 className="panel-title">Your friends</h2>
              <p className="panel-note">
                {loading
                  ? "Checking..."
                  : keptToday
                    ? `${keptToday} of ${friends.length} kept going today`
                    : friends.length
                      ? `${friends.length} ${friends.length === 1 ? "friend" : "friends"}`
                      : ""}
              </p>
              {friends.length > 4 ? (
                <label className="people-find">
                  <FiSearch aria-hidden="true" />
                  <input
                    placeholder="Find a friend"
                    value={friendFilter}
                    onChange={(event) => setFriendFilter(event.target.value)}
                    aria-label="Find a friend"
                  />
                </label>
              ) : null}
              <button
                type="button"
                className="btn btn-icon"
                onClick={refresh}
                disabled={loading}
                aria-label="Check for new friends and requests"
                title="Check for new friends and requests"
              >
                <FiRefreshCw aria-hidden="true" />
              </button>
            </div>

            {loading && friends.length === 0 ? (
              <ul className="people-list" aria-label="Loading your friends">
                <EmptySeats count={4} />
              </ul>
            ) : listFailed && friends.length === 0 ? (
              <div className="people-empty">
                <p>Your friends couldn&apos;t be loaded. They&apos;re still there.</p>
                <button type="button" className="btn" onClick={refresh}>
                  Try again
                </button>
              </div>
            ) : shownPeople.length === 0 ? (
              <p className="empty">No friend matches &ldquo;{friendFilter}&rdquo;.</p>
            ) : (
              <>
                <WeekHead />
                <ul className="people-list">
                  {shownPeople.map((person) =>
                    person === me ? (
                      <Person key={me.uid} person={me} isMe open={isOpen(me.uid)} onToggle={() => toggle(me.uid)} />
                    ) : (
                      <Person
                        key={person.uid}
                        person={person}
                        isNew={person.uid === joinedUid}
                        open={isOpen(person.uid)}
                        onToggle={() => toggle(person.uid)}
                      >
                        <div className="person-foot">
                          <p>
                            {person.summary?.totalCount ? (
                              <span>
                                {person.summary.doneCount} of {person.summary.totalCount} done
                              </span>
                            ) : null}
                            {person.badgeCount ? (
                              <span>
                                {person.badgeCount} {person.badgeCount === 1 ? "badge" : "badges"}
                              </span>
                            ) : null}
                            <Mutuals uid={user.uid} friendUid={person.uid} />
                          </p>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => handleRemove(person)}
                            aria-label={`Remove ${person.displayName}`}
                          >
                            Remove
                          </button>
                        </div>
                      </Person>
                    )
                  )}
                  {friends.length === 0 ? <EmptySeats count={2} /> : null}
                </ul>
                {friends.length === 0 ? (
                  <div className="people-empty">
                    <p>
                      <strong>These seats are for your people.</strong>{" "}
                      {inviteLink
                        ? "Send someone your link and their week lines up with yours."
                        : "Pick a username and you get a link to send them."}
                    </p>
                    <div className="friends-ways">{waysIn}</div>
                  </div>
                ) : null}
              </>
            )}
          </section>
        </div>

        <div className="friends-side">
          <section className="panel friends-add">
            <h2 className="panel-title">
              <label htmlFor="friends-add-input">
                {searchMode === "code" ? "Add by invite code" : "Add by username"}
              </label>
            </h2>

            <div className="friends-field">
              {searchMode === "username" ? <span className="friends-at" aria-hidden="true">@</span> : null}
              <input
                id="friends-add-input"
                placeholder={searchMode === "code" ? "ABCD2345" : "theirname"}
                value={searchValue}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck="false"
                onChange={(event) =>
                  setSearchValue(
                    searchMode === "code"
                      ? normalizeInviteCode(event.target.value)
                      : normalizeUsername(event.target.value)
                  )
                }
                onKeyDown={(event) => {
                  if (event.key === "Enter") runSearch(searchMode, searchValue);
                }}
              />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => runSearch(searchMode, searchValue)}
                disabled={searching || !searchValue}
              >
                {searching ? "Finding..." : "Find"}
              </button>
            </div>
            <button type="button" className="friends-switch" onClick={switchSearchMode}>
              {searchMode === "code" ? "Use a username instead" : "Use an invite code instead"}
            </button>

            {searchResult ? (
              <div className="friends-person friends-found">
                <Avatar person={searchResult} />
                <Who person={searchResult} note={searchMutuals?.count ? mutualLine(searchMutuals) : ""} />

                {/* The action follows the real relationship, so the row can never
                    offer to send a request that already exists. */}
                {searchRelationship === RELATIONSHIP.SELF ? (
                  <span className="friends-state">That&apos;s you</span>
                ) : searchRelationship === RELATIONSHIP.FRIENDS ? (
                  <span className="friends-state is-friends">
                    <FiCheck aria-hidden="true" /> Friends
                  </span>
                ) : searchRelationship === RELATIONSHIP.OUTGOING ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => handleCancelRequest(searchResult.uid)}
                    disabled={busyUid === searchResult.uid}
                  >
                    <FiX aria-hidden="true" /> {busyUid === searchResult.uid ? "Cancelling..." : "Cancel request"}
                  </button>
                ) : searchRelationship === RELATIONSHIP.INCOMING ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => accept(searchResult.uid)}
                    disabled={busyUid === searchResult.uid}
                  >
                    <FiCheck aria-hidden="true" /> {busyUid === searchResult.uid ? "Accepting..." : "Accept request"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handleSendRequest(searchResult.uid)}
                    disabled={busyUid === searchResult.uid}
                  >
                    <FiUserPlus aria-hidden="true" /> {busyUid === searchResult.uid ? "Sending..." : "Connect"}
                  </button>
                )}
              </div>
            ) : null}

            {outgoing.length > 0 ? (
              <div className="friends-sent">
                <h3 className="panel-note">
                  Waiting on {outgoing.length === 1 ? "1 person" : `${outgoing.length} people`}. Withdrawing removes it
                  from their page.
                </h3>
                <ul>
                  {outgoing.map((person) => (
                    <li key={person.uid} className="friends-person">
                      <Avatar person={person} />
                      <Who person={person} />
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleCancelRequest(person.uid)}
                        disabled={busyUid === person.uid}
                        aria-label={`Withdraw request to ${person.displayName}`}
                      >
                        {busyUid === person.uid ? "Cancelling..." : "Withdraw"}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          {profileReady ? (
            <section className="panel friends-invite">
              <h2 className="panel-title">{profile?.username ? "Invite" : "Pick a username"}</h2>

              {profile?.inviteCode ? (
                <>
                  <p className="panel-note">Your link is the quickest way in. It opens straight to you.</p>
                  <button type="button" className="btn btn-primary friends-share" onClick={shareInvite}>
                    <FiShare2 aria-hidden="true" /> Share your link
                  </button>
                  <code className="friends-link">{inviteLink}</code>
                  <div className="friends-own">
                    <span className="label">Invite code</span>
                    <code>{profile.inviteCode}</code>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => copyToClipboard(profile.inviteCode, "Invite code")}
                      aria-label="Copy invite code"
                    >
                      <FiCopy aria-hidden="true" /> Copy
                    </button>
                  </div>
                </>
              ) : null}

              {profile?.username ? (
                // Keyed by the name, so it folds itself away once a change lands.
                <details key={profile.username} className="friends-handle">
                  <summary className="friends-own">
                    <span className="label">Username</span>
                    <strong>@{profile.username}</strong>
                    <span className="btn btn-sm">Change</span>
                  </summary>
                  {handleField}
                </details>
              ) : (
                <>
                  <p className="panel-note">It&apos;s how friends find you, and it gives you a link to share.</p>
                  {handleField}
                </>
              )}
            </section>
          ) : null}
        </div>
      </section>

      {/* Fixed, so it is in view from wherever on the page it was caused. */}
      {status ? (
        <p className={`friends-status${pendingDelete ? " is-raised" : ""}`} role="status">
          {status}
        </p>
      ) : null}

      {pendingDelete ? (
        <UndoToast
          key={pendingDelete.id}
          leading={<Avatar person={pendingDelete.person} />}
          title={pendingDelete.kind === "request" ? "Request deleted" : "Friend removed"}
          detail={pendingDelete.person.displayName || "U.Do user"}
          duration={UNDO_MS}
          onUndo={handleUndoDelete}
        />
      ) : null}
    </>
  );
}

export default Friends;

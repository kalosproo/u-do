import { doc, onSnapshot, query, where } from "firebase/firestore";

import { db } from "../services/firebase";
import { examsCollection, focusCollection, habitsCollection, plannerCollection, tasksCollection } from "../services/paths";
import { enablePush, fetchPushSubscription, readWindow } from "../services/push";
import { toDateKey } from "../utils/dateKeys";
import { planReminders } from "../utils/phoneReminders";
import { Phone } from "./phone";

const ASKED = "u_do_app_asked";
const SETTLE_MS = 800;

/** The first time someone signs in, ask to notify them; yes turns reminders on, unless they had switched them off. */
export const askOnce = async (uid) => {
  if (localStorage.getItem(ASKED)) return;
  localStorage.setItem(ASKED, "1");
  const { allowed } = await Phone.askToNotify();
  if (!allowed) return;
  const saved = await fetchPushSubscription(uid);
  if (saved?.enabled !== false) await enablePush(uid, { ...readWindow(saved), types: saved?.types });
};

/**
 * Keeps the phone's queue in step with the account: any change, made here or
 * arriving from another device while the app is running, works it out again.
 */
export const followReminders = (uid) => {
  const now = {};
  let timer;

  const requeue = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (now.settings === undefined || !now.tasks || !now.habits || !now.plans || !now.exams || !now.focusDays) return;
      const items = now.settings?.enabled ? planReminders(now, { ...readWindow(now.settings), types: now.settings.types }) : [];
      Phone.setReminders({ items });
    }, SETTLE_MS);
  };

  const follow = (name, source) =>
    onSnapshot(
      source,
      ({ docs }) => {
        now[name] = docs.map((entry) => entry.data());
        requeue();
      },
      () => {},
    );

  const fortnight = toDateKey(new Date(Date.now() - 13 * 86_400_000));
  const stops = [
    follow("tasks", tasksCollection(uid)),
    follow("habits", habitsCollection(uid)),
    follow("plans", plannerCollection(uid)),
    follow("exams", examsCollection(uid)),
    follow("focusDays", query(focusCollection(uid), where("date", ">=", fortnight))),
    onSnapshot(
      doc(db, "pushSubscriptions", uid),
      (snapshot) => {
        now.settings = snapshot.data() ?? null;
        requeue();
      },
      () => {},
    ),
  ];

  // The queue covers a week and today's repeats, so it is topped up on each return.
  const onReturn = () => document.visibilityState === "visible" && requeue();
  document.addEventListener("visibilitychange", onReturn);

  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onReturn);
    stops.forEach((stop) => stop());
  };
};

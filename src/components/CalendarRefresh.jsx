import { useEffect } from "react";
import { useAuth } from "../hooks/useAuth";
import { watchCalendar } from "../services/calendarFeed";

export default function CalendarRefresh() {
  const { user } = useAuth();
  useEffect(() => {
    if (user) return watchCalendar(user);
  }, [user]);
  return null;
}

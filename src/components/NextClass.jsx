import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { currentOrNext, describeWait } from "../utils/timetable";

const clock = (time) => {
  const [h, m] = time.split(":").map(Number);
  const at = new Date();
  at.setHours(h, m, 0, 0);
  return at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
};

/** Home's one line about the timetable: the class on now, or the next one. */
function NextClass({ classes }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const info = currentOrNext(classes, now);
  if (!info) return null;
  const { cls, status, minutes } = info;
  const isNow = status === "now";

  return (
    <Link to="/planner" className="next-class" aria-label={`${isNow ? "Now" : "Next"}: ${cls.subject}`}>
      <span className="next-class-when">{isNow ? "In class now" : `Next class ${describeWait(minutes, cls, now)}`}</span>
      <strong className="next-class-subject">{cls.subject}</strong>
      <span className="next-class-meta">
        {isNow ? `Until ${clock(cls.end)}` : `${clock(cls.start)} to ${clock(cls.end)}`}
        {cls.room ? `, ${cls.room}` : ""}
      </span>
    </Link>
  );
}

export default NextClass;

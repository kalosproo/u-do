import { useEffect } from "react";
import { Link } from "react-router-dom";
import { FiCheck, FiDownload } from "react-icons/fi";

import BrandLogo from "../components/BrandLogo";
import FlipCard from "../components/focus/FlipCard";
import { APK_URL, isIOS } from "../services/install";
import { todayKey } from "../utils/dateKeys";
import "../styles/landing.css";

const HILL =
  "M0 92 C 130 60 260 24 420 40 C 610 58 700 128 880 118 C 1040 110 1150 44 1290 40 C 1360 38 1410 52 1440 62 V320 H0 Z";

// The sample day in the hero. "live" is the one that ticks itself.
const TODAY = [
  { title: "Gym at 6", state: "done" },
  { title: "Reply to the club email", state: "done" },
  { title: "Physics worksheet, questions 1 to 10", state: "live" },
  { title: "Chemistry lab report", due: "6 pm" },
  { title: "Groceries run", due: "8 pm" },
  { title: "Call home", due: "9 pm" },
];

/** A row of days, newest last: "x" was kept, "." was missed. */
const Dots = ({ days }) => (
  <span className="land-dots">
    {[...days].map((day, i) => (
      <i key={i} className={day === "x" ? "dot-filled" : "dot-empty"} />
    ))}
  </span>
);

const Hill = ({ children, fill }) => (
  <svg className="land-hill" viewBox="0 0 1440 320" preserveAspectRatio="none" aria-hidden="true">
    {children}
    <path d={HILL} fill={fill} />
  </svg>
);

/** A working day in U.Do, drawn with the app's own pieces and set among the hills. */
const SampleDay = () => (
  <div
    className="land-day-sheets"
    role="img"
    aria-label="A sample day in U.Do: today's tasks being ticked off, minutes focused, habit streaks and this month's money."
  >
    <div className="panel land-tasks">
      <div className="land-row">
        <strong className="panel-title">
          {new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
        </strong>
        <span className="land-count">
          <span>2 of 6 done</span>
          <span>3 of 6 done</span>
        </span>
      </div>
      <ul>
        {TODAY.map(({ title, state = "", due }) => (
          <li key={title} className={state && `is-ticked is-${state}`}>
            <span className="land-tick">{state ? <FiCheck /> : null}</span>
            <span className={state && "is-struck"}>{title}</span>
            {due ? <span className="land-due">{due}</span> : null}
          </li>
        ))}
      </ul>
    </div>

    <div className="panel land-focus">
      <svg viewBox="0 0 120 120">
        <circle cx="60" cy="60" r="52" />
        <circle cx="60" cy="60" r="52" pathLength="100" className="is-done" />
      </svg>
      <span className="land-focus-figure">
        <strong className="stat-value">50</strong>
        <small>of 75 min</small>
      </span>
      <span className="panel-note">Focused today</span>
    </div>

    <div className="panel land-side">
      <div className="land-habit">
        <span>Morning walk</span>
        <small>12 days</small>
        <Dots days="xxxxxxx" />
      </div>
      <div className="land-habit">
        <span>Read 10 pages</span>
        <small>4 days</small>
        <Dots days="xx.xxxx" />
      </div>
      <div className="land-money">
        <span>
          <small>In this month</small>
          <strong className="amount-in">₹12,500</strong>
        </span>
        <span>
          <small>Out</small>
          <strong>₹7,420</strong>
        </span>
      </div>
    </div>
  </div>
);

const WEEK = [
  ["Mon", "Gym at 6", "Optics notes"],
  ["Tue", "Lab report"],
  ["Wed", "Revise organic chemistry", "Groceries run"],
  ["Thu", "Project call"],
  ["Fri", "Physics worksheet"],
  ["Sat", "Mock test"],
  ["Sun", "Laundry"],
];

const Moment = ({ name, time, title, body, children }) => (
  <article className={`land-moment is-${name}`}>
    <div className="land-wrap">
      <p className="land-time">{time}</p>
      <div className="panel land-sheet">
        <div className="land-say">
          <h3>{title}</h3>
          <p>{body}</p>
        </div>
        {children}
      </div>
    </div>
  </article>
);

// The same day from both sides of a friendship. The first three are shared; the rest never leave.
const YOU_SEE = [
  "Morning walk, 12 days in a row",
  "Focusing on physics, 18 min left",
  "4 h 10 min of focus this week",
  "Chemistry lab report, due today",
  "Lunch at Paradise, ₹248",
  "Physics midterm in 12 days",
];
const FRIEND_SEES = [YOU_SEE[0], "Focusing, 18 min left", YOU_SEE[2]];

const START = "/login?mode=signup";

/**
 * What a signed-out visitor sees at /: what U.Do is, in one screen, and a way
 * in. Signed-in people never see it; / is their Home. Indexable, because this
 * is the page search engines and the AdSense review should find.
 *
 * Every claim on it describes something the app does today.
 */
function Landing() {
  useEffect(() => {
    const previous = document.title;
    document.title = "U.Do — Tasks, habits, focus and money in one calm place";
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <div className="landing">
      <header className="land-wrap land-nav">
        <BrandLogo />
        <Link to="/login" className="land-login">
          Log in
        </Link>
      </header>

      <main>
        <section className="land-hero">
          <div className="land-wrap">
            <div className="settle">
              <h1>A clear view of everything you&apos;re doing.</h1>
              <p className="land-lead">
                Plan the week, build habits that last, study with a timer that feels like a desk
                clock, and keep an eye on your money. Free to use, on your phone or laptop.
              </p>
              <div className="land-ways-in">
                <Link to={START} className="btn btn-primary land-start">
                  Get started
                </Link>
                {isIOS() ? null : (
                  <a className="btn land-start" href={APK_URL}>
                    <FiDownload /> Android APK
                  </a>
                )}
              </div>
            </div>
            <SampleDay />
          </div>
          <Hill fill="url(#land-mist)">
            <linearGradient id="land-mist" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0.5" />
              <stop offset="1" stopOpacity="0" />
            </linearGradient>
          </Hill>
        </section>

        <section className="land-passing" aria-labelledby="land-passing-title">
          <span className="land-orb" aria-hidden="true">
            <span className="view-sun" />
          </span>

          <div className="land-passing-head">
            <h2 id="land-passing-title" className="land-wrap">One day, morning to night</h2>
          </div>

          <Moment
            name="morning"
            time="8 am"
            title="It reminds you until it's done"
            body="Give a task a date, a time or a repeat. Reminders come every half hour, only inside the hours you choose, and stop when you tick it."
          >
            <div
              className="land-nudges"
              role="img"
              aria-label="Reminders every half hour from 8 am, stopping once the task is ticked at 11 am."
            >
              <div className="land-nudge-marks">
                {Array.from({ length: 27 }, (_, i) => (
                  <i key={i} className={i < 6 ? "is-sent" : i === 6 ? "is-tick" : ""}>
                    {i === 6 ? <FiCheck /> : null}
                  </i>
                ))}
              </div>
              <span>8 am</span>
              <span>Lab report ticked</span>
              <span>9 pm</span>
            </div>
          </Moment>

          <Moment
            name="noon"
            time="1 pm"
            title="A week you can see"
            body="Lay the week out day by day, or let the AI planner spread your tasks across it."
          >
            <ol className="land-week">
              {WEEK.map(([day, ...items]) => (
                <li key={day}>
                  <strong>{day}</strong>
                  {items.map((item) => (
                    <span key={item}>{item}</span>
                  ))}
                </li>
              ))}
            </ol>
          </Moment>

          <Moment
            name="dusk"
            time="6 pm"
            title="Focus like it matters"
            body="A flip-clock study timer with rain and wave sounds, breaks built in, and your focus time tracked."
          >
            <div className="land-clock" role="img" aria-label="A flip clock showing 25 minutes.">
              <FlipCard value="25" />
              <FlipCard value="00" />
            </div>
          </Moment>

          <Moment
            name="night"
            time="10 pm"
            title="Tick the habits, log the money"
            body="A streak grows day by day, and a missed day says so plainly. Log what comes in and goes out, see the month at a glance, and export it whenever you like."
          >
            <div className="land-night">
              <div role="img" aria-label="Four weeks of three habits, with the missed days left empty.">
                {[
                  ["Morning walk", "xxxxxxxxxxxxx.xxxxxxxxxxxxxx"],
                  ["Read 10 pages", "xx.xxxxxx.xxxxxxx.xxxxx.xxxx"],
                  ["Lights out by 11", "x.xxx..xxxxxx.xxxx.xxxxxxx.x"],
                ].map(([title, days]) => (
                  <div key={title} className="land-month">
                    <span>{title}</span>
                    <Dots days={days} />
                  </div>
                ))}
              </div>
              <dl className="land-ledger">
                {[
                  ["Lunch at Paradise", "₹248"],
                  ["Metro card", "₹500"],
                  ["Pocket money", "+₹8,000"],
                ].map(([title, amount]) => (
                  <div key={title}>
                    <dt>{title}</dt>
                    <dd className={amount.startsWith("+") ? "amount-in" : ""}>{amount}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </Moment>
        </section>

        <section className="land-wrap land-friends" aria-labelledby="land-friends-title">
          <h2 id="land-friends-title">What a friend can see</h2>
          <div className="land-both">
            <div className="panel">
              <h3>You see</h3>
              <ul>
                {YOU_SEE.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <p>
                Add friends to keep each other going. They see your habit names and streaks, your
                badges, the friends you share, and when you&apos;re focusing, which you can turn
                off. Tasks, plans, money and exams stay with you.
              </p>
            </div>
            <div className="panel">
              <h3>Your friend sees</h3>
              <ul>
                {FRIEND_SEES.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section className="land-wrap">
          <div className="panel land-data">
            <div>
              <h2>Your data stays yours</h2>
              <p>
                We don&apos;t sell it and we don&apos;t read it. Export everything as a file, or delete
                your account and all of it in one go, whenever you want.
              </p>
              <Link to="/privacy">How we handle data</Link>
            </div>
            <pre role="img" aria-label="The start of an exported backup file, with your tasks, planner, expenses and habits in plain text.">
              {`{
  "exportedAt": "${todayKey()}T16:42:08.120Z",
  "data": {
    "tasks": [
      { "title": "Chemistry lab report",
        "dueDate": "${todayKey()}" }
    ],
    "planner": [ … ],
    "expenses": [ … ],
    "habits": [ … ]
  }
}`}
            </pre>
          </div>
        </section>

        <section className="land-wrap land-end">
          <h2>Start with one thing you want to get done.</h2>
          <Link to={START} className="btn btn-primary land-start">
            Get started
          </Link>
        </section>
      </main>

      <footer className="land-footer">
        <Hill />
        <div>
          <div className="land-wrap">
            <p>© 2026 U.Do. <a href="https://rahulmuttukuru.vercel.app/" target="_blank" rel="noreferrer noopener">Crafted by Rahul Muttukuru</a>, designed by Haneesh Varma.</p>
            <nav aria-label="Legal">
              <Link to="/pricing">Pricing, refunds and contact</Link>
              <Link to="/terms">Terms</Link>
              <Link to="/privacy">Privacy</Link>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default Landing;

import { Link } from "react-router-dom";

/**
 * The privacy text itself, shared by the /privacy page and the
 * read-and-accept box, so what people scroll through to agree is exactly
 * what the page says.
 */
function PrivacyContent() {
  return (
    <>
      <p>
        U.Do is a personal productivity workspace. This page explains what it stores,
        where that data goes, and what you can do about it. It is written to match
        how the app actually behaves.
      </p>

      <h2>Who runs U.Do</h2>
      <p>
        U.Do is an independent project by Rahul Muttukuru, and using it is covered
        by the <Link to="/terms">Terms of Service</Link>. For any privacy question,
        or to ask for your account to be deleted, email{" "}
        <a href="mailto:muttukururahul@gmail.com">muttukururahul@gmail.com</a>.
      </p>

      <h2>What we collect</h2>

      <h3>Your account</h3>
      <p>
        Your email address, and a password you choose — stored only as a hash by
        Firebase Authentication, never in a form we or anyone else can read. If you
        sign in with Google instead, we receive your name, email address and profile
        picture from Google.
      </p>

      <h3>What you put in the app</h3>
      <p>
        Tasks and their due dates, planner entries, habits and the days you tick them,
        and finance entries including amounts, categories and whether each is income or
        an expense. This is the content of the app — it exists because you typed it.
      </p>
      <p>
        If you use the focus timer while signed in, how many minutes you focused each
        day, how many sessions, and the subject you typed for them, so your study stats
        follow you between devices. Exam and deadline countdowns you add — a title, a
        date and an optional subject — are kept the same way, readable only by you, as
        are your class timetable and the marks you add to the grade tracker.
      </p>

      <h3>Your profile and friends</h3>
      <p>
        A display name, a username, an invite code and a profile picture, which other
        signed-in people can see so that search and invite links work. If you add
        friends, they can additionally see a summary of your habits: their names, your
        streaks, your completion rates, which of the last seven days you kept them, and
        when you last checked in. While you run a focus session they can also
        see that you are focusing and how long is left, and the leaderboard shows them
        your total focus time this week. They never see what you are studying, and you
        can turn both off on the Focus page. They can see which achievement
        badges you have earned and when, and who else they share as friends with you,
        so the app can show mutual friends. Nobody becomes your friend unless you
        accept their request, and you can remove a friend at any time. They cannot see
        your tasks, your planner, your finances, your exams, or anything else.
      </p>
      <p>
        If you set up calendar sync, U.Do makes a private link that your calendar app
        reads your exams and planner entries from. Anyone holding that link can see
        them, so keep it to yourself; resetting it on your Profile stops the old link
        working at once. Nobody gets a link unless you ask for one.
      </p>

      <h3>How the service is used</h3>
      <p>
        To run U.Do we keep counts of what each account has — how many active tasks,
        habits and friends, and how many transactions, plans and assistant requests
        this month — and when it was last active. We also keep a log of what kind of
        thing happened and when, such as &quot;added a transaction&quot; or
        &quot;completed a task&quot;. Neither ever includes what you wrote: not a title,
        not an amount, not a note. Deleting your account deletes both.
      </p>
      <p>
        U.Do&apos;s admins can see your name, email address, plan, payments and these
        counts, so they can run the service and help you. Each time one opens an account,
        it&apos;s logged. They can&apos;t see what you wrote.
      </p>

      <h3>Error reports</h3>
      <p>
        If the app crashes while you are signed in, it sends us a report of the error
        and the page it happened on, so we can fix it. Before a report is stored,
        email addresses, long numbers and anything after a &quot;?&quot; in a web
        address are removed. Reports do not include an account ID. We keep up to
        500 reports for up to 30 days and use a separate hashed account ID to
        limit submissions for one hour.
      </p>

      <h3>On your device</h3>
      <p>
        Your theme choice, your focus-timer settings, a running session, and a cached
        copy of your expenses and habits are kept in your browser&apos;s local storage, so the app opens fast and survives a brief
        loss of connection. Clearing your browser data removes it.
      </p>

      <h2>Where your data goes</h2>

      <h3>Firebase (Google)</h3>
      <p>
        U.Do uses Google Firebase for signing in and for notifications. Your content was
        also stored there, in Cloud Firestore. We are moving it to our own database on
        Cloudflare, and keep it in Firestore until the move is finished. Google
        processes it on our behalf.
      </p>

      <h3>Cloudflare</h3>
      <p>
        Cloudflare stores your content, once it has been moved from Firestore. In both
        places, access rules keep your workspace readable only by you; that includes the
        people who run U.Do, who cannot read your tasks, expenses or messages through the
        admin tools.
      </p>
      <p>
        Cloudflare also runs our server: sign-in checks, crash reports, usage counts,
        reminders, emails, payments for Pro, account deletion and the admin dashboard.
        It reads only what each job needs, such as the titles of what&apos;s due for a
        reminder. If you set up calendar sync, it also stores a copy of your exams and
        planner entries for the link, until you turn sync off, delete your account or
        don&apos;t open U.Do for 30 days. To limit repeated sign-in attempts, we store temporary counters
        keyed by hashes of your IP address, device identifier and email when available.
        Each counter expires after 15 minutes.
      </p>

      <h3>Vercel</h3>
      <p>
        The site is hosted on Vercel, which keeps standard server logs including IP
        addresses and request times, as any web host does.
      </p>

      <h3>The AI assistant</h3>
      <p>
        With your permission, U.Do sends AI requests to Cloudflare Workers AI.
        Depending on the feature, a request can include your question, tasks,
        planner entries, habits and financial records. You can decline before
        sending anything. We keep usage counters to enforce request limits.
      </p>

      <h3>Google AdSense</h3>
      <p>
        On the Free plan, signed-in pages show ads through Google AdSense, which sets its
        own cookies. Many people here are under 18, so we ask Google not to personalise
        the ads for anyone. That is Google&apos;s processing, not ours, and it is
        governed by{" "}
        <a
          href="https://policies.google.com/technologies/partner-sites"
          target="_blank"
          rel="noreferrer noopener"
        >
          Google&apos;s policy for partner sites
        </a>
        . We do not send your workspace content to AdSense.
      </p>

      <h3>Resend (email)</h3>
      <p>
        Resend sends our emails: the ones your account needs (welcome, confirming your
        address, a new password, deletion), the ones about paying for Pro, and the morning
        summary and monthly report if you turn them on. It receives your email address and
        that email&apos;s content — for a payment, the amount, dates and payment ID; for the
        morning summary, the titles of what&apos;s due, planned and to tick; for the monthly
        report, last month&apos;s totals for focus time, tasks, habits and spending — and
        nothing else. Both summaries are off unless you switch them on, and each has a
        one-tap unsubscribe.
      </p>

      <h3>Razorpay</h3>
      <p>
        If you buy Pro, the payment is handled by Razorpay. Your card, UPI or bank
        details go to Razorpay directly and never reach us. Razorpay tells us whether
        the subscription is active and the amount, date and status of each payment,
        and we keep that to know who is on Pro, along with when you agreed to pay and the
        price you agreed to. Razorpay processes your payment under
        its own privacy policy and the law that applies to payment providers.
      </p>

      <h2>What we do not do</h2>
      <ul>
        <li>We do not sell your data.</li>
        <li>We do not share your workspace content with anyone except as described above.</li>
        <li>We do not read your tasks, expenses, planner or AI prompts.</li>
        <li>We do not email you marketing.</li>
      </ul>

      <h2>Notifications</h2>
      <p>
        If you turn on reminders, your browser gives us a push token so we can send you
        a notification. We store that token, the time of day you chose, and which
        reminders you want. Turning reminders off deletes the token. We never use it
        for anything but the reminders you asked for.
      </p>

      <h2>Your controls</h2>
      <p>
        On your <Link to="/profile">Profile</Link> you can export everything you have
        put into U.Do as a JSON file, import it back, or permanently clear your entire
        workspace. Each page can also clear just its own data.
      </p>
      <p>
        <strong>Delete account</strong> at the bottom of Profile permanently removes
        the account itself and everything attached to it: your tasks, habits, planner
        and transactions, your profile and handle, your billing and reminder records,
        and your place in anyone else&apos;s friends list. It asks you to sign in again
        first, because an unattended laptop should not be two clicks from destroying
        an account. It cannot be undone and we cannot recover it for you.
      </p>

      <h2>Your rights</h2>
      <p>
        We use your data because you agreed to it when you signed up, and only for what
        this page describes. You can see it, correct it, take a copy, or withdraw your
        agreement by deleting your account, all from the app. You can also name someone to
        do this for you if you die or can&apos;t do it yourself: email us.
      </p>
      <p>
        For a privacy complaint, email{" "}
        <a href="mailto:muttukururahul@gmail.com">muttukururahul@gmail.com</a>. We answer
        within 48 hours and settle it within one month. If you&apos;re not happy with the
        answer, you can complain to the Data Protection Board of India.
      </p>
      <p>
        The companies above may store or handle your data outside India. If your data is
        ever leaked or lost, we&apos;ll tell you and the authorities, as the law requires.
      </p>

      <h2>How long we keep it</h2>
      <p>
        Until you delete it. Clearing your workspace removes the content immediately.
        Deleting your account removes the account and its content, including the
        record of your having accepted this policy. Backups you exported yourself are
        on your own device and are yours to manage.
      </p>
      <p>
        Three things outlive a deletion and it would be wrong not to say so. Our
        database keeps a history for repairs, so what you delete, your account included,
        remains in that history for at most 30 days. If we ever have to restore the database from it, accounts deleted since
        are removed again. Vercel&apos;s server logs keep IP addresses and request times on their
        own retention schedule, as any web host does. And anything you sent to the AI
        assistant was processed by the AI provider (Cloudflare, or Groq on older versions) under its terms. We cannot reach into its
        systems to remove it.
      </p>
      <p>
        A fourth applies only if you paid for Pro. Deleting your account cancels the
        subscription first, so nothing more is charged, but the record of each payment — amount, date, status,
        and when you agreed to it — is kept for as long as tax and accounting law requires, without your workspace
        content, and Razorpay keeps its own records under its own obligations.
      </p>

      <h2>Children</h2>
      <p>
        U.Do is built for students and is not intended for children under 13. We do not
        knowingly collect data from them. If you&apos;re under 18, a parent or guardian has
        to agree to you using it, and only they can pay for Pro. If you believe a child
        has created an account without that, email us and we will remove it.
      </p>

      <h2>Changes</h2>
      <p>
        If this policy changes in a way that affects you, the app shows a notice with a
        link to the new version. The version number at the top is how you can tell.
      </p>
    </>
  );
}

export default PrivacyContent;

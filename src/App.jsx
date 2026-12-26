import { lazy, Suspense, useEffect, useLayoutEffect } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigationType } from "react-router-dom";
import { IN_APP } from "./app/inApp";
import { useAuth } from "./hooks/useAuth";
import { useTheme } from "./hooks/useTheme";

// Keep route-only code (especially charts) out of the first app payload.
// Each page stays intact; Vite simply fetches it when its route is visited.
const pages = {
  "/": () => import("./pages/Home"),
  "/tasks": () => import("./pages/Tasks"),
  "/planner": () => import("./pages/Planner"),
  "/habits": () => import("./pages/Habits"),
  "/focus": () => import("./pages/Focus"),
  "/finance": () => import("./pages/Finance"),
  "/friends": () => import("./pages/Friends"),
  "/profile": () => import("./pages/Profile"),
};
const Home = lazy(pages["/"]);
const Tasks = lazy(pages["/tasks"]);
const Planner = lazy(pages["/planner"]);
const Habits = lazy(pages["/habits"]);
const Focus = lazy(pages["/focus"]);
const Finance = lazy(pages["/finance"]);
const Friends = lazy(pages["/friends"]);
const Profile = lazy(pages["/profile"]);
const Login = lazy(() => import("./pages/Login"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Terms = lazy(() => import("./pages/Terms"));
const Pricing = lazy(() => import("./pages/Pricing"));
const Landing = lazy(() => import("./pages/Landing"));
const NotFound = lazy(() => import("./pages/NotFound"));
const PhoneApp = IN_APP ? lazy(() => import("./app/PhoneApp")) : null;
import Sidebar from "./components/Sidebar";
import SunRidge from "./components/SunRidge";
import ProtectedRoute from "./components/ProtectedRoute";
import ErrorBoundary from "./components/ErrorBoundary";
import QuickCapture from "./components/QuickCapture";
import UdoBackground from "./components/UdoBackground";
import Drift from "./components/Drift";
import CommandPalette from "./components/CommandPalette";
import AndroidPop from "./components/AndroidPop";
import ConsentGate from "./components/ConsentGate";
import OfflineNotice from "./components/OfflineNotice";
import LimitNotice from "./components/LimitNotice";
import WelcomeTour from "./components/WelcomeTour";
import FocusScreen from "./components/focus/FocusScreen";
import VerifyEmailBanner from "./components/VerifyEmailBanner";
import AdSlot from "./components/AdSlot";
import IndexingPolicy from "./components/IndexingPolicy";
import { usePlan } from "./hooks/usePlan";
import KeyboardShortcuts from "./components/KeyboardShortcuts";
import CoachMarks from "./components/CoachMarks";

/** Fetches a page's code the moment someone reaches for its link. */
const preload = (path) => pages[path]?.().catch(() => {});

// This page's code downloads while Firebase restores the session, not after it.
// "/" waits: it is Home or the landing page, and only the session says which.
if (window.location.pathname !== "/") preload(window.location.pathname);

/** The signed-in chrome. Login sits outside it, on its own full-page canvas. */
function AppLayout() {
  const { user } = useAuth();
  const { adsEnabled: showAds, planId, loading } = usePlan();
  const { pathname } = useLocation();
  const arrival = useNavigationType();

  // Once this page has settled, fetch the others so the first tap doesn't wait.
  useEffect(() => {
    if (navigator.connection?.saveData) return undefined;
    const timer = setTimeout(() => Object.keys(pages).forEach(preload), 3000);
    return () => clearTimeout(timer);
  }, []);

  // A new page starts at its top; Back returns to where it was.
  useLayoutEffect(() => {
    if (arrival !== "POP") window.scrollTo(0, 0);
  }, [pathname, arrival]);

  return (
    <>
      <Sidebar user={user} preload={preload} onFree={Boolean(user) && !loading && planId === "free"} />
      <QuickCapture />
      <CommandPalette />
      <KeyboardShortcuts />

      <OfflineNotice />
      <LimitNotice user={user} />

      <main className="main-content">
        <div className="main-page">
          <VerifyEmailBanner />
          {/* Inside the shell, so the nav is there while the first page loads.
              Outside the keyed boundary, so moving on keeps the old page up
              until the next one is ready. */}
          <Suspense fallback={<RouteLoading />}>
            <ErrorBoundary key={pathname}>
              <Outlet />
            </ErrorBoundary>
          </Suspense>
        </div>
        {/* AdSense is for websites; its rules don't allow it inside an app. */}
        <AdSlot enabled={showAds && !IN_APP} />
      </main>
    </>
  );
}

function AppRoutes() {
  const { user } = useAuth();

  return (
    <Suspense fallback={<span className="route-wait" />}>
      <Routes>
      {/* Already signed in? The login form has nothing to offer. */}
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />

      {/* Signed out, / is the landing page: what U.Do is and a way in.
          Signed in, it is Home inside the app shell. Someone holding the app
          already knows what it is, so there it goes straight to the way in. */}
      {user ? null : <Route path="/" element={IN_APP ? <Navigate to="/login" replace /> : <Landing />} />}

      <Route element={<AppLayout />}>
        {/* Browsable signed out: a guest sees the page and is sent to login
            only when they try to change something. */}
        {user ? <Route path="/" element={<Home />} /> : null}
        <Route path="/finance" element={<Finance />} />
        <Route path="/planner" element={<Planner />} />
        <Route path="/tasks" element={<Tasks />} />
        <Route path="/habits" element={<Habits />} />
        <Route path="/focus" element={<Focus />} />
        <Route path="/friends" element={<Friends />} />

        {/* Readable signed out, and readable while the consent prompt is up:
            someone deciding whether to accept has to be able to read it. */}
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/pricing" element={<Pricing />} />

        {/* Nothing to show a guest: every control on it needs an account. */}
        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <Profile />
            </ProtectedRoute>
          }
        />

        {/* A real 404 inside the app shell, rather than bouncing to the
            dashboard and leaving the user wondering what happened. */}
        <Route path="*" element={<NotFound />} />
      </Route>
      </Routes>
    </Suspense>
  );
}

/** A page's outline: its title on the view, then one sheet of rows. */
function RouteLoading() {
  return (
    <div className="page route-loading" role="status" aria-live="polite">
      <span className="sr-only">Loading page…</span>
      <div>
        <div className="skeleton skeleton-title" />
        <div className="skeleton skeleton-subtitle" />
      </div>
      <div className="panel">
        {[62, 44, 71, 53, 38].map((width) => (
          <div key={width} className="skeleton-line">
            <span className="skeleton" />
            <span className="skeleton" style={{ width: `${width}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}

function App() {
  const { loading } = useAuth();
  const { theme, palette } = useTheme();

  // The browser's own bars take the page's colour. Read a tick later, once the
  // provider above has written the theme to the root element.
  useEffect(() => {
    const timer = setTimeout(() => {
      const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
    });
    return () => clearTimeout(timer);
  }, [theme, palette]);

  return (
    <>
      {/* Mounted once, outside the routes and there from the first paint, so
          nothing restarts it or leaves a second one behind. */}
      <UdoBackground><Drift /></UdoBackground>

      {/* Hold the whole app until Firebase has restored any existing session,
          otherwise a protected route redirects a signed-in user on every
          reload. */}
      {loading ? (
        <div className="app-loading" role="status" aria-live="polite">
          <SunRidge />
          <p>Syncing your workspace…</p>
        </div>
      ) : (
        <BrowserRouter>
          {/* One stacking context for everything the app draws. The background is
              position: fixed, so without this it paints over any page whose own
              content is not positioned — Login and the 404 among them. Portalled
              overlays mount to document.body, outside this wrapper, so they still
              sit above it. */}
          <IndexingPolicy />
          {PhoneApp ? <Suspense fallback={null}><PhoneApp /></Suspense> : null}
          <div className="app-layer">
            <AppRoutes />
          </div>

          {/* The full-screen focus timer, over whichever page started it. */}
          <FocusScreen />

          {IN_APP ? null : <AndroidPop />}

          {/* Before the consent prompt, so the prompt renders above it. */}
          <WelcomeTour />

          {/* One-time arrows pointing at the main controls. */}
          <CoachMarks />

          {/* Outside the routes so it covers every page, and portalled to the body
              so it sits above the background layer. */}
          <ConsentGate />
        </BrowserRouter>
      )}
    </>
  );
}

export default App;

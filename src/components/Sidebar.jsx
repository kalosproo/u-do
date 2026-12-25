import { lazy, startTransition, Suspense, useEffect, useOptimistic, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { signOut } from "firebase/auth";
import {
  FiActivity,
  FiCalendar,
  FiCheckSquare,
  FiClock,
  FiDollarSign,
  FiDroplet,
  FiGrid,
  FiLogIn,
  FiLogOut,
  FiMenu,
  FiMoon,
  FiPlus,
  FiSidebar,
  FiSun,
  FiUsers,
  FiX,
} from "react-icons/fi";
import { auth } from "../services/firebase";
import BrandLogo from "./BrandLogo";
import { useTheme } from "../hooks/useTheme";
import { resolveUserPhoto } from "../utils/profilePhoto";

const COLLAPSE_KEY = "u_do_sidebar_collapsed";
const AIAssistant = lazy(() => import("./AIAssistant"));

const readCollapsed = () => {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
};

const LINKS = [
  { to: "/", label: "Home", icon: <FiGrid /> },
  { to: "/tasks", label: "Tasks", icon: <FiCheckSquare /> },
  { to: "/planner", label: "Planner", icon: <FiCalendar /> },
  { to: "/habits", label: "Habits", icon: <FiActivity /> },
  { to: "/focus", label: "Focus", icon: <FiClock /> },
  { to: "/finance", label: "Finance", icon: <FiDollarSign /> },
  { to: "/friends", label: "Friends", icon: <FiUsers /> },
];

/** The bottom bar's slots. The third is Capture, and More stands for the rest. */
const BAR = ["/", "/tasks", null, "/planner"];

const THEMES = [
  { id: "dark", mono: "Black", colour: "Dark", icon: <FiMoon /> },
  { id: "light", mono: "White", colour: "Light", icon: <FiSun /> },
  { id: "glass", mono: "Glass", colour: "Glass", icon: <FiDroplet /> },
];

const capture = () => window.dispatchEvent(new Event("udo:quick-capture"));

/**
 * One nav, laid out twice: a column on the landscape on a desktop, and below
 * 1024px a bar of the main pages with this column as the sheet behind "More".
 */
function Sidebar({ user, preload }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { theme, setTheme, palette } = useTheme();
  const sheetRef = useRef(null);
  const moreRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(readCollapsed);

  // The chip moves on the tap; the page follows once its code has arrived.
  const [here, setHere] = useOptimistic(pathname);

  // The rail width drives the main content's margin too, so the state lives on
  // the root element where the stylesheet can see it, same idea as the theme.
  useEffect(() => {
    document.documentElement.setAttribute("data-sidebar", isCollapsed ? "collapsed" : "full");

    try {
      localStorage.setItem(COLLAPSE_KEY, isCollapsed ? "1" : "0");
    } catch {
      /* Remembering the choice is best-effort. */
    }
  }, [isCollapsed]);

  useEffect(() => {
    if (!isOpen) return undefined;
    sheetRef.current.focus();
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      setIsOpen(false);
      moreRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  const userName = user?.displayName || user?.email?.split("@")[0] || "User";
  const profilePhoto = resolveUserPhoto(user);
  const at = LINKS.findIndex(({ to }) => to === here);
  const barAt = BAR.indexOf(here);

  // The sheet overlays the page on small screens, so following a link closes it.
  const close = () => setIsOpen(false);

  const handleAuthAction = async () => {
    close();
    if (!user) return navigate("/login");

    await signOut(auth);
    navigate("/login", { replace: true });
  };

  const linkProps = (to) => ({
    to,
    end: to === "/",
    className: `nav-item ${here === to ? "is-here" : ""}`,
    onPointerEnter: () => preload(to),
    onFocus: () => preload(to),
    onClick: () => {
      close();
      startTransition(() => setHere(to));
    },
  });

  return (
    <>
      {isOpen ? <div className="nav-scrim" onClick={close} /> : null}

      <aside
        id="app-nav"
        ref={sheetRef}
        tabIndex={-1}
        className={`sidebar ${isOpen ? "is-open" : ""} ${isCollapsed ? "is-collapsed" : ""}`}
      >
        <div className="nav-top">
          <BrandLogo />
          <button
            type="button"
            className="nav-tool"
            onClick={() => setIsCollapsed((collapsed) => !collapsed)}
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!isCollapsed}
            title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <FiSidebar />
          </button>
        </div>

        <button type="button" className="nav-item nav-capture" data-tip="capture" onClick={capture} title="Quick capture">
          <span className="nav-plus"><FiPlus /></span>
          <span className="nav-label">Capture</span>
        </button>

        <nav className="nav-links" aria-label="Main navigation" style={{ "--at": Math.max(at, 0) }}>
          <span className={`nav-chip ${at < 0 ? "is-off" : ""}`} aria-hidden="true" />
          {LINKS.map(({ to, label, icon }) => (
            <NavLink key={to} {...linkProps(to)} data-in-bar={BAR.includes(to) || undefined} title={label}>
              {icon}
              <span className="nav-label">{label}</span>
            </NavLink>
          ))}
        </nav>

        <Suspense fallback={<span className="nav-item" />}>
          <AIAssistant onOpen={close} />
        </Suspense>

        <div className="nav-foot">
          <div className="nav-person">
            {user ? (
              <NavLink {...linkProps("/profile")} className="nav-me" aria-label="Open profile" title={userName}>
                {profilePhoto ? (
                  <img src={profilePhoto} alt="" className="profile-avatar" />
                ) : (
                  <span className="profile-avatar">{userName.trim().charAt(0).toUpperCase()}</span>
                )}
                <strong className="nav-label">{userName.trim().split(/\s+/)[0]}</strong>
              </NavLink>
            ) : null}
            <button
              type="button"
              className={user ? "nav-tool" : "nav-item"}
              onClick={handleAuthAction}
              aria-label={user ? "Log out" : "Log in"}
              title={user ? "Log out" : "Log in"}
            >
              {user ? <FiLogOut /> : <FiLogIn />}
              {user ? null : <span className="nav-label">Log in</span>}
            </button>
          </div>

          <div
            className="theme-pick"
            role="radiogroup"
            aria-label="Theme"
            style={{ "--at": THEMES.findIndex(({ id }) => id === theme) }}
          >
            <span className="nav-chip" aria-hidden="true" />
            {THEMES.map(({ id, [palette]: label, icon }) => (
              <label key={id} title={`${label} theme`}>
                <input
                  type="radio"
                  name="theme"
                  className="sr-only"
                  checked={theme === id}
                  onChange={(event) => setTheme(id, event.currentTarget.closest("label"))}
                  aria-label={label}
                />
                {icon}
                <span>{label}</span>
              </label>
            ))}
          </div>

          <p className="nav-credits">
            Crafted by Rahul Muttukuru
            <br />
            Designed by Haneesh Varma
          </p>
        </div>
      </aside>

      <nav className="mobile-bottom-nav" aria-label="Mobile navigation" style={{ "--at": barAt < 0 ? 4 : barAt }}>
        <span className="nav-chip" aria-hidden="true" />
        {BAR.map((path) => {
          if (!path) {
            return (
              <button key="capture" type="button" className="bar-capture" data-tip="capture" onClick={capture} aria-label="Capture something">
                <span className="nav-plus"><FiPlus /></span>
              </button>
            );
          }
          const { label, icon } = LINKS.find(({ to }) => to === path);
          return (
            <NavLink key={path} {...linkProps(path)}>
              {icon}
              <span>{label}</span>
            </NavLink>
          );
        })}
        <button
          ref={moreRef}
          type="button"
          className={`nav-item ${barAt < 0 ? "is-here" : ""}`}
          onClick={() => setIsOpen((open) => !open)}
          aria-expanded={isOpen}
          aria-controls="app-nav"
        >
          {isOpen ? <FiX /> : <FiMenu />}
          <span>More</span>
        </button>
      </nav>
    </>
  );
}

export default Sidebar;

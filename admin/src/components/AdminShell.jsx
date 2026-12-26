import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigationType } from "react-router-dom";
import { FiLogOut, FiMenu, FiX } from "react-icons/fi";

import BrandLogo from "../../../src/components/BrandLogo.jsx";
import ThemePick from "../../../src/components/ThemePick.jsx";
import { useAdminAuth } from "../hooks/useAdminAuth.js";
import { BAR, SECTIONS } from "../navigation.js";
import Loading from "./Loading.jsx";

/** The main site's nav with the console's pages: a column on a computer, a bar and a sheet on a phone. */
export default function AdminShell() {
  const { user, role, signOut } = useAdminAuth();
  const { pathname } = useLocation();
  const arrival = useNavigationType();
  const sheetRef = useRef(null);
  const moreRef = useRef(null);
  const [isOpen, setIsOpen] = useState(false);

  const at = Math.max(SECTIONS.findIndex(({ path }) => path === pathname), 0);
  const barAt = BAR.indexOf(pathname);
  const name = user?.displayName || user?.email || "Admin";
  const close = () => setIsOpen(false);

  // A new page starts at its top; Back returns to where it was.
  useLayoutEffect(() => {
    if (arrival !== "POP") window.scrollTo(0, 0);
  }, [pathname, arrival]);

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

  const link = (section, className = "") => {
    const { path, label, Icon } = section;
    return (
      <NavLink
        key={path}
        to={path}
        end={path === "/"}
        className={({ isActive }) => `nav-item ${className} ${isActive ? "is-here" : ""}`}
        data-in-bar={BAR.includes(path) || undefined}
        onClick={close}
      >
        <Icon />
        <span className="nav-label">{label}</span>
      </NavLink>
    );
  };

  return (
    <>
      {isOpen ? <div className="nav-scrim" onClick={close} /> : null}

      <aside id="admin-nav" ref={sheetRef} tabIndex={-1} className={`sidebar ${isOpen ? "is-open" : ""}`}>
        <div className="nav-top">
          <BrandLogo />
          <span className="tag">Admin</span>
        </div>

        <nav className="nav-links" aria-label="Admin sections" style={{ "--at": at, "--group": SECTIONS[at].group }}>
          <span className="nav-chip" aria-hidden="true" />
          {SECTIONS.map((section, i) => link(section, i > 0 && section.group !== SECTIONS[i - 1].group ? "starts-group" : ""))}
        </nav>

        <div className="nav-foot">
          <div className="nav-person">
            <div className="nav-me" title={user?.email}>
              <span className="profile-avatar" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>
              <span className="nav-who">
                <strong>{name.trim().split(/[\s@]+/)[0]}</strong>
                <span>{role}</span>
              </span>
            </div>
            <button type="button" className="nav-tool" onClick={signOut} aria-label="Sign out" title="Sign out">
              <FiLogOut />
            </button>
          </div>
          <ThemePick />
        </div>
      </aside>

      <nav className="mobile-bottom-nav" aria-label="Main sections" style={{ "--at": barAt < 0 ? 4 : barAt }}>
        <span className="nav-chip" aria-hidden="true" />
        {BAR.map((path) => link(SECTIONS.find((section) => section.path === path)))}
        <button
          ref={moreRef}
          type="button"
          className={`nav-item ${barAt < 0 ? "is-here" : ""}`}
          onClick={() => setIsOpen((open) => !open)}
          aria-expanded={isOpen}
          aria-controls="admin-nav"
        >
          {isOpen ? <FiX /> : <FiMenu />}
          <span>More</span>
        </button>
      </nav>

      <main className="main-content">
        {/* Inside the shell, so the nav stays while a page loads. */}
        <div className="main-page">
          <Suspense fallback={<Loading>Loading…</Loading>}>
            <div key={pathname} className="page settle">
              <Outlet />
            </div>
          </Suspense>
        </div>
      </main>
    </>
  );
}

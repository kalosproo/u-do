import { useCallback, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { DEFAULT_THEME, THEMES, ThemeContext } from "./themeContext";
import { inkDrop } from "../utils/ink";
import { inkCanvas } from "../utils/inkCanvas";
import { readSky } from "../utils/sky";

const STORAGE_KEY = "u_do_theme";
const INK_MS = 1300;

const readStoredTheme = () => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return THEMES.includes(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
};

/** Writes the choice to the root element, which is what tokens.css keys off. */
const applyTheme = (theme) => {
  const root = document.documentElement;
  const glass = theme === "glass";
  root.toggleAttribute("data-glass", glass);
  // Glass is light by day and dark by night, like the view it shows.
  root.setAttribute("data-theme", glass ? (readSky().phase === "night" ? "dark" : "light") : theme);
};

let pouring = null;

/** Soaks the page in the next theme, starting from the control that was pressed. */
const pour = (update, from) => {
  if (!document.startViewTransition || !window.matchMedia("(prefers-reduced-motion: no-preference)").matches) {
    update();
    return;
  }

  const root = document.documentElement;
  const { innerWidth: width, innerHeight: height } = window;
  const box = from?.getBoundingClientRect() ?? { left: 0, top: 0, width, height };
  const drop = inkDrop(box.left + box.width / 2, box.top + box.height / 2, width, height);
  let ink = null;

  document.querySelector("canvas.ink")?.remove();
  root.setAttribute("data-inking", "");
  const transition = document.startViewTransition(() => {
    flushSync(update);
    // The ink is the colour of the ground it leaves behind.
    ink = inkCanvas(drop, getComputedStyle(root).getPropertyValue("--bg"));
    if (ink) document.body.append(ink.canvas);
  });
  pouring = transition;

  transition.ready
    .then(() => {
      const cut = root.animate(
        { clipPath: drop.frames.map((path) => `path("${path}")`) },
        { duration: INK_MS, fill: "both", pseudoElement: "::view-transition-new(root)" },
      );
      const paint = () => {
        if (pouring !== transition) return;
        ink?.draw(cut.currentTime / INK_MS);
        requestAnimationFrame(paint);
      };
      paint();
      // The first frame is the slow one: hold the pour for it, or it eats the start.
      cut.pause();
      requestAnimationFrame(() => requestAnimationFrame(() => cut.play()));
    })
    .catch(() => {});

  // A second press cuts the first pour short; only the last one clears up.
  transition.finished.finally(() => {
    ink?.canvas.remove();
    if (pouring !== transition) return;
    pouring = null;
    root.removeAttribute("data-inking");
  });
};

/** Black is the default; White and Glass are opt-in and remembered. */
export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(readStoredTheme);

  const setTheme = useCallback((next, from) => {
    pour(() => {
      setThemeState(next);
      applyTheme(next);
    }, from);
  }, []);

  useEffect(() => {
    applyTheme(theme);

    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      /* Remembering the choice is best-effort. */
    }

    if (theme !== "glass") return undefined;
    const timer = setInterval(() => applyTheme(theme), 300_000);
    return () => clearInterval(timer);
  }, [theme]);

  const value = useMemo(() => ({ theme, setTheme }), [theme, setTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

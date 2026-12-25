import { useCallback, useEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { DEFAULT_PALETTE, DEFAULT_THEME, PALETTES, THEMES, ThemeContext } from "./themeContext";
import { inkDrop } from "../utils/ink";
import { inkCanvas } from "../utils/inkCanvas";
import { readSky } from "../utils/sky";

const THEME_KEY = "u_do_theme";
const PALETTE_KEY = "u_do_palette";
const INK_MS = 1300;

const readStored = (key, choices, fallback) => {
  try {
    const stored = localStorage.getItem(key);
    return choices.includes(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
};

/** Writes the choice to the root element, which is what the token files key off. */
const applyTheme = (theme, palette) => {
  const root = document.documentElement;
  const glass = theme === "glass";
  root.toggleAttribute("data-glass", glass);
  root.toggleAttribute("data-colour", palette === "colour");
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
      cut.pause();
      // One clock for the cut and the ink, so neither runs ahead on a slow device.
      // It starts on the second frame: the first is slow, and would eat the start.
      let start;
      const paint = (now) => {
        if (pouring !== transition) return;
        const t = Math.min(1, (now - (start ?? now)) / INK_MS);
        cut.currentTime = t * INK_MS;
        ink?.draw(t);
        if (t === 1) cut.finish();
        else requestAnimationFrame(paint);
      };
      requestAnimationFrame((now) => {
        paint(now);
        requestAnimationFrame((next) => { start = next; });
      });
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

/** Black is the default; the other themes, and Colour, are opt-in and remembered. */
export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => readStored(THEME_KEY, THEMES, DEFAULT_THEME));
  const [palette, setPaletteState] = useState(() => readStored(PALETTE_KEY, PALETTES, DEFAULT_PALETTE));

  const setTheme = useCallback((next, from) => {
    pour(() => {
      setThemeState(next);
      applyTheme(next, palette);
    }, from);
  }, [palette]);

  const setPalette = useCallback((next, from) => {
    pour(() => {
      setPaletteState(next);
      applyTheme(theme, next);
    }, from);
  }, [theme]);

  useEffect(() => {
    applyTheme(theme, palette);

    try {
      localStorage.setItem(THEME_KEY, theme);
      localStorage.setItem(PALETTE_KEY, palette);
    } catch {
      /* Remembering the choice is best-effort. */
    }

    if (theme !== "glass") return undefined;
    const timer = setInterval(() => applyTheme(theme, palette), 300_000);
    return () => clearInterval(timer);
  }, [theme, palette]);

  const value = useMemo(() => ({ theme, setTheme, palette, setPalette }), [theme, setTheme, palette, setPalette]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

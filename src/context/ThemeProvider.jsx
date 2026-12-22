import { useEffect, useMemo, useState } from "react";
import { DEFAULT_THEME, THEMES, ThemeContext } from "./themeContext";
import { readSky } from "../utils/sky";

const STORAGE_KEY = "u_do_theme";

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

/** Dark is the default; Light and Glass are opt-in and remembered. */
export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(readStoredTheme);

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

  const value = useMemo(() => ({ theme, setTheme }), [theme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

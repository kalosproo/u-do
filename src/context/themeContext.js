import { createContext } from "react";

export const THEMES = ["dark", "light", "glass"];
export const DEFAULT_THEME = "dark";

/** Black, white and grey, or the same three themes in muted colour. */
export const PALETTES = ["mono", "colour"];
export const DEFAULT_PALETTE = "mono";

export const ThemeContext = createContext({
  theme: DEFAULT_THEME,
  setTheme: () => {},
  palette: DEFAULT_PALETTE,
  setPalette: () => {},
});

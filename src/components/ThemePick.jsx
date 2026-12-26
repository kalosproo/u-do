import { FiDroplet, FiMoon, FiSun } from "react-icons/fi";
import { useTheme } from "../hooks/useTheme";

const THEMES = [
  { id: "dark", mono: "Black", colour: "Dark", icon: <FiMoon /> },
  { id: "light", mono: "White", colour: "Light", icon: <FiSun /> },
  { id: "glass", mono: "Glass", colour: "Glass", icon: <FiDroplet /> },
];

/** Black, white or glass, at the foot of the nav. The admin console shows it too. */
export default function ThemePick() {
  const { theme, setTheme, palette } = useTheme();

  return (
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
  );
}

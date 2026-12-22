const HORIZON = 60;
const RISE = 36;

/** Where the sun stands, in percent of the sky: over the arc while focus runs, sinking behind the far ridge on a break. */
export const sunAt = (progress, isBreak = false) =>
  isBreak ? { x: 90, y: HORIZON + progress * 18 } : { x: 10 + progress * 80, y: HORIZON - Math.sin(progress * Math.PI) * RISE };

/** The whole arc as an SVG path in a 0 0 100 100 box. */
export const ARC = Array.from({ length: 41 }, (_, i) => sunAt(i / 40))
  .map(({ x, y }, i) => `${i ? "L" : "M"}${x} ${y.toFixed(2)}`)
  .join(" ");

/** How far through a phase, moving on whole seconds so the sky redraws at most once a second. */
export const secondsProgress = (remainingMs, minutes) => Math.min(1, Math.max(0, 1 - Math.ceil(remainingMs / 1000) / (minutes * 60)));

/** The dial reads 5 to 95 minutes, ridge to ridge. */
export const DIAL = { min: 5, max: 95, step: 5 };
export const dialProgress = (minutes) => Math.min(1, Math.max(0, (minutes - DIAL.min) / (DIAL.max - DIAL.min)));

/*
 * A drop of ink spreading over the page. This is its shape: how far it has run
 * in each direction at each moment. ThemeProvider clips the new page to it, and
 * inkCanvas draws the wet front that hides the cut.
 */
const FRAMES = 28;
const POINTS = 84;
const TURN = Math.PI * 2;

/** The cut stays this far behind the front, where the ink is solid. */
export const INSET = 56;

/** Ripples round the drop, as [how many, how strong]. */
export const WAVES = [[2, 0.09], [3, 0.1], [5, 0.075], [8, 0.05], [13, 0.03]];

const clamp = (v) => Math.min(1, Math.max(0, v));

/** How far the ink has run at time t, 0 to 1: it lands, takes a breath, then floods. */
export const spread = (t) => {
  const flood = clamp((t - 0.08) / 0.92);
  return 0.1 * (1 - (1 - clamp(t / 0.25)) ** 3) + 0.9 * flood * flood * (3 - 2 * flood);
};

/** Some directions run ahead and the rest catch up: at full spread they meet. */
const edgeAt = ({ reach, phases }, run, angle) =>
  reach * run ** WAVES.reduce((lag, [count, size], i) => lag + size * Math.sin(count * angle + phases[i]), 1);

/** A closed, smooth outline of the ink at time t. */
const outline = (drop, t) => {
  const run = spread(t);
  const at = Array.from({ length: POINTS }, (_, i) => {
    const angle = (i / POINTS) * TURN;
    const r = Math.max(0, edgeAt(drop, run, angle) - INSET);
    return [drop.x + Math.cos(angle) * r, drop.y + Math.sin(angle) * r];
  });
  const middle = (i) => at[i % POINTS].map((v, k) => ((v + at[(i + 1) % POINTS][k]) / 2).toFixed(1)).join(" ");
  return `M${middle(POINTS - 1)}${at.map((p, i) => `Q${p.map((v) => v.toFixed(1)).join(" ")} ${middle(i)}`).join("")}Z`;
};

/** One drop, landing at x, y on a page of this size. */
export const inkDrop = (x, y, width, height, random = Math.random) => {
  // A phone's snapshot can be taller than the window by its address bar.
  const reach = Math.hypot(Math.max(x, width - x), Math.max(y, height - y)) + 240;
  const drop = { x, y, reach, phases: WAVES.map(() => random() * TURN) };

  // Droplets thrown ahead of the front, for it to swallow.
  const drops = Array.from({ length: 12 }, () => {
    const angle = random() * TURN;
    const born = 0.04 + random() * 0.5;
    const away = edgeAt(drop, spread(born), angle) + 50 + random() * reach * 0.13;
    return { x: x + Math.cos(angle) * away, y: y + Math.sin(angle) * away, born, size: 5 + 26 * random() ** 2 };
  });

  // Every frame has the same number of points, so the browser draws the in-betweens.
  return { ...drop, drops, frames: Array.from({ length: FRAMES + 1 }, (_, i) => outline(drop, i / FRAMES)) };
};

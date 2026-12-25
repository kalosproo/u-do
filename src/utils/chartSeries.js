/**
 * Categorical series identity for charts: a solid tone per series, strongest first.
 *
 * Six tones, so a seventh series would repeat the first. It gets a paler one
 * instead, and every chart also names its series beside them in the same
 * order, so nothing is told apart by tone alone.
 */
const SERIES_COUNT = 6;

/** Too close to the sheet to carry reversed text: the fourth grey on, or a repeated colour. */
export const isPaleTone = (index, palette) => index >= (palette === "colour" ? SERIES_COUNT : 3);

export const seriesTone = (index) => {
  const tone = `var(--chart-${(index % SERIES_COUNT) + 1})`;
  return index < SERIES_COUNT ? tone : `color-mix(in srgb, ${tone} 45%, var(--surface))`;
};

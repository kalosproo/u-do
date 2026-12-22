/**
 * Categorical series identity for charts: a solid grey per series, strongest first.
 *
 * Six greys, so a seventh series would repeat the first. It gets a paler one
 * instead, and every chart also names its series beside them in the same
 * order, so nothing is told apart by tone alone.
 */
const SERIES_COUNT = 6;

/** From the fourth on, a tone is too close to the sheet to carry reversed text. */
export const isPaleTone = (index) => index >= 3;

export const seriesTone = (index) => {
  const tone = `var(--chart-${(index % SERIES_COUNT) + 1})`;
  return index < SERIES_COUNT ? tone : `color-mix(in srgb, ${tone} 45%, var(--surface))`;
};

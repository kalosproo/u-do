/**
 * Categorical series identity for charts: a solid muted tone per series.
 *
 * Six tones, so a seventh series would repeat the first. It gets a paler one
 * instead, and every chart also names its series beside them in the same
 * order, so nothing is told apart by colour alone.
 */
export const SERIES_COUNT = 6;

export const seriesTone = (index) => {
  const tone = `var(--chart-${(index % SERIES_COUNT) + 1})`;
  return index < SERIES_COUNT ? tone : `color-mix(in srgb, ${tone} 45%, var(--surface))`;
};

/** `scope` named the old textures' <defs>. Charts still pass it; a flat tone needs no scope. */
export const patternId = (scope, index) => `udo-${scope}-series-${index % SERIES_COUNT}`;

export const seriesFill = (scope, index) => seriesTone(index);

export const seriesStyle = (index) => ({ background: seriesTone(index) });

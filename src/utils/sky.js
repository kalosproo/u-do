const DAWN = 6;
const DUSK = 18.5;

/** Where the sun (or, after dark, the moon) is along its arc right now. */
export const readSky = (now = new Date()) => {
  const hour = now.getHours() + now.getMinutes() / 60;
  const night = hour < DAWN || hour >= DUSK;
  const along = night ? ((hour - DUSK + 24) % 24) / (24 - DUSK + DAWN) : (hour - DAWN) / (DUSK - DAWN);
  const phase = night ? "night" : hour < 8.5 ? "dawn" : hour >= 16.5 ? "dusk" : "day";
  return { phase, x: 8 + along * 84, y: 72 - Math.sin(along * Math.PI) * 14 };
};

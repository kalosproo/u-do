import { animate } from "animejs/animation";
import { stagger } from "animejs/utils";

/** How each kind of tile finishes itself. */
const FINISH = {
  list: (all) => [animate(all(".drift-draw"), { strokeDashoffset: 0, duration: 500, delay: stagger(900), ease: "out(3)" })],
  calendar: (all) => [animate(all(".drift-day"), { opacity: 1, duration: 400, delay: stagger(170), ease: "out(2)" })],
  clock: (all) => [
    animate(all(".drift-minute"), { rotate: 720, duration: 7000, ease: "inOut(2)" }),
    animate(all(".drift-hour"), { rotate: 120, duration: 7000, ease: "inOut(2)" }),
  ],
  bars: (all) => [animate(all(".drift-draw"), { strokeDashoffset: 0, duration: 1100, delay: stagger(140), ease: "out(4)" })],
  ring: (all) => [animate(all(".drift-draw"), { strokeDashoffset: 0, duration: stagger([2800, 500]), delay: stagger([0, 2700]), ease: "inOut(2)" })],
};

/**
 * Each tile finishes once per climb, a while after it comes into view, and is
 * empty again by the time it comes round. Returns a way to stop it all.
 */
export const finishTiles = (tiles) => {
  const stops = tiles.map((tile, i) => {
    let running = [];
    let timer = 0;
    const wait = (ms) => {
      timer = setTimeout(() => {
        // Hidden on this screen, or held still under glass on a phone.
        if (getComputedStyle(tile).display === "none" || getComputedStyle(tile).animationPlayState === "paused") return;
        running = FINISH[tile.dataset.kind]((what) => tile.querySelectorAll(what));
      }, ms);
    };
    const again = () => {
      clearTimeout(timer);
      running.forEach((r) => r.revert());
      running = [];
      wait(12_000 + i * 700);
    };
    tile.addEventListener("animationiteration", again);
    // One after another, so no two draw at the same moment as the page opens.
    wait(600 + i * 2600);
    return () => {
      tile.removeEventListener("animationiteration", again);
      clearTimeout(timer);
      running.forEach((r) => r.revert());
    };
  });
  return () => stops.forEach((stop) => stop());
};

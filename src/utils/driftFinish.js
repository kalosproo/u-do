import { animate } from "animejs/animation";
import { stagger } from "animejs/utils";

// Drawing is the one part the graphics chip can't do alone, so it runs at half speed.
const draw = (what, how) => animate(what, { frameRate: 30, ...how });

/** How each kind of tile finishes itself. None takes longer than TURN. */
const TURN = 4200;
const FINISH = {
  list: (all) => [draw(all(".drift-draw"), { strokeDashoffset: 0, duration: 500, delay: stagger(900), ease: "out(3)" })],
  calendar: (all) => [draw(all(".drift-day"), { opacity: 1, duration: 400, delay: stagger(170), ease: "out(2)" })],
  clock: (all) => [
    draw(all(".drift-minute"), { rotate: 720, duration: 4000, ease: "inOut(2)" }),
    draw(all(".drift-hour"), { rotate: [60, 120], duration: 4000, ease: "inOut(2)" }),
  ],
  bars: (all) => [draw(all(".drift-draw"), { strokeDashoffset: 0, duration: 1100, delay: stagger(140), ease: "out(4)" })],
  ring: (all) => [draw(all(".drift-draw"), { strokeDashoffset: 0, duration: stagger([2800, 500]), delay: stagger([0, 2700]), ease: "inOut(2)" })],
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
        // Hidden on this screen, faded out already, or held still under glass on a phone.
        const { opacity, animationPlayState } = getComputedStyle(tile);
        if (tile.checkVisibility?.() === false || opacity < 0.1 || animationPlayState === "paused") return;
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
    // They take turns, so no two draw at once.
    wait(600 + i * TURN);
    return () => {
      tile.removeEventListener("animationiteration", again);
      clearTimeout(timer);
      running.forEach((r) => r.revert());
    };
  });
  return () => stops.forEach((stop) => stop());
};

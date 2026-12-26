import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { readSky } from "./sky.js";

const at = (hour, minute = 0) => readSky(new Date(2026, 11, 22, hour, minute));

test("the sun crosses by day, the moon by night, and both stay in the sky", () => {
  assert.deepEqual([3, 7, 12, 17, 23].map((hour) => at(hour).phase), ["night", "dawn", "day", "dusk", "night"]);
  assert.ok(at(7).x < at(12).x && at(12).x < at(17).x);
  assert.ok(at(20).x < at(3).x, "the moon keeps going past midnight");
  assert.ok(at(12).y < at(7).y, "highest at noon");
  for (let hour = 0; hour < 24; hour += 1) {
    const { x, y } = at(hour, 30);
    assert.ok(x >= 8 && x <= 92 && y >= 58 && y <= 72, `${hour}:30 ${x} ${y}`);
  }
});

for (const page of ["index.html", "admin/index.html"]) test(`${page} picks the same light or dark for Glass as the sky does`, () => {
  const html = readFileSync(new URL(`../../${page}`, import.meta.url), "utf8");
  const script = html.match(/<script id="first-theme">([\s\S]*?)<\/script>/)[1];
  const first = (saved, now, palette = null) => {
    const root = { dataset: {}, toggleAttribute: (name, on) => { root[name] = on; } };
    runInNewContext(script, { localStorage: { getItem: (key) => (key === "u_do_palette" ? palette : saved) }, document: { documentElement: root }, Date: function () { return now; } });
    return [root.dataset.theme, root["data-glass"], root["data-colour"]];
  };
  for (let minutes = 0; minutes < 1440; minutes += 30) {
    const now = new Date(2026, 11, 22, 0, minutes);
    assert.deepEqual(first("glass", now), [readSky(now).phase === "night" ? "dark" : "light", true, false], String(now));
  }
  assert.deepEqual([null, "dark", "light"].map((saved) => first(saved, new Date())), [["dark", false, false], ["dark", false, false], ["light", false, false]]);
  assert.deepEqual(first("light", new Date(), "colour"), ["light", false, true]);
});

import { test } from "node:test";
import assert from "node:assert/strict";

import { readSky } from "./sky.js";

const at = (hour, minute = 0) => readSky(new Date(2026, 11, 22, hour, minute));

test("the sun crosses by day, the moon by night, and both stay in the sky", () => {
  assert.deepEqual([3, 7, 12, 17, 23].map((hour) => at(hour).phase), ["night", "dawn", "day", "dusk", "night"]);
  assert.ok(at(7).x < at(12).x && at(12).x < at(17).x);
  assert.ok(at(20).x < at(3).x, "the moon keeps going past midnight");
  assert.ok(at(12).y < at(7).y, "highest at noon");
  for (let hour = 0; hour < 24; hour += 1) {
    const { x, y } = at(hour, 30);
    assert.ok(x >= 8 && x <= 92 && y >= 14 && y <= 58, `${hour}:30 ${x} ${y}`);
  }
});

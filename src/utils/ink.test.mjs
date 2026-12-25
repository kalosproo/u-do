import test from "node:test";
import assert from "node:assert/strict";
import { inkDrop, spread } from "./ink.js";

const numbers = (path) => path.match(/-?[\d.]+/g).map(Number);
const distances = (path, x, y) => numbers(path).flatMap((v, i, all) => (i % 2 ? [] : [Math.hypot(v - x, all[i + 1] - y)]));

test("every frame has the same shape, so the browser can draw the in-betweens", () => {
  const { frames } = inkDrop(100, 700, 1366, 768);
  assert.equal(new Set(frames.map((path) => path.replace(/-?[\d.]+/g, "#"))).size, 1);
  assert.ok(frames.every((path) => numbers(path).every(Number.isFinite)));
});

test("it starts at the tap and ends past every corner, wherever the tap was", () => {
  for (const [x, y] of [[0, 0], [1366, 768], [90, 700], [683, 384]]) {
    const { frames } = inkDrop(x, y, 1366, 768);
    const corner = Math.max(...[[0, 0], [1366, 0], [0, 768], [1366, 768]].map(([a, b]) => Math.hypot(a - x, b - y)));
    assert.ok(Math.max(...distances(frames[0], x, y)) < 1);
    assert.ok(Math.min(...distances(frames.at(-1), x, y)) > corner);
  }
});

test("the ink only ever runs outwards", () => {
  for (let t = 0; t < 1; t += 0.01) assert.ok(spread(t + 0.01) >= spread(t));
  assert.equal(spread(0), 0);
  assert.equal(spread(1), 1);
});

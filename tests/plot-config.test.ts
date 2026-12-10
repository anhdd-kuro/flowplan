// The stored form of a function graph (modules/math/plot-config.ts): what
// a block may hold, and the graphs the text menu and the slash command make.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_FUNCTIONS, PLOT_COLORS, newPlot, parsePlot, plotJson } from "../modules/math/plot-config";

test("a new graph colours its functions in order and reads back as written", () => {
  const stored = newPlot(["x²", "(3; 2)"]);
  assert.equal(stored, '{"functions":[{"expr":"x²","color":"#3b3fd8"},{"expr":"(3; 2)","color":"#e03131"}]}');
  assert.deepEqual(parsePlot(stored), { functions: JSON.parse(stored).functions, view: null, camera: null });
  const many = parsePlot(newPlot(Array.from({ length: PLOT_COLORS.length + 1 }, (_, i) => `x+${i}`)));
  assert.equal(many.functions.length, MAX_FUNCTIONS);
});

test("a stored graph keeps only what it may hold", () => {
  const read = parsePlot(
    JSON.stringify({
      functions: [
        { expr: "x".repeat(250), color: "red", d1: true, d2: "yes", points: true, area: { from: "0", to: "2".repeat(50) } },
        { color: "#123456" },
        ...Array.from({ length: 8 }, (_, i) => ({ expr: `x+${i}`, color: "#00ff00" })),
      ],
      view: { xMin: 2, xMax: 1, yMin: 0, yMax: 1 },
      camera: { yaw: 10, pitch: 120, zoom: 2 },
    }),
  );
  assert.equal(read.functions.length, MAX_FUNCTIONS, "at most six functions; one without a formula is dropped");
  assert.deepEqual(read.functions[0], { expr: "x".repeat(200), color: PLOT_COLORS[0], d1: true, points: true, area: { from: "0", to: "2".repeat(40) } });
  assert.equal(read.functions[1].color, "#00ff00");
  assert.equal(read.view, null, "a view whose right edge is left of its left one");
  assert.deepEqual(read.camera, { yaw: 10, pitch: 89, zoom: 2 });
  assert.equal(parsePlot(plotJson(read)).functions[0].expr, "x".repeat(200));
  assert.equal(parsePlot(JSON.stringify({ camera: { yaw: 0, pitch: 0, zoom: 60 } })).camera, null);
});

test("an unreadable graph shows empty and says why in the log", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  assert.deepEqual(parsePlot("{not json"), { functions: [] });
  assert.equal(warn.mock.callCount(), 1);
  assert.deepEqual(parsePlot(null), { functions: [], view: null, camera: null });
  assert.equal(warn.mock.callCount(), 1, "no graph yet is not an error");
});

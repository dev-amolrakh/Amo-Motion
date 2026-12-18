/* Unit tests for the Liquid Glass math. Run with: npm test (node --test) */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const glass = require("../src/amo-glass.js");

const near = (a, b, eps = 1e-6, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ""} expected ${b}, got ${a}`);

test("loads under Node without a DOM and exports the math", () => {
  assert.equal(typeof glass.springAt, "function");
  assert.equal(typeof glass.create, "function");
  assert.equal(glass.version, require("../package.json").version);
});

test("spring starts where it is told, with the given velocity", () => {
  for (const cfg of ["snappy", "bouncy", "smooth", { stiffness: 100, damping: 20 }, { stiffness: 100, damping: 40 }]) {
    const s = glass.springAt(cfg, -1, 250, 0);
    near(s.x, -1, 1e-9, "x0");
    near(s.v, 250, 1e-6, "v0");
  }
});

test("spring settles on its target for every damping regime", () => {
  const regimes = {
    under: { stiffness: 300, damping: 10 },
    critical: { stiffness: 100, damping: 20 }, // zeta = 1
    over: { stiffness: 100, damping: 60 },
  };
  for (const [name, cfg] of Object.entries(regimes)) {
    const s = glass.springAt(cfg, -1, 0, 6);
    near(s.x, 0, 1e-3, name + " x");
    near(s.v, 0, 1e-3, name + " v");
  }
});

test("spring velocity is the derivative of its position", () => {
  for (const cfg of [{ stiffness: 300, damping: 10 }, { stiffness: 100, damping: 20 }, { stiffness: 100, damping: 60 }]) {
    const t = 0.137, h = 1e-6;
    const a = glass.springAt(cfg, -1, 40, t - h).x;
    const b = glass.springAt(cfg, -1, 40, t + h).x;
    near(glass.springAt(cfg, -1, 40, t).v, (b - a) / (2 * h), 1e-3);
  }
});

test("underdamped springs overshoot, overdamped ones do not", () => {
  const peak = (cfg) => {
    let max = -Infinity;
    for (let t = 0; t < 3; t += 1 / 240) max = Math.max(max, 1 + glass.springAt(cfg, -1, 0, t).x);
    return max;
  };
  assert.ok(peak("bouncy") > 1.05, "bouncy overshoots");
  assert.ok(peak({ stiffness: 100, damping: 60 }) <= 1 + 1e-9, "overdamped does not");
  assert.ok(glass.dampingRatio("bouncy") < 1);
  near(glass.dampingRatio({ stiffness: 100, damping: 20 }), 1);
});

test("springs are interruptible: restarting from the current state is continuous", () => {
  const cfg = "snappy";
  const mid = glass.springAt(cfg, -100, 0, 0.08); // moving toward 0
  // retarget to +50: new displacement = value - newTarget
  const value = mid.x; // target 0
  const restarted = glass.springAt(cfg, value - 50, mid.v, 0);
  near(restarted.x + 50, value, 1e-9, "position continuous");
  near(restarted.v, mid.v, 1e-9, "velocity continuous");
});

test("Spring class reaches its target and reports rest", () => {
  const s = new glass.Spring({ value: 0, config: "snappy", instant: false });
  s._t0 = 0;
  s.target = 10;
  s._x0 = -10;
  s._v0 = 0;
  s.running = true;
  let t = 0;
  while (s.advance(t) && t < 5000) t += 16;
  assert.equal(s.value, 10);
  assert.equal(s.running, false);
  assert.ok(t < 2000, "settles within 2 s, took " + t);
});

test("springEasing produces a valid CSS linear() that ends at 1", () => {
  const e = glass.springEasing("bouncy", 30);
  assert.match(e.easing, /^linear\(0, .*, 1\)$/);
  const values = e.easing.slice(7, -1).split(", ").map(Number);
  assert.equal(values.length, 31);
  assert.ok(Math.max(...values) > 1, "bouncy curve overshoots");
  assert.ok(e.duration > 200 && e.duration < 3000);
});

test("rubberband resists and never exceeds the dimension", () => {
  assert.equal(glass.rubberband(0, 100), 0);
  const small = glass.rubberband(10, 100), big = glass.rubberband(10000, 100);
  assert.ok(small > 0 && small < 10, "moves less than the finger");
  assert.ok(big < 100, "bounded by the dimension");
  near(glass.rubberband(-40, 100), -glass.rubberband(40, 100));
  assert.equal(glass.rubberClamp(50, 0, 100, 100), 50);
  assert.ok(glass.rubberClamp(130, 0, 100, 100) > 100 && glass.rubberClamp(130, 0, 100, 100) < 130);
});

test("project and snapTo pick the detent momentum carries to", () => {
  near(glass.project(1000, 0.998), 499, 1e-6);
  const detents = [0, 300, 600];
  assert.equal(glass.snapTo(280, 0, detents), 300);
  assert.equal(glass.snapTo(280, -2000, detents), 0, "a fast flick up passes the nearer detent");
  assert.equal(glass.snapTo(320, 1500, detents), 600);
});

test("flip maps the last rect back onto the first", () => {
  const first = { left: 10, top: 20, width: 40, height: 40 };
  const last = { left: 100, top: 200, width: 200, height: 160 };
  const f = glass.flip(first, last);
  assert.deepEqual(f, { x: -90, y: -180, sx: 0.2, sy: 0.25 });
  // applying the transform (origin top-left) to `last` gives `first`
  near(last.left + f.x, first.left);
  near(last.width * f.sx, first.width);
});

test("morphFrame interpolates position, scale and on-screen radius", () => {
  const first = { left: 0, top: 0, width: 40, height: 40 };
  const last = { left: 100, top: 50, width: 200, height: 100 };
  const a = glass.morphFrame(first, last, 20, 24, 0);
  near(a.x, -100);
  near(a.sx, 0.2);
  near(a.rx * a.sx, 20, 1e-9, "radius looks like 20px at the start");
  const b = glass.morphFrame(first, last, 20, 24, 1);
  assert.deepEqual([b.x, b.y, b.sx, b.sy, b.rx, b.ry], [0, 0, 1, 1, 24, 24]);
  const m = glass.morphFrame(first, last, 20, 24, 0.5);
  near(m.rx * m.sx, 22, 1e-9);
  near(m.ry * m.sy, 22, 1e-9);
});

test("stretch grows along travel, thins across, and is capped", () => {
  const still = glass.stretch(0);
  assert.equal(still.along, 1);
  assert.equal(still.across, 1);
  const fast = glass.stretch(2000);
  assert.ok(fast.along > 1 && fast.across < 1);
  near(fast.along * fast.across * fast.across, 1, 1e-9, "area-ish preserved");
  assert.equal(glass.stretch(1e6).along, 1.32);
  assert.deepEqual(glass.stretch(-2000), fast);
});

test("magnify is a bell: max at the pointer, 1 outside the radius", () => {
  near(glass.magnify(0, 150, 1.7), 1.7);
  assert.equal(glass.magnify(150, 150, 1.7), 1);
  assert.equal(glass.magnify(400, 150, 1.7), 1);
  assert.ok(glass.magnify(40, 150, 1.7) > glass.magnify(80, 150, 1.7));
  near(glass.magnify(-40, 150, 1.7), glass.magnify(40, 150, 1.7));
});

test("colors, luminance and contrast follow WCAG", () => {
  assert.deepEqual(glass.parseColor("rgb(255, 0, 0)"), [255, 0, 0, 1]);
  assert.deepEqual(glass.parseColor("rgba(0, 0, 0, 0.5)"), [0, 0, 0, 0.5]);
  assert.deepEqual(glass.parseColor("rgb(10 20 30 / 0.25)"), [10, 20, 30, 0.25]);
  assert.deepEqual(glass.parseColor("#fff"), [255, 255, 255, 1]);
  assert.deepEqual(glass.parseColor("color(srgb 1 0.5 0 / 0.5)"), [255, 127.5, 0, 0.5]);
  assert.equal(glass.parseColor("oklch(0.5 0.1 20)"), null);
  near(glass.contrast(glass.luminance([255, 255, 255]), glass.luminance([0, 0, 0])), 21);
  near(glass.contrast(glass.luminance([118, 118, 118]), 1), 4.54, 0.01);
  assert.equal(glass.backdropTone(glass.luminance([20, 20, 40])), "dark");
  assert.equal(glass.backdropTone(glass.luminance([240, 240, 230])), "light");
  const cols = glass.colorsIn("linear-gradient(rgb(255, 0, 0), rgba(0, 0, 255, 0.5) 40%, rgba(0,0,0,0))");
  assert.equal(cols.length, 2, "fully transparent stops are ignored");
});

test("pickTier reads the device", () => {
  assert.equal(glass.pickTier({ backdrop: false, chromium: true, cores: 16 }), "low");
  assert.equal(glass.pickTier({ backdrop: true, chromium: false, cores: 8 }), "medium", "Safari / Firefox: no SVG backdrop refraction");
  assert.equal(glass.pickTier({ backdrop: true, chromium: true, cores: 12, memory: 8 }), "ultra");
  assert.equal(glass.pickTier({ backdrop: true, chromium: true, cores: 8, memory: 4, mobile: true }), "high", "mid-range Android");
  assert.equal(glass.pickTier({ backdrop: true, chromium: true, cores: 8, memory: 8, mobile: true }), "high", "phones top out at high");
  assert.equal(glass.pickTier({ backdrop: true, chromium: true, cores: 8, memory: 8, mobile: true, fps: 40 }), "medium", "slow phone steps down");
  assert.equal(glass.pickTier({ backdrop: true, chromium: true, cores: 2, memory: 2 }), "low");
  assert.equal(glass.pickTier({ backdrop: true, chromium: true, cores: 12, memory: 8, saveData: true }), "medium");
  assert.equal(glass.pickTier({ backdrop: true, chromium: true, cores: 12, memory: 8, fps: 40 }), "high", "a slow probe drops one tier");
  assert.equal(glass.pickTier({ backdrop: true, chromium: true, cores: 12, memory: 8, fps: 20 }), "medium");
  assert.equal(glass.pickTier({ backdrop: true, chromium: true, cores: 4, memory: 4, fps: 10 }), "low");
});

test("displacement map: neutral centre, inward pull at the rim", () => {
  const W = 200, H = 60, R = 30, B = 18;
  const { data, width, height } = glass.displacementMap(W, H, R, B);
  assert.equal(width, W);
  assert.equal(height, H);
  const px = (x, y) => Array.from(data.slice((y * W + x) * 4, (y * W + x) * 4 + 4));
  assert.deepEqual(px(100, 30), [128, 128, 128, 255], "centre: no displacement");
  const top = px(100, 0);
  assert.equal(top[0], 128, "top edge: no horizontal pull");
  assert.ok(top[1] > 200, "top edge pulls down (inward)");
  const bottom = px(100, H - 1);
  assert.ok(bottom[1] < 56, "bottom edge pulls up (inward)");
  const left = px(0, 30);
  assert.ok(left[0] > 200 && Math.abs(left[1] - 128) <= 3, "left edge pulls right");
  const corner = px(12, 8);
  assert.ok(corner[0] > 128 && corner[1] > 128, "top-left corner pulls toward the centre");
  const justInside = px(100, B + 2);
  assert.deepEqual(justInside.slice(0, 2), [128, 128], "past the bezel the glass is flat");
  // strongest at the rim, falling off inward
  assert.ok(px(100, 0)[1] > px(100, 6)[1] && px(100, 6)[1] > px(100, 12)[1]);
});

test("displacement map handles circles and tiny sizes", () => {
  const c = glass.displacementMap(44, 44, 22, 14);
  assert.equal(c.data.length, 44 * 44 * 4);
  const tiny = glass.displacementMap(1, 1, 10, 4);
  assert.equal(tiny.data.length, 4);
});

test("refraction scale and bezel grow with size and are bounded", () => {
  assert.equal(glass.refractionScale(400, 56, 0), 0);
  assert.ok(glass.refractionScale(400, 56, 1) < glass.refractionScale(400, 120, 1));
  assert.equal(glass.bezelWidth(20, 20), 8);
  assert.equal(glass.bezelWidth(2000, 2000), 56);
  assert.equal(glass.bezelWidth(40, 24, "lens"), 12, "a lens bends across its whole half-height");
});

test("the rim never folds over: sampling stays monotonic at full refraction", () => {
  // feDisplacementMap: P'(x) = P(x + scale * (C(x)/255 - 0.5)). Walk inward from
  // the left edge along the middle row: the sampled position must keep increasing.
  for (const [W, H, R, profile] of [[200, 56, 28, "rim"], [320, 200, 30, "rim"], [44, 44, 22, "rim"], [38, 24, 12, "lens"]]) {
    const bezel = glass.bezelWidth(W, H, profile);
    const scale = glass.refractionScale(W, H, 1, profile);
    const { data } = glass.displacementMap(W, H, R, bezel);
    const y = Math.floor(H / 2);
    let prev = -Infinity;
    for (let x = 0; x < W / 2; x++) {
      const sample = x + scale * (data[(y * W + x) * 4] / 255 - 0.5);
      assert.ok(sample > prev - 0.6, `${W}x${H} ${profile}: fold-over at x=${x}`);
      assert.ok(sample >= 0 && sample <= W, "stays inside the element");
      prev = sample;
    }
  }
});

test("demo/lib copies match src (run npm run demo:sync)", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  for (const f of ["amo-glass.css", "amo-glass.js"]) {
    const a = fs.readFileSync(path.join(__dirname, "..", "src", f), "utf8");
    const b = fs.readFileSync(path.join(__dirname, "..", "demo", "lib", f), "utf8");
    assert.equal(b, a, f + " in demo/lib is out of date");
  }
});

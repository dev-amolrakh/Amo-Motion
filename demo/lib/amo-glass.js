/*
 * Amo Motion - Liquid Glass
 *
 * The engine behind src/amo-glass.css. The stylesheet draws the material
 * (frost, tint, rim, highlight, depth); this file adds what CSS cannot do:
 *
 *   - refraction: an SVG displacement filter generated from each element's
 *     real size and corner radius, used inside backdrop-filter (Chromium)
 *   - a light source that follows the pointer, the gyroscope or drifts
 *   - springs for every glass interaction (press squish, droplets, morphs,
 *     sheets, docks), with velocity, interruption and rubber-banding
 *   - quality tiers (ultra / high / medium / low) picked from the device
 *   - adaptive contrast, and the behaviours of the glass components
 *
 * Load it with a plain <script src="amo-glass.js" defer>. It initialises every
 * .amo-glass and glass-* component on the page and exposes window.Amo.glass.
 * Under Node (tests) it only exports the pure math.
 */
(function (root, factory) {
  "use strict";
  var api = factory(root);
  if (typeof module === "object" && module && module.exports) module.exports = api;
  if (root && root.document) {
    root.Amo = root.Amo || {};
    root.Amo.glass = api;
    root.Amo.createLiquidGlass = api.create;
    api._boot();
  }
})(
  typeof window !== "undefined" ? window : typeof globalThis !== "undefined" ? globalThis : this,
  function (global) {
    "use strict";

    var doc = global && global.document;
    var VERSION = "2.1.0";

    /* ================================================================
       1. PURE MATH (no DOM; unit-tested in test/glass-math.test.js)
       ================================================================ */

    function clamp(v, lo, hi) {
      return v < lo ? lo : v > hi ? hi : v;
    }
    function mix(a, b, t) {
      return a + (b - a) * t;
    }
    function assign(target) {
      for (var i = 1; i < arguments.length; i++) {
        var src = arguments[i];
        if (src) for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k) && src[k] !== undefined) target[k] = src[k];
      }
      return target;
    }

    /** Named spring settings. stiffness (N/m), damping (N·s/m), mass (kg). */
    var SPRINGS = {
      snappy: { stiffness: 520, damping: 34, mass: 1 },
      bouncy: { stiffness: 420, damping: 18, mass: 1 },
      smooth: { stiffness: 240, damping: 28, mass: 1 },
      squish: { stiffness: 700, damping: 22, mass: 1 },
      gentle: { stiffness: 120, damping: 20, mass: 1 },
      morph: { stiffness: 380, damping: 26, mass: 1 },
    };

    function springConfig(c) {
      if (typeof c === "string") c = SPRINGS[c];
      return assign({}, SPRINGS.snappy, c || {});
    }

    /**
     * Exact state of a damped spring t seconds after it started with
     * displacement x0 (value - target) and velocity v0 (units per second).
     * Closed-form, so it is frame-rate independent and can be interrupted
     * at any moment by restarting from the current { x, v }.
     */
    function springAt(cfg, x0, v0, t) {
      cfg = springConfig(cfg);
      var k = cfg.stiffness, c = cfg.damping, m = cfg.mass || 1;
      var w0 = Math.sqrt(k / m);
      var zeta = c / (2 * Math.sqrt(k * m));
      var x, v, e;
      if (zeta < 1 - 1e-6) {
        var a = zeta * w0;
        var wd = w0 * Math.sqrt(1 - zeta * zeta);
        var A = x0, B = (v0 + a * x0) / wd;
        e = Math.exp(-a * t);
        var cs = Math.cos(wd * t), sn = Math.sin(wd * t);
        x = e * (A * cs + B * sn);
        v = e * ((B * wd - a * A) * cs - (a * B + A * wd) * sn);
      } else if (zeta > 1 + 1e-6) {
        var s = Math.sqrt(zeta * zeta - 1);
        var r1 = -w0 * (zeta - s), r2 = -w0 * (zeta + s);
        var C2 = (v0 - r1 * x0) / (r2 - r1), C1 = x0 - C2;
        var e1 = Math.exp(r1 * t), e2 = Math.exp(r2 * t);
        x = C1 * e1 + C2 * e2;
        v = C1 * r1 * e1 + C2 * r2 * e2;
      } else {
        var Bc = v0 + w0 * x0;
        e = Math.exp(-w0 * t);
        x = e * (x0 + Bc * t);
        v = e * (Bc - w0 * (x0 + Bc * t));
      }
      return { x: x, v: v };
    }

    /** Damping ratio: < 1 overshoots, 1 is critical, > 1 is sluggish. */
    function dampingRatio(cfg) {
      cfg = springConfig(cfg);
      return cfg.damping / (2 * Math.sqrt(cfg.stiffness * (cfg.mass || 1)));
    }

    /** Time (s) until a 0 → 1 spring stays within `precision` of 1. */
    function settleTime(cfg, precision) {
      precision = precision || 0.001;
      var dt = 1 / 600, last = 0;
      for (var t = 0; t < 10; t += dt) {
        var s = springAt(cfg, -1, 0, t);
        if (Math.abs(s.x) > precision || Math.abs(s.v) > precision * 10) last = t;
        else if (t - last > 0.1) return last;
      }
      return last;
    }

    /**
     * A CSS linear() easing that traces a spring from 0 to 1, so CSS
     * transitions can move like the JS springs. Returns { easing, duration }.
     */
    function springEasing(cfg, points) {
      points = points || 40;
      var T = settleTime(cfg, 0.002);
      var out = [];
      for (var i = 0; i <= points; i++) {
        var v = 1 + springAt(cfg, -1, 0, (T * i) / points).x;
        out.push(i === points ? "1" : String(Math.round(v * 1000) / 1000));
      }
      return { easing: "linear(" + out.join(", ") + ")", duration: Math.round(T * 1000) };
    }

    /**
     * Rubber-band: how far an element moves when dragged `offset` px past a
     * limit, inside a container of size `dimension`. Approaches `dimension`
     * asymptotically, like a scroll view pulled past its end.
     */
    function rubberband(offset, dimension, constant) {
      if (!offset) return 0;
      var c = constant == null ? 0.55 : constant;
      var d = Math.max(1, dimension);
      var a = Math.abs(offset);
      return (offset < 0 ? -1 : 1) * (1 - 1 / ((a * c) / d + 1)) * d;
    }

    /** Clamp with rubber-banding beyond [min, max]. */
    function rubberClamp(value, min, max, dimension, constant) {
      if (value < min) return min + rubberband(value - min, dimension, constant);
      if (value > max) return max + rubberband(value - max, dimension, constant);
      return value;
    }

    /** Where momentum would carry a flick of `velocity` px/s (deceleration rate per ms). */
    function project(velocity, rate) {
      rate = rate == null ? 0.998 : rate;
      return ((velocity / 1000) * rate) / (1 - rate);
    }

    /** The point of `points` nearest to where `position` would coast to. */
    function snapTo(position, velocity, points, rate) {
      var target = position + project(velocity || 0, rate);
      var best = points[0], dist = Infinity;
      for (var i = 0; i < points.length; i++) {
        var d = Math.abs(points[i] - target);
        if (d < dist) { dist = d; best = points[i]; }
      }
      return best;
    }

    /**
     * FLIP: the transform (origin top-left) that makes an element laid out
     * at `last` look like it is at `first`.
     */
    function flip(first, last) {
      return {
        x: first.left - last.left,
        y: first.top - last.top,
        sx: last.width ? first.width / last.width : 1,
        sy: last.height ? first.height / last.height : 1,
      };
    }

    /** Border radius that looks like `radius` px on screen while scaled by (sx, sy). */
    function radiusUnderScale(radius, sx, sy) {
      return [radius / Math.max(1e-4, Math.abs(sx)), radius / Math.max(1e-4, Math.abs(sy))];
    }

    /** The state of a FLIP morph at progress p (0 = first rect, 1 = last rect). */
    function morphFrame(first, last, rFirst, rLast, p) {
      var f = flip(first, last);
      var sx = mix(f.sx, 1, p), sy = mix(f.sy, 1, p);
      var r = Math.max(0, mix(rFirst, rLast, p));
      var rr = radiusUnderScale(r, sx, sy);
      return { x: mix(f.x, 0, p), y: mix(f.y, 0, p), sx: sx, sy: sy, rx: rr[0], ry: rr[1] };
    }

    /**
     * Droplet stretch from velocity (px/s): longer along the direction of
     * travel, thinner across it, roughly preserving area.
     */
    function stretch(velocity, k, max) {
      k = k == null ? 1 / 2600 : k;
      max = max == null ? 0.32 : max;
      var s = Math.min(Math.abs(velocity) * k, max);
      return { along: 1 + s, across: 1 / Math.sqrt(1 + s) };
    }

    /** Dock magnification: 1 → max on a cosine bell of `radius` px. */
    function magnify(distance, radius, max) {
      var d = Math.abs(distance);
      if (d >= radius) return 1;
      return 1 + (max - 1) * (Math.cos((Math.PI * d) / radius) + 1) / 2;
    }

    /** Parse rgb()/rgba()/color(srgb …)/#hex into [r, g, b, a] (0-255, alpha 0-1). */
    function parseColor(str) {
      if (!str) return null;
      str = String(str).trim();
      var m = /^rgba?\(([^)]+)\)$/i.exec(str);
      if (m) {
        var p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
        return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
      }
      m = /^color\(srgb\s+([^)]+)\)$/i.exec(str);
      if (m) {
        var q = m[1].split(/[\s/]+/).filter(Boolean).map(parseFloat);
        return [q[0] * 255, q[1] * 255, q[2] * 255, q.length > 3 ? q[3] : 1];
      }
      m = /^#([0-9a-f]{3,8})$/i.exec(str);
      if (m) {
        var h = m[1];
        if (h.length < 6) h = h.split("").map(function (c) { return c + c; }).join("");
        return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length > 6 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
      }
      return null;
    }

    /** WCAG relative luminance of [r, g, b] (0-255). */
    function luminance(rgb) {
      function ch(c) {
        c /= 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      }
      return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2]);
    }

    /** WCAG contrast ratio of two luminances. */
    function contrast(l1, l2) {
      var hi = Math.max(l1, l2), lo = Math.min(l1, l2);
      return (hi + 0.05) / (lo + 0.05);
    }

    /** Whether a backdrop of luminance `lum` reads as "light" or "dark" (which ink wins). */
    function backdropTone(lum) {
      return contrast(lum, 1) >= contrast(lum, 0) ? "dark" : "light";
    }

    /** Average color of every rgb()/rgba()/color(srgb) in a CSS string (e.g. a computed gradient). */
    function colorsIn(css) {
      var out = [], re = /(rgba?\([^)]+\)|color\(srgb[^)]+\))/gi, m;
      while ((m = re.exec(css))) {
        var c = parseColor(m[1]);
        if (c && c[3] > 0.05) out.push(c);
      }
      return out;
    }

    var TIERS = ["low", "medium", "high", "ultra"];

    /**
     * Pick a quality tier from device signals.
     * @param {object} s { backdrop, chromium, cores, memory, saveData, mobile, fps }
     */
    function pickTier(s) {
      s = s || {};
      if (!s.backdrop) return "low";
      var cores = s.cores || 4;
      var memory = s.memory; // undefined outside Chromium
      if ((memory != null && memory <= 2) || cores <= 2) return "low";
      var tier;
      if (!s.chromium) tier = "medium";
      else if (cores >= 8 && (memory == null || memory >= 8) && !s.mobile) tier = "ultra";
      // Phones top out at "high": three dispersion passes cost too much GPU for the gain.
      else if (cores >= 4 && (memory == null || memory >= 4)) tier = "high";
      else tier = "medium";
      if (s.saveData && TIERS.indexOf(tier) > 1) tier = "medium";
      if (s.fps) {
        var i = TIERS.indexOf(tier);
        if (s.fps < 30) i -= 2;
        else if (s.fps < 45) i -= 1;
        tier = TIERS[Math.max(0, i)];
      }
      return tier;
    }

    /**
     * The displacement map of a rounded rectangle: RGBA pixels where red and
     * green encode how far feDisplacementMap pulls each pixel (128 = none).
     * Pixels near the rim sample from further inside, like light bending
     * through the edge of a thick convex lens; the centre stays undistorted.
     * The pull grows with the square of the depth into the bevel, so with
     * refractionScale() the sampling stays monotonic: the rim magnifies and
     * bends what is under it without folding over into a smear.
     * (backdrop-filter cannot sample outside the element, so the lens can
     * only ever look inward.)
     * @returns {{ width:number, height:number, data:Uint8ClampedArray }}
     */
    function displacementMap(width, height, radius, bezel) {
      var w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
      var hw = w / 2, hh = h / 2;
      var r = clamp(radius || 0, 0, Math.min(hw, hh));
      var b = Math.max(1, bezel || Math.min(w, h) * 0.3);
      var data = new Uint8ClampedArray(w * h * 4);
      for (var j = 0; j < h; j++) {
        var py = j + 0.5 - hh, qy = Math.abs(py) - (hh - r);
        for (var i = 0; i < w; i++) {
          var px = i + 0.5 - hw, qx = Math.abs(px) - (hw - r);
          var d, nx, ny;
          if (qx > 0 && qy > 0) {
            var len = Math.sqrt(qx * qx + qy * qy) || 1;
            d = r - len;
            nx = qx / len;
            ny = qy / len;
          } else if (qx > qy) {
            d = r - qx;
            nx = 1;
            ny = 0;
          } else {
            d = r - qy;
            nx = 0;
            ny = 1;
          }
          if (px < 0) nx = -nx;
          if (py < 0) ny = -ny;
          var m = 0;
          if (d >= 0 && d < b) {
            var t = 1 - d / b;
            m = t * t;
          }
          var k = (j * w + i) * 4;
          data[k] = Math.round(128 - 127 * nx * m);
          data[k + 1] = Math.round(128 - 127 * ny * m);
          data[k + 2] = 128;
          data[k + 3] = 255;
        }
      }
      return { width: w, height: h, data: data };
    }

    /**
     * Width (px) of the refracting rim band. The "lens" profile bends across
     * the whole element (a ball lens: switch knobs, slider thumbs, droplets).
     */
    function bezelWidth(w, h, profile) {
      if (profile === "lens") return Math.max(4, Math.min(w, h) / 2);
      return clamp(Math.min(w, h) * 0.3, 8, 56);
    }
    /**
     * Refraction strength (feDisplacementMap scale, px). The deepest sample
     * is 0.42 × bezel, which keeps the quadratic map monotonic (no fold-over).
     */
    function refractionScale(w, h, refraction, profile) {
      return Math.round(clamp(refraction, 0, 1) * bezelWidth(w, h, profile) * 0.84 * 10) / 10;
    }

    var math = {
      clamp: clamp,
      mix: mix,
      SPRINGS: SPRINGS,
      springAt: springAt,
      dampingRatio: dampingRatio,
      settleTime: settleTime,
      springEasing: springEasing,
      rubberband: rubberband,
      rubberClamp: rubberClamp,
      project: project,
      snapTo: snapTo,
      flip: flip,
      radiusUnderScale: radiusUnderScale,
      morphFrame: morphFrame,
      stretch: stretch,
      magnify: magnify,
      parseColor: parseColor,
      luminance: luminance,
      contrast: contrast,
      backdropTone: backdropTone,
      colorsIn: colorsIn,
      pickTier: pickTier,
      displacementMap: displacementMap,
      refractionScale: refractionScale,
      bezelWidth: bezelWidth,
    };

    /* ================================================================
       2. TICKER AND SPRINGS (one rAF loop, idle when nothing moves)
       ================================================================ */

    function now() {
      return global && global.performance ? global.performance.now() : Date.now();
    }
    var raf = global && global.requestAnimationFrame
      ? function (fn) { return global.requestAnimationFrame(fn); }
      : function (fn) { return setTimeout(function () { fn(now()); }, 16); };

    var ticker = (function () {
      var tasks = [], frame = 0, last = 0, acc = 0, count = 0, slow = 0;
      var self = { onSlow: null };
      // Frame-rate governor: while anything animates, watch real frame times and
      // report sustained slowness (two windows of 45 frames or ~0.9 s under 48 fps).
      function measure(time) {
        var dt = last ? time - last : 0;
        if (dt > 0 && dt < 250) {
          acc += dt;
          if (++count >= 45 || (acc >= 900 && count >= 8)) {
            var fps = (count * 1000) / acc;
            acc = count = 0;
            if (fps < 48) {
              if (++slow >= 2 && self.onSlow) { slow = 0; self.onSlow(fps); }
            } else slow = 0;
          }
        }
      }
      function run(time) {
        frame = 0;
        measure(time);
        var list = tasks.slice();
        for (var i = 0; i < list.length; i++) {
          var keep;
          try { keep = list[i].step(time); } catch (err) { keep = false; if (global.console) global.console.error(err); }
          if (keep === false) remove(list[i]);
        }
        last = tasks.length ? time : 0;
        if (tasks.length && !frame) frame = raf(run);
      }
      function add(task) {
        if (tasks.indexOf(task) < 0) tasks.push(task);
        if (!frame) frame = raf(run);
      }
      function remove(task) {
        var i = tasks.indexOf(task);
        if (i >= 0) tasks.splice(i, 1);
      }
      self.add = add;
      self.remove = remove;
      self.size = function () { return tasks.length; };
      return self;
    })();

    /**
     * An interruptible, velocity-aware spring.
     * new Spring({ value, config: "snappy" | {stiffness, damping, mass}, precision, onUpdate, onRest })
     */
    function Spring(opts) {
      opts = opts || {};
      this.cfg = springConfig(opts.config);
      if (opts.stiffness) this.cfg.stiffness = opts.stiffness;
      if (opts.damping) this.cfg.damping = opts.damping;
      if (opts.mass) this.cfg.mass = opts.mass;
      this.value = opts.value != null ? opts.value : 0;
      this.target = this.value;
      this.velocity = 0;
      this.precision = opts.precision || 0.001;
      this.onUpdate = opts.onUpdate || null;
      this.onRest = opts.onRest || null;
      this.owner = opts.owner || null;
      this.instant = !!opts.instant; // e.g. reduced motion
      this.running = false;
      this._t0 = 0;
      this._x0 = 0;
      this._v0 = 0;
    }
    /** Animate to `target`, optionally injecting a velocity (units/s). */
    Spring.prototype.set = function (target, velocity) {
      if (velocity != null) this.velocity = velocity;
      this.target = target;
      if (this.instant || reducedMotion()) return this.jump(target);
      this._x0 = this.value - target;
      this._v0 = this.velocity;
      this._t0 = now();
      if (Math.abs(this._x0) < this.precision && Math.abs(this._v0) < this.precision * 10) {
        this.value = target;
        return this;
      }
      this.running = true;
      if (this.owner) this.owner.wake();
      else ticker.add(this);
      return this;
    };
    /** Move to `value` immediately and stop. */
    Spring.prototype.jump = function (value) {
      this.value = this.target = value;
      this.velocity = 0;
      this.running = false;
      if (!this.owner) {
        ticker.remove(this);
        if (this.onUpdate) this.onUpdate(value, 0);
      } else this.owner.wake(true);
      return this;
    };
    Spring.prototype.advance = function (time) {
      if (!this.running) return false;
      var t = Math.max(0, (time - this._t0) / 1000);
      var s = springAt(this.cfg, this._x0, this._v0, t);
      this.value = this.target + s.x;
      this.velocity = s.v;
      if (Math.abs(s.x) < this.precision && Math.abs(s.v) < this.precision * 10) {
        this.value = this.target;
        this.velocity = 0;
        this.running = false;
      }
      return this.running;
    };
    Spring.prototype.step = function (time) {
      var going = this.advance(time);
      if (this.onUpdate) this.onUpdate(this.value, this.velocity);
      if (!going && this.onRest) this.onRest(this.value);
      return going;
    };
    Spring.prototype.stop = function () {
      this.running = false;
      this.velocity = 0;
      ticker.remove(this);
      return this;
    };

    /**
     * Several springs that render together once per frame.
     * var m = motion({ x: 0, w: 40 }, "snappy", function (v, vel) { ... });
     * m.set("x", 120); m.jump("w", 60);
     */
    function motion(values, config, onUpdate, onRest) {
      var group = { springs: {}, running: false, _dirty: false };
      group.wake = function (immediate) {
        if (immediate) {
          group._dirty = true;
          render();
          return;
        }
        if (!group.running) {
          group.running = true;
          ticker.add(group);
        }
      };
      function render() {
        var v = {}, vel = {};
        for (var k in group.springs) {
          v[k] = group.springs[k].value;
          vel[k] = group.springs[k].velocity;
        }
        if (onUpdate) onUpdate(v, vel);
      }
      group.step = function (time) {
        var any = false;
        for (var k in group.springs) if (group.springs[k].advance(time)) any = true;
        render();
        if (!any) {
          group.running = false;
          if (onRest) onRest();
        }
        return any;
      };
      for (var k in values) {
        var cfg = typeof config === "object" && config && !config.stiffness && config[k] ? config[k] : config;
        group.springs[k] = new Spring({ value: values[k], config: cfg, owner: group, precision: k.charAt(0) === "s" ? 0.0005 : 0.02 });
      }
      group.set = function (k, target, velocity) { group.springs[k].set(target, velocity); return group; };
      group.jump = function (k, value) { group.springs[k].jump(value); return group; };
      group.get = function (k) { return group.springs[k].value; };
      group.vel = function (k) { return group.springs[k].velocity; };
      group.target = function (k) { return group.springs[k].target; };
      group.render = render;
      group.stop = function () {
        for (var k in group.springs) group.springs[k].stop();
        group.running = false;
        ticker.remove(group);
      };
      return group;
    }

    /** Run fn every frame for `ms` milliseconds (follow a CSS transition). */
    function follow(ms, fn) {
      var end = now() + ms;
      var task = { step: function (t) { fn(t); return t < end; } };
      ticker.add(task);
      return function () { ticker.remove(task); };
    }

    /* ================================================================
       3. ENVIRONMENT, CONFIG AND TIERS
       ================================================================ */

    function mq(q) {
      return !!(global && global.matchMedia && global.matchMedia(q).matches);
    }
    var config = {
      tier: "auto",
      preset: null,
      light: "auto",
      theme: "auto",
      tint: null,
      probe: true,
      governor: true,
      observe: false,
      reducedMotion: null,
      reducedTransparency: null,
    };
    function reducedMotion() {
      if (config.reducedMotion != null) return !!config.reducedMotion;
      return mq("(prefers-reduced-motion: reduce)");
    }

    var env = { chromium: false, backdrop: false, mobile: false, detected: "medium", tier: "medium" };

    function detect() {
      if (!doc) return;
      var nav = global.navigator || {};
      var ua = nav.userAgent || "";
      var brands = nav.userAgentData && nav.userAgentData.brands;
      var isChromiumBrand = !!(brands && brands.some(function (b) { return /Chromium/i.test(b.brand); }));
      var webkitOnly = /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) || (/Safari/.test(ua) && !/Chrome|Chromium|Android/.test(ua));
      env.chromium = !webkitOnly && !/Firefox\//.test(ua) && (isChromiumBrand || /(Chrome|Chromium)\/\d+/.test(ua));
      var CSSs = global.CSS && global.CSS.supports;
      env.backdrop = !!(CSSs && (global.CSS.supports("backdrop-filter", "blur(1px)") || global.CSS.supports("-webkit-backdrop-filter", "blur(1px)")));
      env.mobile = !!((nav.userAgentData && nav.userAgentData.mobile) || /Android|Mobi|iPhone|iPad/i.test(ua) || mq("(pointer: coarse)"));
      var conn = nav.connection || {};
      env.signals = {
        backdrop: env.backdrop,
        chromium: env.chromium,
        cores: nav.hardwareConcurrency,
        memory: nav.deviceMemory,
        saveData: !!conn.saveData,
        mobile: env.mobile,
      };
      env.detected = pickTier(assign({}, env.signals, { fps: storedFps() || undefined }));
    }

    var TIER_KEY = "amo-glass-fps";
    function storedFps() {
      try { return parseFloat(global.sessionStorage.getItem(TIER_KEY)) || 0; } catch (e) { return 0; }
    }

    /** Measure frame rate for ~40 frames while the glass is on screen; downgrade if it struggles. */
    function probe() {
      if (!config.probe || config.tier !== "auto" || !doc || doc.hidden) return;
      if (storedFps()) return;
      var frames = 0, start = 0, worst = 0, last = 0;
      var task = {
        step: function (t) {
          if (doc.hidden) return false;
          if (!start) { start = last = t; return true; }
          worst = Math.max(worst, t - last);
          last = t;
          if (++frames < 40) return true;
          var fps = (frames * 1000) / (t - start);
          try { global.sessionStorage.setItem(TIER_KEY, String(Math.round(fps))); } catch (e) {}
          var next = pickTier(assign({}, env.signals, { fps: fps }));
          if (TIERS.indexOf(next) < TIERS.indexOf(env.detected)) {
            env.detected = next;
            applyTier();
          }
          return false;
        },
      };
      setTimeout(function () { ticker.add(task); }, 400);
    }

    // Governor: on sustained slow frames, first stop the ambient light, then step the tier down (not below medium).
    ticker.onSlow = function (fps) {
      if (!config.governor || config.tier !== "auto" || env.authorTier || !doc || doc.hidden) return;
      var step = null;
      if (lightMgr.calm()) step = "light";
      else {
        var i = TIERS.indexOf(env.tier);
        if (i <= 1) return;
        env.detected = TIERS[i - 1];
        step = env.detected;
        try { global.sessionStorage.setItem(TIER_KEY, String(Math.round(fps))); } catch (e) {}
        applyTier();
      }
      emit(doc.documentElement, "amo:glass-degrade", { step: step, fps: Math.round(fps) });
    };

    function applyTier() {
      if (!doc) return;
      var html = doc.documentElement;
      var tier = config.tier !== "auto" ? config.tier : env.authorTier || env.detected;
      if (TIERS.indexOf(tier) < 0) tier = "medium";
      if (!env.backdrop && tier !== "low") tier = "low";
      if (!env.chromium && (tier === "ultra" || tier === "high")) tier = "medium";
      env.tier = tier;
      html.setAttribute("data-glass-tier", tier);
      html.setAttribute("data-glass-engine", env.chromium ? "chromium" : "standard");
      refreshAll();
      lightMgr.resolve();
    }

    function applyTheme() {
      if (!doc) return;
      var html = doc.documentElement;
      if (config.theme === "light" || config.theme === "dark") html.setAttribute("data-glass-theme", config.theme);
      else if (env.themeSetByConfig) html.removeAttribute("data-glass-theme");
      env.themeSetByConfig = config.theme !== "auto";
      if (config.preset) html.setAttribute("data-glass-preset", config.preset);
      else html.removeAttribute("data-glass-preset");
      if (config.tint) html.style.setProperty("--amo-glass-tint", config.tint);
      if (config.reducedTransparency != null) {
        if (config.reducedTransparency) html.setAttribute("data-glass-transparency", "reduced");
        else html.removeAttribute("data-glass-transparency");
      }
    }

    /**
     * Global defaults (the provider). Any key can be passed:
     * { tier, preset, light, theme, tint, probe, observe, reducedMotion, reducedTransparency }
     */
    function configure(opts) {
      assign(config, opts || {});
      if (!doc) return assign({}, config);
      applyTheme();
      applyTier();
      if (config.observe) observeDom();
      return assign({}, config);
    }

    function tierOf(el) {
      var n = el && el.closest ? el.closest("[data-glass-tier]") : null;
      var t = n ? n.getAttribute("data-glass-tier") : env.tier;
      // An element can ask for less than the page, never for more than the device does.
      if (TIERS.indexOf(t) > TIERS.indexOf(env.tier) && config.tier === "auto") t = env.tier;
      if (!env.chromium && (t === "ultra" || t === "high")) t = "medium";
      return t;
    }

    /* ================================================================
       4. SVG FILTERS: one refraction filter per size bucket, shared
       ================================================================ */

    var SVGNS = "http://www.w3.org/2000/svg";
    var defsEl = null, fid = 0;

    function svg(tag, attrs) {
      var n = doc.createElementNS(SVGNS, tag);
      for (var k in attrs) n.setAttribute(k, attrs[k]);
      return n;
    }
    function defs() {
      if (defsEl && defsEl.isConnected) return defsEl;
      var host = svg("svg", { "aria-hidden": "true", focusable: "false", width: "0", height: "0", id: "amo-glass-defs" });
      host.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
      defsEl = svg("defs", {});
      host.appendChild(defsEl);
      (doc.body || doc.documentElement).appendChild(host);
      gooFilters();
      return defsEl;
    }

    var MATRIX = {
      r: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
      g: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
      b: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0",
    };

    var mapCache = {}, mapOrder = [];
    function mapURL(W, H, R, profile) {
      var key = W + "x" + H + "r" + R + profile;
      if (mapCache[key]) return mapCache[key];
      var q = W * H > 60000 ? 0.5 : 1;
      var mw = Math.max(1, Math.round(W * q)), mh = Math.max(1, Math.round(H * q));
      var map = displacementMap(mw, mh, R * q, bezelWidth(W, H, profile) * q);
      var c = doc.createElement("canvas");
      c.width = mw;
      c.height = mh;
      var ctx = c.getContext("2d");
      var img = ctx.createImageData(mw, mh);
      img.data.set(map.data);
      ctx.putImageData(img, 0, 0);
      var url = c.toDataURL("image/png");
      mapCache[key] = url;
      mapOrder.push(key);
      if (mapOrder.length > 80) delete mapCache[mapOrder.shift()];
      return url;
    }

    function buildFilter(id, W, H, R, scale, disp, profile) {
      var f = svg("filter", { id: id, x: "0", y: "0", width: "100%", height: "100%", "color-interpolation-filters": "sRGB" });
      f.appendChild(svg("feFlood", { "flood-color": "rgb(128,128,128)", result: "n" }));
      f.appendChild(svg("feImage", { href: mapURL(W, H, R, profile), x: "0", y: "0", width: String(W), height: String(H), preserveAspectRatio: "none", result: "i" }));
      f.appendChild(svg("feComposite", { in: "i", in2: "n", operator: "over", result: "m" }));
      if (!disp) {
        f.appendChild(svg("feDisplacementMap", { in: "SourceGraphic", in2: "m", scale: String(scale), xChannelSelector: "R", yChannelSelector: "G", "data-base": String(scale) }));
        return f;
      }
      // Chromatic dispersion: red bends a little more than green, blue a little less.
      var e = disp * 5; // up to ~2.5px of colour split at the rim
      ["r", "g", "b"].forEach(function (ch, i) {
        var s = Math.max(0, scale + e * (1 - i));
        f.appendChild(svg("feDisplacementMap", { in: "SourceGraphic", in2: "m", scale: String(s), xChannelSelector: "R", yChannelSelector: "G", result: "d" + ch, "data-base": String(s) }));
        f.appendChild(svg("feColorMatrix", { in: "d" + ch, type: "matrix", values: MATRIX[ch], result: "c" + ch }));
      });
      f.appendChild(svg("feBlend", { in: "cr", in2: "cg", mode: "screen", result: "rg" }));
      f.appendChild(svg("feBlend", { in: "rg", in2: "cb", mode: "screen" }));
      return f;
    }

    var filters = {
      map: {},
      acquire: function (w, h, r, refraction, dispersion, profile) {
        profile = profile === "lens" ? "lens" : "rim";
        var W = Math.max(2, Math.round(w / 2) * 2), H = Math.max(2, Math.round(h / 2) * 2);
        var R = Math.round(Math.min(r, W / 2, H / 2));
        var scale = refractionScale(W, H, refraction, profile);
        var disp = Math.round(clamp(dispersion, 0, 1) * 10) / 10;
        var key = W + "x" + H + "r" + R + "s" + scale + "d" + disp + profile;
        var rec = this.map[key];
        if (!rec) {
          rec = this.map[key] = { key: key, id: "amo-gf-" + ++fid, refs: 0, gc: 0 };
          rec.node = buildFilter(rec.id, W, H, R, scale, disp, profile);
          defs().appendChild(rec.node);
        }
        rec.refs++;
        clearTimeout(rec.gc);
        return rec;
      },
      release: function (rec) {
        var self = this;
        if (!rec || --rec.refs > 0) return;
        rec.gc = setTimeout(function () {
          if (rec.refs > 0) return;
          if (rec.node.parentNode) rec.node.parentNode.removeChild(rec.node);
          delete self.map[rec.key];
        }, 5000);
      },
      count: function () { return Object.keys(this.map).length; },
    };

    /** The goo filters used by .glass-merge (fill and rim of merging droplets). */
    function gooFilters() {
      if (doc.getElementById("amo-glass-goo")) return;
      var fill = svg("filter", { id: "amo-glass-goo", x: "-20%", y: "-40%", width: "140%", height: "180%", "color-interpolation-filters": "sRGB" });
      fill.appendChild(svg("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "9", result: "b" }));
      fill.appendChild(svg("feColorMatrix", { in: "b", type: "matrix", values: "1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -12" }));
      var rim = svg("filter", { id: "amo-glass-goo-rim", x: "-20%", y: "-40%", width: "140%", height: "180%", "color-interpolation-filters": "sRGB" });
      rim.appendChild(svg("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "9", result: "b" }));
      rim.appendChild(svg("feColorMatrix", { in: "b", type: "matrix", values: "0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 26 -12", result: "goo" }));
      rim.appendChild(svg("feMorphology", { in: "goo", operator: "erode", radius: "1", result: "inner" }));
      rim.appendChild(svg("feComposite", { in: "goo", in2: "inner", operator: "out", result: "edge" }));
      rim.appendChild(svg("feOffset", { in: "goo", dx: "1.2", dy: "1.8", result: "shift" }));
      rim.appendChild(svg("feComposite", { in: "goo", in2: "shift", operator: "out", result: "lit" }));
      rim.appendChild(svg("feColorMatrix", { in: "edge", type: "matrix", values: "0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .45 0", result: "e2" }));
      var merge = svg("feMerge", {});
      merge.appendChild(svg("feMergeNode", { in: "e2" }));
      merge.appendChild(svg("feMergeNode", { in: "lit" }));
      rim.appendChild(merge);
      defsEl.appendChild(fill);
      defsEl.appendChild(rim);
    }

    /* ================================================================
       5. THE GLASS INSTANCE: createLiquidGlass(element, options)
       ================================================================ */

    var registry = new Set();
    var byEl = typeof WeakMap !== "undefined" ? new WeakMap() : null;

    var VARS = {
      blur: ["--amo-glass-blur", "px"],
      saturation: ["--amo-glass-saturation", "%"],
      tint: ["--amo-glass-tint", ""],
      tintOpacity: ["--amo-glass-tint-opacity", ""],
      refraction: ["--amo-glass-refraction", ""],
      dispersion: ["--amo-glass-dispersion", ""],
      rimOpacity: ["--amo-glass-rim-opacity", ""],
      highlight: ["--amo-glass-highlight-intensity", ""],
      radius: ["--amo-glass-radius", "px"],
      elevation: ["--amo-glass-elevation", ""],
    };
    var PRESETS = ["clear", "regular", "thick", "tinted", "dark"];

    function num(v, d) {
      var n = parseFloat(v);
      return isNaN(n) ? d : n;
    }
    function radiusOf(cs, w, h) {
      var raw = (cs.borderTopLeftRadius || "0").split(" ")[0];
      var r = raw.indexOf("%") > 0 ? (parseFloat(raw) / 100) * Math.min(w, h) : parseFloat(raw) || 0;
      return Math.min(r, w / 2, h / 2);
    }

    function optionsFromData(el) {
      var o = {};
      var d = el.getAttribute("data-glass-light");
      if (d) o.light = d;
      if (el.hasAttribute("data-glass-press")) o.press = el.getAttribute("data-glass-press") !== "false";
      if (el.hasAttribute("data-glass-adaptive")) o.adaptive = el.getAttribute("data-glass-adaptive") !== "false";
      if (el.getAttribute("data-glass-filter") === "false") o.filter = false;
      if (el.hasAttribute("data-glass-lens")) o.profile = "lens";
      return o;
    }

    function isPressable(el) {
      return /^(BUTTON|A|SUMMARY)$/.test(el.tagName) || /^(button|tab|menuitem|switch)$/.test(el.getAttribute("role") || "");
    }

    /**
     * @constructor
     * @param {Element} el
     * @param {object} options see amo-glass.d.ts (LiquidGlassOptions)
     */
    function Glass(el, options) {
      this.el = el;
      this.opts = assign({}, options);
      this.visible = false;
      this.filter = null;
      this.clone = null;
      this.cloneMaps = null;
      this.light = { x: 30, y: 15, tx: 30, ty: 15, set: false };
      this.lightOverride = null;
      this.offs = [];
      el.classList.add("amo-glass");
      this.apply(this.opts);
      registry.add(this);
      if (byEl) byEl.set(el, this);
      observers.watch(this);
      var press = this.opts.press != null ? this.opts.press : isPressable(el);
      if (press) bindPress(this);
      if (this.opts.adaptive) contrastMgr.watch(this);
    }

    /** Set CSS variables / preset from options. */
    Glass.prototype.apply = function (o) {
      var el = this.el;
      for (var k in VARS) {
        if (o[k] == null) continue;
        var v = o[k];
        el.style.setProperty(VARS[k][0], typeof v === "number" && VARS[k][1] ? v + VARS[k][1] : String(v));
      }
      if (o.preset) {
        PRESETS.forEach(function (p) { el.classList.remove("gl-" + p); });
        el.classList.add("gl-" + o.preset);
      }
      if (o.tier) el.setAttribute("data-glass-tier", o.tier);
      if (o.lightX != null) this.setLight(o.lightX, o.lightY);
    };

    /** Change options later: instance.update({ refraction: 0.8, preset: "thick" }). */
    Glass.prototype.update = function (o) {
      assign(this.opts, o);
      this.apply(o || {});
      if (o && o.adaptive) contrastMgr.watch(this);
      this.refresh();
      return this;
    };

    /** Re-measure the element and (re)attach the refraction filter that fits it. */
    Glass.prototype.refresh = function () {
      var el = this.el;
      if (!doc || !el.isConnected) return;
      var tier = tierOf(el);
      var cs = global.getComputedStyle(el);
      var refr = num(cs.getPropertyValue("--amo-glass-refraction"), 0.6);
      var disp = tier === "ultra" ? num(cs.getPropertyValue("--amo-glass-dispersion"), 0.35) : 0;
      var want = env.chromium && (tier === "ultra" || tier === "high") && refr > 0.01 && this.opts.filter !== false && !transparencyReduced();
      var w = el.offsetWidth, h = el.offsetHeight;
      if (!want || w < 8 || h < 8) return this.detach();
      var rec = filters.acquire(w, h, radiusOf(cs, w, h), refr, disp, this.opts.profile);
      if (rec === this.filter) {
        filters.release(rec);
        return;
      }
      this.detach();
      this.filter = rec;
      if (!this.clone) el.style.setProperty("--amo-glass-filter", "url(#" + rec.id + ")");
      el.setAttribute("data-glass-refracting", "");
    };

    Glass.prototype.detach = function () {
      this.unboost();
      if (this.filter) filters.release(this.filter);
      this.filter = null;
      this.el.style.removeProperty("--amo-glass-filter");
      this.el.removeAttribute("data-glass-refracting");
    };

    /** Temporarily strengthen refraction (press, lens): a private copy of the shared filter. */
    Glass.prototype.boost = function (amount) {
      if (!this.filter) return;
      if (amount <= 0.002) return this.unboost();
      if (!this.clone) {
        this.clone = this.filter.node.cloneNode(true);
        this.clone.id = this.filter.id + "-x" + ++fid;
        defs().appendChild(this.clone);
        this.cloneMaps = Array.prototype.slice.call(this.clone.querySelectorAll("feDisplacementMap"));
        this.el.style.setProperty("--amo-glass-filter", "url(#" + this.clone.id + ")");
        this._boost = -1;
      }
      if (Math.abs(amount - this._boost) < 0.01) return;
      this._boost = amount;
      this.cloneMaps.forEach(function (m) {
        m.setAttribute("scale", (num(m.getAttribute("data-base"), 0) * (1 + amount)).toFixed(1));
      });
    };
    Glass.prototype.unboost = function () {
      if (!this.clone) return;
      if (this.clone.parentNode) this.clone.parentNode.removeChild(this.clone);
      this.clone = null;
      this.cloneMaps = null;
      if (this.filter) this.el.style.setProperty("--amo-glass-filter", "url(#" + this.filter.id + ")");
    };

    /** Place the light (percent of the element). */
    Glass.prototype.setLight = function (x, y) {
      var el = this.el, l = this.light;
      if (l.set && Math.abs(l.x - x) < 0.15 && Math.abs(l.y - y) < 0.15) return;
      l.x = x;
      l.y = y;
      l.set = true;
      var ang = (Math.atan2(50 - x, -(50 - y)) * 180) / Math.PI;
      el.style.setProperty("--amo-glass-light-x", x.toFixed(1) + "%");
      el.style.setProperty("--amo-glass-light-y", y.toFixed(1) + "%");
      el.style.setProperty("--amo-glass-light-angle", ang.toFixed(1) + "deg");
    };

    Glass.prototype.destroy = function () {
      this.detach();
      observers.unwatch(this);
      contrastMgr.unwatch(this);
      this.offs.splice(0).forEach(function (f) { f(); });
      registry.delete(this);
      if (byEl) byEl.delete(this.el);
      ["--amo-glass-light-x", "--amo-glass-light-y", "--amo-glass-light-angle", "--amo-glass-press", "scale", "translate"].forEach(function (p) {
        this.el.style.removeProperty(p);
      }, this);
    };

    /**
     * Turn an element into Liquid Glass (or return its existing instance).
     * @param {Element} el
     * @param {object} [options]
     */
    function create(el, options) {
      if (!el) return null;
      var have = byEl && byEl.get(el);
      if (have) {
        if (options) have.update(options);
        return have;
      }
      return new Glass(el, assign(optionsFromData(el), options));
    }
    function glassOf(el) {
      return (byEl && el && byEl.get(el)) || null;
    }
    function refreshAll() {
      registry.forEach(function (g) {
        if (g.visible) g.refresh();
      });
    }

    function transparencyReduced() {
      if (config.reducedTransparency != null) return !!config.reducedTransparency;
      return mq("(prefers-reduced-transparency: reduce)") || mq("(prefers-contrast: more)") || mq("(forced-colors: active)");
    }

    /* Shared observers: visibility (only visible glass refracts and follows light), size (debounced). */
    var observers = (function () {
      var io = null, ro = null, pending = new Set(), timer = 0;
      function flush() {
        timer = 0;
        pending.forEach(function (g) { if (g.visible) g.refresh(); });
        pending.clear();
      }
      function ensure() {
        if (io || !global.IntersectionObserver) return;
        io = new global.IntersectionObserver(function (entries) {
          entries.forEach(function (en) {
            var g = byEl && byEl.get(en.target);
            if (!g) return;
            var was = g.visible;
            g.visible = en.isIntersecting;
            if (g.visible && !was) {
              g.refresh();
              lightMgr.wake();
              if (g.opts.adaptive) contrastMgr.sample(g);
            }
          });
        }, { rootMargin: "120px" });
        if (global.ResizeObserver) {
          ro = new global.ResizeObserver(function (entries) {
            entries.forEach(function (en) {
              var g = byEl && byEl.get(en.target);
              if (g) pending.add(g);
            });
            clearTimeout(timer);
            timer = setTimeout(flush, 140);
          });
        }
      }
      return {
        watch: function (g) {
          ensure();
          if (io) io.observe(g.el);
          else {
            g.visible = true;
            g.refresh();
          }
          if (ro) ro.observe(g.el);
        },
        unwatch: function (g) {
          if (io) io.unobserve(g.el);
          if (ro) ro.unobserve(g.el);
          pending.delete(g);
        },
      };
    })();

    /* ================================================================
       6. LIGHT SOURCE: pointer, gyroscope tilt, idle drift or static
       ================================================================ */

    var lightMgr = (function () {
      var mode = "static", px = -1, py = -1, gx = 30, gy = 18, frame = 0, drift = null, tiltOn = false, tiltSeen = false;
      var calmed = false, lastTilt = 0;

      function resolve() {
        if (!doc) return;
        var want = config.light;
        var tier = env.tier;
        if (want === "auto") {
          if (tier === "low" || tier === "medium" || calmed) want = "static";
          else if (mq("(hover: hover) and (pointer: fine)")) want = "pointer";
          else if (global.DeviceOrientationEvent && typeof global.DeviceOrientationEvent.requestPermission !== "function") want = "tilt";
          else want = "drift";
        }
        if (reducedMotion() && (want === "tilt" || want === "drift")) want = "static";
        setMode(want);
      }

      function setMode(m) {
        mode = m;
        stopDrift();
        if (m === "tilt") listenTilt();
        if (m === "drift") startDrift();
        if (doc) doc.documentElement.setAttribute("data-glass-light", m);
        wake();
      }

      function onPointer(ev) {
        if (ev.pointerType === "touch") return;
        px = ev.clientX;
        py = ev.clientY;
        if (mode === "pointer") wake();
      }

      function listenTilt() {
        if (tiltOn) return;
        tiltOn = true;
        global.addEventListener("deviceorientation", onTilt, { passive: true });
        // Desktop Chrome fires one event with nulls, or none: fall back to drift.
        setTimeout(function () {
          if (mode === "tilt" && !tiltSeen) startDrift();
        }, 1500);
      }
      function onTilt(ev) {
        if (ev.gamma == null || ev.beta == null) return;
        tiltSeen = true;
        stopDrift();
        var landscape = global.screen && global.screen.orientation && /landscape/.test(global.screen.orientation.type);
        var g = landscape ? ev.beta : ev.gamma, b = landscape ? -ev.gamma : ev.beta;
        // Low-pass the noisy sensor, and restyle at most ~25 times a second.
        gx += (clamp(50 - (g / 40) * 50, 0, 100) - gx) * 0.35;
        gy += (clamp(50 - ((b - 40) / 40) * 50, 0, 100) - gy) * 0.35;
        var t = now();
        if (mode === "tilt" && t - lastTilt > 40 && !frame) {
          lastTilt = t;
          frame = raf(function () { frame = 0; apply(true); });
        }
      }

      function startDrift() {
        if (drift || reducedMotion()) return;
        var t0 = now(), lastT = 0;
        drift = {
          step: function (t) {
            if (doc.hidden) { drift = null; return false; }
            if (t - lastT < 80) return true; // a slow drift needs ~12 updates a second, not 60
            lastT = t;
            var s = (t - t0) / 1000;
            gx = 50 + 34 * Math.sin(s * 0.42);
            gy = 32 + 22 * Math.cos(s * 0.31);
            apply(true);
            return true;
          },
        };
        ticker.add(drift);
      }
      function stopDrift() {
        if (drift) ticker.remove(drift);
        drift = null;
      }

      function wake() {
        if (!frame && doc) frame = raf(function () { frame = 0; apply(false); });
      }

      function targetFor(g, vw, vh) {
        if (g.lightOverride) return g.lightOverride;
        var m = g.opts.light && g.opts.light !== "auto" ? g.opts.light : mode;
        if (m === "static" || m === "none") return null;
        var r = g.el.getBoundingClientRect();
        if (!r.width || !r.height) return null;
        if (m === "pointer") {
          if (px < 0) return null;
          var nx = (px - r.left) / r.width, ny = (py - r.top) / r.height;
          if (nx >= -0.1 && nx <= 1.1 && ny >= -0.1 && ny <= 1.1) return { x: clamp(nx, 0, 1) * 100, y: clamp(ny, 0, 1) * 100 };
          var dx = (px - (r.left + r.width / 2)) / (r.width / 2), dy = (py - (r.top + r.height / 2)) / (r.height / 2);
          var k = Math.max(Math.abs(dx), Math.abs(dy)) || 1;
          return { x: 50 + (50 * dx) / k, y: 50 + (50 * dy) / k };
        }
        // tilt / drift: one light for the page, with a touch of parallax by screen position
        var cx = (r.left + r.width / 2) / (vw || 1) - 0.5, cy = (r.top + r.height / 2) / (vh || 1) - 0.5;
        return { x: clamp(gx - cx * 24, 0, 100), y: clamp(gy - cy * 18, 0, 100) };
      }

      function apply(fromDrift) {
        var vw = global.innerWidth, vh = global.innerHeight, again = false, todo = [];
        // Read every rect first, then write: interleaving them forces a layout per element.
        registry.forEach(function (g) {
          if (!g.visible) return;
          var t = targetFor(g, vw, vh);
          if (t) todo.push(g, t);
        });
        for (var i = 0; i < todo.length; i += 2) {
          var g = todo[i], t = todo[i + 1], l = g.light;
          if (!l.set) {
            g.setLight(t.x, t.y);
            continue;
          }
          var k = fromDrift ? 1 : 0.28;
          var nx = l.x + (t.x - l.x) * k, ny = l.y + (t.y - l.y) * k;
          if (Math.abs(t.x - nx) > 0.3 || Math.abs(t.y - ny) > 0.3) again = true;
          g.setLight(nx, ny);
        }
        if (again && !fromDrift) wake();
      }

      if (global && global.addEventListener) {
        global.addEventListener("pointermove", onPointer, { passive: true });
        global.addEventListener("pointerdown", onPointer, { passive: true });
      }
      if (doc) {
        doc.addEventListener("visibilitychange", function () {
          if (!doc.hidden && mode === "drift") startDrift();
        });
      }

      /** Ask for motion-sensor access (iOS needs a tap first). Resolves true when tilt is on. */
      function requestTilt() {
        var DOE = global.DeviceOrientationEvent;
        if (!DOE) return Promise.resolve(false);
        var ask = typeof DOE.requestPermission === "function" ? DOE.requestPermission() : Promise.resolve("granted");
        return Promise.resolve(ask).then(function (res) {
          if (res !== "granted") return false;
          config.light = "tilt";
          setMode("tilt");
          return true;
        }, function () { return false; });
      }

      return {
        resolve: resolve, wake: wake, setMode: setMode, requestTilt: requestTilt,
        mode: function () { return mode; },
        /** Governor step one: stop the ambient (drift / tilt) light if it was chosen automatically. */
        calm: function () {
          if (calmed || config.light !== "auto" || (mode !== "drift" && mode !== "tilt")) return false;
          calmed = true;
          resolve();
          return true;
        },
      };
    })();

    /* ================================================================
       7. ADAPTIVE CONTRAST: what is behind the glass, light or dark?
       ================================================================ */

    var contrastMgr = (function () {
      var watched = new Set(), timer = 0, canvas = null;
      function pixelOf(img, x, y) {
        try {
          var r = img.getBoundingClientRect();
          if (!canvas) canvas = doc.createElement("canvas");
          canvas.width = canvas.height = 1;
          var ctx = canvas.getContext("2d", { willReadFrequently: true });
          var sx = ((x - r.left) / r.width) * img.naturalWidth, sy = ((y - r.top) / r.height) * img.naturalHeight;
          ctx.drawImage(img, sx, sy, 1, 1, 0, 0, 1, 1);
          var d = ctx.getImageData(0, 0, 1, 1).data;
          return [d[0], d[1], d[2], 1];
        } catch (e) {
          return null; // cross-origin image
        }
      }
      function colorAt(e, x, y) {
        if (e.tagName === "IMG" && e.complete && e.naturalWidth) {
          var p = pixelOf(e, x, y);
          if (p) return p;
        }
        var cs = global.getComputedStyle(e);
        var override = cs.getPropertyValue("--amo-glass-backdrop").trim();
        if (override === "dark") return [0, 0, 0, 1];
        if (override === "light") return [255, 255, 255, 1];
        if (cs.backgroundImage && cs.backgroundImage !== "none") {
          var cols = colorsIn(cs.backgroundImage);
          if (cols.length) {
            var s = [0, 0, 0];
            cols.forEach(function (c) { s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; });
            return [s[0] / cols.length, s[1] / cols.length, s[2] / cols.length, 1];
          }
        }
        var bg = parseColor(cs.backgroundColor);
        if (bg && bg[3] > 0.4) return bg;
        if (e === doc.documentElement) return mq("(prefers-color-scheme: dark)") && cs.colorScheme.indexOf("dark") >= 0 ? [18, 18, 18, 1] : [255, 255, 255, 1];
        return null;
      }
      function sample(g) {
        var el = g.el;
        var forced = global.getComputedStyle(el).getPropertyValue("--amo-glass-backdrop").trim();
        if (forced === "dark" || forced === "light") {
          el.setAttribute("data-glass-backdrop", forced);
          return;
        }
        var r = el.getBoundingClientRect();
        if (!r.width || !doc.elementsFromPoint) return;
        var vw = global.innerWidth, vh = global.innerHeight, sum = 0, n = 0;
        [[0.5, 0.5], [0.18, 0.3], [0.82, 0.3], [0.18, 0.72], [0.82, 0.72]].forEach(function (p) {
          var x = r.left + r.width * p[0], y = r.top + r.height * p[1];
          if (x < 0 || y < 0 || x >= vw || y >= vh) return;
          var stack = doc.elementsFromPoint(x, y);
          for (var i = 0; i < stack.length; i++) {
            var e = stack[i];
            if (e === el || el.contains(e) || (e.closest && e.closest(".amo-glass, .glass-merge__fill, .glass-merge__rim"))) continue;
            var c = colorAt(e, x, y);
            if (c) {
              sum += luminance(c);
              n++;
              break;
            }
          }
        });
        if (!n) return;
        var lum = sum / n;
        el.setAttribute("data-glass-backdrop", backdropTone(lum));
        // In the middle band neither ink reaches AA comfortably: thicken the glass.
        el.toggleAttribute("data-glass-plate", lum > 0.12 && lum < 0.32);
        el.style.setProperty("--amo-glass-backdrop-luminance", lum.toFixed(3));
      }
      function sweep() {
        timer = 0;
        watched.forEach(function (g) { if (g.visible) sample(g); });
      }
      function schedule() {
        if (!timer) timer = setTimeout(sweep, 180);
      }
      if (global && global.addEventListener && doc) {
        global.addEventListener("scroll", schedule, { passive: true, capture: true });
        global.addEventListener("resize", schedule, { passive: true });
      }
      return {
        watch: function (g) { watched.add(g); if (g.visible) sample(g); },
        unwatch: function (g) { watched.delete(g); },
        sample: sample,
        sweep: sweep,
      };
    })();

    /* ================================================================
       8. INTERACTION PRIMITIVES
       ================================================================ */

    function scope() {
      var offs = [];
      return {
        on: function (t, type, fn, opt) {
          t.addEventListener(type, fn, opt);
          offs.push(function () { t.removeEventListener(type, fn, opt); });
        },
        add: function (fn) { offs.push(fn); },
        dispose: function () { offs.splice(0).forEach(function (f) { f(); }); },
      };
    }

    /** Press squish: shrinks toward the press point, brightens, refracts harder, springs back. */
    function bindPress(g) {
      var el = g.el, px = 0, py = 0, down = false;
      var sp = new Spring({
        config: "squish",
        precision: 0.002,
        onUpdate: function (p) {
          if (reducedMotion()) {
            el.style.setProperty("--amo-glass-press", String(clamp(p, 0, 1)));
            return;
          }
          var s = 1 - 0.04 * p;
          var sx = s + 0.024 * Math.abs(px) * p, sy = s + 0.024 * Math.abs(py) * p;
          el.style.scale = sx.toFixed(4) + " " + sy.toFixed(4);
          el.style.translate = (px * 1.6 * p).toFixed(2) + "px " + (py * 1.6 * p).toFixed(2) + "px";
          el.style.setProperty("--amo-glass-press", clamp(p, 0, 1.2).toFixed(3));
          g.boost(Math.max(0, p) * 0.4);
        },
        onRest: function (p) {
          if (p === 0) {
            el.style.removeProperty("scale");
            el.style.removeProperty("translate");
            el.style.removeProperty("--amo-glass-press");
            g.unboost();
          }
        },
      });
      function release() {
        if (!down) return;
        down = false;
        g.lightOverride = null;
        lightMgr.wake();
        sp.set(0);
        global.removeEventListener("pointerup", release);
        global.removeEventListener("pointercancel", release);
      }
      function onDown(ev) {
        if (ev.button > 0 || el.disabled || el.getAttribute("aria-disabled") === "true") return;
        var r = el.getBoundingClientRect();
        px = clamp((ev.clientX - (r.left + r.width / 2)) / (r.width / 2), -1, 1);
        py = clamp((ev.clientY - (r.top + r.height / 2)) / (r.height / 2), -1, 1);
        down = true;
        g.lightOverride = { x: 50 + px * 50, y: 50 + py * 50 };
        lightMgr.wake();
        sp.set(1);
        global.addEventListener("pointerup", release);
        global.addEventListener("pointercancel", release);
      }
      function onKey(ev) {
        if ((ev.key === " " || ev.key === "Enter") && !ev.repeat && !down) {
          px = py = 0;
          down = true;
          sp.set(1);
        }
      }
      function onKeyUp(ev) {
        if (ev.key === " " || ev.key === "Enter") release();
      }
      el.addEventListener("pointerdown", onDown);
      el.addEventListener("keydown", onKey);
      el.addEventListener("keyup", onKeyUp);
      el.addEventListener("blur", release);
      g.offs.push(function () {
        el.removeEventListener("pointerdown", onDown);
        el.removeEventListener("keydown", onKey);
        el.removeEventListener("keyup", onKeyUp);
        el.removeEventListener("blur", release);
        release();
        sp.stop();
      });
    }

    /**
     * Pointer drag with velocity tracking.
     * drag(el, { axis: "x"|"y"|"both", threshold, start(ev), move(d, ev), end(d, ev) })
     * d = { dx, dy, vx, vy } in px and px/s. Returns a dispose function.
     */
    function drag(el, o) {
      var id = null, sx = 0, sy = 0, active = false, samples = [];
      var th = o.threshold == null ? 6 : o.threshold;
      function vel() {
        var n = samples.length;
        if (n < 2) return { vx: 0, vy: 0 };
        var a = samples[0], b = samples[n - 1], dt = Math.max(1, b.t - a.t);
        return { vx: ((b.x - a.x) / dt) * 1000, vy: ((b.y - a.y) / dt) * 1000 };
      }
      function info(ev) {
        var v = vel();
        return { dx: ev.clientX - sx, dy: ev.clientY - sy, vx: v.vx, vy: v.vy, x: ev.clientX, y: ev.clientY };
      }
      function down(ev) {
        if (id !== null || ev.button > 0) return;
        if (o.filter && !o.filter(ev)) return;
        id = ev.pointerId;
        sx = ev.clientX;
        sy = ev.clientY;
        active = false;
        samples = [{ x: sx, y: sy, t: now() }];
        if (o.down) o.down(ev);
      }
      function move(ev) {
        if (ev.pointerId !== id) return;
        var t = now();
        samples.push({ x: ev.clientX, y: ev.clientY, t: t });
        while (samples.length > 2 && t - samples[0].t > 90) samples.shift();
        var dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (!active) {
          var along = o.axis === "y" ? Math.abs(dy) : o.axis === "x" ? Math.abs(dx) : Math.hypot(dx, dy);
          var across = o.axis === "y" ? Math.abs(dx) : o.axis === "x" ? Math.abs(dy) : 0;
          if (along < th) return;
          if (across > along * 1.2) { id = null; return; } // a scroll, not a drag
          active = true;
          try { el.setPointerCapture(id); } catch (e) {}
          if (o.start) o.start(ev);
        }
        if (ev.cancelable) ev.preventDefault();
        if (o.move) o.move(info(ev), ev);
      }
      function up(ev) {
        if (ev.pointerId !== id) return;
        var was = active;
        id = null;
        active = false;
        if (was) {
          suppressClick(el);
          if (o.end) o.end(info(ev), ev);
        } else if (o.cancel) o.cancel(ev);
      }
      el.addEventListener("pointerdown", down);
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
      return function () {
        el.removeEventListener("pointerdown", down);
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
      };
    }
    function suppressClick(el) {
      function kill(ev) {
        ev.preventDefault();
        ev.stopPropagation();
      }
      el.addEventListener("click", kill, { capture: true, once: true });
      setTimeout(function () { el.removeEventListener("click", kill, { capture: true }); }, 0);
    }

    /**
     * Scroll direction with a distance + velocity threshold (no jitter).
     * onScroll(source, fn, { threshold, minVelocity, top, range }) → dispose
     * fn({ y, velocity, state: "top"|"down"|"up"|null, progress })
     */
    function onScroll(source, fn, o) {
      o = o || {};
      var src = source || global;
      var isWin = src === global || src === doc || src === doc.documentElement;
      function y() { return isWin ? global.scrollY : src.scrollTop; }
      var last = y(), lastT = now(), acc = 0, vel = 0, frame = 0, th = o.threshold || 28, minV = o.minVelocity || 120, top = o.top || 24, range = o.range || 120;
      function read() {
        frame = 0;
        var cur = y(), t = now(), dy = cur - last;
        if (!dy) return;
        var dt = t - lastT;
        if (dt > 120) dt = 16; // first event after a pause (a wheel notch): judge it as one frame
        var inst = (dy / Math.max(1, dt)) * 1000;
        vel = vel * 0.5 + inst * 0.5;
        if ((dy > 0) !== (acc > 0)) acc = 0;
        acc += dy;
        var state = null;
        if (cur <= top) state = "top";
        else if (acc > th && vel > minV) state = "down";
        else if (acc < -th) state = "up";
        fn({ y: cur, velocity: vel, state: state, progress: clamp(cur / range, 0, 1) });
        last = cur;
        lastT = t;
      }
      function on() {
        if (!frame) frame = raf(read);
      }
      var target = isWin ? global : src;
      target.addEventListener("scroll", on, { passive: true });
      fn({ y: last, velocity: 0, state: last <= top ? "top" : null, progress: clamp(last / range, 0, 1) });
      return function () { target.removeEventListener("scroll", on); };
    }
    function scrollerOf(el) {
      var sel = el.getAttribute("data-glass-scroller");
      return sel ? doc.querySelector(sel) || global : global;
    }

    /** Layout box of `el` relative to `box` (ignores transforms). */
    function offsetIn(el, box) {
      var x = 0, y = 0, n = el;
      while (n && n !== box) {
        x += n.offsetLeft;
        y += n.offsetTop;
        n = n.offsetParent;
      }
      if (n !== box) {
        var a = el.getBoundingClientRect(), b = box.getBoundingClientRect();
        return { x: a.left - b.left - box.clientLeft, y: a.top - b.top - box.clientTop, w: a.width, h: a.height };
      }
      return { x: x, y: y, w: el.offsetWidth, h: el.offsetHeight };
    }

    function rectOf(from) {
      if (from && from.getBoundingClientRect) {
        var r = from.getBoundingClientRect();
        var rad = radiusOf(global.getComputedStyle(from), r.width, r.height);
        return { left: r.left, top: r.top, width: r.width, height: r.height, radius: rad };
      }
      return from;
    }

    /**
     * Shape morph (FLIP). `to` must already be laid out where it will end.
     * morph(fromElOrRect, toEl, { reverse, config, onFrame }) → Promise
     * Forward: `to` starts in the shape of `from` and springs into its own.
     * Reverse: `to` shrinks back into `from`.
     */
    function morph(from, to, o) {
      o = o || {};
      var a = rectOf(from), r = to.getBoundingClientRect();
      var b = { left: r.left, top: r.top, width: r.width, height: r.height };
      var rb = radiusOf(global.getComputedStyle(to), r.width, r.height);
      var src = from && from.getBoundingClientRect ? from : null;
      if (to._amoMorph) to._amoMorph.stop();
      return new Promise(function (resolve) {
        if (reducedMotion()) {
          to.style.transition = "opacity .16s linear";
          to.style.opacity = o.reverse ? "0" : "1";
          if (src) src.style.opacity = o.reverse ? "" : "0";
          setTimeout(function () {
            to.style.transition = "";
            to.style.opacity = "";
            resolve();
          }, 170);
          return;
        }
        to.classList.add("is-morphing");
        var transition = to.style.transition;
        to.style.transition = "none"; // the spring drives it; CSS transitions would lag behind
        to.style.transformOrigin = "0 0";
        var startP = o.reverse ? 1 : 0, endP = o.reverse ? 0 : 1;
        var sp = new Spring({
          value: to._amoMorphP != null ? to._amoMorphP : startP,
          config: o.config || (o.reverse ? "snappy" : "morph"),
          precision: 0.001,
          onUpdate: function (p) {
            to._amoMorphP = p;
            var f = morphFrame(a, b, a.radius || 0, rb, p);
            to.style.transform = "translate(" + f.x.toFixed(2) + "px," + f.y.toFixed(2) + "px) scale(" + f.sx.toFixed(4) + "," + f.sy.toFixed(4) + ")";
            to.style.borderRadius = f.rx.toFixed(2) + "px / " + f.ry.toFixed(2) + "px";
            to.style.setProperty("--amo-morph", clamp(p, 0, 1).toFixed(3));
            if (src) src.style.opacity = String(clamp(1 - p * 3, 0, 1));
            if (o.onFrame) o.onFrame(p);
          },
          onRest: function () {
            to._amoMorph = null;
            to._amoMorphP = null;
            to.classList.remove("is-morphing");
            to.style.transform = "";
            to.style.transformOrigin = "";
            to.style.borderRadius = "";
            to.style.removeProperty("--amo-morph");
            to.getBoundingClientRect();
            to.style.transition = transition;
            if (src) src.style.opacity = o.reverse ? "" : src.style.opacity;
            resolve();
          },
        });
        to._amoMorph = sp;
        sp.onUpdate(sp.value);
        sp.set(endP);
      });
    }

    /* ================================================================
       9. THE DROPLET: a glass selection that flows between items
       ================================================================ */

    /**
     * @param {Element} box container (positioned)
     * @param {Element} drop the droplet element (absolutely positioned at 0,0)
     * @param {object} o { axis, items(), active(), select(item), drag }
     */
    function Droplet(box, drop, o) {
      var self = this, w = 0, h = 0, placed = false, dragging = false, sc = scope();
      var m = motion({ cx: 0, cy: 0, vw: 0, vh: 0, slens: 0 }, { cx: "snappy", cy: "snappy", vw: "snappy", vh: "snappy", slens: "squish" }, render);
      var g = glassOf(drop);
      function render(v, vel) {
        if (!w || !h) return;
        var st = stretch(o.axis === "y" ? vel.cy : vel.cx);
        var lens = 1 + 0.16 * v.slens;
        var sx = (v.vw / w) * (o.axis === "y" ? st.across : st.along) * lens;
        var sy = (v.vh / h) * (o.axis === "y" ? st.along : st.across) * lens;
        drop.style.transform = "translate(" + (v.cx - w / 2).toFixed(2) + "px," + (v.cy - h / 2).toFixed(2) + "px) scale(" + sx.toFixed(4) + "," + sy.toFixed(4) + ")";
        drop.style.setProperty("--amo-glass-lens", clamp(v.slens, 0, 1).toFixed(3));
        if (g) g.boost(Math.max(0, v.slens) * 0.6);
      }
      this.place = function (item, instant) {
        if (!item || !item.offsetParent) {
          drop.style.opacity = "0";
          placed = false;
          return;
        }
        drop.style.opacity = "";
        var r = offsetIn(item, box);
        if (Math.round(r.w) !== w || Math.round(r.h) !== h) {
          w = Math.round(r.w);
          h = Math.round(r.h);
          drop.style.width = w + "px";
          drop.style.height = h + "px";
          if (g) g.refresh();
        }
        var cx = r.x + r.w / 2, cy = r.y + r.h / 2;
        if (instant || !placed) {
          m.jump("cx", cx).jump("cy", cy).jump("vw", r.w).jump("vh", r.h);
        } else {
          m.set("cx", cx).set("cy", cy).set("vw", r.w).set("vh", r.h);
        }
        placed = true;
      };
      this.sync = function (instant) {
        if (!dragging) self.place(o.active(), instant);
      };
      this.lens = function (on) { m.set("slens", on ? 1 : 0); };

      if (o.drag) {
        var list, bounds;
        sc.add(drag(box, {
          axis: o.axis === "y" ? "y" : "x",
          threshold: 8,
          filter: function (ev) { return !!(o.active() && ev.target.closest && ev.target.closest(o.itemSelector)); },
          start: function () {
            dragging = true;
            list = o.items().filter(function (it) { return it.offsetParent; }).map(function (it) {
              var r = offsetIn(it, box);
              return { el: it, c: o.axis === "y" ? r.y + r.h / 2 : r.x + r.w / 2, w: r.w, h: r.h };
            });
            bounds = { min: list[0].c, max: list[list.length - 1].c };
            box.classList.add("is-dragging");
            m.set("slens", 1);
          },
          move: function (d) {
            var br = box.getBoundingClientRect();
            var p = o.axis === "y" ? d.y - br.top - box.clientTop : d.x - br.left - box.clientLeft;
            var c = rubberClamp(p, bounds.min, bounds.max, 80);
            m.set(o.axis === "y" ? "cy" : "cx", c);
          },
          end: function (d) {
            dragging = false;
            box.classList.remove("is-dragging");
            m.set("slens", 0);
            var cur = m.get(o.axis === "y" ? "cy" : "cx");
            var target = snapTo(cur, (o.axis === "y" ? d.vy : d.vx) * 0.25, list.map(function (it) { return it.c; }));
            var pick = list.filter(function (it) { return it.c === target; })[0];
            if (pick) o.select(pick.el);
            self.sync(false);
          },
        }));
      }
      this.dispose = function () {
        m.stop();
        sc.dispose();
      };
    }

    /* ================================================================
       10. COMPONENT BEHAVIOURS (auto-initialised by class / attribute)
       ================================================================ */

    function qsa(root, sel) {
      return Array.prototype.slice.call((root || doc).querySelectorAll(sel));
    }
    function kids(el, sel) {
      return Array.prototype.filter.call(el.children, function (c) { return c.matches(sel); });
    }
    function observeSize(el, fn) {
      if (!global.ResizeObserver) {
        global.addEventListener("resize", fn);
        return function () { global.removeEventListener("resize", fn); };
      }
      var first = true;
      var ro = new global.ResizeObserver(function () {
        if (first) { first = false; return; }
        fn();
      });
      ro.observe(el);
      return function () { ro.disconnect(); };
    }
    function emit(el, name, detail) {
      el.dispatchEvent(new CustomEvent(name, { bubbles: true, detail: detail }));
    }
    function uid(prefix) {
      return prefix + "-" + Math.random().toString(36).slice(2, 8);
    }

    /* --- Segmented control: radios + a droplet ------------------------- */
    function segmented(box) {
      var sc = scope();
      var drop = box.querySelector(".glass-seg__droplet");
      if (!drop) return;
      var items = function () { return qsa(box, ".glass-seg__item"); };
      var active = function () {
        return items().filter(function (it) { var i = it.querySelector("input"); return i && i.checked; })[0] || null;
      };
      var d = new Droplet(box, drop, {
        axis: box.classList.contains("gl-vertical") ? "y" : "x",
        items: items,
        active: active,
        itemSelector: ".glass-seg__item",
        drag: true,
        select: function (it) {
          var i = it.querySelector("input");
          if (i && !i.checked) {
            i.checked = true;
            i.dispatchEvent(new Event("input", { bubbles: true }));
            i.dispatchEvent(new Event("change", { bubbles: true }));
          }
        },
      });
      sc.on(box, "change", function () { d.sync(false); });
      sc.on(box, "amo:sync", function () { d.sync(false); });
      sc.add(observeSize(box, function () { d.sync(true); }));
      raf(function () { d.sync(true); });
      return function () { d.dispose(); sc.dispose(); };
    }

    /* --- Tabs (shared by the app tab bar and the sidebar) -------------- */
    function tabs(list, o) {
      var sc = scope();
      var all = function () { return qsa(list, o.tab); };
      function current() {
        return all().filter(function (t) { return t.getAttribute(o.attr) === (o.attr === "aria-current" ? "page" : "true"); })[0] || null;
      }
      function select(t, focus) {
        all().forEach(function (x) {
          var on = x === t;
          if (o.attr === "aria-current") {
            if (on) x.setAttribute("aria-current", "page");
            else x.removeAttribute("aria-current");
          } else {
            x.setAttribute("aria-selected", on ? "true" : "false");
            x.tabIndex = on ? 0 : -1;
            var panel = x.getAttribute("aria-controls");
            panel = panel && doc.getElementById(panel);
            if (panel) panel.hidden = !on;
          }
        });
        if (focus) t.focus();
        if (o.onSelect) o.onSelect(t);
        emit(list, "amo:select", { item: t, index: all().indexOf(t) });
      }
      sc.on(list, "click", function (ev) {
        var t = ev.target.closest(o.tab);
        if (t && list.contains(t)) select(t, false);
      });
      if (o.attr === "aria-selected") {
        all().forEach(function (t) { t.tabIndex = t.getAttribute("aria-selected") === "true" ? 0 : -1; });
        sc.on(list, "keydown", function (ev) {
          var items = all().filter(function (t) { return t.offsetParent; }), at = items.indexOf(doc.activeElement);
          if (at < 0) return;
          var vertical = o.vertical, next = null;
          if (ev.key === (vertical ? "ArrowDown" : "ArrowRight")) next = items[(at + 1) % items.length];
          else if (ev.key === (vertical ? "ArrowUp" : "ArrowLeft")) next = items[(at - 1 + items.length) % items.length];
          else if (ev.key === "Home") next = items[0];
          else if (ev.key === "End") next = items[items.length - 1];
          if (!next) return;
          ev.preventDefault();
          select(next, true);
        });
      }
      return { select: select, current: current, all: all, dispose: sc.dispose };
    }

    /* --- App tab bar: droplet, drag, minimise on scroll, merging accessory --- */
    function tabbar(wrap) {
      var sc = scope();
      var bar = wrap.querySelector(".glass-tabbar__bar");
      var drop = wrap.querySelector(".glass-tabbar__droplet");
      if (!bar) return;
      var d = null;
      var t = tabs(bar, {
        tab: ".glass-tabbar__tab",
        attr: "aria-selected",
        onSelect: function () { if (d) d.sync(false); },
      });
      if (drop) {
        d = new Droplet(bar, drop, {
          axis: "x",
          items: t.all,
          active: t.current,
          itemSelector: ".glass-tabbar__tab",
          drag: true,
          select: function (tab) { t.select(tab, false); },
        });
      }
      function settle(ms) {
        sc.add(follow(ms || 700, function () {
          if (d) d.sync(true);
          if (wrap._amoMergeSync) wrap._amoMergeSync();
        }));
      }
      function setMin(on) {
        if (wrap.classList.contains("is-minimized") === on) return;
        wrap.classList.toggle("is-minimized", on);
        bar.setAttribute("data-minimized", on ? "true" : "false");
        settle(750);
        emit(wrap, "amo:minimize", { minimized: on });
      }
      if (wrap.hasAttribute("data-glass-minimize")) {
        sc.add(onScroll(scrollerOf(wrap), function (s) {
          if (s.state === "down") setMin(true);
          else if (s.state === "up" || s.state === "top") setMin(false);
        }));
        sc.on(bar, "click", function (ev) {
          if (wrap.classList.contains("is-minimized")) {
            ev.preventDefault();
            ev.stopPropagation();
            setMin(false);
          }
        }, true);
        sc.on(bar, "focusin", function () { setMin(false); });
      }
      sc.add(observeSize(bar, function () { if (d) d.sync(true); }));
      sc.on(wrap, "amo:sync", function () { if (d) d.sync(false); });
      raf(function () { if (d) d.sync(true); });
      return function () {
        if (d) d.dispose();
        t.dispose();
        sc.dispose();
      };
    }

    /* --- Sidebar: vertical droplet on the current link ----------------- */
    function sidebar(nav) {
      var sc = scope();
      var drop = nav.querySelector(".glass-sidebar__indicator");
      var d = null;
      var t = tabs(nav, {
        tab: ".glass-sidebar__link",
        attr: "aria-current",
        onSelect: function () { if (d) d.sync(false); },
      });
      if (drop) d = new Droplet(nav, drop, { axis: "y", items: t.all, active: t.current, itemSelector: ".glass-sidebar__link" });
      sc.add(observeSize(nav, function () { if (d) d.sync(true); }));
      sc.on(nav, "amo:sync", function () { if (d) d.sync(false); });
      raf(function () { if (d) d.sync(true); });
      return function () { if (d) d.dispose(); t.dispose(); sc.dispose(); };
    }

    /* --- Toolbar: roving tab index ------------------------------------- */
    function toolbar(bar) {
      var sc = scope();
      var items = function () {
        return qsa(bar, "button, a[href], input, [tabindex]").filter(function (b) { return !b.disabled && b.offsetParent && !b.closest("[hidden]"); });
      };
      items().forEach(function (b, i) { b.tabIndex = i ? -1 : 0; });
      sc.on(bar, "keydown", function (ev) {
        var list = items(), at = list.indexOf(doc.activeElement);
        if (at < 0) return;
        var vertical = bar.getAttribute("aria-orientation") === "vertical";
        var next = null;
        if (ev.key === (vertical ? "ArrowDown" : "ArrowRight")) next = list[(at + 1) % list.length];
        else if (ev.key === (vertical ? "ArrowUp" : "ArrowLeft")) next = list[(at - 1 + list.length) % list.length];
        else if (ev.key === "Home") next = list[0];
        else if (ev.key === "End") next = list[list.length - 1];
        if (!next) return;
        ev.preventDefault();
        list.forEach(function (b) { b.tabIndex = b === next ? 0 : -1; });
        next.focus();
      });
      sc.on(bar, "click", function (ev) {
        var b = ev.target.closest("button");
        if (!b || !bar.contains(b)) return;
        items().forEach(function (x) { x.tabIndex = x === b ? 0 : -1; });
        if (b.hasAttribute("aria-pressed")) b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") === "true" ? "false" : "true");
      });
      return sc.dispose;
    }

    /* --- Website header: shrink on scroll, link droplet, burger → menu morph --- */
    function header(h) {
      var sc = scope();
      var nav = h.querySelector(".glass-header__nav");
      var drop = h.querySelector(".glass-header__indicator");
      var d = null;
      if (nav && drop) {
        var links = function () { return qsa(nav, "a"); };
        var current = function () { return nav.querySelector('a[aria-current="page"]'); };
        var hover = null;
        d = new Droplet(nav, drop, { axis: "x", items: links, active: function () { return hover || current(); } });
        sc.on(nav, "pointerover", function (ev) {
          var a = ev.target.closest("a");
          if (a && a !== hover) { hover = a; d.sync(false); }
        });
        sc.on(nav, "pointerleave", function () { hover = null; d.sync(false); });
        sc.on(nav, "focusin", function (ev) { hover = ev.target.closest("a"); d.sync(false); });
        sc.on(nav, "focusout", function () { hover = null; d.sync(false); });
        sc.on(nav, "click", function (ev) {
          var a = ev.target.closest("a");
          if (!a) return;
          links().forEach(function (x) { x.removeAttribute("aria-current"); });
          a.setAttribute("aria-current", "page");
          d.sync(false);
        });
        sc.add(observeSize(nav, function () { d.sync(true); }));
        sc.on(nav, "amo:sync", function () { d.sync(false); });
        raf(function () { d.sync(true); });
      }
      sc.add(onScroll(scrollerOf(h), function (s) {
        h.style.setProperty("--glass-scroll", s.progress.toFixed(3));
        if (s.state === "top") h.classList.remove("is-compact", "is-hidden");
        else if (s.state === "down") {
          h.classList.add("is-compact");
          if (h.hasAttribute("data-glass-hide")) h.classList.add("is-hidden");
        } else if (s.state === "up") h.classList.remove("is-hidden");
        if (s.state) sc.add(follow(600, function () { if (d) d.sync(true); }));
      }, { top: 16 }));

      var burger = h.querySelector(".glass-header__burger");
      var menu = burger && doc.getElementById(burger.getAttribute("aria-controls"));
      if (burger && menu) {
        var open = function () {
          if (menu.open) return;
          burger.setAttribute("aria-expanded", "true");
          if (menu.showModal) menu.showModal();
          else menu.setAttribute("open", "");
          var g = glassOf(menu);
          if (g) g.refresh();
          morph(burger, menu);
          var first = menu.querySelector("a, button");
          if (first) first.focus();
        };
        var close = function () {
          if (!menu.open || menu._closing) return;
          menu._closing = true;
          morph(burger, menu, { reverse: true }).then(function () {
            menu._closing = false;
            if (menu.close) menu.close();
            else menu.removeAttribute("open");
            burger.style.opacity = "";
            burger.setAttribute("aria-expanded", "false");
            burger.focus();
          });
        };
        sc.on(burger, "click", function () { if (menu.open) close(); else open(); });
        sc.on(menu, "cancel", function (ev) { ev.preventDefault(); close(); });
        sc.on(menu, "click", function (ev) {
          if (ev.target === menu || ev.target.closest("a, [data-glass-close]")) close();
        });
      }
      return function () { if (d) d.dispose(); sc.dispose(); };
    }

    /* --- macOS-style website dock: magnification, bounce, labels ------ */
    function dock(box) {
      var sc = scope();
      var vertical = box.classList.contains("gl-vertical");
      var items = qsa(box, ".glass-dock__item");
      var max = num(box.getAttribute("data-glass-magnify"), 1.65);
      var cs = global.getComputedStyle(box);
      var size = num(cs.getPropertyValue("--glass-dock-size"), 52);
      var radius = size * 3.1;
      var canHover = mq("(hover: hover) and (pointer: fine)");
      var springs = items.map(function (it) {
        var icon = it.querySelector(".glass-dock__icon") || it;
        return {
          it: it,
          icon: icon,
          s: new Spring({ value: 1, config: "snappy", precision: 0.0008, onUpdate: function (v) { it.style.setProperty("--s", v.toFixed(4)); } }),
          b: new Spring({ value: 0, config: "bouncy", precision: 0.05, onUpdate: function (v) { icon.style.translate = vertical ? v.toFixed(2) + "px 0" : "0 " + v.toFixed(2) + "px"; } }),
        };
      });
      function around(p) {
        springs.forEach(function (s) {
          var r = s.it.getBoundingClientRect();
          var c = vertical ? r.top + r.height / 2 : r.left + r.width / 2;
          s.s.set(magnify(p - c, radius, max));
        });
      }
      function reset() { springs.forEach(function (s) { s.s.set(1); }); }
      if (canHover && !reducedMotion()) {
        sc.on(box, "pointermove", function (ev) {
          if (ev.pointerType === "touch") return;
          around(vertical ? ev.clientY : ev.clientX);
        });
        sc.on(box, "pointerleave", reset);
      }
      sc.on(box, "focusin", function (ev) {
        if (reducedMotion()) return;
        var it = ev.target.closest(".glass-dock__item");
        if (!it || !it.matches(":focus-visible")) return;
        var r = it.getBoundingClientRect();
        around(vertical ? r.top + r.height / 2 : r.left + r.width / 2);
      });
      sc.on(box, "focusout", function (ev) { if (!box.contains(ev.relatedTarget)) reset(); });
      sc.on(box, "click", function (ev) {
        var it = ev.target.closest(".glass-dock__item");
        if (!it) return;
        var s = springs.filter(function (x) { return x.it === it; })[0];
        if (s && !reducedMotion()) s.b.set(0, vertical ? 700 : -760);
        it.classList.add("is-running");
      });
      return function () {
        springs.forEach(function (s) { s.s.stop(); s.b.stop(); });
        sc.dispose();
      };
    }

    /* --- Switch: the knob becomes a lens while you drag it ------------- */
    function switchCtl(label) {
      var sc = scope();
      var input = label.querySelector("input");
      var track = label.querySelector(".glass-switch__track");
      var knob = label.querySelector(".glass-switch__knob");
      if (!input || !track || !knob) return;
      var g = glassOf(knob);
      var travel = 0, base = 0, last = 0;
      var off = new Spring({ value: 0, config: "bouncy", precision: 0.05, onUpdate: function (v) { knob.style.translate = v.toFixed(2) + "px 0"; } });
      function lens(on) {
        label.classList.toggle("is-lens", on);
        if (g) g.boost(on ? 0.9 : 0);
      }
      sc.on(track, "pointerdown", function (ev) {
        if (ev.button > 0 || input.disabled) return;
        lens(true);
      });
      sc.on(global, "pointerup", function () { if (label.classList.contains("is-lens") && !label.classList.contains("is-dragging")) lens(false); });
      sc.on(global, "pointercancel", function () { lens(false); });
      sc.add(drag(track, {
        axis: "x",
        threshold: 3,
        filter: function () { return !input.disabled; },
        start: function () {
          travel = track.clientWidth - knob.offsetWidth - 2 * knob.offsetLeft;
          base = input.checked ? travel : 0;
          off.stop();
          label.classList.add("is-dragging");
        },
        move: function (dd) {
          var dir = global.getComputedStyle(label).direction === "rtl" ? -1 : 1;
          last = rubberClamp(base + dd.dx * dir, 0, travel, 24);
          knob.style.translate = ((last - base) * dir).toFixed(2) + "px 0";
        },
        end: function (dd) {
          var dir = global.getComputedStyle(label).direction === "rtl" ? -1 : 1;
          var on = Math.abs(dd.vx) > 300 ? dd.vx * dir > 0 : last > travel / 2;
          var newBase = on ? travel : 0;
          label.classList.add("is-snap"); // no CSS transition while we hand over
          if (on !== input.checked) {
            input.checked = on;
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new Event("change", { bubbles: true }));
          }
          off.jump((last - newBase) * dir);
          knob.getBoundingClientRect();
          label.classList.remove("is-snap", "is-dragging");
          off.set(0);
          lens(false);
          suppressClick(label);
        },
      }));
      return function () { off.stop(); sc.dispose(); };
    }

    /* --- Slider: the thumb turns into a lens; rubber-band at the ends -- */
    function slider(box) {
      var sc = scope();
      var input = box.querySelector("input[type=range]");
      var thumb = box.querySelector(".glass-slider__thumb");
      if (!input) return;
      var g = thumb && glassOf(thumb);
      function sync() {
        var min = num(input.min, 0), max = num(input.max, 100), v = num(input.value, 50);
        box.style.setProperty("--v", ((v - min) / (max - min || 1)).toFixed(4));
      }
      var off = new Spring({ value: 0, config: "bouncy", precision: 0.05, onUpdate: function (v) { if (thumb) thumb.style.translate = v.toFixed(2) + "px 0"; } });
      var dragging = false;
      function lens(on) {
        dragging = on;
        box.classList.toggle("is-lens", on);
        if (g) g.boost(on ? 1 : 0);
        if (!on) off.set(0);
      }
      sc.on(input, "input", sync);
      sc.on(input, "change", sync);
      sc.on(input, "pointerdown", function (ev) { if (ev.button <= 0) lens(true); });
      sc.on(input, "pointermove", function (ev) {
        if (!dragging || !thumb) return;
        var r = box.getBoundingClientRect();
        var over = ev.clientX < r.left ? ev.clientX - r.left : ev.clientX > r.right ? ev.clientX - r.right : 0;
        off.jump(rubberband(over, r.width * 0.5, 0.45));
      });
      sc.on(global, "pointerup", function () { if (dragging) lens(false); });
      sc.on(global, "pointercancel", function () { if (dragging) lens(false); });
      sync();
      return function () { off.stop(); sc.dispose(); };
    }

    /* --- Search: icon button morphs into a field ----------------------- */
    function search(box) {
      var sc = scope();
      var toggle = box.querySelector(".glass-search__toggle");
      var field = box.querySelector(".glass-search__field");
      var input = field && field.querySelector("input");
      if (!toggle || !field || !input) return;
      var clear = field.querySelector(".glass-search__clear");
      function open() {
        if (box.classList.contains("is-open")) return;
        box.classList.add("is-open");
        field.hidden = false;
        toggle.setAttribute("aria-expanded", "true");
        var g = glassOf(field);
        if (g) g.refresh();
        morph(toggle, field);
        input.focus({ preventScroll: true });
        emit(box, "amo:search-open", {});
      }
      function close(refocus) {
        if (!box.classList.contains("is-open")) return;
        box.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
        morph(toggle, field, { reverse: true }).then(function () {
          if (!box.classList.contains("is-open")) field.hidden = true;
          toggle.style.opacity = "";
        });
        if (refocus) toggle.focus({ preventScroll: true });
      }
      sc.on(toggle, "click", open);
      sc.on(input, "keydown", function (ev) {
        if (ev.key === "Escape") {
          ev.stopPropagation();
          input.value = "";
          close(true);
        }
      });
      sc.on(box, "focusout", function (ev) {
        if (!box.contains(ev.relatedTarget) && !input.value) close(false);
      });
      if (clear) sc.on(clear, "click", function () { input.value = ""; input.focus(); });
      return sc.dispose;
    }

    /* --- Stepper ------------------------------------------------------- */
    function stepper(box) {
      var sc = scope();
      var out = box.querySelector(".glass-stepper__value");
      var dec = box.querySelector("[data-glass-step='-1']");
      var inc = box.querySelector("[data-glass-step='1']");
      var min = num(box.getAttribute("data-min"), -Infinity), max = num(box.getAttribute("data-max"), Infinity), step = num(box.getAttribute("data-step"), 1);
      var value = num(out && out.textContent, 0);
      var bump = new Spring({ value: 0, config: "bouncy", precision: 0.05, onUpdate: function (v) { if (out) out.style.translate = "0 " + v.toFixed(2) + "px"; } });
      function set(v, dir) {
        v = clamp(v, min, max);
        if (v === value) {
          bump.set(0, dir * -220); // nudge at the limit
          return;
        }
        value = v;
        if (out) out.textContent = String(Math.round(v * 1000) / 1000);
        if (dec) dec.disabled = v <= min;
        if (inc) inc.disabled = v >= max;
        bump.jump(dir * -9);
        bump.set(0);
        emit(box, "change", { value: v });
      }
      if (dec) sc.on(dec, "click", function () { set(value - step, -1); });
      if (inc) sc.on(inc, "click", function () { set(value + step, 1); });
      sc.on(box, "keydown", function (ev) {
        var k = ev.key;
        if (k === "ArrowUp" || k === "ArrowRight") set(value + step, 1);
        else if (k === "ArrowDown" || k === "ArrowLeft") set(value - step, -1);
        else if (k === "Home" && isFinite(min)) set(min, -1);
        else if (k === "End" && isFinite(max)) set(max, 1);
        else return;
        ev.preventDefault();
      });
      if (dec) dec.disabled = value <= min;
      if (inc) inc.disabled = value >= max;
      return function () { bump.stop(); sc.dispose(); };
    }

    /* --- Chips: toggle chips and removable tags ------------------------ */
    function chip(el) {
      var sc = scope();
      if (el.tagName === "BUTTON" && el.hasAttribute("aria-pressed")) {
        sc.on(el, "click", function () {
          el.setAttribute("aria-pressed", el.getAttribute("aria-pressed") === "true" ? "false" : "true");
        });
      }
      var rm = el.querySelector(".glass-chip__remove");
      if (rm) {
        sc.on(rm, "click", function () {
          var next = el.nextElementSibling || el.previousElementSibling;
          var focusNext = next && (next.querySelector(".glass-chip__remove, button") || next);
          emit(el, "amo:remove", {});
          var done = function () {
            el.remove();
            if (focusNext && focusNext.focus) focusNext.focus();
          };
          if (reducedMotion() || !el.animate) return done();
          var w = el.offsetWidth;
          el.animate(
            [{ opacity: 1, transform: "scale(1)", width: w + "px" }, { opacity: 0, transform: "scale(.6)", width: "0px", marginInline: "0px", paddingInline: "0px" }],
            { duration: 280, easing: "cubic-bezier(.3,1.4,.6,1)" }
          ).onfinish = done;
        });
      }
      return sc.dispose;
    }

    /* --- Card tilt: rotates toward the pointer, the light follows ------ */
    function tilt(card) {
      var sc = scope();
      if (!mq("(hover: hover) and (pointer: fine)")) return;
      var g = glassOf(card);
      var m = motion({ rx: 0, ry: 0 }, "smooth", function (v) {
        card.style.transform = "perspective(900px) rotateX(" + v.rx.toFixed(3) + "deg) rotateY(" + v.ry.toFixed(3) + "deg)";
        card.style.setProperty("--glass-tilt-x", (v.ry / 8).toFixed(3));
        card.style.setProperty("--glass-tilt-y", (v.rx / -8).toFixed(3));
      }, function () {
        if (!m.target("rx") && !m.target("ry")) card.style.transform = "";
      });
      var max = num(card.getAttribute("data-glass-tilt"), 8) || 8;
      sc.on(card, "pointermove", function (ev) {
        if (reducedMotion() || ev.pointerType === "touch") return;
        var r = card.getBoundingClientRect();
        var x = (ev.clientX - r.left) / r.width, y = (ev.clientY - r.top) / r.height;
        m.set("rx", (0.5 - y) * max).set("ry", (x - 0.5) * max);
        if (g) {
          g.lightOverride = { x: x * 100, y: y * 100 };
          lightMgr.wake();
        }
      });
      sc.on(card, "pointerleave", function () {
        m.set("rx", 0).set("ry", 0);
        if (g) { g.lightOverride = null; lightMgr.wake(); }
      });
      return function () { m.stop(); sc.dispose(); };
    }

    /* --- Bottom sheet: detents, rubber-banding, background scale-back -- */
    var controllers = typeof WeakMap !== "undefined" ? new WeakMap() : null;

    function sheet(dlg) {
      var sc = scope();
      var detents = (dlg.getAttribute("data-glass-detents") || "0.25 0.5 0.9").split(/[\s,]+/).map(parseFloat).filter(function (n) { return n > 0 && n <= 1; }).sort();
      var start = num(dlg.getAttribute("data-glass-detent"), detents[Math.min(1, detents.length - 1)]);
      var handle = dlg.querySelector(".glass-sheet__handle");
      var bgSel = dlg.getAttribute("data-glass-sheet-bg");
      var opener = null, H = 0, VH = 0, index = 0, closing = false;
      function bg() { return bgSel ? doc.querySelector(bgSel) : doc.querySelector("[data-glass-sheet-bg]"); }
      function posOf(d) { return H - d * VH; }
      var y = new Spring({ value: 0, config: "snappy", precision: 0.1, onUpdate: render });
      function render(v) {
        dlg.style.transform = "translate3d(0," + v.toFixed(2) + "px,0)";
        var shown = clamp((H - v) / VH, 0, 1);
        var k = clamp(shown / (detents[detents.length - 1] || 1), 0, 1);
        dlg.style.setProperty("--glass-sheet-shown", shown.toFixed(3));
        var b = bg();
        if (b && !reducedMotion()) {
          var big = clamp((shown - 0.55) / 0.35, 0, 1);
          b.style.transform = big ? "scale(" + (1 - 0.06 * big).toFixed(4) + ")" : "";
          b.style.borderRadius = big ? (14 * big).toFixed(1) + "px" : "";
          b.style.transformOrigin = "50% 0";
        }
        dlg.style.setProperty("--glass-sheet-dim", k.toFixed(3));
      }
      function measure() {
        VH = global.innerHeight;
        H = dlg.offsetHeight || VH * detents[detents.length - 1];
      }
      function label() {
        if (handle) handle.setAttribute("aria-valuenow", String(Math.round(detents[index] * 100)));
        if (handle) handle.setAttribute("aria-valuetext", Math.round(detents[index] * 100) + "% of the screen");
      }
      function go(i, v) {
        index = clamp(i, 0, detents.length - 1);
        y.set(posOf(detents[index]), v);
        label();
        var body = dlg.querySelector(".glass-sheet__body");
        if (body) body.style.maxHeight = Math.max(80, detents[index] * VH - (body.offsetTop || 0)) + "px";
        emit(dlg, "amo:detent", { detent: detents[index], index: index });
      }
      function open(i) {
        if (dlg.open) return go(i == null ? index : i);
        opener = doc.activeElement;
        closing = false;
        if (dlg.showModal) dlg.showModal();
        else dlg.setAttribute("open", "");
        measure();
        y.jump(H + 24);
        var g = glassOf(dlg);
        if (g) g.refresh();
        var want = i != null ? i : detents.indexOf(start) >= 0 ? detents.indexOf(start) : 0;
        go(want);
        (handle || dlg).focus({ preventScroll: true });
      }
      function close() {
        if (!dlg.open || closing) return;
        closing = true;
        y.onRest = function () {
          if (!closing) return;
          y.onRest = null;
          closing = false;
          if (dlg.close) dlg.close();
          else dlg.removeAttribute("open");
          var b = bg();
          if (b) { b.style.transform = ""; b.style.borderRadius = ""; }
          if (opener && opener.focus) opener.focus({ preventScroll: true });
        };
        y.set(H + 24);
      }
      var startY = 0;
      sc.add(drag(dlg, {
        axis: "y",
        threshold: 4,
        filter: function (ev) {
          return !!ev.target.closest(".glass-sheet__handle, .glass-sheet__grab, .glass-sheet__header");
        },
        start: function () { startY = y.value; y.stop(); },
        move: function (dd) {
          var top = posOf(detents[detents.length - 1]);
          y.jump(rubberClamp(startY + dd.dy, top, H + 40, VH * 0.5));
        },
        end: function (dd) {
          var points = detents.map(posOf);
          var dismiss = !dlg.hasAttribute("data-glass-no-dismiss");
          if (dismiss) points.push(H + 24);
          var target = snapTo(y.value, dd.vy, points, 0.995);
          if (target === H + 24) return close();
          go(points.indexOf(target), dd.vy);
        },
      }));
      if (handle) {
        handle.setAttribute("role", "slider");
        handle.setAttribute("aria-valuemin", String(Math.round(detents[0] * 100)));
        handle.setAttribute("aria-valuemax", String(Math.round(detents[detents.length - 1] * 100)));
        if (!handle.hasAttribute("aria-label")) handle.setAttribute("aria-label", "Sheet height");
        sc.on(handle, "keydown", function (ev) {
          if (ev.key === "ArrowUp" || ev.key === "ArrowRight") go(index + 1);
          else if (ev.key === "ArrowDown" || ev.key === "ArrowLeft") go(index - 1);
          else if (ev.key === "Home") go(0);
          else if (ev.key === "End") go(detents.length - 1);
          else if (ev.key === "Enter" || ev.key === " ") go(index === detents.length - 1 ? 0 : detents.length - 1);
          else return;
          ev.preventDefault();
        });
      }
      sc.on(dlg, "cancel", function (ev) { ev.preventDefault(); close(); });
      sc.on(dlg, "click", function (ev) {
        if (ev.target === dlg) {
          var r = dlg.getBoundingClientRect();
          if (ev.clientY < r.top + (H - (H - y.value))) close();
        }
      });
      sc.on(global, "resize", function () {
        if (!dlg.open) return;
        measure();
        y.jump(posOf(detents[index]));
      });
      var ctl = { open: open, close: close, detent: function (i) { go(i); } };
      if (controllers) controllers.set(dlg, ctl);
      return function () { y.stop(); sc.dispose(); if (controllers) controllers.delete(dlg); };
    }

    /* --- Modal and alert dialogs: spring in, Esc / buttons close ------- */
    function modal(dlg) {
      var sc = scope();
      var opener = null;
      function open() {
        if (dlg.open) return;
        opener = doc.activeElement;
        dlg.classList.remove("is-closing");
        if (dlg.showModal) dlg.showModal();
        else dlg.setAttribute("open", "");
        var g = glassOf(dlg);
        if (g) g.refresh();
        if (opener && opener.getBoundingClientRect && dlg.hasAttribute("data-glass-morph")) morph(opener, dlg).then(function () { opener.style.opacity = ""; });
      }
      function close(value) {
        if (!dlg.open || dlg.classList.contains("is-closing")) return;
        dlg.classList.add("is-closing");
        setTimeout(function () {
          dlg.classList.remove("is-closing");
          if (dlg.close) dlg.close(value);
          else dlg.removeAttribute("open");
          if (opener && opener.focus) opener.focus({ preventScroll: true });
        }, reducedMotion() ? 0 : 180);
      }
      sc.on(dlg, "cancel", function (ev) {
        ev.preventDefault();
        if (!dlg.classList.contains("glass-alert") || dlg.hasAttribute("data-glass-esc")) close("cancel");
      });
      sc.on(dlg, "click", function (ev) {
        if (ev.target === dlg && dlg.hasAttribute("data-glass-dismiss")) close("dismiss");
      });
      var ctl = { open: open, close: close };
      if (controllers) controllers.set(dlg, ctl);
      return function () { sc.dispose(); if (controllers) controllers.delete(dlg); };
    }

    /* --- Menus and context menus: morph out of the trigger ------------- */
    function menuCtl(menu) {
      if (menu._amoMenu) return menu._amoMenu;
      if (menu.parentNode !== doc.body) doc.body.appendChild(menu); // escape transformed / glass ancestors
      menu.setAttribute("role", menu.getAttribute("role") || "menu");
      menu.tabIndex = -1;
      var trigger = null, from = null, openNow = false;
      function items() {
        return qsa(menu, "[role=menuitem], [role=menuitemcheckbox], [role=menuitemradio]").filter(function (i) { return !i.disabled && i.getAttribute("aria-disabled") !== "true"; });
      }
      function place(anchor) {
        var mw = menu.offsetWidth, mh = menu.offsetHeight, vw = global.innerWidth, vh = global.innerHeight, pad = 8;
        var x = anchor.left, yy = anchor.top + anchor.height + 6;
        if (anchor.point) { x = anchor.left; yy = anchor.top; }
        if (x + mw > vw - pad) x = Math.max(pad, (anchor.point ? anchor.left : anchor.left + anchor.width) - mw);
        if (yy + mh > vh - pad) yy = Math.max(pad, (anchor.point ? anchor.top : anchor.top - 6) - mh);
        menu.style.left = Math.max(pad, x) + "px";
        menu.style.top = yy + "px";
      }
      function onDoc(ev) {
        if (!menu.contains(ev.target) && (!trigger || !trigger.contains(ev.target))) close(false);
      }
      function open(anchorEl, point) {
        if (openNow) return;
        openNow = true;
        trigger = anchorEl || null;
        menu.hidden = false;
        var anchor;
        if (point) anchor = { left: point.x, top: point.y, width: 0, height: 0, point: true };
        else {
          var r = trigger.getBoundingClientRect();
          anchor = { left: r.left, top: r.top, width: r.width, height: r.height };
        }
        place(anchor);
        from = point ? { left: point.x - 10, top: point.y - 10, width: 20, height: 20, radius: 10 } : rectOf(trigger);
        if (trigger) trigger.setAttribute("aria-expanded", "true");
        var g = glassOf(menu);
        if (g) g.refresh();
        morph(from, menu); // the trigger becomes the menu; it reappears when the menu folds back
        var list = items();
        (list[0] || menu).focus({ preventScroll: true });
        doc.addEventListener("pointerdown", onDoc, true);
        emit(menu, "amo:open", {});
      }
      function close(refocus) {
        if (!openNow) return;
        openNow = false;
        doc.removeEventListener("pointerdown", onDoc, true);
        if (trigger) trigger.setAttribute("aria-expanded", "false");
        var t = trigger;
        if (reducedMotion()) {
          menu.hidden = true;
        } else {
          var to = t && t.getBoundingClientRect && t.offsetParent ? t : from;
          morph(to, menu, { reverse: true }).then(function () {
            if (!openNow) menu.hidden = true;
            if (t) t.style.opacity = "";
          });
        }
        if (refocus && t && t.focus) t.focus({ preventScroll: true });
        emit(menu, "amo:close", {});
      }
      menu.addEventListener("keydown", function (ev) {
        var list = items(), at = list.indexOf(doc.activeElement), next = null;
        if (ev.key === "ArrowDown") next = list[(at + 1) % list.length];
        else if (ev.key === "ArrowUp") next = list[(at - 1 + list.length) % list.length];
        else if (ev.key === "Home") next = list[0];
        else if (ev.key === "End") next = list[list.length - 1];
        else if (ev.key === "Escape") { ev.preventDefault(); close(true); return; }
        else if (ev.key === "Tab") { close(false); return; }
        else if (ev.key.length === 1 && /\S/.test(ev.key)) {
          next = list.filter(function (i) { return i.textContent.trim().toLowerCase().indexOf(ev.key.toLowerCase()) === 0; })[0];
        }
        if (next) { ev.preventDefault(); next.focus(); }
      });
      menu.addEventListener("click", function (ev) {
        var it = ev.target.closest("[role^=menuitem]");
        if (!it || it.disabled) return;
        if (it.getAttribute("role") === "menuitemcheckbox") it.setAttribute("aria-checked", it.getAttribute("aria-checked") === "true" ? "false" : "true");
        emit(menu, "amo:select", { item: it });
        if (!it.hasAttribute("data-glass-keep-open")) close(true);
      });
      menu._amoMenu = { open: open, close: close, isOpen: function () { return openNow; } };
      return menu._amoMenu;
    }

    function menuTrigger(btn) {
      var sc = scope();
      var menu = doc.getElementById(btn.getAttribute("data-glass-menu") || btn.getAttribute("aria-controls"));
      if (!menu) return;
      var ctl = menuCtl(menu);
      btn.setAttribute("aria-haspopup", "menu");
      btn.setAttribute("aria-expanded", "false");
      if (!btn.getAttribute("aria-controls")) btn.setAttribute("aria-controls", menu.id);
      sc.on(btn, "click", function () { if (ctl.isOpen()) ctl.close(true); else ctl.open(btn); });
      sc.on(btn, "keydown", function (ev) {
        if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
          ev.preventDefault();
          ctl.open(btn);
          if (ev.key === "ArrowUp") {
            var l = qsa(menu, "[role^=menuitem]");
            if (l.length) l[l.length - 1].focus();
          }
        }
      });
      return sc.dispose;
    }

    function contextMenu(region) {
      var sc = scope();
      var menu = doc.getElementById(region.getAttribute("data-glass-contextmenu"));
      if (!menu) return;
      var ctl = menuCtl(menu);
      var timer = 0, sx = 0, sy = 0;
      sc.on(region, "contextmenu", function (ev) {
        ev.preventDefault();
        if (ctl.isOpen()) ctl.close(false);
        var x = ev.clientX, y = ev.clientY;
        if (!x && !y) {
          var r = region.getBoundingClientRect();
          x = r.left + r.width / 2;
          y = r.top + r.height / 2;
        }
        setTimeout(function () { ctl.open(region, { x: x, y: y }); }, 0);
      });
      // Long-press for browsers that do not fire contextmenu on touch (iOS Safari).
      sc.on(region, "pointerdown", function (ev) {
        if (ev.pointerType !== "touch") return;
        sx = ev.clientX;
        sy = ev.clientY;
        clearTimeout(timer);
        timer = setTimeout(function () { if (!ctl.isOpen()) ctl.open(region, { x: sx, y: sy }); }, 520);
      });
      sc.on(region, "pointermove", function (ev) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 8) clearTimeout(timer); });
      sc.on(region, "pointerup", function () { clearTimeout(timer); });
      sc.on(region, "pointercancel", function () { clearTimeout(timer); });
      sc.on(region, "keydown", function (ev) {
        if (ev.key === "ContextMenu" || (ev.shiftKey && ev.key === "F10")) {
          ev.preventDefault();
          var r = region.getBoundingClientRect();
          ctl.open(region, { x: r.left + 24, y: r.top + 24 });
        }
      });
      if (!region.hasAttribute("tabindex") && !/^(A|BUTTON|INPUT|TEXTAREA|SELECT)$/.test(region.tagName)) region.tabIndex = 0;
      return function () { clearTimeout(timer); sc.dispose(); };
    }

    /* --- Tooltip ------------------------------------------------------- */
    function tooltip(el) {
      var sc = scope();
      var tip = doc.createElement("div");
      tip.className = "glass-tooltip amo-glass gl-thick";
      tip.id = uid("glass-tip");
      tip.setAttribute("role", "tooltip");
      tip.textContent = el.getAttribute("data-glass-tip");
      tip.hidden = true;
      doc.body.appendChild(tip);
      var described = (el.getAttribute("aria-describedby") || "").split(" ").filter(Boolean);
      described.push(tip.id);
      el.setAttribute("aria-describedby", described.join(" "));
      var timer = 0;
      function show(delay) {
        clearTimeout(timer);
        timer = setTimeout(function () {
          tip.textContent = el.getAttribute("data-glass-tip");
          tip.hidden = false;
          var r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
          var below = r.top - th - 10 < 8;
          var x = clamp(r.left + r.width / 2 - tw / 2, 8, global.innerWidth - tw - 8);
          tip.style.left = x + "px";
          tip.style.top = (below ? r.bottom + 10 : r.top - th - 10) + "px";
          tip.style.transformOrigin = r.left + r.width / 2 - x + "px " + (below ? "0" : "100%");
          tip.setAttribute("data-side", below ? "bottom" : "top");
          if (!create(tip).visible) create(tip).refresh();
          raf(function () { tip.classList.add("is-open"); });
        }, delay);
      }
      function hide() {
        clearTimeout(timer);
        tip.classList.remove("is-open");
        timer = setTimeout(function () { tip.hidden = true; }, 160);
      }
      sc.on(el, "pointerenter", function (ev) { if (ev.pointerType !== "touch") show(380); });
      sc.on(el, "pointerleave", hide);
      sc.on(el, "focus", function () { if (el.matches(":focus-visible")) show(0); });
      sc.on(el, "blur", hide);
      sc.on(el, "keydown", function (ev) { if (ev.key === "Escape") hide(); });
      sc.add(function () {
        var g = glassOf(tip);
        if (g) g.destroy();
        tip.remove();
      });
      return sc.dispose;
    }

    /* --- Merge: droplets that fuse when they come close (goo) ---------- */
    function merge(box) {
      var sc = scope();
      var items = function () { return kids(box, ".amo-glass, [data-glass-merge-item]"); };
      defs();
      var fill = doc.createElement("div"), rim = doc.createElement("div");
      fill.className = "glass-merge__fill";
      rim.className = "glass-merge__rim";
      fill.setAttribute("aria-hidden", "true");
      rim.setAttribute("aria-hidden", "true");
      box.insertBefore(fill, box.firstChild);
      box.appendChild(rim); // above the items, so the rim itself is not refracted
      var blobs = [];
      function build() {
        fill.textContent = "";
        rim.textContent = "";
        blobs = items().map(function (it) {
          var a = doc.createElement("span"), b = doc.createElement("span");
          fill.appendChild(a);
          rim.appendChild(b);
          return { it: it, a: a, b: b };
        });
      }
      function sync() {
        var br = box.getBoundingClientRect();
        blobs.forEach(function (bl) {
          var r = bl.it.getBoundingClientRect();
          var rad = global.getComputedStyle(bl.it).borderTopLeftRadius;
          var css = "left:" + (r.left - br.left).toFixed(1) + "px;top:" + (r.top - br.top).toFixed(1) + "px;width:" + r.width.toFixed(1) + "px;height:" + r.height.toFixed(1) + "px;border-radius:" + rad;
          bl.a.style.cssText = css;
          bl.b.style.cssText = css;
        });
      }
      build();
      box._amoMergeSync = sync;
      box.classList.add("is-merging");
      sync();
      var stop = null;
      function track() {
        if (stop) stop();
        stop = follow(900, sync);
      }
      sc.on(box, "transitionrun", track);
      sc.on(box, "transitionend", sync);
      sc.add(observeSize(box, sync));
      sc.on(global, "resize", sync);

      // Draggable droplets (the playground): momentum, rubber-band inside the box.
      items().filter(function (it) { return it.hasAttribute("data-glass-drag"); }).forEach(function (it) {
        var pos = motion({ x: 0, y: 0 }, "bouncy", function (v) {
          it.style.transform = "translate(" + v.x.toFixed(2) + "px," + v.y.toFixed(2) + "px)";
          sync();
        });
        var sx0 = 0, sy0 = 0, lim = null;
        sc.add(drag(it, {
          axis: "both",
          threshold: 3,
          start: function () {
            sx0 = pos.get("x");
            sy0 = pos.get("y");
            var br = box.getBoundingClientRect(), r = it.getBoundingClientRect();
            lim = { minX: sx0 - (r.left - br.left), maxX: sx0 + (br.right - r.right), minY: sy0 - (r.top - br.top), maxY: sy0 + (br.bottom - r.bottom) };
            it.classList.add("is-dragging");
          },
          move: function (d) {
            pos.jump("x", rubberClamp(sx0 + d.dx, lim.minX, lim.maxX, 120));
            pos.jump("y", rubberClamp(sy0 + d.dy, lim.minY, lim.maxY, 120));
          },
          end: function (d) {
            it.classList.remove("is-dragging");
            var tx = clamp(pos.get("x") + project(d.vx, 0.994), lim.minX, lim.maxX);
            var ty = clamp(pos.get("y") + project(d.vy, 0.994), lim.minY, lim.maxY);
            pos.set("x", tx, d.vx).set("y", ty, d.vy);
          },
        }));
        sc.add(function () { pos.stop(); });
      });
      return function () {
        if (stop) stop();
        sc.dispose();
        fill.remove();
        rim.remove();
        box.classList.remove("is-merging");
        delete box._amoMergeSync;
      };
    }

    /* --- FAB that tucks its label away on scroll ----------------------- */
    function fabScroll(fab) {
      return onScroll(scrollerOf(fab), function (s) {
        if (s.state === "down") fab.classList.add("is-collapsed");
        else if (s.state === "up" || s.state === "top") fab.classList.remove("is-collapsed");
      });
    }

    /* --- App large title that collapses into the glass bar ------------- */
    function largeTitle(bar) {
      var range = num(bar.getAttribute("data-glass-largetitle"), 64) || 64;
      return onScroll(scrollerOf(bar), function (s) {
        bar.style.setProperty("--glass-collapse", clamp(s.y / range, 0, 1).toFixed(3));
        bar.classList.toggle("is-collapsed", s.y > range * 0.9);
      }, { range: range });
    }

    /* --- Toast / Dynamic-Island-style notification --------------------- */
    var island = null;
    /**
     * Show a toast that grows out of a small pill at the top of the screen.
     * toast({ title, message, icon, duration, action: { label, onClick } }) → { close() }
     */
    function toast(o) {
      o = typeof o === "string" ? { title: o } : o || {};
      if (!island || !island.isConnected) {
        island = doc.createElement("div");
        island.className = "glass-island";
        island.setAttribute("role", "status");
        island.setAttribute("aria-live", "polite");
        doc.body.appendChild(island);
      }
      var t = doc.createElement("div");
      t.className = "glass-toast amo-glass gl-dark";
      var icon = doc.createElement("span");
      icon.className = "glass-toast__icon";
      icon.setAttribute("aria-hidden", "true");
      if (o.icon) icon.innerHTML = o.icon; // trusted markup from the app (an SVG icon)
      var text = doc.createElement("div");
      text.className = "glass-toast__text";
      var title = doc.createElement("strong");
      title.textContent = o.title || "";
      text.appendChild(title);
      if (o.message) {
        var msg = doc.createElement("span");
        msg.textContent = o.message;
        text.appendChild(msg);
      }
      t.appendChild(icon);
      t.appendChild(text);
      if (o.action) {
        var act = doc.createElement("button");
        act.type = "button";
        act.className = "glass-toast__action";
        act.textContent = o.action.label;
        act.addEventListener("click", function () {
          if (o.action.onClick) o.action.onClick();
          close();
        });
        t.appendChild(act);
      }
      island.appendChild(t);
      var g = create(t, { press: false });
      g.visible = true;
      g.refresh();
      var r = t.getBoundingClientRect();
      var pill = { left: r.left + r.width / 2 - 60, top: r.top, width: 120, height: 34, radius: 17 };
      morph(pill, t);
      var timer = 0, closed = false;
      function arm() {
        clearTimeout(timer);
        if (o.duration !== 0) timer = setTimeout(close, o.duration || 3800);
      }
      function close() {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        var rr = t.getBoundingClientRect();
        morph({ left: rr.left + rr.width / 2 - 60, top: rr.top, width: 120, height: 34, radius: 17 }, t, { reverse: true }).then(function () {
          t.classList.add("is-leaving");
          setTimeout(function () { g.destroy(); t.remove(); }, 200);
        });
      }
      t.addEventListener("pointerenter", function () { clearTimeout(timer); });
      t.addEventListener("pointerleave", arm);
      t.addEventListener("focusin", function () { clearTimeout(timer); });
      t.addEventListener("focusout", arm);
      arm();
      return { close: close, element: t };
    }

    /* --- Generic openers: [data-glass-open="id"], [data-glass-close] --- */
    function controllerOf(dlg) {
      return (controllers && controllers.get(dlg)) || null;
    }
    function open(target, arg) {
      var el = typeof target === "string" ? doc.getElementById(target) : target;
      if (!el) return;
      init(el);
      var c = controllerOf(el);
      if (c) c.open(arg);
      else if (el.showModal) el.showModal();
    }
    function close(target, value) {
      var el = typeof target === "string" ? doc.getElementById(target) : target;
      if (!el) return;
      var c = controllerOf(el);
      if (c) c.close(value);
      else if (el.close) el.close(value);
    }
    function delegate(ev) {
      var o = ev.target.closest && ev.target.closest("[data-glass-open]");
      if (o) {
        ev.preventDefault();
        open(o.getAttribute("data-glass-open"));
        return;
      }
      var c = ev.target.closest && ev.target.closest("[data-glass-close]");
      if (c) {
        var dlg = c.closest("dialog, .glass-sheet, .glass-modal, .glass-alert");
        if (dlg) close(dlg, c.getAttribute("data-glass-close") || c.value || "");
      }
    }

    /* ================================================================
       11. INIT / DESTROY
       ================================================================ */

    var COMPONENTS = [
      [".amo-glass", function (el) { var g = create(el); return function () { g.destroy(); }; }],
      [".glass-seg", segmented],
      [".glass-tabbar", tabbar],
      [".glass-header", header],
      [".glass-sidebar", sidebar],
      [".glass-toolbar", toolbar],
      [".glass-dock", dock],
      [".glass-switch", switchCtl],
      [".glass-slider", slider],
      [".glass-search", search],
      [".glass-stepper", stepper],
      [".glass-chip", chip],
      [".glass-card[data-glass-tilt]", tilt],
      [".glass-sheet", sheet],
      [".glass-modal, .glass-alert", modal],
      ["[data-glass-menu]", menuTrigger],
      ["[data-glass-contextmenu]", contextMenu],
      ["[data-glass-tip]", tooltip],
      [".glass-merge", merge],
      ["[data-glass-fab-scroll]", fabScroll],
      ["[data-glass-largetitle]", largeTitle],
    ];
    var mounted = new Map();

    /** Initialise every glass surface and component inside `root` (default: document). Idempotent. */
    function init(root) {
      if (!doc) return;
      root = root || doc;
      COMPONENTS.forEach(function (c) {
        var list = qsa(root, c[0]);
        if (root.matches && root.matches(c[0])) list.unshift(root);
        list.forEach(function (el) {
          var m = mounted.get(el);
          if (!m) mounted.set(el, (m = {}));
          if (m[c[0]]) return;
          m[c[0]] = c[1](el) || function () {};
        });
      });
    }

    /** Undo init() for `root` and everything inside it (frameworks: call on unmount). */
    function destroy(root) {
      root = root || doc;
      mounted.forEach(function (m, el) {
        if (root === el || (root.contains && root.contains(el))) {
          for (var k in m) m[k]();
          mounted.delete(el);
        }
      });
    }

    var mo = null;
    function observeDom() {
      if (mo || !global.MutationObserver) return;
      var t = 0;
      mo = new global.MutationObserver(function () {
        clearTimeout(t);
        t = setTimeout(function () { init(doc); }, 50);
      });
      mo.observe(doc.body, { childList: true, subtree: true });
    }

    function boot() {
      detect();
      var html = doc.documentElement;
      var authored = html.getAttribute("data-glass-tier");
      if (authored && TIERS.indexOf(authored) >= 0) env.authorTier = authored;
      html.classList.add("amo-glass-js");
      var go = function () {
        applyTheme();
        applyTier();
        init(doc);
        doc.addEventListener("click", delegate);
        if (config.observe) observeDom();
        probe();
        ["(prefers-reduced-motion: reduce)", "(prefers-reduced-transparency: reduce)", "(prefers-contrast: more)"].forEach(function (q) {
          var l = global.matchMedia && global.matchMedia(q);
          if (l && l.addEventListener) l.addEventListener("change", function () { refreshAll(); lightMgr.resolve(); });
        });
        doc.addEventListener("visibilitychange", function () { if (!doc.hidden) probe(); });
      };
      if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", go);
      else go();
    }

    var api = {
      version: VERSION,
      create: create,
      createLiquidGlass: create,
      get: glassOf,
      init: init,
      destroy: destroy,
      configure: configure,
      config: function () { return assign({}, config); },
      tier: function () { return env.tier; },
      env: function () { return assign({}, env); },
      refresh: refreshAll,
      requestTilt: function () { return lightMgr.requestTilt(); },
      setLightMode: function (m) { config.light = m; lightMgr.resolve(); },
      Spring: Spring,
      spring: function (o) { return new Spring(o); },
      motion: motion,
      morph: morph,
      drag: drag,
      onScroll: onScroll,
      toast: toast,
      open: open,
      close: close,
      menu: function (el) { return menuCtl(typeof el === "string" ? doc.getElementById(el) : el); },
      sampleContrast: function (el) { var g = glassOf(el); if (g) contrastMgr.sample(g); },
      math: math,
      _filters: filters,
      _boot: boot,
    };
    for (var k in math) if (!(k in api)) api[k] = math[k];
    return api;
  }
);

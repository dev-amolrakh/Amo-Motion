# Liquid Glass

A glass material for the web that bends what is behind it at the rim, catches light, and moves on springs. On top of it sit 25+ components for apps and websites. The code is original: no Apple assets, SF Symbols, SF Pro fonts or Apple source.

- Live docs with a demo for each component: `demo/glass.html`
- App demo (phone): `demo/app-deck.html`
- Website demo: `demo/website-deck.html`

## Install

```html
<link rel="stylesheet" href="src/amo-glass.css" />
<script src="src/amo-glass.js" defer></script>
```

The script boots by itself: it finds every `.amo-glass` element and every component in the page. With a bundler:

```js
import "amo-motion/src/amo-glass.css";
import glass from "amo-motion/src/amo-glass.js"; // the same object as window.Amo.glass
```

Both files are separate from `amo.css` / `amo.js`, so you load only what you use. Nothing in the existing library changed.

## The material

```html
<div class="amo-glass">Plain glass</div>
<div class="amo-glass gl-thick" data-glass-adaptive>Thick, with automatic contrast</div>
```

It is built from four layers:

| Layer | How |
| --- | --- |
| Refraction | An SVG displacement map made at runtime for the element's size and corner radius. It is strongest at the rim, with a quadratic falloff that never folds over, and it is applied with `backdrop-filter: url(#…)` (Chromium). Ultra tier adds chromatic dispersion: three passes split into R, G and B. One filter is shared by each size bucket. |
| Frost and tint | `blur()` + `saturate()` + a tint colour |
| Rim and specular | A gradient rim (mask-composite) facing the light, a specular highlight and a soft caustic. The light follows the pointer, the device tilt (after `requestTilt()` on iOS) or a slow idle drift. |
| Depth | Elevation 0–4 as layered shadows, plus adaptive contrast (`data-glass-adaptive`) |

### CSS variables

| Variable | Default | |
| --- | --- | --- |
| `--amo-glass-blur` | `4px` | Frost (2–8px) |
| `--amo-glass-saturation` | `180%` | 160–200% |
| `--amo-glass-tint` | white / dark | Tint colour |
| `--amo-glass-tint-opacity` | `0.18` | 0–1 |
| `--amo-glass-refraction` | `0.6` | Edge bend, 0–1 |
| `--amo-glass-dispersion` | `0.4` | Colour fringe, 0–1 (ultra) |
| `--amo-glass-rim-opacity` | `0.75` | |
| `--amo-glass-highlight-intensity` | `0.5` | |
| `--amo-glass-radius` | measured | Set it if the radius changes without layout |
| `--amo-glass-elevation` | `2` | 0–4 |
| `--amo-glass-light-x`, `--amo-glass-light-y` | set by JS | Light position in % (set them on the element itself) |

Presets: `.gl-clear`, `.gl-regular`, `.gl-thick`, `.gl-tinted`, `.gl-dark`, or `data-glass-preset` on `<html>` for the whole page.

Attributes: `data-glass-light`, `data-glass-press`, `data-glass-adaptive`, `data-glass-lens` (bends across the whole element, for knobs and thumbs), `data-glass-tier` (ask for less on a subtree), `data-glass-theme="light|dark"` (any ancestor).

### From JavaScript

```js
const g = Amo.createLiquidGlass(el, { preset: "clear", refraction: 0.8, adaptive: true });
g.update({ tintOpacity: 0.3 });
g.destroy();
```

## Components

Each has a demo, an options table and do's and don'ts in `demo/glass.html`. All of them support light and dark themes and sm/md/lg sizes (`.gl-sm`, `.gl-lg`; touch targets stay at 44px or more on coarse pointers), and they work with keyboard and screen readers.

| Family | Components |
| --- | --- |
| Navigation | `glass-header` (droplet nav, compact and hide on scroll, burger → morphing menu), `glass-tabbar` (droplet selection, drag, minimize on scroll, merging search accessory), `glass-dock` (magnify, bounce, labels, `.is-fixed`, `.gl-vertical`), `glass-sidebar`, `glass-toolbar` (roving tabindex), `glass-breadcrumb`, `glass-titlebar` + `glass-largetitle` |
| Controls | `glass-btn` (filled, clear, icon, pill), `glass-fab`, `glass-switch` (lens knob), `glass-slider` (lens thumb), `glass-seg` (droplet with velocity stretch), `glass-search` (morphs out of its button), `glass-stepper`, `glass-check`, `glass-chip` |
| Surfaces | `glass-card` (`data-glass-tilt`, `data-glass-depth`), `glass-panel`, `glass-sheet` (detents, rubber band, fling, background scale), `glass-modal`, `glass-alert`, `glass-menu` (morphs out of its trigger; also a context menu), `glass-tooltip` (`data-glass-tip`), `glass-toast` (`Amo.glass.toast()`, island style), `glass-widget` + `glass-ring` |
| Merge | `.glass-merge`: glass children fuse like droplets when they come close (`data-glass-drag` makes them draggable) |

Controls are built on native elements (radios, checkboxes with `role="switch"`, `input[type=range]`, `<dialog>`), so forms, focus and Escape work as usual.

## Motion

All glass motion runs on springs; none of it uses linear or ease tweens. The springs are interruptible and keep their velocity, and one rAF loop drives them. That loop sleeps when nothing moves.

```js
const s = new Amo.glass.Spring({ value: 0, config: "bouncy", onUpdate: (v) => (el.style.translate = v + "px") });
s.set(200, 1500); // target, initial velocity (px/s)

Amo.glass.morph(button, menu);           // FLIP morph, corner radius kept round under scale
Amo.glass.drag(el, { axis: "x", move, end });
Amo.glass.onScroll(scroller, (s) => …);  // direction, velocity, progress
```

Spring presets: `snappy`, `bouncy`, `smooth`, `squish`, `gentle`, `morph`, or `{ stiffness, damping, mass }`. The CSS gets matching `linear()` easings (`--amo-glass-spring`, `-bouncy`, `-smooth`). Filter attributes are updated only while something animates.

## Tiers and performance

| Tier | What you get | Who gets it automatically |
| --- | --- | --- |
| `ultra` | Refraction + dispersion, live light, merging droplets | Desktop Chromium with 8+ cores and 8 GB or more |
| `high` | Refraction, live light | Other Chromium with 4+ cores, including all phones (Android Chrome, WebView, Capacitor, PWA) |
| `medium` | Frost, tint, rim, static highlight | Safari, Firefox, Save-Data, slower devices |
| `low` | Translucent tinted surface | 2 GB devices, very slow probes, no `backdrop-filter` |

```js
Amo.glass.configure({ tier: "high" }); // or "auto" (default)
```

- **Detection:** feature support, `hardwareConcurrency`, `deviceMemory`, Save-Data, and a 40-frame probe after load, cached for the session.
- **Governor:** while anything animates, real frame times are watched. If they stay under 48 fps for about two seconds, the ambient (drift or tilt) light stops first, then the tier steps down one level. It never goes below medium. You can listen for `amo:glass-degrade` on `<html>`. Turn it off with `configure({ governor: false })`.
- **Cheap when idle:** an IntersectionObserver only gives on-screen elements a filter. Hidden tabs pause everything. Filters are shared per size bucket and dropped when unused. A debounced ResizeObserver rebuilds maps. The light manager reads all positions before it writes any styles.

## Accessibility

- `prefers-reduced-motion`: springs jump, morphs become short fades, and tilt, drift and parallax are off.
- `prefers-reduced-transparency`, `prefers-contrast: more` or `data-glass-transparency="reduced"`: glass becomes a solid surface, and selection droplets turn into a plain fill behind the label.
- `forced-colors`: system colours, with `Highlight` for selections.
- Adaptive contrast samples the backdrop and switches ink so text stays WCAG AA. In the mid-luminance band it also thickens the glass.
- A glass focus ring on everything focusable. Dialogs trap focus and close on Escape (alerts only with `data-glass-esc`). Menus support arrow keys, Home/End and type-ahead.

## React

React is an optional peer dependency; nothing else needs it.

```jsx
import { LiquidGlassProvider, LiquidGlass, GlassMount, useAmoGlass } from "amo-motion/src/react/amo-glass-react.js";

<LiquidGlassProvider tier="auto" theme="auto">
  <LiquidGlass as="button" preset="clear" className="glass-btn gl-pill">Share</LiquidGlass>
  <GlassMount>{/* any component markup from the docs */}</GlassMount>
</LiquidGlassProvider>
```

`useLiquidGlass(ref, options)` and `useSpring(initial, config, onUpdate)` are also exported. It works with server rendering and StrictMode. Types are in `src/amo-glass.d.ts` and `src/react/amo-glass-react.d.ts`.

## Browser support

| Browser | Tier |
| --- | --- |
| Chrome / Edge / Opera / Brave, desktop | ultra |
| Chrome Android, Android WebView, Capacitor, PWA | high (lower if the governor sees jank) |
| Safari macOS / iOS, all iOS browsers | medium (no SVG filters in `backdrop-filter`) |
| Firefox | medium |
| No `backdrop-filter` | low |

## Known limits

- **Inward-only bending:** `backdrop-filter` can only sample inside the element, so the lens bends inward and cannot pull in what lies past its edge.
- **No refraction outside Chromium:** Safari and Firefox do not accept SVG filters in `backdrop-filter`, so they get the medium tier.
- **Nested glass:** a glass element inside another glass element (or inside an ancestor with `opacity` < 1 or `filter`) only "sees" its parent. Menus and toasts are moved to `<body>` for that reason. Dialogs use the top layer.
- **Adaptive contrast is a heuristic:** it samples colours and gradients, and `<img>` pixels from the same origin. For canvas, video or cross-origin images, set `--amo-glass-backdrop: light|dark` yourself.
- **React only:** there is no React Native target, because Amo Motion is a web library.

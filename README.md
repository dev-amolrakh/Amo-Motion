# Amo Motion

> Formerly **amo-hover-library**. Same class names: nothing to change in existing pages.

**Live Demo:** https://amo-hover.vercel.app/

Amo Motion is a CSS-first motion library for polished web micro-interactions. It provides hover effects for **buttons, cards, text, icons, images, navigation links, badges, and list items**, plus interactive **toggle groups, switches and floating docks** (liquid goo thumbs, edge tabs, a dock-to-edge handoff), with a standalone interactive showcase.

> Designed to be copied into real projects: pick an effect, copy its HTML/CSS, and customize the CSS variables.

## Highlights

- 40+ button hover effects
- 12 toggle groups (segmented controls): slide, spring, liquid goo, elastic stretch, underline, ghost ring, glow, gradient, bloom, flip, neon, vertical
- 12 switches: classic, squish, liquid, bounce, day/night, cross-to-check, neon, roll, ripple, line, on/off text, radial fill
- 8 docks: liquid capsule, compact, right-edge tab, dock-to-edge handoff, message stack, magnify, label pop, speed dial
- **Liquid Glass** (new in 2.1): a refracting, light-catching glass material with spring motion and 25+ components for apps and websites (opt-in `amo-glass.css` / `amo-glass.js`)
- Card, text, icon, image, navigation, badge, and list interactions
- CSS-first implementation with minimal JavaScript for pointer-aware effects
- Custom fill/text colors, duration, easing, and radius through CSS variables
- `prefers-reduced-motion` support
- No framework required
- No runtime dependencies
- Interactive demo with copyable CSS and HTML snippets

## Project structure

```text
amo-motion/
├── src/
│   ├── amo.css          # Core animation library
│   ├── amo.js           # Optional helpers: pointer effects, docks, goo filters
│   ├── amo-glass.css    # Liquid Glass material + components (opt-in)
│   ├── amo-glass.js     # Liquid Glass engine: refraction, light, springs, components
│   ├── amo-glass.d.ts   # TypeScript types
│   └── react/           # Optional React wrappers (React is an optional peer)
├── demo/
│   ├── index.html       # Full interactive showcase
│   ├── page.css         # Showcase-only page styles
│   ├── glass.html       # Liquid Glass docs: every component with a live demo
│   ├── app-deck.html    # Liquid Glass phone app demo
│   ├── website-deck.html# Liquid Glass landing page demo
│   └── lib/             # Copies of the glass files for the deployed demo (npm run demo:sync)
├── docs/                # Documentation (LIQUID-GLASS.md, EFFECTS.md, CUSTOMIZATION.md)
├── test/                # node --test unit tests (spring, morph and glass math)
├── CHANGELOG.md
├── CODE_OF_CONDUCT.md
├── CONTRIBUTING.md
├── LICENSE
├── SECURITY.md
├── package.json
└── README.md
```

## Quick start

### 1. Include the library

```html
<link rel="stylesheet" href="src/amo.css" />
<script src="src/amo.js" defer></script>
```

### 2. Add an effect

```html
<button class="btn fx-slide-lr">
  <span class="btn__label">Hover me</span>
</button>
```

The library is intentionally class-based. The `fx-*` class selects the button effect.

### 3. Customize the look

```css
:root {
  --fill: #8f3a1e;
  --on: #fffdf8;
  --dur: 550ms;
  --radius: 999px;
  --ease: cubic-bezier(0.65, 0.05, 0.25, 1);
  --t: var(--dur) var(--ease);
}
```

The same CSS-variable approach is used across the component families. Some effects also use `--accent`, `--card`, `--line`, `--stage`, and related variables.

## Component families

| Family     | Base class   | Effect prefix | Example         |
| ---------- | ------------ | ------------- | --------------- |
| Buttons    | `.btn`       | `.fx-*`       | `.fx-radial`    |
| Cards      | `.cd`        | `.cd-*`       | `.cd-lift`      |
| Text       | `.tx`        | `.tx-*`       | `.tx-highlight` |
| Icons      | `.icon`      | `.ic-*`       | `.ic-spin`      |
| Images     | `.img`       | `.im-*`       | `.im-zoom-in`   |
| Navigation | `.nav-link`  | `.nv-*`       | `.nv-underline` |
| Badges     | `.badge`     | `.bd-*`       | `.bd-glow`      |
| List items | `.list-item` | `.li-*`       | `.li-border`    |
| Toggle groups | `.tg`     | `.tg-*`       | `.tg-liquid`    |
| Switches   | `.switch`    | `.sw-*`       | `.sw-daynight`  |
| Docks      | `.dock`      | `.dk-*`       | `.dk-edge`      |

## Toggle groups

A segmented switch made of radio inputs. The thumb follows the checked input through CSS `:has()`; no script is needed. Up to five options.

```html
<div class="tg tg-spring" role="radiogroup" aria-label="View">
  <span class="tg__thumb" aria-hidden="true"></span>
  <label class="tg__item"><input type="radio" name="view" checked /><span>Grid</span></label>
  <label class="tg__item"><input type="radio" name="view" /><span>List</span></label>
</div>
```

- Buttons work too: use `<button class="tg__item" aria-pressed="true">` and add `data-amo-toggle` to the group (amo.js keeps one pressed and handles the arrow keys).
- Each option can have its own thumb color: `--tint-1` ... `--tint-5` and text colors `--on-1` ... `--on-5` on the group.
- `.tg-liquid` uses an SVG goo filter (`#amo-goo`); `amo.js` adds it to the page by itself, or copy it from the demo's "Copy HTML". Its thumb layer is `<span class="tg__goo"><span class="tg__thumb"></span><span class="tg__drop"></span><span class="tg__drop"></span></span>`.
- `.tg-stretch` needs `amo.js` to know which way the thumb moves; without it, it simply slides.

## Switches

```html
<label class="switch sw-ios">
  <input type="checkbox" role="switch" />
  <span class="switch__track" aria-hidden="true"><span class="switch__thumb"></span></span>
  <span class="switch__label">Notifications</span>
</label>
```

Size with `--sw-w`, `--sw-h` and `--sw-gap`. `.sw-liquid` uses the `#amo-goo-sm` filter (added by `amo.js`).

## Docks

Floating capsules of actions. The two-app dock is a toggle group with the dock skin:

```html
<div class="tg tg-liquid dock dk-capsule is-floating" role="radiogroup" aria-label="Assistant or chat">
  <span class="tg__goo" aria-hidden="true"><span class="tg__thumb"></span><span class="tg__drop"></span><span class="tg__drop"></span></span>
  <label class="tg__item"><input type="radio" name="app" checked /><svg>...</svg><span>JAGO</span></label>
  <label class="tg__item"><input type="radio" name="app" /><svg>...</svg><span>Chat</span><b class="dock__badge">3</b></label>
</div>
```

| Dock | Classes | Notes |
| --- | --- | --- |
| Liquid capsule | `tg tg-liquid dock dk-capsule` | Gooey thumb, color per app, bobbing badge |
| Compact | `tg dock dk-compact` | Icons only; names grow out on hover/focus. Add `data-amo-shrink` to a capsule to switch to compact while the page scrolls down |
| Edge tab | `tg tg-liquid dock dk-edge` | Vertical tab flush with the right edge |
| Handoff | `dk-handoff` with `data-amo-handoff` | Capsule leaves, edge tab slides in beside a `.dock__panel`; buttons with `data-amo-open="0"`/`"1"`, `data-amo-close`, Escape |
| Message stack | `dock dk-stack` + `.dock__card` | Cards fan out on hover/focus |
| Magnify | `dock dk-magnify` + `.dock__btn` | Neighbors grow with the hovered icon |
| Label pop | `dock dk-tips` + `.dock__tip` | Spring tooltips |
| Speed dial | `dock dk-fab` with `data-amo-fab` | `.dock__main` opens it; hover and focus too |

Add `is-floating` to pin a dock to the bottom right of the window (`dk-edge` pins to the right edge).

## Liquid Glass

A glass material that bends the background at its rim, catches light from the pointer or device tilt, and moves on interruptible springs, plus components built from it: header, tab bar, dock, sidebar, toolbar, breadcrumb, buttons, FAB, toggle, slider, segmented control, search, stepper, checkbox, chips, cards, panels, sheets, modals, alerts, menus, tooltips, toasts and widgets.

```html
<link rel="stylesheet" href="src/amo-glass.css" />
<script src="src/amo-glass.js" defer></script>

<button class="glass-btn amo-glass gl-pill">Share</button>
<div class="amo-glass gl-thick" data-glass-adaptive>Any glass surface</div>
```

```js
Amo.createLiquidGlass(el, { preset: "clear", refraction: 0.8 });
Amo.glass.configure({ tier: "auto", theme: "auto", light: "auto" });
Amo.glass.toast({ title: "Saved", message: "3 photos added" });
```

It picks a quality tier per device (ultra / high / medium / low) and steps down by itself if frames drop. It follows reduced motion, reduced transparency, more contrast and forced colours. It is fully separate from `amo.css` / `amo.js`: load it only if you use it. Full guide: [docs/LIQUID-GLASS.md](docs/LIQUID-GLASS.md). Demos: `demo/glass.html`, `demo/app-deck.html`, `demo/website-deck.html`.

## Pointer-aware effects

Most effects are pure CSS. A small set needs pointer coordinates or JavaScript state. `src/amo.js` automatically initializes these when the script is loaded.

Examples include:

- `.fx-ripple`
- `.fx-magnetic`
- `.cd-tilt`
- `.cd-spot`
- `.cd-parallax`
- `.im-parallax`
- `.nv-group`
- `.tx-scramble`
- `.tg-stretch`, `[data-amo-toggle]`, `[data-amo-handoff]`, `[data-amo-fab]`, `[data-amo-shrink]` and the goo filters of `.tg-liquid` / `.sw-liquid`

If you only use CSS-only effects, `amo.js` is optional.

## Reduced motion

Amo Motion respects the user's motion preference with `@media (prefers-reduced-motion: reduce)` rules. Keep this behavior intact when adapting individual effects.

## Interactive demo

Open `demo/index.html` directly in a browser, or serve the repository with any static HTTP server.

For example:

```bash
python3 -m http.server 8000
```

Then visit `http://localhost:8000/demo/`.

The demo lets you:

- browse effects by component family
- change colors
- change animation speed
- change corner radius
- switch light/dark presentation
- replay animations
- copy individual CSS and HTML snippets
- copy a ready-made **AI agent prompt** for any component ("Copy prompt"): paste it into Claude Code, Cursor, Copilot or any coding agent and it adds the component with the same motion, with its exact CSS, HTML and script inside
- inspect accessibility and reduced-motion behavior

## Browser support

Amo Motion uses modern CSS features such as custom properties, `:has()` (toggle groups, switches, docks), `color-mix()`, SVG filters, transforms, transitions, animations, `clip-path`, gradients, and 3D transforms. Effects can vary by browser depending on support for individual CSS features.

For production use, test the specific effects you depend on in your browser support matrix.

Liquid Glass refraction needs Chromium (SVG filters in `backdrop-filter`). Safari and Firefox get frosted glass with rim light, and browsers without `backdrop-filter` get a tinted surface. See the tier table in [docs/LIQUID-GLASS.md](docs/LIQUID-GLASS.md).

## Accessibility notes

- Prefer semantic interactive elements (`button`, `a`) rather than clickable `div`s.
- Keep visible focus styles when integrating the components.
- Do not rely on hover animation as the only way to communicate state.
- Preserve `prefers-reduced-motion` behavior.
- Keep sufficient color contrast between `--fill` and `--on`.

## Design philosophy

Amo Motion is intentionally not a JavaScript animation framework. The core motion is expressed with CSS so effects remain easy to inspect, copy, override, and remove.

JavaScript is reserved for interactions that depend on pointer position or dynamic text state.

## Versioning

The project follows semantic-versioning conventions for public releases:

- **MAJOR** - breaking class/API changes
- **MINOR** - new effects or backwards-compatible features
- **PATCH** - bug fixes and documentation improvements

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

See [SECURITY.md](SECURITY.md).

## License

MIT © 2026 Amol Rakh

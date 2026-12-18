# Changelog

All notable changes to Amo Motion are documented here.

## [2.1.0] - 2026-12-19

### Added

- **Liquid Glass** (`src/amo-glass.css`, `src/amo-glass.js`), opt-in and separate from `amo.css` / `amo.js`:
  - A glass material with edge refraction from runtime SVG displacement maps (Chromium), chromatic dispersion, frost and tint, a rim and specular highlight lit by pointer, device tilt or idle drift, elevation and adaptive contrast. Tuned with `--amo-glass-*` variables and the presets `clear`, `regular`, `thick`, `tinted` and `dark`.
  - Spring motion core: closed-form, interruptible, velocity-aware springs, FLIP morphs, rubber-band drag with momentum, press squish, droplet selection with velocity stretch, and merging (goo) droplets.
  - Components: header, tab bar, website dock, sidebar, toolbar, breadcrumb, title bar with a collapsing large title, button, FAB, toggle, slider, segmented control, search bar, stepper, checkbox, chip, card, panel, sheet, modal, alert, menu / context menu, tooltip, toast and widgets.
  - Quality tiers (ultra / high / medium / low) picked from features, hardware, Save-Data and a frame probe. A runtime governor stops the ambient light and then lowers the tier when frames drop.
  - Accessibility: reduced motion, reduced transparency, more contrast and forced colours; focus rings, focus traps and keyboard support throughout.
  - `Amo.createLiquidGlass(el, options)` and `Amo.glass` API; TypeScript types (`src/amo-glass.d.ts`).
  - Optional React wrappers (`src/react/amo-glass-react.js`): `LiquidGlassProvider`, `LiquidGlass`, `GlassMount`, `useLiquidGlass`, `useSpring`, `useAmoGlass`.
- Demos: `demo/glass.html` (docs page per component), `demo/app-deck.html`, `demo/website-deck.html`.
- `docs/LIQUID-GLASS.md`.
- Unit tests for the spring, morph, colour, tier and displacement-map math (`npm test`).

### Changed

- The showcase sidebar links to the Liquid Glass docs.

## [2.0.0] - 2026-12-19

### Changed

- Renamed from `amo-hover-library` to **Amo Motion** (`amo-motion`). Class names are unchanged.

### Added

- Toggle groups (`.tg`, `.tg-*`): 12 segmented controls, CSS-only with radio inputs, including the liquid goo thumb.
- Switches (`.switch`, `.sw-*`): 12 on/off switches on `role="switch"` checkboxes.
- Docks (`.dock`, `.dk-*`): liquid capsule, compact, right-edge tab, dock-to-edge handoff, message stack, magnify, label pop and speed dial.
- `amo.js`: goo filters, stretch direction, button toggle groups, handoff, speed dial and shrink-on-scroll helpers (`Amo.controls`).
- Demo pages for the three new families with Copy CSS / Copy HTML and replay.
- "Copy prompt" on every component: a prompt for an AI coding agent with the component's CSS, HTML, script and instructions to keep its motion.

### Fixed

- Copy HTML for buttons no longer includes the demo's own aria-labelledby ids.

## [1.0.0] - 2026-09-23

### Added

- Initial public release.
- CSS-first hover animation library.
- Button, card, text, icon, image, navigation, badge, and list-item effect families.
- Interactive showcase with effect catalogues and copyable snippets.
- Optional JavaScript helpers for pointer-aware effects.
- Reduced-motion support.

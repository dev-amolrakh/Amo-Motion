# Changelog

All notable changes to Amo Motion are documented here.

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

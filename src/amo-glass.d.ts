/**
 * Amo Motion: Liquid Glass. Type declarations for src/amo-glass.js.
 *
 * In the browser the script attaches `Amo.glass` and `Amo.createLiquidGlass`
 * (and boots itself); under Node / bundlers it exports the same API object.
 */

export type GlassTier = "ultra" | "high" | "medium" | "low";
export type GlassPreset = "clear" | "regular" | "thick" | "tinted" | "dark";
export type GlassLightMode = "auto" | "pointer" | "tilt" | "drift" | "static" | "none";
export type GlassTheme = "auto" | "light" | "dark";

/** Options for one glass element. Numbers map onto the CSS variables in brackets. */
export interface LiquidGlassOptions {
  /** One of the built-in looks (adds the `gl-<preset>` class). */
  preset?: GlassPreset;
  /** Frost in px (`--amo-glass-blur`, 2 to 8 is typical). */
  blur?: number;
  /** Colour boost in % (`--amo-glass-saturation`, 160 to 200). */
  saturation?: number;
  /** Tint colour (`--amo-glass-tint`), any CSS colour. */
  tint?: string;
  /** Tint strength 0..1 (`--amo-glass-tint-opacity`). */
  tintOpacity?: number;
  /** Edge refraction 0..1 (`--amo-glass-refraction`). Chromium high/ultra tiers only. */
  refraction?: number;
  /** Chromatic dispersion 0..1 (`--amo-glass-dispersion`). Ultra tier only. */
  dispersion?: number;
  /** Rim light strength 0..1 (`--amo-glass-rim-opacity`). */
  rimOpacity?: number;
  /** Specular highlight strength 0..1 (`--amo-glass-highlight-intensity`). */
  highlight?: number;
  /** Corner radius in px (`--amo-glass-radius`); the border-radius is measured when omitted. */
  radius?: number;
  /** Shadow depth 0..4 (`--amo-glass-elevation`). */
  elevation?: number;
  /** Light source for this element (default: the page's mode). */
  light?: GlassLightMode;
  /** Initial light position in % of the element. */
  lightX?: number;
  lightY?: number;
  /** Press squish. Default: on for buttons, links, tabs, menu items and switches. */
  press?: boolean;
  /** Sample what is behind and switch ink and tint for contrast (`data-glass-adaptive`). */
  adaptive?: boolean;
  /** Set to false to skip the refraction filter on this element. */
  filter?: boolean;
  /** "lens" bends across the whole element (knobs, thumbs); default bends only the rim. */
  profile?: "rim" | "lens";
  /** Ask for a lower tier for this element (never a higher one than the device gets). */
  tier?: GlassTier;
}

/** A glass element managed by the engine. */
export interface LiquidGlassInstance {
  readonly el: HTMLElement;
  readonly opts: LiquidGlassOptions;
  /** True while the element is on screen (filters are only attached then). */
  readonly visible: boolean;
  /** Merge new options and re-apply. */
  update(options: LiquidGlassOptions): this;
  /** Re-measure and re-attach the refraction filter (call after a size change you made without layout). */
  refresh(): void;
  /** Move the specular highlight (percent of the element). */
  setLight(x: number, y: number): void;
  /** Stop managing the element and remove what the engine added. */
  destroy(): void;
}

export interface GlassConfig {
  /** "auto" picks from the device; any other value forces that tier. */
  tier: "auto" | GlassTier;
  /** Page-wide preset (`data-glass-preset` on <html>), or null. */
  preset: GlassPreset | null;
  light: GlassLightMode;
  theme: GlassTheme;
  tint: string | null;
  /** Measure ~40 frames after load and step down if the device struggles. */
  probe: boolean;
  /** Watch frame times while animating; on sustained jank stop the ambient light, then step the tier down. */
  governor: boolean;
  /** Mount components added to the DOM later (MutationObserver). */
  observe: boolean;
  /** Override the reduced-motion media query (null = follow the OS). */
  reducedMotion: boolean | null;
  /** Override the reduced-transparency media query (null = follow the OS). */
  reducedTransparency: boolean | null;
}

export interface GlassEnv {
  chromium: boolean;
  backdrop: boolean;
  mobile: boolean;
  detected: GlassTier;
  tier: GlassTier;
}

/** Spring physics: either a preset name or explicit constants. */
export type SpringPreset = "snappy" | "bouncy" | "smooth" | "squish" | "gentle" | "morph";
export interface SpringParams {
  stiffness: number;
  damping: number;
  mass?: number;
}
export type SpringConfig = SpringPreset | SpringParams;

export interface SpringOptions {
  value?: number;
  config?: SpringConfig;
  stiffness?: number;
  damping?: number;
  mass?: number;
  /** Rest threshold (default 0.001). */
  precision?: number;
  /** Jump straight to targets (also automatic under reduced motion). */
  instant?: boolean;
  onUpdate?(value: number, velocity: number): void;
  onRest?(value: number): void;
}

/** An interruptible, velocity-aware spring driven by the shared rAF ticker. */
export declare class Spring {
  constructor(options?: SpringOptions);
  value: number;
  target: number;
  velocity: number;
  running: boolean;
  /** Animate to `target`, optionally injecting a velocity in units per second. Keeps current velocity when interrupted. */
  set(target: number, velocity?: number): this;
  /** Jump without animating. */
  jump(value: number): this;
  stop(): this;
}

export interface MotionGroup<K extends string = string> {
  set(key: K, target: number, velocity?: number): this;
  jump(key: K, value: number): this;
  get(key: K): number;
  vel(key: K): number;
  target(key: K): number;
  stop(): void;
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
  radius?: number;
}

export interface DragInfo {
  dx: number;
  dy: number;
  /** Velocity in px/s. */
  vx: number;
  vy: number;
  x: number;
  y: number;
}
export interface DragOptions {
  axis?: "x" | "y";
  /** Movement in px before a drag starts (default 6). */
  threshold?: number;
  filter?(ev: PointerEvent): boolean;
  down?(ev: PointerEvent): void;
  start?(info: DragInfo, ev: PointerEvent): void;
  move?(info: DragInfo, ev: PointerEvent): void;
  end?(info: DragInfo, ev: PointerEvent): void;
  cancel?(): void;
}

export interface ScrollState {
  y: number;
  velocity: number;
  state: "top" | "down" | "up" | null;
  progress: number;
}

export interface ToastOptions {
  title: string;
  message?: string;
  /** Trusted SVG markup for the icon. */
  icon?: string;
  /** ms before it folds away (default 3800; 0 keeps it). */
  duration?: number;
  action?: { label: string; onClick(): void };
}

export interface GlassMath {
  clamp(v: number, a: number, b: number): number;
  mix(a: number, b: number, t: number): number;
  SPRINGS: Record<SpringPreset, SpringParams>;
  /** Closed-form damped spring: position and velocity at time t (s). */
  springAt(cfg: SpringConfig, x0: number, v0: number, t: number): { x: number; v: number };
  dampingRatio(cfg: SpringConfig): number;
  settleTime(cfg: SpringConfig, precision?: number): number;
  /** A CSS `linear()` easing sampled from the spring, with its duration in ms. */
  springEasing(cfg: SpringConfig, points?: number): { easing: string; duration: number };
  /** iOS-style rubber band: how far content moves when dragged `offset` past an edge. */
  rubberband(offset: number, dimension: number, constant?: number): number;
  rubberClamp(value: number, min: number, max: number, dimension: number, constant?: number): number;
  /** Where a fling with `velocity` (px/s) comes to rest, for deceleration `rate` per ms. */
  project(velocity: number, rate?: number): number;
  snapTo(position: number, velocity: number, points: number[], rate?: number): number;
  flip(first: Rect, last: Rect): { x: number; y: number; sx: number; sy: number };
  radiusUnderScale(radius: number, sx: number, sy: number): [number, number];
  morphFrame(first: Rect, last: Rect, rFirst: number, rLast: number, p: number): { x: number; y: number; sx: number; sy: number; rx: number; ry: number };
  /** Squash-and-stretch from velocity: scale along and across the motion. */
  stretch(velocity: number, k?: number, max?: number): { along: number; across: number };
  /** Dock magnification: cosine bell from 1 to `max` within `radius`. */
  magnify(distance: number, radius: number, max: number): number;
  parseColor(css: string): [number, number, number, number] | null;
  luminance(rgb: ArrayLike<number>): number;
  contrast(l1: number, l2: number): number;
  backdropTone(luminance: number): "light" | "dark";
  colorsIn(css: string): Array<[number, number, number, number]>;
  pickTier(signals: { backdrop?: boolean; chromium?: boolean; cores?: number; memory?: number; saveData?: boolean; mobile?: boolean; fps?: number }): GlassTier;
  displacementMap(width: number, height: number, radius: number, bezel?: number): { width: number; height: number; data: Uint8ClampedArray };
  bezelWidth(w: number, h: number, profile?: "rim" | "lens"): number;
  refractionScale(w: number, h: number, refraction: number, profile?: "rim" | "lens"): number;
}

export interface AmoGlass extends GlassMath {
  readonly version: string;
  /** Make `el` Liquid Glass (or update it if it already is). Same as createLiquidGlass. */
  create(el: Element, options?: LiquidGlassOptions): LiquidGlassInstance | null;
  createLiquidGlass(el: Element, options?: LiquidGlassOptions): LiquidGlassInstance | null;
  get(el: Element): LiquidGlassInstance | null;
  /** Mount every glass element and component under `root` (idempotent). */
  init(root?: ParentNode): void;
  /** Unmount everything under `root`. */
  destroy(root?: ParentNode): void;
  configure(options: Partial<GlassConfig>): GlassConfig;
  config(): GlassConfig;
  tier(): GlassTier;
  env(): GlassEnv;
  /** Re-measure every visible glass element. */
  refresh(): void;
  /** Ask for motion-sensor access (needs a user gesture on iOS). Resolves true when tilt light is on. */
  requestTilt(): Promise<boolean>;
  setLightMode(mode: GlassLightMode): void;
  Spring: typeof Spring;
  spring(options?: SpringOptions): Spring;
  /** A group of springs rendered together, e.g. motion({ x: 0, s: 1 }, "snappy", (v) => ...). */
  motion<K extends string>(values: Record<K, number>, config: SpringConfig | Partial<Record<K, SpringConfig>>, onUpdate?: (v: Record<K, number>, vel: Record<K, number>) => void, onRest?: () => void): MotionGroup<K>;
  /** FLIP morph `to` out of `from` (an element or a rect) on a spring; corner radii stay round. */
  morph(from: Element | Rect, to: HTMLElement, options?: { reverse?: boolean; config?: SpringConfig; onFrame?(p: number): void }): Promise<void>;
  /** Pointer drag with velocity tracking. Returns an unbind function. */
  drag(el: Element, options: DragOptions): () => void;
  /** Scroll direction / velocity / progress for the window or a container. Returns an unbind function. */
  onScroll(source: Window | Element | null, fn: (s: ScrollState) => void, options?: { threshold?: number; minVelocity?: number; top?: number; range?: number }): () => void;
  toast(options: ToastOptions | string): { close(): void };
  /** Open a sheet, modal, alert or menu by id or element (sheets take a detent index). */
  open(target: string | Element, arg?: number): void;
  close(target: string | Element, value?: string): void;
  menu(target: string | Element): { open(anchor?: Element, point?: { x: number; y: number }): void; close(refocus?: boolean): void };
  /** Re-sample the backdrop of an adaptive element now. */
  sampleContrast(el: Element): void;
  math: GlassMath;
}

declare const glass: AmoGlass;
export default glass;

/**
 * Events the components dispatch (all bubble):
 * - `amo:select`      tab bar and other tab lists, detail `{ index, item }` (segmented controls fire the radios' own `change`)
 * - `amo:minimize`    tab bar, detail `{ minimized }`
 * - `amo:detent`      sheet, detail `{ index, detent }`
 * - `amo:open` / `amo:close` / `amo:select` menus, detail `{ item }` on select
 * - `amo:search-open` search bar
 * - `amo:remove`      chip remove button
 * - `amo:glass-degrade` on <html>: the governor stopped the ambient light or lowered the tier, detail `{ step, fps }`
 * Listen for `amo:sync` on a control after you change its selection yourself.
 */
declare global {
  interface Window {
    Amo?: { glass: AmoGlass; createLiquidGlass: AmoGlass["createLiquidGlass"]; [key: string]: unknown };
  }
}

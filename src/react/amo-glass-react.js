/**
 * Amo Motion: Liquid Glass for React (optional).
 *
 *   import "amo-motion/src/amo-glass.css";
 *   import { LiquidGlassProvider, LiquidGlass, GlassMount } from "amo-motion/src/react/amo-glass-react.js";
 *
 * Plain ESM with React.createElement (no JSX, no build step). React is an
 * optional peer dependency: nothing else in amo-motion needs it.
 * Safe to import during server rendering: the engine only touches the DOM
 * inside effects.
 */
import { createContext, createElement, forwardRef, useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import glass from "../amo-glass.js";

const useIsoLayoutEffect = typeof document !== "undefined" ? useLayoutEffect : useEffect;
const GlassContext = createContext(glass);

/**
 * Page-wide settings. Mount it once near the root.
 * <LiquidGlassProvider tier="auto" theme="auto" light="auto" observe={false}>
 */
export function LiquidGlassProvider({ children, tier, theme, light, preset, probe, governor, observe, reducedMotion, reducedTransparency }) {
  useIsoLayoutEffect(() => {
    const o = {};
    if (tier !== undefined) o.tier = tier;
    if (theme !== undefined) o.theme = theme;
    if (light !== undefined) o.light = light;
    if (preset !== undefined) o.preset = preset;
    if (probe !== undefined) o.probe = probe;
    if (governor !== undefined) o.governor = governor;
    if (observe !== undefined) o.observe = observe;
    if (reducedMotion !== undefined) o.reducedMotion = reducedMotion;
    if (reducedTransparency !== undefined) o.reducedTransparency = reducedTransparency;
    glass.configure(o);
  }, [tier, theme, light, preset, probe, governor, observe, reducedMotion, reducedTransparency]);
  return createElement(GlassContext.Provider, { value: glass }, children);
}

/** The engine (Amo.glass): springs, morph, toast, open/close, configure. */
export function useAmoGlass() {
  return useContext(GlassContext);
}

function useMergedRef(outer) {
  const inner = useRef(null);
  const set = useMemo(
    () => (node) => {
      inner.current = node;
      if (typeof outer === "function") outer(node);
      else if (outer) outer.current = node;
    },
    [outer]
  );
  return [inner, set];
}

const OPTION_KEYS = ["preset", "blur", "saturation", "tint", "tintOpacity", "refraction", "dispersion", "rimOpacity", "highlight", "radius", "elevation", "light", "lightX", "lightY", "press", "adaptive", "filter", "profile", "tier"];

function pickOptions(props) {
  const opts = {};
  const rest = {};
  for (const k in props) {
    if (OPTION_KEYS.indexOf(k) >= 0) {
      if (props[k] !== undefined) opts[k] = props[k];
    } else rest[k] = props[k];
  }
  return [opts, rest];
}

/**
 * Turn the element behind `ref` into Liquid Glass. Returns a ref to the instance.
 * const ref = useRef(null); useLiquidGlass(ref, { preset: "thick", refraction: 0.8 });
 */
export function useLiquidGlass(ref, options) {
  const inst = useRef(null);
  const key = JSON.stringify(options || {});
  useIsoLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    inst.current = glass.create(el, options || {});
    return () => {
      if (inst.current) inst.current.destroy();
      inst.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref]);
  useEffect(() => {
    if (inst.current && options) inst.current.update(options);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return inst;
}

/**
 * A glass surface. Every LiquidGlassOptions key is a prop; `as` picks the tag.
 * <LiquidGlass as="button" preset="clear" className="glass-btn gl-pill">Share</LiquidGlass>
 */
export const LiquidGlass = forwardRef(function LiquidGlass(props, ref) {
  const [opts, rest] = pickOptions(props);
  const { as = "div", className, children, ...dom } = rest;
  const [inner, setRef] = useMergedRef(ref);
  useLiquidGlass(inner, opts);
  return createElement(as, { ...dom, ref: setRef, className: className ? "amo-glass " + className : "amo-glass" }, children);
});

/**
 * Mounts the glass components (segmented controls, tab bars, sheets, menus...)
 * found in its subtree, and unmounts them when it unmounts. Write the
 * components' markup as in the docs; wrap it in <GlassMount>.
 */
export const GlassMount = forwardRef(function GlassMount({ as = "div", children, ...dom }, ref) {
  const [inner, setRef] = useMergedRef(ref);
  useIsoLayoutEffect(() => {
    const el = inner.current;
    if (!el) return undefined;
    glass.init(el);
    return () => glass.destroy(el);
  }, []);
  return createElement(as, { ...dom, ref: setRef }, children);
});

/** A spring you can drive from React: const x = useSpring(0, "snappy", (v) => el.style.translate = v + "px"). */
export function useSpring(initial, config, onUpdate) {
  const cb = useRef(onUpdate);
  cb.current = onUpdate;
  const spring = useMemo(() => new glass.Spring({ value: initial, config: config || "snappy", onUpdate: (v, vel) => cb.current && cb.current(v, vel) }), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => spring.stop(), [spring]);
  return spring;
}

export { glass };
export default LiquidGlass;

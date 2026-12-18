import type { ComponentPropsWithRef, ElementType, ForwardRefExoticComponent, ReactNode, RefObject } from "react";
import type { AmoGlass, GlassConfig, LiquidGlassInstance, LiquidGlassOptions, Spring, SpringConfig } from "../amo-glass";

export interface LiquidGlassProviderProps extends Partial<GlassConfig> {
  children?: ReactNode;
}
/** Page-wide Liquid Glass settings (tier, theme, light...). Mount once near the root. */
export declare function LiquidGlassProvider(props: LiquidGlassProviderProps): JSX.Element;

/** The engine: springs, morph, toast, open/close, configure. */
export declare function useAmoGlass(): AmoGlass;

/** Turn the element behind `ref` into Liquid Glass; returns a ref to the instance. */
export declare function useLiquidGlass(ref: RefObject<Element>, options?: LiquidGlassOptions): RefObject<LiquidGlassInstance | null>;

export type LiquidGlassProps<T extends ElementType = "div"> = LiquidGlassOptions & { as?: T } & Omit<ComponentPropsWithRef<T>, keyof LiquidGlassOptions | "as">;
/** A glass surface; every LiquidGlassOptions key is a prop and `as` picks the tag. */
export declare const LiquidGlass: <T extends ElementType = "div">(props: LiquidGlassProps<T>) => JSX.Element;

/** Mounts the glass components in its subtree (and unmounts them with it). */
export declare const GlassMount: ForwardRefExoticComponent<{ as?: ElementType; children?: ReactNode } & Record<string, unknown>>;

/** A spring driven by the shared ticker; stopped on unmount. */
export declare function useSpring(initial: number, config?: SpringConfig, onUpdate?: (value: number, velocity: number) => void): Spring;

export declare const glass: AmoGlass;
export default LiquidGlass;

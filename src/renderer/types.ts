import type { CSSProperties, ReactNode } from "react";
import type { NormalizedRow, SplitFlapTiming } from "../timeline";

export type ImperativeIconPlacement = {
  rowIndex?: number;
  cellIndex: number;
  beforeChar?: string;
};

/**
 * Props shared by the imperative (canvas / webgl) renderers. `SplitFlapDisplay`
 * normalizes its public props down to this shape before delegating, so the two
 * backends stay interchangeable.
 */
export type ImperativeRendererProps = {
  rows: NormalizedRow[];
  timing: SplitFlapTiming;
  animate: boolean;
  animationKey: string | number;
  ariaLabel: string;
  className?: string;
  icon?: ReactNode;
  iconPlacement?: ImperativeIconPlacement | null;
  onAnimationComplete?: () => void;
  renderer: "canvas" | "webgl";
  sound: boolean;
  startWhenVisible: boolean;
  style?: CSSProperties;
  visibilityThreshold: number;
};

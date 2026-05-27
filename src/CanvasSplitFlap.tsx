import { useCallback, useEffect, useRef } from "react";
import { ICON_SENTINEL, alphabetWithIcon } from "./utils";
import { type NormalizedRow, sampleCell } from "./timeline";
import {
  type BoardLayout,
  type BoardTheme,
  createCardSprite,
  drawCellVisual,
  layoutBoard,
  resolveBoardTheme,
  visualSignature,
} from "./renderer/scene";
import { rasterizeSvgIcon } from "./renderer/icon";
import { type BoardFrame, useFlapDisplay } from "./renderer/useFlapDisplay";
import type { ImperativeRendererProps } from "./renderer/types";

/**
 * Renders a split-flap board onto a single 2D canvas. One canvas layer replaces
 * the hundreds of independently animated DOM faces, and only the cells whose
 * visual changed are repainted each frame.
 */
export function CanvasSplitFlap(props: ImperativeRendererProps) {
  const {
    rows,
    timing,
    animate,
    animationKey,
    ariaLabel,
    className,
    icon,
    iconPlacement,
    onAnimationComplete,
    renderer,
    sound,
    startWhenVisible,
    style,
    visibilityThreshold,
  } = props;

  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const iconHostRef = useRef<HTMLDivElement>(null);

  const themeRef = useRef<BoardTheme | null>(null);
  const layoutRef = useRef<BoardLayout | null>(null);
  const dprRef = useRef(1);
  const measureSigRef = useRef("");
  const spritesRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const iconImageRef = useRef<HTMLImageElement | null>(null);
  const iconKeyRef = useRef("");
  const signaturesRef = useRef<Map<string, string>>(new Map());

  const hasIcon = Boolean(icon && iconPlacement);
  const iconRowIndex = iconPlacement ? iconPlacement.rowIndex ?? 0 : -1;
  const iconCellIndex = iconPlacement?.cellIndex ?? -1;
  const iconBeforeChar = iconPlacement?.beforeChar ?? "0";

  const getAlphabet = useCallback(
    (rowIndex: number, cellIndex: number, row: NormalizedRow) => {
      if (hasIcon && rowIndex === iconRowIndex && cellIndex === iconCellIndex) {
        return alphabetWithIcon(row.alphabet, iconBeforeChar);
      }
      return row.alphabet;
    },
    [hasIcon, iconRowIndex, iconCellIndex, iconBeforeChar],
  );

  const getSprite = useCallback((char: string, highlighted: boolean) => {
    const theme = themeRef.current!;
    const cache = spritesRef.current;
    // Highlighted cells bake a yellow-themed sprite, cached under a separate key
    // (a control-char prefix that can't collide with a real glyph).
    const key = highlighted ? `\u0000${char}` : char;
    let sprite = cache.get(key);
    if (!sprite) {
      const cardTheme = highlighted
        ? { ...theme, faceBg: theme.highlightBg, faceColor: theme.highlightColor }
        : theme;
      sprite = createCardSprite(char, cardTheme, iconImageRef.current, dprRef.current);
      cache.set(key, sprite);
    }
    return sprite;
  }, []);

  const draw = useCallback((frame: BoardFrame, fullRedraw: boolean) => {
    const canvas = canvasRef.current;
    const theme = themeRef.current;
    const layout = layoutRef.current;
    if (!canvas || !theme || !layout) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = dprRef.current;

    if (fullRedraw) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, layout.width, layout.height);
      signaturesRef.current.clear();
    }

    for (const cell of frame.cells) {
      const rowLayout = layout.rows[cell.rowIndex];
      const rect = rowLayout?.cells[cell.cellIndex];
      if (!rect || rect.hidden) continue;
      const visual = sampleCell(cell.timeline, frame.elapsedMs);
      const key = `${cell.rowIndex}:${cell.cellIndex}`;
      const sig = visualSignature(visual);
      if (!fullRedraw && signaturesRef.current.get(key) === sig) continue;
      signaturesRef.current.set(key, sig);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(rect.x, rect.y, rect.w, rect.h);
      drawCellVisual(ctx, rect, visual, getSprite);
    }
  }, [getSprite]);

  const { redraw } = useFlapDisplay(
    {
      rows,
      timing,
      animate,
      animationKey,
      getAlphabet,
      sound,
      startWhenVisible,
      visibilityThreshold,
      rootRef: wrapperRef,
      onComplete: onAnimationComplete,
    },
    draw,
  );

  const ensureIcon = useCallback(() => {
    const color = themeRef.current?.faceColor ?? "#191919";
    const key = hasIcon ? `on|${color}` : "off";
    if (key === iconKeyRef.current) return;
    iconKeyRef.current = key;
    if (!hasIcon) {
      iconImageRef.current = null;
      spritesRef.current.delete(ICON_SENTINEL);
      redraw(true);
      return;
    }
    const pending = rasterizeSvgIcon(iconHostRef.current, color);
    if (!pending) {
      // The icon node has no SVG to rasterize (e.g. switched to a non-SVG icon).
      // Drop any previously rasterized image and its sprite so the canvas stops
      // drawing a stale icon.
      if (iconImageRef.current) {
        iconImageRef.current = null;
        spritesRef.current.delete(ICON_SENTINEL);
        redraw(true);
      }
      return;
    }
    pending
      .then((img) => {
        iconImageRef.current = img;
        spritesRef.current.delete(ICON_SENTINEL);
        redraw(true);
      })
      .catch(() => {});
  }, [hasIcon, redraw]);

  const applyMeasure = useCallback(() => {
    const wrapper = wrapperRef.current;
    const canvas = canvasRef.current;
    if (!wrapper || !canvas) return false;
    const theme = resolveBoardTheme(wrapper);
    const layout = layoutBoard(rows, theme);
    const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    const sig = [
      dpr,
      theme.fontPx,
      theme.faceBg,
      theme.faceColor,
      theme.highlightBg,
      theme.highlightColor,
      theme.seam,
      theme.border,
      Math.round(layout.width),
      Math.round(layout.height),
      rows.map((row) => row.highlightColumns.join(",")).join(";"),
    ].join("|");
    if (sig === measureSigRef.current) return false;
    measureSigRef.current = sig;

    themeRef.current = theme;
    layoutRef.current = layout;
    dprRef.current = dpr;
    spritesRef.current.clear();

    canvas.style.width = `${layout.width}px`;
    canvas.style.height = `${layout.height}px`;
    canvas.width = Math.max(1, Math.round(layout.width * dpr));
    canvas.height = Math.max(1, Math.round(layout.height * dpr));
    return true;
  }, [rows]);

  // Geometry / theme: re-measure when rows or inline style (e.g. font size) change.
  useEffect(() => {
    if (applyMeasure()) {
      ensureIcon();
      redraw(true);
    }
  }, [applyMeasure, ensureIcon, redraw, style]);

  // Re-rasterize the icon when the icon node or its presence changes.
  useEffect(() => {
    iconKeyRef.current = "";
    ensureIcon();
  }, [icon, ensureIcon]);

  // Container-driven size changes (font scaling via CSS, layout shifts).
  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (applyMeasure()) redraw(true);
    });
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [applyMeasure, redraw]);

  return (
    <div
      ref={wrapperRef}
      aria-label={ariaLabel}
      className={["rsf-display", className].filter(Boolean).join(" ")}
      data-rsf-renderer={renderer}
      role="img"
      style={style}
    >
      <canvas ref={canvasRef} aria-hidden="true" className="rsf-canvas" style={{ display: "block" }} />
      {hasIcon ? (
        <div
          ref={iconHostRef}
          aria-hidden="true"
          style={{ position: "absolute", width: 0, height: 0, overflow: "hidden", visibility: "hidden", pointerEvents: "none" }}
        >
          {icon}
        </div>
      ) : null}
    </div>
  );
}

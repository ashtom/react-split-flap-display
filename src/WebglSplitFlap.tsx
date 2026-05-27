import { useCallback, useEffect, useRef, useState } from "react";
import { ICON_SENTINEL, alphabetWithIcon } from "./utils";
import { type NormalizedRow, sampleCell } from "./timeline";
import {
  type BoardLayout,
  type BoardTheme,
  foldPieces,
  layoutBoard,
  paintCard,
  resolveBoardTheme,
} from "./renderer/scene";
import { rasterizeSvgIcon } from "./renderer/icon";
import { type BoardFrame, useFlapDisplay } from "./renderer/useFlapDisplay";
import type { ImperativeRendererProps } from "./renderer/types";
import { CanvasSplitFlap } from "./CanvasSplitFlap";

function detectWebgl(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const probe = document.createElement("canvas");
    return Boolean(probe.getContext("webgl2") || probe.getContext("webgl"));
  } catch {
    return false;
  }
}

const VERTEX_SHADER = `
attribute vec2 a_pos;
attribute vec2 a_uv;
varying vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `
precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_tex;
void main() {
  gl_FragColor = texture2D(u_tex, v_uv);
}`;

type AtlasEntry = { s0: number; s1: number; vTop: number; vBot: number; vSeam: number };

/** Public entry point: pick WebGL, or fall back to the canvas renderer. */
export function WebglSplitFlap(props: ImperativeRendererProps) {
  const supportedRef = useRef<boolean | null>(null);
  if (supportedRef.current === null) supportedRef.current = detectWebgl();
  if (!supportedRef.current) return <CanvasSplitFlap {...props} />;
  return <WebglBoard {...props} />;
}

function WebglBoard(props: ImperativeRendererProps) {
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

  const glRef = useRef<WebGLRenderingContext | null>(null);
  const programRef = useRef<WebGLProgram | null>(null);
  const bufferRef = useRef<WebGLBuffer | null>(null);
  const posLocRef = useRef(0);
  const uvLocRef = useRef(0);
  const atlasTexRef = useRef<WebGLTexture | null>(null);
  const atlasMapRef = useRef<Map<string, AtlasEntry>>(new Map());
  const vertsRef = useRef<Float32Array>(new Float32Array(0));

  const themeRef = useRef<BoardTheme | null>(null);
  const layoutRef = useRef<BoardLayout | null>(null);
  const dprRef = useRef(1);
  const measureSigRef = useRef("");
  const iconImageRef = useRef<HTMLImageElement | null>(null);
  const iconKeyRef = useRef("");

  const [fallback, setFallback] = useState(false);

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

  const charSet = useCallback(() => {
    const chars = new Set<string>();
    for (const row of rows) for (const char of row.alphabet) chars.add(char);
    if (hasIcon) chars.add(ICON_SENTINEL);
    return [...chars];
  }, [rows, hasIcon]);

  const rebuildAtlas = useCallback(() => {
    const gl = glRef.current;
    const theme = themeRef.current;
    if (!gl || !theme) return;
    const dpr = dprRef.current;
    const chars = charSet();
    // Highlighted cells (e.g. delays) need their own yellow-themed glyph baked
    // into the atlas, keyed under a NUL prefix that can't collide with a glyph.
    const hasHighlight = rows.some((row) => row.highlightColumns.length > 0);
    const highlightTheme = { ...theme, faceBg: theme.highlightBg, faceColor: theme.highlightColor };
    const entries = chars.map((char) => ({ key: char, char, cardTheme: theme }));
    if (hasHighlight) {
      for (const char of chars) entries.push({ key: `\u0000${char}`, char, cardTheme: highlightTheme });
    }

    const sw = Math.max(1, Math.round(theme.cellWidthPx * dpr));
    const sh = Math.max(1, Math.round(theme.cellHeightPx * dpr));
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const cols = Math.max(1, Math.min(entries.length, Math.floor(maxTex / sw) || 1));
    const rowsCount = Math.ceil(entries.length / cols);
    const atlasW = Math.min(maxTex, cols * sw);
    const atlasH = Math.min(maxTex, rowsCount * sh);

    if (cols * sw > maxTex || rowsCount * sh > maxTex) {
      // The glyph atlas would exceed the GPU's MAX_TEXTURE_SIZE, so later cards
      // would land outside it and sample garbage. The 2D canvas renderer has no
      // such limit — fall back rather than draw a corrupt board.
      setFallback(true);
      return;
    }

    const atlas = document.createElement("canvas");
    atlas.width = atlasW;
    atlas.height = atlasH;
    const ctx = atlas.getContext("2d");
    if (!ctx) return;

    const map = new Map<string, AtlasEntry>();
    entries.forEach((entry, index) => {
      const col = index % cols;
      const rowI = Math.floor(index / cols);
      const px = col * sw;
      const py = rowI * sh;
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(dpr, dpr);
      paintCard(ctx, theme.cellWidthPx, theme.cellHeightPx, entry.char, entry.cardTheme, iconImageRef.current);
      ctx.restore();
      // Half-texel inset avoids bleeding from neighboring atlas cells.
      map.set(entry.key, {
        s0: (px + 0.5) / atlasW,
        s1: (px + sw - 0.5) / atlasW,
        vTop: 1 - (py + 0.5) / atlasH,
        vBot: 1 - (py + sh - 0.5) / atlasH,
        vSeam: 1 - (py + sh / 2) / atlasH,
      });
    });
    atlasMapRef.current = map;

    let texture = atlasTexRef.current;
    if (!texture) {
      texture = gl.createTexture();
      atlasTexRef.current = texture;
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }, [charSet, rows]);

  const draw = useCallback((frame: BoardFrame) => {
    const gl = glRef.current;
    const program = programRef.current;
    const theme = themeRef.current;
    const layout = layoutRef.current;
    const texture = atlasTexRef.current;
    const map = atlasMapRef.current;
    const canvas = canvasRef.current;
    if (!gl || !program || !theme || !layout || !texture || !canvas) return;

    const cssW = layout.width || 1;
    const cssH = layout.height || 1;

    // Grow the scratch vertex buffer if needed: up to 4 pieces * 6 verts * 4 floats per cell.
    const maxFloats = frame.cells.length * 4 * 6 * 4;
    if (vertsRef.current.length < maxFloats) vertsRef.current = new Float32Array(maxFloats);
    const verts = vertsRef.current;
    let offset = 0;

    const pushQuad = (
      xLeft: number,
      xRight: number,
      yTop: number,
      yBot: number,
      s0: number,
      s1: number,
      tTop: number,
      tBot: number,
    ) => {
      const clipX = (x: number) => (x / cssW) * 2 - 1;
      const clipY = (y: number) => 1 - (y / cssH) * 2;
      const lx = clipX(xLeft);
      const rx = clipX(xRight);
      const ty = clipY(yTop);
      const by = clipY(yBot);
      // Triangle 1: TL, TR, BL. Triangle 2: BL, TR, BR.
      const data = [
        lx, ty, s0, tTop,
        rx, ty, s1, tTop,
        lx, by, s0, tBot,
        lx, by, s0, tBot,
        rx, ty, s1, tTop,
        rx, by, s1, tBot,
      ];
      verts.set(data, offset);
      offset += data.length;
    };

    const emitPiece = (
      rect: { x: number; y: number; w: number; h: number },
      entry: AtlasEntry,
      portion: "full" | "topHalf",
      scaleY: number,
      pivot: "top" | "center" | "seam",
    ) => {
      const baseTop = rect.y;
      const baseBot = portion === "full" ? rect.y + rect.h : rect.y + rect.h / 2;
      const tBot = portion === "full" ? entry.vBot : entry.vSeam;
      const pivotY = pivot === "top" ? rect.y : rect.y + rect.h / 2;
      const yTop = pivotY + (baseTop - pivotY) * scaleY;
      const yBot = pivotY + (baseBot - pivotY) * scaleY;
      pushQuad(rect.x, rect.x + rect.w, yTop, yBot, entry.s0, entry.s1, entry.vTop, tBot);
    };

    for (const cell of frame.cells) {
      const rowLayout = layout.rows[cell.rowIndex];
      const rect = rowLayout?.cells[cell.cellIndex];
      if (!rect || rect.hidden) continue;
      const atlasKey = (char: string) => (rect.highlight ? `\u0000${char}` : char);
      const visual = sampleCell(cell.timeline, frame.elapsedMs);
      if (!visual.flapping) {
        const entry = map.get(atlasKey(visual.char));
        if (entry) emitPiece(rect, entry, "full", 1, "top");
        continue;
      }
      const fromEntry = map.get(atlasKey(visual.fromChar));
      const toEntry = map.get(atlasKey(visual.toChar));
      for (const piece of foldPieces(visual.progress)) {
        const entry = piece.source === "to" ? toEntry : fromEntry;
        if (entry) emitPiece(rect, entry, piece.portion, piece.scaleY, piece.pivot);
      }
    }

    const vertexCount = offset / 4;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (vertexCount === 0) return;

    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufferRef.current);
    gl.bufferData(gl.ARRAY_BUFFER, verts.subarray(0, offset), gl.DYNAMIC_DRAW);
    const stride = 4 * 4;
    gl.enableVertexAttribArray(posLocRef.current);
    gl.vertexAttribPointer(posLocRef.current, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(uvLocRef.current);
    gl.vertexAttribPointer(uvLocRef.current, 2, gl.FLOAT, false, stride, 2 * 4);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(gl.getUniformLocation(program, "u_tex"), 0);
    gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
  }, []);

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

  // Initialize the GL context, program, and vertex buffer once.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = (canvas.getContext("webgl", { premultipliedAlpha: true, alpha: true })
      || canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) {
      setFallback(true);
      return;
    }

    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };
    const program = gl.createProgram()!;
    const vertexShader = compile(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragmentShader = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    // The shaders are baked into the linked program; flag them for deletion now
    // so the GPU reclaims them once the program goes away (or immediately, here,
    // if linking failed).
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      setFallback(true);
      return;
    }

    glRef.current = gl;
    programRef.current = program;
    bufferRef.current = gl.createBuffer();
    posLocRef.current = gl.getAttribLocation(program, "a_pos");
    uvLocRef.current = gl.getAttribLocation(program, "a_uv");
    measureSigRef.current = "";

    return () => {
      // Release the GPU resources this component created so unmounting (or
      // falling back to canvas) doesn't leak them.
      gl.deleteProgram(program);
      gl.deleteBuffer(bufferRef.current);
      gl.deleteTexture(atlasTexRef.current);
      glRef.current = null;
      programRef.current = null;
      bufferRef.current = null;
      atlasTexRef.current = null;
    };
  }, []);

  const applyMeasure = useCallback(() => {
    const wrapper = wrapperRef.current;
    const canvas = canvasRef.current;
    const gl = glRef.current;
    if (!wrapper || !canvas || !gl) return false;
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
      charSet().join(""),
      rows.map((row) => row.highlightColumns.join(",")).join(";"),
      iconImageRef.current ? "icon" : "noicon",
    ].join("|");
    if (sig === measureSigRef.current) return false;
    measureSigRef.current = sig;

    themeRef.current = theme;
    layoutRef.current = layout;
    dprRef.current = dpr;

    canvas.style.width = `${layout.width}px`;
    canvas.style.height = `${layout.height}px`;
    canvas.width = Math.max(1, Math.round(layout.width * dpr));
    canvas.height = Math.max(1, Math.round(layout.height * dpr));
    rebuildAtlas();
    return true;
  }, [rows, charSet, rebuildAtlas]);

  const ensureIcon = useCallback(() => {
    const color = themeRef.current?.faceColor ?? "#191919";
    const key = hasIcon ? `on|${color}` : "off";
    if (key === iconKeyRef.current) return;
    iconKeyRef.current = key;
    if (!hasIcon) {
      iconImageRef.current = null;
      measureSigRef.current = "";
      if (applyMeasure()) redraw(true);
      return;
    }
    const pending = rasterizeSvgIcon(iconHostRef.current, color);
    if (!pending) {
      // The icon node has no SVG to rasterize (e.g. switched to a non-SVG icon).
      // Drop any previously rasterized image so the atlas stops drawing a stale
      // icon.
      if (iconImageRef.current) {
        iconImageRef.current = null;
        measureSigRef.current = "";
        if (applyMeasure()) redraw(true);
      }
      return;
    }
    pending
      .then((img) => {
        iconImageRef.current = img;
        measureSigRef.current = "";
        applyMeasure();
        redraw(true);
      })
      .catch(() => {});
  }, [hasIcon, applyMeasure, redraw]);

  useEffect(() => {
    if (fallback) return;
    if (applyMeasure()) redraw(true);
    ensureIcon();
  }, [fallback, applyMeasure, ensureIcon, redraw, style]);

  useEffect(() => {
    iconKeyRef.current = "";
    ensureIcon();
  }, [icon, ensureIcon]);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (applyMeasure()) redraw(true);
    });
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [applyMeasure, redraw]);

  if (fallback) return <CanvasSplitFlap {...props} />;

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

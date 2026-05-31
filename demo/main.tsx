import { StrictMode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  DEFAULT_FLAP_SOUND_PARAMS,
  type FlapSoundParams,
  SplitFlapDisplay,
  type SplitFlapRenderer,
  type SplitFlapRowConfig,
  type SplitFlapTextAlign,
  type SplitFlapVerticalAlign,
  primeFlapSound,
  setFlapSoundParams,
} from "../src";
import "../src/styles.css";
import "./styles.css";

type DisplayMode = "number" | "text";
type ThemeMode = "dark" | "light";
type DemoTextAlign = SplitFlapTextAlign;
type DemoVerticalAlign = SplitFlapVerticalAlign;

const REPO_URL = "https://github.com/ashtom/react-split-flap";
const STORAGE_KEY = "react-split-flap-demo:v1";

const TEXT_ALPHABET = new Set(Array.from(" ABCDEFGHIJKLMNOPQRSTUVWXYZ♥0123456789"));
const CELL_WIDTH_EM = 1.067;
const CELL_GAP_EM = 0.25;
const MAX_NUMBER_FONT_SIZE = 80;
const MAX_TEXT_FONT_SIZE = 42.4;

// `dom-batched` stays available on the component; it is just hidden from the demo.
const RENDERERS: Array<{ value: SplitFlapRenderer; label: string }> = [
  { value: "dom", label: "DOM" },
  { value: "dom-fold", label: "DOM fold" },
  { value: "canvas", label: "Canvas" },
  { value: "webgl", label: "WebGL" },
];

const DEFAULT_MESSAGE = "TURN SESSIONS INTO A SEARCHABLE LIBRARY";

// Every field the demo can persist, share, and reset. One source of truth.
type DemoConfig = {
  mode: DisplayMode;
  theme: ThemeMode;
  digitCount: number;
  numberValue: number;
  rowCount: number;
  cellsPerRow: number;
  textAlign: DemoTextAlign;
  verticalAlign: DemoVerticalAlign;
  message: string;
  durationMs: number;
  renderer: SplitFlapRenderer;
  seamLines: 1 | 2;
  iconEnabled: boolean;
  iconRow: number;
  iconCell: number;
  playSound: boolean;
  soundParams: FlapSoundParams;
};

const DEFAULTS: DemoConfig = {
  mode: "text",
  theme: "dark",
  digitCount: 4,
  numberValue: 1234,
  rowCount: 3,
  cellsPerRow: 17,
  textAlign: "center",
  verticalAlign: "top",
  message: DEFAULT_MESSAGE,
  durationMs: 700,
  renderer: "webgl",
  seamLines: 2,
  iconEnabled: true,
  iconRow: 0,
  iconCell: 8,
  playSound: false,
  soundParams: { ...DEFAULT_FLAP_SOUND_PARAMS },
};

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

function cleanDisplayText(value: string) {
  return Array.from(value.toUpperCase())
    .map((char) => TEXT_ALPHABET.has(char) ? char : " ")
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function clipText(value: string, length: number) {
  return Array.from(cleanDisplayText(value)).slice(0, length).join("");
}

function getDisplayWidthUnits(columns: number, gapEm: number) {
  return (columns * CELL_WIDTH_EM) + (Math.max(columns - 1, 0) * gapEm);
}

function wrapText(value: string, rowCount: number, cellsPerRow: number) {
  const rawLines = value.split(/\r?\n/);
  const explicitLines = rawLines.map(cleanDisplayText);

  if (rawLines.length > 1) {
    return Array.from({ length: rowCount }, (_, index) => clipText(explicitLines[index] ?? "", cellsPerRow));
  }

  const words = cleanDisplayText(value).split(" ").filter(Boolean);
  const rows: string[] = [];
  let current = "";

  for (const word of words) {
    const clipped = Array.from(word).slice(0, cellsPerRow).join("");
    const next = current ? `${current} ${clipped}` : clipped;
    if (Array.from(next).length <= cellsPerRow) {
      current = next;
    } else {
      rows.push(current);
      current = clipped;
    }
  }

  if (current || rows.length === 0) rows.push(current);
  return Array.from({ length: rowCount }, (_, index) => clipText(rows[index] ?? "", cellsPerRow));
}

function MarkIcon() {
  return (
    <svg aria-hidden="true" fill="currentColor" viewBox="0 0 32 32">
      <path d="M17.6.22c1.61-.43,3.33-.21,4.77.61l7.47,4.25c.31.18.25.64-.09.73l-16.75,4.49c-1.69.45-2.69,2.19-2.24,3.88l.82,3.06c.45,1.69,2.19,2.69,3.88,2.24l9.57-2.5,4.61,4.74c.89.89,1.39,2.1,1.39,3.36v2.54c0,1.65-1.27,3.03-2.92,3.16l-15.61,1.2c-1.85.14-3.67-.53-4.98-1.85l-5.11-5.14c-.88-.89-1.38-2.09-1.38-3.35v-2.55c0-1.65,1.5-3.08,3-3.08h2l-3.85-3.04c-.6-.43-1.04-1.05-1.23-1.76l-.81-3.03c-.45-1.69.55-3.43,2.24-3.88L17.6.22Z" />
      <path d="M20.02,13.94c0,1.38-1.12,2.5-2.5,2.5s-2.5-1.12-2.5-2.5,1.12-2.5,2.5-2.5,2.5,1.12,2.5,2.5Z" />
      <path d="M28.02,11.94c0,1.38-1.12,2.5-2.5,2.5s-2.5-1.12-2.5-2.5,1.12-2.5,2.5-2.5,2.5,1.12,2.5,2.5Z" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="3" />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
      />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg aria-hidden="true" fill="currentColor" viewBox="0 0 24 24">
      <path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l10.78-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14Z" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" viewBox="0 0 24 24">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

function GithubIcon() {
  return (
    <svg aria-hidden="true" fill="currentColor" viewBox="0 0 16 16">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

function urlParams(): URLSearchParams | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search);
}

function animateFromUrl(): boolean {
  return urlParams()?.get("animate") !== "0";
}

function urlInt(params: URLSearchParams, name: string, fallback: number, min: number, max: number): number {
  const raw = params.get(name);
  const value = raw == null ? NaN : Number.parseInt(raw, 10);
  return Number.isFinite(value) ? Math.min(Math.max(value, min), max) : fallback;
}

function readStoredConfig(): Partial<DemoConfig> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Partial<DemoConfig>) : {};
  } catch {
    return {};
  }
}

// `?fill=1` packs every cell with a deterministic letter so the whole board
// animates — used to profile renderers at a worst-case board such as 12 x 24.
function fillMessage(rowCount: number, cellsPerRow: number): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return Array.from({ length: rowCount }, (_, r) =>
    Array.from({ length: cellsPerRow }, (_, c) => letters[(r * 7 + c * 3) % letters.length]).join(""),
  ).join("\n");
}

// Resolve the starting config: defaults < localStorage < URL params (a shared
// link or a profiling URL always wins over saved state).
function resolveInitialConfig(): DemoConfig {
  const config: DemoConfig = { ...DEFAULTS, ...readStoredConfig() };
  config.soundParams = { ...DEFAULT_FLAP_SOUND_PARAMS, ...config.soundParams };

  const params = urlParams();
  if (params) {
    const mode = params.get("mode");
    if (mode === "text" || mode === "number") config.mode = mode;
    const theme = params.get("theme");
    if (theme === "dark" || theme === "light") config.theme = theme;
    const renderer = params.get("renderer");
    if (renderer && RENDERERS.some((option) => option.value === renderer)) {
      config.renderer = renderer as SplitFlapRenderer;
    }
    const align = params.get("align");
    if (align === "left" || align === "center" || align === "right") config.textAlign = align;
    const valign = params.get("valign");
    if (valign === "top" || valign === "center" || valign === "bottom") config.verticalAlign = valign;
    if (params.get("seam") === "1") config.seamLines = 1;
    if (params.has("rows")) config.rowCount = urlInt(params, "rows", config.rowCount, 1, 60);
    if (params.has("cols")) config.cellsPerRow = urlInt(params, "cols", config.cellsPerRow, 4, 80);
    if (params.has("digits")) config.digitCount = urlInt(params, "digits", config.digitCount, 1, 8);
    if (params.has("value")) config.numberValue = urlInt(params, "value", config.numberValue, 0, 10 ** 8 - 1);
    if (params.has("duration")) config.durationMs = urlInt(params, "duration", config.durationMs, 250, 1400);
    if (params.has("text")) config.message = params.get("text") ?? config.message;
    if (params.get("icon") === "0") config.iconEnabled = false;
    if (params.get("icon") === "1") config.iconEnabled = true;
    if (params.has("iconCell")) config.iconCell = urlInt(params, "iconCell", config.iconCell, 0, 79);
    if (params.has("iconRow")) config.iconRow = urlInt(params, "iconRow", config.iconRow, 0, 59);
    if (params.get("sound") === "1") config.playSound = true;
    if (params.get("fill") === "1") config.message = fillMessage(config.rowCount, config.cellsPerRow);
  }

  return config;
}

function buildShareUrl(config: DemoConfig): string {
  const params = new URLSearchParams();
  params.set("mode", config.mode);
  params.set("theme", config.theme);
  params.set("renderer", config.renderer);
  params.set("seam", String(config.seamLines));
  params.set("duration", String(config.durationMs));
  params.set("icon", config.iconEnabled ? "1" : "0");
  if (config.iconEnabled) {
    params.set("iconCell", String(config.iconCell));
    if (config.mode === "text") params.set("iconRow", String(config.iconRow));
  }
  if (config.playSound) params.set("sound", "1");
  if (config.mode === "number") {
    params.set("value", String(config.numberValue));
    params.set("digits", String(config.digitCount));
  } else {
    params.set("text", config.message);
    params.set("align", config.textAlign);
    params.set("valign", config.verticalAlign);
    params.set("rows", String(config.rowCount));
    params.set("cols", String(config.cellsPerRow));
  }
  const base = typeof window === "undefined" ? "" : `${window.location.origin}${window.location.pathname}`;
  return `${base}?${params.toString()}`;
}

function buildSnippet(config: DemoConfig): string {
  if (config.mode === "number") {
    return [
      "<SplitFlapDisplay",
      `  value={${config.numberValue}}`,
      `  digitCount={${config.digitCount}}`,
      `  renderer="${config.renderer}"`,
      `  seamLines={${config.seamLines}}`,
      `  timing={{ durationMs: ${config.durationMs} }}`,
      "/>",
    ].join("\n");
  }
  const rowLines = wrapText(config.message, config.rowCount, config.cellsPerRow)
    .map((value) => `    { value: ${JSON.stringify(value)}, length: ${config.cellsPerRow}, rollEvenWhenSettled: true },`)
    .join("\n");
  return [
    "<SplitFlapDisplay",
    `  textAlign="${config.textAlign}"`,
    `  verticalAlign="${config.verticalAlign}"`,
    `  renderer="${config.renderer}"`,
    `  seamLines={${config.seamLines}}`,
    `  timing={{ durationMs: ${config.durationMs} }}`,
    "  rows={[",
    rowLines,
    "  ]}",
    "/>",
  ].join("\n");
}

const FOCUSABLE = 'button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])';

function Demo() {
  const initialRef = useRef<DemoConfig>(undefined as unknown as DemoConfig);
  if (!initialRef.current) initialRef.current = resolveInitialConfig();
  const initial = initialRef.current;

  const [animationKey, setAnimationKey] = useState(0);
  const [mode, setMode] = useState<DisplayMode>(initial.mode);
  const [theme, setTheme] = useState<ThemeMode>(initial.theme);
  const [digitCount, setDigitCount] = useState(initial.digitCount);
  const [numberValue, setNumberValue] = useState(initial.numberValue);
  const [rowCount, setRowCount] = useState(initial.rowCount);
  const [cellsPerRow, setCellsPerRow] = useState(initial.cellsPerRow);
  const [textAlign, setTextAlign] = useState<DemoTextAlign>(initial.textAlign);
  const [verticalAlign, setVerticalAlign] = useState<DemoVerticalAlign>(initial.verticalAlign);
  const [message, setMessage] = useState(initial.message);
  const [durationMs, setDurationMs] = useState(initial.durationMs);
  const [renderer, setRenderer] = useState<SplitFlapRenderer>(initial.renderer);
  const [seamLines, setSeamLines] = useState<1 | 2>(initial.seamLines);
  const [playSound, setPlaySound] = useState(initial.playSound);
  const [soundParams, setSoundParams] = useState<FlapSoundParams>(() => ({ ...initial.soundParams }));
  const [iconEnabled, setIconEnabled] = useState(initial.iconEnabled);
  const [iconRow, setIconRow] = useState(initial.iconRow);
  const [iconCell, setIconCell] = useState(initial.iconCell);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  const displayScrollRef = useRef<HTMLDivElement>(null);
  const gearRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const [displayWidth, setDisplayWidth] = useState(0);
  const [displayGapEm, setDisplayGapEm] = useState(CELL_GAP_EM);

  // Push sound params into the engine on mount so a shared/restored config sounds right.
  useEffect(() => {
    setFlapSoundParams(initial.soundParams);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = useMemo<SplitFlapRowConfig[]>(() => {
    return wrapText(message, rowCount, cellsPerRow).map((value, index) => ({
      value,
      length: cellsPerRow,
      rollEvenWhenSettled: true,
      startDelayMs: index * 35,
    }));
  }, [cellsPerRow, message, rowCount]);

  const numberMax = (10 ** digitCount) - 1;
  const resolvedNumber = clamp(numberValue, 0, numberMax);
  const resolvedIconCell = mode === "number"
    ? clamp(iconCell, 0, digitCount - 1)
    : clamp(iconCell, 0, cellsPerRow - 1);
  const resolvedIconRow = clamp(iconRow, 0, rowCount - 1);
  const displayColumns = mode === "number" ? digitCount : cellsPerRow;
  const displayWidthUnits = getDisplayWidthUnits(displayColumns, displayGapEm);
  const displayFontSize = displayWidth > 0
    ? Math.min(mode === "number" ? MAX_NUMBER_FONT_SIZE : MAX_TEXT_FONT_SIZE, displayWidth / displayWidthUnits)
    : undefined;

  const config = useMemo<DemoConfig>(() => ({
    mode,
    theme,
    digitCount,
    numberValue,
    rowCount,
    cellsPerRow,
    textAlign,
    verticalAlign,
    message,
    durationMs,
    renderer,
    seamLines,
    iconEnabled,
    iconRow,
    iconCell,
    playSound,
    soundParams,
  }), [
    mode, theme, digitCount, numberValue, rowCount, cellsPerRow, textAlign, verticalAlign, message,
    durationMs, renderer, seamLines, iconEnabled, iconRow, iconCell, playSound, soundParams,
  ]);

  // Persist the current config (debounced) so it survives reloads.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const id = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
      } catch {
        /* storage unavailable (private mode, quota) — ignore */
      }
    }, 300);
    return () => window.clearTimeout(id);
  }, [config]);

  useEffect(() => {
    const element = displayScrollRef.current;
    if (!element) return;

    const updateBounds = () => {
      const styles = getComputedStyle(element);
      const display = element.querySelector<HTMLElement>(".rsf-display");
      const width = element.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
      if (display) {
        const gap = parseFloat(getComputedStyle(display).getPropertyValue("--rsf-gap"));
        if (Number.isFinite(gap)) setDisplayGapEm(gap);
      }
      setDisplayWidth(Math.max(width, 0));
    };

    updateBounds();
    const observer = new ResizeObserver(updateBounds);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const closeSidebar = useCallback(() => {
    setSidebarOpen(false);
    requestAnimationFrame(() => gearRef.current?.focus());
  }, []);

  // While open: lock body scroll, focus the panel, trap Tab, close on Escape.
  useEffect(() => {
    if (!sidebarOpen) return;
    const panel = panelRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

    const focusableItems = () => {
      if (!panel) return [] as HTMLElement[];
      return Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE))
        .filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeSidebar();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusableItems();
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      const active = document.activeElement as HTMLElement | null;
      if (!panel?.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [sidebarOpen, closeSidebar]);

  const handleDigitCount = (nextValue: number) => {
    const nextDigits = clamp(Math.trunc(nextValue), 1, 8);
    setDigitCount(nextDigits);
    setNumberValue((current) => clamp(current, 0, (10 ** nextDigits) - 1));
    setIconCell((current) => clamp(current, 0, nextDigits - 1));
  };

  const handleRowCount = (nextValue: number) => {
    const nextRows = clamp(Math.trunc(nextValue), 1, 12);
    setRowCount(nextRows);
    setIconRow((current) => clamp(current, 0, nextRows - 1));
  };

  const handleReplay = () => {
    setAnimationKey((value) => value + 1);
  };

  const flashCopied = (which: "code" | "link") => {
    setCopied(which);
    window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(null), 1600);
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(buildSnippet(config));
      flashCopied("code");
    } catch {
      /* clipboard blocked — ignore */
    }
  };

  const handleShare = async () => {
    const url = buildShareUrl(config);
    if (typeof window !== "undefined") window.history.replaceState(null, "", url);
    try {
      await navigator.clipboard.writeText(url);
      flashCopied("link");
    } catch {
      /* clipboard blocked — ignore */
    }
  };

  const handleResetAll = () => {
    setMode(DEFAULTS.mode);
    setTheme(DEFAULTS.theme);
    setDigitCount(DEFAULTS.digitCount);
    setNumberValue(DEFAULTS.numberValue);
    setRowCount(DEFAULTS.rowCount);
    setCellsPerRow(DEFAULTS.cellsPerRow);
    setTextAlign(DEFAULTS.textAlign);
    setVerticalAlign(DEFAULTS.verticalAlign);
    setMessage(DEFAULTS.message);
    setDurationMs(DEFAULTS.durationMs);
    setRenderer(DEFAULTS.renderer);
    setSeamLines(DEFAULTS.seamLines);
    setIconEnabled(DEFAULTS.iconEnabled);
    setIconRow(DEFAULTS.iconRow);
    setIconCell(DEFAULTS.iconCell);
    setPlaySound(DEFAULTS.playSound);
    setSoundParams({ ...DEFAULT_FLAP_SOUND_PARAMS });
    setFlapSoundParams({ ...DEFAULT_FLAP_SOUND_PARAMS });
  };

  const rendererLabel = RENDERERS.find((option) => option.value === renderer)?.label ?? renderer;
  const displaySummary = mode === "number"
    ? `${digitCount} digits · ${rendererLabel}`
    : `${rowCount} rows × ${cellsPerRow} cells · ${textAlign}/${verticalAlign} · ${rendererLabel}`;

  const updateSoundParam = (key: keyof FlapSoundParams, value: number) => {
    setSoundParams((prev) => ({ ...prev, [key]: value }));
    setFlapSoundParams({ [key]: value } as Partial<FlapSoundParams>);
  };
  const resetSoundParams = () => {
    setSoundParams({ ...DEFAULT_FLAP_SOUND_PARAMS });
    setFlapSoundParams({ ...DEFAULT_FLAP_SOUND_PARAMS });
  };
  const soundField = (
    label: string,
    key: keyof FlapSoundParams,
    min: number,
    max: number,
    step: number,
  ) => {
    const value = soundParams[key];
    const text = Number.isInteger(value) ? String(value) : value.toFixed(2);
    return (
      <label className="field range-field" key={key}>
        <span>{label}</span>
        <input
          disabled={!playSound}
          max={max}
          min={min}
          step={step}
          type="range"
          value={value}
          onChange={(event) => updateSoundParam(key, Number(event.currentTarget.value))}
        />
        <output>{text}</output>
      </label>
    );
  };

  return (
    <main className="app-shell" data-theme={theme}>
      <div className="stage">
        <div className="display-scroll" ref={displayScrollRef}>
          <SplitFlapDisplay
            animate={animateFromUrl()}
            animationKey={animationKey}
            className={`flight-wall ${mode === "number" ? "flight-wall-number" : "flight-wall-text"}`}
            digitCount={mode === "number" ? digitCount : undefined}
            icon={iconEnabled ? <MarkIcon /> : undefined}
            iconPlacement={iconEnabled
              ? {
                cellIndex: resolvedIconCell,
                beforeChar: mode === "number" ? "0" : "M",
                rowIndex: mode === "number" ? undefined : resolvedIconRow,
              }
              : null}
            renderer={renderer}
            rows={mode === "text" ? rows : undefined}
            seamLines={seamLines}
            sound={playSound}
            startWhenVisible={false}
            style={displayFontSize ? { fontSize: `${displayFontSize}px` } : undefined}
            textAlign={mode === "text" ? textAlign : undefined}
            verticalAlign={mode === "text" ? verticalAlign : undefined}
            timing={{
              digitStaggerMs: mode === "number" ? 55 : 12,
              durationMs,
              iconPauseMs: 1100,
              launchDelayMs: 100,
            }}
            value={mode === "number" ? resolvedNumber : undefined}
          />
        </div>
      </div>

      <div className="icon-controls">
        <button className="icon-button" type="button" onClick={handleReplay} aria-label="Replay animation" title="Replay">
          <PlayIcon />
        </button>
        <button
          ref={gearRef}
          aria-controls="settings-panel"
          aria-expanded={sidebarOpen}
          aria-label="Open settings"
          className="icon-button icon-button-accent"
          title="Settings"
          type="button"
          onClick={() => setSidebarOpen(true)}
        >
          <GearIcon />
        </button>
      </div>

      <div
        className="sidebar-backdrop"
        data-open={sidebarOpen}
        hidden={!sidebarOpen}
        onClick={closeSidebar}
      />

      <aside
        ref={panelRef}
        aria-label="Display settings"
        aria-modal="true"
        className="sidebar"
        data-open={sidebarOpen}
        id="settings-panel"
        role="dialog"
      >
        <header className="sidebar-header">
          <div>
            <p className="eyebrow">Settings</p>
            <span className="sidebar-summary">{displaySummary}</span>
          </div>
          <button ref={closeRef} className="icon-button" type="button" onClick={closeSidebar} aria-label="Close settings" title="Close">
            <CloseIcon />
          </button>
        </header>

        <div className="sidebar-body">
          <details className="control-group" open>
            <summary>Content</summary>
            <div className="control-body">
              <div className="segmented-control">
                <button
                  aria-pressed={mode === "text"}
                  className={mode === "text" ? "is-active" : ""}
                  type="button"
                  onClick={() => setMode("text")}
                >
                  Text
                </button>
                <button
                  aria-pressed={mode === "number"}
                  className={mode === "number" ? "is-active" : ""}
                  type="button"
                  onClick={() => setMode("number")}
                >
                  Number
                </button>
              </div>

              {mode === "number" ? (
                <label className="field">
                  <span>Value</span>
                  <input
                    inputMode="numeric"
                    max={numberMax}
                    min={0}
                    type="number"
                    value={resolvedNumber}
                    onChange={(event) => {
                      setNumberValue(clamp(Number(event.currentTarget.value || 0), 0, numberMax));
                    }}
                  />
                </label>
              ) : (
                <>
                  <label className="field">
                    <span>Text</span>
                    <textarea value={message} onChange={(event) => setMessage(event.currentTarget.value)} />
                  </label>
                  <div className="field align-field">
                    <span>Horizontal</span>
                    <div className="segmented-control segmented-control-three">
                      <button
                        aria-pressed={textAlign === "left"}
                        className={textAlign === "left" ? "is-active" : ""}
                        type="button"
                        onClick={() => setTextAlign("left")}
                      >
                        Left
                      </button>
                      <button
                        aria-pressed={textAlign === "center"}
                        className={textAlign === "center" ? "is-active" : ""}
                        type="button"
                        onClick={() => setTextAlign("center")}
                      >
                        Center
                      </button>
                      <button
                        aria-pressed={textAlign === "right"}
                        className={textAlign === "right" ? "is-active" : ""}
                        type="button"
                        onClick={() => setTextAlign("right")}
                      >
                        Right
                      </button>
                    </div>
                  </div>
                  <div className="field align-field">
                    <span>Vertical</span>
                    <div className="segmented-control segmented-control-three">
                      <button
                        aria-pressed={verticalAlign === "top"}
                        className={verticalAlign === "top" ? "is-active" : ""}
                        type="button"
                        onClick={() => setVerticalAlign("top")}
                      >
                        Top
                      </button>
                      <button
                        aria-pressed={verticalAlign === "center"}
                        className={verticalAlign === "center" ? "is-active" : ""}
                        type="button"
                        onClick={() => setVerticalAlign("center")}
                      >
                        Center
                      </button>
                      <button
                        aria-pressed={verticalAlign === "bottom"}
                        className={verticalAlign === "bottom" ? "is-active" : ""}
                        type="button"
                        onClick={() => setVerticalAlign("bottom")}
                      >
                        Bottom
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </details>

          <details className="control-group" open>
            <summary>Size</summary>
            <div className="control-body">
              {mode === "number" ? (
                <label className="field range-field">
                  <span>Digits</span>
                  <input
                    max={8}
                    min={1}
                    type="range"
                    value={digitCount}
                    onChange={(event) => handleDigitCount(Number(event.currentTarget.value))}
                  />
                  <output>{digitCount}</output>
                </label>
              ) : (
                <>
                  <label className="field range-field">
                    <span>Rows</span>
                    <input
                      max={12}
                      min={1}
                      type="range"
                      value={rowCount}
                      onChange={(event) => handleRowCount(Number(event.currentTarget.value))}
                    />
                    <output>{rowCount}</output>
                  </label>
                  <label className="field range-field">
                    <span>Cells</span>
                    <input
                      max={24}
                      min={4}
                      type="range"
                      value={cellsPerRow}
                      onChange={(event) => {
                        const nextCells = clamp(Number(event.currentTarget.value), 4, 24);
                        setCellsPerRow(nextCells);
                        setIconCell((current) => clamp(current, 0, nextCells - 1));
                      }}
                    />
                    <output>{cellsPerRow}</output>
                  </label>
                </>
              )}
            </div>
          </details>

          <details className="control-group" open>
            <summary>Appearance</summary>
            <div className="control-body">
              <div className="field">
                <span>Theme</span>
                <div className="segmented-control">
                  <button
                    aria-pressed={theme === "dark"}
                    className={theme === "dark" ? "is-active" : ""}
                    type="button"
                    onClick={() => setTheme("dark")}
                  >
                    Dark
                  </button>
                  <button
                    aria-pressed={theme === "light"}
                    className={theme === "light" ? "is-active" : ""}
                    type="button"
                    onClick={() => setTheme("light")}
                  >
                    Light
                  </button>
                </div>
              </div>

              <div className="field">
                <span>Renderer</span>
                <div className="segmented-control renderer-segmented">
                  {RENDERERS.map((option) => (
                    <button
                      aria-pressed={renderer === option.value}
                      className={renderer === option.value ? "is-active" : ""}
                      key={option.value}
                      type="button"
                      onClick={() => setRenderer(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <span>Center gap</span>
                <div className="segmented-control">
                  <button
                    aria-pressed={seamLines === 2}
                    className={seamLines === 2 ? "is-active" : ""}
                    type="button"
                    onClick={() => setSeamLines(2)}
                  >
                    2 lines
                  </button>
                  <button
                    aria-pressed={seamLines === 1}
                    className={seamLines === 1 ? "is-active" : ""}
                    type="button"
                    onClick={() => setSeamLines(1)}
                  >
                    1 line
                  </button>
                </div>
              </div>
            </div>
          </details>

          <details className="control-group">
            <summary>Motion</summary>
            <div className="control-body">
              <label className="field range-field">
                <span>Duration</span>
                <input
                  max={1400}
                  min={250}
                  step={50}
                  type="range"
                  value={durationMs}
                  onChange={(event) => setDurationMs(Number(event.currentTarget.value))}
                />
                <output>{durationMs}ms</output>
              </label>
              <label className="check-field">
                <input checked={iconEnabled} type="checkbox" onChange={(event) => setIconEnabled(event.currentTarget.checked)} />
                <span>Add Marvin to animation</span>
              </label>

              {iconEnabled ? (
                <>
                  {mode === "text" ? (
                    <label className="field range-field">
                      <span>Icon row</span>
                      <input
                        max={rowCount - 1}
                        min={0}
                        type="range"
                        value={resolvedIconRow}
                        onChange={(event) => setIconRow(Number(event.currentTarget.value))}
                      />
                      <output>{resolvedIconRow + 1}</output>
                    </label>
                  ) : null}
                  <label className="field range-field">
                    <span>Icon cell</span>
                    <input
                      max={mode === "number" ? digitCount - 1 : cellsPerRow - 1}
                      min={0}
                      type="range"
                      value={resolvedIconCell}
                      onChange={(event) => setIconCell(Number(event.currentTarget.value))}
                    />
                    <output>{resolvedIconCell + 1}</output>
                  </label>
                </>
              ) : null}
            </div>
          </details>

          <details className="control-group">
            <summary>Sound</summary>
            <div className="control-body">
              <div className="sound-header">
                <label className="check-field">
                  <input
                    checked={playSound}
                    type="checkbox"
                    onChange={(event) => {
                      const next = event.currentTarget.checked;
                      // Unlock audio within this click so flaps can play later.
                      if (next) primeFlapSound();
                      setPlaySound(next);
                    }}
                  />
                  <span>Play sound</span>
                </label>
                <button
                  className="command-button secondary-command"
                  disabled={!playSound}
                  type="button"
                  onClick={resetSoundParams}
                >
                  Reset
                </button>
              </div>
              <div className="sound-params" data-disabled={!playSound}>
                <div className="sound-group">
                  <h4>Mix</h4>
                  {soundField("Volume", "volume", 0, 3, 0.05)}
                  {soundField("Density", "densityHz", 20, 160, 1)}
                  {soundField("Spread", "panSpread", 0, 0.5, 0.01)}
                  {soundField("Low-pass", "lowpassHz", 2000, 16000, 100)}
                  {soundField("High-pass", "highpassHz", 40, 600, 10)}
                </div>
                <div className="sound-group">
                  <h4>Friction</h4>
                  {soundField("Level", "frictionGain", 0, 0.6, 0.005)}
                  {soundField("Attack ms", "frictionAttackMs", 1, 20, 0.5)}
                  {soundField("Decay ms", "frictionDecayMs", 5, 120, 1)}
                  {soundField("HP Hz", "frictionHpHz", 80, 500, 5)}
                  {soundField("LP Hz", "frictionLpHz", 1500, 8000, 50)}
                  {soundField("Mid Hz", "frictionMidHz", 400, 3000, 25)}
                  {soundField("Mid dB", "frictionMidGainDb", -6, 18, 0.5)}
                </div>
                <div className="sound-group">
                  <h4>Landing</h4>
                  {soundField("Level", "landingGain", 0, 0.4, 0.005)}
                  {soundField("Delay ms", "landingDelayMs", 0, 80, 1)}
                  {soundField("LP Hz", "landingLpHz", 1500, 6000, 50)}
                  {soundField("Attack ms", "landingAttackMs", 0.5, 15, 0.5)}
                  {soundField("Decay ms", "landingDecayMs", 5, 80, 1)}
                </div>
                <div className="sound-group">
                  <h4>Flutter</h4>
                  {soundField("Level", "flutterGain", 0, 0.3, 0.005)}
                  {soundField("Chance", "flutterChance", 0, 1, 0.05)}
                </div>
              </div>
            </div>
          </details>
        </div>

        <footer className="sidebar-footer">
          <div className="footer-actions">
            <button className="command-button secondary-command" type="button" onClick={handleCopyCode}>
              {copied === "code" ? "Copied!" : "Copy code"}
            </button>
            <button className="command-button secondary-command" type="button" onClick={handleShare}>
              {copied === "link" ? "Copied!" : "Share link"}
            </button>
            <button className="command-button secondary-command" type="button" onClick={handleResetAll}>
              Reset all
            </button>
          </div>
          <a className="repo-link" href={REPO_URL} target="_blank" rel="noreferrer">
            <GithubIcon />
            <span>ashtom/react-split-flap</span>
          </a>
        </footer>
      </aside>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
);

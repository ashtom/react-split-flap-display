import { StrictMode, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  DEFAULT_FLAP_SOUND_PARAMS,
  type FlapSoundParams,
  SplitFlapDisplay,
  type SplitFlapRenderer,
  type SplitFlapRowConfig,
  type SplitFlapTextAlign,
  primeFlapSound,
  setFlapSoundParams,
} from "../src";
import "../src/styles.css";
import "./styles.css";

type DisplayMode = "number" | "text";
type ThemeMode = "dark" | "light";
type DemoTextAlign = SplitFlapTextAlign;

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

function isMobileViewport() {
  return window.matchMedia("(max-width: 700px)").matches;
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

function initialRenderer(): SplitFlapRenderer {
  if (typeof window === "undefined") return "dom";
  const value = new URLSearchParams(window.location.search).get("renderer");
  return RENDERERS.some((option) => option.value === value) ? (value as SplitFlapRenderer) : "dom";
}

function animateFromUrl(): boolean {
  if (typeof window === "undefined") return true;
  return new URLSearchParams(window.location.search).get("animate") !== "0";
}

const DEFAULT_MESSAGE = "TURN PODCASTS INTO A SEARCHABLE LIBRARY";

function urlParams(): URLSearchParams | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search);
}

function urlInt(name: string, fallback: number, min: number, max: number): number {
  const raw = urlParams()?.get(name);
  const value = raw == null ? NaN : Number.parseInt(raw, 10);
  return Number.isFinite(value) ? Math.min(Math.max(value, min), max) : fallback;
}

function initialRowCount(): number {
  // The slider caps at 12; the URL may request larger boards for profiling.
  return urlInt("rows", 3, 1, 60);
}

function initialCellsPerRow(): number {
  return urlInt("cols", 17, 4, 80);
}

function initialIconEnabled(): boolean {
  return urlParams()?.get("icon") !== "0";
}

// `?fill=1` packs every cell with a deterministic letter so the whole board
// animates — used to profile renderers at a worst-case board such as 12 x 24.
function initialMessage(): string {
  const params = urlParams();
  if (params?.get("fill") !== "1") return DEFAULT_MESSAGE;
  const rows = initialRowCount();
  const cols = initialCellsPerRow();
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => letters[(r * 7 + c * 3) % letters.length]).join(""),
  ).join("\n");
}

function Demo() {
  const [animationKey, setAnimationKey] = useState(0);
  const [mode, setMode] = useState<DisplayMode>("text");
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [digitCount, setDigitCount] = useState(4);
  const [numberValue, setNumberValue] = useState(1234);
  const [rowCount, setRowCount] = useState(initialRowCount);
  const [cellsPerRow, setCellsPerRow] = useState(initialCellsPerRow);
  const [textAlign, setTextAlign] = useState<DemoTextAlign>("center");
  const [message, setMessage] = useState(initialMessage);
  const [durationMs, setDurationMs] = useState(700);
  const [renderer, setRenderer] = useState<SplitFlapRenderer>(initialRenderer);
  const [seamLines, setSeamLines] = useState<1 | 2>(2);
  const [playSound, setPlaySound] = useState(false);
  const [soundParams, setSoundParams] = useState<FlapSoundParams>(() => ({ ...DEFAULT_FLAP_SOUND_PARAMS }));
  const [iconEnabled, setIconEnabled] = useState(initialIconEnabled);
  const [iconRow, setIconRow] = useState(0);
  const [iconCell, setIconCell] = useState(8);
  const [settingsVisible, setSettingsVisible] = useState(true);
  const displayScrollRef = useRef<HTMLDivElement>(null);
  const [displayWidth, setDisplayWidth] = useState(0);
  const [displayGapEm, setDisplayGapEm] = useState(CELL_GAP_EM);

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
    if (isMobileViewport()) setSettingsVisible(false);
  };

  const rendererLabel = RENDERERS.find((option) => option.value === renderer)?.label ?? renderer;
  const displaySummary = mode === "number"
    ? `${digitCount} digits · ${rendererLabel}`
    : `${rowCount} rows × ${cellsPerRow} cells · ${textAlign} aligned · ${rendererLabel}`;

  const rendererField = (
    <fieldset className="control-group renderer-control">
      <legend>Renderer</legend>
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
    </fieldset>
  );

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
      <header className="app-header">
        <div>
          <p className="eyebrow">React Split Flap</p>
          <h1>Split-flap display configurator</h1>
        </div>
        <div className="header-actions">
          <button className="command-button" type="button" onClick={handleReplay}>
            Replay
          </button>
          <button
            aria-controls="settings-panel"
            aria-expanded={settingsVisible}
            className="command-button secondary-command"
            type="button"
            onClick={() => setSettingsVisible((visible) => !visible)}
          >
            {settingsVisible ? "Hide settings" : "Show settings"}
          </button>
        </div>
      </header>

      <section aria-label="Renderer" className="renderer-band">
        {rendererField}
      </section>

      <section aria-label="Settings" className="settings-band" hidden={!settingsVisible} id="settings-panel">
        <div className="settings-grid">
          <fieldset className="control-group display-control">
            <legend>Display</legend>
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
          </fieldset>

          <fieldset className="control-group theme-control">
            <legend>Theme</legend>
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
          </fieldset>

          <fieldset className="control-group seam-control">
            <legend>Center gap</legend>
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
          </fieldset>

          {mode === "number" ? (
            <fieldset className="control-group content-control">
              <legend>Number</legend>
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
            </fieldset>
          ) : (
            <fieldset className="control-group content-control">
              <legend>Text</legend>
              <label className="field">
                <textarea value={message} onChange={(event) => setMessage(event.currentTarget.value)} />
              </label>
              <div className="field align-field">
                <span>Alignment</span>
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
            </fieldset>
          )}

          <fieldset className="control-group size-control">
            <legend>Size</legend>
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
              <div className="size-fields">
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
              </div>
            )}
          </fieldset>

          <fieldset className="control-group motion-control">
            <legend>Motion</legend>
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
          </fieldset>

          {iconEnabled ? (
            <fieldset className="control-group icon-control">
              <legend>Icon</legend>
              {mode === "text" ? (
                <label className="field range-field">
                  <span>Row</span>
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
                <span>Cell</span>
                <input
                  max={mode === "number" ? digitCount - 1 : cellsPerRow - 1}
                  min={0}
                  type="range"
                  value={resolvedIconCell}
                  onChange={(event) => setIconCell(Number(event.currentTarget.value))}
                />
                <output>{resolvedIconCell + 1}</output>
              </label>
            </fieldset>
          ) : null}

          <fieldset className="control-group sound-control">
            <legend>Sound</legend>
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
          </fieldset>
        </div>
      </section>

      <section aria-label="Flight display" className="display-band">
        <div className="display-header">
          <p className="eyebrow">Flight display</p>
          <span>{displaySummary}</span>
        </div>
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
            timing={{
              digitStaggerMs: mode === "number" ? 55 : 12,
              durationMs,
              iconPauseMs: 1100,
              launchDelayMs: 100,
            }}
            value={mode === "number" ? resolvedNumber : undefined}
          />
        </div>
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
);

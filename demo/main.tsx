import { StrictMode, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { SplitFlapDisplay, type SplitFlapRowConfig, type SplitFlapTextAlign } from "../src";
import "../src/styles.css";
import "./styles.css";

type DisplayMode = "number" | "text";
type ThemeMode = "dark" | "light";
type DemoTextAlign = SplitFlapTextAlign;

const TEXT_ALPHABET = new Set(Array.from(" ABCDEFGHIJKLMNOPQRSTUVWXYZ♥0123456789"));
const CELL_WIDTH_EM = 1.067;
const CELL_HEIGHT_EM = 1.333;
const CELL_GAP_EM = 0.25;
const ROW_GAP_EM = 0.18;
const MAX_NUMBER_FONT_SIZE = 80;
const MAX_TEXT_FONT_SIZE = 42.4;
const MIN_FONT_SIZE = 10;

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

function getDisplayUnits(columns: number, rows: number) {
  return {
    height: (rows * CELL_HEIGHT_EM) + (Math.max(rows - 1, 0) * ROW_GAP_EM),
    width: (columns * CELL_WIDTH_EM) + (Math.max(columns - 1, 0) * CELL_GAP_EM),
  };
}

function wrapText(value: string, rowCount: number, cellsPerRow: number) {
  const explicitLines = value
    .split(/\r?\n/)
    .map(cleanDisplayText)
    .filter(Boolean);

  if (explicitLines.length > 1) {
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

function Demo() {
  const [animationKey, setAnimationKey] = useState(0);
  const [mode, setMode] = useState<DisplayMode>("text");
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [digitCount, setDigitCount] = useState(4);
  const [numberValue, setNumberValue] = useState(1234);
  const [rowCount, setRowCount] = useState(3);
  const [cellsPerRow, setCellsPerRow] = useState(17);
  const [textAlign, setTextAlign] = useState<DemoTextAlign>("center");
  const [message, setMessage] = useState("TURN PODCASTS INTO A SEARCHABLE LIBRARY");
  const [durationMs, setDurationMs] = useState(700);
  const [iconEnabled, setIconEnabled] = useState(true);
  const [iconRow, setIconRow] = useState(0);
  const [iconCell, setIconCell] = useState(8);
  const displayScrollRef = useRef<HTMLDivElement>(null);
  const [displayBounds, setDisplayBounds] = useState({ height: 0, width: 0 });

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
  const displayRows = mode === "number" ? 1 : rowCount;
  const displayUnits = getDisplayUnits(displayColumns, displayRows);
  const displayFontSize = displayBounds.width > 0
    ? Math.max(
      MIN_FONT_SIZE,
      Math.min(
        mode === "number" ? MAX_NUMBER_FONT_SIZE : MAX_TEXT_FONT_SIZE,
        displayBounds.width / displayUnits.width,
        displayBounds.height > 0 ? displayBounds.height / displayUnits.height : Infinity,
      ),
    )
    : undefined;

  useEffect(() => {
    const element = displayScrollRef.current;
    if (!element) return;

    const updateBounds = () => {
      const styles = getComputedStyle(element);
      const width = element.clientWidth - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
      const height = element.clientHeight - parseFloat(styles.paddingTop) - parseFloat(styles.paddingBottom);
      setDisplayBounds({
        height: Math.max(height, 0),
        width: Math.max(width, 0),
      });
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

  const displaySummary = mode === "number"
    ? `${digitCount} digits`
    : `${rowCount} rows × ${cellsPerRow} cells · ${textAlign} aligned`;

  return (
    <main className="app-shell" data-theme={theme}>
      <header className="app-header">
        <div>
          <p className="eyebrow">React Flip Flap</p>
          <h1>Split-flap display configurator</h1>
        </div>
        <button className="command-button" type="button" onClick={() => setAnimationKey((value) => value + 1)}>
          Replay
        </button>
      </header>

      <section aria-label="Settings" className="settings-band">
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
        </div>
      </section>

      <section aria-label="Flight display" className="display-band">
        <div className="display-header">
          <p className="eyebrow">Flight display</p>
          <span>{displaySummary}</span>
        </div>
        <div className="display-scroll" ref={displayScrollRef}>
          <SplitFlapDisplay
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
            rows={mode === "text" ? rows : undefined}
            startWhenVisible={false}
            style={displayFontSize ? { fontSize: `${displayFontSize}px` } : undefined}
            textAlign={mode === "text" ? textAlign : undefined}
            timing={{
              digitStaggerMs: mode === "number" ? 55 : 12,
              durationMs,
              iconPauseMs: 1100,
              launchDelayMs: 100,
              rowStaggerMs: 0,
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

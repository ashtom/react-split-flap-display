export const DEFAULT_ALPHABET = " ABCDEFGHIJKLMNOPQRSTUVWXYZ♥0123456789.:";
export const DEFAULT_PAD_CHAR = " ";
export const ICON_SENTINEL = "\uE000";

export type AlphabetInput = string | readonly string[];
export type SplitFlapTextAlign = "left" | "center" | "right";
export type SplitFlapVerticalAlign = "top" | "center" | "bottom";

export type FormatNumberOptions = {
  max?: number;
  min?: number;
  padChar?: string;
};

let segmenter: Intl.Segmenter | undefined;

// Keep alphabet entries, row widths and cell indices in the same units.
// Plain board text takes the fast path without constructing a segmenter.
export function splitCharacters(text: string): string[] {
  if (/^[ -~♥]*$/.test(text) || typeof Intl.Segmenter !== "function") return Array.from(text);
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return Array.from(segmenter.segment(text), (part) => part.segment);
}

export function normalizeAlphabet(input: AlphabetInput = DEFAULT_ALPHABET, padChar = DEFAULT_PAD_CHAR): string[] {
  const chars = typeof input === "string" ? splitCharacters(input) : input;
  const seen = new Set<string>();
  const result: string[] = [];

  for (const char of [padChar, ...chars]) {
    if (!char || seen.has(char)) continue;
    seen.add(char);
    result.push(char);
  }

  return result.length > 0 ? result : [DEFAULT_PAD_CHAR];
}

export function alphabetWithIcon(
  alphabet: readonly string[],
  beforeChar = "0",
  sentinel = ICON_SENTINEL,
): string[] {
  const withoutSentinel = alphabet.filter((char) => char !== sentinel);
  const index = withoutSentinel.indexOf(beforeChar);
  if (index === -1) {
    return [...withoutSentinel, sentinel];
  }
  return [
    ...withoutSentinel.slice(0, index),
    sentinel,
    ...withoutSentinel.slice(index),
  ];
}

export function formatSplitFlapNumber(
  value: number,
  digitCount: number,
  options: FormatNumberOptions = {},
): string {
  const digits = Math.max(1, Math.trunc(digitCount));
  const min = options.min ?? 0;
  const max = options.max ?? (10 ** digits) - 1;
  const padChar = options.padChar ?? "0";
  const clamped = Math.min(Math.max(min, Math.trunc(value)), max);
  const text = String(clamped).slice(-digits);
  return padChar.repeat(digits - text.length) + text;
}

export function fitSplitFlapText(
  value: string,
  length: number,
  padChar = DEFAULT_PAD_CHAR,
  textAlign: SplitFlapTextAlign = "left",
): string {
  const targetLength = Math.max(1, Math.trunc(length));
  const chars = splitCharacters(value);
  if (chars.length >= targetLength) {
    return chars.slice(0, targetLength).join("");
  }
  const text = chars.join("");
  const slack = targetLength - chars.length;

  if (textAlign === "right") {
    return `${padChar.repeat(slack)}${text}`;
  }

  if (textAlign === "center") {
    const left = Math.floor(slack / 2);
    const right = slack - left;
    return `${padChar.repeat(left)}${text}${padChar.repeat(right)}`;
  }

  return `${text}${padChar.repeat(slack)}`;
}

export function charIndex(char: string, alphabet: readonly string[], padChar = DEFAULT_PAD_CHAR): number {
  const index = alphabet.indexOf(char);
  if (index !== -1) return index;
  const padIndex = alphabet.indexOf(padChar);
  return padIndex === -1 ? 0 : padIndex;
}

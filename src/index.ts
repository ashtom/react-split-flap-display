import "./styles.css";

export {
  SplitFlapDisplay,
  type SplitFlapDisplayHandle,
  type SplitFlapDisplayProps,
  type SplitFlapIconPlacement,
  type SplitFlapLineUpdate,
  type SplitFlapRenderer,
  type SplitFlapRowConfig,
  type SplitFlapTiming,
} from "./SplitFlapDisplay";
export {
  type CellTimeline,
  type CellVisual,
  type PlannedTick,
  planCellTimeline,
  sampleCell,
  tickPlan,
} from "./timeline";
export {
  type BoardLayout,
  type CellRect,
  type FoldPiece,
  type RowLayout,
  HIDDEN_COLUMN_WIDTH_RATIO,
  foldPieces,
  layoutBoard,
  paintCard,
} from "./renderer/scene";
export {
  DEFAULT_FLAP_SOUND_PARAMS,
  type FlapSoundOptions,
  type FlapSoundParams,
  getFlapSoundParams,
  playFlapClack,
  primeFlapSound,
  setFlapSoundParams,
} from "./sound";
export {
  DEFAULT_ALPHABET,
  DEFAULT_PAD_CHAR,
  ICON_SENTINEL,
  alphabetWithIcon,
  charIndex,
  fitSplitFlapText,
  formatSplitFlapNumber,
  normalizeAlphabet,
  type AlphabetInput,
  type FormatNumberOptions,
  type SplitFlapTextAlign,
  type SplitFlapVerticalAlign,
} from "./utils";

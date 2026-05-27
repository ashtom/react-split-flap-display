/**
 * Procedural split-flap board sound (Web Audio, no samples). A real Solari board
 * isn't a single "card flip" — it's a cloud of tiny electromechanical events:
 * many plastic-and-metal flaps snapping past a stop, slightly different each
 * time. Each renderer calls `playFlapClack` once per flip at the real animation
 * time, so the texture already follows the motion (a sparse line ticks gently; a
 * full scramble becomes dense mechanical rain). This module shapes each event.
 *
 * One flip = a short multi-layer mechanical event (~70–120ms):
 *   1. actuator tick   — a faint high "tik" as the flap releases
 *   2. main slap       — the "klak": filtered noise across a plastic body band,
 *                        a sharp edge band, and a crisp high band
 *   3. housing tail    — a quiet low resonance, felt more than heard
 *   4. rattle rebounds — 0–2 tiny bounces after the slap
 * with per-flip random pitch/level/timing so it never sounds looped, and stereo
 * pan by column so a wipe sweeps across the field.
 *
 * Flips are queued into slots on the audio clock so a burst in one frame fans
 * out into a riffle, and a look-ahead window caps how many overlap on a packed
 * board. Everything runs through a compressor/limiter so a chorus swells without
 * clipping. Every audible character is a field of `FlapSoundParams`, settable
 * live via `setFlapSoundParams` (the demo wires sliders to these). All entry
 * points are no-ops when Web Audio is unavailable (SSR, tests, older browsers).
 */

/** Tunable knobs for the synthesized flap. All are applied live. */
export type FlapSoundParams = {
  /** Master output level (≈0–3). */
  volume: number;
  /** Max distinct flips voiced per second; bursts beyond this blur together. */
  densityHz: number;
  /** How far edge columns sit off-center in the stereo field (0–0.5). */
  panSpread: number;
  /** Wet level of the short room reverb (0–0.4). */
  reverb: number;
  /** Master low-pass cutoff in Hz — lower is duller/softer. */
  lowpassHz: number;
  /** Master high-pass cutoff in Hz — higher thins the body. */
  highpassHz: number;
  /** Level of the actuator "tik" transient. */
  tickGain: number;
  /** Center frequency of the actuator "tik" (high-pass). */
  tickHz: number;
  /** Center frequency of the plastic "body" of the slap. */
  bodyHz: number;
  /** Level of the body band. */
  bodyGain: number;
  /** Center frequency of the sharp "edge" of the slap. */
  edgeHz: number;
  /** Level of the edge band. */
  edgeGain: number;
  /** Level of the crisp high "detail" band (0 disables it). */
  crispGain: number;
  /** Probability the crisp band is added to a flip (0–1). */
  crispChance: number;
  /** Center frequency of the low housing resonance. */
  housingHz: number;
  /** Level of the housing resonance (0 disables it). */
  housingGain: number;
  /** Probability the housing resonance is added to a flip (0–1). */
  housingChance: number;
  /** Starting level of the rattle rebounds (0 disables them). */
  rattleGain: number;
  /** Probability of each successive rattle rebound (0–1). */
  rattleChance: number;
};

export const DEFAULT_FLAP_SOUND_PARAMS: FlapSoundParams = {
  volume: 1.4,
  densityHz: 72,
  panSpread: 0.32,
  reverb: 0.06,
  lowpassHz: 11500,
  highpassHz: 120,
  tickGain: 0.05,
  tickHz: 3500,
  bodyHz: 1150,
  bodyGain: 0.22,
  edgeHz: 3500,
  edgeGain: 0.13,
  crispGain: 0.06,
  crispChance: 0.5,
  housingHz: 200,
  housingGain: 0.04,
  housingChance: 0.6,
  rattleGain: 0.09,
  rattleChance: 0.7,
};

export type FlapSoundOptions = {
  /** 0-based column of the flipping cell (for stereo pan). */
  column?: number;
  /** Number of columns in the row (for stereo pan). */
  columns?: number;
};

type FlapSoundEngine = {
  flap: (options?: FlapSoundOptions) => void;
  prime: () => void;
  /** Push the live params onto the persistent master-bus nodes. */
  applyParams: () => void;
};

const LOOKAHEAD_S = 0.07; // don't schedule further ahead than this — caps density

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

const dbFloor = 0.0002;
let params: FlapSoundParams = { ...DEFAULT_FLAP_SOUND_PARAMS };

function createEngine(): FlapSoundEngine | null {
  if (typeof window === "undefined") return null;
  const AudioContextCtor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
  if (!AudioContextCtor) return null;

  let ctx: AudioContext | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let bus: GainNode | null = null; // voices fan into this; master chain hangs off it
  let masterGain: GainNode | null = null;
  let wetGain: GainNode | null = null;
  let hpNode: BiquadFilterNode | null = null;
  let lpNode: BiquadFilterNode | null = null;
  let nextSlot = 0;

  const applyParams = () => {
    if (masterGain) masterGain.gain.value = params.volume;
    if (wetGain) wetGain.gain.value = params.reverb;
    if (hpNode) hpNode.frequency.value = params.highpassHz;
    if (lpNode) lpNode.frequency.value = params.lowpassHz;
  };

  const ensureContext = (): AudioContext | null => {
    try {
      if (!ctx) {
        const audio = new AudioContextCtor();
        const length = Math.max(1, Math.floor(audio.sampleRate * 0.14));
        noiseBuffer = audio.createBuffer(1, length, audio.sampleRate);
        const noise = noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) noise[i] = Math.random() * 2 - 1;

        bus = audio.createGain();
        masterGain = audio.createGain();

        const dry = audio.createGain();
        dry.gain.value = 0.95;
        bus.connect(dry);
        dry.connect(masterGain);

        if (typeof audio.createConvolver === "function") {
          const conv = audio.createConvolver();
          const irLen = Math.floor(audio.sampleRate * 0.22);
          const ir = audio.createBuffer(2, irLen, audio.sampleRate);
          for (let ch = 0; ch < 2; ch++) {
            const d = ir.getChannelData(ch);
            for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / irLen) ** 2.5;
          }
          conv.buffer = ir;
          wetGain = audio.createGain();
          bus.connect(conv);
          conv.connect(wetGain);
          wetGain.connect(masterGain);
        }

        hpNode = audio.createBiquadFilter();
        hpNode.type = "highpass";
        lpNode = audio.createBiquadFilter();
        lpNode.type = "lowpass";
        const comp = audio.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.ratio.value = 3;
        const limiter = audio.createDynamicsCompressor();
        limiter.threshold.value = -1.5;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.12;

        masterGain.connect(hpNode);
        hpNode.connect(lpNode);
        lpNode.connect(comp);
        comp.connect(limiter);
        limiter.connect(audio.destination);

        ctx = audio;
        applyParams();
      }
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  };

  const rnd = (a: number, b: number) => a + Math.random() * (b - a);
  const jitter = (center: number, spread: number) => center * (1 + rnd(-spread, spread));

  const flap = (options?: FlapSoundOptions) => {
    const audio = ensureContext();
    if (!audio || !noiseBuffer || !bus) return;
    const now = audio.currentTime;
    const t = Math.max(now, nextSlot);
    if (t > now + LOOKAHEAD_S) return; // arriving faster than we play them — drop
    const slot = 1 / Math.max(10, params.densityHz);
    nextSlot = t + slot * rnd(0.7, 1.4);

    // Per-flip stereo position from the column, with a touch of jitter.
    const columns = options?.columns ?? 0;
    const column = options?.column ?? 0;
    const panBase = columns > 1 ? ((column / (columns - 1)) * 2 - 1) * params.panSpread : 0;
    let out: AudioNode = bus;
    if (typeof audio.createStereoPanner === "function") {
      const panner = audio.createStereoPanner();
      panner.pan.value = Math.max(-0.45, Math.min(0.45, panBase + rnd(-0.05, 0.05)));
      panner.connect(bus);
      out = panner;
    }

    // A short filtered-noise hit: source -> band -> gain envelope -> out.
    const noiseHit = (
      start: number,
      type: BiquadFilterType,
      freq: number,
      q: number,
      peak: number,
      attack: number,
      decay: number,
    ) => {
      if (peak <= 0) return;
      const src = audio.createBufferSource();
      src.buffer = noiseBuffer;
      const filt = audio.createBiquadFilter();
      filt.type = type;
      filt.frequency.value = Math.max(20, freq);
      filt.Q.value = q;
      const g = audio.createGain();
      g.gain.setValueAtTime(dbFloor / 2, start);
      g.gain.exponentialRampToValueAtTime(Math.max(dbFloor, peak), start + attack);
      g.gain.exponentialRampToValueAtTime(dbFloor / 2, start + attack + decay);
      src.connect(filt);
      filt.connect(g);
      g.connect(out);
      src.start(start);
      src.stop(start + attack + decay + 0.02);
    };

    // 1) Actuator tick — faint, bright, right at the start.
    noiseHit(t, "highpass", jitter(params.tickHz, 0.15), 0.7, params.tickGain * rnd(0.8, 1.2), 0.001, rnd(0.003, 0.006));

    // 2) Main slap — the "klak", a little after the tick.
    const slapT = t + rnd(0.018, 0.035);
    noiseHit(slapT, "bandpass", jitter(params.bodyHz, 0.18), rnd(0.8, 1.8), params.bodyGain * rnd(0.8, 1.2), 0.001, rnd(0.04, 0.07));
    noiseHit(slapT, "bandpass", jitter(params.edgeHz, 0.18), rnd(0.7, 1.6), params.edgeGain * rnd(0.8, 1.2), 0.001, rnd(0.025, 0.045));
    if (Math.random() < params.crispChance) {
      noiseHit(slapT, "bandpass", rnd(6000, 9000), 1, params.crispGain * rnd(0.8, 1.2), 0.001, rnd(0.015, 0.025));
    }

    // 3) Housing resonance — a quiet low tock, felt more than heard.
    if (params.housingGain > 0 && Math.random() < params.housingChance) {
      const osc = audio.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = jitter(params.housingHz, 0.15);
      const g = audio.createGain();
      const decay = rnd(0.06, 0.12);
      g.gain.setValueAtTime(Math.max(dbFloor, params.housingGain * rnd(0.8, 1.2)), slapT);
      g.gain.exponentialRampToValueAtTime(dbFloor / 2, slapT + decay);
      osc.connect(g);
      g.connect(out);
      osc.start(slapT);
      osc.stop(slapT + decay + 0.02);
    }

    // 4) Rattle rebounds — successive quieter bounces, gated so it stays mechanical.
    let rebound = slapT + rnd(0.008, 0.02);
    let level = params.rattleGain * rnd(0.8, 1.2);
    for (let i = 0; i < 3; i++) {
      if (Math.random() >= params.rattleChance) break;
      noiseHit(rebound, "bandpass", rnd(1500, 3800), 1.2, level, 0.001, rnd(0.004, 0.009));
      rebound += rnd(0.008, 0.028);
      level *= rnd(0.4, 0.65);
    }
  };

  return { flap, prime: () => void ensureContext(), applyParams };
}

let shared: FlapSoundEngine | null | undefined;

function engine(): FlapSoundEngine | null {
  if (shared === undefined) shared = createEngine();
  return shared;
}

/**
 * Play one split-flap flip. Call once per flip; rapid calls fan out into a
 * riffle and are density-capped. Pass the cell's `column`/`columns` for stereo
 * pan. No-op when Web Audio is unavailable.
 */
export function playFlapClack(options?: FlapSoundOptions): void {
  engine()?.flap(options);
}

/**
 * Create and resume the shared audio context. Call this from a user gesture
 * (e.g. a click) so later flaps are allowed to play under autoplay policies.
 * No-op when Web Audio is unavailable.
 */
export function primeFlapSound(): void {
  engine()?.prime();
}

/** Merge `partial` into the live flap sound parameters; applies immediately. */
export function setFlapSoundParams(partial: Partial<FlapSoundParams>): void {
  params = { ...params, ...partial };
  engine()?.applyParams();
}

/** A snapshot of the current flap sound parameters. */
export function getFlapSoundParams(): FlapSoundParams {
  return { ...params };
}

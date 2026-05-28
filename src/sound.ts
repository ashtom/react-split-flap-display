/**
 * Procedural split-flap board sound (Web Audio, no samples). The target is a
 * dry, papery flip — like riffling the edge of a book or a Rolodex — not a
 * mechanical clack. Each flip is three layers on a pink-noise source:
 *
 *   1. paper friction — soft-attack pink-noise band ("fff"): the page moving
 *   2. soft landing  — a muted page-on-page tap a moment later
 *   3. flutter       — 0–2 very quiet papery sub-events for irregularity
 *
 * Pink noise + a band-limited filter chain + soft envelopes keep the sound
 * flat and tactile (no metallic ring, no hard click). Flips are scheduled into
 * slots on the audio clock so bursts fan into a riffle; a light compressor +
 * limiter let a chorus swell without clipping. All audible character lives in
 * `FlapSoundParams`, settable live via `setFlapSoundParams` (the demo wires a
 * slider to each).
 */

/** Tunable knobs for the synthesized flap. All are applied live. */
export type FlapSoundParams = {
  /** Master output level (≈0–3). */
  volume: number;
  /** Max distinct flips voiced per second; bursts beyond this blur together. */
  densityHz: number;
  /** How far edge columns sit off-center in the stereo field (0–0.5). */
  panSpread: number;
  /** Master low-pass cutoff in Hz — lower is duller/softer. */
  lowpassHz: number;
  /** Master high-pass cutoff in Hz — removes sub-rumble. */
  highpassHz: number;

  /** Level of the paper-friction layer (the "fff" body). */
  frictionGain: number;
  /** Soft attack of the friction layer in ms. */
  frictionAttackMs: number;
  /** Decay of the friction layer in ms. */
  frictionDecayMs: number;
  /** Low cut of the friction band — keeps it from being boomy. */
  frictionHpHz: number;
  /** High cut of the friction band — keeps it from being bright. */
  frictionLpHz: number;
  /** Center of the broad midrange "paper" emphasis inside the friction band. */
  frictionMidHz: number;
  /** Boost (dB) of the midrange emphasis. */
  frictionMidGainDb: number;

  /** Level of the soft "thup" landing a moment after the friction. */
  landingGain: number;
  /** Delay (ms) from flip start to the landing. */
  landingDelayMs: number;
  /** Low-pass cutoff of the landing — keeps it dull/dry. */
  landingLpHz: number;
  /** Attack of the landing envelope in ms. */
  landingAttackMs: number;
  /** Decay of the landing envelope in ms. */
  landingDecayMs: number;

  /** Level of each tiny papery flutter sub-event. */
  flutterGain: number;
  /** Probability of each successive flutter (0–1; up to two per flip). */
  flutterChance: number;
};

export const DEFAULT_FLAP_SOUND_PARAMS: FlapSoundParams = {
  volume: 1.2,
  densityHz: 70,
  panSpread: 0.32,
  lowpassHz: 7000,
  highpassHz: 120,

  frictionGain: 0.16,
  frictionAttackMs: 7,
  frictionDecayMs: 120,
  frictionHpHz: 240,
  frictionLpHz: 5000,
  frictionMidHz: 1200,
  frictionMidGainDb: 6,

  landingGain: 0.1,
  landingDelayMs: 30,
  landingLpHz: 3500,
  landingAttackMs: 4,
  landingDecayMs: 28,

  flutterGain: 0.04,
  flutterChance: 0.5,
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
const NOISE_BUFFER_S = 0.18;
const FLOOR = 0.0002;

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

let params: FlapSoundParams = { ...DEFAULT_FLAP_SOUND_PARAMS };

function createEngine(): FlapSoundEngine | null {
  if (typeof window === "undefined") return null;
  const AudioContextCtor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
  if (!AudioContextCtor) return null;

  let ctx: AudioContext | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let bus: GainNode | null = null;
  let masterGain: GainNode | null = null;
  let hpNode: BiquadFilterNode | null = null;
  let lpNode: BiquadFilterNode | null = null;
  let nextSlot = 0;

  const applyParams = () => {
    if (masterGain) masterGain.gain.value = params.volume;
    if (hpNode) hpNode.frequency.value = params.highpassHz;
    if (lpNode) lpNode.frequency.value = params.lowpassHz;
  };

  const ensureContext = (): AudioContext | null => {
    try {
      if (!ctx) {
        const audio = new AudioContextCtor();

        // Pink noise via Paul Kellet's filter — softer and more paper-like than
        // white noise. One shared buffer; each layer plays a random offset so
        // overlapping layers stay uncorrelated.
        const length = Math.max(1, Math.floor(audio.sampleRate * NOISE_BUFFER_S));
        noiseBuffer = audio.createBuffer(1, length, audio.sampleRate);
        const noise = noiseBuffer.getChannelData(0);
        let b0 = 0, b1 = 0, b2 = 0;
        for (let i = 0; i < length; i++) {
          const w = Math.random() * 2 - 1;
          b0 = 0.99765 * b0 + w * 0.0990460;
          b1 = 0.96300 * b1 + w * 0.2965164;
          b2 = 0.57000 * b2 + w * 1.0526913;
          noise[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11;
        }

        bus = audio.createGain();
        masterGain = audio.createGain();
        bus.connect(masterGain);

        hpNode = audio.createBiquadFilter();
        hpNode.type = "highpass";
        lpNode = audio.createBiquadFilter();
        lpNode.type = "lowpass";
        const comp = audio.createDynamicsCompressor();
        // Light compression — the spec calls for it, no pumping.
        comp.threshold.value = -12;
        comp.ratio.value = 2;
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
  const noiseOffset = () => Math.random() * (NOISE_BUFFER_S - 0.07);

  const flap = (options?: FlapSoundOptions) => {
    const audio = ensureContext();
    if (!audio || !noiseBuffer || !bus) return;
    const now = audio.currentTime;
    const t = Math.max(now, nextSlot);
    if (t > now + LOOKAHEAD_S) return;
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

    // 1) Paper friction — pink noise band, soft attack, the main "fff" of the
    //    page moving through the air.
    if (params.frictionGain > 0) {
      const src = audio.createBufferSource();
      src.buffer = noiseBuffer;
      const hp = audio.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = jitter(params.frictionHpHz, 0.15);
      const lp = audio.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = jitter(params.frictionLpHz, 0.15);
      const peak = audio.createBiquadFilter();
      peak.type = "peaking";
      peak.frequency.value = jitter(params.frictionMidHz, 0.15);
      peak.Q.value = 0.7;
      peak.gain.value = params.frictionMidGainDb;
      const g = audio.createGain();
      const att = Math.max(0.001, params.frictionAttackMs / 1000);
      const dec = Math.max(0.005, params.frictionDecayMs / 1000);
      const pk = Math.max(FLOOR, params.frictionGain * rnd(0.8, 1.2));
      g.gain.setValueAtTime(FLOOR, t);
      g.gain.linearRampToValueAtTime(pk, t + att);
      g.gain.exponentialRampToValueAtTime(FLOOR, t + att + dec);
      src.connect(hp);
      hp.connect(lp);
      lp.connect(peak);
      peak.connect(g);
      g.connect(out);
      src.start(t, noiseOffset());
      src.stop(t + att + dec + 0.02);
    }

    // 2) Soft landing — a quieter, duller noise burst a moment later. The
    //    little "thup" of one page settling on another. Not a click.
    if (params.landingGain > 0) {
      const startL = t + Math.max(0, params.landingDelayMs / 1000);
      const src = audio.createBufferSource();
      src.buffer = noiseBuffer;
      const lp = audio.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = jitter(params.landingLpHz, 0.15);
      const g = audio.createGain();
      const att = Math.max(0.001, params.landingAttackMs / 1000);
      const dec = Math.max(0.005, params.landingDecayMs / 1000);
      const pk = Math.max(FLOOR, params.landingGain * rnd(0.8, 1.2));
      g.gain.setValueAtTime(FLOOR, startL);
      g.gain.linearRampToValueAtTime(pk, startL + att);
      g.gain.exponentialRampToValueAtTime(FLOOR, startL + att + dec);
      src.connect(lp);
      lp.connect(g);
      g.connect(out);
      src.start(startL, noiseOffset());
      src.stop(startL + att + dec + 0.02);
    }

    // 3) Flutter — 0–2 very quiet papery sub-events at random times within the
    //    flip so the riffle doesn't sound looped.
    if (params.flutterGain > 0) {
      for (let i = 0; i < 2; i++) {
        if (Math.random() >= params.flutterChance) continue;
        const startF = t + rnd(0.008, 0.055);
        const src = audio.createBufferSource();
        src.buffer = noiseBuffer;
        const bp = audio.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = rnd(800, 3000);
        bp.Q.value = 1.2;
        const g = audio.createGain();
        const dec = rnd(0.008, 0.018);
        const pk = Math.max(FLOOR, params.flutterGain * rnd(0.7, 1.3));
        g.gain.setValueAtTime(FLOOR, startF);
        g.gain.linearRampToValueAtTime(pk, startF + 0.002);
        g.gain.exponentialRampToValueAtTime(FLOOR, startF + dec);
        src.connect(bp);
        bp.connect(g);
        g.connect(out);
        src.start(startF, noiseOffset());
        src.stop(startF + dec + 0.02);
      }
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

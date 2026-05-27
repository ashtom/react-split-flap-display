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
 * clipping. All entry points are no-ops when Web Audio is unavailable (SSR,
 * tests, older browsers).
 */

export type FlapSoundOptions = {
  /** 0-based column of the flipping cell (for stereo pan). */
  column?: number;
  /** Number of columns in the row (for stereo pan). */
  columns?: number;
};

type FlapSoundEngine = {
  flap: (options?: FlapSoundOptions) => void;
  prime: () => void;
};

const SLOT_S = 0.014;       // min spacing between flip events on the audio clock (~70/s)
const LOOKAHEAD_S = 0.07;   // don't schedule further ahead than this — caps density
const PAN_SPREAD = 0.32;    // how far edge columns sit off-center

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

const dbToGain = (db: number) => 10 ** (db / 20);

function createEngine(): FlapSoundEngine | null {
  if (typeof window === "undefined") return null;
  const AudioContextCtor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
  if (!AudioContextCtor) return null;

  let ctx: AudioContext | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let bus: GainNode | null = null; // voices fan into this; master chain hangs off it
  let nextSlot = 0;

  const ensureContext = (): AudioContext | null => {
    try {
      if (!ctx) {
        const audio = new AudioContextCtor();
        // ~140ms of white noise, reused as the source for every noise layer.
        const length = Math.max(1, Math.floor(audio.sampleRate * 0.14));
        noiseBuffer = audio.createBuffer(1, length, audio.sampleRate);
        const noise = noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) noise[i] = Math.random() * 2 - 1;

        // Master bus: dry + a sliver of short room reflection, band-limited, then
        // compressed and limited so dense board updates glue together and never
        // clip.
        bus = audio.createGain();
        const master = audio.createGain();
        master.gain.value = 1.4;

        const dry = audio.createGain();
        dry.gain.value = 0.95;
        bus.connect(dry);
        dry.connect(master);

        if (typeof audio.createConvolver === "function") {
          const conv = audio.createConvolver();
          const irLen = Math.floor(audio.sampleRate * 0.22);
          const ir = audio.createBuffer(2, irLen, audio.sampleRate);
          for (let ch = 0; ch < 2; ch++) {
            const d = ir.getChannelData(ch);
            for (let i = 0; i < irLen; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / irLen) ** 2.5;
          }
          conv.buffer = ir;
          const wet = audio.createGain();
          wet.gain.value = 0.06;
          bus.connect(conv);
          conv.connect(wet);
          wet.connect(master);
        }

        const hp = audio.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = 120;
        const lp = audio.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 11500;
        const comp = audio.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.ratio.value = 3;
        const limiter = audio.createDynamicsCompressor();
        limiter.threshold.value = -1.5;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.12;

        master.connect(hp);
        hp.connect(lp);
        lp.connect(comp);
        comp.connect(limiter);
        limiter.connect(audio.destination);

        ctx = audio;
      }
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  };

  const rnd = (a: number, b: number) => a + Math.random() * (b - a);

  const flap = (options?: FlapSoundOptions) => {
    const audio = ensureContext();
    if (!audio || !noiseBuffer || !bus) return;
    const now = audio.currentTime;
    const t = Math.max(now, nextSlot);
    if (t > now + LOOKAHEAD_S) return; // arriving faster than we play them — drop
    nextSlot = t + SLOT_S * rnd(0.7, 1.4);

    // Per-flip stereo position from the column, with a touch of jitter.
    const columns = options?.columns ?? 0;
    const column = options?.column ?? 0;
    const panBase = columns > 1 ? ((column / (columns - 1)) * 2 - 1) * PAN_SPREAD : 0;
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
      const src = audio.createBufferSource();
      src.buffer = noiseBuffer;
      const filt = audio.createBiquadFilter();
      filt.type = type;
      filt.frequency.value = freq;
      filt.Q.value = q;
      const g = audio.createGain();
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
      src.connect(filt);
      filt.connect(g);
      g.connect(out);
      src.start(start);
      src.stop(start + attack + decay + 0.02);
    };

    // 1) Actuator tick — faint, bright, right at the start.
    noiseHit(t, "highpass", rnd(2800, 4200), 0.7, dbToGain(rnd(-30, -22)), 0.001, rnd(0.003, 0.006));

    // 2) Main slap — the "klak", a little after the tick.
    const slapT = t + rnd(0.018, 0.035);
    noiseHit(slapT, "bandpass", rnd(900, 1400), rnd(0.8, 1.8), dbToGain(rnd(-16, -10)), 0.001, rnd(0.04, 0.07)); // plastic body
    noiseHit(slapT, "bandpass", rnd(2500, 4500), rnd(0.7, 1.6), dbToGain(rnd(-22, -14)), 0.001, rnd(0.025, 0.045)); // sharp edge
    if (Math.random() < 0.5) {
      noiseHit(slapT, "bandpass", rnd(6000, 9000), 1, dbToGain(rnd(-30, -18)), 0.001, rnd(0.015, 0.025)); // crisp detail
    }

    // 3) Housing resonance — a quiet low tock, felt more than heard.
    if (Math.random() < 0.6) {
      const osc = audio.createOscillator();
      osc.type = "triangle";
      osc.frequency.value = rnd(140, 260);
      const g = audio.createGain();
      const decay = rnd(0.06, 0.12);
      g.gain.setValueAtTime(dbToGain(rnd(-34, -26)), slapT);
      g.gain.exponentialRampToValueAtTime(0.0001, slapT + decay);
      osc.connect(g);
      g.connect(out);
      osc.start(slapT);
      osc.stop(slapT + decay + 0.02);
    }

    // 4) Rattle rebounds — 0–2 quieter bounces, occasionally skipped.
    let rebound = slapT + rnd(0.008, 0.02);
    let level = dbToGain(rnd(-18, -13)) * rnd(0.4, 0.65);
    const rattles = Math.floor(rnd(0, 3));
    for (let i = 0; i < rattles; i++) {
      if (Math.random() < 0.25) break; // mechanical, not looped
      noiseHit(rebound, "bandpass", rnd(1500, 3800), 1.2, level, 0.001, rnd(0.004, 0.009));
      rebound += rnd(0.008, 0.028);
      level *= rnd(0.4, 0.65);
    }
  };

  return { flap, prime: () => void ensureContext() };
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

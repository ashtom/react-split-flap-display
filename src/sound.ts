/**
 * A tiny synthesized "clack" that mimics the mechanical sound of a split-flap
 * card turning. It is generated with the Web Audio API (no bundled audio asset)
 * and globally throttled, so even a fully-packed board produces a pleasant
 * clatter rather than a roar — and never schedules more than a couple of short
 * nodes per frame.
 *
 * The engine is a lazily-created singleton shared by every display: multiple
 * boards animating at once share one `AudioContext` and one rate limit. All
 * entry points are no-ops when Web Audio is unavailable (SSR, tests, older
 * browsers), so callers never need to feature-detect.
 */

type FlapSoundEngine = {
  /** Play one clack, subject to the shared rate limit. */
  clack: () => void;
  /** Create/resume the AudioContext (call from a user gesture to unlock audio). */
  prime: () => void;
};

// Browsers space mechanical clacks out; this also caps the audio work per frame.
const MIN_CLACK_INTERVAL_MS = 18;
const CLACK_DECAY_S = 0.045;

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

function createEngine(): FlapSoundEngine | null {
  if (typeof window === "undefined") return null;
  const AudioContextCtor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
  if (!AudioContextCtor) return null;

  let ctx: AudioContext | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let lastClackMs = 0;

  const ensureContext = (): AudioContext | null => {
    try {
      if (!ctx) {
        ctx = new AudioContextCtor();
        // ~80ms of white noise, reused as the body of every clack.
        const length = Math.max(1, Math.floor(ctx.sampleRate * 0.08));
        noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      }
      // Autoplay policies start the context suspended until a user gesture.
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  };

  const clack = () => {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now - lastClackMs < MIN_CLACK_INTERVAL_MS) return;
    lastClackMs = now;

    const audio = ensureContext();
    if (!audio || !noiseBuffer) return;

    const t = audio.currentTime;
    const source = audio.createBufferSource();
    source.buffer = noiseBuffer;
    // A bandpass turns the white noise into a short, dry "tock"; a little random
    // detune and gain keep repeated clacks from sounding like a machine gun.
    const filter = audio.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1500 + Math.random() * 1400;
    filter.Q.value = 0.7;
    const gain = audio.createGain();
    const peak = 0.12 + Math.random() * 0.08;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + CLACK_DECAY_S);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(audio.destination);
    source.start(t);
    source.stop(t + CLACK_DECAY_S + 0.015);
  };

  return { clack, prime: () => void ensureContext() };
}

let shared: FlapSoundEngine | null | undefined;

function engine(): FlapSoundEngine | null {
  if (shared === undefined) shared = createEngine();
  return shared;
}

/** Play one throttled split-flap clack. No-op when Web Audio is unavailable. */
export function playFlapClack(): void {
  engine()?.clack();
}

/**
 * Create and resume the shared audio context. Call this from a user gesture
 * (e.g. a click) so later clacks are allowed to play under autoplay policies.
 * No-op when Web Audio is unavailable.
 */
export function primeFlapSound(): void {
  engine()?.prime();
}

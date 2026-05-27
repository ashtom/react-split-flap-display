/**
 * A synthesized split-flap "riffle". Real Solari boards don't go "clack" — each
 * thin flap drops with a short, dry, papery "tick", and a rolling cell turns
 * those into a rapid flutter that swells into a chorus when the whole board
 * moves. We model that with the Web Audio API (no bundled audio asset):
 *
 * - Each flap is two short layers: a high "click" transient (the card edge) and
 *   a brief resonant "knock" body (the card slapping the stop), with per-flap
 *   random pitch/level so repeats don't sound like a machine gun.
 * - Flaps are scheduled into ~7.5ms slots on the audio clock rather than fired
 *   immediately, so a burst of flips in one frame fans out into a riffle, while
 *   a small look-ahead window caps the density (and the work) on packed boards.
 *
 * The engine is a lazily-created singleton shared by every display, runs through
 * one compressor so overlapping flaps swell without clipping, and is a no-op
 * when Web Audio is unavailable (SSR, tests, older browsers).
 */

type FlapSoundEngine = {
  /** Queue one flap tick into the riffle. */
  flap: () => void;
  /** Create/resume the AudioContext (call from a user gesture to unlock audio). */
  prime: () => void;
};

const SLOT_S = 0.0075;      // min spacing between flaps on the audio clock (~130/s)
const LOOKAHEAD_S = 0.06;   // don't schedule further ahead than this — caps density

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

function createEngine(): FlapSoundEngine | null {
  if (typeof window === "undefined") return null;
  const AudioContextCtor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
  if (!AudioContextCtor) return null;

  let ctx: AudioContext | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let master: AudioNode | null = null;
  let nextSlot = 0; // next free flap slot, in audio-clock seconds

  const ensureContext = (): AudioContext | null => {
    try {
      if (!ctx) {
        ctx = new AudioContextCtor();
        // ~60ms of white noise, reused as the source for every flap layer.
        const length = Math.max(1, Math.floor(ctx.sampleRate * 0.06));
        noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
        // Master bus: a little headroom + a compressor so a chorus of flaps
        // swells smoothly instead of clipping.
        const gain = ctx.createGain();
        gain.gain.value = 0.85;
        const comp = ctx.createDynamicsCompressor();
        gain.connect(comp);
        comp.connect(ctx.destination);
        master = gain;
      }
      // Autoplay policies start the context suspended until a user gesture.
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      return ctx;
    } catch {
      return null;
    }
  };

  const rnd = (a: number, b: number) => a + Math.random() * (b - a);

  const flap = () => {
    const audio = ensureContext();
    if (!audio || !noiseBuffer || !master) return;
    const now = audio.currentTime;
    const t = Math.max(now, nextSlot);
    // Too far ahead means flaps are arriving faster than the riffle plays them;
    // drop this one rather than queue an ever-growing tail.
    if (t > now + LOOKAHEAD_S) return;
    nextSlot = t + SLOT_S * rnd(0.7, 1.35);

    // High "click": the card edge releasing. Brief, bright, quiet.
    const click = audio.createBufferSource();
    click.buffer = noiseBuffer;
    const hp = audio.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = rnd(2800, 4200);
    const clickGain = audio.createGain();
    clickGain.gain.setValueAtTime(rnd(0.05, 0.09), t);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.008);
    click.connect(hp);
    hp.connect(clickGain);
    clickGain.connect(master);
    click.start(t);
    click.stop(t + 0.02);

    // "Knock" body: the flap slapping the stop. A short resonant band gives the
    // dry, papery pitch that pure noise lacks.
    const body = audio.createBufferSource();
    body.buffer = noiseBuffer;
    const bp = audio.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = rnd(520, 1050);
    bp.Q.value = rnd(3.5, 6);
    const bodyGain = audio.createGain();
    const peak = rnd(0.1, 0.16);
    bodyGain.gain.setValueAtTime(0.0001, t);
    bodyGain.gain.linearRampToValueAtTime(peak, t + 0.001);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, t + rnd(0.016, 0.026));
    body.connect(bp);
    bp.connect(bodyGain);
    bodyGain.connect(master);
    body.start(t);
    body.stop(t + 0.04);
  };

  return { flap, prime: () => void ensureContext() };
}

let shared: FlapSoundEngine | null | undefined;

function engine(): FlapSoundEngine | null {
  if (shared === undefined) shared = createEngine();
  return shared;
}

/**
 * Queue one split-flap flap tick. Call once per flip; rapid calls fan out into a
 * riffle and are density-capped. No-op when Web Audio is unavailable.
 */
export function playFlapClack(): void {
  engine()?.flap();
}

/**
 * Create and resume the shared audio context. Call this from a user gesture
 * (e.g. a click) so later flaps are allowed to play under autoplay policies.
 * No-op when Web Audio is unavailable.
 */
export function primeFlapSound(): void {
  engine()?.prime();
}

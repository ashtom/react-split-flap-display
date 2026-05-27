import assert from "node:assert/strict";
import test from "node:test";

// A minimal Web Audio stub so the synthesized flap can be exercised headlessly
// (jsdom and Node provide no AudioContext). `clock` drives the audio currentTime
// so the slot scheduler is deterministic.
let clock = 0;
const calls = { created: 0, sources: 0, panners: 0, compressors: 0, convolvers: 0, oscillators: 0 };

class FakeParam {
  constructor() { this.value = 0; }
  setValueAtTime() { return this; }
  linearRampToValueAtTime() { return this; }
  exponentialRampToValueAtTime() { return this; }
}
class FakeNode {
  constructor() {
    this.gain = new FakeParam();
    this.frequency = new FakeParam();
    this.Q = new FakeParam();
    this.pan = new FakeParam();
    this.threshold = new FakeParam();
    this.ratio = new FakeParam();
    this.attack = new FakeParam();
    this.release = new FakeParam();
    this.buffer = null;
  }
  connect() { return this; }
}
class FakeSource extends FakeNode {
  constructor(counterKey) { super(); this.counterKey = counterKey; }
  start() { calls[this.counterKey]++; }
  stop() {}
}
class FakeAudioContext {
  constructor() { this.state = "running"; this.sampleRate = 44100; this.destination = new FakeNode(); calls.created++; }
  get currentTime() { return clock; }
  createBuffer(_channels, length) { return { getChannelData: () => new Float32Array(length) }; }
  createBufferSource() { return new FakeSource("sources"); }
  createOscillator() { return new FakeSource("oscillators"); }
  createBiquadFilter() { return new FakeNode(); }
  createGain() { return new FakeNode(); }
  createStereoPanner() { calls.panners++; return new FakeNode(); }
  createConvolver() { calls.convolvers++; return new FakeNode(); }
  createDynamicsCompressor() { calls.compressors++; return new FakeNode(); }
  resume() { return Promise.resolve(); }
}

globalThis.window = globalThis.window ?? {};
globalThis.window.AudioContext = FakeAudioContext;

const { playFlapClack, primeFlapSound, setFlapSoundParams } = await import("../dist/index.js");

test("primeFlapSound builds one context with a reverb + compressor/limiter bus", () => {
  primeFlapSound();
  primeFlapSound();
  assert.equal(calls.created, 1, "one shared AudioContext");
  assert.equal(calls.convolvers, 1, "one reverb convolver");
  assert.equal(calls.compressors, 2, "a compressor and a limiter");
});

test("one flip is a multi-layer mechanical event, panned per column", () => {
  // The synthesis layers each other when their levels are non-zero (the default
  // preset zeroes most of them, so set them here to exercise the full anatomy).
  setFlapSoundParams({ tickGain: 0.05, bodyGain: 0.2, edgeGain: 0.13, crispChance: 0 });
  clock = 1; // advance past any queued slot
  calls.sources = 0; calls.panners = 0; calls.oscillators = 0;
  playFlapClack({ column: 0, columns: 8 });
  assert.equal(calls.panners, 1, "one stereo panner for the flip");
  assert.ok(calls.sources >= 3, "actuator tick + plastic body + sharp edge, at least");
});

test("a burst fans out into a riffle and is density-capped", () => {
  clock = 5; // fresh window
  calls.panners = 0;
  for (let i = 0; i < 40; i++) playFlapClack({ column: i % 8, columns: 8 });
  assert.ok(calls.panners > 1, "rapid flips become several flaps, not one");
  assert.ok(calls.panners <= 8, "look-ahead window caps how many overlap");
});

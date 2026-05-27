import assert from "node:assert/strict";
import test from "node:test";

// A minimal Web Audio stub so the synthesized flap can be exercised headlessly
// (jsdom and Node provide no AudioContext). `clock` drives the audio currentTime
// so the slot scheduler is deterministic.
let clock = 0;
const calls = { created: 0, started: 0, connects: 0, compressors: 0 };

class FakeParam {
  setValueAtTime() { return this; }
  linearRampToValueAtTime() { return this; }
  exponentialRampToValueAtTime() { return this; }
}
class FakeNode {
  constructor() { this.gain = new FakeParam(); this.frequency = { value: 0 }; this.Q = { value: 0 }; }
  connect() { calls.connects++; return this; }
}
class FakeBufferSource extends FakeNode {
  start() { calls.started++; }
  stop() {}
}
class FakeAudioContext {
  constructor() { this.state = "running"; this.sampleRate = 44100; this.destination = new FakeNode(); calls.created++; }
  get currentTime() { return clock; }
  createBuffer(_channels, length) { return { getChannelData: () => new Float32Array(length) }; }
  createBufferSource() { return new FakeBufferSource(); }
  createBiquadFilter() { return new FakeNode(); }
  createGain() { return new FakeNode(); }
  createDynamicsCompressor() { calls.compressors++; return new FakeNode(); }
  resume() { return Promise.resolve(); }
}

globalThis.window = globalThis.window ?? {};
globalThis.window.AudioContext = FakeAudioContext;

const { playFlapClack, primeFlapSound } = await import("../dist/index.js");

test("primeFlapSound lazily creates one context with a compressor bus", () => {
  primeFlapSound();
  primeFlapSound();
  assert.equal(calls.created, 1, "one shared AudioContext");
  assert.equal(calls.compressors, 1, "one master compressor");
});

test("one flap synthesizes two layers (click + knock body)", () => {
  clock = 1; // advance past any queued slot
  calls.started = 0; calls.connects = 0;
  playFlapClack();
  assert.equal(calls.started, 2, "a click source and a body source");
  assert.ok(calls.connects >= 6, "two layers, each source -> filter -> gain -> master");
});

test("a burst fans out into a riffle and is density-capped", () => {
  clock = 5; // fresh window
  calls.started = 0;
  for (let i = 0; i < 40; i++) playFlapClack(); // all in the same audio frame
  const flaps = calls.started / 2;
  assert.ok(flaps > 1, "rapid flips become several flaps, not one");
  assert.ok(flaps <= 12, "look-ahead window caps how many are scheduled");
});

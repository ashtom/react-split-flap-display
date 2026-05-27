import assert from "node:assert/strict";
import test from "node:test";

// A minimal Web Audio stub so the synthesized clack can be exercised headlessly
// (jsdom and Node provide no AudioContext).
const calls = { created: 0, started: 0, connects: 0, resumed: 0 };

class FakeParam {
  setValueAtTime() { return this; }
  linearRampToValueAtTime() { return this; }
  exponentialRampToValueAtTime() { return this; }
}
class FakeNode {
  constructor() {
    this.gain = new FakeParam();
    this.frequency = { value: 0 };
    this.Q = { value: 0 };
  }
  connect() { calls.connects++; return this; }
}
class FakeBufferSource extends FakeNode {
  start() { calls.started++; }
  stop() {}
}
class FakeAudioContext {
  constructor() {
    this.state = "running";
    this.currentTime = 0;
    this.sampleRate = 44100;
    this.destination = new FakeNode();
    calls.created++;
  }
  createBuffer(_channels, length) {
    return { getChannelData: () => new Float32Array(length) };
  }
  createBufferSource() { return new FakeBufferSource(); }
  createBiquadFilter() { return new FakeNode(); }
  createGain() { return new FakeNode(); }
  resume() { calls.resumed++; return Promise.resolve(); }
}

globalThis.window = globalThis.window ?? {};
globalThis.window.AudioContext = FakeAudioContext;

const { playFlapClack, primeFlapSound } = await import("../dist/index.js");

const settleRateLimit = () => new Promise((resolve) => setTimeout(resolve, 30));

test("primeFlapSound lazily creates the shared audio context", () => {
  primeFlapSound();
  primeFlapSound();
  assert.equal(calls.created, 1, "one shared AudioContext, created lazily");
});

test("playFlapClack synthesizes and connects a clack node graph", async () => {
  await settleRateLimit();
  calls.started = 0;
  calls.connects = 0;
  playFlapClack();
  assert.equal(calls.started, 1, "a buffer source is started");
  assert.ok(calls.connects >= 3, "source -> filter -> gain -> destination");
});

test("playFlapClack is rate-limited so dense boards clatter instead of roar", async () => {
  await settleRateLimit();
  calls.started = 0;
  playFlapClack(); // allowed
  playFlapClack(); // within the rate limit -> dropped
  playFlapClack(); // within the rate limit -> dropped
  assert.equal(calls.started, 1, "rapid clacks collapse to one");
});

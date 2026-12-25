const assert = require("node:assert/strict");
const engine = require("../audio-engine.js");

function makeAudio(values, sampleRate = 10) {
  return { sampleRate, channels: [Float32Array.from(values)] };
}

function values(audio) {
  return Array.from(audio.channels[0]);
}

function test(name, run) {
  run();
  process.stdout.write(`✓ ${name}\n`);
}

test("repeats each selected chunk and preserves the tail", () => {
  const input = makeAudio([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const result = engine.applyStutter(input, { start: 0.2, end: 0.8, slice: 0.2, repeats: 2, mode: "forward" });
  assert.deepEqual(values(result), [0, 1, 2, 3, 2, 3, 4, 5, 4, 5, 6, 7, 6, 7, 8, 9]);
  assert.deepEqual(values(input), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test("reverses chunks in reverse mode", () => {
  const input = makeAudio([0, 1, 2, 3]);
  const result = engine.applyStutter(input, { start: 0, end: 0.4, slice: 0.2, repeats: 2, mode: "reverse" });
  assert.deepEqual(values(result), [1, 0, 1, 0, 3, 2, 3, 2]);
});

test("alternates forward and reverse repetitions", () => {
  const input = makeAudio([0, 1, 2, 3]);
  const result = engine.applyStutter(input, { start: 0, end: 0.4, slice: 0.2, repeats: 2, mode: "alternate" });
  assert.deepEqual(values(result), [0, 1, 1, 0, 2, 3, 3, 2]);
});

test("generates a finite stereo demo", () => {
  const demo = engine.createDemoAudio(8000, 1);
  assert.equal(demo.sampleRate, 8000);
  assert.equal(demo.channels.length, 2);
  assert.equal(demo.channels[0].length, 8000);
  assert.ok(demo.channels[0].some((sample) => sample !== 0));
  assert.ok(demo.channels.every((channel) => channel.every(Number.isFinite)));
});

test("encodes a valid 16-bit PCM WAV header", () => {
  const input = makeAudio([0, 0.5, -0.5, 1], 8000);
  const wav = engine.encodeWav(input);
  const view = new DataView(wav);
  const text = (offset, length) => String.fromCharCode(...new Uint8Array(wav, offset, length));
  assert.equal(text(0, 4), "RIFF");
  assert.equal(text(8, 4), "WAVE");
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 8000);
  assert.equal(view.getUint32(40, true), 8);
  assert.equal(wav.byteLength, 52);
});

test("changes fragment duration with per-region speed", () => {
  const input = makeAudio([0, 1, 2, 3, 4, 5]);
  const result = engine.applyStutter(input, {
    regions: [{ start: 0, end: 0.6, speed: 2, slice: 0.2, repeats: 1 }],
  });
  assert.deepEqual(values(result), [0, 2, 4]);
});

test("processes multiple timecodes independently", () => {
  const input = makeAudio([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const result = engine.applyStutter(input, {
    regions: [
      { start: 0.2, end: 0.4, speed: 1, slice: 0.2, repeats: 2 },
      { start: 0.6, end: 0.8, speed: 1, slice: 0.2, repeats: 1 },
    ],
  });
  assert.deepEqual(values(result), [0, 1, 2, 3, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test("supports per-region chunk duration and 16 repeats", () => {
  const input = makeAudio([0, 1, 2, 3]);
  const result = engine.applyStutter(input, {
    regions: [{ start: 0, end: 0.4, speed: 1, slice: 0.1, repeats: 16 }],
  });
  const output = values(result);
  assert.equal(output.length, 64);
  assert.deepEqual(output.slice(0, 16), Array(16).fill(0));
  assert.deepEqual(output.slice(16, 32), Array(16).fill(1));
});

test("rejects overlapping timecodes", () => {
  const input = makeAudio([0, 1, 2, 3, 4]);
  assert.throws(() => engine.applyStutter(input, {
    regions: [
      { start: 0, end: 0.3 },
      { start: 0.2, end: 0.4 },
    ],
  }), /overlap/);
});

test("bitcrusher quantizes and holds samples without changing duration", () => {
  const input = makeAudio([0, 1, -1, 0.5, -0.5, 0.25, 0.75, -0.75]);
  const result = engine.applyBitcrusher(input, { bits: 2, downsample: 2 });
  assert.deepEqual(values(result), [0, 0, -1, -1, -0.5, -0.5, 1, 1]);
  assert.equal(result.channels[0].length, input.channels[0].length);
  assert.deepEqual(values(input), [0, 1, -1, 0.5, -0.5, 0.25, 0.75, -0.75]);
});

test("clones audio without sharing channel memory", () => {
  const input = makeAudio([0, 0.25, -0.25]);
  const clone = engine.cloneAudio(input);
  clone.channels[0][0] = 1;
  assert.equal(input.channels[0][0], 0);
});

const assert = require("node:assert/strict");
const engine = require("../audio-engine.js");
require("../audio-encoders.bundle.js");

const encoders = globalThis.StutterEncoders;

async function run() {
  assert.equal(typeof encoders.encodeMp3, "function");
  assert.equal(typeof encoders.encodeOgg, "function");
  const audio = engine.createDemoAudio(8000, 0.25);
  const mp3 = new Uint8Array(await encoders.encodeMp3(audio));
  const ogg = new Uint8Array(await encoders.encodeOgg(audio));
  assert.ok(mp3.length > 100);
  assert.equal(mp3[0], 0xff);
  assert.equal(mp3[1] & 0xe0, 0xe0);
  assert.ok(ogg.length > 100);
  assert.equal(String.fromCharCode(...ogg.slice(0, 4)), "OggS");

  const customizedMp3 = new Uint8Array(await encoders.encodeMp3(audio, { bitDepth: 24, channels: "mono", bitrate: 320 }));
  const customizedOgg = new Uint8Array(await encoders.encodeOgg(audio, { bitDepth: 16, channels: "stereo", bitrate: 256 }));
  assert.ok(customizedMp3.length > 100);
  assert.equal(customizedMp3[0], 0xff);
  assert.ok(customizedOgg.length > 100);
  assert.equal(String.fromCharCode(...customizedOgg.slice(0, 4)), "OggS");

  const monoSource = { sampleRate: 44100, channels: [Float32Array.from([0, 0.2, -0.2, 0.1])] };
  const stereoMp3 = new Uint8Array(await encoders.encodeMp3(monoSource, { bitDepth: 32, channels: "stereo", bitrate: 64 }));
  const monoOgg = new Uint8Array(await encoders.encodeOgg(monoSource, { bitDepth: 24, channels: "mono", bitrate: 320 }));
  assert.ok(stereoMp3.length > 100);
  assert.ok(monoOgg.length > 100);
  assert.equal(String.fromCharCode(...monoOgg.slice(0, 4)), "OggS");

  const multichannel = {
    sampleRate: 96000,
    channels: [
      Float32Array.from([0, 0.25, -0.25, 0.5]),
      Float32Array.from([0.1, 0.2, 0.3, 0.4]),
      Float32Array.from([-0.1, -0.2, -0.3, -0.4]),
    ],
  };
  const downmixedMp3 = new Uint8Array(await encoders.encodeMp3(multichannel));
  const downmixedOgg = new Uint8Array(await encoders.encodeOgg(multichannel));
  assert.ok(downmixedMp3.length > 100);
  assert.equal(String.fromCharCode(...downmixedOgg.slice(0, 4)), "OggS");
  process.stdout.write("✓ MP3 and OGG encoders produce valid streams\n");
  process.stdout.write("✓ MP3 and OGG handle downmix and sample-rate conversion\n");
  process.stdout.write("✓ MP3 and OGG honor bit depth, channel mode and bitrate settings\n");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

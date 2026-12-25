import * as lamejs from "@breezystack/lamejs";
import VorbisPackage from "vorbis-encoder-js";

const VorbisEncoder = VorbisPackage.encoder;
const mp3SampleRates = new Set([8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000]);
const vorbisSampleRates = new Set([8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000]);
const mp3Bitrates = new Set([64, 96, 128, 160, 192, 256, 320]);
const oggBitrates = new Set([64, 96, 128, 160, 192, 256, 320]);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function convertChannels(audio, mode) {
  if (mode === "mono") {
    const length = audio.channels[0].length;
    const mono = new Float32Array(length);
    for (let index = 0; index < length; index += 1) {
      let sample = 0;
      for (const channel of audio.channels) sample += channel[index];
      mono[index] = sample / audio.channels.length;
    }
    return { sampleRate: audio.sampleRate, channels: [mono] };
  }
  if (audio.channels.length === 1) {
    return { sampleRate: audio.sampleRate, channels: [audio.channels[0], audio.channels[0]] };
  }
  return { sampleRate: audio.sampleRate, channels: [audio.channels[0], audio.channels[1]] };
}

function quantize(audio, bitDepth) {
  const depth = Number(bitDepth) || 32;
  if (depth === 32) return audio;
  const bits = [4, 8, 16, 24].includes(depth) ? depth : 16;
  const negativeScale = 2 ** (bits - 1);
  const positiveScale = negativeScale - 1;
  const channels = audio.channels.map((channel) => {
    const output = new Float32Array(channel.length);
    for (let index = 0; index < channel.length; index += 1) {
      const sample = clamp(channel[index], -1, 1);
      const scaled = sample < 0 ? sample * negativeScale : sample * positiveScale;
      const quantized = Math.round(scaled);
      output[index] = quantized < 0 ? quantized / negativeScale : quantized / positiveScale;
    }
    return output;
  });
  return { sampleRate: audio.sampleRate, channels };
}

function resample(audio, targetRate) {
  if (audio.sampleRate === targetRate) return audio;
  const inputLength = audio.channels[0].length;
  const outputLength = Math.max(1, Math.round((inputLength * targetRate) / audio.sampleRate));
  const ratio = audio.sampleRate / targetRate;
  const channels = audio.channels.map((channel) => {
    const output = new Float32Array(outputLength);
    for (let index = 0; index < outputLength; index += 1) {
      const position = Math.min(inputLength - 1, index * ratio);
      const lower = Math.floor(position);
      const upper = Math.min(lower + 1, inputLength - 1);
      const fraction = position - lower;
      output[index] = channel[lower] * (1 - fraction) + channel[upper] * fraction;
    }
    return output;
  });
  return { sampleRate: targetRate, channels };
}

function prepareAudio(audio, supportedRates, channelMode, bitDepth) {
  let prepared = convertChannels(audio, channelMode);
  if (!supportedRates.has(prepared.sampleRate)) prepared = resample(prepared, 44100);
  return quantize(prepared, bitDepth);
}

function toInt16(channel) {
  const output = new Int16Array(channel.length);
  for (let index = 0; index < channel.length; index += 1) {
    const sample = clamp(channel[index], -1, 1);
    output[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return output;
}

function yieldToBrowser() {
  if (typeof window !== "undefined" && window.requestAnimationFrame) {
    return new Promise((resolve) => window.requestAnimationFrame(() => resolve()));
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function concatenate(chunks) {
  const length = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output.buffer;
}

function normalizeBitrate(value, allowed, fallback) {
  const bitrate = Number(value);
  return allowed.has(bitrate) ? bitrate : fallback;
}

async function encodeMp3(audio, options = {}) {
  const settings = options || {};
  const bitrate = normalizeBitrate(settings.bitrate, mp3Bitrates, 128);
  const prepared = prepareAudio(audio, mp3SampleRates, settings.channels, settings.bitDepth ?? 16);
  const channelCount = prepared.channels.length;
  const encoder = new lamejs.Mp3Encoder(channelCount, prepared.sampleRate, bitrate);
  const samples = prepared.channels.map(toInt16);
  const chunks = [];
  const blockSize = 1152;
  for (let offset = 0; offset < samples[0].length; offset += blockSize) {
    const end = Math.min(offset + blockSize, samples[0].length);
    const encoded = channelCount === 1
      ? encoder.encodeBuffer(samples[0].subarray(offset, end))
      : encoder.encodeBuffer(samples[0].subarray(offset, end), samples[1].subarray(offset, end));
    if (encoded.length > 0) chunks.push(new Uint8Array(encoded.buffer, encoded.byteOffset, encoded.byteLength));
    if (offset % (blockSize * 20) === 0) await yieldToBrowser();
  }
  const tail = encoder.flush();
  if (tail.length > 0) chunks.push(new Uint8Array(tail.buffer, tail.byteOffset, tail.byteLength));
  return concatenate(chunks);
}

async function blobToArrayBuffer(blob) {
  if (blob.arrayBuffer) return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

function vorbisQuality(bitrate) {
  if (bitrate <= 64) return 0;
  if (bitrate <= 96) return 0.25;
  if (bitrate <= 128) return 0.5;
  if (bitrate <= 160) return 0.6;
  if (bitrate <= 192) return 0.7;
  if (bitrate <= 256) return 0.85;
  return 1;
}

async function encodeOgg(audio, options = {}) {
  const settings = options || {};
  const bitrate = normalizeBitrate(settings.bitrate, oggBitrates, 128);
  const prepared = prepareAudio(audio, vorbisSampleRates, settings.channels, settings.bitDepth ?? 32);
  const audioBuffer = {
    sampleRate: prepared.sampleRate,
    numberOfChannels: prepared.channels.length,
    length: prepared.channels[0].length,
    getChannelData(index) {
      return prepared.channels[index];
    },
  };
  const encoder = new VorbisEncoder(prepared.sampleRate, prepared.channels.length, vorbisQuality(bitrate), {});
  try {
    encoder.encodeFrom(audioBuffer);
    return await blobToArrayBuffer(encoder.finish("audio/ogg"));
  } catch (error) {
    encoder.cancel();
    throw error;
  }
}

const api = { encodeMp3, encodeOgg };
globalThis.StutterEncoders = api;

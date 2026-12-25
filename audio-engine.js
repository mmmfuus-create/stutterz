(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.StutterAudio = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function numberOr(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function getDuration(audio) {
    return audio.channels[0].length / audio.sampleRate;
  }

  function assertAudio(audio) {
    if (!audio || !Number.isFinite(audio.sampleRate) || audio.sampleRate <= 0 || !Array.isArray(audio.channels) || audio.channels.length === 0) {
      throw new Error("Invalid audio data");
    }
    const length = audio.channels[0].length;
    if (length === 0 || audio.channels.some((channel) => !(channel instanceof Float32Array) || channel.length !== length)) {
      throw new Error("Invalid audio channels");
    }
  }

  function cloneAudio(audio) {
    assertAudio(audio);
    return {
      sampleRate: audio.sampleRate,
      channels: audio.channels.map((channel) => channel.slice()),
    };
  }

  function createDemoAudio(sampleRate, duration) {
    const rate = Math.round(Number(sampleRate) || 44100);
    const seconds = clamp(Number(duration) || 8, 1, 30);
    const length = Math.floor(rate * seconds);
    const left = new Float32Array(length);
    const right = new Float32Array(length);
    const notes = [110, 130.81, 164.81, 146.83];
    let noiseState = 0x51f15eed;

    function noise() {
      noiseState = (Math.imul(noiseState, 1664525) + 1013904223) >>> 0;
      return (noiseState / 4294967296) * 2 - 1;
    }

    for (let index = 0; index < length; index += 1) {
      const time = index / rate;
      const beatTime = time % 0.5;
      const kickEnvelope = Math.exp(-beatTime * 17);
      const kickPhase = 2 * Math.PI * (48 * beatTime + (95 * (1 - Math.exp(-beatTime * 24))) / 24);
      const kick = Math.sin(kickPhase) * kickEnvelope * 0.32;
      const hatTime = time % 0.25;
      const hat = noise() * Math.exp(-hatTime * 55) * 0.055;
      const bar = Math.floor(time / 2) % notes.length;
      const bass = Math.sin(2 * Math.PI * (notes[bar] / 2) * time) * 0.12 * (0.65 + 0.35 * Math.sin(2 * Math.PI * 0.5 * time));
      const step = Math.floor(time * 4) % 4;
      const arpFrequency = notes[(bar + step) % notes.length] * 2;
      const arp = Math.sin(2 * Math.PI * arpFrequency * time) * Math.exp(-hatTime * 10) * 0.07;
      const pad = Math.sin(2 * Math.PI * notes[bar] * time) * 0.025 + Math.sin(2 * Math.PI * notes[bar] * 1.5 * time) * 0.012;
      const fade = clamp(Math.min(time / 0.08, (seconds - time) / 0.12), 0, 1);
      const mono = kick + hat + bass + arp + pad;
      const stereoWidth = Math.sin(2 * Math.PI * 0.5 * time) * 0.015;
      left[index] = Math.tanh((mono + stereoWidth) * fade * 1.25);
      right[index] = Math.tanh((kick * 0.92 + hat * 0.8 + bass + arp * 0.9 + pad - stereoWidth) * fade * 1.25);
    }

    return { sampleRate: rate, channels: [left, right] };
  }

  function prepareRegions(audio, settings) {
    const duration = getDuration(audio);
    const sourceRegions = Array.isArray(settings.regions)
      ? settings.regions
      : [{
          start: settings.start,
          end: settings.end,
          speed: settings.speed,
          slice: settings.sliceSeconds ?? settings.slice,
          repeats: settings.repeats,
          mode: settings.mode,
        }];
    if (sourceRegions.length === 0) {
      throw new Error("Add at least one region");
    }
    const regions = sourceRegions.map((source) => {
      const region = source || {};
      const start = clamp(numberOr(region.start, 0), 0, duration);
      const end = clamp(numberOr(region.end, duration), 0, duration);
      if (end <= start) {
        throw new Error("The end of a region must be greater than its start");
      }
      const mode = region.mode || settings.mode || "forward";
      if (!["forward", "reverse", "alternate"].includes(mode)) {
        throw new Error("Unknown stutter mode");
      }
      return {
        start,
        end,
        speed: clamp(numberOr(region.speed, numberOr(settings.speed, 1)), 0.25, 4),
        slice: clamp(numberOr(region.slice, numberOr(settings.sliceSeconds ?? settings.slice, 0.12)), 0.005, duration),
        repeats: clamp(Math.floor(numberOr(region.repeats, numberOr(settings.repeats, 1))), 1, 16),
        mode,
      };
    }).sort((first, second) => first.start - second.start);

    let previousEnd = 0;
    return regions.map((region) => {
      const startSample = Math.floor(region.start * audio.sampleRate);
      const endSample = Math.min(audio.channels[0].length, Math.ceil(region.end * audio.sampleRate));
      if (endSample <= startSample || startSample < previousEnd) {
        throw new Error("Regions must be valid and cannot overlap");
      }
      previousEnd = endSample;
      return { ...region, startSample, endSample };
    });
  }

  function resampleChunk(channel, start, end, speed, reverse) {
    const inputLength = end - start;
    const outputLength = Math.max(1, Math.round(inputLength / speed));
    const output = new Float32Array(outputLength);
    for (let index = 0; index < outputLength; index += 1) {
      const position = reverse ? inputLength - 1 - index * speed : index * speed;
      const clamped = clamp(position, 0, inputLength - 1);
      const lower = Math.floor(clamped);
      const upper = Math.min(lower + 1, inputLength - 1);
      const fraction = clamped - lower;
      output[index] = channel[start + lower] * (1 - fraction) + channel[start + upper] * fraction;
    }
    return output;
  }

  function regionPieces(channel, region, sampleRate) {
    const pieces = [];
    const chunkSize = Math.max(1, Math.floor(region.slice * sampleRate));
    for (let chunkStart = region.startSample; chunkStart < region.endSample; chunkStart += chunkSize) {
      const chunkEnd = Math.min(chunkStart + chunkSize, region.endSample);
      const forward = resampleChunk(channel, chunkStart, chunkEnd, region.speed, false);
      const reverse = region.mode === "forward" ? null : resampleChunk(channel, chunkStart, chunkEnd, region.speed, true);
      for (let repeat = 0; repeat < region.repeats; repeat += 1) {
        const useReverse = region.mode === "reverse" || (region.mode === "alternate" && repeat % 2 === 1);
        pieces.push(useReverse ? reverse : forward);
      }
    }
    return pieces;
  }

  function applyStutter(audio, options) {
    assertAudio(audio);
    const settings = options || {};
    const regions = prepareRegions(audio, settings);
    const inputLength = audio.channels[0].length;
    const outputChannels = audio.channels.map((channel) => {
      const pieces = [];
      let outputLength = 0;
      let cursor = 0;
      const append = (piece) => {
        pieces.push(piece);
        outputLength += piece.length;
      };

      for (const region of regions) {
        if (region.startSample > cursor) {
          append(channel.subarray(cursor, region.startSample));
        }
        for (const piece of regionPieces(channel, region, audio.sampleRate)) {
          append(piece);
        }
        cursor = region.endSample;
      }
      if (cursor < inputLength) {
        append(channel.subarray(cursor));
      }
      if (!Number.isSafeInteger(outputLength)) {
        throw new Error("Processed audio is too large");
      }
      const output = new Float32Array(outputLength);
      let offset = 0;
      for (const piece of pieces) {
        output.set(piece, offset);
        offset += piece.length;
      }
      return output;
    });
    return { sampleRate: audio.sampleRate, channels: outputChannels };
  }

  function applyBitcrusher(audio, options) {
    assertAudio(audio);
    const settings = options || {};
    const bits = clamp(Math.floor(numberOr(settings.bits, 8)), 2, 16);
    const downsample = clamp(Math.floor(numberOr(settings.downsample, 4)), 1, 64);
    const negativeScale = 2 ** (bits - 1);
    const positiveScale = negativeScale - 1;
    const channels = audio.channels.map((channel) => {
      const output = new Float32Array(channel.length);
      for (let index = 0; index < channel.length; index += 1) {
        const sourceIndex = Math.min(channel.length - 1, Math.floor(index / downsample) * downsample);
        const sample = clamp(channel[sourceIndex], -1, 1);
        const scaled = sample < 0 ? sample * negativeScale : sample * positiveScale;
        const quantized = Math.round(scaled);
        output[index] = quantized < 0 ? quantized / negativeScale : quantized / positiveScale;
      }
      return output;
    });
    return { sampleRate: audio.sampleRate, channels };
  }

  function getWaveformPeaks(audio, requestedCount) {
    assertAudio(audio);
    const count = Math.max(1, Math.floor(Number(requestedCount) || 1000));
    const length = audio.channels[0].length;
    const peaks = new Array(count);
    for (let bucket = 0; bucket < count; bucket += 1) {
      const start = Math.floor((bucket * length) / count);
      const end = Math.max(start + 1, Math.floor(((bucket + 1) * length) / count));
      let min = Infinity;
      let max = -Infinity;
      for (let index = start; index < end && index < length; index += 1) {
        let sample = 0;
        for (const channel of audio.channels) {
          sample += channel[index] / audio.channels.length;
        }
        min = Math.min(min, sample);
        max = Math.max(max, sample);
      }
      peaks[bucket] = [min, max];
    }
    return peaks;
  }

  function encodeWav(audio) {
    assertAudio(audio);
    const channelCount = audio.channels.length;
    const frames = audio.channels[0].length;
    const bytesPerSample = 2;
    const dataSize = frames * channelCount * bytesPerSample;
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    function writeText(offset, text) {
      for (let index = 0; index < text.length; index += 1) {
        view.setUint8(offset + index, text.charCodeAt(index));
      }
    }

    writeText(0, "RIFF");
    view.setUint32(4, 36 + dataSize, true);
    writeText(8, "WAVE");
    writeText(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channelCount, true);
    view.setUint32(24, audio.sampleRate, true);
    view.setUint32(28, audio.sampleRate * channelCount * bytesPerSample, true);
    view.setUint16(32, channelCount * bytesPerSample, true);
    view.setUint16(34, 16, true);
    writeText(36, "data");
    view.setUint32(40, dataSize, true);

    let offset = 44;
    for (let frame = 0; frame < frames; frame += 1) {
      for (const channel of audio.channels) {
        const sample = clamp(channel[frame], -1, 1);
        view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
        offset += bytesPerSample;
      }
    }
    return buffer;
  }

  return {
    applyBitcrusher,
    applyStutter,
    cloneAudio,
    createDemoAudio,
    encodeWav,
    getDuration,
    getWaveformPeaks,
  };
});

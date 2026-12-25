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
    let noiseState = 0x51f15eED;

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

  function applyStutter(audio, options) {
    assertAudio(audio);
    const settings = options || {};
    const duration = getDuration(audio);
    const start = clamp(Number(settings.start) || 0, 0, duration);
    const requestedEnd = Number(settings.end);
    const end = Number.isFinite(requestedEnd) ? clamp(requestedEnd, 0, duration) : duration;
    if (end <= start) {
      throw new Error("The end of the region must be greater than its start");
    }
    const sliceSeconds = clamp(Number(settings.sliceSeconds ?? settings.slice) || 0.12, 0.005, duration);
    const repeats = clamp(Math.floor(Number(settings.repeats) || 1), 1, 8);
    const mode = settings.mode || "forward";
    if (!["forward", "reverse", "alternate"].includes(mode)) {
      throw new Error("Unknown stutter mode");
    }

    const sampleRate = audio.sampleRate;
    const inputLength = audio.channels[0].length;
    const regionStart = Math.floor(start * sampleRate);
    const regionEnd = Math.min(inputLength, Math.ceil(end * sampleRate));
    const regionLength = regionEnd - regionStart;
    if (regionLength < 1) {
      throw new Error("The selected region is too short");
    }
    const chunkSize = Math.max(1, Math.floor(sliceSeconds * sampleRate));
    const outputLength = inputLength + regionLength * (repeats - 1);
    const outputChannels = audio.channels.map((channel) => {
      const output = new Float32Array(outputLength);
      output.set(channel.subarray(0, regionStart), 0);
      output.set(channel.subarray(regionEnd), regionStart + regionLength * repeats);

      for (let chunkStart = regionStart; chunkStart < regionEnd; chunkStart += chunkSize) {
        const chunkEnd = Math.min(chunkStart + chunkSize, regionEnd);
        const chunkLength = chunkEnd - chunkStart;
        const repeatedChunkStart = regionStart + (chunkStart - regionStart) * repeats;
        for (let repeat = 0; repeat < repeats; repeat += 1) {
          const destination = repeatedChunkStart + repeat * chunkLength;
          const reverseChunk = mode === "reverse" || (mode === "alternate" && repeat % 2 === 1);
          if (reverseChunk) {
            for (let offset = 0; offset < chunkLength; offset += 1) {
              output[destination + offset] = channel[chunkEnd - 1 - offset];
            }
          } else {
            output.set(channel.subarray(chunkStart, chunkEnd), destination);
          }
        }
      }
      return output;
    });

    return { sampleRate, channels: outputChannels };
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
    applyStutter,
    cloneAudio,
    createDemoAudio,
    encodeWav,
    getDuration,
    getWaveformPeaks,
  };
});

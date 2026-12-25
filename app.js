(() => {
  "use strict";

  const engine = window.StutterAudio;
  const byId = (id) => document.getElementById(id);
  const ui = {
    appStatus: byId("app-status"),
    uploadButton: byId("upload-button"),
    demoButton: byId("demo-button"),
    fileInput: byId("file-input"),
    sourceName: byId("source-name"),
    sourceMeta: byId("source-meta"),
    sourceKind: byId("source-kind"),
    waveform: byId("waveform"),
    originalMode: byId("original-mode"),
    processedMode: byId("processed-mode"),
    playButton: byId("play-button"),
    playLabel: byId("play-label"),
    rewindButton: byId("rewind-button"),
    stopButton: byId("stop-button"),
    transportStatus: byId("transport-status"),
    currentTime: byId("current-time"),
    duration: byId("duration"),
    scopeAll: byId("scope-all"),
    scopeCustom: byId("scope-custom"),
    allSettings: byId("all-settings"),
    customSettings: byId("custom-settings"),
    allSpeed: byId("all-speed"),
    sliceControl: byId("slice-control"),
    repeatsControl: byId("repeats-control"),
    compactControls: byId("compact-controls"),
    regionList: byId("region-list"),
    regionEmpty: byId("region-empty"),
    addRegion: byId("add-region"),
    sliceRange: byId("slice-range"),
    sliceValue: byId("slice-value"),
    repeatsRange: byId("repeats-range"),
    repeatsValue: byId("repeats-value"),
    modeSelect: byId("mode-select"),
    bitcrusherEnabled: byId("bitcrusher-enabled"),
    bitcrusherBits: byId("bitcrusher-bits"),
    bitcrusherDownsample: byId("bitcrusher-downsample"),
    applyEffect: byId("apply-effect"),
    applyBitcrusher: byId("apply-bitcrusher"),
    resetEffect: byId("reset-effect"),
    exportStatus: byId("export-status"),
    mp3BitDepth: byId("mp3-bit-depth"),
    mp3Channels: byId("mp3-channels"),
    mp3Bitrate: byId("mp3-bitrate"),
    oggBitDepth: byId("ogg-bit-depth"),
    oggChannels: byId("ogg-channels"),
    oggQuality: byId("ogg-quality"),
    exportButtons: Array.from(document.querySelectorAll("[data-export-format]")),
  };

  const state = {
    original: null,
    processed: null,
    mode: "original",
    scope: "all",
    sourceName: "",
    sourceKind: "DEMO",
    regions: [],
    activeRegionId: null,
    nextRegionId: 1,
    playhead: 0,
    playing: false,
    context: null,
    sourceNode: null,
    startedAt: 0,
    startedOffset: 0,
    waveformAudio: null,
    waveformPeaks: [],
    waveformCount: 0,
    drag: null,
    exporting: false,
  };

  const speedValues = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function durationOf(audio) {
    return audio ? engine.getDuration(audio) : 0;
  }

  function activeAudio() {
    return state.mode === "processed" && state.processed ? state.processed : state.original;
  }

  function formatTime(value) {
    const seconds = Number.isFinite(value) ? Math.max(0, value) : 0;
    const minutes = Math.floor(seconds / 60);
    const wholeSeconds = Math.floor(seconds % 60);
    const milliseconds = Math.floor((seconds % 1) * 1000);
    return `${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")}.${String(milliseconds).padStart(3, "0")}`;
  }

  function setStatus(message, isError = false) {
    ui.appStatus.textContent = message;
    ui.appStatus.classList.toggle("is-error", isError);
  }

  function setPlayIcon(playing) {
    const icon = ui.playButton.querySelector("svg");
    icon.innerHTML = playing
      ? '<rect x="7" y="5" width="3.5" height="14" rx="1"></rect><rect x="13.5" y="5" width="3.5" height="14" rx="1"></rect>'
      : '<path d="M8 5l11 7-11 7V5z"></path>';
    icon.classList.add("play-icon");
  }

  function updateTransport() {
    const audio = activeAudio();
    ui.currentTime.textContent = formatTime(state.playhead);
    ui.duration.textContent = formatTime(durationOf(audio));
    ui.playLabel.textContent = state.playing ? "Pause" : "Play";
    ui.playButton.setAttribute("aria-label", state.playing ? "Пауза" : "Воспроизвести");
    ui.playButton.classList.toggle("is-playing", state.playing);
    ui.transportStatus.textContent = state.playing ? "PLAYING" : "READY";
    ui.playButton.disabled = !audio;
    ui.rewindButton.disabled = !audio;
    ui.stopButton.disabled = !audio;
    setPlayIcon(state.playing);
  }

  function updateMode() {
    const hasProcessed = Boolean(state.processed);
    const isProcessed = state.mode === "processed" && hasProcessed;
    const encodersReady = Boolean(window.StutterEncoders);
    ui.originalMode.classList.toggle("is-active", !isProcessed);
    ui.processedMode.classList.toggle("is-active", isProcessed);
    ui.originalMode.setAttribute("aria-pressed", String(!isProcessed));
    ui.processedMode.setAttribute("aria-pressed", String(isProcessed));
    ui.processedMode.disabled = !hasProcessed;
    ui.resetEffect.disabled = !hasProcessed;
    ui.applyEffect.disabled = !state.original;
    ui.exportStatus.textContent = isProcessed ? "Версия со stutter-эффектом" : "Выбран исходный audio";
    ui.exportButtons.forEach((button) => {
      const needsEncoder = button.dataset.exportFormat !== "wav";
      button.disabled = !activeAudio() || state.exporting || (needsEncoder && !encodersReady);
    });
    updateBitcrusherSettings();
  }

  function updateSourceInfo() {
    const audio = state.original;
    if (!audio) {
      ui.sourceName.textContent = "Аудио не выбрано";
      ui.sourceMeta.textContent = "Загрузи файл или сгенерируй демо";
      ui.duration.textContent = "00:00.000";
      return;
    }
    const channels = audio.channels.length === 1 ? "Mono" : "Stereo";
    ui.sourceName.textContent = state.sourceName;
    ui.sourceName.title = state.sourceName;
    ui.sourceMeta.textContent = `${formatTime(durationOf(audio))} / ${(audio.sampleRate / 1000).toFixed(1)} kHz / ${channels}`;
    ui.sourceKind.textContent = state.sourceKind;
  }

  function updateScope() {
    const all = state.scope === "all";
    ui.scopeAll.classList.toggle("is-active", all);
    ui.scopeCustom.classList.toggle("is-active", !all);
    ui.scopeAll.setAttribute("aria-pressed", String(all));
    ui.scopeCustom.setAttribute("aria-pressed", String(!all));
    ui.allSettings.hidden = !all;
    ui.customSettings.hidden = all;
    ui.sliceControl.hidden = !all;
    ui.repeatsControl.hidden = !all;
    ui.compactControls.classList.toggle("direction-only", !all);
  }

  function updateControlOutputs() {
    ui.sliceValue.textContent = `${ui.sliceRange.value} ms`;
    ui.repeatsValue.textContent = `${ui.repeatsRange.value}×`;
  }

  function bitcrusherOptions() {
    return {
      bits: Number(ui.bitcrusherBits.value),
      downsample: Number(ui.bitcrusherDownsample.value),
    };
  }

  function updateBitcrusherSettings() {
    ui.bitcrusherEnabled.disabled = !state.original;
    const disabled = !state.original || !ui.bitcrusherEnabled.checked;
    ui.bitcrusherBits.disabled = disabled;
    ui.bitcrusherDownsample.disabled = disabled;
    ui.applyBitcrusher.disabled = !state.original;
  }

  function speedOptions(selected) {
    return speedValues.map((value) => `<option value="${value}"${Number(selected) === value ? " selected" : ""}>${value}×</option>`).join("");
  }

  function regionById(id) {
    return state.regions.find((region) => region.id === id);
  }

  function updateRegionSelection() {
    ui.regionList.querySelectorAll(".region-row").forEach((row) => {
      row.classList.toggle("is-active", Number(row.dataset.regionId) === state.activeRegionId);
    });
  }

  function renderRegionList() {
    ui.regionList.textContent = "";
    const duration = durationOf(state.original);
    state.regions.forEach((region, index) => {
      const row = document.createElement("div");
      row.className = "region-row";
      row.dataset.regionId = String(region.id);
      row.classList.toggle("is-active", region.id === state.activeRegionId);
      row.innerHTML = `
        <div class="region-row-top">
          <button class="region-select" type="button" data-action="select">Фрагмент ${index + 1}</button>
          <button class="region-remove" type="button" data-action="remove" aria-label="Удалить фрагмент"${state.regions.length === 1 ? " disabled" : ""}>×</button>
        </div>
        <div class="region-fields">
          <label><span>start, sec</span><input data-field="start" type="number" min="0" step="0.001" inputmode="decimal" /></label>
          <label><span>end, sec</span><input data-field="end" type="number" min="0" step="0.001" inputmode="decimal" /></label>
          <label><span>speed</span><select data-field="speed">${speedOptions(region.speed)}</select></label>
        </div>
        <div class="region-fields region-fields-effect">
          <label><span>куск, ms</span><input data-field="slice" type="number" min="20" max="1000" step="10" inputmode="numeric" /></label>
          <label><span>повторов</span><input data-field="repeats" type="number" min="2" max="16" step="1" inputmode="numeric" /></label>
        </div>`;
      row.querySelector("[data-field='start']").value = region.start.toFixed(3);
      row.querySelector("[data-field='end']").value = region.end.toFixed(3);
      row.querySelector("[data-field='start']").max = duration.toFixed(3);
      row.querySelector("[data-field='end']").max = duration.toFixed(3);
      row.querySelector("[data-field='slice']").value = region.slice ?? ui.sliceRange.value;
      row.querySelector("[data-field='repeats']").value = region.repeats ?? ui.repeatsRange.value;
      ui.regionList.appendChild(row);
    });
    ui.regionEmpty.hidden = state.regions.length > 0;
    ui.addRegion.disabled = !state.original;
  }

  function updateAll() {
    updateScope();
    updateSourceInfo();
    updateMode();
    updateTransport();
    updateControlOutputs();
    renderRegionList();
    drawWaveform();
  }

  function makeRegion(start, end, speed = 1) {
    const region = {
      id: state.nextRegionId,
      start,
      end,
      speed,
      slice: Number(ui.sliceRange.value),
      repeats: Number(ui.repeatsRange.value),
    };
    state.nextRegionId += 1;
    return region;
  }

  function setSource(audio, name, kind) {
    stopSource();
    state.original = audio;
    state.processed = null;
    state.mode = "original";
    state.scope = "all";
    state.sourceName = name;
    state.sourceKind = kind;
    state.regions = [];
    state.activeRegionId = null;
    state.nextRegionId = 1;
    state.playhead = 0;
    state.waveformAudio = null;
    state.waveformPeaks = [];
    updateAll();
  }

  function loadDemo() {
    try {
      const audio = engine.createDemoAudio(44100, 8);
      setSource(audio, "neon_service_demo.wav", "DEMO");
      setStatus("Демо готово. Выбери весь файл или добавь таймкоды");
    } catch (error) {
      setStatus(`Не удалось создать демо: ${error.message}`, true);
    }
  }

  function setScope(scope) {
    if (scope === state.scope) return;
    stopSource();
    state.scope = scope;
    state.mode = "original";
    state.playhead = 0;
    state.drag = null;
    if (scope === "custom" && state.regions.length === 0 && state.original) {
      const region = makeRegion(0, Math.min(1, durationOf(state.original)), 1);
      state.regions.push(region);
      state.activeRegionId = region.id;
    }
    updateAll();
  }

  function addRegion() {
    if (!state.original) return;
    const duration = durationOf(state.original);
    const sorted = [...state.regions].sort((first, second) => first.start - second.start);
    let cursor = 0;
    let candidate = null;
    for (const region of sorted) {
      const start = clamp(Number(region.start) || 0, 0, duration);
      const end = clamp(Number(region.end) || 0, 0, duration);
      if (start - cursor >= 0.05) {
        candidate = { start: cursor, end: Math.min(cursor + 1, start) };
        break;
      }
      cursor = Math.max(cursor, end);
    }
    if (!candidate && duration - cursor >= 0.05) {
      candidate = { start: cursor, end: Math.min(cursor + 1, duration) };
    }
    if (!candidate) {
      setStatus("Нет свободного интервала. Укороти существующий таймкод", true);
      return;
    }
    const region = makeRegion(candidate.start, candidate.end, 1);
    state.regions.push(region);
    state.regions.sort((first, second) => first.start - second.start);
    state.activeRegionId = region.id;
    renderRegionList();
    drawWaveform();
    setStatus("Таймкод добавлен. Укажи секунды и скорость");
  }

  function removeRegion(id) {
    if (state.regions.length <= 1) {
      setStatus("Должен остаться хотя бы один таймкод", true);
      return;
    }
    state.regions = state.regions.filter((region) => region.id !== id);
    state.activeRegionId = state.regions[0].id;
    renderRegionList();
    drawWaveform();
  }

  function readRegions() {
    if (state.scope === "all") {
      return [{ start: 0, end: durationOf(state.original), speed: Number(ui.allSpeed.value) }];
    }
    if (state.regions.length === 0) throw new Error("Добавь хотя бы один таймкод");
    const regions = state.regions.map((region) => ({
      start: Number(region.start),
      end: Number(region.end),
      speed: Number(region.speed),
      slice: Number(region.slice) / 1000,
      repeats: Number(region.repeats),
    }));
    for (const region of regions) {
      if (!Number.isFinite(region.slice) || region.slice < 0.02 || region.slice > 1) {
        throw new Error("Длительность куска должна быть от 20 до 1000 ms");
      }
      if (!Number.isInteger(region.repeats) || region.repeats < 2 || region.repeats > 16) {
        throw new Error("Количество повторов должно быть от 2 до 16");
      }
    }
    return regions;
  }

  function ensureContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("Web Audio API не поддерживается этим браузером");
    if (!state.context) state.context = new AudioContextClass();
    return state.context;
  }

  function decodeAudio(context, data) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const success = (buffer) => {
        if (settled) return;
        settled = true;
        resolve(buffer);
      };
      const failure = (error) => {
        if (settled) return;
        settled = true;
        reject(error);
      };
      try {
        const result = context.decodeAudioData(data, success, failure);
        if (result && typeof result.then === "function") result.then(success, failure);
      } catch (error) {
        failure(error);
      }
    });
  }

  function readFileData(file) {
    if (file.arrayBuffer) return file.arrayBuffer();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file);
    });
  }

  async function loadFile(file) {
    if (!file) return;
    setStatus(`Декодируем ${file.name}...`);
    try {
      const context = ensureContext();
      if (context.state === "suspended") await context.resume();
      const data = await readFileData(file);
      const buffer = await decodeAudio(context, data);
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index).slice());
      setSource({ sampleRate: buffer.sampleRate, channels }, file.name, "LOADED");
      setStatus("Аудио загружено. Выбери область стutter");
    } catch (error) {
      setStatus(`Не удалось открыть файл: ${error.message}`, true);
    } finally {
      ui.fileInput.value = "";
    }
  }

  function stopSource() {
    const node = state.sourceNode;
    state.sourceNode = null;
    state.playing = false;
    if (node) {
      node.onended = null;
      try {
        node.stop();
      } catch {}
      node.disconnect();
    }
  }

  function currentPlayhead() {
    if (!state.playing || !state.context) return state.playhead;
    const elapsed = state.context.currentTime - state.startedAt;
    return Math.min(durationOf(activeAudio()), state.startedOffset + Math.max(0, elapsed));
  }

  function startPlayback(context) {
    const audio = activeAudio();
    if (!audio) return;
    stopSource();
    const duration = durationOf(audio);
    if (state.playhead >= duration - 0.001) state.playhead = 0;
    const buffer = context.createBuffer(audio.channels.length, audio.channels[0].length, audio.sampleRate);
    audio.channels.forEach((channel, index) => {
      if (buffer.copyToChannel) buffer.copyToChannel(channel, index);
      else buffer.getChannelData(index).set(channel);
    });
    const node = context.createBufferSource();
    node.buffer = buffer;
    node.connect(context.destination);
    state.sourceNode = node;
    state.startedAt = context.currentTime;
    state.startedOffset = state.playhead;
    node.onended = () => {
      if (state.sourceNode !== node) return;
      state.sourceNode = null;
      state.playing = false;
      state.playhead = 0;
      updateTransport();
      drawWaveform();
    };
    node.start(0, state.playhead);
    state.playing = true;
    updateTransport();
    drawWaveform();
  }

  async function togglePlayback() {
    if (state.playing) {
      state.playhead = currentPlayhead();
      stopSource();
      updateTransport();
      drawWaveform();
      return;
    }
    try {
      const context = ensureContext();
      if (context.state === "suspended") await context.resume();
      startPlayback(context);
    } catch (error) {
      setStatus(`Не удалось запустить воспроизведение: ${error.message}`, true);
    }
  }

  function stopPlayback() {
    stopSource();
    state.playhead = 0;
    updateTransport();
    drawWaveform();
  }

  function seek(time) {
    stopSource();
    state.playhead = clamp(time, 0, durationOf(activeAudio()));
    updateTransport();
    drawWaveform();
  }

  function setMode(mode) {
    if (mode === "processed" && !state.processed) return;
    stopSource();
    state.mode = mode;
    state.playhead = 0;
    state.drag = null;
    updateAll();
  }

  function getPeaks(audio, count) {
    if (state.waveformAudio !== audio || state.waveformCount !== count) {
      state.waveformAudio = audio;
      state.waveformCount = count;
      state.waveformPeaks = engine.getWaveformPeaks(audio, count);
    }
    return state.waveformPeaks;
  }

  function drawWaveform() {
    const canvas = ui.waveform;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const width = Math.floor(rect.width);
    const height = Math.floor(rect.height);
    const ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
    }
    const context = canvas.getContext("2d");
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const audio = activeAudio();
    if (!audio) return;
    const duration = durationOf(audio);
    const middle = height / 2;
    const amplitude = height * 0.38;
    const peaks = getPeaks(audio, Math.max(80, Math.floor(width / 3)));

    context.strokeStyle = state.mode === "processed" ? "#a895ff" : "#77d9e8";
    context.lineWidth = 1;
    context.globalAlpha = 0.82;
    context.beginPath();
    peaks.forEach((peak, index) => {
      const x = peaks.length === 1 ? 0 : (index / (peaks.length - 1)) * width;
      context.moveTo(x, middle - peak[1] * amplitude);
      context.lineTo(x, middle - peak[0] * amplitude);
    });
    context.stroke();
    context.globalAlpha = 1;

    if (state.mode === "original") {
      const regions = state.scope === "all" ? [{ start: 0, end: duration, id: null }] : state.regions;
      regions.forEach((region) => {
        const start = clamp(Number(region.start) || 0, 0, duration);
        const end = clamp(Number(region.end) || 0, 0, duration);
        if (end <= start) return;
        const startX = (start / duration) * width;
        const endX = (end / duration) * width;
        const active = region.id === null || region.id === state.activeRegionId;
        context.fillStyle = active ? "rgba(198, 243, 107, 0.16)" : "rgba(168, 149, 255, 0.10)";
        context.fillRect(startX, 0, Math.max(1, endX - startX), height);
        context.strokeStyle = active ? "rgba(198, 243, 107, 0.72)" : "rgba(168, 149, 255, 0.45)";
        context.beginPath();
        context.moveTo(startX, 0);
        context.lineTo(startX, height);
        context.moveTo(endX, 0);
        context.lineTo(endX, height);
        context.stroke();
      });
    }

    const playheadX = clamp(state.playhead / duration, 0, 1) * width;
    context.strokeStyle = "#f1f3f7";
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(playheadX, 0);
    context.lineTo(playheadX, height);
    context.stroke();
  }

  function waveformTime(event) {
    const rect = ui.waveform.getBoundingClientRect();
    const ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    return ratio * durationOf(activeAudio());
  }

  function applyEffect() {
    if (!state.original) return;
    stopSource();
    state.playhead = 0;
    try {
      let result = engine.applyStutter(state.original, {
        regions: readRegions(),
        slice: Number(ui.sliceRange.value) / 1000,
        repeats: Number(ui.repeatsRange.value),
        mode: ui.modeSelect.value,
      });
      if (ui.bitcrusherEnabled.checked) {
        result = engine.applyBitcrusher(result, bitcrusherOptions());
      }
      state.processed = result;
      state.mode = "processed";
      state.waveformAudio = null;
      updateAll();
      setStatus(ui.bitcrusherEnabled.checked ? "Stutter + bitcrusher применены. Можно экспортировать результат" : "Stutter применён. Можно сравнить версии или экспортировать результат");
    } catch (error) {
      setStatus(`Проверь таймкоды: ${error.message}`, true);
    }
  }

  function applyBitcrusherOnly() {
    if (!state.original) return;
    stopSource();
    state.playhead = 0;
    try {
      state.processed = engine.applyBitcrusher(state.original, bitcrusherOptions());
      state.mode = "processed";
      state.waveformAudio = null;
      updateAll();
      setStatus("Bitcrusher применён к исходному audio. Можно экспортировать результат");
    } catch (error) {
      setStatus(`Не удалось применить bitcrusher: ${error.message}`, true);
    }
  }

  function resetEffect() {
    if (!state.processed) return;
    stopSource();
    state.processed = null;
    state.mode = "original";
    state.playhead = 0;
    state.waveformAudio = null;
    updateAll();
    setStatus("Эффект сброшен, исходник восстановлен");
  }

  function exportSettings(format) {
    if (format === "mp3") {
      return {
        bitDepth: Number(ui.mp3BitDepth.value),
        channels: ui.mp3Channels.value,
        bitrate: Number(ui.mp3Bitrate.value),
      };
    }
    return {
      bitDepth: Number(ui.oggBitDepth.value),
      channels: ui.oggChannels.value,
      bitrate: Number(ui.oggQuality.value),
    };
  }

  async function exportAudio(format) {
    const audio = activeAudio();
    if (!audio || state.exporting) return;
    state.exporting = true;
    updateMode();
    setStatus(`Кодируем ${format.toUpperCase()}... Это может занять несколько секунд`);
    try {
      let data;
      let mime;
      if (format === "wav") {
        data = engine.encodeWav(audio);
        mime = "audio/wav";
      } else {
        const encoders = window.StutterEncoders;
        if (!encoders) throw new Error("Encoder не загрузился");
        const settings = exportSettings(format);
        data = format === "mp3" ? await encoders.encodeMp3(audio, settings) : await encoders.encodeOgg(audio, settings);
        mime = format === "mp3" ? "audio/mpeg" : "audio/ogg";
      }
      const blob = new Blob([data], { type: mime });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `stutterz-${state.mode === "processed" ? "glitch" : "original"}.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`${format.toUpperCase()}-файл готов к скачиванию`);
    } catch (error) {
      setStatus(`Не удалось экспортировать ${format.toUpperCase()}: ${error.message}`, true);
    } finally {
      state.exporting = false;
      updateMode();
    }
  }

  function updateRegionField(event) {
    const field = event.target.dataset.field;
    const row = event.target.closest(".region-row");
    if (!field || !row) return;
    const region = regionById(Number(row.dataset.regionId));
    if (!region) return;
    region[field] = Number(event.target.value);
    state.activeRegionId = region.id;
    updateRegionSelection();
    drawWaveform();
  }

  function bindEvents() {
    ui.uploadButton.addEventListener("click", () => ui.fileInput.click());
    ui.demoButton.addEventListener("click", loadDemo);
    ui.fileInput.addEventListener("change", (event) => loadFile(event.target.files[0]));
    ui.playButton.addEventListener("click", togglePlayback);
    ui.stopButton.addEventListener("click", stopPlayback);
    ui.rewindButton.addEventListener("click", () => seek(0));
    ui.originalMode.addEventListener("click", () => setMode("original"));
    ui.processedMode.addEventListener("click", () => setMode("processed"));
    ui.scopeAll.addEventListener("click", () => setScope("all"));
    ui.scopeCustom.addEventListener("click", () => setScope("custom"));
    ui.addRegion.addEventListener("click", addRegion);
    ui.applyEffect.addEventListener("click", applyEffect);
    ui.applyBitcrusher.addEventListener("click", applyBitcrusherOnly);
    ui.bitcrusherEnabled.addEventListener("change", updateBitcrusherSettings);
    ui.resetEffect.addEventListener("click", resetEffect);
    ui.sliceRange.addEventListener("input", updateControlOutputs);
    ui.repeatsRange.addEventListener("input", updateControlOutputs);
    ui.exportButtons.forEach((button) => button.addEventListener("click", () => exportAudio(button.dataset.exportFormat)));

    ui.regionList.addEventListener("click", (event) => {
      const row = event.target.closest(".region-row");
      if (!row) return;
      const id = Number(row.dataset.regionId);
      if (event.target.closest("[data-action='remove']")) {
        removeRegion(id);
        return;
      }
      state.activeRegionId = id;
      updateRegionSelection();
      drawWaveform();
    });
    ui.regionList.addEventListener("input", updateRegionField);
    ui.regionList.addEventListener("change", updateRegionField);

    ui.waveform.addEventListener("pointerdown", (event) => {
      if (state.scope !== "custom" || state.mode !== "original" || !state.original || event.button !== 0) return;
      state.drag = { anchor: waveformTime(event), pointerId: event.pointerId, moved: false, regionId: state.activeRegionId };
      if (ui.waveform.setPointerCapture) ui.waveform.setPointerCapture(event.pointerId);
    });
    ui.waveform.addEventListener("pointermove", (event) => {
      if (!state.drag || state.drag.pointerId !== event.pointerId) return;
      const time = waveformTime(event);
      if (Math.abs(time - state.drag.anchor) < 0.015) return;
      state.drag.moved = true;
      const start = Math.min(state.drag.anchor, time);
      const end = Math.max(state.drag.anchor, time);
      const duration = durationOf(state.original);
      let region = regionById(state.drag.regionId);
      if (!region) {
        region = makeRegion(start, Math.min(duration, Math.max(end, start + 0.03)), 1);
        state.regions.push(region);
        state.drag.regionId = region.id;
        renderRegionList();
      }
      region.start = start;
      region.end = Math.min(duration, Math.max(end, start + 0.03));
      if (region.end <= region.start) region.start = Math.max(0, region.end - 0.03);
      state.activeRegionId = region.id;
      drawWaveform();
    });
    ui.waveform.addEventListener("pointerup", (event) => {
      if (!state.drag || state.drag.pointerId !== event.pointerId) return;
      const time = waveformTime(event);
      if (!state.drag.moved) seek(time);
      else renderRegionList();
      state.drag = null;
      drawWaveform();
    });
    ui.waveform.addEventListener("pointercancel", () => {
      state.drag = null;
      renderRegionList();
    });
    window.addEventListener("resize", drawWaveform);
  }

  function tick() {
    if (state.playing) {
      state.playhead = currentPlayhead();
      updateTransport();
      drawWaveform();
    }
    window.requestAnimationFrame(tick);
  }

  if (!engine) {
    setStatus("Audio engine не загрузился. Обнови страницу", true);
    return;
  }

  bindEvents();
  updateControlOutputs();
  loadDemo();
  window.requestAnimationFrame(tick);
})();

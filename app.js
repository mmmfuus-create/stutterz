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
    regionStart: byId("region-start"),
    regionEnd: byId("region-end"),
    sliceRange: byId("slice-range"),
    sliceValue: byId("slice-value"),
    repeatsRange: byId("repeats-range"),
    repeatsValue: byId("repeats-value"),
    modeSelect: byId("mode-select"),
    applyEffect: byId("apply-effect"),
    resetEffect: byId("reset-effect"),
    exportStatus: byId("export-status"),
    downloadButton: byId("download-button"),
  };

  const state = {
    original: null,
    processed: null,
    mode: "original",
    sourceName: "",
    sourceKind: "DEMO",
    selection: { start: 0, end: 0 },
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
  };

  const presets = {
    classic: { slice: 120, repeats: 3, mode: "forward" },
    chopped: { slice: 45, repeats: 5, mode: "alternate" },
    reverse: { slice: 250, repeats: 2, mode: "reverse" },
  };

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
    const duration = durationOf(audio);
    ui.currentTime.textContent = formatTime(state.playhead);
    ui.duration.textContent = formatTime(duration);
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
    ui.originalMode.classList.toggle("is-active", !isProcessed);
    ui.processedMode.classList.toggle("is-active", isProcessed);
    ui.originalMode.setAttribute("aria-pressed", String(!isProcessed));
    ui.processedMode.setAttribute("aria-pressed", String(isProcessed));
    ui.processedMode.disabled = !hasProcessed;
    ui.resetEffect.disabled = !hasProcessed;
    ui.exportStatus.textContent = isProcessed ? "Версия со stutter-эффектом" : "Выбран исходный audio";
    ui.downloadButton.disabled = !activeAudio();
  }

  function updateSourceInfo() {
    const audio = state.original;
    if (!audio) {
      ui.sourceName.textContent = "Аудио не выбрано";
      ui.sourceMeta.textContent = "Загрузи файл или сгенерируй демо";
      ui.duration.textContent = "00:00.000";
      return;
    }
    const duration = durationOf(audio);
    const channels = audio.channels.length === 1 ? "Mono" : "Stereo";
    ui.sourceName.textContent = state.sourceName;
    ui.sourceName.title = state.sourceName;
    ui.sourceMeta.textContent = `${formatTime(duration)} / ${(audio.sampleRate / 1000).toFixed(1)} kHz / ${channels}`;
    ui.sourceKind.textContent = state.sourceKind;
    ui.regionStart.max = duration.toFixed(2);
    ui.regionEnd.max = duration.toFixed(2);
  }

  function syncRegionInputs() {
    ui.regionStart.value = state.selection.start.toFixed(2);
    ui.regionEnd.value = state.selection.end.toFixed(2);
  }

  function updateControlOutputs() {
    ui.sliceValue.textContent = `${ui.sliceRange.value} ms`;
    ui.repeatsValue.textContent = `${ui.repeatsRange.value}×`;
  }

  function updateAll() {
    updateSourceInfo();
    updateMode();
    updateTransport();
    updateControlOutputs();
    drawWaveform();
  }

  function setSource(audio, name, kind) {
    stopSource();
    state.original = audio;
    state.processed = null;
    state.mode = "original";
    state.sourceName = name;
    state.sourceKind = kind;
    state.playhead = 0;
    state.selection = { start: 0, end: durationOf(audio) };
    state.waveformAudio = null;
    state.waveformPeaks = [];
    syncRegionInputs();
    updateAll();
  }

  function loadDemo() {
    try {
      const audio = engine.createDemoAudio(44100, 8);
      setSource(audio, "neon_service_demo.wav", "DEMO");
      setStatus("Демо готово. Настрой stutter или загрузи свой трек");
    } catch (error) {
      setStatus(`Не удалось создать демо: ${error.message}`, true);
    }
  }

  function ensureContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      throw new Error("Web Audio API не поддерживается этим браузером");
    }
    if (!state.context) {
      state.context = new AudioContextClass();
    }
    return state.context;
  }

  async function loadFile(file) {
    if (!file) return;
    setStatus(`Декодируем ${file.name}...`);
    try {
      const context = ensureContext();
      if (context.state === "suspended") {
        await context.resume();
      }
      const data = await file.arrayBuffer();
      const buffer = await context.decodeAudioData(data);
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) => buffer.getChannelData(index).slice());
      setSource({ sampleRate: buffer.sampleRate, channels }, file.name, "LOADED");
      setStatus("Аудио загружено и готово к обработке");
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
    audio.channels.forEach((channel, index) => buffer.copyToChannel(channel, index));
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
      const top = middle - peak[1] * amplitude;
      const bottom = middle - peak[0] * amplitude;
      context.moveTo(x, top);
      context.lineTo(x, bottom);
    });
    context.stroke();
    context.globalAlpha = 1;

    if (state.mode === "original" && state.selection.end > state.selection.start) {
      const startX = (state.selection.start / duration) * width;
      const endX = (state.selection.end / duration) * width;
      context.fillStyle = "rgba(198, 243, 107, 0.13)";
      context.fillRect(startX, 0, Math.max(1, endX - startX), height);
      context.strokeStyle = "rgba(198, 243, 107, 0.65)";
      context.beginPath();
      context.moveTo(startX, 0);
      context.lineTo(startX, height);
      context.moveTo(endX, 0);
      context.lineTo(endX, height);
      context.stroke();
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

  function readRegionInputs(showError = true) {
    if (!state.original) return null;
    const duration = durationOf(state.original);
    const start = Number(ui.regionStart.value);
    const end = Number(ui.regionEnd.value);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > duration || end <= start) {
      if (showError) setStatus("Проверь область: end должен быть больше start и не выходить за длительность", true);
      syncRegionInputs();
      return null;
    }
    state.selection = { start, end };
    return state.selection;
  }

  function applyEffect() {
    if (!state.original) return;
    const region = readRegionInputs();
    if (!region) return;
    stopSource();
    state.playhead = 0;
    try {
      state.processed = engine.applyStutter(state.original, {
        start: region.start,
        end: region.end,
        slice: Number(ui.sliceRange.value) / 1000,
        repeats: Number(ui.repeatsRange.value),
        mode: ui.modeSelect.value,
      });
      state.mode = "processed";
      state.waveformAudio = null;
      updateAll();
      setStatus("Stutter применён. Послушай версию с эффектом или экспортируй WAV");
    } catch (error) {
      setStatus(`Не удалось применить эффект: ${error.message}`, true);
    }
  }

  function resetEffect() {
    if (!state.processed) return;
    stopSource();
    state.processed = null;
    state.mode = "original";
    state.playhead = 0;
    state.selection = { start: 0, end: durationOf(state.original) };
    state.waveformAudio = null;
    syncRegionInputs();
    updateAll();
    setStatus("Эффект сброшен, исходник восстановлен");
  }

  function applyPreset(name) {
    const preset = presets[name];
    if (!preset) return;
    ui.sliceRange.value = preset.slice;
    ui.repeatsRange.value = preset.repeats;
    ui.modeSelect.value = preset.mode;
    document.querySelectorAll(".preset-button").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.preset === name);
    });
    updateControlOutputs();
    setStatus(`Пресет «${name}» задан. Нажми «Применить эффект»`);
  }

  function downloadWav() {
    const audio = activeAudio();
    if (!audio) return;
    try {
      const wav = engine.encodeWav(audio);
      const blob = new Blob([wav], { type: "audio/wav" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `stutterz-${state.mode === "processed" ? "glitch" : "original"}.wav`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus("WAV-файл подготовлен к скачиванию");
    } catch (error) {
      setStatus(`Не удалось экспортировать audio: ${error.message}`, true);
    }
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
    ui.applyEffect.addEventListener("click", applyEffect);
    ui.resetEffect.addEventListener("click", resetEffect);
    ui.downloadButton.addEventListener("click", downloadWav);
    ui.sliceRange.addEventListener("input", updateControlOutputs);
    ui.repeatsRange.addEventListener("input", updateControlOutputs);
    ui.regionStart.addEventListener("change", () => readRegionInputs());
    ui.regionEnd.addEventListener("change", () => readRegionInputs());
    document.querySelectorAll(".preset-button").forEach((button) => {
      button.addEventListener("click", () => applyPreset(button.dataset.preset));
    });

    ui.waveform.addEventListener("pointerdown", (event) => {
      if (state.mode !== "original" || !state.original || event.button !== 0) return;
      state.drag = { anchor: waveformTime(event), pointerId: event.pointerId, moved: false };
      ui.waveform.setPointerCapture(event.pointerId);
    });
    ui.waveform.addEventListener("pointermove", (event) => {
      if (!state.drag || state.drag.pointerId !== event.pointerId) return;
      const time = waveformTime(event);
      if (Math.abs(time - state.drag.anchor) < 0.015) return;
      state.drag.moved = true;
      state.selection = {
        start: Math.min(state.drag.anchor, time),
        end: Math.max(state.drag.anchor, time),
      };
      syncRegionInputs();
      drawWaveform();
    });
    ui.waveform.addEventListener("pointerup", (event) => {
      if (!state.drag || state.drag.pointerId !== event.pointerId) return;
      const time = waveformTime(event);
      if (!state.drag.moved) {
        seek(time);
      } else if (state.selection.end - state.selection.start < 0.03) {
        state.selection = { start: 0, end: durationOf(state.original) };
        syncRegionInputs();
      }
      state.drag = null;
      drawWaveform();
    });
    ui.waveform.addEventListener("pointercancel", () => {
      state.drag = null;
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

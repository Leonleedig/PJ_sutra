/**
 * Web Audio 聲學宿主與白名單外掛載入器
 * ---------------------------------------------------------------------------
 * 模組邊界紀律：
 * 1. 專管麥克風收音（關閉通話三項干預）、AnalyserNode 取樣、暫停自動休眠與校準排程。
 * 2. 嚴禁碰觸任何 DOM 或 Firestore；只透過回呼（onMeters / onAdvance / onStateChange）對外發訊。
 * 3. 外掛載入採靜態白名單映射＋版本號防快取，杜絕任何外部網址注入或單一外掛報錯拖垮主程式。
 */
const ASSET_VERSION = "20261211";

// 靜態外掛白名單（新增聲學外掛檔時於此登記相對路徑）
export const PLUGIN_WHITELIST = Object.freeze({
  flatChantDual: "../plugins/flat-chant-dual.js"
});

const loadedPluginCache = new Map();

async function loadWhitelistedPlugin(pluginId) {
  if (!Object.prototype.hasOwnProperty.call(PLUGIN_WHITELIST, pluginId)) {
    throw new Error(`未在白名單內的聲學外掛代號：${pluginId}`);
  }
  if (loadedPluginCache.has(pluginId)) {
    return loadedPluginCache.get(pluginId);
  }

  const relPath = PLUGIN_WHITELIST[pluginId];
  const moduleUrl = new URL(`${relPath}?v=${ASSET_VERSION}`, import.meta.url).href;
  const mod = await import(moduleUrl);
  const plugin = mod.default || mod[pluginId] || Object.values(mod)[0];

  if (!plugin || typeof plugin.analyze !== "function" || typeof plugin.createMemory !== "function") {
    throw new Error(`聲學外掛「${pluginId}」缺少必要的 analyze / createMemory 介面`);
  }

  loadedPluginCache.set(pluginId, plugin);
  return plugin;
}

export function createAudioHost({
  activePluginId = "flatChantDual",
  getParams = () => ({}),
  canTrigger = () => true,
  shouldRenderMeters = () => true,
  onMeters = () => {},
  onAdvance = () => {},
  onStateChange = () => {},
  onCalibrateDone = () => {},
  onNotice = () => {}
} = {}) {
  let currentPluginId = activePluginId;
  let activePlugin = null;
  let pluginMem = null;

  const engine = {
    ctx: null,
    stream: null,
    source: null,
    analyser: null,
    timeData: null,
    freqData: null,
    rafId: 0,
    calibTimer: 0,
    lastTriggerTs: 0,
    calibSamples: {}
  };

  const status = { listening: false, paused: false, calibrating: false };
  const emitState = () => onStateChange({ ...status });

  function clearCalibTimer() {
    if (engine.calibTimer) {
      clearTimeout(engine.calibTimer);
      engine.calibTimer = 0;
    }
  }

  async function ensurePluginLoaded(pluginId = currentPluginId) {
    if (activePlugin && activePlugin.id === pluginId) return activePlugin;
    const plugin = await loadWhitelistedPlugin(pluginId);
    currentPluginId = pluginId;
    activePlugin = plugin;
    pluginMem = plugin.createMemory();
    return plugin;
  }

  function shouldRunLoop() {
    return (
      status.listening &&
      Boolean(engine.analyser) &&
      Boolean(activePlugin) &&
      (!status.paused || status.calibrating || shouldRenderMeters())
    );
  }

  function wakeLoop() {
    if (shouldRunLoop()) {
      if (!engine.rafId) engine.rafId = requestAnimationFrame(analysisLoop);
    } else if (engine.rafId) {
      cancelAnimationFrame(engine.rafId);
      engine.rafId = 0;
    }
  }

  function analysisLoop() {
    engine.rafId = 0;
    if (!shouldRunLoop()) return;

    const { analyser, timeData, freqData, ctx } = engine;
    const now = performance.now();
    const params = { ...activePlugin.defaults, cooldownMs: 220, ...getParams() };

    analyser.getFloatTimeDomainData(timeData);
    analyser.getByteFrequencyData(freqData);

    let result = null;
    try {
      result = activePlugin.analyze(
        { timeData, freqData, sampleRate: ctx.sampleRate, fftSize: analyser.fftSize, now },
        params,
        pluginMem
      );
    } catch (err) {
      console.error(`聲學外掛「${activePlugin.id}」執行例外:`, err);
      onNotice("聲學外掛執行發生例外，已暫停收音", "error");
      stop();
      return;
    }

    if (status.calibrating && result?.samples) {
      Object.entries(result.samples).forEach(([k, val]) => {
        if (!engine.calibSamples[k]) engine.calibSamples[k] = [];
        engine.calibSamples[k].push(val);
      });
    }

    if (shouldRenderMeters() && result?.meters) {
      onMeters(result.meters);
    }

    if (
      !status.calibrating &&
      !status.paused &&
      canTrigger() &&
      result?.triggered &&
      now - engine.lastTriggerTs >= params.cooldownMs
    ) {
      engine.lastTriggerTs = now;
      activePlugin.onTriggered?.(pluginMem);
      onAdvance();
    }

    if (shouldRunLoop()) {
      engine.rafId = requestAnimationFrame(analysisLoop);
    }
  }

  async function setActivePlugin(pluginId) {
    try {
      const plugin = await ensurePluginLoaded(pluginId);
      if (plugin.zeroMeters) onMeters(plugin.zeroMeters());
      return true;
    } catch (err) {
      console.error("切換聲學外掛失敗:", err);
      onNotice(err.message || "無法載入指定聲學外掛", "error");
      return false;
    }
  }

  async function start() {
    if (status.listening) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onNotice("目前瀏覽器環境不支援麥克風收音", "error");
      return false;
    }

    try {
      const plugin = await ensurePluginLoaded(currentPluginId);

      let stream;
      try {
        // 關閉瀏覽器通話處理三項干預，保留唇齒音高頻細節與真實音量峰
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
        });
      } catch (_) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") await ctx.resume();

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.25;
      source.connect(analyser);

      engine.ctx = ctx;
      engine.stream = stream;
      engine.source = source;
      engine.analyser = analyser;
      engine.timeData = new Float32Array(analyser.fftSize);
      engine.freqData = new Uint8Array(analyser.frequencyBinCount);
      engine.lastTriggerTs = 0;
      pluginMem = plugin.createMemory();

      status.listening = true;
      status.paused = false;
      emitState();
      wakeLoop();
      return true;
    } catch (err) {
      console.error("麥克風啟動失敗:", err);
      onNotice(`無法啟用麥克風：${err.message || "請確認瀏覽器麥克風權限"}`, "error");
      return false;
    }
  }

  function stop() {
    clearCalibTimer();
    if (engine.rafId) {
      cancelAnimationFrame(engine.rafId);
      engine.rafId = 0;
    }
    if (engine.source) {
      try { engine.source.disconnect(); } catch (_) {}
    }
    if (engine.stream) {
      engine.stream.getTracks().forEach((t) => t.stop());
    }
    if (engine.ctx) {
      try { engine.ctx.close(); } catch (_) {}
    }
    engine.ctx = null;
    engine.stream = null;
    engine.source = null;
    engine.analyser = null;

    status.listening = false;
    status.paused = false;
    status.calibrating = false;

    if (activePlugin?.zeroMeters) onMeters(activePlugin.zeroMeters());
    emitState();
  }

  function setPaused(paused) {
    if (!status.listening) return false;
    status.paused = Boolean(paused);
    emitState();
    wakeLoop();
    return status.paused;
  }

  async function calibrate(durationMs = 2500) {
    if (status.calibrating) return;
    if (!status.listening) {
      const started = await start();
      if (!started) return;
    }

    clearCalibTimer();
    status.calibrating = true;
    engine.calibSamples = {};
    emitState();
    wakeLoop();

    engine.calibTimer = setTimeout(() => {
      engine.calibTimer = 0;
      if (!status.listening || !status.calibrating) return;
      status.calibrating = false;

      const suggested = activePlugin?.suggestFromCalibration?.(engine.calibSamples);
      if (suggested) onCalibrateDone(suggested);
      emitState();
      wakeLoop();
    }, durationMs);
  }

  return {
    start,
    stop,
    setPaused,
    togglePaused: () => setPaused(!status.paused),
    wakeLoop,
    calibrate,
    setActivePlugin,
    getWhitelistedPluginIds: () => Object.keys(PLUGIN_WHITELIST)
  };
}
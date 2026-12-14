/**
 * 聲學辨識外掛：平誦雙閘（音量峰 ∩ 唇齒高頻）
 * ---------------------------------------------------------------------------
 * 模組邊界紀律：
 * 1. 純數學與聲學特徵判定，嚴禁碰觸任何 DOM、Firestore 或 localStorage。
 * 2. 輸入宿主提供的標準化音訊幀（frame）、門檻參數（params）與外掛私有記憶體（mem）。
 * 3. 輸出標準化跳表讀數（meters）、底噪校準樣本（samples）與是否觸發換字（triggered）。
 */
export const flatChantDualPlugin = {
  id: "flatChantDual",
  label: "平誦雙閘（音量峰 ∩ 唇齒高頻）",

  // 預設門檻與時間窗參數
  defaults: {
    volumeThreshold: 22,
    fricativeThreshold: 24,
    intersectWindowMs: 140
  },

  // 建立此演算法專用的幀間狀態記憶體（由宿主生命週期管理）
  createMemory() {
    return {
      emaVol: 0,
      lastVolPeakTs: 0,
      lastLabiodentalTs: 0,
      bins: null
    };
  },

  /**
   * 每幀聲學分析主函式
   * @param {Object} frame - { timeData, freqData, sampleRate, fftSize, now }
   * @param {Object} params - { volumeThreshold, fricativeThreshold, intersectWindowMs }
   * @param {Object} mem - 由 createMemory() 建立的狀態物件
   */
  analyze(frame, params, mem) {
    const { timeData, freqData, sampleRate, fftSize, now } = frame;

    // 依取樣率與 FFT 視窗快取頻段索引，避免每幀重複計算邊界
    if (!mem.bins || mem.bins.sampleRate !== sampleRate || mem.bins.fftSize !== fftSize) {
      const binHz = sampleRate / fftSize;
      const maxBin = freqData.length - 1;
      const lowStart = Math.max(1, Math.floor(150 / binHz));
      const lowEnd = Math.min(maxBin, Math.ceil(1400 / binHz));
      const highStart = Math.max(1, Math.floor(2500 / binHz));
      const highEnd = Math.min(maxBin, Math.ceil(8000 / binHz));

      mem.bins = {
        sampleRate,
        fftSize,
        lowStart,
        lowEnd,
        lowCount: Math.max(1, lowEnd - lowStart + 1),
        highStart,
        highEnd,
        highCount: Math.max(1, highEnd - highStart + 1)
      };
    }

    // 1. 時域 RMS 音量與起音峰偵測（條件 A）
    let sumSq = 0;
    for (let i = 0; i < timeData.length; i++) {
      sumSq += timeData[i] * timeData[i];
    }
    const rms = Math.sqrt(sumSq / timeData.length);
    const vol = Math.min(100, Math.round(Math.pow(rms, 0.65) * 165));
    const prevEma = mem.emaVol;
    mem.emaVol = prevEma * 0.9 + vol * 0.1;

    const isVolPeak =
      vol >= params.volumeThreshold &&
      vol > prevEma * 1.07 &&
      vol - prevEma >= 1.8;

    // 2. 頻域唇齒／摩擦音高頻特徵偵測：2.5kHz–8kHz 相對 150Hz–1.4kHz 基音帶（條件 B）
    const b = mem.bins;
    let lowSum = 0;
    for (let i = b.lowStart; i <= b.lowEnd; i++) lowSum += freqData[i];
    const lowAvg = lowSum / b.lowCount;

    let highSum = 0;
    for (let i = b.highStart; i <= b.highEnd; i++) highSum += freqData[i];
    const highAvg = highSum / b.highCount;

    const highRatio = highAvg / (lowAvg * 0.45 + 18);
    const highScore = Math.min(100, Math.round(highRatio * 42 + Math.max(0, highAvg - 6) * 0.65));
    const hasLabiodental = highScore >= params.fricativeThreshold && highAvg >= 6;

    // 3. 雙特徵短時間窗交集（涵蓋唇齒音略早於母音音量峰的自然發音時序）
    if (isVolPeak) mem.lastVolPeakTs = now;
    if (hasLabiodental) mem.lastLabiodentalTs = now;

    const winMs = params.intersectWindowMs ?? 140;
    const volInWin = now - mem.lastVolPeakTs <= winMs;
    const highInWin = now - mem.lastLabiodentalTs <= winMs;

    return {
      meters: {
        vol: { value: vol, lit: volInWin },
        high: { value: highScore, lit: highInWin }
      },
      samples: { vol, high: highScore },
      triggered: volInWin && highInWin
    };
  },

  // 成功推進一字後清除時間窗鎖定，防止同一個字重複觸發
  onTriggered(mem) {
    mem.lastVolPeakTs = 0;
    mem.lastLabiodentalTs = 0;
  },

  // 停止收音時回傳的歸零跳表狀態
  zeroMeters() {
    return {
      vol: { value: 0, lit: false },
      high: { value: 0, lit: false }
    };
  },

  // 依據靜默環境底噪樣本（P90 百分位）建議安全門檻
  suggestFromCalibration(samples) {
    if (!samples.vol || samples.vol.length <= 5) return null;
    const pickP90 = (arr) => {
      const sorted = [...arr].sort((a, b) => a - b);
      return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
    };
    return {
      volumeThreshold: Math.max(10, Math.min(75, Math.round(pickP90(samples.vol) + 10))),
      fricativeThreshold: Math.max(10, Math.min(75, Math.round(pickP90(samples.high) + 10)))
    };
  }
};

export default flatChantDualPlugin;
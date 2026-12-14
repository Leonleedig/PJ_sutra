/**
 * 資料與雲端儲存層（Firestore ＋ 本機離線快取）
 * ---------------------------------------------------------------------------
 * 模組邊界紀律：
 * 1. 專管 Firestore 讀寫、樣式規格化與 localStorage 快取。
 * 2. 嚴禁碰觸任何 DOM、確認視窗或 Toast 通知，所有互動確認由主頁 UI 層決定。
 * 3. 寫入與刪除後採局部記憶體同步，避免重抓唯讀正本庫與全表造成額外配額消耗。
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getFirestore,
  collection,
  getDocs,
  getDoc,
  doc,
  setDoc,
  deleteDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

export const COLLECTIONS = {
  MASTER: "master_sutras",
  TRANSCRIPT: "User_transcript",
  STYLE_PRESETS: "style_presets"
};

export const STORAGE_KEYS = {
  APPEARANCE: "pj_sutra_appearance_v1",
  CACHED_DEFAULT: "pj_sutra_cached_default_v1",
  CACHED_PRESET: "pj_sutra_cached_preset_v1",
  UI_THEME: "pj_sutra_ui_theme_v1",
  VOICE_CONFIG: "pj_sutra_voice_config_v1"
};

export const DEFAULT_PRELOAD_NAME = "使用說明持續修訂版";
export const DEFAULT_PRELOAD_SOURCE = "transcript";
export const PINNED_DOC_NAMES = ["使用說明", "使用說明持續修訂版"];
export const PROTECTED_PRESET_IDS = new Set(["暖暉"]);
export const STYLE_GROUP_KEYS = ["title", "sutra", "note"];

export const DEFAULT_APPEARANCE = {
  bgColor: "#0b0b0c",
  punctuation: "keep",
  styles: {
    title: {
      font: '"Noto Serif TC", "Songti TC", "PMingLiU", serif',
      weight: 400,
      color: "#e8dec8",
      size: 42,
      letterSpacing: 0.14,
      lineHeight: 1.9
    },
    sutra: {
      font: '"Noto Serif TC", "Songti TC", "PMingLiU", serif',
      weight: 400,
      color: "#e8dec8",
      size: 42,
      letterSpacing: 0.14,
      lineHeight: 1.9
    },
    note: {
      font: '"Noto Sans TC", sans-serif',
      weight: 400,
      color: "#a8997c",
      size: 26,
      letterSpacing: 0.08,
      lineHeight: 1.6
    }
  }
};

export function isProtectedPreset(preset) {
  if (!preset) return false;
  return Boolean(
    PROTECTED_PRESET_IDS.has(preset.id) ||
    preset.data?.protected === true ||
    preset.data?.locked === true
  );
}

// 兼容新巢狀格式、雲端 style_presets 與舊版扁平 20 鍵 localStorage 格式
export function normalizeAppearance(raw, base = DEFAULT_APPEARANCE) {
  const out = {
    bgColor: base.bgColor,
    punctuation: base.punctuation,
    styles: {
      title: { ...base.styles.title },
      sutra: { ...base.styles.sutra },
      note: { ...base.styles.note }
    }
  };
  if (!raw || typeof raw !== "object") return out;

  if (typeof raw.bgColor === "string") out.bgColor = raw.bgColor;

  const punct = raw.punctuationMode ?? raw.punctuation;
  if (punct === "keep" || punct === "space" || punct === "remove") out.punctuation = punct;
  else if (punct === "show") out.punctuation = "keep";
  else if (punct === "hide") out.punctuation = "remove";

  const legacyFlat = {
    title: {
      font: raw.titleFontFamily,
      weight: raw.titleFontWeight,
      color: raw.titleColor,
      size: raw.titleFontSize,
      letterSpacing: raw.titleLetterSpacing,
      lineHeight: raw.titleLineHeight
    },
    sutra: {
      font: raw.fontFamily,
      weight: raw.fontWeight,
      color: raw.textColor,
      size: raw.fontSize,
      letterSpacing: raw.letterSpacing,
      lineHeight: raw.lineHeight
    },
    note: {
      font: raw.noteFontFamily,
      weight: raw.noteFontWeight,
      color: raw.noteColor,
      size: raw.noteFontSize,
      letterSpacing: raw.noteLetterSpacing,
      lineHeight: raw.noteLineHeight
    }
  };

  const nested = raw.styles && typeof raw.styles === "object" ? raw.styles : {};
  STYLE_GROUP_KEYS.forEach((key) => {
    const src = { ...legacyFlat[key], ...(nested[key] && typeof nested[key] === "object" ? nested[key] : {}) };
    const dst = out.styles[key];
    if (typeof src.font === "string") dst.font = src.font;
    if (typeof src.color === "string") dst.color = src.color;
    if (Number.isFinite(Number(src.weight))) dst.weight = Number(src.weight);
    if (Number.isFinite(Number(src.size))) dst.size = Number(src.size);
    if (Number.isFinite(Number(src.letterSpacing))) dst.letterSpacing = Number(src.letterSpacing);
    if (Number.isFinite(Number(src.lineHeight))) dst.lineHeight = Number(src.lineHeight);
  });

  return out;
}

export function toStylePresetPayload(appearance, orderValue = null, existingData = null) {
  const payload = {
    bgColor: appearance.bgColor,
    punctuationMode: appearance.punctuation,
    styles: {
      title: { ...appearance.styles.title },
      sutra: { ...appearance.styles.sutra },
      note: { ...appearance.styles.note }
    },
    updatedAt: new Date().toISOString()
  };
  if (existingData?.protected === true) payload.protected = true;
  if (existingData?.locked === true) payload.locked = true;
  if (typeof orderValue === "number" && Number.isFinite(orderValue)) payload.order = orderValue;
  return payload;
}

export const safeStorage = {
  get(key) {
    try { return localStorage.getItem(key); } catch (_) { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch (_) {}
  },
  getJSON(key) {
    try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (_) { return null; }
  },
  setJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
  }
};

const firebaseConfig = {
  apiKey: "AIzaSyBfkLUJJthZI5-lPyPeKJTfab77UVeff2o",
  authDomain: "pj-sutra.firebaseapp.com",
  projectId: "pj-sutra",
  storageBucket: "pj-sutra.firebasestorage.app",
  messagingSenderId: "515302513629",
  appId: "1:515302513629:web:0e0650eb441e10536a3434"
};

let firestoreDb = null;
try {
  firestoreDb = getFirestore(initializeApp(firebaseConfig));
} catch (err) {
  console.error("Firebase 初始化失敗:", err);
}

export function createStore({ db, storage }) {
  let masterDocs = [];
  let transcriptDocs = [];
  let stylePresets = [];

  const cleanDocId = (rawId) => String(rawId || "").trim().replace(/\//g, "／");

  function extractContentFromDoc(data) {
    if (!data || typeof data !== "object") return "";
    for (const k of ["content", "text", "body", "sutra", "scripture"]) {
      if (typeof data[k] === "string" && data[k].trim()) return data[k];
    }
    for (const [k, v] of Object.entries(data)) {
      if (k !== "title" && k !== "name" && typeof v === "string" && v.trim()) return v;
    }
    return "";
  }

  function sortDocsWithPinned(docs) {
    return [...docs].sort((a, b) => {
      const idxA = PINNED_DOC_NAMES.indexOf(a.title);
      const idxB = PINNED_DOC_NAMES.indexOf(b.title);
      if (idxA !== -1 || idxB !== -1) {
        if (idxA === -1) return 1;
        if (idxB === -1) return -1;
        return idxA - idxB;
      }
      return a.title.localeCompare(b.title, "zh-Hant");
    });
  }

  function sortPresets(list) {
    const getOrder = (p) =>
      typeof p.data?.order === "number" && Number.isFinite(p.data.order)
        ? p.data.order
        : Number.MAX_SAFE_INTEGER;
    return [...list].sort((a, b) => {
      const diff = getOrder(a) - getOrder(b);
      return diff !== 0 ? diff : a.id.localeCompare(b.id, "zh-Hant");
    });
  }

  function mapSnapshotDocs(snap, source) {
    return sortDocsWithPinned(
      snap.docs.map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          title: (typeof data.title === "string" && data.title.trim()) || d.id,
          content: extractContentFromDoc(data),
          source
        };
      })
    );
  }

  function syncFirstPresetCache() {
    const first = stylePresets[0] || null;
    if (first) storage.setJSON(STORAGE_KEYS.CACHED_PRESET, { id: first.id, data: first.data });
  }

  function cacheDefaultIfMatched(docItem) {
    if (!docItem) return;
    if (docItem.title === DEFAULT_PRELOAD_NAME || docItem.id === DEFAULT_PRELOAD_NAME) {
      storage.setJSON(STORAGE_KEYS.CACHED_DEFAULT, {
        id: docItem.id,
        title: docItem.title,
        content: docItem.content,
        source: docItem.source
      });
    }
  }

  function upsertInList(list, item, removeId = "") {
    const filtered = list.filter((x) => x.id !== item.id && (!removeId || x.id !== removeId));
    filtered.push(item);
    return filtered;
  }

  function assertDb() {
    if (!db) throw new Error("尚未連線至雲端資料庫");
  }

  return {
    cleanDocId,
    isProtectedPreset,
    isConnected: () => Boolean(db),

    getDocs: (source) => (source === "transcript" ? transcriptDocs : masterDocs),
    findDoc: (source, id) => (source === "transcript" ? transcriptDocs : masterDocs).find((d) => d.id === id) || null,
    getPresets: () => stylePresets,
    findPreset: (id) => stylePresets.find((p) => p.id === id) || null,

    async docExists(colName, cleanId) {
      assertDb();
      const snap = await getDoc(doc(db, colName, cleanId));
      return { exists: snap.exists(), id: snap.id, data: snap.exists() ? snap.data() || {} : null };
    },

    async loadCollections() {
      assertDb();
      const [masterSnap, transcriptSnap] = await Promise.all([
        getDocs(collection(db, COLLECTIONS.MASTER)),
        getDocs(collection(db, COLLECTIONS.TRANSCRIPT))
      ]);
      masterDocs = mapSnapshotDocs(masterSnap, "master");
      transcriptDocs = mapSnapshotDocs(transcriptSnap, "transcript");

      const defaultDoc =
        transcriptDocs.find((d) => d.title === DEFAULT_PRELOAD_NAME || d.id === DEFAULT_PRELOAD_NAME) ||
        masterDocs.find((d) => d.title === DEFAULT_PRELOAD_NAME || d.id === DEFAULT_PRELOAD_NAME) ||
        transcriptDocs[0] ||
        masterDocs[0] ||
        null;

      if (defaultDoc) {
        storage.setJSON(STORAGE_KEYS.CACHED_DEFAULT, {
          id: defaultDoc.id,
          title: defaultDoc.title,
          content: defaultDoc.content,
          source: defaultDoc.source
        });
      }

      return { masterDocs, transcriptDocs, defaultDoc };
    },

    async saveTranscript(cleanId, rawContent, oldId = "") {
      assertDb();
      const content = String(rawContent || "");
      await setDoc(doc(db, COLLECTIONS.TRANSCRIPT, cleanId), {
        title: cleanId,
        content,
        updatedAt: serverTimestamp()
      });
      if (oldId && oldId !== cleanId) {
        try { await deleteDoc(doc(db, COLLECTIONS.TRANSCRIPT, oldId)); } catch (_) {}
      }
      const entry = { id: cleanId, title: cleanId, content, source: "transcript" };
      transcriptDocs = sortDocsWithPinned(upsertInList(transcriptDocs, entry, oldId));
      cacheDefaultIfMatched(entry);
      return entry;
    },

    async deleteTranscript(docId) {
      assertDb();
      await deleteDoc(doc(db, COLLECTIONS.TRANSCRIPT, docId));
      transcriptDocs = transcriptDocs.filter((d) => d.id !== docId);
      return transcriptDocs;
    },

    async promoteToMaster(docId, cleanId) {
      assertDb();
      const item = transcriptDocs.find((d) => d.id === docId);
      if (!item) return null;
      await setDoc(doc(db, COLLECTIONS.MASTER, cleanId), {
        title: cleanId,
        content: item.content,
        promotedAt: serverTimestamp()
      });
      try {
        await deleteDoc(doc(db, COLLECTIONS.TRANSCRIPT, docId));
      } catch (err) {
        console.error("移除原雲端謄本失敗:", err);
      }
      transcriptDocs = transcriptDocs.filter((d) => d.id !== docId);
      const masterEntry = { id: cleanId, title: cleanId, content: item.content, source: "master" };
      masterDocs = sortDocsWithPinned(upsertInList(masterDocs, masterEntry));
      return masterEntry;
    },

    async loadStylePresets() {
      assertDb();
      const snap = await getDocs(collection(db, COLLECTIONS.STYLE_PRESETS));
      stylePresets = sortPresets(snap.docs.map((d) => ({ id: d.id, data: d.data() || {} })));
      syncFirstPresetCache();
      return { presets: stylePresets, firstPreset: stylePresets[0] || null };
    },

    async saveStylePreset(cleanName, appearance, existingData = null) {
      assertDb();
      let targetOrder = null;
      if (existingData && typeof existingData.order === "number" && Number.isFinite(existingData.order)) {
        targetOrder = existingData.order;
      } else {
        const maxOrder = stylePresets.reduce((max, p) => {
          const o = p.data?.order;
          return typeof o === "number" && Number.isFinite(o) ? Math.max(max, o) : max;
        }, -1);
        targetOrder = Math.max(stylePresets.length, maxOrder + 1);
      }

      const payload = toStylePresetPayload(appearance, targetOrder, existingData);
      await setDoc(doc(db, COLLECTIONS.STYLE_PRESETS, cleanName), payload);

      const entry = { id: cleanName, data: payload };
      stylePresets = sortPresets(upsertInList(stylePresets, entry));
      syncFirstPresetCache();
      return entry;
    },

    async deleteStylePreset(presetId) {
      assertDb();
      const found = stylePresets.find((p) => p.id === presetId);
      if (found && isProtectedPreset(found)) return false;
      await deleteDoc(doc(db, COLLECTIONS.STYLE_PRESETS, presetId));
      stylePresets = stylePresets.filter((p) => p.id !== presetId);
      syncFirstPresetCache();
      return true;
    },

    async savePresetOrder(fromIdx, toIdx) {
      const ordered = [...stylePresets];
      if (fromIdx < 0 || fromIdx >= ordered.length || toIdx < 0 || toIdx >= ordered.length || fromIdx === toIdx) {
        return null;
      }
      const [moved] = ordered.splice(fromIdx, 1);
      ordered.splice(toIdx, 0, moved);
      ordered.forEach((preset, idx) => {
        preset.data = { ...preset.data, order: idx };
      });
      stylePresets = ordered;
      syncFirstPresetCache();

      if (db) {
        await Promise.all(
          ordered.map((preset, idx) =>
            setDoc(doc(db, COLLECTIONS.STYLE_PRESETS, preset.id), { order: idx }, { merge: true })
          )
        );
      }
      return stylePresets;
    },

    hasSavedAppearance: () => Boolean(storage.get(STORAGE_KEYS.APPEARANCE)),
    loadLocalAppearance: () => storage.getJSON(STORAGE_KEYS.APPEARANCE),
    saveLocalAppearance: (ap) => storage.setJSON(STORAGE_KEYS.APPEARANCE, ap),
    getCachedDefault: () => storage.getJSON(STORAGE_KEYS.CACHED_DEFAULT),
    getCachedPreset: () => storage.getJSON(STORAGE_KEYS.CACHED_PRESET),
    loadUiTheme: () => (storage.get(STORAGE_KEYS.UI_THEME) === "dark" ? "dark" : "light"),
    saveUiTheme: (theme) => storage.set(STORAGE_KEYS.UI_THEME, theme),
    loadVoiceConfig: () => storage.getJSON(STORAGE_KEYS.VOICE_CONFIG),
    saveVoiceConfig: (cfg) => storage.setJSON(STORAGE_KEYS.VOICE_CONFIG, cfg)
  };
}

export const store = createStore({ db: firestoreDb, storage: safeStorage });
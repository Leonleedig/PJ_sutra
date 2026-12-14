## 目錄結構

.
├── .github/
│   └── workflows/            # GitHub Actions 自動解壓與提交工作流程
├── css/
│   └── ...                   # 獨立抽離的投影舞台與控制台樣式表
├── js/
│   ├── store.js              # Firestore 雲端讀寫與 localStorage 離線快取層
│   ├── audio-host.js         # Web Audio 收音宿主與白名單動態外掛載入器
│   └── ...                   # 前端 UI 元件與互動處理模組
├── plugins/
│   └── flat-chant-dual.js    # 純數學聲學外掛：平誦雙閘（音量峰 ∩ 唇齒高頻）
├── sutra_projector.html      # 主投影舞台、三欄控制台 UI 與游標換頁控制器
├── v0.1.html                 # 早期原型（聲控觸發翻頁）
├── v0.2.html                 # 早期原型（模組化拆分前版本）
└── README.md

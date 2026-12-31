[![前往網站](https://img.shields.io/badge/線上預覽-點擊前往-blue?style=for-the-badge)](https://leonleedig.github.io/PJ_sutra/sutra_projector.html)

## 目錄結構

.
├── sutra_projector.html      # 主投影舞台、控制台 UI 殼層與游標換頁控制器
├── css/
│   └── style.css             # 主舞台直排排版、主題變數與控制台樣式表
├── js/
│   ├── store.js              # Firestore 雲端讀寫與 localStorage 離線快取層
│   ├── audio-host.js         # Web Audio 收音宿主與白名單動態外掛載入器
│   └── ui.js                 # 前端 UI 元件與互動事件控制器（請依實際拆檔名稱調整）
└── plugins/
    └── flat-chant-dual.js    # 純數學聲學外掛：平誦雙閘（音量峰 ∩ 唇齒高頻）

# PJ-sutra 直式經文投影平台（模組化架構）

## 目錄結構

```text
.
├── sutra_projector.html      # 主投影舞台、三欄控制台 UI 與游標換頁控制器
├── js/
│   ├── store.js              # Firestore 雲端讀寫與 localStorage 離線快取層
│   └── audio-host.js         # Web Audio 收音宿主與白名單動態外掛載入器
└── plugins/
    └── flat-chant-dual.js    # 純數學聲學外掛：平誦雙閘（音量峰 ∩ 唇齒高頻）
```

## 本機測試方式

因採用瀏覽器原生 ES Module（`<script type="module">`），請透過靜態伺服器開啟（不可直接雙擊 `file://`）：

```bash
python3 -m http.server 8080
# 接著於瀏覽器開啟 http://localhost:8080/sutra_projector.html
```

## GitHub Pages 部署

直接將本資料夾所有檔案推送至 GitHub Pages 倉庫根目錄即可原生運作；若希望網址根路徑直接開啟，將 `sutra_projector.html` 更名為 `index.html` 即可。

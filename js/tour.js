/**
 * 導引式使用教學獨立模組（js/tour.js）
 * ---------------------------------------------------------------------------
 * 模組邊界紀律：
 * 1. 零侵入主頁 JS（不依賴 state、store 或 audioHost），僅透過 DOM 與事件委派運作。
 * 2. 自動掛載 #tour-root 覆蓋層結構至 document.body，免除主 HTML 維護教學 DOM。
 * 3. 教學期間封鎖高風險長按動作，編輯層採唯讀標注模式，確保不誤改線上 Firestore 資料。
 */

const $id = (id) => document.getElementById(id);
const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

const TOUR_ROOT_TEMPLATE = `
  <div id="tour-root" class="hidden" aria-label="互動式操作教學">
    <svg id="tour-arrow-svg" class="tour-hidden" aria-hidden="true">
      <defs>
        <filter id="tour-arrow-shadow" x="-30%" y="-30%" width="160%" height="160%">
          <feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#000000" flood-opacity="0.55" />
        </filter>
        <marker id="tour-arrowhead" viewBox="0 0 12 12" refX="9" refY="6" markerWidth="7.5" markerHeight="7.5" orient="auto-start-reverse">
          <path d="M 1 1.5 L 10.5 6 L 1 10.5 z" fill="#fbbf24" />
        </marker>
      </defs>
      <path id="tour-arrow-path" fill="none" stroke="#fbbf24" stroke-width="3.5" stroke-linecap="round"
        marker-end="url(#tour-arrowhead)" filter="url(#tour-arrow-shadow)" />
    </svg>

    <div id="tour-spotlight" class="tour-hidden" aria-hidden="true">
      <span id="tour-spotlight-badge" class="tour-hidden">連按兩下</span>
    </div>

    <div id="tour-card" class="tour-hidden" role="dialog" aria-live="polite">
      <div class="tour-card-head">
        <span id="tour-step-badge" class="tour-step-badge">步驟 1 / 2</span>
        <button id="btn-tour-abort" type="button" class="tour-abort-btn">結束教學</button>
      </div>
      <h4 id="tour-step-title"></h4>
      <p id="tour-step-desc"></p>
      <div id="tour-step-gate"></div>
      <button id="btn-tour-next" type="button" class="tour-hidden mt-1 w-full px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-neutral-950 text-xs font-bold shadow transition">下一步</button>
      <p id="tour-card-hint" class="tour-hidden"></p>
    </div>

    <div id="tour-complete-backdrop" class="tour-hidden" role="dialog" aria-modal="true" aria-labelledby="tour-complete-title">
      <div class="tour-complete-card">
        <div class="tour-complete-icon" aria-hidden="true">
          <svg width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h3 id="tour-complete-title">已完成操作教學</h3>
        <p id="tour-complete-desc"></p>
        <button id="btn-tour-finish" type="button">開始使用</button>
      </div>
    </div>
  </div>
`;

let initialized = false;
let ui = null;
let activeScenario = null;
let stepIdx = -1;
let stepCleanup = null;
let hintTimer = 0;

function ensureTourRoot() {
  if (!$id("tour-root")) {
    document.body.insertAdjacentHTML("beforeend", TOUR_ROOT_TEMPLATE);
  }
  ui = {
    root: $id("tour-root"),
    arrowSvg: $id("tour-arrow-svg"),
    arrowPath: $id("tour-arrow-path"),
    spotlight: $id("tour-spotlight"),
    spotlightBadge: $id("tour-spotlight-badge"),
    card: $id("tour-card"),
    stepBadge: $id("tour-step-badge"),
    stepTitle: $id("tour-step-title"),
    stepDesc: $id("tour-step-desc"),
    stepGate: $id("tour-step-gate"),
    cardHint: $id("tour-card-hint"),
    btnAbort: $id("btn-tour-abort"),
    btnNext: $id("btn-tour-next"),
    completeBackdrop: $id("tour-complete-backdrop"),
    completeTitle: $id("tour-complete-title"),
    completeDesc: $id("tour-complete-desc"),
    btnFinish: $id("btn-tour-finish")
  };
}

const closeOverlayBy = (overlayId, closeBtnId) => {
  const overlay = $id(overlayId);
  if (!overlay || overlay.classList.contains("hidden")) return;
  $id(closeBtnId)?.click();
  if (!overlay.classList.contains("hidden")) overlay.classList.add("hidden");
};

const observeMenuHidden = (targetHidden, onMatch) => {
  const menu = $id("menu-overlay");
  if (!menu) return () => {};
  const obs = new MutationObserver(() => {
    if (menu.classList.contains("hidden") === targetHidden) onMatch();
  });
  obs.observe(menu, { attributes: true, attributeFilter: ["class"] });
  return () => obs.disconnect();
};

const createMenuGuard = ({ allowClick, nudge, clickMsg, escMsg }) => {
  const menu = $id("menu-overlay");
  if (!menu) return () => {};
  const onClick = (e) => {
    if (allowClick?.(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    nudge(clickMsg || "請先依照指示完成目前步驟喔！");
  };
  const onPointerDown = (e) => {
    if (!e.target.closest(".btn-hold-action")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    nudge("教學期間暫停長按動作，請先依目前步驟操作");
  };
  const onKeyDown = (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    nudge(escMsg || "請依提示完成目前步驟（或按教學卡上的「結束教學」）");
  };
  menu.addEventListener("click", onClick, true);
  menu.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("keydown", onKeyDown, true);
  return () => {
    menu.removeEventListener("click", onClick, true);
    menu.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("keydown", onKeyDown, true);
  };
};

const showBriefToast = (msg) => {
  const box = $id("toast-container");
  if (!box) return;
  const el = document.createElement("div");
  el.className = "ui-panel px-4 py-2.5 rounded-xl border text-xs sm:text-sm shadow-xl backdrop-blur-md transition-opacity duration-200";
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; setTimeout(() => el.remove(), 220); }, 2000);
};

/* 各場景劇本註冊表 */
const TOUR_SCENARIOS = {
  welcome: {
    completeTitle: "基礎操作教學完成！",
    completeDesc: "你已實際完成「連按兩下開啟操作面板」與「點擊右上角 ✕ 關閉面板」，現在可以開始使用投影平台了。",
    setup() {
      closeOverlayBy("welcome-overlay", "btn-close-welcome");
      closeOverlayBy("menu-overlay", "btn-close-menu");
    },
    steps: [
      {
        mode: "stage-dblclick",
        title: "步驟 1：開啟操作面板",
        desc: "在經文投影畫面的任意處「連按兩下」（平板請連點兩下），即可開啟控制台操作面板。",
        gateText: "請實際連按兩下畫面，完成後自動進入下一步",
        waitFor(advance) {
          const stop = observeMenuHidden(false, () => {
            stop();
            requestAnimationFrame(() => advance());
          });
          return stop;
        }
      },
      {
        mode: "element",
        targetSelector: "#btn-close-menu",
        preferSide: "bottom",
        title: "步驟 2：關閉操作面板",
        desc: "點擊操作面板右上角的「✕」關閉按鈕，即可收合控制台、返回全螢幕經文畫面。",
        gateText: "請點擊箭頭指向的「✕」關閉鈕以完成教學",
        waitFor(advance, nudge) {
          const closeBtn = $id("btn-close-menu");
          if (!closeBtn) return () => {};
          let clickedTarget = false;
          const onTarget = () => { clickedTarget = true; };
          closeBtn.addEventListener("click", onTarget, true);
          const stopGuard = createMenuGuard({
            allowClick: (e) => Boolean(e.target.closest("#btn-close-menu")),
            nudge,
            clickMsg: "請直接點選箭頭所指的右上角「✕」關閉鈕喔！",
            escMsg: "本步驟請點選右上角「✕」關閉鈕（或按教學卡上的「結束教學」）"
          });
          const stopObs = observeMenuHidden(true, () => {
            if (!clickedTarget) return;
            cleanup();
            setTimeout(() => advance(), 120);
          });
          function cleanup() {
            closeBtn.removeEventListener("click", onTarget, true);
            stopGuard();
            stopObs();
          }
          return cleanup;
        }
      }
    ]
  },

  "menu:texts": {
    completeTitle: "「載入」分頁操作教學完成！",
    completeDesc: "你已完成文庫切換、點按投影、拖曳組合自製儀軌與直接投影全部流程，現在可以自由使用了。",
    setup() {
      const tabBtn = document.querySelector('#menu-overlay .tab-btn[data-tab="texts"]');
      if (tabBtn && tabBtn.getAttribute("aria-selected") !== "true") tabBtn.click();
    },
    steps: [
      {
        mode: "element",
        targetSelector: "#text-source-tabs",
        preferSide: "right",
        title: "選擇雲端文庫",
        desc: "按「正本文庫，唯讀／雲端謄本」的標籤切換",
        gateText: "請點擊另一側文庫標籤切換，完成後自動進入下一步",
        waitFor(advance, nudge) {
          const tabsEl = $id("text-source-tabs");
          if (!tabsEl) return () => {};
          const onTabClick = (e) => {
            const btn = e.target.closest(".source-tab-btn");
            if (btn && btn.getAttribute("aria-selected") === "true") {
              nudge("目前已在這個文庫，請點選另一側標籤切換試試！");
            }
          };
          tabsEl.addEventListener("click", onTabClick, true);
          const stopGuard = createMenuGuard({
            allowClick: (e) => Boolean(e.target.closest("#text-source-tabs .source-tab-btn")),
            nudge,
            clickMsg: "請點選箭頭指向的「正本文庫／雲端謄本」標籤切換！"
          });
          const obs = new MutationObserver(() => {
            cleanup();
            requestAnimationFrame(() => advance());
          });
          obs.observe(tabsEl, { subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
          function cleanup() {
            tabsEl.removeEventListener("click", onTabClick, true);
            stopGuard();
            obs.disconnect();
          }
          return cleanup;
        }
      },
      {
        mode: "element",
        targetSelector: "#firestore-list",
        preferSide: "right",
        title: "點按您要投影的文本，直接開始",
        desc: "直接點選左側清單中的任一篇文本，即可載入並投影於主畫面。",
        gateText: "請點擊清單中任一篇文本，完成後自動進入下一步",
        waitFor(advance, nudge) {
          const listEl = $id("firestore-list");
          if (!listEl) return () => {};
          let clickedCard = false;
          const onCardClick = (e) => {
            if (e.target.closest("[data-doc-id]") && !e.target.closest(".btn-hold-action")) {
              clickedCard = true;
            }
          };
          listEl.addEventListener("click", onCardClick, true);
          const stopGuard = createMenuGuard({
            allowClick: (e) =>
              Boolean(e.target.closest("#firestore-list [data-doc-id]") && !e.target.closest(".btn-hold-action")) ||
              Boolean(e.target.closest("#text-source-tabs .source-tab-btn")),
            nudge,
            clickMsg: "請直接點按左側清單中的任一篇文本卡片喔！"
          });
          const stopObs = observeMenuHidden(true, () => {
            if (!clickedCard) return;
            cleanup();
            setTimeout(() => advance(), 160);
          });
          function cleanup() {
            listEl.removeEventListener("click", onCardClick, true);
            stopGuard();
            stopObs();
          }
          return cleanup;
        }
      },
      {
        mode: "stage-dblclick",
        title: "組裝自製儀軌",
        desc: "在主畫面任意處連按兩下，再次進入操作面板。",
        gateText: "請連按兩下畫面重新開啟操作面板",
        waitFor(advance) {
          const stop = observeMenuHidden(false, () => {
            stop();
            const tabBtn = document.querySelector('#menu-overlay .tab-btn[data-tab="texts"]');
            if (tabBtn && tabBtn.getAttribute("aria-selected") !== "true") tabBtn.click();
            requestAnimationFrame(() => advance());
          });
          return stop;
        }
      },
      {
        mode: "drag-to",
        fromSelector: "#firestore-list",
        targetSelector: "#combo-platter",
        title: "拖曳文本進入右側組合區，組合新的活動儀軌",
        desc: "按住左側清單中的文本卡片不放，拖曳放進右側虛線組合區（可切換文庫拖入不同文本）。",
        gateText: "請任意拖放 2 個文本進入組合區（目前 0 / 2）",
        waitFor(advance, nudge) {
          const platter = $id("combo-platter");
          if (!platter) return () => {};
          const countChips = () => platter.querySelectorAll(".combo-chip").length;
          let baseCount = countChips();

          const stopGuard = createMenuGuard({
            allowClick: (e) =>
              Boolean(e.target.closest("#text-source-tabs .source-tab-btn")) ||
              Boolean(e.target.closest('#combo-platter [data-action="remove-combo"]')),
            nudge,
            clickMsg: "本步驟請「按住並拖曳」左側文本卡片到右側組合區，不是單點喔！"
          });

          const obs = new MutationObserver(() => {
            const curr = countChips();
            if (curr < baseCount) baseCount = curr;
            const added = curr - baseCount;
            ui.stepGate.textContent = `請任意拖放 2 個文本進入組合區（目前 ${Math.min(added, 2)} / 2）`;
            if (added >= 2) {
              cleanup();
              setTimeout(() => advance(), 160);
            }
          });
          obs.observe(platter, { childList: true });

          function cleanup() {
            stopGuard();
            obs.disconnect();
          }
          return cleanup;
        }
      },
      {
        mode: "element",
        targetSelector: "#btn-combo-apply",
        preferSide: "bottom",
        title: "按「直接投影」，投影新組成的儀軌文本",
        desc: "點擊組合區上方的「直接投影」按鈕，立即將剛組合好的儀軌投上主畫面。",
        gateText: "請點擊箭頭指向的「直接投影」按鈕以完成教學",
        waitFor(advance, nudge) {
          const applyBtn = $id("btn-combo-apply");
          if (!applyBtn) return () => {};
          let clickedApply = false;
          const onApply = () => { clickedApply = true; };
          applyBtn.addEventListener("click", onApply, true);
          const stopGuard = createMenuGuard({
            allowClick: (e) => Boolean(e.target.closest("#btn-combo-apply")),
            nudge,
            clickMsg: "請點擊箭頭指向的「直接投影」按鈕喔！"
          });
          const stopObs = observeMenuHidden(true, () => {
            if (!clickedApply) return;
            cleanup();
            setTimeout(() => advance(), 180);
          });
          function cleanup() {
            applyBtn.removeEventListener("click", onApply, true);
            stopGuard();
            stopObs();
          }
          return cleanup;
        }
      }
    ]
  },

  "menu:appearance": {
    completeTitle: "「字體與配色」操作教學完成！",
    completeDesc: "你已學會套用投影配色主題、點選即時圖例切換項目並微調文字與背景細節，現在可以開始使用了。",
    setup() {
      const tabBtn = document.querySelector('#menu-overlay .tab-btn[data-tab="appearance"]');
      if (tabBtn && tabBtn.getAttribute("aria-selected") !== "true") tabBtn.click();
    },
    steps: [
      {
        mode: "element",
        targetSelector: "#style-preset-list",
        preferSide: "right",
        title: "選擇現成的「投影配色主題」",
        desc: "點選左側清單中任一組現成的投影配色主題，立即套用對應的背景與字體配色。",
        gateText: "請點擊任一組「投影配色主題」，完成後自動進入下一步",
        waitFor(advance, nudge) {
          const listEl = $id("style-preset-list");
          if (!listEl) return () => {};
          const onPresetClick = (e) => {
            const card = e.target.closest("[data-preset-id]");
            if (!card || e.target.closest(".btn-hold-action")) return;
            cleanup();
            setTimeout(() => advance(), 180);
          };
          listEl.addEventListener("click", onPresetClick, true);
          const stopGuard = createMenuGuard({
            allowClick: (e) =>
              Boolean(e.target.closest("#style-preset-list [data-preset-id]")) &&
              !e.target.closest(".btn-hold-action"),
            nudge,
            clickMsg: "請點選箭頭指向的左側「投影配色主題」其中一項喔！"
          });
          function cleanup() {
            listEl.removeEventListener("click", onPresetClick, true);
            stopGuard();
          }
          return cleanup;
        }
      },
      {
        mode: "element",
        targetSelector: "#appearance-preview-box",
        preferSide: "left",
        title: "點選右側圖例項目",
        desc: "點選右側即時圖例中的「標題字」、「標準內文字」、「註解」或「空白背景」其中任一項，切換要調整的對象。",
        gateText: "請在右側圖例任選 1 項點擊，完成後自動進入下一步",
        waitFor(advance, nudge) {
          const previewEl = $id("appearance-preview-box");
          if (!previewEl) return () => {};
          const onPreviewClick = () => {
            cleanup();
            setTimeout(() => advance(), 160);
          };
          previewEl.addEventListener("click", onPreviewClick, true);
          const stopGuard = createMenuGuard({
            allowClick: (e) => Boolean(e.target.closest("#appearance-preview-box")),
            nudge,
            clickMsg: "請在右側「即時圖例」框內點選標題、內文、註解或背景其中之一！"
          });
          function cleanup() {
            previewEl.removeEventListener("click", onPreviewClick, true);
            stopGuard();
          }
          return cleanup;
        }
      },
      {
        mode: "element",
        targetSelector: "#shared-style-panel",
        preferSide: "left",
        title: "調整字型、大小、行距、顏色等細節",
        desc: "在中間欄任選字型選單、色碼、拉桿或下方按鈕，只要改動過其中任一項，即可完成步驟。",
        gateText: "請改動中間欄任一項設定，完成後即可開始使用",
        waitFor(advance, nudge) {
          const panel = $id("shared-style-panel");
          if (!panel) return () => {};
          let done = false;
          const finishStep = () => {
            if (done) return;
            done = true;
            cleanup();
            setTimeout(() => advance(), 220);
          };
          const onControlChange = (e) => {
            if (e.target.matches("select, input")) finishStep();
          };
          const onChoiceClick = (e) => {
            const btn = e.target.closest(".ui-choice-btn");
            if (!btn) return;
            if (btn.getAttribute("aria-checked") === "true") {
              nudge("目前已經是這個選項囉，請改點其他選項或調整上方設定！");
              return;
            }
            finishStep();
          };
          panel.addEventListener("change", onControlChange);
          panel.addEventListener("click", onChoiceClick, true);
          const stopGuard = createMenuGuard({
            allowClick: (e) =>
              Boolean(e.target.closest("#shared-style-panel")) ||
              Boolean(e.target.closest("#appearance-preview-box")),
            nudge,
            clickMsg: "請調整中間「文字樣式」欄的任一選單、色碼、拉桿或按鈕喔！"
          });
          function cleanup() {
            panel.removeEventListener("change", onControlChange);
            panel.removeEventListener("click", onChoiceClick, true);
            stopGuard();
          }
          return cleanup;
        }
      }
    ]
  },

  "menu:voice": {
    completeTitle: "「翻頁設定」操作教學完成！",
    completeDesc: "你已了解手動換頁與止損方式、如何啟用麥克風跟讀，以及滑桿門檻的微調操作，現在可以開始使用了。",
    setup() {
      const tabBtn = document.querySelector('#menu-overlay .tab-btn[data-tab="voice"]');
      if (tabBtn && tabBtn.getAttribute("aria-selected") !== "true") tabBtn.click();
    },
    steps: [
      {
        mode: "element",
        targetSelector: "#tab-voice > .ui-col:last-child",
        preferSide: "left",
        title: "維持原本手動換頁方式",
        desc: "不做聲控設定，就會保持原本的換頁方式；點字對齊、滾輪／方向鍵與翻頁鍵用法皆可參見右側欄說明。",
        gateText: "",
        waitFor(advance, nudge) {
          if (ui.btnNext) {
            ui.btnNext.textContent = "下一步";
            ui.btnNext.classList.remove("tour-hidden");
            ui.btnNext.onclick = () => {
              stopGuard();
              advance();
            };
          }
          const stopGuard = createMenuGuard({
            allowClick: () => false,
            nudge,
            clickMsg: "檢視右側欄說明後，請點擊教學卡上的「下一步」按鈕！"
          });
          return stopGuard;
        }
      },
      {
        mode: "element",
        targetSelector: "#btn-voice-toggle",
        preferSide: "right",
        title: "啟用聲控換頁",
        desc: "如果要使用聲控換頁，請按左欄的「啟用麥克風跟讀」按鈕開啟收音跟讀。",
        gateText: "請點擊箭頭指向的「啟用麥克風跟讀」按鈕",
        waitFor(advance, nudge) {
          const btn = $id("btn-voice-toggle");
          if (!btn) return () => {};
          const isListening = () => btn.classList.contains("bg-red-600/90");

          if (isListening() && ui.btnNext) {
            ui.stepGate.textContent = "麥克風跟讀已處於啟用狀態，可直接進入下一步";
            ui.btnNext.textContent = "已啟用，下一步";
            ui.btnNext.classList.remove("tour-hidden");
            ui.btnNext.onclick = () => { cleanup(); advance(); };
          }

          let clickedToggle = false;
          const onToggleClick = () => { clickedToggle = true; };
          btn.addEventListener("click", onToggleClick, true);

          const stopGuard = createMenuGuard({
            allowClick: (e) => Boolean(e.target.closest("#btn-voice-toggle")),
            nudge,
            clickMsg: "請直接點選箭頭指向的「啟用麥克風跟讀」按鈕喔！"
          });

          const obs = new MutationObserver(() => {
            if (clickedToggle && isListening()) {
              cleanup();
              setTimeout(() => advance(), 200);
            }
          });
          obs.observe(btn, { attributes: true, attributeFilter: ["class"] });

          function cleanup() {
            btn.removeEventListener("click", onToggleClick, true);
            stopGuard();
            obs.disconnect();
          }
          return cleanup;
        }
      },
      {
        mode: "element",
        targetSelector: "#tab-voice > .ui-col:first-child",
        preferSide: "right",
        title: "聲控細節調整",
        desc: "拖曳左欄條件 A／B 跳表中的琥珀色門檻線或下方防連跳滑桿，調整觸發靈敏度（任滑動其中一項即可完成）。",
        gateText: "請拖曳左欄任一滑桿門檻位置，放開後即可開始使用",
        waitFor(advance, nudge) {
          const col = document.querySelector("#tab-voice > .ui-col:first-child");
          if (!col) return () => {};
          let done = false;
          const onRangeChange = (e) => {
            if (done || !e.target.matches('input[type="range"]')) return;
            done = true;
            cleanup();
            setTimeout(() => advance(), 220);
          };
          col.addEventListener("change", onRangeChange);

          const stopGuard = createMenuGuard({
            allowClick: (e) =>
              Boolean(e.target.closest('#tab-voice > .ui-col:first-child input[type="range"]')) ||
              Boolean(e.target.closest('#tab-voice > .ui-col:first-child .meter-gate')) ||
              Boolean(e.target.closest('#tab-voice > .ui-col:first-child .ui-slider-field')),
            nudge,
            clickMsg: "請拖曳左欄任一條門檻線或防連跳滑桿來完成本步驟喔！"
          });

          function cleanup() {
            col.removeEventListener("change", onRangeChange);
            stopGuard();
          }
          return cleanup;
        }
      }
    ]
  },

  editor: {
    setup() {
      $id("editor-more-drawer")?.classList.add("hidden");
      $id("editor-floating-capsule")?.classList.remove("capsule-faded");
    },
    bindReadOnly(btnLabel, onConfirm, nudge) {
      const layer = $id("fullscreen-editor-layer");
      const capsule = $id("editor-floating-capsule");
      const onBlock = (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        nudge(`本教學僅作標注說明，免操作，請點選教學卡上的「${btnLabel}」`);
      };
      const onKey = (e) => {
        if (e.key !== "Alt" && e.key !== "Escape") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        nudge(`請點選教學卡上的「${btnLabel}」（或按「結束教學」）`);
      };
      layer?.addEventListener("pointerdown", onBlock, true);
      layer?.addEventListener("click", onBlock, true);
      capsule?.addEventListener("pointerdown", onBlock, true);
      capsule?.addEventListener("click", onBlock, true);
      window.addEventListener("keydown", onKey, true);

      function cleanup() {
        layer?.removeEventListener("pointerdown", onBlock, true);
        layer?.removeEventListener("click", onBlock, true);
        capsule?.removeEventListener("pointerdown", onBlock, true);
        capsule?.removeEventListener("click", onBlock, true);
        window.removeEventListener("keydown", onKey, true);
      }

      if (ui.btnNext) {
        ui.btnNext.textContent = btnLabel;
        ui.btnNext.classList.remove("tour-hidden");
        ui.btnNext.onclick = () => {
          cleanup();
          onConfirm();
        };
      }
      return cleanup;
    },
    steps: [
      {
        mode: "element",
        preferSide: "left",
        getRect() {
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const w = Math.min(260, Math.max(120, Math.round(vw * 0.24)));
          const padY = Math.round(vh * 0.08);
          return { left: vw - w - 16, top: padY, width: w, height: vh - padY * 2, right: vw - 16, bottom: vh - padY };
        },
        title: "按畫面右側，鍵入文字",
        desc: "直排編輯由右向左延伸，點擊畫面右側標題欄或內文起點即可鍵入或貼上經文內容。",
        gateText: "",
        waitFor(advance, nudge) {
          return TOUR_SCENARIOS.editor.bindReadOnly("下一步", advance, nudge);
        }
      },
      {
        mode: "element",
        targetSelector: "#btn-apply-preview",
        title: "按左下方「套用完成」，回到主畫面",
        desc: "編輯完成後，點擊左下方功能膠囊中的「套用完成」，即可立即套用至投影並返回主畫面。",
        gateText: "",
        waitFor(advance, nudge) {
          return TOUR_SCENARIOS.editor.bindReadOnly("下一步", advance, nudge);
        }
      },
      {
        mode: "element",
        targetSelector: "#btn-save-firestore",
        title: "按左下方「儲存謄本」，儲存文本到雲端文庫",
        desc: "點擊左下方功能膠囊中的「儲存謄本」，即可將目前內容儲存至雲端謄本庫以供日後選用。",
        gateText: "",
        waitFor(_advance, nudge) {
          return TOUR_SCENARIOS.editor.bindReadOnly("開始使用", endTour, nudge);
        }
      }
    ]
  }
};

const resolveScenarioId = (rawId) => {
  if (rawId !== "menu") return rawId;
  const activeTab = document.querySelector('#menu-overlay .tab-btn[aria-selected="true"]')?.dataset.tab;
  return activeTab ? `menu:${activeTab}` : "";
};

function clearStepBindings() {
  if (typeof stepCleanup === "function") {
    stepCleanup();
    stepCleanup = null;
  }
  clearTimeout(hintTimer);
  hintTimer = 0;
  ui?.cardHint.classList.add("tour-hidden");
  ui?.btnNext?.classList.add("tour-hidden");
  if (ui?.btnNext) ui.btnNext.onclick = null;
}

function nudgeUser(msg) {
  ui.cardHint.textContent = msg;
  ui.cardHint.classList.remove("tour-hidden");
  ui.spotlight.classList.remove("is-nudge");
  void ui.spotlight.offsetWidth;
  ui.spotlight.classList.add("is-nudge");
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => ui.cardHint.classList.add("tour-hidden"), 2600);
}

function setSpotlightBox(left, top, width, height, isDblClick = false) {
  ui.spotlight.classList.toggle("is-dblclick-ring", isDblClick);
  ui.spotlightBadge.classList.toggle("tour-hidden", !isDblClick);
  Object.assign(ui.spotlight.style, {
    left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`
  });
}

function layoutCurrentStep() {
  if (!activeScenario || stepIdx < 0) return;
  const step = activeScenario.steps[stepIdx];
  if (!step) return;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 16;
  const cardRect = ui.card.getBoundingClientRect();
  const cardW = cardRect.width || Math.min(330, vw - 32);
  const cardH = cardRect.height || 170;

  /* 模式 1：主舞台任意處連按兩下 */
  if (step.mode === "stage-dblclick") {
    const sRect = ($id("stage") || document.body).getBoundingClientRect();
    const cx = sRect.left + sRect.width * 0.5;
    const cy = sRect.top + Math.min(sRect.height * 0.42, vh * 0.42);
    const ring = 82;
    setSpotlightBox(cx - ring / 2, cy - ring / 2, ring, ring, true);

    const cardLeft = clamp(cx - cardW / 2, margin, vw - cardW - margin);
    const cardTop = clamp(cy + ring / 2 + 64, margin, vh - cardH - margin);
    Object.assign(ui.card.style, { left: `${cardLeft}px`, top: `${cardTop}px` });

    const x1 = cardLeft + cardW / 2;
    const y1 = cardTop - 6;
    const y2 = cy + ring / 2 + 12;
    ui.arrowPath.setAttribute("d", `M ${x1} ${y1} Q ${(x1 + cx) / 2 - 14} ${(y1 + y2) / 2} ${cx} ${y2}`);
    return;
  }

  let tRect = typeof step.getRect === "function" ? step.getRect() : null;
  if (!tRect) {
    const targetEl = step.targetSelector && document.querySelector(step.targetSelector);
    if (!targetEl) return;
    tRect = targetEl.getBoundingClientRect();
  }
  if (tRect.width === 0 && tRect.height === 0) {
    requestAnimationFrame(layoutCurrentStep);
    return;
  }

  const pad = 5;
  const sl = tRect.left - pad;
  const st = tRect.top - pad;
  const sw = tRect.width + pad * 2;
  const sh = tRect.height + pad * 2;
  setSpotlightBox(sl, st, sw, sh, false);

  /* 模式 2：拖曳路徑指示（由來源區拉出弧形箭頭指向目標組合區，卡片靠底不遮擋操作） */
  if (step.mode === "drag-to") {
    const fromEl = step.fromSelector && document.querySelector(step.fromSelector);
    const fRect = fromEl?.getBoundingClientRect();
    const cardLeft = clamp(tRect.left + (tRect.width - cardW) / 2, margin, vw - cardW - margin);
    const cardTop = Math.max(margin, vh - cardH - margin);
    Object.assign(ui.card.style, { left: `${cardLeft}px`, top: `${cardTop}px` });

    if (fRect && fRect.width > 0) {
      const sideBySide = tRect.left > fRect.right - 20;
      const x1 = sideBySide ? fRect.right - 16 : fRect.left + fRect.width / 2;
      const y1 = sideBySide ? fRect.top + Math.min(110, fRect.height * 0.35) : fRect.bottom - 12;
      const x2 = sideBySide ? tRect.left + Math.min(96, tRect.width * 0.28) : tRect.left + tRect.width / 2;
      const y2 = sideBySide ? tRect.top + Math.min(110, tRect.height * 0.35) : tRect.top + 36;
      const qx = (x1 + x2) / 2 + (sideBySide ? 0 : 28);
      const qy = (y1 + y2) / 2 - (sideBySide ? 38 : 0);
      ui.arrowPath.setAttribute("d", `M ${x1} ${y1} Q ${qx} ${qy} ${x2} ${y2}`);
    }
    return;
  }

  /* 模式 3：指向單一元件（支援側放 right／left 與上下自動避讓） */
  if (step.preferSide === "right" && sl + sw + 56 + cardW <= vw - margin) {
    const cardLeft = sl + sw + 56;
    const cardTop = clamp(st + Math.min(sh * 0.28, 90) - cardH * 0.35, margin, vh - cardH - margin);
    Object.assign(ui.card.style, { left: `${cardLeft}px`, top: `${cardTop}px` });

    const x1 = cardLeft - 6;
    const y1 = cardTop + Math.min(cardH * 0.45, 72);
    const x2 = sl + sw + 10;
    const y2 = clamp(y1, st + 16, st + sh - 16);
    ui.arrowPath.setAttribute("d", `M ${x1} ${y1} Q ${(x1 + x2) / 2} ${(y1 + y2) / 2 - 14} ${x2} ${y2}`);
    return;
  }
  if (step.preferSide === "left" && sl - 36 - cardW >= margin) {
    const gap = Math.min(56, sl - cardW - margin);
    const cardLeft = sl - gap - cardW;
    const cardTop = clamp(st + Math.min(sh * 0.28, 90) - cardH * 0.35, margin, vh - cardH - margin);
    Object.assign(ui.card.style, { left: `${cardLeft}px`, top: `${cardTop}px` });

    const x1 = cardLeft + cardW + 6;
    const y1 = cardTop + Math.min(cardH * 0.45, 72);
    const x2 = sl - 10;
    const y2 = clamp(y1, st + 16, st + sh - 16);
    ui.arrowPath.setAttribute("d", `M ${x1} ${y1} Q ${(x1 + x2) / 2} ${(y1 + y2) / 2 - 14} ${x2} ${y2}`);
    return;
  }

  const placeBelow = st + sh + 66 + cardH <= vh - margin;
  const cardLeft = clamp(tRect.right - cardW - 24, margin, vw - cardW - margin);
  const cardTop = placeBelow ? st + sh + 66 : Math.max(margin, st - cardH - 66);
  Object.assign(ui.card.style, { left: `${cardLeft}px`, top: `${cardTop}px` });

  const tx = tRect.left + tRect.width / 2;
  const x1 = clamp(tx - 34, cardLeft + 28, cardLeft + cardW - 28);
  const y1 = placeBelow ? cardTop - 6 : cardTop + cardH + 6;
  const y2 = placeBelow ? st + sh + 10 : st - 10;
  ui.arrowPath.setAttribute("d", `M ${x1} ${y1} Q ${x1 + (tx - x1) * 0.25} ${y2 + (y1 - y2) * 0.45} ${tx} ${y2}`);
}

function showCompleteScreen() {
  clearStepBindings();
  stepIdx = -1;
  ui.arrowSvg.classList.add("tour-hidden");
  ui.spotlight.classList.add("tour-hidden");
  ui.card.classList.add("tour-hidden");

  ui.completeTitle.textContent = activeScenario?.completeTitle || "已完成操作教學";
  ui.completeDesc.textContent = activeScenario?.completeDesc || "";
  ui.completeBackdrop.classList.remove("tour-hidden");
  setTimeout(() => ui.btnFinish.focus(), 40);
}

function enterStep(index) {
  clearStepBindings();
  if (!activeScenario || index >= activeScenario.steps.length) {
    showCompleteScreen();
    return;
  }
  stepIdx = index;
  const step = activeScenario.steps[stepIdx];
  const total = activeScenario.steps.length;

  ui.completeBackdrop.classList.add("tour-hidden");
  ui.stepBadge.textContent = `步驟 ${stepIdx + 1} / ${total}`;
  ui.stepTitle.textContent = step.title;
  ui.stepDesc.textContent = step.desc;
  ui.stepGate.classList.toggle("tour-hidden", !step.gateText);
  ui.stepGate.textContent = step.gateText || "";

  ui.arrowSvg.classList.remove("tour-hidden");
  ui.spotlight.classList.remove("tour-hidden");
  ui.card.classList.remove("tour-hidden");

  requestAnimationFrame(() => layoutCurrentStep());
  stepCleanup = step.waitFor(() => enterStep(stepIdx + 1), nudgeUser);
}

export function startTour(scenarioId) {
  if (!initialized) initTour();
  const scenario = TOUR_SCENARIOS[scenarioId];
  if (!scenario) return;
  endTour();
  activeScenario = scenario;
  scenario.setup?.();
  ui.root.classList.remove("hidden");
  requestAnimationFrame(() => enterStep(0));
}

export function endTour() {
  clearStepBindings();
  activeScenario = null;
  stepIdx = -1;
  if (!ui) return;
  ui.arrowSvg.classList.add("tour-hidden");
  ui.spotlight.classList.add("tour-hidden");
  ui.card.classList.add("tour-hidden");
  ui.completeBackdrop.classList.add("tour-hidden");
  ui.root.classList.add("hidden");
}

export function initTour() {
  if (initialized) return;
  initialized = true;
  ensureTourRoot();

  /* 統一委派全站所有帶 data-tour 屬性的「使用教學」按鈕 */
  document.addEventListener("click", (e) => {
    const trigger = e.target.closest("[data-tour]");
    if (!trigger) return;
    e.preventDefault();
    const id = resolveScenarioId(trigger.dataset.tour);
    if (TOUR_SCENARIOS[id]) startTour(id);
    else showBriefToast("此分頁的使用教學尚未建立");
  });

  ui.btnAbort.addEventListener("click", endTour);
  ui.btnFinish.addEventListener("click", endTour);
  window.addEventListener("resize", () => {
    if (activeScenario && stepIdx >= 0) layoutCurrentStep();
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initTour, { once: true });
} else {
  initTour();
}

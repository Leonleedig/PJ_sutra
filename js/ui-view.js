/

js/ui-view.js

專責前端網頁介面呈現（View / Presentation Layer）：

通用 UI 元件（Toast 通知、確認視窗、長按進度鈕、清單拖放視覺回饋）

全站主題與 CSS 變數同步（日／夜間模式、字體配色即時套用）

直式經文舞台渲染與已唸游標換頁視覺控制（createStageCursor / renderStageContent）

各功能分頁（載入組合、字體配色、翻頁聲控跳表）與全螢幕編輯層之畫面渲染
*/

const $ = (id) => document.getElementById(id);

// ==========================================
// 1. 通用 HTML 轉義、通知與互動視覺元件
// ==========================================
export function escapeHtml(str) {
return String(str ?? "")
.replace(/&/g, "&")
.replace(/</g, "<")
.replace(/>/g, ">")
.replace(/"/g, """)
.replace(/'/g, "'");
}

export function renderHoldButton({ action, variant, label, title, extraClass = "" }) {
return <button type="button" data-action="${escapeHtml(action)}" title="${escapeHtml(title)}" class="btn-hold-action ${variant} ${extraClass} rounded border text-[10px] transition select-none"> <span class="hold-progress"></span> <span class="hold-label relative z-10 pointer-events-none">${escapeHtml(label)}</span> </button>;
}

const MAX_VISIBLE_TOASTS = 3;

export function showToast(message, type = "info") {
const container = $("toast-container");
if (!container) return;

const palette =
type === "error" ? "bg-red-950/95 border-red-700 text-red-100"
: type === "success" ? "bg-emerald-950/95 border-emerald-700 text-emerald-100"
: type === "warn" ? "bg-amber-950/95 border-amber-700 text-amber-100"
: "bg-neutral-900/95 border-neutral-700 text-neutral-100";
const el = document.createElement("div");
el.className = px-4 py-2.5 rounded-xl border text-xs sm:text-sm shadow-xl backdrop-blur-md transition-all duration-200 opacity-0 translate-y-2 ${palette};
el.textContent = message;

const dismiss = (immediate = false) => {
clearTimeout(el._hideTimer);
clearTimeout(el._removeTimer);
if (immediate) return el.remove();
el.classList.add("opacity-0", "translate-y-2");
el._removeTimer = setTimeout(() => el.remove(), 220);
};
el._dismissToast = dismiss;

container.appendChild(el);
while (container.children.length > MAX_VISIBLE_TOASTS) {
const oldest = container.firstElementChild;
oldest?._dismissToast ? oldest._dismissToast(true) : oldest?.remove();
}

requestAnimationFrame(() => el.classList.remove("opacity-0", "translate-y-2"));
el._hideTimer = setTimeout(() => dismiss(false), 2600);
}

export function syncChoiceGroup(container, value) {
container?.querySelectorAll(".ui-choice-btn").forEach((btn) => {
btn.setAttribute("aria-checked", String(btn.dataset.value === value));
});
}

export function resolveReorderIndex(length, fromIdx, rawToIdx) {
if (fromIdx < 0 || fromIdx >= length) return -1;
const adjusted = rawToIdx > fromIdx ? rawToIdx - 1 : rawToIdx;
const toIdx = Math.max(0, Math.min(length - 1, adjusted));
return toIdx === fromIdx ? -1 : toIdx;
}

export function createModalController() {
const el = $("confirm-modal");
const titleEl = $("confirm-modal-title");
const msgEl = $("confirm-modal-message");
const inputWrap = $("confirm-modal-input-wrap");
const inputEl = $("confirm-modal-input");
const btnOk = $("btn-confirm-ok");
let resolver = null;
let isPromptMode = false;

function close(result) {
el.classList.add("hidden");
const resolve = resolver;
resolver = null;
if (resolve) resolve(result);
}

function open({ title = "確認操作", message = "", confirmText = "確認", isPrompt = false, defaultValue = "", placeholder = "請輸入名稱" } = {}) {
if (resolver) close(isPromptMode ? null : false);
isPromptMode = isPrompt;
titleEl.textContent = title;
msgEl.textContent = message;
btnOk.textContent = confirmText;
inputWrap.classList.toggle("hidden", !isPrompt);
if (isPrompt) {
inputEl.value = defaultValue;
inputEl.placeholder = placeholder;
}
el.classList.remove("hidden");
if (isPrompt) setTimeout(() => { inputEl.focus(); inputEl.select(); }, 30);
return new Promise((resolve) => { resolver = resolve; });
}

$("btn-confirm-cancel").addEventListener("click", () => close(isPromptMode ? null : false));
btnOk.addEventListener("click", () => close(isPromptMode ? inputEl.value : true));
inputEl.addEventListener("keydown", (e) => {
if (e.key === "Enter") { e.preventDefault(); close(inputEl.value); }
else if (e.key === "Escape") { e.preventDefault(); close(null); }
});
el.addEventListener("click", (e) => { if (e.target === el) close(isPromptMode ? null : false); });

return {
confirm: (opts = {}) => open({ ...opts, isPrompt: false }),
prompt: (opts = {}) => open({ title: "輸入名稱", ...opts, isPrompt: true }),
isOpen: () => Boolean(resolver)
};
}

const holdControllers = [];

export function cancelAllHoldActions() {
holdControllers.forEach((ctrl) => ctrl.cancel(false));
}

export function bindHoldAction(container, { selector, getConfig, onComplete }) {
let ctx = null;

function cancel(showNotice = true) {
if (!ctx) return;
clearInterval(ctx.tickTimer);
clearTimeout(ctx.doneTimer);
const { btn, defaultLabel, cancelMessage } = ctx;
if (btn) {
btn.classList.remove("is-holding");
const labelEl = btn.querySelector(".hold-label");
if (labelEl) labelEl.textContent = defaultLabel;
}
ctx = null;
if (showNotice && cancelMessage) showToast(cancelMessage, "info");
}

container.addEventListener("pointerdown", (e) => {
const btn = e.target.closest(selector);
if (!btn || btn.disabled || (e.button !== undefined && e.button !== 0)) return;
const cfg = getConfig(btn);
if (!cfg) return;

e.stopPropagation();
e.preventDefault();
cancel(false);

const { durationSec, defaultLabel, cancelMessage, payload } = cfg;
btn.classList.add("is-holding");
const labelEl = btn.querySelector(".hold-label");
let remain = durationSec;
if (labelEl) labelEl.textContent = `按住 ${remain}s`;

const tickTimer = setInterval(() => {
  remain -= 1;
  if (remain > 0 && labelEl) labelEl.textContent = `按住 ${remain}s`;
}, 1000);

const doneTimer = setTimeout(async () => {
  clearInterval(tickTimer);
  btn.classList.remove("is-holding");
  if (labelEl) labelEl.textContent = defaultLabel;
  ctx = null;
  await onComplete(payload, btn);
}, durationSec * 1000);

ctx = { btn, tickTimer, doneTimer, defaultLabel, cancelMessage };


});

container.addEventListener("pointerup", () => ctx && cancel(true));
container.addEventListener("pointerleave", () => ctx && cancel(true));
container.addEventListener("pointercancel", () => ctx && cancel(false));
container.addEventListener("contextmenu", (e) => { if (e.target.closest(".btn-hold-action")) e.preventDefault(); });

const controller = { cancel, isHolding: () => Boolean(ctx) };
holdControllers.push(controller);
return controller;
}

export function bindVerticalListSort(container, { itemSelector, idAttr, getIsBlocked, getItems, onReorder }) {
let dragId = "";
const clearHints = () => container.querySelectorAll(".preset-insert-top, .preset-insert-bottom")
.forEach((el) => el.classList.remove("preset-insert-top", "preset-insert-bottom"));

container.addEventListener("dragstart", (e) => {
if (getIsBlocked?.() || e.target.closest(".btn-hold-action")) return e.preventDefault();
const card = e.target.closest(itemSelector);
dragId = card?.dataset[idAttr] || "";
if (!dragId) return;
card.classList.add("preset-dragging");
e.dataTransfer.effectAllowed = "move";
e.dataTransfer.setData("text/plain", dragId);
});

container.addEventListener("dragover", (e) => {
if (!dragId) return;
e.preventDefault();
e.dataTransfer.dropEffect = "move";
clearHints();
const targetCard = e.target.closest(itemSelector);
if (!targetCard || targetCard.dataset[idAttr] === dragId) return;
const rect = targetCard.getBoundingClientRect();
targetCard.classList.add(e.clientY < rect.top + rect.height / 2 ? "preset-insert-top" : "preset-insert-bottom");
});

container.addEventListener("dragleave", (e) => { if (e.target === container) clearHints(); });

container.addEventListener("drop", async (e) => {
if (!dragId) return;
e.preventDefault();
clearHints();

const list = getItems();
const fromIdx = list.findIndex((item) => item.id === dragId);
dragId = "";
if (fromIdx === -1) return;

const targetCard = e.target.closest(itemSelector);
let rawTargetIdx = list.length;
if (targetCard) {
  const idx = list.findIndex((item) => item.id === targetCard.dataset[idAttr]);
  if (idx !== -1) {
    const rect = targetCard.getBoundingClientRect();
    rawTargetIdx = e.clientY < rect.top + rect.height / 2 ? idx : idx + 1;
  }
}

const toIdx = resolveReorderIndex(list.length, fromIdx, rawTargetIdx);
if (toIdx !== -1) await onReorder(fromIdx, toIdx);


});

container.addEventListener("dragend", (e) => {
e.target.closest(itemSelector)?.classList.remove("preset-dragging");
clearHints();
dragId = "";
});
}

// ==========================================
// 2. 全站主題與控制台分頁可見性呈現
// ==========================================
export function renderUiTheme(theme) {
const isLight = theme === "light";
document.body.classList.toggle("ui-light", isLight);
$("ui-theme-icon").textContent = isLight ? "☾" : "☀";
$("ui-theme-label").textContent = isLight ? "夜間" : "日間";
}

export function renderActiveTab(tabName) {
document.querySelectorAll(".tab-btn").forEach((btn) => {
btn.setAttribute("aria-selected", String(btn.dataset.tab === tabName));
});
document.querySelectorAll(".tab-panel").forEach((panel) => {
panel.classList.toggle("hidden", panel.id !== tab-${tabName});
});
}

export function renderMenuVisibility(menuOverlay, isOpen) {
menuOverlay.classList.toggle("hidden", !isOpen);
}

// ==========================================
// 3. 舞台經文排版解析與直排游標換頁呈現
// ==========================================
const PUNCT_CHARS = "，。、；：？！「」『』（）《》〈〉【】…—,.!?;:"'()\[\]";
const PUNCTUATION_REGEX = new RegExp([${PUNCT_CHARS}]+, "g");
const NON_SPOKEN_CHAR_REGEX = new RegExp(^[\\s\\u3000${PUNCT_CHARS}・●○◇◆□■※－–-]$);

export function formatTextByPunctuation(text, mode) {
if (!text || mode === "keep") return text;
if (mode === "space") return text.replace(PUNCTUATION_REGEX, " ").replace(/ +$/g, "");
if (mode === "remove") return text.replace(PUNCTUATION_REGEX, "");
return text;
}

function appendTrackableText(container, text, charCollector) {
const str = String(text || "");
if (!charCollector) {
container.appendChild(document.createTextNode(str));
return;
}
let plainBuf = "";
const flushPlain = () => {
if (plainBuf) {
container.appendChild(document.createTextNode(plainBuf));
plainBuf = "";
}
};
for (const ch of str) {
if (NON_SPOKEN_CHAR_REGEX.test(ch)) {
plainBuf += ch;
} else {
flushPlain();
const span = document.createElement("span");
span.className = "sutra-char";
span.dataset.charIndex = String(charCollector.length);
span.textContent = ch;
container.appendChild(span);
charCollector.push(span);
}
}
flushPlain();
}

export function renderStageContent(dom, { titleText, rawContent, punctuationMode, trackChars = true, onCharsCollected }) {
dom.titleRail.textContent = String(titleText || "").trim();
const lines = String(rawContent || "").replace(/\r\n/g, "\n").split("\n");
const fragment = document.createDocumentFragment();
const collectedChars = trackChars ? [] : null;

lines.forEach((rawLine) => {
const trimmed = rawLine.trim();
if (!trimmed) {
const spacer = document.createElement("div");
spacer.innerHTML = " ";
fragment.appendChild(spacer);
return;
}

const titleMatch = trimmed.match(/^(?:標題|標)\s*[：:]\s*(.*)$/);
if (titleMatch) {
  const div = document.createElement("div");
  div.className = "sutra-title-line";
  appendTrackableText(div, titleMatch[1] || " ", collectedChars);
  fragment.appendChild(div);
  return;
}

const fullNoteMatch = trimmed.match(/^註\s*[：:]\s*(.*)$/);
if (fullNoteMatch) {
  const div = document.createElement("div");
  div.className = "sutra-note-line";
  div.textContent = formatTextByPunctuation(fullNoteMatch[1], punctuationMode) || " ";
  fragment.appendChild(div);
  return;
}

const inlineNoteIdx = rawLine.search(/註\s*[：:]/);
if (inlineNoteIdx > 0) {
  const div = document.createElement("div");
  appendTrackableText(div, formatTextByPunctuation(rawLine.slice(0, inlineNoteIdx), punctuationMode), collectedChars);
  const noteSpan = document.createElement("span");
  noteSpan.className = "sutra-note-inline";
  noteSpan.textContent = formatTextByPunctuation(rawLine.slice(inlineNoteIdx).replace(/^註\s*[：:]\s*/, ""), punctuationMode);
  div.appendChild(noteSpan);
  fragment.appendChild(div);
  return;
}

const div = document.createElement("div");
const formatted = formatTextByPunctuation(rawLine, punctuationMode);
if (formatted) appendTrackableText(div, formatted, collectedChars);
else div.textContent = " ";
fragment.appendChild(div);


});

dom.sutraContent.replaceChildren(fragment);
if (trackChars && onCharsCollected) onCharsCollected(collectedChars);
}

export function createStageCursor({ dom, getVoiceState, onBoundaryNotice }) {
let charEls = [];
let turningPage = false;
let pageTurnDelayTimer = 0;
let pageTurnCooldownTimer = 0;
let padRightCache = 24;
let padLeftCache = 24;
let dotAnim = null;

function refreshPaddingCache() {
const cs = getComputedStyle(dom.sutraContent);
padRightCache = parseFloat(cs.paddingRight) || 24;
padLeftCache = parseFloat(cs.paddingLeft) || 24;
}

function clearPageTimers() {
clearTimeout(pageTurnDelayTimer);
clearTimeout(pageTurnCooldownTimer);
pageTurnDelayTimer = 0;
pageTurnCooldownTimer = 0;
turningPage = false;
}

function applyMarkClass() {
const voice = getVoiceState();
const styleClass = voice-mark-${voice.markStyle || "fade"};
[dom.sutraContent, dom.appearancePreviewBox].forEach((el) => {
el?.classList.remove("voice-mark-fade", "voice-mark-accent", "voice-mark-none");
el?.classList.add(styleClass);
});
}

function updateProgressUI() {
const voice = getVoiceState();
const total = charEls.length;
const current = Math.max(0, Math.min(total, voice.cursorIdx + 1));
dom.voiceProgressText.textContent = ${current} / ${total} 字;
}

function syncAnnotations() {
const voice = getVoiceState();
applyMarkClass();
const total = charEls.length;
if (voice.cursorIdx >= total) voice.cursorIdx = total - 1;
const cur = voice.cursorIdx;
for (let i = 0; i < total; i++) {
charEls[i].classList.toggle("is-read", i <= cur);
charEls[i].classList.toggle("is-current", i === cur);
}
updateProgressUI();
}

function flashDot(type = "pulse") {
const voice = getVoiceState();
const dot = dom.voiceStageDot;
if (!dot || !voice.listening || typeof dot.animate !== "function") return;
dotAnim?.cancel();
const isPage = type === "page";
dotAnim = dot.animate(
[
{
transform: isPage ? "scale(1.9)" : "scale(1.65)",
backgroundColor: isPage ? "#38bdf8" : "#fbbf24",
boxShadow: isPage ? "0 0 16px rgba(56, 189, 248, 0.95)" : "0 0 14px rgba(251, 191, 36, 0.9)"
},
{
transform: "scale(1)",
backgroundColor: "rgba(52, 211, 153, 0.8)",
boxShadow: "0 0 8px rgba(52, 211, 153, 0.7)"
}
],
{ duration: isPage ? 420 : 200, easing: "ease-out" }
);
dotAnim.onfinish = () => { dotAnim = null; };
}

function scrollCharToPageStart(charEl) {
if (!charEl?.isConnected) return;
const stageRect = dom.stage.getBoundingClientRect();
const deltaLeft = charEl.getBoundingClientRect().right - (stageRect.right - padRightCache);
if (Math.abs(deltaLeft) > 2) dom.stage.scrollBy({ left: deltaLeft, behavior: "smooth" });
}

function checkEndOfPageAndTurn(curIdx) {
if (turningPage) return;
const curEl = charEls[curIdx];
if (!curEl?.isConnected) return;

const stageRect = dom.stage.getBoundingClientRect();
const curRect = curEl.getBoundingClientRect();
const nextEl = charEls[curIdx + 1] || null;
const nextBeyondLeft = nextEl && nextEl.getBoundingClientRect().left < stageRect.left + 6;
const curBeyondLeft = curRect.left < stageRect.left + 6 && curRect.right < stageRect.right;
if (!nextBeyondLeft && !curBeyondLeft) return;

const alignTarget = nextBeyondLeft ? nextEl : curEl;
turningPage = true;
flashDot("page");
pageTurnDelayTimer = setTimeout(() => {
  pageTurnDelayTimer = 0;
  scrollCharToPageStart(alignTarget);
  pageTurnCooldownTimer = setTimeout(() => {
    pageTurnCooldownTimer = 0;
    turningPage = false;
  }, 520);
}, 140);


}

function binarySearchFirst(predicate) {
let lo = 0;
let hi = charEls.length - 1;
let ans = -1;
while (lo <= hi) {
const mid = (lo + hi) >> 1;
if (predicate(charEls[mid])) { ans = mid; hi = mid - 1; }
else lo = mid + 1;
}
return ans;
}

function setCursor(targetIdx, { scrollMode = "none" } = {}) {
const voice = getVoiceState();
const total = charEls.length;
if (total === 0) return;

clearPageTimers();
const clamped = Math.max(-1, Math.min(total - 1, targetIdx));
const prevIdx = voice.cursorIdx;
voice.cursorIdx = clamped;

if (Math.abs(clamped - prevIdx) === 1) {
  if (prevIdx >= 0 && charEls[prevIdx]) {
    charEls[prevIdx].classList.remove("is-current");
    charEls[prevIdx].classList.toggle("is-read", prevIdx <= clamped);
  }
  if (clamped >= 0 && charEls[clamped]) charEls[clamped].classList.add("is-read", "is-current");
} else {
  for (let i = 0; i < total; i++) {
    charEls[i].classList.toggle("is-read", i <= clamped);
    charEls[i].classList.toggle("is-current", i === clamped);
  }
}

updateProgressUI();

if (clamped === -1) {
  if (scrollMode !== "none") dom.stage.scrollTo({ left: 0, behavior: "smooth" });
  return;
}

const curEl = charEls[clamped];
if (!curEl || scrollMode === "none") return;
if (scrollMode === "voice") return checkEndOfPageAndTurn(clamped);
if (scrollMode === "align-start") return scrollCharToPageStart(curEl);

const stageRect = dom.stage.getBoundingClientRect();
const curRect = curEl.getBoundingClientRect();
if (scrollMode === "step-forward") {
  if (curRect.left < stageRect.left + 8 || curRect.right > stageRect.right - 8) scrollCharToPageStart(curEl);
} else if (scrollMode === "step-backward") {
  if (curRect.right > stageRect.right - 8) dom.stage.scrollBy({ left: curRect.left - (stageRect.left + padLeftCache), behavior: "smooth" });
  else if (curRect.left < stageRect.left + 8) scrollCharToPageStart(curEl);
}


}

function step(delta) {
const voice = getVoiceState();
if (charEls.length === 0) return;
const nextIdx = voice.cursorIdx + delta;
if (nextIdx >= charEls.length) return onBoundaryNotice?.("已至經文結尾");
if (nextIdx < -1) return;
setCursor(nextIdx, { scrollMode: delta > 0 ? "step-forward" : "step-backward" });
flashDot("pulse");
}

function turnPage(direction) {
if (charEls.length === 0) return;
const stageRect = dom.stage.getBoundingClientRect();
const startEdge = stageRect.right - padRightCache;
const stepPx = dom.stage.clientWidth * 0.85;

if (direction > 0) {
  const targetX = startEdge - stepPx;
  let targetIdx = binarySearchFirst((el) => el.getBoundingClientRect().right <= targetX + 12);
  if (targetIdx === -1) targetIdx = binarySearchFirst((el) => el.getBoundingClientRect().left < stageRect.left + 8);
  if (targetIdx === -1) return onBoundaryNotice?.("已至最後一頁");
  setCursor(targetIdx, { scrollMode: "align-start" });
} else {
  const targetX = startEdge + stepPx;
  const found = binarySearchFirst((el) => el.getBoundingClientRect().right <= targetX + 12);
  const targetIdx = found === -1 ? 0 : found;
  if (targetIdx === 0) {
    setCursor(0, { scrollMode: "none" });
    dom.stage.scrollTo({ left: 0, behavior: "smooth" });
  } else {
    setCursor(targetIdx, { scrollMode: "align-start" });
  }
}
flashDot("page");


}

function advance() {
const voice = getVoiceState();
if (charEls.length === 0) return;
const nextIdx = voice.cursorIdx + 1;
if (nextIdx >= charEls.length) return onBoundaryNotice?.("已誦至經文結尾");
setCursor(nextIdx, { scrollMode: "voice" });
flashDot("pulse");
}

function reset(scrollToStart = true) {
const voice = getVoiceState();
clearPageTimers();
voice.cursorIdx = -1;
syncAnnotations();
if (scrollToStart) dom.stage.scrollTo({ left: 0, behavior: "smooth" });
}

return {
refreshPaddingCache,
clearPageTimers,
applyMarkClass,
updateProgressUI,
flashDot,
setCharEls(els) { charEls = els; syncAnnotations(); },
setCursor,
step,
turnPage,
advance,
reset
};
}

// ==========================================
// 4. 分頁 1（載入與組合）介面渲染
// ==========================================
export function renderTextsFeedback(feedbackEl, message, type = "info") {
feedbackEl.textContent = message;
feedbackEl.className = mb-4 rounded-xl p-3.5 text-sm border ${type === "error" ? "ui-alert-error" : "ui-alert-warn"};
feedbackEl.classList.remove("hidden");
}

export function hideTextsFeedback(feedbackEl) {
feedbackEl.classList.add("hidden");
}

export function renderComboControls({ comboCountEl, comboTabBadgeEl, btnToEditor, count, hasSelectedSourceDoc }) {
comboCountEl.textContent = ${count} 段經文;
comboTabBadgeEl.textContent = String(count);
comboTabBadgeEl.classList.toggle("hidden", count === 0);
btnToEditor.textContent = count > 0 || hasSelectedSourceDoc ? "編輯" : "新增";
}

export function renderComboPlatter(platterEl, comboItems) {
if (comboItems.length === 0) {
platterEl.innerHTML = <div class="combo-empty flex flex-col items-center justify-center text-center text-xs ui-muted select-none pointer-events-none gap-1"> <span>拖放左側文本在此組合</span><span class="text-[11px] opacity-75">後讀◀ ── 先讀</span> </div>;
return;
}

const fragment = document.createDocumentFragment();
comboItems.forEach((item, index) => {
const chip = document.createElement("div");
chip.draggable = true;
chip.dataset.comboIndex = String(index);
chip.className = "combo-chip relative rounded-xl border px-2.5 py-2 flex items-center justify-between gap-1.5 cursor-grab active:cursor-grabbing transition select-none overflow-hidden";
chip.innerHTML = <span class="text-xs font-medium ui-text truncate">${escapeHtml(item.title)}</span> <button type="button" data-action="remove-combo" data-combo-index="${index}" title="移出組合" class="shrink-0 w-5 h-5 rounded-md text-xs flex items-center justify-center transition">×</button>;
fragment.appendChild(chip);
});
platterEl.replaceChildren(fragment);
}

export function renderFirestoreList(listEl, { list, isMaster, activeDoc }) {
if (list.length === 0) {
listEl.innerHTML = <div class="text-xs ui-muted text-center py-10 px-3">${isMaster ? "目前正本文庫尚無資料" : "目前雲端謄本尚無資料"}</div>;
return;
}

const fragment = document.createDocumentFragment();
list.forEach((item) => {
const isCurrentStage = activeDoc.id === item.id && activeDoc.source === item.source;
const preview = String(item.content || "").replace(/^(?:標題|標|註)\s*[：:]\s*/gm, "").replace(/\s+/g, "").slice(0, 15);
const card = document.createElement("div");
card.draggable = true;
card.dataset.docId = item.id;
card.dataset.source = item.source;
card.className = source-doc-card group rounded-xl border p-3 cursor-pointer transition select-none space-y-1 ${isCurrentStage ? "is-active" : ""};

const actionBtns = isMaster ? "" : `<div class="flex items-center gap-1 shrink-0">
  ${renderHoldButton({ action: "promote-doc", variant: "btn-promote-hold", label: "存成正本", title: "按住超過 5 秒轉移至正本文庫", extraClass: "px-1.5 py-0.5" })}
  ${renderHoldButton({ action: "delete-doc", variant: "btn-delete-hold", label: "刪除", title: "按住超過 3 秒刪除雲端謄本", extraClass: "px-1.5 py-0.5" })}
</div>`;

card.innerHTML = `<div class="flex items-center justify-between gap-2">
  <h4 class="text-sm font-medium ui-text truncate">${escapeHtml(item.title)}</h4>${actionBtns}
</div><p class="text-xs ui-muted truncate">${escapeHtml(preview || "（空白內容）")}</p>`;
fragment.appendChild(card);


});
listEl.replaceChildren(fragment);
}

export function renderSourceTabSelection(sourceTabsEl, activeSourceTab) {
sourceTabsEl.querySelectorAll(".source-tab-btn").forEach((btn) => {
btn.setAttribute("aria-selected", String(btn.dataset.sourceTab === activeSourceTab));
});
}

// ==========================================
// 5. 分頁 2（字體與配色）介面渲染與 CSS 變數同步
// ==========================================
const CSS_PREFIX = { title: "--title-", sutra: "--", note: "--note-" };

export function syncSharedStyleControls({ sharedPanel, labelColor, textOnlyControls, inputColor, valColor, appearance, activeStyleTarget }) {
const isBg = activeStyleTarget === "bg";
const group = appearance.styles[activeStyleTarget] || appearance.styles.sutra;

labelColor.textContent = isBg ? "背景色" : "字色";
const colorHex = String((isBg ? appearance.bgColor : group.color) || "#e8dec8").toUpperCase();
inputColor.value = colorHex;
valColor.textContent = colorHex;
textOnlyControls.forEach((el) => el.classList.toggle("style-prop-disabled", isBg));

sharedPanel.querySelectorAll("[data-style-prop]").forEach((el) => {
const prop = el.dataset.styleProp;
if (prop !== "color") el.disabled = isBg;
if (isBg) return;
el.value = group[prop];
if (el.tagName === "SELECT" && !el.value && el.options.length > 0) el.selectedIndex = 0;
const valEl = el.dataset.valTarget && $(el.dataset.valTarget);
if (valEl) {
const dec = el.dataset.decimals;
valEl.textContent = ${dec ? Number(group[prop]).toFixed(Number(dec)) : group[prop]}${el.dataset.unit || ""};
}
});
}

export function renderStyleTargetSelection(previewBox, targetKey) {
previewBox.classList.toggle("preview-bg-active", targetKey === "bg");
previewBox.querySelectorAll("[data-style-target]").forEach((el) => {
el.classList.toggle("preview-line-active", el.dataset.styleTarget === targetKey);
});
}

export function applyAppearanceStyles({ appearance, styleGroupKeys, punctOptions, editorPunctHint }) {
const root = document.documentElement;
root.style.setProperty("--bg-color", appearance.bgColor);

styleGroupKeys.forEach((key) => {
const p = CSS_PREFIX[key];
const s = appearance.styles[key];
root.style.setProperty(${p}font-family, s.font);
root.style.setProperty(${p}font-weight, String(s.weight));
root.style.setProperty(key === "sutra" ? "--text-color" : ${p}color, s.color);
root.style.setProperty(${p}font-size, ${s.size}px);
root.style.setProperty(${p}letter-spacing, ${s.letterSpacing}em);
root.style.setProperty(${p}line-height, String(s.lineHeight));
});

syncChoiceGroup(punctOptions, appearance.punctuation);
editorPunctHint.classList.toggle("hidden", appearance.punctuation === "keep");
}

export function renderStylePresetList(presetListEl, { presets, activePresetId, defaultAppearance, isProtectedPreset }) {
if (presets.length === 0) {
presetListEl.innerHTML = <div class="text-xs ui-muted text-center py-10 px-3">目前沒有雲端樣式方案</div>;
return;
}

const fragment = document.createDocumentFragment();
presets.forEach((preset, index) => {
const bgColor = preset.data?.bgColor || defaultAppearance.bgColor;
const titleColor = preset.data?.styles?.title?.color || preset.data?.titleColor || defaultAppearance.styles.title.color;
const isActive = activePresetId === preset.id;
const isProtected = isProtectedPreset(preset);

const card = document.createElement("div");
card.draggable = true;
card.dataset.presetId = preset.id;
card.dataset.presetIndex = String(index);
if (isProtected) card.dataset.protected = "true";
card.style.backgroundColor = bgColor;
card.style.color = titleColor;
card.className = `preset-card group rounded-xl border px-3 py-2.5 cursor-grab active:cursor-grabbing transition select-none flex items-center justify-between gap-2 ${
  isActive ? "border-amber-400 ring-2 ring-amber-400/75 shadow-md" : "border-neutral-600/70 hover:border-amber-400/80"
}`;
card.innerHTML = `<div class="flex items-center gap-2 min-w-0">
  <span class="opacity-55 group-hover:opacity-90 text-xs shrink-0 pointer-events-none" aria-hidden="true">⋮⋮</span>
  <span class="text-sm font-medium truncate">${escapeHtml(preset.id)}</span>
</div>${isProtected ? "" : renderHoldButton({ action: "delete-preset", variant: "btn-delete-hold", label: "刪除", title: "按住超過 3 秒以刪除雲端樣式方案", extraClass: "shrink-0 px-2 py-0.5" })}`;
fragment.appendChild(card);


});
presetListEl.replaceChildren(fragment);
}

// ==========================================
// 6. 全螢幕編輯層介面狀態渲染
// ==========================================
export function renderEditorDirty(dirtyDotEl, isDirty) {
dirtyDotEl.classList.toggle("hidden", !isDirty);
}

export function renderEditorOpen({ layerEl, titleEl, contentEl, capsuleEl, drawerEl, statusEl, editorPunctHint, title, content, docId, isBlank, punctuationMode }) {
titleEl.value = title;
contentEl.value = content;
statusEl.textContent = docId ? 編輯雲端謄本：${docId} : isBlank ? "新增空白謄本" : "編寫謄本";
editorPunctHint.classList.toggle("hidden", punctuationMode === "keep");
drawerEl.classList.add("hidden");
capsuleEl.classList.remove("hidden", "capsule-faded");
layerEl.classList.remove("hidden", "editor-peeking");
setTimeout(() => (isBlank && !title ? titleEl : contentEl).focus(), 30);
}

export function renderEditorClose({ layerEl, capsuleEl, drawerEl }) {
layerEl.classList.add("hidden");
capsuleEl.classList.add("hidden");
drawerEl.classList.add("hidden");
}

export function renderEditorPeek(layerEl, isPeeking) {
layerEl.classList.toggle("editor-peeking", isPeeking);
}

// ==========================================
// 7. 分頁 3（翻頁設定與聲控跳表）介面渲染
// ==========================================
export function createVoiceGateMap(tabVoiceEl) {
return Object.fromEntries(
[...tabVoiceEl.querySelectorAll("[data-meter-gate]")].map((el) => [
el.dataset.meterGate,
{
valEl: el.querySelector('[data-role="val"]'),
barEl: el.querySelector('[data-role="bar"]'),
ledEl: el.querySelector('[data-role="led"]')
}
])
);
}

export function renderVoiceMeters(voiceGates, meters) {
Object.entries(meters).forEach(([key, data]) => {
const gate = voiceGates[key];
if (gate) {
gate.valEl.textContent = String(data.value ?? 0);
gate.barEl.style.width = ${data.value ?? 0}%;
gate.ledEl.classList.toggle("is-lit", Boolean(data.lit));
}
});
}

export function renderVoiceControls({ tabVoiceEl, markStyleOptions, voiceState }) {
tabVoiceEl.querySelectorAll("[data-voice-key]").forEach((input) => {
const val = voiceState[input.dataset.voiceKey];
input.value = val;
const valEl = input.dataset.valTarget && $(input.dataset.valTarget);
if (valEl) valEl.textContent = ${val}${input.dataset.unit || ""};
});
syncChoiceGroup(markStyleOptions, voiceState.markStyle);
}

export function renderVoiceStatus({ voiceTabDot, voiceStageDot, statusBadgeEl, btnToggle, btnCalibrate, voiceState }) {
const { listening, paused, calibrating } = voiceState;
voiceTabDot.classList.toggle("hidden", !listening);
voiceStageDot.classList.toggle("hidden", !listening);
voiceStageDot.classList.toggle("is-paused", listening && paused);

const [statusText, statusClass] =
calibrating ? ["底噪校準中…", "ui-accent text-xs shrink-0"]
: listening && paused ? ["已暫停收音", "ui-muted text-xs shrink-0"]
: listening ? ["收音監聽中", "text-emerald-500 text-xs font-medium shrink-0"]
: ["待命中", "ui-muted text-xs shrink-0"];
statusBadgeEl.textContent = statusText;
statusBadgeEl.className = statusClass;

btnToggle.textContent = listening ? "停止麥克風跟讀" : "啟用麥克風跟讀";
btnToggle.classList.toggle("bg-red-600/90", listening);
btnToggle.classList.toggle("hover:bg-red-500", listening);
btnToggle.classList.toggle("bg-emerald-600/90", !listening);
btnToggle.classList.toggle("hover:bg-emerald-500", !listening);

btnCalibrate.disabled = calibrating;
btnCalibrate.textContent = calibrating ? "請保持靜默 2.5s…" : "環境底噪校準";
}

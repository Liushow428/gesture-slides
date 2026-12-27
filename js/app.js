import { DEFAULTS, loadConfig, saveConfig } from "./config.js";
import { byName, isDeck, isImage, openDeck, PracticeDeck } from "./decks.js";
import { GestureEngine, palmCenter, POSE_NAMES } from "./gestures.js";
import { BONES, GESTURES, handSvg } from "./hand-art.js";
import { Overlay } from "./overlay.js";
import { Tracker } from "./tracker.js";

const $ = (id) => document.getElementById(id);
const cfg = loadConfig();
const engine = new GestureEngine(cfg);
const overlay = new Overlay({ ink: $("ink"), laser: $("laser"), black: $("black") });
const tracker = new Tracker(cfg, $("camera-view"), onFrame);

let deck = null;
let page = 0;
let renderId = 0;

/* ---------- 首頁：選簡報 ---------- */

$("gestures").innerHTML = GESTURES.map(
  (g) => `<li>${handSvg(g.fingers, g.arrow)}<div><strong>${g.does}</strong><span>${g.name}</span></div></li>`,
).join("");

function showError(message = "") {
  $("home-error").textContent = message;
}

async function openFiles(files, title) {
  if (!files.length) return;
  showError();
  document.body.classList.add("loading");
  try {
    const opened = await openDeck(files);
    if (title) opened.title = title;
    startShow(opened);
  } catch (err) {
    showError(err.message);
  } finally {
    document.body.classList.remove("loading");
  }
}

$("pick-file").onclick = () => $("file-input").click();
$("file-input").onchange = (e) => {
  openFiles([...e.target.files]);
  e.target.value = "";
};
$("practice").onclick = () => startShow(new PracticeDeck());

$("pick-folder").onclick = async () => {
  if (!window.showDirectoryPicker) return $("folder-input").click();
  try {
    const root = await showDirectoryPicker({ id: "slides" });
    listFolder(root.name, await readFolder(root));
  } catch (err) {
    if (err.name !== "AbortError") showError("這個資料夾讀不到。選另一個資料夾，或直接選擇簡報檔。");
  }
};
$("folder-input").onchange = (e) => {
  const entries = [...e.target.files].map((file) => ({
    name: file.name,
    dir: file.webkitRelativePath.split("/").slice(1, -1).join("/"),
    open: async () => file,
  }));
  listFolder(e.target.files[0]?.webkitRelativePath.split("/")[0] ?? "", entries);
  e.target.value = "";
};

/** 讀取資料夾內的檔案清單，往下最多三層。檔案內容等點開才讀。 */
async function readFolder(handle, dir = "", depth = 0, out = []) {
  for await (const [name, item] of handle.entries()) {
    if (out.length >= 2000) break;
    if (item.kind === "file") out.push({ name, dir, open: () => item.getFile() });
    else if (depth < 3 && !name.startsWith(".")) {
      await readFolder(item, dir ? `${dir}/${name}` : name, depth + 1, out).catch(() => {});
    }
  }
  return out;
}

function listFolder(folder, entries) {
  showError();
  const rows = entries
    .filter((e) => isDeck(e.name))
    .map((e) => ({ label: e.name, sub: e.dir, open: async () => [await e.open()] }));

  const images = new Map();
  for (const e of entries.filter((e) => isImage(e.name))) images.set(e.dir, [...(images.get(e.dir) ?? []), e]);
  for (const [dir, group] of images) {
    const label = `${dir.split("/").at(-1) || folder}（${group.length} 張圖片）`;
    rows.push({ label, sub: dir, title: label, open: () => Promise.all(group.map((e) => e.open())) });
  }
  rows.sort((a, b) => byName(a.sub, b.sub) || byName(a.label, b.label));

  $("folder-name").textContent = folder;
  $("folder-empty").hidden = rows.length > 0;
  $("folder-list").replaceChildren(
    ...rows.map((row) => {
      const li = document.createElement("li");
      const button = document.createElement("button");
      button.append(row.label);
      if (row.sub) button.append(Object.assign(document.createElement("small"), { textContent: row.sub }));
      button.onclick = async () => openFiles(await row.open().catch(() => []), row.title);
      li.append(button);
      return li;
    }),
  );
  $("screen-start").hidden = true;
  $("screen-folder").hidden = false;
}
$("folder-back").onclick = () => {
  $("screen-start").hidden = false;
  $("screen-folder").hidden = true;
};

addEventListener("dragover", (e) => {
  e.preventDefault();
  $("screen").classList.add("dropping");
});
addEventListener("dragleave", (e) => e.relatedTarget || $("screen").classList.remove("dropping"));
addEventListener("drop", (e) => {
  e.preventDefault();
  $("screen").classList.remove("dropping");
  if (!deck) openFiles([...e.dataTransfer.files]);
});

/* ---------- 放映 ---------- */

let wakeLock;

function startShow(opened) {
  deck = opened;
  page = 0;
  $("home").hidden = true;
  $("show").hidden = false;
  $("deck-title").textContent = deck.title;
  $("deck-note").textContent = deck.note ?? "";
  document.title = `${deck.title}｜手勢簡報`;
  overlay.clear();
  overlay.toggleBlack(false);
  layout();
  startCamera();
  navigator.wakeLock?.request("screen").then((lock) => (wakeLock = lock)).catch(() => {});
}

function endShow() {
  if (document.fullscreenElement) document.exitFullscreen();
  tracker.stop();
  if (engine.active) engine.toggle();
  overlay.pointerOff();
  wakeLock?.release();
  deck.close();
  deck = null;
  $("slide").replaceChildren();
  $("show").hidden = true;
  $("home").hidden = false;
  document.title = "手勢簡報";
}

async function renderPage() {
  if (!deck) return;
  const id = ++renderId;
  const { clientWidth: w, clientHeight: h } = $("stage");
  $("page-now").textContent = `${page + 1} / ${deck.count}`;
  $("prev").disabled = page === 0;
  $("next").disabled = page === deck.count - 1;
  try {
    const el = await deck.render(page, w, h);
    if (id !== renderId) return; // 已經翻到別頁了
    $("slide").replaceChildren(el);
    overlay.resize(parseFloat(el.style.width), parseFloat(el.style.height));
  } catch (err) {
    console.error(err);
    if (id === renderId) $("deck-note").textContent = `第 ${page + 1} 頁顯示不出來，可以先翻到下一頁。`;
  }
}

let layoutTimer;
function layout() {
  clearTimeout(layoutTimer);
  layoutTimer = setTimeout(renderPage, 60);
}
new ResizeObserver(layout).observe($("stage"));

function go(step) {
  const target = page + step;
  if (!deck || target < 0 || target >= deck.count) return;
  page = target;
  overlay.clear(); // 換頁後舊的筆跡沒有意義
  renderPage();
}

const actions = {
  next: () => go(1),
  prev: () => go(-1),
  black: () => overlay.toggleBlack(),
  clear: () => overlay.clear(),
  laser: (e) => overlay.setLaser(e.pos),
  pen: (e) => overlay.setPen(e.pos),
  pointerOff: () => overlay.pointerOff(),
  toggle: () => {},
};

function dispatch(events) {
  for (const event of events) {
    actions[event.kind](event);
    deck?.onEvent?.(event.kind);
  }
}

$("next").onclick = () => go(1);
$("prev").onclick = () => go(-1);
$("end").onclick = endShow;
$("fullscreen").onclick = toggleFullscreen;

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else $("show").requestFullscreen?.().catch(() => {});
}
document.addEventListener("fullscreenchange", () => {
  $("fullscreen").textContent = document.fullscreenElement ? "離開全螢幕" : "全螢幕放映";
  wakeBar();
});

// 全螢幕時，滑鼠停住就收起控制列
let barTimer;
function wakeBar() {
  $("show").classList.remove("idle");
  clearTimeout(barTimer);
  barTimer = setTimeout(() => document.fullscreenElement && $("show").classList.add("idle"), 2500);
}
$("show").addEventListener("pointermove", wakeBar);

const KEYS = {
  ArrowRight: "next", ArrowDown: "next", PageDown: "next", " ": "next",
  ArrowLeft: "prev", ArrowUp: "prev", PageUp: "prev",
  b: "black", e: "clear",
};
addEventListener("keydown", (e) => {
  if (!deck || $("settings").open || e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (key === " " && e.target.closest?.("button")) return; // 空白鍵留給目前的按鈕
  if (KEYS[key]) {
    e.preventDefault();
    dispatch([{ kind: KEYS[key] }]);
  } else if (key === "f") toggleFullscreen();
  else if (key === "l" && tracker.running) dispatch(engine.toggle());
  else if (key === "c") toggleCameraPanel();
});

/* ---------- 鏡頭 ---------- */

async function startCamera() {
  setCamera("loading", "正在啟動鏡頭，第一次需要下載辨識模型…");
  try {
    await tracker.start();
  } catch (err) {
    setCamera("error", err.message);
  }
}
$("camera-retry").onclick = startCamera;
$("camera-toggle").onclick = toggleCameraPanel;

function toggleCameraPanel() {
  const hidden = $("camera").classList.toggle("collapsed");
  $("camera-toggle").textContent = hidden ? "顯示鏡頭" : "隱藏鏡頭";
}

function setCamera(state, message = "") {
  $("camera").dataset.state = state;
  $("camera-message").textContent = message;
}

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function onFrame(hand, t, ctx) {
  if (!deck) return;
  const { width: w, height: h } = ctx.canvas;
  dispatch(engine.update(hand, t, [w, h]));

  const state = engine.active ? "active" : "locked";
  if ($("camera").dataset.state !== state) setCamera(state);
  setText($("lock-state"), engine.active ? "控制中" : "已鎖定");
  setText($("pose"), !hand && !engine.active ? "比 YA 停 1 秒開始" : POSE_NAMES[engine.pose]);
  if (hand) drawHand(ctx, hand);
}

function drawHand(ctx, hand) {
  ctx.lineWidth = 5;
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.strokeStyle = engine.active ? "#ffd23f" : "#ffffff";
  ctx.beginPath();
  for (const bone of BONES) bone.forEach((i, k) => ctx[k ? "lineTo" : "moveTo"](...hand.points[i]));
  ctx.stroke();
  if (engine.holdProgress > 0) {
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.arc(...palmCenter(hand), 62, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * engine.holdProgress);
    ctx.stroke();
  }
}

/* ---------- 設定 ---------- */

// 靈敏度越高，需要揮的距離越短
const sensitivity = { min: 0.8, max: 1.9 };
const flip = (v) => sensitivity.min + sensitivity.max - v;

function fillSettings() {
  $("set-swipe").value = flip(cfg.swipeDistance);
  $("set-zoom").value = cfg.zoom;
  $("zoom-value").textContent = `${cfg.zoom.toFixed(1)} 倍`;
  $("set-reverse").checked = !cfg.swipeUpIsNext;
  $("set-enhance").checked = cfg.enhance;
}
$("open-settings").onclick = () => {
  fillSettings();
  $("settings").showModal();
};
$("settings").addEventListener("input", () => {
  cfg.swipeDistance = flip(Number($("set-swipe").value));
  cfg.zoom = Number($("set-zoom").value);
  cfg.swipeUpIsNext = !$("set-reverse").checked;
  cfg.enhance = $("set-enhance").checked;
  saveConfig(cfg);
  fillSettings();
});
$("settings-reset").onclick = () => {
  for (const k of ["swipeDistance", "zoom", "swipeUpIsNext", "enhance"]) cfg[k] = DEFAULTS[k];
  saveConfig(cfg);
  fillSettings();
};

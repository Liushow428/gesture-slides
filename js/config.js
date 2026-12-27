// 預設參數。使用者在「設定」改過的值會記在瀏覽器裡。
export const DEFAULTS = {
  zoom: 1, // 數位放大畫面中央，站得遠時調高
  enhance: true, // 低光增強
  targetBrightness: 110,
  maxGain: 12,
  denoisePx: 1.2,

  fingerBendDeg: 55, // 彎曲小於這個角度算伸直
  voteFrames: 5,
  lostTolerance: 0.25, // 手短暫消失幾秒內不重置

  // 揮手翻頁。距離以手掌長度為單位，離鏡頭遠近不影響手感
  swipeDistance: 1.3,
  swipeWindow: 0.5,
  swipeCooldown: 0.6,
  swipeOppositeLock: 1.5, // 翻頁後多久內忽略反方向，避免收手時翻回去
  swipeUpIsNext: true,

  holdToggle: 1.0,
  holdBlack: 0.8,
  holdClear: 0.8,

  activeArea: 0.6, // 鏡頭畫面中央多大範圍對應到整張投影片
  smoothMinCutoff: 1.2,
  smoothBeta: 3.0,
};

const KEY = "gesture-slides";
const SAVED = ["zoom", "enhance", "swipeDistance", "swipeUpIsNext"];

export function loadConfig() {
  const cfg = { ...DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    for (const k of SAVED) if (typeof saved[k] === typeof DEFAULTS[k]) cfg[k] = saved[k];
  } catch {
    // 無痕模式等情況讀不到，就用預設值
  }
  return cfg;
}

export function saveConfig(cfg) {
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(SAVED.map((k) => [k, cfg[k]]))));
  } catch {
    // 存不了也不影響這次使用
  }
}

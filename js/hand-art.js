// 用手部關鍵點骨架畫手勢圖。跟辨識時看到的是同一種骨架，不需要圖檔。

export const BONES = [
  [0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17],
];

const BASE = [[-17, -64], [0, -68], [16, -64], [31, -55]]; // 四指的指根
const ANGLE = [-9, -1, 7, 17]; // 四指張開的角度
const LENGTH = [56, 62, 57, 45];

function skeleton(fingers) {
  const p = [[4, 0], [-17, -12], [-31, -27]];
  p.push(...(fingers === "1111" ? [[-44, -41], [-55, -54]] : [[-22, -40], [-6, -42]]));
  BASE.forEach(([x, y], i) => {
    p.push([x, y]);
    if (fingers[i] === "1") {
      const a = (ANGLE[i] * Math.PI) / 180;
      for (const k of [0.45, 0.75, 1]) p.push([x + Math.sin(a) * LENGTH[i] * k, y - Math.cos(a) * LENGTH[i] * k]);
    } else {
      p.push([x - 1, y - 18], [x + 7, y - 14], [x + 7, y + 3]);
    }
  });
  return p;
}

const ARROWS = {
  up: "M66-22V-104M53-90L66-105L79-90",
  down: "M66-104V-22M53-36L66-21L79-36",
};

/** fingers：食指到小指，1 伸直、0 彎曲。arrow：up 或 down。 */
export function handSvg(fingers, arrow) {
  const p = skeleton(fingers);
  const f = (v) => v.toFixed(1);
  const lines = BONES.map((bone) => "M" + bone.map((i) => p[i].map(f).join(" ")).join("L")).join("");
  const dots = p.map(([x, y]) => `<circle cx="${f(x)}" cy="${f(y)}" r="3.4"/>`).join("");
  return `<svg class="hand" viewBox="-64 -138 150 146" aria-hidden="true">
    <path d="${lines}"/>${dots}${arrow ? `<path class="arrow" d="${ARROWS[arrow]}"/>` : ""}</svg>`;
}

export const GESTURES = [
  { fingers: "1100", name: "比 YA，停 1 秒", does: "開始或鎖定控制" },
  { fingers: "1111", arrow: "up", name: "手掌往上揮", does: "下一頁" },
  { fingers: "1111", arrow: "down", name: "手掌往下揮，停住", does: "上一頁" },
  { fingers: "1000", name: "伸食指", does: "雷射筆" },
  { fingers: "1110", name: "伸三指", does: "畫筆" },
  { fingers: "0001", name: "伸小指，停一下", does: "清除筆跡" },
  { fingers: "0000", name: "握拳，停一下", does: "黑畫面" },
];

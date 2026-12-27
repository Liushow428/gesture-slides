// 手勢判斷。這個檔案不碰鏡頭也不碰畫面：輸入手部關鍵點，輸出事件，所以可以單獨測試。
//
// hand = { points: 21 個 [x, y]（像素）, world: 21 個 [x, y, z]（公尺） }

export const POSE_NAMES = {
  none: "沒有手勢",
  palm: "手掌",
  point: "食指",
  victory: "比 YA",
  three: "三指",
  fist: "握拳",
  pinky: "小指",
};

// 食指、中指、無名指、小指是否伸直。
// 刻意不看拇指：拇指的角度最不穩定，不靠它就能分出全部手勢。
const POSES = {
  1111: "palm",
  1000: "point",
  1100: "victory",
  1110: "three",
  "0000": "fist",
  "0001": "pinky",
};

// 每根手指的 [指根, 第二關節, 指尖]
const FINGERS = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
const WRIST = 0, INDEX_MCP = 5, INDEX_TIP = 8, MIDDLE_MCP = 9, PINKY_MCP = 17;

const sub = (a, b) => a.map((v, i) => v - b[i]);
const len = (a) => Math.hypot(...a);
const dist = (a, b) => len(sub(a, b));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function palmCenter({ points: p }) {
  const ids = [WRIST, INDEX_MCP, MIDDLE_MCP, PINKY_MCP];
  return [0, 1].map((k) => ids.reduce((sum, i) => sum + p[i][k], 0) / ids.length);
}

/** 手掌大小（像素）。手掌側轉時長或寬會縮短，取較大的。 */
export function palmSize({ points: p }) {
  return Math.max(dist(p[MIDDLE_MCP], p[WRIST]), dist(p[INDEX_MCP], p[PINKY_MCP]) * 1.3, 1);
}

/** 用 3D 關節角度判斷，手掌歪斜或側轉都適用。 */
export function classify(hand, bendDeg = 55) {
  if (!hand) return "none";
  const w = hand.world;
  const key = FINGERS.map(([mcp, pip, tip]) => {
    const a = sub(w[pip], w[mcp]), b = sub(w[tip], w[pip]);
    const cos = a.reduce((s, v, i) => s + v * b[i], 0) / (len(a) * len(b) + 1e-9);
    const bend = (Math.acos(clamp(cos, -1, 1)) * 180) / Math.PI;
    return bend < bendDeg && dist(w[tip], w[WRIST]) > dist(w[pip], w[WRIST]) ? 1 : 0;
  }).join("");
  return POSES[key] ?? "none";
}

/** One Euro Filter (Casiez et al., CHI 2012)：慢動作濾掉手抖，快動作幾乎不延遲。 */
export class OneEuroFilter {
  constructor(minCutoff, beta) {
    Object.assign(this, { minCutoff, beta });
    this.reset();
  }
  reset() {
    this.t = null;
  }
  next(x, t) {
    if (this.t === null) {
      Object.assign(this, { t, x: [...x], dx: x.map(() => 0) });
      return this.x;
    }
    const dt = t - this.t;
    if (dt <= 0) return this.x;
    const alpha = (cutoff) => {
      const r = 2 * Math.PI * cutoff * dt;
      return r / (r + 1);
    };
    const ad = alpha(1);
    this.dx = this.dx.map((d, i) => (ad * (x[i] - this.x[i])) / dt + (1 - ad) * d);
    const a = alpha(this.minCutoff + this.beta * len(this.dx));
    this.x = this.x.map((v, i) => a * x[i] + (1 - a) * v);
    this.t = t;
    return this.x;
  }
}

const STILL_TIME = 0.12; // 秒
const STILL_SPEED = 1.0; // 每秒移動幾個手掌長以下算停住

/**
 * 上下揮手偵測。把手舉進畫面和把手放下，動作跟揮手很像，所以多了兩個條件：
 *   - 手要先在畫面中停一下才開始偵測，舉手時不會誤判成往上揮
 *   - 往下揮要停在畫面內才算數，把手放下離開畫面時不會誤判
 */
export class SwipeDetector {
  constructor(cfg) {
    this.cfg = cfg;
    this.lastDir = 0;
    this.lastT = -Infinity;
    this.reset();
  }

  reset() {
    this.track = [];
    this.armed = this.pendingDown = false;
  }

  /** 回傳 -1（往上）、1（往下）或 0。 */
  update(hand, t, frameHeight) {
    const [x, y] = palmCenter(hand);
    this.track.push({ t, x, y, size: palmSize(hand) });
    while (t - this.track[0].t > this.cfg.swipeWindow) this.track.shift();
    // 用中位數當手掌大小，快速移動時單格的誤差不會影響判斷
    const sizes = this.track.map((p) => p.size).sort((a, b) => a - b);
    const palm = sizes[sizes.length >> 1];
    const still = this.#isStill(t, palm);

    if (this.pendingDown) {
      if (!still) return 0;
      this.pendingDown = false;
      return y + 0.5 * palm < frameHeight ? this.#fire(1, t) : 0;
    }
    if (!this.armed) {
      if (still) {
        this.armed = true;
        this.track = this.track.slice(-1); // 丟掉舉手的那段軌跡
      }
      return 0;
    }
    if (t - this.lastT < this.cfg.swipeCooldown) {
      this.track = [];
      return 0;
    }
    for (const p of this.track) {
      const dx = (x - p.x) / palm, dy = (y - p.y) / palm;
      if (Math.abs(dy) >= this.cfg.swipeDistance && Math.abs(dx) < 0.5 * Math.abs(dy)) {
        return this.#detected(dy > 0 ? 1 : -1, t);
      }
    }
    return 0;
  }

  #isStill(t, palm) {
    const a = this.track.findLast((p) => t - p.t >= STILL_TIME);
    if (!a) return false;
    const b = this.track.at(-1);
    return Math.hypot(b.x - a.x, b.y - a.y) / palm < STILL_SPEED * (t - a.t);
  }

  #detected(dir, t) {
    this.track = [];
    // 剛翻完頁的反方向動作只是把手收回來
    if (dir === -this.lastDir && t - this.lastT < this.cfg.swipeOppositeLock) return 0;
    if (dir > 0) {
      this.pendingDown = true; // 等手停下來再確認
      return 0;
    }
    return this.#fire(dir, t);
  }

  #fire(dir, t) {
    this.track = [];
    this.lastDir = dir;
    this.lastT = t;
    return dir;
  }
}

/**
 * 把每一格的手部資料轉成簡報操作。
 * 事件：toggle / next / prev / black / clear / laser / pen / pointerOff，
 * laser 和 pen 帶有 pos: [x, y]（0~1，相對於投影片）。
 */
export class GestureEngine {
  constructor(cfg) {
    this.cfg = cfg;
    this.active = false; // 一開始是鎖定的，比 YA 才啟動
    this.pose = "none";
    this.holdProgress = 0;
    this.votes = [];
    this.swipe = new SwipeDetector(cfg);
    this.smooth = new OneEuroFilter(cfg.smoothMinCutoff, cfg.smoothBeta);
    this.hold = { pose: "none", start: 0, done: false };
    this.lastSeen = -Infinity;
    this.pointer = null;
  }

  toggle() {
    this.active = !this.active;
    this.swipe.reset();
    return [{ kind: "toggle" }, ...this.#pointerOff()];
  }

  update(hand, t, [w, h]) {
    if (!hand) {
      if (t - this.lastSeen <= this.cfg.lostTolerance) return [];
      this.votes = [];
      this.swipe.reset();
      this.pose = "none";
      this.#updateHold(t);
      return this.#pointerOff();
    }
    this.lastSeen = t;
    this.#vote(classify(hand, this.cfg.fingerBendDeg));

    const held = this.#updateHold(t);
    if (held === "victory") return this.toggle();
    if (!this.active) return [];

    const events = [];
    if (held === "fist") events.push({ kind: "black" });
    if (held === "pinky") events.push({ kind: "clear" });

    // 揮手時影像會模糊，單格的判斷可能出錯，所以看投票後的手勢
    if (this.pose === "palm") {
      const dir = this.swipe.update(hand, t, h);
      if (dir) events.push({ kind: dir < 0 === this.cfg.swipeUpIsNext ? "next" : "prev" });
    } else {
      this.swipe.reset();
    }

    const mode = { point: "laser", three: "pen" }[this.pose] ?? null;
    if (mode !== this.pointer) {
      events.push(...this.#pointerOff());
      this.pointer = mode;
    }
    if (mode) events.push({ kind: mode, pos: this.#toSlide(hand, t, w, h) });
    return events;
  }

  /** 過半數才切換手勢，避免閃爍。 */
  #vote(raw) {
    this.votes = [...this.votes, raw].slice(-this.cfg.voteFrames);
    if (this.votes.filter((v) => v === raw).length * 2 > this.cfg.voteFrames) this.pose = raw;
  }

  /** 手勢停留夠久時回傳該手勢，每次停留只觸發一次。 */
  #updateHold(t) {
    if (this.pose !== this.hold.pose) this.hold = { pose: this.pose, start: t, done: false };
    const { holdToggle, holdBlack, holdClear } = this.cfg;
    const need = { victory: holdToggle, fist: holdBlack, pinky: holdClear }[this.pose];
    this.holdProgress = 0;
    if (!need || this.hold.done || (!this.active && this.pose !== "victory")) return null;
    const progress = (t - this.hold.start) / need;
    if (progress < 1) {
      this.holdProgress = progress;
      return null;
    }
    this.hold.done = true;
    return this.pose;
  }

  /** 把畫面中央的操作區對應到整張投影片，手不用伸到畫面邊緣。 */
  #toSlide(hand, t, w, h) {
    const [x, y] = hand.points[INDEX_TIP];
    const map = (v) => clamp((v - 0.5) / this.cfg.activeArea + 0.5, 0, 1);
    return [...this.smooth.next([map(x / w), map(y / h)], t)];
  }

  #pointerOff() {
    if (!this.pointer) return [];
    this.pointer = null;
    this.smooth.reset();
    return [{ kind: "pointerOff" }];
  }
}

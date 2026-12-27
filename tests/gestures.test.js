// 用假的手部關鍵點測試手勢與控制邏輯，不需要鏡頭。執行：npm test
import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULTS } from "../js/config.js";
import { classify, GestureEngine, OneEuroFilter } from "../js/gestures.js";

const DT = 1 / 30, FRAME = [640, 480];
const PALM = "1111", POINT = "1000", VICTORY = "1100", THREE = "1110", FIST = "0000", PINKY = "0001";

/** fingers 依序是食指到小指，1 伸直、0 彎曲。x、y 是手掌位置。 */
function makeHand(fingers, { x = 320, y = 240, palm = 80, tilt = 0 } = {}) {
  const p = [[0, 0, 0], [-0.3, -0.2, 0], [-0.5, -0.4, 0], [-0.6, -0.6, 0], [-0.7, -0.75, 0]];
  [...fingers].forEach((s, i) => {
    const ys = s === "1" ? [-1, -1.4, -1.65, -1.9] : [-1, -1.35, -1.1, -0.85];
    ys.forEach((v, j) => p.push([-0.3 + 0.2 * i, v, j < 2 || s === "1" ? 0 : -0.15]));
  });
  const a = (tilt * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const r = p.map(([u, v, z]) => [u * c - v * s, u * s + v * c, z]);
  return {
    points: r.map(([u, v]) => [u * palm + x, v * palm + y + palm]),
    world: r.map((q) => q.map((v) => v * 0.09)),
  };
}

class Sim {
  constructor(active = true, overrides = {}) {
    this.engine = new GestureEngine({ ...DEFAULTS, ...overrides });
    this.engine.active = active;
    this.t = 0;
  }
  feed(hand) {
    this.t += DT;
    return this.engine.update(hand, this.t, FRAME);
  }
  hold(fingers, seconds, at) {
    return this.path(seconds, () => at, fingers);
  }
  move(y0, y1, seconds, at = {}) {
    return this.path(seconds, (k) => ({ ...at, y: y0 + (y1 - y0) * k }), PALM);
  }
  path(seconds, at, fingers) {
    const n = Math.round(seconds / DT), out = [];
    for (let i = 0; i < n; i++) {
      out.push(...this.feed(fingers && makeHand(fingers, at(i / (n - 1)))).map((e) => e.kind));
    }
    return out;
  }
}

test("手歪著也能分辨每種手勢", () => {
  const cases = { [PALM]: "palm", [POINT]: "point", [VICTORY]: "victory", [THREE]: "three", [FIST]: "fist", [PINKY]: "pinky", "0100": "none" };
  for (const tilt of [-40, 0, 40, 90]) {
    for (const [fingers, pose] of Object.entries(cases)) assert.equal(classify(makeHand(fingers, { tilt })), pose);
  }
  assert.equal(classify(null), "none");
});

test("往上揮下一頁，往下揮上一頁", () => {
  const sim = new Sim();
  sim.hold(PALM, 0.4, { y: 330 });
  assert.deepEqual(sim.move(330, 170, 0.3), ["next"]);
  sim.hold(null, 2);
  sim.hold(PALM, 0.4, { y: 170 });
  assert.deepEqual([...sim.move(170, 330, 0.3), ...sim.hold(PALM, 0.3, { y: 330 })], ["prev"]);
});

test("方向可以對調", () => {
  const sim = new Sim(true, { swipeUpIsNext: false });
  sim.hold(PALM, 0.4, { y: 330 });
  assert.deepEqual(sim.move(330, 170, 0.3), ["prev"]);
});

test("連續往上揮三次，收手時不會翻回去", () => {
  const sim = new Sim(), events = [];
  sim.hold(PALM, 0.4, { y: 330 });
  for (let i = 0; i < 3; i++) {
    events.push(...sim.move(330, 170, 0.3), ...sim.hold(PALM, 0.3, { y: 170 }), ...sim.move(170, 330, 0.4));
  }
  assert.deepEqual([...events, ...sim.hold(PALM, 1, { y: 330 })], ["next", "next", "next"]);
});

test("把手舉起來或放下不算翻頁", () => {
  const sim = new Sim();
  assert.deepEqual([...sim.move(470, 240, 0.4), ...sim.hold(PALM, 1, { y: 240 })], []);
  assert.deepEqual([...sim.move(240, 480, 0.4), ...sim.hold(null, 1)], []);
});

test("慢慢移動和左右移動不算翻頁", () => {
  const sim = new Sim();
  assert.deepEqual(sim.move(380, 100, 3), []);
  sim.hold(PALM, 0.4, { x: 150 });
  assert.deepEqual(sim.path(0.3, (k) => ({ x: 150 + 350 * k }), PALM), []);
});

test("手離鏡頭遠時，移動較短的距離就能翻頁", () => {
  const sim = new Sim();
  sim.hold(PALM, 0.4, { y: 290, palm: 40 });
  assert.deepEqual(sim.move(290, 210, 0.3, { palm: 40 }), ["next"]);
});

test("鎖定時只認得比 YA，而且一次只切換一次", () => {
  const sim = new Sim(false);
  sim.hold(PALM, 0.4, { y: 330 });
  assert.deepEqual([...sim.move(330, 170, 0.3), ...sim.hold(FIST, 2), ...sim.hold(POINT, 1)], []);
  assert.deepEqual(sim.hold(VICTORY, 0.7), []);
  assert.deepEqual(sim.hold(VICTORY, 3), ["toggle"]);
  assert.equal(sim.engine.active, true);
});

test("握拳和小指每次停留只觸發一次", () => {
  const sim = new Sim();
  assert.deepEqual(sim.hold(FIST, 3), ["black"]);
  assert.deepEqual(sim.hold(PINKY, 3), ["clear"]);
  assert.deepEqual(sim.hold(FIST, 3), ["black"]);
});

test("雷射筆和畫筆切換、短暫追丟、消失", () => {
  const sim = new Sim();
  assert.deepEqual(new Set(sim.hold(POINT, 0.5)), new Set(["laser"]));
  assert.deepEqual(sim.hold(null, 0.1), []);
  const pen = sim.hold(THREE, 0.5);
  assert.equal(pen.filter((k) => k === "pointerOff").length, 1);
  assert.equal(pen.at(-1), "pen");
  assert.deepEqual(sim.hold(null, 0.5), ["pointerOff"]);
});

test("雷射筆到得了投影片角落", () => {
  for (const [x, y, corner] of [[60, 150, 0], [600, 470, 1]]) {
    const sim = new Sim();
    sim.hold(POINT, 1, { x, y });
    const [u, v] = sim.feed(makeHand(POINT, { x, y })).at(-1).pos;
    assert.ok(Math.abs(u - corner) < 0.02 && Math.abs(v - corner) < 0.02);
  }
});

test("One Euro 濾波能減少手抖", () => {
  const f = new OneEuroFilter(DEFAULTS.smoothMinCutoff, DEFAULTS.smoothBeta);
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02;
  const raw = Array.from({ length: 200 }, () => [0.5 + noise(), 0.5]);
  const smooth = raw.map((p, i) => f.next(p, i * DT)[0]);
  const spread = (a) => Math.sqrt(a.slice(30).reduce((s, v) => s + (v - 0.5) ** 2, 0));
  assert.ok(spread(smooth) < 0.5 * spread(raw.map((p) => p[0])));
});

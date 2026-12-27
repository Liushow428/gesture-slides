// 投影片上的雷射筆、筆跡和黑畫面。座標都是 0~1，視窗大小改變時不會跑掉。

export class Overlay {
  constructor({ ink, laser, black }) {
    Object.assign(this, { ink, laser, black, strokes: [], drawing: false });
    this.ctx = ink.getContext("2d");
  }

  resize(w, h) {
    this.w = w;
    this.h = h;
    this.ink.width = Math.round(w * devicePixelRatio);
    this.ink.height = Math.round(h * devicePixelRatio);
    for (const el of [this.ink, this.laser.parentElement]) {
      Object.assign(el.style, { width: `${w}px`, height: `${h}px` });
    }
    this.strokes.forEach((s) => this.#draw(s));
  }

  setLaser([x, y]) {
    this.laser.style.transform = `translate(${x * this.w}px, ${y * this.h}px)`;
    this.laser.hidden = false;
  }

  setPen(pos) {
    if (!this.drawing) {
      this.drawing = true;
      this.strokes.push([pos]);
      return;
    }
    const stroke = this.strokes.at(-1);
    stroke.push(pos);
    this.#draw(stroke.slice(-2));
  }

  pointerOff() {
    this.drawing = false;
    this.laser.hidden = true;
  }

  clear() {
    this.strokes = [];
    this.drawing = false;
    this.ctx.clearRect(0, 0, this.ink.width, this.ink.height);
  }

  toggleBlack(on = this.black.hidden) {
    this.black.hidden = !on;
  }

  #draw(points) {
    const { ctx } = this;
    ctx.setTransform(this.ink.width, 0, 0, this.ink.height, 0, 0);
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    Object.assign(ctx, {
      strokeStyle: "#e2231a", lineWidth: Math.max(3, this.ink.width / 260), lineCap: "round", lineJoin: "round",
    });
    ctx.stroke();
  }
}

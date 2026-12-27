// 各種簡報來源。每個 deck 都有 title、count 和 render(頁碼, 寬, 高)，
// render 回傳已經縮放到剛好放進該範圍的元素。

import { handSvg } from "./hand-art.js";

const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438";
const PPTX = "https://cdn.jsdelivr.net/npm/pptx-preview@1.0.7/dist/pptx-preview.umd.js";

const ext = (name) => name.slice(name.lastIndexOf(".") + 1).toLowerCase();
export const isImage = (name) => ["png", "jpg", "jpeg", "webp", "gif"].includes(ext(name));
export const isDeck = (name) => ["pdf", "pptx"].includes(ext(name)) && !name.startsWith("~$");
export const byName = (a, b) => a.localeCompare(b, "zh-Hant", { numeric: true });

const stem = (name) => name.replace(/\.[^.]+$/, "");
const fit = (w, h, maxW, maxH) => {
  const s = Math.min(maxW / w, maxH / h);
  return [Math.round(w * s), Math.round(h * s)];
};
const setSize = (el, w, h) => Object.assign(el.style, { width: `${w}px`, height: `${h}px` });

/** 開啟一份 PDF、PPTX，或一組圖片。 */
export async function openDeck(files) {
  const [file] = files;
  if (files.every((f) => isImage(f.name))) return new ImageDeck(files);
  if (files.length > 1) throw new Error("一次開一份簡報。要一起開多個檔案，請全部選圖片。");
  if (ext(file.name) === "ppt") {
    throw new Error("舊版 .ppt 打不開。用 PowerPoint 另存成 PDF 或 .pptx 再試一次。");
  }
  if (!isDeck(file.name)) throw new Error(`打不開 ${file.name}。可以用 PDF、PPTX 或圖片。`);
  const Deck = ext(file.name) === "pdf" ? PdfDeck : PptxDeck;
  try {
    return await Deck.open(file);
  } catch (err) {
    console.error(err);
    if (err.name === "PasswordException") throw new Error("這份 PDF 有密碼。移除密碼後再試一次。");
    throw new Error(`${file.name} 讀取失敗。檔案可能損壞，或是網路中斷；用 PowerPoint 另存成 PDF 再試一次。`);
  }
}

class PdfDeck {
  static async open(file) {
    const pdfjs = await import(`${PDFJS}/legacy/build/pdf.min.mjs`);
    pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}/legacy/build/pdf.worker.min.mjs`;
    const pdf = await pdfjs.getDocument({
      data: await file.arrayBuffer(),
      cMapUrl: `${PDFJS}/cmaps/`, // 沒有內嵌字型的中文 PDF 需要
      standardFontDataUrl: `${PDFJS}/standard_fonts/`,
      wasmUrl: `${PDFJS}/wasm/`,
    }).promise;
    return new PdfDeck(file, pdf);
  }
  constructor(file, pdf) {
    Object.assign(this, { title: stem(file.name), count: pdf.numPages, pdf, cache: new Map() });
  }
  async render(i, w, h) {
    const size = `${w}x${h}@${devicePixelRatio}`;
    if (size !== this.size) {
      this.cache.clear();
      this.size = size;
    }
    const current = await this.#page(i, w, h);
    // 先畫好前後頁，翻頁時就不用等
    for (const n of [i + 1, i - 1]) if (n >= 0 && n < this.count) this.#page(n, w, h).catch(() => {});
    for (const n of this.cache.keys()) if (Math.abs(n - i) > 2) this.cache.delete(n);
    return current;
  }
  #page(i, w, h) {
    if (!this.cache.has(i)) {
      const job = (async () => {
        const page = await this.pdf.getPage(i + 1);
        const base = page.getViewport({ scale: 1 });
        const [cw, ch] = fit(base.width, base.height, w, h);
        const viewport = page.getViewport({ scale: (cw / base.width) * devicePixelRatio });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        setSize(canvas, cw, ch);
        await page.render({ canvas, viewport }).promise;
        return canvas;
      })();
      job.catch(() => this.cache.delete(i));
      this.cache.set(i, job);
    }
    return this.cache.get(i);
  }
  close() {
    this.pdf.loadingTask.destroy();
  }
}

class PptxDeck {
  static async open(file) {
    if (!window.pptxPreview) {
      await new Promise((resolve, reject) => {
        const script = Object.assign(document.createElement("script"), { src: PPTX, onload: resolve, onerror: reject });
        document.head.append(script);
      });
    }
    const host = document.createElement("div");
    const viewer = window.pptxPreview.init(host, { width: 1280, height: 720, mode: "slide" });
    const pptx = await viewer.load(await file.arrayBuffer());
    return new PptxDeck(file, viewer, host, pptx);
  }
  constructor(file, viewer, host, pptx) {
    const ratio = pptx.height / pptx.width || 9 / 16;
    Object.assign(this, { title: stem(file.name), count: viewer.slideCount, viewer, host, slideHeight: 1280 * ratio });
    this.note = "PPTX 的版面可能和 PowerPoint 不同，正式報告建議先另存成 PDF。";
  }
  async render(i, w, h) {
    const wrapper = this.viewer.wrapper;
    wrapper.replaceChildren();
    Object.assign(wrapper.style, { height: `${this.slideHeight}px`, overflow: "hidden", margin: 0 });
    this.viewer.renderSingleSlide(i);
    const [cw, ch] = fit(1280, this.slideHeight, w, h);
    Object.assign(this.host.style, { width: "1280px", transformOrigin: "0 0", transform: `scale(${cw / 1280})` });
    const frame = document.createElement("div");
    frame.className = "pptx-frame";
    setSize(frame, cw, ch);
    frame.append(this.host);
    return frame;
  }
  close() {}
}

class ImageDeck {
  constructor(files) {
    const sorted = [...files].sort((a, b) => byName(a.name, b.name));
    this.urls = sorted.map((f) => URL.createObjectURL(f));
    this.title = sorted.length > 1 ? `${sorted.length} 張圖片` : stem(sorted[0].name);
    this.count = sorted.length;
  }
  async render(i, w, h) {
    const img = new Image();
    img.alt = `第 ${i + 1} 頁`;
    img.src = this.urls[i];
    await img.decode();
    setSize(img, ...fit(img.naturalWidth, img.naturalHeight, w, h));
    return img;
  }
  close() {
    this.urls.forEach((url) => URL.revokeObjectURL(url));
  }
}

const LESSONS = [
  { title: "比 YA，停 1 秒", text: "鏡頭畫面下方會從「已鎖定」變成「控制中」。講解時不想誤觸，再比一次就能鎖定。", fingers: "1100", needs: "toggle" },
  { title: "手掌往上揮", text: "手掌先在鏡頭前停一下，再往上揮，就會到下一頁。", fingers: "1111", arrow: "up" },
  { title: "手掌往下揮，停住", text: "回上一頁。往下揮完，手要停在畫面裡才算數。試完再往上揮回來。", fingers: "1111", arrow: "down" },
  { title: "伸食指", text: "紅點會跟著指尖移動。", fingers: "1000", needs: "laser" },
  { title: "伸三指", text: "食指、中指、無名指一起伸直，在這一頁畫一個圈。", fingers: "1110", needs: "pen" },
  { title: "伸小指，停一下", text: "清除剛才畫的筆跡。", fingers: "0001", needs: "clear" },
  { title: "握拳，停一下", text: "畫面會變黑，讓大家看你。再握拳一次就會恢復。", fingers: "0000", needs: "black" },
  { title: "可以上台了", text: "按「結束」回到首頁，開啟你自己的簡報。" },
];

/** 內建的練習簡報，每一頁練一個手勢。 */
export class PracticeDeck {
  title = "手勢練習";
  count = LESSONS.length;
  done = new Set();

  async render(i, w, h) {
    const { title, text, fingers, arrow } = LESSONS[i];
    const el = document.createElement("article");
    el.className = "lesson";
    const [cw, ch] = fit(16, 9, w, h);
    setSize(el, cw, ch);
    el.style.fontSize = `${cw / 48}px`;
    el.innerHTML = `<div><h2>${title}</h2><p>${text}</p><p class="done" role="status"></p></div>
      ${fingers ? handSvg(fingers, arrow) : ""}`;
    this.current = { i, el };
    this.#mark();
    return el;
  }
  /** 做對手勢時在該頁打勾。 */
  onEvent(kind) {
    if (!this.current || LESSONS[this.current.i].needs !== kind || this.done.has(this.current.i)) return;
    this.done.add(this.current.i);
    this.#mark();
  }
  #mark() {
    const { i, el } = this.current;
    if (this.done.has(i)) el.querySelector(".done").textContent = "做對了，往上揮到下一頁";
  }
  close() {}
}

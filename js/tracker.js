// 鏡頭影像 -> 前處理 -> MediaPipe 手部關鍵點。全部在瀏覽器裡執行，影像不會上傳。

const VISION = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0";
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

let landmarkerPromise;

/** 載入模型，只做一次。優先用 GPU，不支援時改用 CPU。 */
function loadLandmarker() {
  landmarkerPromise ??= (async () => {
    const { FilesetResolver, HandLandmarker } = await import(`${VISION}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
    const create = (delegate) =>
      HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL, delegate },
        runningMode: "VIDEO",
        numHands: 1,
        minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6,
      });
    // 網址加上 ?cpu 可以強制使用 CPU，給顯示卡驅動有問題的電腦用
    if (new URLSearchParams(location.search).has("cpu")) return create("CPU");
    return create("GPU").catch(() => create("CPU"));
  })();
  landmarkerPromise.catch(() => (landmarkerPromise = undefined)); // 失敗後可以重試
  return landmarkerPromise;
}

function cameraMessage(err) {
  switch (err.name) {
    case "NotAllowedError":
      return "鏡頭權限被擋住了。點網址列左邊的圖示，允許使用攝影機後再試一次。";
    case "NotFoundError":
    case "OverconstrainedError":
      return "找不到鏡頭。接上 webcam 後再試一次。";
    case "NotReadableError":
      return "鏡頭正被其他程式使用。關掉視訊會議或相機程式後再試一次。";
    default:
      return `鏡頭無法啟動：${err.message}`;
  }
}

/**
 * 先降噪再線性提亮。直接提亮（Gamma、CLAHE）會把雜訊一起放大，
 * 在昏暗的教室反而更難偵測到手。
 */
class Enhancer {
  constructor(cfg) {
    this.cfg = cfg;
    this.gain = 1;
    this.count = 0;
    this.ctx = new OffscreenCanvas(32, 24).getContext("2d", { willReadFrequently: true });
  }
  filterFor(video) {
    if (!this.cfg.enhance) return "none";
    if (this.count++ % 10 === 0) {
      this.ctx.drawImage(video, 0, 0, 32, 24);
      const { data } = this.ctx.getImageData(0, 0, 32, 24);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const brightness = Math.max(1, sum / (data.length / 4));
      this.gain = Math.min(this.cfg.maxGain, this.cfg.targetBrightness / brightness);
    }
    return this.gain <= 1 ? "none" : `blur(${this.cfg.denoisePx}px) brightness(${this.gain})`;
  }
}

export class Tracker {
  /** canvas 會顯示處理後的鏡頭畫面；onFrame(hand, 秒, ctx) 每一格呼叫一次。 */
  constructor(cfg, canvas, onFrame) {
    Object.assign(this, { cfg, canvas, onFrame });
    this.ctx = canvas.getContext("2d");
    this.video = document.createElement("video");
    this.video.playsInline = this.video.muted = true;
    this.enhancer = new Enhancer(cfg);
    this.running = false;
  }

  async start() {
    if (this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("這個網址不能使用鏡頭。請用 https 網址或 localhost 開啟。");
    }
    this.running = true;
    try {
      const [stream, landmarker] = await Promise.all([
        navigator.mediaDevices
          .getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } } })
          .then((s) => (this.stream = s), (err) => Promise.reject(new Error(cameraMessage(err)))),
        loadLandmarker().catch(() => {
          throw new Error("手部辨識模型下載失敗。檢查網路後再試一次。");
        }),
      ]);
      if (!this.running) return this.stop(); // 載入途中被關掉
      this.video.srcObject = stream;
      await this.video.play();
      this.landmarker = landmarker;
      this.lastTime = -1;
      requestAnimationFrame(this.#loop);
    } catch (err) {
      this.stop();
      throw err;
    }
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = undefined;
    this.video.srcObject = null;
  }

  #loop = () => {
    if (!this.running) return;
    requestAnimationFrame(this.#loop);
    const { video, canvas, ctx } = this;
    if (!video.videoWidth || video.currentTime === this.lastTime) return; // 沒有新影格
    this.lastTime = video.currentTime;

    const w = 640, h = Math.round((640 * video.videoHeight) / video.videoWidth);
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    const sw = video.videoWidth / this.cfg.zoom, sh = video.videoHeight / this.cfg.zoom;
    const sx = (video.videoWidth - sw) / 2, sy = (video.videoHeight - sh) / 2;
    ctx.save();
    ctx.setTransform(-1, 0, 0, 1, w, 0); // 左右翻轉，像照鏡子
    ctx.filter = this.enhancer.filterFor(video);
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
    ctx.restore();

    const now = performance.now();
    const { landmarks, worldLandmarks } = this.landmarker.detectForVideo(canvas, now);
    const hand = landmarks[0]
      ? {
          points: landmarks[0].map((p) => [p.x * w, p.y * h]),
          world: worldLandmarks[0].map((p) => [p.x, p.y, p.z]),
        }
      : null;
    this.onFrame(hand, now / 1000, ctx);
  };
}

# 手勢簡報 Gesture Slides

在瀏覽器開啟簡報，用鏡頭和手勢翻頁、當雷射筆、畫重點。不用安裝任何軟體，也不需要簡報筆。

簡報和鏡頭畫面都在你的瀏覽器裡處理，不會上傳。

## 手勢

| 手勢 | 功能 |
|---|---|
| 比 YA，停 1 秒 | 開始或鎖定控制 |
| 手掌往上揮 | 下一頁 |
| 手掌往下揮，停住 | 上一頁 |
| 伸食指 | 雷射筆 |
| 伸食指、中指、無名指 | 畫筆 |
| 伸小指，停一下 | 清除筆跡 |
| 握拳，停一下 | 黑畫面 |

翻頁前手掌先在鏡頭前停一下再揮，這樣把手舉起來或放下時不會誤翻頁。

## 可以開啟的簡報

| 格式 | 說明 |
|---|---|
| PDF | 版面最準確，建議正式報告使用。PowerPoint 可以用「另存新檔」轉成 PDF |
| PPTX | 可以直接開啟，但字型、圖表可能和 PowerPoint 不同，也沒有動畫 |
| 圖片 | 一次選多張，依檔名順序播放 |

也可以開啟整個資料夾，再從清單選擇簡報。

## 放到 GitHub Pages

1. 把這個資料夾的檔案上傳到 GitHub repository
2. 到 **Settings → Pages**，Source 選 **Deploy from a branch**，Branch 選 `main` 和 `/ (root)`，按 Save
3. 等一兩分鐘，就能在 `https://帳號.github.io/repository名稱/` 使用

不需要建置步驟。

## 在自己的電腦執行

鏡頭只能在 https 或 localhost 使用，所以不能直接雙擊 `index.html`：

```bash
python -m http.server 8000
```

再用 Edge 或 Chrome 開啟 <http://localhost:8000>。

## 運作流程

```mermaid
flowchart LR
    A[鏡頭影像] --> B[鏡像與數位放大]
    B --> C[低光增強<br>降噪 + 提亮]
    C --> D[MediaPipe<br>21 個關鍵點]
    D --> E[關節角度<br>判斷手指伸直]
    E --> F[多格投票<br>穩定手勢]
    F --> G[揮手 / 停留 / 指標]
    G --> H[翻頁、雷射筆、畫筆]
```

| 檔案 | 內容 |
|---|---|
| `js/tracker.js` | 鏡頭、低光增強、手部關鍵點偵測 |
| `js/gestures.js` | 手勢分類、揮手偵測、One Euro 濾波、狀態控制 |
| `js/decks.js` | 讀取 PDF、PPTX、圖片，以及練習簡報 |
| `js/overlay.js` | 雷射筆、筆跡、黑畫面 |
| `js/app.js` | 介面與流程 |

### 設計重點

- **手指判斷用 3D 關節角度**，不是比較指尖高低，所以手歪著也能辨識。
- **揮手距離以手掌長度為單位**，離鏡頭遠近不影響手感。
- **雷射筆使用 One Euro 濾波**，靜止時濾掉手抖，快速移動時延遲小。
- **不判斷拇指**，拇指角度最不穩定，不靠它就能分出全部手勢。

### 低光實驗

投影時教室通常很暗。把 52 張手部照片調暗並加上雜訊（標準差 2），比較各種方法偵測到手的張數：

| 亮度 | 不處理 | Gamma | Gamma + CLAHE | 只提亮 | 降噪 + 提亮（採用） |
|---|---|---|---|---|---|
| 100% | 44 | 43 | 44 | 43 | 43 |
| 30% | 38 | 39 | 35 | 43 | 43 |
| 15% | 17 | 24 | 21 | 34 | 43 |
| 8% | 1 | 1 | 3 | 7 | 38 |
| 5% | 0 | 0 | 0 | 1 | 25 |

直接提亮會把雜訊一起放大，先降噪再提亮的效果最好。實驗以 Python + OpenCV 進行，用的是模擬的昏暗畫面，照片取自 [HaGRID](https://github.com/hukenovs/hagrid) 的範例圖。

## 測試

需要 Node.js 20 以上：

```bash
npm test
```

## 已知限制

- 手在畫面中太小時偵測不到，站得遠時到「設定」調高鏡頭放大
- 一次只追蹤一隻手
- 需要連網載入函式庫和辨識模型
- 辨識不順時，網址後面加上 `?cpu` 改用 CPU 運算

## 使用的函式庫

[MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)、[PDF.js](https://mozilla.github.io/pdf.js/)、[pptx-preview](https://www.npmjs.com/package/pptx-preview)、[One Euro Filter](https://gery.casiez.net/1euro/)

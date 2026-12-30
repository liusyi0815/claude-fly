# Claude 會飛

在彰化縣竹塘鄉上空飛行的網頁小遊戲。

**▶ 直接玩：https://liusyi0815.github.io/claude-fly/**

電腦用 Chrome 或 Edge 打開，手機和平板用觸控操作。

## 操作

### 電腦

| 按鍵 | 動作 |
| --- | --- |
| W／S | 往上／往下 |
| A／D | 往左／往右 |
| Shift | 加速 |
| Ctrl 或 C | 減速 |
| M，或點左上角小地圖 | 打開大地圖 |
| 拖曳滑鼠 | 環視四周 |
| Esc | 暫停 |

不是全螢幕時，瀏覽器會把 Ctrl+W 當成關閉分頁，減速請改按 C。

### 手機和平板

| 觸控 | 動作 |
| --- | --- |
| 左邊搖桿 | 控制方向，往上推就往上飛 |
| 按住「加速」／「減速」 | 加速／減速 |
| 點左上角小地圖 | 打開大地圖 |
| 在空白處滑動 | 環視四周 |
| 右上角按鈕 | 暫停 |

## 地圖

- **地上**：道路、圳溝、村落、廟宇和濁水溪的位置取自 OpenStreetMap，縮小後擺放。建築外觀是簡化設計。
- **天上**：浮空島「雲端蘆竹塘」，是虛構的。

## 自己修改

```
npm install
npm run dev     # http://localhost:5179
npm run build   # 產生 claude-fly.html 和 docs/index.html
```

`docs/index.html` 就是 GitHub Pages 上的遊戲，推上 `main` 後網頁會自動更新。

## 資料與授權

- 地圖資料 © [OpenStreetMap 貢獻者](https://www.openstreetmap.org/copyright)，依 [ODbL](https://opendatacommons.org/licenses/odbl/1-0/) 授權；由它轉換而來的 `src/geo.js` 同樣適用 ODbL。
- 3D 繪圖使用 [three.js](https://threejs.org/)（MIT），授權全文在 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 這是個人作品，不是 Anthropic 的官方作品。

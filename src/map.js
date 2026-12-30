// 地圖：小地圖底圖、地名、點開後的大地圖
import * as L from './layout.js';
import * as G from './geo.js';
import { H, lookup } from './world.js';
import { fieldAt, maskAt, ROAD_W, CANAL_W } from './ground.js';
import { n2 } from './noise.js';

const $ = (id) => document.getElementById(id);
const CROPS = [[142, 160, 150], [168, 203, 92], [104, 166, 62], [226, 190, 78], [112, 128, 72], [128, 112, 98], [240, 206, 66], [130, 170, 80]];
const W = 1000, PX = 1600 / W;

// 底色：田區、聚落、堤防、高灘地和河床
function paintBase() {
  const c = document.createElement('canvas'); c.width = c.height = W; const x = c.getContext('2d'), im = x.createImageData(W, W), d = im.data;
  for (let k = 0; k < W; k++) for (let i = 0; i < W; i++) {
    const wx = -800 + (i + 0.5) * PX, wz = -800 + (k + 0.5) * PX, h = lookup(H, wx, wz); let p;
    if (h < 0.6) p = [150, 143, 126]; else if (h < 5.5) p = [205, 194, 168]; else if (h < 12) p = n2(wx * 0.012, wz * 0.012 + 4) > -0.05 ? [196, 196, 132] : [158, 178, 96]; else if (h > 19.5) p = [122, 152, 78];
    else if (maskAt(wx, wz)[1] > 105) p = [214, 176, 150]; else { const f = fieldAt(wx, wz); p = f.reg < 3 ? [196, 186, 150] : CROPS[f.type]; }
    const a = (k * W + i) * 4; d[a] = p[0]; d[a + 1] = p[1]; d[a + 2] = p[2]; d[a + 3] = 255;
  }
  x.putImageData(im, 0, 0); return c;
}
// 線條：水路、道路、鄉界、高鐵、橋。px = 一個像素等於幾單位，用來保證細線看得見
function strokes(x, px) {
  x.lineJoin = x.lineCap = 'round';
  const path = (pts) => { x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); };
  const line = (pts, w, s, dash = []) => { path(pts); x.lineWidth = w; x.strokeStyle = s; x.setLineDash(dash); x.stroke(); };
  const water = '#4f9cc0', X = L.XINGLING;
  G.CANALS.forEach((a, i) => a.forEach((p) => line(p, Math.max(CANAL_W[i] * 0.9, px * [2.6, 1.5, 1.1, 0.8][i]), water)));
  x.fillStyle = water; for (const p of G.PONDS) { path(p); x.fill(); } x.beginPath(); x.ellipse(X.x, X.z + 47, 40, 21, 0, 0, Math.PI); x.fill();
  for (const i of [4, 3, 2, 1, 0]) {
    if (i < 3) for (const p of G.ROADS[i]) line(p, Math.max(ROAD_W[i] * 1.15, px * [4.6, 3.8, 2.6][i]) + px * 1.3, 'rgba(120,96,66,.55)');
    for (const p of G.ROADS[i]) line(p, Math.max(ROAD_W[i] * [1.15, 1.15, 1, 0.8, 0.6][i], px * [4.6, 3.8, 2.6, 1.4, 0.8][i]), ['#ffd76a', '#fff0c4', '#fffaf0', '#f2e8d2', '#ece0c6'][i]);
  }
  line([...G.BORDER, G.BORDER[0]], Math.max(4, px * 2.4), '#d8412f', [Math.max(14, px * 9), Math.max(9, px * 6)]);
  line(L.HSR, Math.max(7, px * 5), '#fffaf0'); line(L.HSR, Math.max(4, px * 2.6), '#3f7f9a');
  line([L.BRIDGE.from, L.BRIDGE.a, L.BRIDGE.b, L.BRIDGE.to], Math.max(9, px * 4.6), '#ffd76a'); line([L.TRUSS.a, L.TRUSS.b], Math.max(9, px * 4.6), '#cf3b2c'); x.setLineDash([]);
}
let base = null;
export function smallMap() { // 小地圖用的整張底圖
  base = paintBase(); const c = document.createElement('canvas'); c.width = c.height = 1600; const x = c.getContext('2d');
  x.drawImage(base, 0, 0, 1600, 1600); x.translate(800, 800); strokes(x, 1); return c;
}

/* ---------- 地名：[名字, x, z, 靠近多少算到了, 種類] ---------- */
const FIX = { '竹塘內新厝廣靈宮(三山國王)': '內新廣靈宮', '五庄后天宮-天上聖母': '五庄后天宮', '田頭-北天宮': '田頭北天宮', 南無阿彌陀佛金香寺: '金香寺' };
export const placeList = (temples) => [
  ['九龍大榕公', L.TREE.x, L.TREE.z, 95, 'mark'], ['醒靈宮', L.XINGLING.x, L.XINGLING.z + 20, 72, 'mark'], ['木棉花道', (L.KAPOK[0] + L.KAPOK[1]) / 2, 225, 62, 'mark'],
  ['自強大橋', -233, 396, 120, 'mark'], ['西螺大橋', 767, 645, 130, 'mark'], ['金牛山', L.HILL.x, L.HILL.z, 52, 'mark'],
  ...temples.filter((t) => t.n).map((t) => [FIX[t.n] || t.n, t.x, t.z, 26, t.n === '明航寺' ? 'mark' : 'temple']),
  ...G.HAMLETS.map(([n, x, z]) => [n.replace(/鄉$/, '街上'), x, z, (L.TOWN[n] || 34) * 1.25, L.TOWN[n] >= 70 ? 'town' : 'hamlet']),
];
const inside = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };

/* ---------- 大地圖 ---------- */
export function makeBigMap(places) {
  const cv = $('bm'), me = $('me'), S = 16; let last = null;
  const rank = (p) => ({ town: 0, mark: 1, temple: p.in ? 2 : 4, hamlet: p.in ? 3 : 5 })[p.k], list = places.filter((p) => Math.max(Math.abs(p[1]), Math.abs(p[2])) < 785).map((p) => ({ n: p[0], x: p[1], z: p[2], k: p[4], in: inside(G.BORDER, p[1], p[2]) }));
  // 重要的先放；鄉內的廟和村落排在鄉外前面
  list.sort((a, b) => rank(a) - rank(b));
  const roofIcon = (x, X, Y, s) => { x.beginPath(); x.moveTo(X - s, Y - s * 0.1); x.quadraticCurveTo(X - s * 0.5, Y - s * 0.25, X, Y - s); x.quadraticCurveTo(X + s * 0.5, Y - s * 0.25, X + s, Y - s * 0.1); x.closePath(); x.fillStyle = '#d8412f'; x.fill(); x.fillRect(X - s * 0.6, Y, s * 1.2, s * 0.62); };

  function paint(size) {
    const dpr = Math.min(2, devicePixelRatio || 1), N = Math.round(size * dpr), z = size / 1600; if (last === N) return; last = N; cv.width = cv.height = N;
    const x = cv.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(base, 0, 0, N, N);
    x.setTransform(z * dpr, 0, 0, z * dpr, N / 2, N / 2);
    // 鄉外稍微淡一點，竹塘的範圍一眼看得出來
    x.beginPath(); x.rect(-800, -800, 1600, 1600); G.BORDER.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.closePath(); x.fillStyle = 'rgba(244,236,210,.42)'; x.fill('evenodd');
    strokes(x, 1 / z);
    for (const I of L.ISLANDS) { x.beginPath(); x.arc(I.x, I.z, I.r, 0, 7); x.fillStyle = 'rgba(255,255,255,.26)'; x.fill(); x.lineWidth = 1.6 / z; x.strokeStyle = 'rgba(255,255,255,.95)'; x.stroke(); }

    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.textBaseline = 'middle'; x.lineJoin = 'round';
    const boxes = [], hit = (b) => b[0] < 4 || b[1] < 4 || b[2] > size - 4 || b[3] > size - 4 || boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]), at = (v) => (v + 800) * z, k = Math.max(0.82, Math.min(1.15, size / 860));
    for (const p of list) if (p.k === 'mark') { const X = at(p.x), Y = at(p.z); boxes.push([X - 7, Y - 7, X + 7, Y + 7]); }
    const put = (n, X, Y, f, gap, ink, halo, must) => {
      x.font = `${f > 14 * k ? 800 : 700} ${f}px "Microsoft JhengHei UI","Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif`; const w = x.measureText(n).width, h = f * 1.12;
      for (const [cx, cy] of [[X, Y + gap + h / 2], [X, Y - gap - h / 2], [X + gap + w / 2, Y], [X - gap - w / 2, Y]]) {
        const b = [cx - w / 2 - 2, cy - h / 2, cx + w / 2 + 2, cy + h / 2]; if (hit(b)) continue; boxes.push(b);
        x.textAlign = 'center'; x.lineWidth = f * 0.3; x.strokeStyle = halo; x.strokeText(n, cx, cy); x.fillStyle = ink; x.fillText(n, cx, cy); return true;
      }
      return !!must;
    };
    // 溪名順著河道斜著寫
    [...'濁水溪'].forEach((c, i) => { const X = at(-480 + i * 95), Y = at(372 - i * 12), f = 21 * k; x.font = `800 ${f}px "Microsoft JhengHei UI","PingFang TC",sans-serif`; x.textAlign = 'center'; x.lineWidth = 4; x.strokeStyle = 'rgba(255,250,236,.85)'; x.strokeText(c, X, Y); x.fillStyle = '#4b6f80'; x.fillText(c, X, Y); boxes.push([X - f * 0.6, Y - f * 0.6, X + f * 0.6, Y + f * 0.6]); });
    const I = L.ISLANDS[0]; put(I.name, at(I.x), at(I.z), 15 * k, 0, '#1f6fb8', 'rgba(255,255,255,.95)');
    for (const p of list) {
      const X = at(p.x), Y = at(p.z);
      if (p.k === 'mark') { put(p.n, X, Y, 17 * k, 9, '#8a2114', 'rgba(255,250,236,.96)', true); x.beginPath(); x.arc(X, Y, 5.5, 0, 7); x.fillStyle = '#ff7a2e'; x.fill(); x.lineWidth = 2; x.strokeStyle = '#fffaf0'; x.stroke(); }
      else if (p.k === 'town') put(p.n, X, Y, 19 * k, 0, '#22302a', 'rgba(255,250,236,.96)', true);
      else if (p.k === 'temple') { const b = [X - 7, Y - 7, X + 7, Y + 6]; if (hit(b)) continue; boxes.push(b); roofIcon(x, X, Y, 7 * k); put(p.n, X, Y, 12.5 * k, 8, '#a02c1c', 'rgba(255,250,236,.9)'); }
      else put(p.n, X, Y, (p.in ? 14 : 12.5) * k, 0, p.in ? '#22302a' : '#59645a', 'rgba(255,250,236,.88)');
    }
  }
  return {
    // 打開：依視窗大小重畫，並標出現在的位置和方向
    show(p) {
      const size = Math.floor(cv.parentElement.clientWidth); paint(size); const q = (v) => Math.max(1.5, Math.min(98.5, ((v + 800) / 1600) * 100));
      me.style.left = q(p.pos.x) + '%'; me.style.top = q(p.pos.z) + '%'; me.firstElementChild.style.transform = `rotate(${-p.yaw}rad)`;
    },
  };
}

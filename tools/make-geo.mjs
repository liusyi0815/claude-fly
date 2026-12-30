// 把 OpenStreetMap 的竹塘鄉資料轉成遊戲座標：node make-geo.mjs <資料夾> <輸出檔>
import fs from 'fs';
const d = process.argv[2] + '/', out = process.argv[3];
const X = (l) => (l - 120.4125) * 16159, Z = (l) => -(l - 23.8515) * 17587, LIM = 1010;
const J = (n) => JSON.parse(fs.readFileSync(d + n)).elements;
const r2 = J('r2.json'), r3 = J('r3.json'), r5 = J('r5.json');

// Douglas-Peucker 簡化
function dp(p, t) {
  if (p.length < 3) return p;
  let m = 0, k = 0; const a = p[0], b = p[p.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  for (let i = 1; i < p.length - 1; i++) {
    const q = L < 1e-6 ? Math.hypot(p[i][0] - a[0], p[i][1] - a[1]) : Math.abs((b[0] - a[0]) * (p[i][1] - a[1]) - (b[1] - a[1]) * (p[i][0] - a[0])) / L;
    if (q > m) { m = q; k = i; }
  }
  return m < t ? [a, b] : [...dp(p.slice(0, k + 1), t).slice(0, -1), ...dp(p.slice(k), t)];
}
const conv = (g) => g.map((p) => [X(p.lon), Z(p.lat)]);
const near = (p) => p.some((q) => Math.abs(q[0]) < LIM && Math.abs(q[1]) < LIM);
const enc = (p) => p.map((q) => Math.round(q[0]) + ' ' + Math.round(q[1])).join(' ');
const poly = (g, t = 2) => {
  const p = conv(g); p.pop(); if (p.length < 3) return null;
  let k = 0, m = 0; for (let i = 1; i < p.length; i++) { const q = Math.hypot(p[i][0] - p[0][0], p[i][1] - p[0][1]); if (q > m) { m = q; k = i; } }
  return [...dp(p.slice(0, k + 1), t).slice(0, -1), ...dp([...p.slice(k), p[0]], t).slice(0, -1)];
};

const roads = [[], [], [], [], []], K = { primary: 0, trunk: 0, secondary: 1, tertiary: 2, unclassified: 3, residential: 4 };
const water = [[], [], [], []], W = { river: 0, canal: 1, stream: 2, drain: 2, ditch: 3 }, ponds = [];
for (const e of r2) {
  const t = e.tags || {}; if (!e.geometry) continue;
  if (t.highway in K) { const p = dp(conv(e.geometry), 1.4); if (near(p) && !(t.bridge && /自強大橋|西螺大橋|溪.大橋/.test(t.name || ''))) roads[K[t.highway]].push(p); }
  else if (t.waterway in W && t.name !== '濁水溪') { const p = dp(conv(e.geometry), 1.4); if (near(p)) water[W[t.waterway]].push(p); }
  else if (t.natural === 'water') { const p = poly(e.geometry, 1.5); if (p && near(p) && !(p[0][1] > 230 && p[0][1] < 760 && p.length > 14)) ponds.push(p); }
}
// 同等級、端點相接的路段串起來，資料變小、轉角也平順
const join = (a) => {
  const key = (p) => Math.round(p[0]) + ',' + Math.round(p[1]); let ch = true; a = a.slice();
  while (ch) {
    ch = false; const m = new Map();
    a.forEach((l, i) => { for (const e of [0, 1]) { const k = key(e ? l[l.length - 1] : l[0]); (m.get(k) || m.set(k, []).get(k)).push([i, e]); } });
    const used = new Set(), add = [];
    for (const v of m.values()) {
      if (v.length !== 2 || v[0][0] === v[1][0] || used.has(v[0][0]) || used.has(v[1][0])) continue;
      const [[i, e], [j, f]] = v; used.add(i); used.add(j);
      const A = e ? a[i] : a[i].slice().reverse(), B = f ? a[j].slice().reverse() : a[j]; add.push([...A, ...B.slice(1)]); ch = true;
    }
    a = [...a.filter((_, i) => !used.has(i)), ...add];
  }
  return a.map((p) => dp(p, 1.4));
};
const area = { residential: [], farmyard: [], industrial: [], school: [], cemetery: [], orchard: [] };
for (const e of r5) {
  const t = e.tags, k = t.amenity === 'school' ? 'school' : t.landuse; if (!e.geometry) continue;
  const p = poly(e.geometry, 2.5); if (!p || !near(p)) continue;
  if (t.landuse === 'aquaculture') ponds.push(p); else if (area[k]) area[k].push([p, t.name || '']);
}
const at = (e) => { const c = e.center || e; return [Math.round(X(c.lon)), Math.round(Z(c.lat))]; };
const ham = r3.filter((e) => /hamlet|village|town/.test(e.tags?.place || '')).map((e) => [e.tags.name.replace('戸', '戶'), ...at(e)]).filter((h) => Math.abs(h[1]) < LIM && Math.abs(h[2]) < LIM);
const temples = r3.filter((e) => e.tags?.amenity === 'place_of_worship' && e.tags.religion !== 'christian').map((e) => [e.tags.name || '', ...at(e)]).filter((t) => Math.abs(t[1]) < 900 && Math.abs(t[2]) < 900);
const tw = r3.filter((e) => e.tags?.power === 'tower').map(at);
const segs = J('r1.json')[0].members.filter((m) => m.geometry).map((m) => conv(m.geometry)), ring = segs.shift();
while (segs.length) {
  const e = ring[ring.length - 1], same = (q) => Math.hypot(q[0] - e[0], q[1] - e[1]) < 0.5;
  const i = segs.findIndex((s) => same(s[0]) || same(s[s.length - 1])); if (i < 0) break;
  const s = segs.splice(i, 1)[0]; ring.push(...(same(s[0]) ? s : s.reverse()).slice(1));
}
const L = (a) => '[\n' + a.map((p) => `'${enc(p)}'`).join(',\n') + ']';
const s = `// 竹塘鄉真實地理資料，由 OpenStreetMap 轉成遊戲座標：1 單位約 6.3 公尺，+x 往東、+z 往南
// 地圖資料 © OpenStreetMap 貢獻者，採 ODbL 授權（openstreetmap.org/copyright）
const P = (s) => { const n = s.split(' ').map(Number), o = []; for (let i = 0; i < n.length; i += 2) o.push([n[i], n[i + 1]]); return o; };
// 道路等級：0 台19線、1 縣道、2 鄉道、3 產業道路、4 巷弄
export const ROADS = [${roads.map((r) => L(join(r))).join(',')}].map((a) => a.map(P));
// 水路等級：0 大排、1 圳、2 排水、3 小溝
export const CANALS = [${water.map((r) => L(join(r))).join(',')}].map((a) => a.map(P));
export const PONDS = ${L(ponds)}.map(P);
export const AREAS = {${Object.entries(area).map(([k, a]) => `\n${k}: ${L(a.map((q) => q[0]))}.map(P)`).join(',')}};
export const SCHOOLS = ${JSON.stringify(area.school.map((q) => q[1]))};
export const HAMLETS = ${JSON.stringify(ham)};
export const TEMPLES = ${JSON.stringify(temples)};
export const PYLONS = ${JSON.stringify(tw)};
export const BORDER = P('${enc(dp(ring, 2))}');
`;
fs.writeFileSync(out, s);
console.log(`${(s.length / 1024) | 0} KB`, 'border', ring.length, 'left', segs.length, 'roads', roads.map((r) => r.length + '>' + join(r).length).join(' '), 'water', water.map((r) => join(r).length).join(' '), 'ponds', ponds.length,
  Object.entries(area).map(([k, a]) => k + a.length).join(' '), 'hamlets', ham.length, 'temples', temples.length, 'pylons', tw.length);

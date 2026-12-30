// 平原：田地分割（JS 與 GLSL 共用同一套規則）、道路水路遮罩、作物種類
import * as THREE from 'three';
import * as L from './layout.js';
import * as G from './geo.js';
import { rng, clamp } from './noise.js';

/* ---------- 共用亂數表：JS 和著色器讀同一份，作物才會對得上 ---------- */
const RN = 128, RD = new Uint8Array(RN * RN * 4);
{ const r = rng(525); for (let i = 0; i < RD.length; i++) RD[i] = (r() * 256) | 0; }
const rnd = (i, j, c) => RD[((j & 127) * RN + (i & 127)) * 4 + c] / 255;
export const rndTex = () => {
  const t = new THREE.DataTexture(RD, RN, RN, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t;
};

// 0 水田 1 秧苗 2 稻子 3 稻穗 4 菜園 5 翻土 6 花田 7 甘蔗
const TYPES = [0.17, 0.35, 0.60, 0.76, 0.86, 0.90, 0.955, 1.01];
const FG = 230;
export function fieldAt(x, z) {
  const gx = x / FG, gz = z / FG, cx = Math.floor(gx), cz = Math.floor(gz), fx = gx - cx, fz = gz - cz;
  let md = 9, bx = 0, bz = 0, rx = 0, rz = 0;
  for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
    const ax = i + 0.15 + 0.7 * rnd(cx + i, cz + j, 0) - fx, az = j + 0.15 + 0.7 * rnd(cx + i, cz + j, 1) - fz, d = ax * ax + az * az;
    if (d < md) { md = d; bx = cx + i; bz = cz + j; rx = ax; rz = az; }
  }
  let me = 9;
  for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
    if (!i && !j) continue;
    const ax = bx - cx + i + 0.15 + 0.7 * rnd(bx + i, bz + j, 0) - fx, az = bz - cz + j + 0.15 + 0.7 * rnd(bx + i, bz + j, 1) - fz, ux = ax - rx, uz = az - rz, l = Math.hypot(ux, uz);
    me = Math.min(me, (0.5 * (rx + ax) * ux + 0.5 * (rz + az) * uz) / l);
  }
  const a = (rnd(bx, bz, 2) - 0.5) * 0.9, c = Math.cos(a), s = Math.sin(a), px = x - (bx + 0.15 + 0.7 * rnd(bx, bz, 0)) * FG, pz = z - (bz + 0.15 + 0.7 * rnd(bx, bz, 1)) * FG;
  const qx = c * px + s * pz, qz = -s * px + c * pz, Ln = 44 + 26 * rnd(bx, bz, 3), iv = Math.floor(qz / Ln);
  const W = 11 + 12 * rnd(iv + bx * 37, bz * 17 + 5, 0), u = qx / W + rnd(iv + bx * 37, bz * 17 + 5, 1), iu = Math.floor(u);
  const hx = iu + bx * 11 + iv * 29, hz = iv * 3 + bz * 23 + iu * 7, k = rnd(hx, hz, 0) < 0.6 ? rnd(bx + 41, bz + 73, 0) : rnd(hx, hz, 1);
  return { type: TYPES.findIndex((t) => k < t), reg: me * FG, u: (u - iu) * W, v: qz - iv * Ln, W, Ln, r: rnd(hx, hz, 2), r2: rnd(hx, hz, 3), ang: a, id: bx * 131 + bz };
}

export const FIELD = /* glsl */`
#ifndef FIELDLIB
#define FIELDLIB
uniform sampler2D uRnd, uMask;
vec4 rnd4(vec2 i){ return texelFetch(uRnd, ivec2(mod(i, 128.) + .5), 0); }
struct Fld { vec2 uv, sz, r; float type, reg; };
Fld fieldAt(vec2 p){
  Fld o; vec2 g = p/${FG.toFixed(1)}, c0 = floor(g), f = g - c0, bc = c0, br = vec2(0.); float md = 9.;
  for(int j=-1;j<2;j++) for(int i=-1;i<2;i++){ vec2 e = vec2(float(i),float(j)); vec2 a = e + .15 + .7*rnd4(c0+e).xy - f; float d = dot(a,a); if(d<md){ md=d; bc=c0+e; br=a; } }
  float me = 9.;
  for(int j=-1;j<2;j++) for(int i=-1;i<2;i++){ if(i==0&&j==0) continue; vec2 e = vec2(float(i),float(j)); vec2 a = bc-c0 + e + .15 + .7*rnd4(bc+e).xy - f; me = min(me, dot(.5*(br+a), normalize(a-br))); }
  vec4 h = rnd4(bc); float a = (h.z-.5)*.9, c = cos(a), s = sin(a);
  vec2 q = p - (bc + .15 + .7*h.xy)*${FG.toFixed(1)}; q = vec2(c*q.x + s*q.y, -s*q.x + c*q.y);
  float Ln = 44. + 26.*h.w, iv = floor(q.y/Ln); vec4 b = rnd4(vec2(iv + bc.x*37., bc.y*17. + 5.));
  float W = 11. + 12.*b.x, u = q.x/W + b.y, iu = floor(u);
  vec4 r = rnd4(vec2(iu + bc.x*11. + iv*29., iv*3. + bc.y*23. + iu*7.));
  float k = r.x < .6 ? rnd4(bc + vec2(41.,73.)).x : r.y;
  o.type = ${TYPES.slice(0, 7).map((t, i) => `k<${t}?${i}.:`).join('')}7.;
  o.reg = me*${FG.toFixed(1)}; o.uv = vec2((u-iu)*W, q.y - iv*Ln); o.sz = vec2(W, Ln); o.r = r.zw; return o;
}
vec3 maskAt(vec2 p){ vec2 u = (p + ${MASK()}) / ${MASK(2)}; return texture2D(uMask, u).rgb * step(0.,u.x)*step(u.x,1.)*step(0.,u.y)*step(u.y,1.); }
#endif
`;
function MASK(k = 1) { return (1000 * k).toFixed(1); }

/* ---------- 遮罩：R 道路、G 聚落、B 水 ---------- */
export const ROAD_W = [10, 8.4, 6.4, 4.8, 3.8], CANAL_W = [14, 6.5, 4.6, 3.2];
const tube = (g, pts, w, c) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
const area = (g, pts, c) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = c; g.fill(); };
function paint(S) {
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.setTransform(S / 2000, 0, 0, S / 2000, S / 2, S / 2);
  g.globalCompositeOperation = 'lighten'; g.lineJoin = g.lineCap = 'round';
  // 聚落
  for (const [n, x, z] of G.HAMLETS) {
    const R = (L.TOWN[n] || 34) * 1.15, q = g.createRadialGradient(x, z, R * 0.35, x, z, R); q.addColorStop(0, 'rgb(0,255,0)'); q.addColorStop(1, 'rgb(0,0,0)');
    g.fillStyle = q; g.fillRect(x - R, z - R, R * 2, R * 2);
  }
  for (const k of ['residential', 'farmyard', 'industrial', 'school']) for (const p of G.AREAS[k]) area(g, p, 'rgb(0,235,0)');
  const X = L.XINGLING; g.fillStyle = 'rgb(0,255,0)'; g.fillRect(X.x - 46, X.z - 30, 92, 66);
  // 大榕公樹下的廟埕：外圈泥土地、中間鋪水泥
  for (const [r, c] of [[58, 'rgb(0,255,0)'], [27, 'rgb(95,0,0)']]) { g.beginPath(); g.arc(L.TREE.x, L.TREE.z, r, 0, 7); g.fillStyle = c; g.fill(); }
  // 水：先畫水泥護岸，再畫水面
  for (const [w, c] of [[2.6, 'rgb(0,0,105)'], [0, 'rgb(0,0,255)']]) {
    G.CANALS.forEach((a, i) => a.forEach((p) => tube(g, p, CANAL_W[i] + w, c)));
    for (const p of G.PONDS) { area(g, p, c); if (w) tube(g, [...p, p[0]], 3, c); }
    // 醒靈宮前的月眉池
    g.beginPath(); g.ellipse(X.x, X.z + 47, 40 + w / 2, 21 + w / 2, 0, 0, Math.PI); g.closePath(); g.fillStyle = c; g.fill(); if (w) { g.lineWidth = 2; g.strokeStyle = c; g.stroke(); }
  }
  // 路：巷弄是水泥色，其他是柏油，省道縣道有標線
  const extra = [[], [[[816, 440], [790, 478]]], [], [], []];
  for (const i of [4, 3, 2, 1, 0]) for (const p of [...G.ROADS[i], ...extra[i]]) { tube(g, p, ROAD_W[i], i > 2 ? 'rgb(95,0,0)' : 'rgb(188,0,0)'); if (i < 2) tube(g, p, i ? 0.7 : 1, 'rgb(255,0,0)'); }
  return cv;
}
// 查詢用的低解析度版本
let low = null;
export function maskAt(x, z) {
  if (!low) low = paint(1000).getContext('2d').getImageData(0, 0, 1000, 1000).data;
  const i = Math.floor((x + 1000) / 2), k = Math.floor((z + 1000) / 2);
  if (i < 0 || k < 0 || i > 999 || k > 999) return [0, 0, 0];
  const a = (k * 1000 + i) * 4; return [low[a], low[a + 1], low[a + 2]];
}
export function maskTex(maxSize = 4096) {
  const t = new THREE.CanvasTexture(paint(Math.min(4096, maxSize))); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; return t;
}

/* ---------- 河道：對 x 做成查表，任何位置都能算 ---------- */
const X0 = -1400, ST = 8, N = 351;
const lut = (pts) => {
  const a = new Float32Array(N), b = new Float32Array(N), c = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const x = X0 + i * ST; let k = 0; while (k < pts.length - 2 && pts[k + 1][0] < x) k++;
    const [p, q] = [pts[k], pts[k + 1]], t = clamp((x - p[0]) / (q[0] - p[0]), 0, 1); a[i] = p[1] + (q[1] - p[1]) * t;
  }
  for (let i = 0; i < N; i++) { let s = 0, w = 0; for (let j = -4; j < 5; j++) { const k = clamp(i + j, 0, N - 1), m = 5 - Math.abs(j); s += a[k] * m; w += m; } b[i] = s / w; }
  for (let i = 0; i < N; i++) { const d = (b[Math.min(N - 1, i + 1)] - b[Math.max(0, i - 1)]) / (2 * ST); c[i] = 1 / Math.hypot(1, d); }
  return [b, c];
};
const look = (t, x) => { const f = clamp((x - X0) / ST, 0, N - 1.001), i = f | 0; return t[i] + (t[i + 1] - t[i]) * (f - i); };
const [ln, lnC] = lut(L.LEVEE_N), [ls, lsC] = lut(L.LEVEE_S), [bn] = lut(L.BANK_N), [bs] = lut(L.BANK_S);
export const leveeN = (x) => look(ln, x), leveeS = (x) => look(ls, x);
// 回傳：離北堤、南堤的距離（正值在河這側）、離主河道岸邊的距離（正值在河道內）、河道位置比例
export function river(x, z) {
  const a = look(bn, x), b = look(bs, x);
  return { n: (z - look(ln, x)) * look(lnC, x), s: (look(ls, x) - z) * look(lsC, x), c: Math.min(z - a, b - z), t: (z - a) / (b - a), w: b - a };
}

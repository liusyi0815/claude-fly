// 世界：3D 密度場（>0 是實心）→ surface nets 網格 + 碰撞查詢
import { n2, n3, clamp, lerp, ss } from './noise.js';
import * as L from './layout.js';
import { river } from './ground.js';

export const CELL = 5;
export const NX = 320, NY = 94, NZ = 320;
export const X0 = -800, Y0 = -30, Z0 = -800;
const PX = NX + 1, PY = NY + 1, PZ = NZ + 1;
const Q = 64; // 定點精度
export const grid = new Int16Array(PX * PY * PZ);
export const H = new Float32Array(PX * PZ);      // 地表高度
const at = (i, j, k) => (k * PX + i) * PY + j;

/* ---------- 2D：地表 ---------- */
export function densify(pts, n) { // Catmull-Rom
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < n; s++) {
      const t = s / n;
      out.push(p1.map((_, a) => 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t * t + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * t * t * t)));
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// 平原 16、堤防 27.5、高灘地 8.5、河床在水面上下起伏
export function heightAt(x, z) {
  const land = L.LAND + 0.8 * n2(x * 0.006, z * 0.006), r = river(x, z), inside = r.n > 0 && r.s > 0;
  let h = land;
  if (inside) {
    h = 8.5 + 1.3 * n2(x * 0.013, z * 0.013);
    const c = r.c + 11 * n2(x * 0.021, z * 0.021 + 9);
    if (c > -3) { // 辮狀河道：沙洲和水流交錯
      const wob = n2(x * 0.011, z * 0.011) * 1.6, n = n2(x * 0.0085 + 2, z * 0.034 + wob) + 0.35 * n2(x * 0.03, z * 0.07);
      let bed = -4.6 + 9 * ss(-0.1, 0.2, n);
      const mid = Math.abs(r.t - (0.48 + 0.26 * Math.sin(x * 0.0092) + 0.1 * n2(x * 0.02, 3))) * r.w;
      bed = Math.min(bed, -6 + Math.max(0, mid - 13) * 0.4);
      h = lerp(h, bed, ss(-3, 9, c));
    }
  }
  const d = Math.min(Math.abs(r.n), Math.abs(r.s));
  if (d < 24) h = Math.max(h, 27.5 - Math.max(0, d - 5) * 1.05);
  // 金牛山
  const K = L.HILL, dk = Math.hypot(x - K.x, (z - K.z) * 1.35); if (dk < K.r) h = Math.max(h, land + K.h * ss(K.r, 4, dk) * (1 + 0.25 * n2(x * 0.04, z * 0.04)));
  return x < -2500 ? lerp(-7.5, h, ss(-2900, -2600, x)) : h; // 西邊接台灣海峽
}

/* ---------- 3D 特徵 ---------- */
// 浮空島頂面：平坦水田、梯田、或中間凹下去的水塘
export function isleTop(s, x, z) {
  const dx = x - s.x, dz = z - s.z, r = Math.hypot(dx, dz);
  if (s.kind === 'paddy') return s.y;
  if (s.kind === 'pond') return s.y - 7 * ss(39, 31, Math.hypot(dx, dz * 1.25) + 4 * n2(x * 0.04, z * 0.04));
  if (s.kind === 'terrace') { const q = Math.hypot(dx + s.r * 0.2, dz - s.r * 0.15) / s.r + 0.1 * n2(x * 0.03, z * 0.03); return s.y + 6 * (ss(0.68, 0.64, q) + ss(0.46, 0.42, q) + ss(0.25, 0.21, q)); }
  return s.y + 4 * n2(x * 0.03, z * 0.03) - 0.05 * Math.max(0, r - s.r * 0.6);
}
const features = [];
{
  // 浮空島
  for (const s of L.ISLANDS) {
    const depth = s.r * 1.15;
    features.push({
      x: s.x, z: s.z, r: s.r * 1.35 + 8, y0: s.y - depth * 1.5 - 10, y1: s.y + 30,
      f: (x, y, z) => {
        const dx = x - s.x, dz = z - s.z, a = Math.atan2(dz, dx);
        const R = s.r * (1 + 0.3 * n2(Math.cos(a) * 1.4 + s.x, Math.sin(a) * 1.4 + s.z));
        const q = Math.hypot(dx, dz) / R;
        const nn = 0.62 + 0.75 * Math.abs(n2(x * 0.034 + s.y, z * 0.034)) + 0.3 * n2(x * 0.09, z * 0.09);
        const bot = s.y - depth * Math.pow(Math.max(0, 1 - q * q), 0.72) * nn - 5;
        return Math.min(isleTop(s, x, z) - 3 * ss(0.86, 1, q) - y, (y - bot) * 0.62, (1 - q) * R * 0.95 + 4 * n3(x * 0.06, y * 0.1, z * 0.06));
      },
    });
  }
}

/* ---------- 填滿密度場 ---------- */
function prepass() {
  for (let k = 0; k < PZ; k++) for (let i = 0; i < PX; i++) {
    const x = X0 + i * CELL, z = Z0 + k * CELL;
    H[k * PX + i] = heightAt(x, z);
  }
}
function fillRow(k) {
  const z = Z0 + k * CELL;
  const rowF = features.filter((f) => Math.abs(z - f.z) < f.r);
  for (let i = 0; i < PX; i++) {
    const x = X0 + i * CELL, id = k * PX + i, h = H[id];
    const hx = (H[k * PX + Math.min(PX - 1, i + 1)] - H[k * PX + Math.max(0, i - 1)]) / (2 * CELL);
    const hz = (H[Math.min(PZ - 1, k + 1) * PX + i] - H[Math.max(0, k - 1) * PX + i]) / (2 * CELL);
    const inv = 1 / Math.sqrt(1 + hx * hx + hz * hz);
    const near = rowF.filter((f) => (x - f.x) ** 2 + (z - f.z) ** 2 < f.r * f.r);
    const base = at(i, 0, k);
    for (let j = 0; j < PY; j++) {
      const y = Y0 + j * CELL;
      let d = (h - y) * inv;
      for (const f of near) if (y >= f.y0 && y <= f.y1) d = Math.max(d, f.f(x, y, z));
      if (y > 445 || j === PY - 1) d = -20;
      if (j === 0) d = Math.max(d, 4);
      grid[base + j] = clamp(d, -500, 500) * Q;
    }
  }
}

/* ---------- 查詢 ---------- */
export function density(x, y, z) {
  const fx = (x - X0) / CELL, fy = (y - Y0) / CELL, fz = (z - Z0) / CELL;
  if (fx < 0 || fz < 0 || fx >= NX || fz >= NZ) return clamp((heightAt(x, z) - y) * 0.8, -60, 10);
  if (fy < 0) return 10;
  if (fy >= NY) return -50;
  const i = fx | 0, j = fy | 0, k = fz | 0, u = fx - i, v = fy - j, w = fz - k;
  const a = (k * PX + i) * PY + j, b = a + PY, c = a + PX * PY, d = c + PY;
  const y0 = (grid[a] * (1 - u) + grid[b] * u) * (1 - w) + (grid[c] * (1 - u) + grid[d] * u) * w;
  const y1 = (grid[a + 1] * (1 - u) + grid[b + 1] * u) * (1 - w) + (grid[c + 1] * (1 - u) + grid[d + 1] * u) * w;
  return (y0 * (1 - v) + y1 * v) / Q;
}
export function gradient(x, y, z, e, out) {
  out.x = (density(x + e, y, z) - density(x - e, y, z)) / (2 * e);
  out.y = (density(x, y + e, z) - density(x, y - e, z)) / (2 * e);
  out.z = (density(x, y, z + e) - density(x, y, z - e)) / (2 * e);
  return out;
}
// 往上/下找第一個表面（從空氣進入實心）
export function castY(x, y, z, dir, max = 400) {
  const s = 2.5 * dir;
  let prev = density(x, y, z);
  if (prev > 0) return null;
  for (let t = 0; t < max; t += 2.5) {
    const d = density(x, y + s, z);
    if (d > 0) return y + s * (prev / (prev - d));
    y += s; prev = d;
  }
  return null;
}
export function lookup(arr, x, z) {
  const i = clamp(Math.round((x - X0) / CELL), 0, NX), k = clamp(Math.round((z - Z0) / CELL), 0, NZ);
  return arr[k * PX + i];
}
// 把建築物蓋進碰撞場（只影響碰撞，不影響地形外觀）
export function stamp(x0, y0, z0, x1, y1, z1, fn) {
  const c = (v, o, n) => clamp(v, 0, n);
  const i0 = c(Math.floor((x0 - X0) / CELL), 0, NX), i1 = c(Math.ceil((x1 - X0) / CELL), 0, NX);
  const j0 = c(Math.floor((y0 - Y0) / CELL), 0, NY), j1 = c(Math.ceil((y1 - Y0) / CELL), 0, NY);
  const k0 = c(Math.floor((z0 - Z0) / CELL), 0, NZ), k1 = c(Math.ceil((z1 - Z0) / CELL), 0, NZ);
  for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const d = fn(X0 + i * CELL, Y0 + j * CELL, Z0 + k * CELL), a = at(i, j, k);
    if (d * Q > grid[a]) grid[a] = clamp(d, -500, 500) * Q;
  }
}

/* ---------- Surface nets ---------- */
export const YSPLIT = [0, 48, NY]; // 地上、天上
export const SUN = (() => { const v = [-0.52, 0.6, 0.61], l = Math.hypot(...v); return v.map((a) => a / l); })();
const CORNER = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
const g = { x: 0, y: 0, z: 0 };

function bakeSun(x, y, z) {
  let vis = 1, t = 7;
  while (t < 330) {
    const py = y + SUN[1] * t;
    if (py > 440) break;
    const d = density(x + SUN[0] * t, py, z + SUN[2] * t);
    vis = Math.min(vis, 0.5 - (d * 9) / t);
    if (vis <= 0) return 0;
    t += clamp(-d * 0.7, 4, 26);
  }
  return clamp(vis, 0, 1);
}

export function meshChunk(ci, cj, ck, size) {
  const x0 = ci * size, x1 = Math.min(NX, x0 + size), z0 = ck * size, z1 = Math.min(NZ, z0 + size);
  const y0 = YSPLIT[cj], y1 = YSPLIT[cj + 1];
  const sx = x1 - x0 + 1, sy = y1 - y0 + 1, sz = z1 - z0 + 1;
  const map = new Int32Array(sx * sy * sz).fill(-1);
  const pos = [], nor = [], bake = [], idx = [];
  const v = new Float32Array(8), stepK = PX * PY;
  for (let k = Math.max(0, z0 - 1); k < z1; k++) for (let i = Math.max(0, x0 - 1); i < x1; i++) {
    let a = at(i, Math.max(0, y0 - 1), k);
    for (let j = Math.max(0, y0 - 1); j < y1; j++, a++) {
      v[0] = grid[a]; v[1] = grid[a + PY]; v[2] = grid[a + 1]; v[3] = grid[a + PY + 1];
      v[4] = grid[a + stepK]; v[5] = grid[a + stepK + PY]; v[6] = grid[a + stepK + 1]; v[7] = grid[a + stepK + PY + 1];
      const s = (v[0] > 0) + (v[1] > 0) + (v[2] > 0) + (v[3] > 0) + (v[4] > 0) + (v[5] > 0) + (v[6] > 0) + (v[7] > 0);
      if (s === 0 || s === 8) continue;
      let px = 0, py = 0, pz = 0, c = 0;
      for (let e = 0; e < 12; e++) {
        const A = EDGES[e][0], B = EDGES[e][1];
        if ((v[A] > 0) === (v[B] > 0)) continue;
        const t = v[A] / (v[A] - v[B]), ca = CORNER[A], cb = CORNER[B];
        px += ca[0] + (cb[0] - ca[0]) * t; py += ca[1] + (cb[1] - ca[1]) * t; pz += ca[2] + (cb[2] - ca[2]) * t; c++;
      }
      const X = X0 + (i + px / c) * CELL, Y = Y0 + (j + py / c) * CELL, Z = Z0 + (k + pz / c) * CELL;
      map[((k - z0 + 1) * sx + (i - x0 + 1)) * sy + (j - y0 + 1)] = pos.length / 3;
      gradient(X, Y, Z, 3.6, g);
      const l = -1 / (Math.hypot(g.x, g.y, g.z) || 1), nx = g.x * l, ny = g.y * l, nz = g.z * l;
      pos.push(X, Y, Z); nor.push(nx, ny, nz);
      let occ = 0;
      for (const [r, w] of [[5, 0.34], [12, 0.34], [26, 0.32]]) {
        occ += w * clamp(1 + density(X + nx * r, Y + ny * r, Z + nz * r) / (r * 0.8), 0, 1);
      }
      const ao = clamp(1 - occ, 0.12, 1);
      const sun = nx * SUN[0] + ny * SUN[1] + nz * SUN[2] < -0.1 ? 0 : bakeSun(X + nx * 2, Y + ny * 2, Z + nz * 2);
      bake.push(ao, sun);
    }
  }
  if (!pos.length) return null;
  const V = (i, j, k) => map[((k - z0 + 1) * sx + (i - x0 + 1)) * sy + (j - y0 + 1)];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  };
  for (let k = z0; k < z1; k++) for (let i = x0; i < x1; i++) for (let j = y0; j < y1; j++) {
    const a = at(i, j, k), s = grid[a] > 0;
    if (j > 0 && k > 0 && (grid[a + PY] > 0) !== s) quad(V(i, j - 1, k - 1), V(i, j, k - 1), V(i, j - 1, k), V(i, j, k), !s);
    if (i > 0 && k > 0 && (grid[a + 1] > 0) !== s) quad(V(i - 1, j, k - 1), V(i, j, k - 1), V(i - 1, j, k), V(i, j, k), s);
    if (i > 0 && j > 0 && (grid[a + stepK] > 0) !== s) quad(V(i - 1, j - 1, k), V(i, j - 1, k), V(i - 1, j, k), V(i, j, k), !s);
  }
  if (!idx.length) return null;
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), bake: new Float32Array(bake), idx: new Uint32Array(idx) };
}

/* ---------- 分段產生，讓載入畫面能更新 ---------- */
export async function generate(onProgress, onChunk) {
  const tick = () => new Promise((r) => setTimeout(r));
  onProgress(0.02, '測量竹塘的地形'); await tick();
  prepass();
  let last = performance.now();
  for (let k = 0; k < PZ; k++) {
    fillRow(k);
    if (performance.now() - last > 40) { onProgress(0.08 + 0.32 * (k / PZ), '堆起堤防和浮空島'); await tick(); last = performance.now(); }
  }
  const size = 40, n = NX / size;
  for (let c = 0; c < n * n; c++) {
    for (let j = 0; j < 2; j++) {
      const m = meshChunk(c % n, j, (c / n) | 0, size);
      if (m) onChunk(m, j);
    }
    if (performance.now() - last > 40) { onProgress(0.4 + 0.42 * (c / (n * n)), '鋪平水田和圳溝'); await tick(); last = performance.now(); }
  }
}


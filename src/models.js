// 模型：聚落建築、廟宇、植物、橋與電塔。每個函式回傳 Kit（未合併）或幾何
import * as THREE from 'three';
import { Kit, box, rbox, cyl, cone, ico, torus, blade, mat } from './kit.js';
import { rng } from './noise.js';

const TAU = Math.PI * 2, V = (a) => new THREE.Vector3(...a);
const up = new THREE.Vector3(0, 1, 0), alt = new THREE.Vector3(1, 0, 0.01);

// 從 a 到 b 的方條
export function bar(k, a, b, w, c, o = {}) {
  const p = V(a), q = V(b), l = p.distanceTo(q); if (l < 1e-3) return k;
  const m = new THREE.Matrix4().lookAt(p, q, Math.abs(q.y - p.y) / l > 0.98 ? alt : up).setPosition(p.add(q).multiplyScalar(0.5));
  return k.add(box(w, o.h || w, l), c, { ...o, m });
}
// 沿曲線、粗細會變的枝幹
export function limb(pts, rad, seg = 12, sides = 7, twist = 0) {
  const c = new THREE.CatmullRomCurve3(pts.map(V)), f = c.computeFrenetFrames(seg), pos = [], idx = [], p = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, r = rad(t); c.getPoint(t, p);
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * TAU + twist * t, s = Math.sin(a) * r * (1 + (twist ? 0.16 * Math.sin(j * 2.4) : 0)), q = Math.cos(a) * r, N = f.normals[i], B = f.binormals[i];
      pos.push(p.x + N.x * q + B.x * s, p.y + N.y * q + B.y * s, p.z + N.z * q + B.z * s);
      if (i < seg && j < sides) { const v = i * (sides + 1) + j; idx.push(v, v + 1, v + sides + 1, v + 1, v + sides + 2, v + sides + 1); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

/* ---------- 閩南式屋頂：凹曲屋面、翹起的燕尾脊 ---------- */
export function roof(w, d, h, c, { lift = 1, curve = 1.4, ridge = '#8e3b2a', rw = 0.7, nx = 10, nz = 3, tail = 1.6, gable = '#efe3cc', tint = false, eave = null } = {}) {
  const k = new Kit(), C = Array.isArray(c) ? c : [c, c];
  const Y = (u, v) => h * Math.pow(Math.max(0, 1 - v), curve) + lift * Math.pow(Math.abs(u), 2.6) * (1 - 0.5 * v);
  for (const s of [0, 1]) {
    const g = new THREE.PlaneGeometry(w, d / 2, nx, nz); g.rotateX(-Math.PI / 2); g.translate(0, 0, d / 4);
    const P = g.attributes.position; for (let i = 0; i < P.count; i++) P.setY(i, Y(P.getX(i) / (w / 2), P.getZ(i) / (d / 2)));
    g.computeVertexNormals();
    k.add(g, C[0], { r: [0, s * Math.PI, 0], tint, paint: (x, y, z, i) => C[(((i / 2) | 0) % nx) % 2] });
    if (eave) bar(k, [-w / 2, Y(1, 1) - 0.1, (s ? -1 : 1) * d / 2], [w / 2, Y(1, 1) - 0.1, (s ? -1 : 1) * d / 2], 0.4, eave);
  }
  for (let i = 0; i < nx; i++) { const a = (i / nx) * 2 - 1, b = ((i + 1) / nx) * 2 - 1; bar(k, [a * w / 2, Y(a, 0) + rw * 0.3, 0], [b * w / 2, Y(b, 0) + rw * 0.3, 0], rw, ridge, { h: rw * 1.3 }); }
  if (tail) for (const s of [-1, 1]) bar(k, [s * w / 2, Y(1, 0) + rw * 0.3, 0], [s * (w / 2 + tail), Y(1, 0) + rw * 0.3 + tail * 0.75, 0], rw * 0.75, ridge);
  if (gable) for (const s of [-1, 1]) {
    const sh = new THREE.Shape(); sh.moveTo(-d * 0.42, 0); for (let i = 0; i <= 8; i++) { const v = i / 4 - 1; sh.lineTo(v * d * 0.42, Y(0.8, Math.abs(v) * 0.84) - 0.1); } sh.lineTo(d * 0.42, 0);
    const g = new THREE.ShapeGeometry(sh); g.rotateY(Math.PI / 2); k.add(g, gable, { p: [s * w * 0.44, 0, 0] });
  }
  return k;
}
const place = (k, sub, o) => k.put(sub, mat(o));

/* ---------- 民宅 ---------- */
export function sanheyuan() { // 三合院
  const k = new Kit(), br = '#b4593e', wh = '#efe4cd', tile = ['#c8593b', '#db7a4e'];
  k.add(box(30, 0.5, 25), '#c9bda6', { p: [0, 0.1, 0] });
  const wing = (w, d, h, x, z, ry, main) => {
    const q = new Kit();
    q.add(box(w, h * 0.42, d), br, { p: [0, h * 0.21, 0] }); q.add(box(w, h * 0.58, d), wh, { p: [0, h * 0.71, 0] });
    place(q, roof(w + 1.6, d + 2.4, main ? 3.6 : 2.7, tile, { lift: main ? 1.3 : 0.5, tail: main ? 1.5 : 0, nx: main ? 12 : 8, gable: wh }), { p: [0, h, 0] });
    q.add(box(main ? 2.6 : 2, h * 0.7, 0.4), '#7a3427', { p: [0, h * 0.35, d / 2 + 0.1] });
    for (const s of [-1, 1]) q.add(box(1.9, 1.5, 0.35), '#3f6a62', { p: [s * w * 0.31, h * 0.6, d / 2 + 0.1] });
    place(k, q, { p: [x, 0.3, z], r: [0, ry, 0] });
  };
  wing(20, 7, 5.6, 0, -8, 0, true); wing(13, 5.4, 4.4, -11.6, 3.2, Math.PI / 2, false); wing(13, 5.4, 4.4, 11.6, 3.2, -Math.PI / 2, false);
  for (const s of [-1, 1]) { k.add(cyl(0.7, 0.55, 1.1, 8), '#7d4a34', { p: [s * 5.5, 0.9, 9] }); k.add(ico(0.95, 1), '#5e9a42', { p: [s * 5.5, 2, 9] }); k.add(ico(0.62, 1), '#e8392d', { p: [s * 3, 4.6, -4.1], glow: 0.35 }); }
  return k;
}
export function townhouse(v = 0) { // 透天厝：0 三樓、1 二樓加鐵皮、2 有招牌的店面
  const k = new Kit(), fl = v === 1 ? 2 : 3, H = 4.1, W = 8, D = 11, h = fl * H, dark = '#3b5361';
  k.add(box(W, h, D), '#ffffff', { p: [0, h / 2, 0], tint: 1 });
  k.add(box(W + 0.1, 0.5, D + 0.1), '#d9d2c4', { p: [0, h, 0] });
  for (let i = 0; i < fl; i++) {
    const y = i * H;
    if (i) {
      k.add(box(W + 0.3, 0.35, 1.7), '#d6cfc0', { p: [0, y, D / 2 + 0.7] }); k.add(box(W + 0.3, 1.1, 0.18), v === 2 ? '#8fb0a6' : '#ece5d6', { p: [0, y + 0.8, D / 2 + 1.5] });
      for (const s of [-1, 1]) { k.add(box(2.9, 2, 0.25), dark, { p: [s * 1.85, y + 2.2, D / 2 + 0.08] }); k.add(box(0.22, 2.2, 0.35), '#f2eee4', { p: [s * 1.85, y + 2.2, D / 2 + 0.1] }); }
      k.add(box(2.6, 1.7, 0.25), dark, { p: [0, y + 2.2, -D / 2 - 0.08] });
    } else {
      k.add(box(5.8, 3.1, 0.3), v === 2 ? '#4a3d36' : '#a5adae', { p: [-0.5, 1.6, D / 2 + 0.05] });
      k.add(box(W, 0.3, 2.6), '#e2dccd', { p: [0, 3.7, D / 2 + 1.2] });
      if (v === 2) k.add(box(5.4, 2.4, 0.2), '#ffe2a6', { p: [-0.5, 1.5, D / 2 + 0.2], glow: 0.35 });
    }
    k.add(box(0.25, 1.5, 1.8), dark, { p: [W / 2 + 0.05, y + 2.3, -1] }); k.add(box(0.25, 1.5, 1.8), dark, { p: [-W / 2 - 0.05, y + 2.3, 2] });
  }
  if (v === 1) { k.add(box(W + 0.6, 0.3, D + 0.8), '#4f8f7d', { p: [0, h + 3.1, 0], r: [0.09, 0, 0] }); for (const s of [-1, 1]) for (const z of [-1, 1]) k.add(cyl(0.15, 0.15, 3, 4), '#8d9698', { p: [s * 3.6, h + 1.6, z * 4.6] }); } else {
    for (const s of [-1, 1]) k.add(box(0.3, 1, D), '#e6dfd0', { p: [s * (W / 2 - 0.15), h + 0.6, 0] });
    k.add(box(3.4, 2.6, 3.4), '#ddd5c6', { p: [-1.8, h + 1.4, -3] });
  }
  k.add(cyl(1.05, 1.05, 1.9, 10), '#dfe7ea', { p: [2, h + (v === 1 ? 4.2 : 2), -3] }); k.add(cone(1.05, 0.5, 10), '#c5d0d4', { p: [2, h + (v === 1 ? 5.4 : 3.2), -3] });
  if (v === 2) { k.add(box(0.4, 6.4, 1.7), '#e0483a', { p: [W / 2 + 0.25, 8, D / 2 + 1] }); for (let i = 0; i < 4; i++) k.add(box(0.5, 0.95, 1), '#fff2cf', { p: [W / 2 + 0.25, 10.2 - i * 1.45, D / 2 + 1], glow: 0.2 }); k.add(box(W, 1.3, 0.3), '#f1bd3a', { p: [0, 4.6, D / 2 + 2.45] }); }
  return k;
}
export function shed() { // 鐵皮屋
  const k = new Kit();
  k.add(box(16, 6.4, 12), ['#b9beb8', '#dcdeda'], { p: [0, 3.2, 0] });
  place(k, roof(17.4, 13.6, 2.6, ['#ffffff', '#dfe3e3'], { lift: 0, curve: 1, tail: 0, ridge: '#dfe3e3', rw: 0.3, nx: 14, nz: 1, gable: '#cdd1cd', tint: true }), { p: [0, 6.4, 0] });
  k.add(box(6, 4.8, 0.3), '#7f8c90', { p: [-2, 2.4, 6.05] }); k.add(box(2.4, 1.4, 0.3), '#48606c', { p: [5, 4, 6.05] });
  return k;
}
const arch = (r, l, n = 9) => { const g = new THREE.CylinderGeometry(r, r, l, n, 1, false, -Math.PI / 2, Math.PI); g.rotateX(-Math.PI / 2); return g; };
export function mushShed() { // 菇寮：黑網、竹架的長棚
  const k = new Kit();
  k.add(box(9.6, 2.6, 26), '#b7a988', { p: [0, 1.3, 0] }); k.add(arch(5.2, 27), ['#3b423d', '#565e56'], { p: [0, 2.4, 0], s: [1, 0.8, 1] });
  for (let i = 0; i < 6; i++) k.add(arch(5.4, 0.35), '#a9a58f', { p: [0, 2.4, -12.5 + i * 5], s: [1, 0.8, 1] });
  k.add(box(2.6, 3.4, 0.3), '#6b4a33', { p: [0, 1.7, 13.1] }); k.add(box(4, 0.5, 1.6), '#f4efe0', { p: [0, 4, 13.8] });
  return k;
}
export function greenhouse() {
  const k = new Kit();
  for (const x of [-7, 0, 7]) { k.add(arch(3.7, 24), ['#dfe9e6', '#f7fbf8'], { p: [x, 0.6, 0] }); for (let i = 0; i < 5; i++) k.add(arch(3.8, 0.25), '#9fb0ae', { p: [x, 0.6, -11 + i * 5.5] }); }
  return k;
}
export function school() {
  const k = new Kit(), W = 46;
  for (const [x, z, w, ry] of [[0, -10, W, 0], [-20, 6, 26, Math.PI / 2]]) {
    const q = new Kit();
    q.add(box(w, 10, 8), '#f1dfc2', { p: [0, 5, 0] }); q.add(box(w + 1, 0.7, 11), '#c4694c', { p: [0, 10.3, 1] }); q.add(box(w, 0.6, 11), '#e8d8bd', { p: [0, 5, 1] });
    for (let i = 0; i <= w / 5; i++) q.add(box(0.7, 10, 0.7), '#d98a5e', { p: [-w / 2 + i * 5 + 0.3, 5, 6] });
    for (let i = 0; i < w / 5 - 1; i++) for (const y of [2.4, 7.4]) q.add(box(3, 2, 0.3), '#47667a', { p: [-w / 2 + 2.8 + i * 5, y, 4.1] });
    place(k, q, { p: [x, 0, z], r: [0, ry, 0] });
  }
  k.add(box(7, 15, 8), '#e9b98d', { p: [4, 7.5, -10] }); k.add(cyl(1.7, 1.7, 0.5, 16), '#fffdf4', { p: [4, 12.4, -5.8], r: [Math.PI / 2, 0, 0] });
  k.add(box(0.25, 1.3, 0.2), '#2a201d', { p: [4, 12.9, -5.5] }); k.add(box(0.9, 0.25, 0.2), '#2a201d', { p: [4.3, 12.4, -5.5] });
  // 操場
  for (const [r, c, y] of [[1, '#c4573e', 0.25], [0.74, '#7fae4e', 0.32]]) k.add(cyl(13 * r + (r < 1 ? 0 : 0), 13 * r, 0.3, 28), c, { p: [12, y, 11], s: [1.5, 1, 1] });
  return k;
}
export function riceMill() { // 米倉
  const k = new Kit();
  for (let i = 0; i < 5; i++) { const x = -16 + i * 8; k.add(cyl(3.7, 3.7, 20, 14), ['#b9c3c4', '#e6ecec'], { p: [x, 10, -4] }); k.add(cone(4, 3, 14), '#93a1a4', { p: [x, 21.5, -4] }); for (let j = 1; j < 5; j++) k.add(cyl(3.8, 3.8, 0.25, 14), '#8f9c9e', { p: [x, j * 4, -4] }); }
  k.add(box(38, 1.4, 1.8), '#e7b13a', { p: [0, 24, -4] }); k.add(box(4, 27, 4), '#d6d0c2', { p: [21, 13.5, -4] });
  k.add(box(34, 9, 13), '#e9e1cd', { p: [0, 4.5, 9] }); place(k, roof(36, 15, 3, ['#4d8f6a', '#5da078'], { lift: 0, curve: 1, tail: 0, ridge: '#3d7355', rw: 0.4, nx: 12, nz: 1, gable: '#e9e1cd' }), { p: [0, 9, 9] });
  for (const x of [-10, 0, 10]) k.add(box(5.5, 6, 0.3), '#7f8c90', { p: [x, 3, 15.6] });
  return k;
}

/* ---------- 廟宇 ---------- */
function ridgeDragons(k, w, y, s = 1) { // 屋脊上的剪黏雙龍搶珠
  k.add(ico(0.9 * s, 1), '#ffcf4a', { p: [0, y + 1.7 * s, 0], glow: 0.9 }); for (let i = 0; i < 6; i++) k.add(cone(0.24 * s, 1.1 * s, 4), '#ff7a3a', { m: mat({ p: [0, y + 1.7 * s, 0], r: [0, 0, (i / 6) * TAU] }).multiply(mat({ p: [0, 1.3 * s, 0] })), glow: 0.4 });
  for (const d of [-1, 1]) {
    k.add(limb([[d * w * 0.42, y + 0.3, 0], [d * w * 0.33, y + 2.6 * s, 0.2], [d * w * 0.24, y + 0.7 * s, -0.2], [d * w * 0.15, y + 2.3 * s, 0.1], [d * w * 0.09, y + 1.9 * s, 0]], (t) => s * (0.18 + 0.62 * t), 14, 6), ['#2f9e86', '#f0c34a']);
    k.add(rbox(1.7 * s, 1.1 * s, 1.1 * s, 0.2), '#e9503c', { p: [d * w * 0.075, y + 1.9 * s, 0] }); for (const z of [-1, 1]) k.add(cone(0.18 * s, 1.4 * s, 4), '#fff0cf', { p: [d * w * 0.1, y + 2.9 * s, z * 0.35], r: [0, 0, -d * 0.7] });
    for (let i = 0; i < 5; i++) k.add(cone(0.26 * s, 0.8 * s, 4), i % 2 ? '#f2c23d' : '#e9503c', { p: [d * w * (0.36 - i * 0.055), y + (1.9 + (i % 2) * 0.6) * s, 0] });
  }
}
export const PAL_TEMPLE = { roof: ['#d9622f', '#ee8a3e'], ridge: '#a8402c', wall: '#c9452f', trim: '#f2c24a', col: '#8fa39a', base: '#cfc6b6', door: '#8e241d', side: '#f0dcb6' };
export const PAL_WHITE = { roof: ['#2f6fb4', '#4a8fd0'], ridge: '#e9eef2', wall: '#f7f5ee', trim: '#d9b45a', col: '#ffffff', base: '#dfe3e2', door: '#7a4c33', side: '#ffffff' };
export function temple({ P = PAL_TEMPLE, w = 24, d = 15, dragons = true, wings = false, tiers = 2 } = {}) {
  const k = new Kit(), h = 7.4;
  k.add(box(w + 9, 1.4, d + 12), ['#a59d8f', P.base], { p: [0, 0.5, 2] }); k.add(box(9, 0.8, 4), P.base, { p: [0, 0.4, d / 2 + 9.4] });
  k.add(box(w, h, d), [P.wall, P.wall], { p: [0, 1.2 + h / 2, -1] }); k.add(box(w + 0.2, 1.6, d + 0.2), '#a9b0a6', { p: [0, 2, -1] });
  for (const x of [-0.3, 0, 0.3]) { k.add(box(x ? 3.4 : 4.6, 5.6, 0.4), P.door, { p: [x * w, 4.1, d / 2 - 0.9] }); k.add(box(x ? 3.7 : 5, 0.5, 0.6), P.trim, { p: [x * w, 7.1, d / 2 - 0.8] }); for (const s of [-1, 1]) k.add(box(0.5, 0.5, 0.3), P.trim, { p: [x * w + s * 0.7, 4.2, d / 2 - 0.6] }); }
  for (const x of [-0.46, -0.16, 0.16, 0.46]) { k.add(cyl(0.62, 0.7, h, 8), P.col, { p: [x * w, 1.2 + h / 2, d / 2 + 3] }); for (let i = 0; i < 4; i++) k.add(torus(0.78, 0.2, 4, 8), P === PAL_WHITE ? P.trim : '#e2b04a', { p: [x * w, 2.4 + i * 1.6, d / 2 + 3], r: [Math.PI / 2 + 0.3, 0, 0] }); }
  k.add(box(w + 2, 1, 1), P.trim, { p: [0, h + 0.9, d / 2 + 3] });
  place(k, roof(w + 7, d + 11, 4.6, P.roof, { lift: 1.7, ridge: P.ridge, nx: 18, tail: 2.2, gable: P.side, eave: P.trim }), { p: [0, h + 1.2, 1] });
  let y = h + 4.2, W = w * 0.74, D = d * 0.62;
  for (let i = 0; i < tiers - 1; i++) {
    k.add(box(W, 4.6, D), P.side, { p: [0, y + 2.3, 0] }); k.add(box(W * 0.5, 2.2, 0.3), P.door, { p: [0, y + 2.9, D / 2 + 0.1] }); k.add(box(W * 0.36, 1.2, 0.5), P.trim, { p: [0, y + 3, D / 2 + 0.2] });
    y += 4.6; place(k, roof(W + 5.4, D + 5.6, 4.8, P.roof, { lift: 2.2, ridge: P.ridge, nx: 16, tail: 2.6, rw: 0.85, gable: P.side, eave: P.trim }), { p: [0, y, 0] });
    if (i === tiers - 2) { if (dragons) ridgeDragons(k, W + 5, y + 5.2, 1.05); } else { y += 2.6; W *= 0.78; D *= 0.84; }
  }
  for (const x of [-0.38, -0.23, -0.08, 0.08, 0.23, 0.38]) { k.add(ico(0.8, 1), '#e8392d', { p: [x * w, h - 0.7, d / 2 + 4.2], s: [1, 0.85, 1], glow: 0.55 }); k.add(cyl(0.06, 0.06, 1, 3), '#5a2c20', { p: [x * w, h + 0.3, d / 2 + 4.2] }); }
  k.add(cyl(1.5, 1, 1.5, 8), '#b98a3a', { p: [0, 2.2, d / 2 + 6.4] }); k.add(cyl(1.2, 1.2, 0.2, 8), '#ffb35a', { p: [0, 3, d / 2 + 6.4], glow: 1.1 });
  if (wings) for (const s of [-1, 1]) place(k, roofed(9, 17, 6, P), { p: [s * (w / 2 + 8.5), 0.4, 1] });
  return k;
}
function roofed(w, d, h, P) { const k = new Kit(); k.add(box(w, h, d), P.wall, { p: [0, h / 2, 0] }); k.add(box(3, 3.6, 0.3), P.door, { p: [0, 2, d / 2 + 0.1] }); place(k, roof(d + 2, w + 3, 3.6, P.roof, { lift: 1.4, ridge: P.ridge, nx: 12, gable: P.side }), { p: [0, h, 0], r: [0, Math.PI / 2, 0] }); return k; }
export function pagoda(n = 3, c = ['#d9622f', '#ee8a3e'], wall = '#f3e2bd') { // 春秋閣
  const k = new Kit(); let y = 0; k.add(cyl(7.4, 8, 1.6, 8), '#cfc6b6', { p: [0, 0.8, 0] }); y = 1.6;
  for (let i = 0; i < n; i++) {
    const R = 5.2 - i * 0.75, h = 5 - i * 0.4;
    k.add(cyl(R * 0.74, R * 0.74, h, 8), wall, { p: [0, y + h / 2, 0], flat: true }); k.add(cyl(R * 1.12, R * 1.12, 0.5, 8), '#8fa39a', { p: [0, y + 0.3, 0] });
    for (let j = 0; j < 8; j++) { const a = (j / 8) * TAU + TAU / 16; k.add(cyl(0.26, 0.26, h, 5), '#c43a28', { p: [Math.cos(a) * R, y + h / 2, Math.sin(a) * R] }); }
    for (let j = 0; j < 4; j++) k.add(box(1.7, h * 0.6, 0.2), '#7a2a20', { p: [Math.sin(j * TAU / 4) * R * 0.72, y + h * 0.4, Math.cos(j * TAU / 4) * R * 0.72], r: [0, j * TAU / 4, 0] });
    y += h; const g = new THREE.LatheGeometry([[R * 1.75, 0.5], [R * 1.4, 0.35], [R * 0.95, 1.1], [R * 0.5, 2.7]].map((p) => new THREE.Vector2(...p)), 8);
    k.add(g, c[0], { p: [0, y - 0.4, 0], flat: true, paint: (px, py, pz, t) => c[((t / 6) | 0) % 2] });
    for (let j = 0; j < 8; j++) { const a = (j / 8) * TAU; k.add(cone(0.3, 1.6, 4), '#f2c24a', { p: [Math.sin(a) * R * 1.75, y + 0.6, Math.cos(a) * R * 1.75], r: [Math.cos(a) * 0.7, 0, -Math.sin(a) * 0.7] }); }
    y += 2;
  }
  k.add(cone(0.5, 3.4, 6), '#f2c24a', { p: [0, y + 1.8, 0] }); k.add(ico(0.8, 1), '#ffcf4a', { p: [0, y + 1.2, 0], glow: 0.6 });
  return k;
}
export function shrine() { // 土地公廟
  const k = new Kit(); k.add(box(9, 0.8, 9), '#c9c0b0', { p: [0, 0.3, 0] }); k.add(box(5, 4, 4.4), '#c9452f', { p: [0, 2.6, -0.6] }); k.add(box(2.4, 2.8, 0.3), '#5a1c16', { p: [0, 2.2, 1.7] }); k.add(box(1.4, 1.5, 0.3), '#ffcf7a', { p: [0, 2, 1.85], glow: 0.9 });
  place(k, roof(7.6, 7, 2.6, ['#d9622f', '#ee8a3e'], { lift: 1.2, ridge: '#a8402c', nx: 8, tail: 1.3 }), { p: [0, 4.6, 0] });
  k.add(cyl(0.7, 0.5, 0.9, 7), '#b98a3a', { p: [0, 1.1, 3.4] }); k.add(ico(0.25, 0), '#ff8a3a', { p: [0, 1.7, 3.4], glow: 1.8 });
  for (const s of [-1, 1]) k.add(ico(0.55, 1), '#e8392d', { p: [s * 2.1, 3.9, 2.3], glow: 0.6 });
  return k;
}

/* ---------- 橋、電塔 ---------- */
export function pylon() {
  const k = new Kit(), c = '#9fa9ab', H = 60, w = (y) => 5 * Math.pow(1 - y / 74, 1.6) + 0.5;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (let i = 0; i < 4; i++) { const y0 = i * 15, y1 = y0 + 15; bar(k, [a * w(y0), y0, b * w(y0)], [a * w(y1), y1, b * w(y1)], 0.42, c); }
  for (let i = 0; i < 5; i++) { const y0 = i * 11, y1 = y0 + 11; for (const [a, b] of [[1, 0], [0, 1]]) for (const s of [-1, 1]) for (const t of [-1, 1]) bar(k, [a ? t * w(y0) : s * w(y0), y0, a ? s * w(y0) : t * w(y0)], [a ? -t * w(y1) : s * w(y1), y1, a ? s * w(y1) : -t * w(y1)], 0.24, c); }
  for (const [y, l] of [[40, 9], [48, 7.6], [56, 6]]) for (const s of [-1, 1]) { bar(k, [0, y + 2, 0], [s * l, y, 0], 0.3, c); bar(k, [0, y - 0.6, 0], [s * l, y, 0], 0.3, c); k.add(cyl(0.22, 0.22, 2, 5), '#d8c9b8', { p: [s * l, y - 1.1, 0] }); }
  k.add(cone(0.4, 4, 4), '#d9604a', { p: [0, H + 1, 0] });
  return k;
}
export const ARMS = [[40, 9], [48, 7.6], [56, 6]];

/* ---------- 植物 ---------- */
export function roundTree() {
  const k = new Kit(), bark = ['#5f4a3a', '#8f7355']; k.add(cyl(0.45, 0.9, 5, 6), bark, { p: [0, 2.4, 0] }); k.add(cyl(0.25, 0.4, 3.4, 5), bark, { p: [1.1, 5.4, 0.3], r: [0, 0, -0.6] }); k.add(cyl(0.25, 0.4, 3.2, 5), bark, { p: [-0.9, 5.4, -0.4], r: [0.3, 0, 0.6] });
  for (const [x, y, z, s] of [[0, 9, 0, 3.7], [2.4, 7.7, 0.8, 2.7], [-2.2, 7.8, -0.8, 2.8], [0.3, 7.5, 2.3, 2.4], [-0.2, 7.8, -2.4, 2.4]]) k.add(ico(1, 1), ['#6f8f62', '#ffffff'], { p: [x, y, z], s: [s, s * 0.8, s], wind: 0.12, tint: 1 });
  return k.build();
}
export function betel() { // 檳榔樹
  const k = new Kit(); for (let i = 0; i < 5; i++) k.add(cyl(0.27, 0.3, 2.9, 6), i % 2 ? '#a9a48e' : '#8f8b76', { p: [0, 1.4 + i * 2.8, 0] });
  k.add(cyl(0.34, 0.3, 2.2, 6), '#6fae4e', { p: [0, 15, 0], windTop: 0.08 });
  for (let i = 0; i < 8; i++) k.add(blade(4.2, 1.3, 2.6, 3.2 + (i % 2) * 1.2, 4), ['#3f8a3c', '#9fd05a'], { p: [0, 15.8, 0], r: [0, (i / 8) * TAU, 0], wind: 0.18 });
  return k.build();
}
export function banana() {
  const k = new Kit(); for (const [x, z, h] of [[0, 0, 4], [1.8, 0.9, 2.8], [-1.3, 1.4, 2.3]]) {
    k.add(cyl(0.28, 0.42, h, 6), ['#8f9c52', '#b5c46a'], { p: [x, h / 2, z] });
    for (let i = 0; i < 6; i++) k.add(blade(h * 0.95, 1.5, h * 0.8, h * 0.9, 3), ['#4f9a3c', '#b7dd62'], { p: [x, h - 0.2, z], r: [0, i * 1.05 + x, 0], wind: 0.12 });
  }
  return k.build();
}
export function bamboo() {
  const k = new Kit(), r = rng(88);
  for (let i = 0; i < 9; i++) {
    const a = i * 0.72 + r() * 0.4, d = 0.4 + r() * 1.7, h = 12 + r() * 6, l = 1.4 + r() * 2.6, x = Math.cos(a) * d, z = Math.sin(a) * d, tx = x + Math.cos(a) * l, tz = z + Math.sin(a) * l;
    k.add(limb([[x, -0.3, z], [x + (tx - x) * 0.18, h * 0.5, z + (tz - z) * 0.18], [tx, h, tz]], (t) => 0.24 - 0.15 * t, 4, 5), ['#7f9a3e', '#c5cf62'], { windTop: 0.18 });
    for (const [t, s] of [[0.62, 1.5], [0.82, 1.7], [1, 1.15]]) k.add(ico(1, 0), ['#6f8f4a', '#ffffff'], { p: [x + (tx - x) * t * t + r() - 0.5, h * t, z + (tz - z) * t * t + r() - 0.5], s: [s, s * 0.95, s], r: [r(), r() * 3, r()], wind: 0.26, tint: 1 });
  }
  return k.build();
}
export function kapok() { // 木棉：先開花後長葉，枝條一層一層平伸
  const k = new Kit(), r = rng(3), bark = ['#7d7468', '#a89c8a']; k.add(cyl(0.32, 0.85, 14, 7), bark, { p: [0, 7, 0] });
  for (let t = 0; t < 4; t++) for (let i = 0; i < 5; i++) {
    const a = i * TAU / 5 + t * 0.6, l = 5.2 - t * 0.95, y = 6.4 + t * 2.4, ex = Math.cos(a) * l, ez = Math.sin(a) * l;
    k.add(limb([[0, y, 0], [ex * 0.6, y + 0.5, ez * 0.6], [ex, y + 1.5, ez]], (q) => 0.24 - 0.14 * q, 3, 4), bark);
    for (let j = 0; j < 4; j++) { const q = 0.4 + j * 0.2; k.add(ico(0.42 + r() * 0.28, 0), r() < 0.6 ? '#ff6a26' : '#ff9438', { p: [ex * q + (r() - 0.5) * 0.7, y + 0.9 + q * 0.9, ez * q + (r() - 0.5) * 0.7], glow: 0.14, wind: 0.04 }); }
  }
  return k.build();
}
export function reed() { // 甜根子草
  const k = new Kit(); for (let i = 0; i < 8; i++) k.add(blade(1.6 + (i % 3) * 0.4, 0.26, 3 + (i % 4) * 0.5, 1.4, 3), ['#8c9a52', '#d8d58c'], { p: [Math.cos(i * 2.1) * 0.3, 0, Math.sin(i * 2.1) * 0.3], r: [0, i * 1.9, 0], wind: 0.2 });
  for (let i = 0; i < 4; i++) { const x = Math.cos(i * 1.7) * 0.6, z = Math.sin(i * 1.7) * 0.6, h = 3.6 + (i % 2) * 0.8; k.add(cyl(0.04, 0.05, h, 3), '#b9b27a', { p: [x, h / 2, z] }); k.add(ico(0.34, 0), ['#e6dcc6', '#fffaf0'], { p: [x + 0.15, h + 0.7, z], s: [0.8, 3.1, 0.8], r: [0, 0, -0.2], wind: 0.24 }); }
  return k.build();
}
export function scarecrow() {
  const k = new Kit(); k.add(cyl(0.12, 0.14, 4.4, 5), '#8a6a45', { p: [0, 2.2, 0] }); k.add(cyl(0.1, 0.1, 4, 5), '#8a6a45', { p: [0, 3.2, 0], r: [0, 0, Math.PI / 2] });
  k.add(box(1.7, 1.8, 0.8), '#3f78b4', { p: [0, 2.7, 0] }); for (const s of [-1, 1]) k.add(box(1.2, 0.7, 0.6), '#3f78b4', { p: [s * 1.3, 3.2, 0], wind: 0.05 }); k.add(ico(0.6, 1), '#ecd3a2', { p: [0, 4.3, 0] }); k.add(cone(1.6, 0.9, 12), ['#d6b063', '#f2d892'], { p: [0, 5, 0] });
  return k.build();
}

/* ---------- 九龍大榕公（原點在樹洞中央地面） ---------- */
export const TRUNKS = Array.from({ length: 9 }, (_, i) => (i / 9) * TAU + 0.2);
export function bigBanyan() {
  const k = new Kit(), r = rng(9), bark = ['#5d4836', '#9a7f60'], leaf = ['#2f6a34', '#8abb4c'];
  TRUNKS.forEach((a, i) => {
    const c = Math.cos(a), s = Math.sin(a), q = (d, y, t = 0) => [Math.cos(a + t) * d, y, Math.sin(a + t) * d];
    k.add(limb([q(37, -3), q(35, 7, 0.08), q(37, 19, -0.05), q(44, 31, 0.06), q(56, 43, 0.02)], (t) => 4.6 - 2.9 * t + 2.6 * Math.pow(1 - t, 8), 18, 9, 2.2), bark);
    k.add(limb([q(37, 16, -0.03), q(33, 28, 0.12), q(35, 42, 0.2)], (t) => 2.6 - 1.3 * t, 8, 7, 1.4), bark); k.add(limb([q(42, 27), q(52, 34, -0.16), q(66, 41, -0.2)], (t) => 2 - 1.2 * t, 8, 6), bark);
    for (let j = 0; j < 4; j++) { const b = a + (j - 1.5) * 0.7; k.add(limb([q(36, 4), [c * 37 + Math.cos(b) * 5, 0.8, s * 37 + Math.sin(b) * 5], [c * 37 + Math.cos(b) * 11, -1, s * 37 + Math.sin(b) * 11]], (t) => 1.7 - 1.2 * t, 6, 5), bark); }
    k.add(cyl(5, 5.1, 1.6, 12, true), '#d8322a', { p: q(35.4, 8.4, 0.05), r: [0, 0, 0] }); k.add(box(0.9, 3.4, 0.2), '#d8322a', { p: q(40.6, 6.6, 0.05), r: [0, Math.PI / 2 - a, 0], wind: 0.05 });
    for (let j = 0; j < 9; j++) { const d = 30 + r() * 42, t = r() * 0.68 - 0.34, l = 12 + r() * 26, e = j < 3; k.add(cyl(e ? 0.3 : 0.12, e ? 0.42 : 0.1, e ? 40 : l, 4), ['#8a6f52', '#6b5440'], { p: q(d, e ? 19 : 40 - l / 2, t), wind: e ? 0 : 0.12 }); }
  });
  for (let i = 0; i < 88; i++) { const a = i * 2.39996, f = Math.sqrt((i + 0.5) / 88), d = 33 + f * 38, y = 53 - 12 * f * f + (r() - 0.5) * 6, s = 10 + r() * 4.5; k.add(ico(1, 2), leaf, { p: [Math.cos(a) * d, y, Math.sin(a) * d], s: [s, s * 0.56, s], r: [0, r() * 6, 0], wind: 0.22 }); }
  return k;
}

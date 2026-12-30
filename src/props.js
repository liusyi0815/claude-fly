// 地圖上的東西：聚落、廟宇、大榕公、橋、高鐵、植物、浮空島
import * as THREE from 'three';
import * as L from './layout.js';
import * as G from './geo.js';
import * as M from './models.js';
import { rng, n2, clamp, lerp, ss } from './noise.js';
import { density, gradient, castY, lookup, H, stamp } from './world.js';
import { maskAt, fieldAt, river, leveeN, ROAD_W, CANAL_W } from './ground.js';
import { Kit, box, rbox, cyl, cone, ico, torus, blade, mat, col } from './kit.js';
import { propMaterial, flowMaterial, cloudMaterial, pondMaterial, U, LIB } from './shaders.js';

const TAU = Math.PI * 2;

/* ---------- 共用：把同一個模型撒很多份，分區塊方便剔除 ---------- */
let MT;
const group = { surface: new THREE.Group(), sky: new THREE.Group() };
function scatter(geo, list, where, { shadow = false, tile = 320 } = {}) {
  const tiles = new Map(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), e = new THREE.Euler(), n = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), q2 = new THREE.Quaternion();
  for (const o of list) { const id = Math.floor(o.x / tile) + ',' + Math.floor(o.z / tile); if (!tiles.has(id)) tiles.set(id, []); tiles.get(id).push(o); }
  for (const arr of tiles.values()) {
    const g = new THREE.BufferGeometry();
    for (const a of ['position', 'normal', 'col', 'fx']) g.setAttribute(a, geo.attributes[a]);
    const tint = new Float32Array(arr.length * 3);
    g.setAttribute('tint', new THREE.InstancedBufferAttribute(tint, 3));
    const im = new THREE.InstancedMesh(g, MT.inst, arr.length);
    arr.forEach((o, i) => {
      q.setFromEuler(e.set(o.rx || 0, o.ry || 0, o.rz || 0));
      if (o.n) q.premultiply(q2.setFromUnitVectors(up, n.set(o.n.x, o.n.y, o.n.z)));
      im.setMatrixAt(i, m.compose(p.set(o.x, o.y, o.z), q, s.set(o.s, o.s * (o.sy || 1), o.s)));
      const c = col(o.c || '#ffffff'); tint[i * 3] = c.r; tint[i * 3 + 1] = c.g; tint[i * 3 + 2] = c.b;
    });
    im.computeBoundingSphere(); im.castShadow = shadow; im.receiveShadow = true;
    group[where].add(im);
  }
}
const statics = (kit, where, shadow = true) => { const m = new THREE.Mesh(kit.build(), MT.solid); m.castShadow = shadow; m.receiveShadow = true; group[where].add(m); return m; };
const GR = { x: 0, y: 0, z: 0 };
const normalAt = (x, y, z) => { gradient(x, y, z, 3, GR); const l = -1 / (Math.hypot(GR.x, GR.y, GR.z) || 1); return { x: GR.x * l, y: GR.y * l, z: GR.z * l }; };
const gy = (x, z) => (Math.abs(x) < 795 && Math.abs(z) < 795 ? lookup(H, x, z) : L.LAND);
// 建築碰撞：轉過角度的長方體
function stampBox(x, y, z, ry, w, h, d) {
  const c = Math.cos(ry), s = Math.sin(ry), R = Math.hypot(w, d) / 2 + 5;
  stamp(x - R, y - 5, z - R, x + R, y + h + 5, z + R, (X, Y, Z) => { const dx = X - x, dz = Z - z; return Math.min(w / 2 + 1 - Math.abs(c * dx - s * dz), d / 2 + 1 - Math.abs(s * dx + c * dz), y + h - Y); });
}
const capsule = (a, b, r) => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], l2 = bx * bx + by * by + bz * bz || 1, q = r + 6;
  stamp(Math.min(a[0], b[0]) - q, Math.min(a[1], b[1]) - q, Math.min(a[2], b[2]) - q, Math.max(a[0], b[0]) + q, Math.max(a[1], b[1]) + q, Math.max(a[2], b[2]) + q, (X, Y, Z) => {
    const t = clamp(((X - a[0]) * bx + (Y - a[1]) * by + (Z - a[2]) * bz) / l2, 0, 1); return r - Math.hypot(X - a[0] - bx * t, Y - a[1] - by * t, Z - a[2] - bz * t);
  });
};

/* ---------- 占地表：避免房子、樹、廟疊在一起 ---------- */
const occ = new Map(), OC = 24;
const occupy = (x, z, r) => { const k = Math.floor(x / OC) + ',' + Math.floor(z / OC); if (!occ.has(k)) occ.set(k, []); occ.get(k).push([x, z, r]); };
const free = (x, z, r) => {
  const i = Math.floor(x / OC), k = Math.floor(z / OC);
  for (let a = -3; a < 4; a++) for (let b = -3; b < 4; b++) for (const o of occ.get(i + a + ',' + (k + b)) || []) if (Math.hypot(x - o[0], z - o[1]) < r + o[2]) return false;
  return true;
};
const dry = (x, z, r) => { // 四角都不壓到路和水，也不在河裡
  for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const m = maskAt(x + a * r, z + b * r); if (m[0] > 60 || m[2] > 60) return false; }
  const v = river(x, z); return !(v.n > -24 && v.s > -24);
};
const centroid = (p) => { let x = 0, z = 0; for (const q of p) { x += q[0]; z += q[1]; } return [x / p.length, z / p.length]; };
const inPoly = (p, x, z) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const longAxis = (p) => { let b = 0, a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length], l = Math.hypot(q[0] - p[i][0], q[1] - p[i][1]); if (l > b) { b = l; a = Math.atan2(q[0] - p[i][0], q[1] - p[i][1]); } } return a; };

/* ---------- 聚落 ---------- */
const WALLS = ['#f3e9d6', '#e8d5b7', '#d9c3a3', '#c9d2cc', '#e9c9b4', '#b9c4c2', '#f6efe2', '#d8b59a'];
const TIN = ['#4f86b8', '#4f9a76', '#c2553f', '#7fa8c4', '#9aa7a6', '#5fae8c', '#d08a4a'];
const placed = { temples: [], houses: 0 };
function settlements() {
  const r = rng(525), T = { san: [], t0: [], t1: [], t2: [], shed: [], mush: [], green: [], school: [], mill: [] };
  const put = (list, x, z, ry, s, R, box, c) => { const y = gy(x, z); T[list].push({ x, y: y - 0.1, z, ry, s, c }); occupy(x, z, R); if (Math.abs(x) < 820 && Math.abs(z) < 820) stampBox(x, y, z, ry, box[0] * s, box[1] * s, box[2] * s); placed.houses++; };
  // 先保留地標的位置
  occupy(L.TREE.x, L.TREE.z, 88); occupy(L.XINGLING.x, L.XINGLING.z + 14, 58); occupy(-68, 6, 26);
  // 廟：名字與位置來自真實資料
  const done = [];
  const first = (n) => (n === '明航寺' ? 0 : n ? 1 : 2); // 市區很擠，有名字的廟先佔位置
  for (const [n, x, z] of [...G.TEMPLES].sort((a, b) => first(a[0]) - first(b[0]))) {
    if (/基督|九龍/.test(n) || n === '醒靈宮' || Math.abs(x) > 880 || Math.abs(z) > 880 || done.some((d) => Math.hypot(d[0] - x, d[1] - z) < 46) || Math.hypot(x - L.TREE.x, z - L.TREE.z) < 105) continue;
    for (let i = 0; i < 110; i++) { const a = i * 2.4, d = Math.sqrt(i) * 4, X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d; if (free(X, Z, 17) && dry(X, Z, 13)) { done.push([X, Z]); placed.temples.push({ n, x: X, z: Z, white: /明航|香寺|慈碧|太元|法林|南雲/.test(n), small: !n }); occupy(X, Z, 19); break; } }
  }
  // 學校
  for (const p of G.AREAS.school) { const [x, z] = centroid(p); if (Math.abs(x) > 940 || Math.abs(z) > 940) continue; for (const [a, b] of [[0, 0], [14, 0], [-14, 0], [0, 14], [0, -14], [24, 24], [-24, -24]]) if (free(x + a, z + b, 22) && dry(x + a, z + b, 17)) { put('school', x + a, z + b, longAxis(p) + (r() < 0.5 ? 0 : Math.PI / 2), 0.92, 24, [46, 10, 10], null); break; } }
  // 沿著路蓋房子
  const kind = (town) => { const k = r(); return town ? (k < 0.36 ? 't0' : k < 0.72 ? 't2' : k < 0.9 ? 't1' : 'shed') : k < 0.33 ? 'san' : k < 0.52 ? 't1' : k < 0.70 ? 't0' : k < 0.86 ? 'shed' : 't2'; };
  const SZ = { san: [16, [29, 9, 23], 25], t0: [6.4, [8, 13, 11], 13], t1: [6.4, [8, 11, 11], 13], t2: [6.4, [8, 13, 11], 14], shed: [10, [16, 8, 12], 13] };
  const house = (x, z, ry, k, s) => put(k, x, z, ry, s, SZ[k][0] * s * 0.98, SZ[k][1], k === 'shed' ? TIN[(r() * 7) | 0] : WALLS[(r() * 8) | 0]);
  G.ROADS.forEach((roads, cls) => roads.forEach((p) => {
    for (const side of [-1, 1]) {
      let need = 6;
      for (let i = 0; i < p.length - 1; i++) {
        const [ax, az] = p[i], dx = p[i + 1][0] - ax, dz = p[i + 1][1] - az, l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l;
        for (; need < l; ) {
          const X = ax + ux * need, Z = az + uz * need; if (Math.abs(X) > 960 || Math.abs(Z) > 960) { need += 20; continue; }
          const v = maskAt(X - uz * side * 16, Z + ux * side * 16)[1];
          if (v < 105 || r() < 0.12) { need += 12; continue; }
          const town = Math.hypot(X - 246, Z + 158) < 100 || Math.hypot(X + 660, Z + 840) < 180 || Math.hypot(X - 800, Z - 880) < 150 || Math.hypot(X - 780, Z + 708) < 80, k = kind(town), s = 0.92 + r() * 0.2, [R, , D] = SZ[k];
          const off = ROAD_W[cls] / 2 + (D / 2) * s + 1.5 + (k === 'san' ? 2 : 0), hx = X - uz * side * off, hz = Z + ux * side * off;
          if (free(hx, hz, R * s * 0.9) && dry(hx, hz, R * s * 0.72)) { house(hx, hz, Math.atan2(uz * side, -ux * side), k, s); need += R * 2 * s * (town ? 0.86 : 1.05) + (town ? 0 : r() * 9); } else need += 7;
        }
        need -= l;
      }
    }
  }));
  // 聚落內部補滿
  for (const [n, x, z] of G.HAMLETS) { const R = L.TOWN[n] || 34; if (Math.abs(x) > 900 || Math.abs(z) > 900) continue; const base = r() * 1.5; for (let i = 0; i < R * 0.7; i++) { const a = r() * TAU, d = Math.sqrt(r()) * R * 0.92, X = x + Math.cos(a) * d, Z = z + Math.sin(a) * d, k = kind(R > 90), s = 0.9 + r() * 0.2; if (maskAt(X, Z)[1] > 110 && free(X, Z, SZ[k][0] * s) && dry(X, Z, SZ[k][0] * 0.8)) house(X, Z, base + ((r() * 4) | 0) * TAU / 4, k, s); } }
  // 農舍區與工業區：鐵皮屋、菇寮、溫室
  for (const [key, n] of [['farmyard', 5], ['industrial', 9]]) for (const p of G.AREAS[key]) {
    const [cx, cz] = centroid(p), a = longAxis(p); if (Math.abs(cx) > 940 || Math.abs(cz) > 940) continue;
    for (let i = 0; i < n; i++) { const q = i ? 9 + i * 7 : 0, X = cx + Math.cos(i * 2.4) * q, Z = cz + Math.sin(i * 2.4) * q, k = key === 'industrial' ? 'shed' : r() < 0.42 ? 'mush' : r() < 0.4 ? 'green' : 'shed', R = k === 'shed' ? 10 : 14; if ((i && !inPoly(p, X, Z)) || !free(X, Z, R * 0.86) || !dry(X, Z, R * 0.7)) continue; put(k, X, Z, a + (k === 'shed' ? Math.PI / 2 : 0), k === 'shed' ? 1.1 : 0.9, R * 0.86, k === 'shed' ? [16, 8, 12] : k === 'mush' ? [10, 6, 27] : [21, 4, 24], TIN[(r() * 7) | 0]); }
  }
  // 田間零星的菇寮、溫室與工寮
  for (let i = 0; i < 1500; i++) { const X = (r() - 0.5) * 1560, Z = (r() - 0.5) * 1560, f = fieldAt(X, Z), k = r() < 0.4 ? 'green' : r() < 0.5 ? 'mush' : 'shed'; if (f.reg > 26 || f.reg < 12 || maskAt(X, Z)[1] > 60 || r() < 0.72 || !free(X, Z, 15) || !dry(X, Z, 13)) continue; put(k, X, Z, -f.ang, 0.9, 13, k === 'shed' ? [16, 8, 12] : k === 'mush' ? [10, 6, 27] : [21, 4, 24], TIN[(r() * 7) | 0]); }
  put('mill', -68, 8, 0.12, 0.9, 22, [38, 21, 26], null);
  const o = { shadow: true };
  scatter(M.sanheyuan().build(), T.san, 'surface', o); for (let i = 0; i < 3; i++) scatter(M.townhouse(i).build(), T['t' + i], 'surface', o); scatter(M.shed().build(), T.shed, 'surface', o);
  scatter(M.mushShed().build(), T.mush, 'surface', o); scatter(M.greenhouse().build(), T.green, 'surface', o); scatter(M.school().build(), T.school, 'surface', o); scatter(M.riceMill().build(), T.mill, 'surface', o);
}
function temples() {
  const red = [], white = [], small = [];
  for (const t of placed.temples) {
    const y = gy(t.x, t.z), s = t.small ? 1.25 : 0.86; (t.white ? white : t.small ? small : red).push({ x: t.x, y: y - 0.2, z: t.z, s, ry: 0 });
    if (Math.abs(t.x) < 810 && Math.abs(t.z) < 810) { stampBox(t.x, y, t.z, 0, t.small ? 8 : 25, t.small ? 11 : 17, t.small ? 8 : 18); if (!t.small) stampBox(t.x, y, t.z, 0, 18, 23, 9); }
  }
  scatter(M.temple().build(), red, 'surface', { shadow: true }); scatter(M.temple({ P: M.PAL_WHITE, dragons: false }).build(), white, 'surface', { shadow: true }); scatter(M.shrine().build(), small, 'surface', { shadow: true });
  // 醒靈宮：三層大殿、兩側廂房，月眉池兩端各一座春秋閣
  const X = L.XINGLING, y = gy(X.x, X.z), k = new Kit();
  k.add(box(90, 0.6, 52), ['#b9ae9c', '#d3c9b7'], { p: [X.x, y + 0.1, X.z + 18] });
  k.put(M.temple({ w: 34, d: 20, tiers: 3, wings: true }), mat({ p: [X.x, y, X.z], s: 1.12 }));
  for (const s of [-1, 1]) { k.put(M.pagoda(3, s < 0 ? ['#2f8f6a', '#4bb083'] : ['#d9622f', '#ee8a3e']), mat({ p: [X.x + s * 50, y, X.z + 50], s: 1.05 })); stampBox(X.x + s * 50, y, X.z + 50, 0, 13, 25, 13); }
  k.put(M.pagoda(2, ['#c8593b', '#db7a4e'], '#b4593e'), mat({ p: [X.x + 34, y, X.z + 32], s: 0.5 })); // 惜字亭
  for (let i = -6; i <= 6; i++) { k.add(cyl(0.35, 0.4, 2.4, 6), '#e9e2d2', { p: [X.x + i * 6.4, y + 1.2, X.z + 45] }); if (i < 6) k.add(box(6.4, 0.35, 0.35), '#e9e2d2', { p: [X.x + i * 6.4 + 3.2, y + 2.1, X.z + 45] }); }
  statics(k, 'surface');
  stampBox(X.x, y, X.z, 0, 38, 22, 26); stampBox(X.x, y, X.z, 0, 27, 30, 13); stampBox(X.x, y, X.z, 0, 62, 11, 20);
}

/* ---------- 九龍大榕公 ---------- */
function landmarks() {
  const { x, z } = L.TREE, y = gy(x, z), k = new Kit(); k.put(M.bigBanyan(), mat({ p: [x, y, z] })); 
  k.put(M.shrine(), mat({ p: [x, y, z - 4], s: 1.7 })); stampBox(x, y, z - 4, 0, 12, 15, 12);
  for (let i = 0; i < 3; i++) { const a = 0.7 + i * 1.05, X = x + Math.cos(a) * 19, Z = z + Math.sin(a) * 19; k.add(cyl(2.1, 1.9, 0.5, 12), '#cfc8ba', { p: [X, y + 2.1, Z] }); k.add(cyl(0.6, 0.8, 2, 8), '#a9a294', { p: [X, y + 1, Z] }); for (let j = 0; j < 4; j++) k.add(cyl(0.7, 0.6, 1.2, 8), ['#b9b1a2', '#d6cfc1'], { p: [X + Math.cos(j * 1.571 + a) * 3.5, y + 0.6, Z + Math.sin(j * 1.571 + a) * 3.5] }); }
  statics(k, 'surface');
  for (const a of M.TRUNKS) { const q = (d, h, t = 0) => [x + Math.cos(a + t) * d, y + h, z + Math.sin(a + t) * d]; capsule(q(36, 0), q(37, 20), 4.6); capsule(q(37, 20), q(54, 42), 3.4); }
  stamp(x - 90, y + 20, z - 90, x + 90, y + 75, z + 90, (X, Y, Z) => { const r = Math.hypot(X - x, Z - z), a = (r - 53) / 28, b = (Y - y - 49) / 13; return (1 - Math.hypot(a, b)) * 12; });

}

/* ---------- 高鐵、自強大橋、西螺大橋、電塔 ---------- */
let rail;
function crossings() {
  rail = new THREE.CatmullRomCurve3(L.HSR.map(([x, z]) => new THREE.Vector3(x, 47, z)), false, 'centripetal'); rail.arcLengthDivisions = 600;
  const len = rail.getLength(), k = new Kit(), n = Math.round(len / 12), P = rail.getSpacedPoints(n), conc = '#cfcabf', a = (p, s, y = 0) => [p.x + s[0], p.y + y, p.z + s[1]];
  for (let i = 0; i < n; i++) {
    const p = P[i], q = P[i + 1]; if (Math.abs(p.x) > 1250 || Math.abs(p.z) > 1250) continue;
    const dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz), N = [-dz / l, dx / l], o = (d) => [N[0] * d, N[1] * d];
    M.bar(k, a(p, [0, 0], -1.2), a(q, [0, 0], -1.2), 7, conc, { h: 2.6 }); M.bar(k, a(p, [0, 0], 0.2), a(q, [0, 0], 0.2), 13, '#dbd6cb', { h: 0.9 });
    for (const s of [-1, 1]) { M.bar(k, a(p, o(s * 6.4), 1.3), a(q, o(s * 6.4), 1.3), 0.4, '#e9e5da', { h: 1.9 }); for (const e of [-0.8, 0.8]) M.bar(k, a(p, o(s * 2.8 + e), 0.8), a(q, o(s * 2.8 + e), 0.8), 0.22, '#7b7f82', { h: 0.35 }); }
    if (i % 3 === 0) {
      const g = Math.min(river(p.x, p.z).n > 0 ? 3 : L.LAND, gy(p.x, p.z)) - 5; k.add(cyl(2.1, 2.4, 45 - g, 10), conc, { p: [p.x, (45 + g) / 2, p.z] }); k.add(rbox(4, 2.6, 4, 0.4), conc, { p: [p.x, 44, p.z] });
      for (const s of [-1, 1]) { k.add(cyl(0.16, 0.2, 8.5, 5), '#8f989b', { p: [p.x + N[0] * s * 5.8, 51.5, p.z + N[1] * s * 5.8] }); M.bar(k, a(p, o(s * 5.8), 8), a(p, o(s * 2.4), 8.4), 0.16, '#8f989b'); }
      if (Math.abs(p.x) < 805 && Math.abs(p.z) < 805) capsule([p.x, g, p.z], [p.x, 44, p.z], 3);
    }
    if (Math.abs(p.x) < 805 && Math.abs(p.z) < 805) capsule([p.x, 46.5, p.z], [q.x, 46.5, q.z], 5.4);
  }
  // 自強大橋（台19線）
  const B = L.BRIDGE, deck = [[B.from[0], 16, B.from[1]], [B.a[0], B.y, B.a[1]], [B.b[0], B.y, B.b[1]], [B.to[0], 16, B.to[1]]];
  for (let s = 0; s < 3; s++) {
    const p = deck[s], q = deck[s + 1], l = Math.hypot(q[0] - p[0], q[2] - p[2]), m = Math.round(l / 30), nx = -(q[2] - p[2]) / l, nz = (q[0] - p[0]) / l, at = (t, d = 0, y = 0) => [lerp(p[0], q[0], t) + nx * d, lerp(p[1], q[1], t) + y, lerp(p[2], q[2], t) + nz * d];
    M.bar(k, at(0), at(1), 13, '#6f6e74', { h: 1 }); M.bar(k, at(0, 0, -1.6), at(1, 0, -1.6), 9.5, '#c9c4b8', { h: 2.6 }); M.bar(k, at(0, 0, 0.56), at(1, 0, 0.56), 0.5, '#f3d36a', { h: 0.1 });
    for (const e of [-1, 1]) M.bar(k, at(0, e * 6.3, 1), at(1, e * 6.3, 1), 0.5, '#ece7da', { h: 1.3 });
    for (let i = 0; i <= m; i++) { const c = at(i / m), g = gy(c[0], c[2]) - 5; if (c[1] - g > 9) for (const e of [-3.6, 3.6]) { const v = at(i / m, e); k.add(cyl(1.4, 1.6, c[1] - g - 2, 9), '#c9c4b8', { p: [v[0], (c[1] + g) / 2 - 1, v[2]] }); } if (c[1] - g > 9) capsule([c[0], g, c[2]], [c[0], c[1], c[2]], 4); for (const e of [-1, 1]) { const v = at(i / m, e * 6.3), t = at(i / m, e * 4); k.add(cyl(0.16, 0.2, 9, 5), '#dfe3e0', { p: [v[0], v[1] + 5, v[2]] }); M.bar(k, [v[0], v[1] + 9.4, v[2]], [t[0], t[1] + 9.8, t[2]], 0.18, '#dfe3e0'); k.add(rbox(1.2, 0.4, 0.8, 0.1), '#fff3cf', { p: [t[0], t[1] + 9.7, t[2]], glow: 0.5 }); } }
    const st = Math.ceil(l / 12); for (let i = 0; i < st; i++) for (const e of [-3.4, 3.4]) capsule(at(i / st, e, -0.8), at((i + 1) / st, e, -0.8), 4);
  }
  // 西螺大橋：紅色鋼桁架
  const Q = L.TRUSS, tl = Math.hypot(Q.b[0] - Q.a[0], Q.b[1] - Q.a[1]), ux = (Q.b[0] - Q.a[0]) / tl, uz = (Q.b[1] - Q.a[1]) / tl, red = '#cf3b2c', sp = 10, sl = tl / sp, h6 = [0, 8.5, 11.5, 12.6, 11.5, 8.5, 0];
  const tp = (d, e, y) => [Q.a[0] + ux * d - uz * e, Q.y + y, Q.a[1] + uz * d + ux * e];
  M.bar(k, tp(0, 0, 0), tp(tl, 0, 0), 11, '#77757a', { h: 0.9 }); for (const e of [-1, 1]) M.bar(k, tp(0, e * 6, 0.2), tp(tl, e * 6, 0.2), 1, red, { h: 1.7 });
  for (let i = 0; i < sp; i++) {
    for (let j = 0; j < 6; j++) { const d0 = (i + j / 6) * sl, d1 = (i + (j + 1) / 6) * sl, y0 = h6[j], y1 = h6[j + 1]; for (const e of [-6, 6]) { M.bar(k, tp(d0, e, y0), tp(d1, e, y1), 0.85, red); if (j) M.bar(k, tp(d0, e, 0), tp(d0, e, y0), 0.5, red); M.bar(k, tp(j < 3 ? d1 : d0, e, 0), tp(j < 3 ? d0 : d1, e, j < 3 ? y0 : y1), 0.42, red); } if (j) M.bar(k, tp(d0, -6, y0), tp(d0, 6, y0), 0.5, red); }
    const c = tp(i * sl, 0, 0), g = -10; k.add(rbox(13, Q.y - g - 1, 4.4, 0.5), ['#a7a196', '#d0cabd'], { p: [c[0], (Q.y + g) / 2 - 0.8, c[2]], r: [0, Math.atan2(ux, uz), 0] }); capsule([c[0], -8, c[2]], [c[0], Q.y - 2, c[2]], 5);
  }
  for (let i = 0; i < 30; i++) { capsule(tp((i / 30) * tl, 0, -1), tp(((i + 1) / 30) * tl, 0, -1), 5); for (const e of [-6, 6]) { const f = ((i / 30) * sp) % 1; if (f > 0.1) capsule(tp((i / 30) * tl, e, 4), tp(((i + 1) / 30) * tl, e, 4), 3.4); } }
  statics(k, 'surface');

  // 電塔：位置是真的，九龍大榕公旁那幾座挪到堤外
  const chain = [[-1002, 668], [-944, 648], [-889, 620], [-851, 594], [-801, 577], [-733, 590], [-662, 589], [-598, 579], [-592, 528], [-590, 489], [-584, 443], [-574, 381], [-566, 333], [-556, 291], [-549, 246], [-542, 205], [-518, 161], [-484, 160], [-392, 176], [-367, 205], [-302, 226], [-160, 234], [-91, 236], [-28, 224], [12, 217], [55, 210], [86, 187], [122, 157], [163, 182], [216, 213], [262, 213], [295, 215], [338, 260], [366, 288], [400, 322], [431, 350], [480, 387], [512, 442], [592, 466], [672, 448], [728, 470], [793, 492], [842, 490], [911, 479], [992, 518]];
  const list = chain.map(([x, z], i) => { const p = chain[Math.max(0, i - 1)], q = chain[Math.min(chain.length - 1, i + 1)], y = Math.max(gy(x, z), 1) - 1; if (Math.abs(x) < 800 && Math.abs(z) < 800) capsule([x, y, z], [x, y + 58, z], 2.6); return { x, y, z, s: 1, ry: Math.atan2(-(q[1] - p[1]), q[0] - p[0]) + Math.PI / 2 }; });
  scatter(M.pylon().build(), list, 'surface', { shadow: true, tile: 640 });
  const lp = []; for (let i = 0; i < list.length - 1; i++) for (const [y, l] of M.ARMS) for (const s of [-1, 1]) {
    const e = (o) => [o.x + Math.cos(o.ry) * s * l, o.y + y - 2, o.z - Math.sin(o.ry) * s * l], p = e(list[i]), q = e(list[i + 1]), d = Math.hypot(q[0] - p[0], q[2] - p[2]);
    for (let j = 0; j < 8; j++) for (const t of [j / 8, (j + 1) / 8]) lp.push(lerp(p[0], q[0], t), lerp(p[1], q[1], t) - d * 0.09 * 4 * t * (1 - t), lerp(p[2], q[2], t));
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); group.surface.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: '#4a4f52' })));
}

/* ---------- 植物 ---------- */
function plants() {
  const r = rng(404), T = { tree: [], betel: [], banana: [], bamboo: [], kapok: [], reed: [], scare: [] };
  const leaf = ['#5f9a3e', '#76ab45', '#4d8a3f', '#8fb84c', '#3f7f45'], bam = ['#9cba4c', '#86ad45', '#b3c25a'];
  const add = (k, x, z, s, c, R = 3) => { if (!free(x, z, R)) return false; const m = maskAt(x, z); if (m[0] > 40 || m[2] > 60) return false; T[k].push({ x, y: gy(x, z) - 0.2, z, ry: r() * TAU, s, c }); if (R > 2) occupy(x, z, R * 0.7); return true; };
  // 圳溝兩側：每條水路自己的樹種
  G.CANALS.forEach((lines, cls) => lines.forEach((p, id) => {
    const kind = (id * 7 + cls * 3) % 5; let need = 10; if (cls === 3 && kind > 2) return;
    for (let i = 0; i < p.length - 1; i++) {
      const dx = p[i + 1][0] - p[i][0], dz = p[i + 1][1] - p[i][1], l = Math.hypot(dx, dz);
      for (; need < l; need += kind === 0 ? 13 : kind === 1 ? 19 : 26) {
        const s = r() < 0.5 ? -1 : 1, o = CANAL_W[cls] / 2 + 4.2, X = p[i][0] + (dx / l) * need - (dz / l) * s * o, Z = p[i][1] + (dz / l) * need + (dx / l) * s * o; if (Math.abs(X) > 930 || Math.abs(Z) > 930 || r() < 0.25) continue;
        const v = river(X, Z); if (v.n > -14 && v.s > -14) continue;
        if (kind === 0) add('betel', X, Z, 0.85 + r() * 0.35, '#ffffff', 2.4); else if (kind === 1) add('bamboo', X, Z, 0.75 + r() * 0.4, bam[(r() * 3) | 0], 4); else if (kind < 4) add('reed', X, Z, 0.9 + r() * 0.6, '#ffffff', 1.5); else add('tree', X, Z, 0.7 + r() * 0.4, leaf[(r() * 5) | 0], 4);
      }
      need -= l;
    }
  }));
  // 台19線與縣道的行道樹
  for (const cls of [0, 1]) for (const p of G.ROADS[cls]) { let need = 8; for (let i = 0; i < p.length - 1; i++) { const dx = p[i + 1][0] - p[i][0], dz = p[i + 1][1] - p[i][1], l = Math.hypot(dx, dz); for (; need < l; need += 24) for (const s of [-1, 1]) { const o = ROAD_W[cls] / 2 + 3, X = p[i][0] + (dx / l) * need - (dz / l) * s * o, Z = p[i][1] + (dz / l) * need + (dx / l) * s * o; if (Math.abs(X) < 930 && Math.abs(Z) < 930 && maskAt(X, Z)[1] < 170) add('tree', X, Z, 0.58 + r() * 0.16, leaf[cls ? 1 : 0], 3); } need -= l; } }
  // 田區邊界的防風竹、聚落裡的果樹、高灘地的芒草
  for (let i = 0; i < 15000; i++) {
    const X = (r() - 0.5) * 1840, Z = (r() - 0.5) * 1840, v = river(X, Z), k = r();
    if (v.n > -20 && v.s > -20) { if (v.n > 24 && v.s > 24 && Math.abs(X) < 790 && Math.abs(Z) < 790) { const y = gy(X, Z), g = n2(X * 0.012, Z * 0.012 + 4); if (y > 3 && g > -0.05 && k < 0.85) add('reed', X, Z, 1 + r() * 0.9, '#ffffff', 1); else if (y > 7 && k > 0.985) add('tree', X, Z, 0.7 + r() * 0.4, leaf[(r() * 5) | 0]); } continue; }
    const vil = maskAt(X, Z)[1];
    if (vil > 100) { if (k < 0.34) add('tree', X, Z, 0.62 + r() * 0.5, leaf[(r() * 5) | 0], 3.6); else if (k < 0.5) add('betel', X, Z, 0.8 + r() * 0.35, '#ffffff', 2); else if (k < 0.62) add('banana', X, Z, 0.8 + r() * 0.5, '#ffffff', 2.6); else if (k < 0.68) add('bamboo', X, Z, 0.7 + r() * 0.4, bam[(r() * 3) | 0], 4); continue; }
    const f = fieldAt(X, Z), h = Math.abs(f.id * 37) % 10;
    if (f.reg < 4.2 && f.reg > 2) { if (h < 4 && k < 0.8) add('bamboo', X, Z, 0.8 + r() * 0.45, bam[h % 3], 3.4); else if (h < 6 && k < 0.6) add('betel', X, Z, 0.85 + r() * 0.3, '#ffffff', 2); else if (h < 8 && k < 0.4) add('tree', X, Z, 0.6 + r() * 0.4, leaf[h % 5], 3.6); } else if (f.type > 0.5 && f.type < 5 && k < 0.012) add('scare', X, Z, 1.15, '#ffffff', 2);
  }
  // 木棉花道，和堤防上零星的樹
  for (let x = L.KAPOK[0]; x < L.KAPOK[1]; x += 11.5) for (const s of [-1, 1]) add('kapok', x + r() * 2, leveeN(x) + s * 13 + (s < 0 ? -3 : 0), 1.05 + r() * 0.3, '#ffffff', 3.4);
  for (let x = -780; x < 780; x += 34) if (x < L.KAPOK[0] - 20 || x > L.KAPOK[1] + 20) { const X = x + r() * 14; if (Math.abs(X - L.TREE.x) > 110 && Math.abs(X - L.BRIDGE.a[0]) > 24) add(r() < 0.3 ? 'kapok' : 'tree', X, leveeN(X) - 19, 0.8 + r() * 0.4, leaf[(r() * 5) | 0]); }
  // 金牛山
  for (let i = 0; i < 90; i++) { const a = r() * TAU, d = Math.sqrt(r()) * L.HILL.r * 0.9; add(r() < 0.25 ? 'bamboo' : 'tree', L.HILL.x + Math.cos(a) * d, L.HILL.z + Math.sin(a) * d * 0.7, 0.7 + r() * 0.5, leaf[(r() * 5) | 0], 4); }

  // 浮空島
  for (const I of L.ISLANDS) {
    const top = (x, z) => castY(x, I.y + 30, z, -1, 60), put = (k, d, a, s, c) => { const x = I.x + Math.cos(a) * d, z = I.z + Math.sin(a) * d, y = top(x, z); if (y === null || y < I.y - 5 || normalAt(x, y, z).y < 0.75) return; T[k].push({ x, y: y - 0.2, z, ry: r() * TAU, s, c }); };
    if (I.kind === 'pond') { for (let i = 0; i < 46; i++) { const a = i * TAU / 46 + r() * 0.06; if (Math.abs(Math.sin(a)) < 0.25 && Math.cos(a) > 0) continue; put('bamboo', 51 + r() * 26, a, 0.95 + r() * 0.5, bam[(r() * 3) | 0]); } for (let i = 0; i < 40; i++) put('reed', 41 + r() * 5, r() * TAU, 1 + r() * 0.6, '#ffffff'); }
    else if (I.kind === 'grove' || I.kind === 'shrine') for (let i = 0; i < I.r * 0.8; i++) { const d = Math.sqrt(r()) * I.r * 0.86; if (I.kind === 'shrine' && d < 15) continue; put(r() < 0.55 ? 'bamboo' : r() < 0.7 ? 'tree' : 'betel', d, r() * TAU, 0.75 + r() * 0.5, r() < 0.5 ? bam[(r() * 3) | 0] : leaf[(r() * 5) | 0]); }
    else for (let i = 0; i < I.r * 0.5; i++) put(r() < 0.35 ? 'betel' : r() < 0.6 ? 'tree' : 'bamboo', I.r * (0.84 + r() * 0.1), r() * TAU, 0.6 + r() * 0.4, leaf[(r() * 5) | 0]);
    if (I.kind === 'paddy') for (let i = 0; i < 2; i++) put('scare', I.r * 0.4, r() * TAU, 1.1, '#ffffff');
  }
  const o = { shadow: true };
  scatter(M.roundTree(), T.tree, 'surface', o); scatter(M.betel(), T.betel, 'surface', o); scatter(M.banana(), T.banana, 'surface'); scatter(M.bamboo(), T.bamboo, 'surface', o); scatter(M.kapok(), T.kapok, 'surface', o); scatter(M.reed(), T.reed, 'surface'); scatter(M.scarecrow(), T.scare, 'surface', o);
}

/* ---------- 天上：蘆竹塘、水車、小廟 ---------- */
function skyIsles() {
  const k = new Kit(), I = L.ISLANDS[0], at = (o) => mat({ ...o, p: [I.x + o.p[0], I.y + o.p[1], I.z + o.p[2]] });
  k.put(M.sanheyuan(), at({ p: [-4, -0.6, -58], s: 0.95 })); stampBox(I.x - 4, I.y - 1, I.z - 58, 0, 28, 9, 22);
  // 拱橋
  for (let i = 0; i < 16; i++) { const t = i / 15 * 2 - 1, y = 8.5 * (1 - t * t); k.add(box(5.4, 0.7, 7), '#c9b89a', { m: at({ p: [t * 38, y + 0.6, 6], r: [0, 0, 0] }) }); for (const s of [-1, 1]) { k.add(box(0.5, 2, 0.5), '#c43a28', { m: at({ p: [t * 38, y + 1.9, 6 + s * 3.2] }) }); k.add(box(5.4, 0.45, 0.45), '#c43a28', { m: at({ p: [t * 38, y + 2.8, 6 + s * 3.2], r: [0, 0, -Math.atan(t * 17 / 38) ] }) }); } }
  for (let i = 0; i < 12; i++) { const a = i * 2.1, d = 10 + (i * 7) % 18; k.add(cyl(1.9, 1.9, 0.15, 9), '#5fa04a', { m: at({ p: [Math.cos(a) * d, -1.7, 6 + Math.sin(a) * d * 0.75 + 4] }) }); if (i % 3 === 0) { for (let j = 0; j < 7; j++) k.add(blade(1.3, 0.7, 1.1, 0.1, 2), ['#ffd9e6', '#f07ba6'], { m: at({ p: [Math.cos(a) * d, -1.5, 6 + Math.sin(a) * d * 0.75 + 4], r: [0, j * 0.9, 0] }) }); k.add(ico(0.35, 0), '#ffd24a', { m: at({ p: [Math.cos(a) * d, -0.9, 6 + Math.sin(a) * d * 0.75 + 4] }) }); } }
  for (const J of L.ISLANDS) {
    const y = (x, z) => castY(x, J.y + 30, z, -1, 60) ?? J.y;
    if (J.kind === 'shrine') { const q = y(J.x, J.z); k.put(M.temple({ w: 18, d: 11 }), mat({ p: [J.x, q - 0.4, J.z], s: 0.8 })); stampBox(J.x, q, J.z, 0, 16, 18, 11); }
    if (J.kind === 'terrace') { const X = J.x - J.r * 0.2, Z = J.z + J.r * 0.15, q = y(X, Z); k.put(M.sanheyuan(), mat({ p: [X, q - 0.5, Z], r: [0, J.x % 3, 0], s: 0.5 })); stampBox(X, q, Z, J.x % 3, 14, 5, 12); }
  }
  statics(k, 'sky');
  const pond = new THREE.Mesh(new THREE.CircleGeometry(41, 40).rotateX(-Math.PI / 2).scale(1, 1, 0.84), pondMaterial()); pond.position.set(I.x, I.y - 2, I.z); pond.renderOrder = 2; group.sky.add(pond);
  // 水車
  const w = new Kit(), R = 17, wood = ['#7d5836', '#a97c4d'];
  for (const s of [-1, 1]) { w.add(torus(R, 0.55, 5, 36), wood[0], { p: [0, 0, s * 2.6] }); w.add(torus(R * 0.62, 0.35, 5, 28), wood[1], { p: [0, 0, s * 2.6] }); for (let i = 0; i < 8; i++) w.add(box(R * 2, 0.6, 0.5), wood[i % 2], { p: [0, 0, s * 2.6], r: [0, 0, (i / 8) * Math.PI] }); }
  for (let i = 0; i < 20; i++) w.add(rbox(3.4, 1.8, 5.2, 0.2), i % 2 ? '#94693f' : '#b98d5b', { m: mat({ r: [0, 0, (i / 20) * TAU] }).multiply(mat({ p: [R, 0, 0], r: [0, 0, 0.4] })) }); w.add(cyl(1.4, 1.4, 9, 10), '#5e4027', { r: [Math.PI / 2, 0, 0] });
  const wheel = new THREE.Mesh(w.build(), MT.solid); wheel.position.set(I.x + 48, I.y + 12.5, I.z + 6); wheel.rotation.y = Math.PI / 2 * 0; wheel.castShadow = wheel.receiveShadow = true; group.sky.add(wheel);
  const f = new Kit(); for (const s of [-1, 1]) for (const e of [-1, 1]) M.bar(f, [I.x + 48 + e * 9, I.y - 3, I.z + 6 + s * 4.8], [I.x + 48, I.y + 13, I.z + 6 + s * 4.8], 1.1, '#6b4a30'); statics(f, 'sky');
  stamp(I.x + 28, I.y - 6, I.z - 3, I.x + 68, I.y + 34, I.z + 15, (X, Y, Z) => Math.min(R + 1 - Math.hypot(X - I.x - 48, Y - I.y - 12.5), 5.5 - Math.abs(Z - I.z - 6)));
  return wheel;
}
function balloon(h) { // 台灣花布熱氣球
  const k = new Kit(), g = new THREE.SphereGeometry(9, 18, 14), P = g.attributes.position, base = ['#d8322a', '#e0487e', '#1f8f86', '#2f62b0'][h % 4];
  for (let i = 0; i < P.count; i++) { const y = P.getY(i); if (y < 0) { const t = -y / 9; P.setX(i, P.getX(i) * (1 - 0.32 * t)); P.setZ(i, P.getZ(i) * (1 - 0.32 * t)); P.setY(i, y * 1.28); } }
  g.computeVertexNormals(); k.add(g, base, { p: [0, 15, 0], glow: 0.06 });
  for (let i = 0; i < 26; i++) { // 牡丹
    const y = 1 - ((i + 0.5) / 26) * 1.55, a = i * 2.39996, q = Math.sqrt(1 - y * y), n = new THREE.Vector3(Math.cos(a) * q, y, Math.sin(a) * q), s = y < 0 ? 1 + 0.32 * y : 1, p = [n.x * 9 * s, 15 + (y < 0 ? y * 11.5 : y * 9), n.z * 9 * s], m = new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n), new THREE.Vector3(1, 1, 1));
    for (let j = 0; j < 5; j++) k.add(ico(0.75, 0), i % 3 ? '#ffd3de' : '#ffe9a8', { m: m.clone().multiply(mat({ p: [Math.cos(j * 1.257) * 0.95, 0.05, Math.sin(j * 1.257) * 0.95], s: [1, 0.35, 1] })) }); k.add(ico(0.55, 0), i % 3 ? '#f2648c' : '#f08a2a', { m: m.clone().multiply(mat({ p: [0, 0.3, 0] })) });
    for (const e of [-1, 1]) k.add(ico(0.7, 0), '#4fa05a', { m: m.clone().multiply(mat({ p: [e * 1.9, 0, 0.3], s: [1.1, 0.25, 0.5] })) });
  }
  k.add(torus(3.1, 0.35, 5, 14), '#96695a', { p: [0, 4.2, 0], r: [Math.PI / 2, 0, 0] });
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.add(cyl(0.07, 0.07, 5, 3), '#6b3f34', { p: [a * 1.75, 2, b * 1.75], r: [-b * 0.12, 0, a * 0.12] });
  k.add(rbox(3.8, 2.8, 3.2, 0.2), '#c9a064', { p: [0, -1.4, 0] }); k.add(rbox(4.5, 0.4, 3.9, 0.1), '#96695a', { p: [0, 0, 0] });
  return k.build();
}

/* ---------- 瀑布 ---------- */
function fallGeo(w, h, out = 7) {
  const g = new THREE.PlaneGeometry(w, h, 6, 16), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) { const t = 0.5 - P.getY(i) / h, u = P.getX(i) / w; P.setXYZ(i, P.getX(i) * (1 + t * 0.35), -t * h - (1 - Math.exp(-t * 30)) * 0.5, out * (1 - Math.exp((-t * h) / 9)) + (0.25 - u * u) * w * 0.35); }
  g.computeVertexNormals(); return g;
}
function waterfalls() {
  const mt = flowMaterial({ fall: true }), r = rng(31);
  const add = (x, y, z, a, w, h, out, where) => { const q = new THREE.Mesh(fallGeo(w, h, out), mt); q.position.set(x, y, z); q.rotation.y = a; q.renderOrder = 3; group[where].add(q); };
  L.ISLANDS.forEach((I, n) => {
    if (I.r < 40 || I.kind === 'grove') return; const main = I.kind === 'pond';
    for (let c = 0; c < (main ? 4 : I.r > 50 ? 2 : 1); c++) {
      const a = n * 1.3 + c * (TAU / (main ? 4 : 2.6)) + 0.4; let d = I.r * 0.5;
      while (d < I.r * 1.5 && density(I.x + Math.sin(a) * d, I.y - 7, I.z + Math.cos(a) * d) > 0) d += 1;
      add(I.x + Math.sin(a) * (d - 4.5), I.y - 3.4, I.z + Math.cos(a) * (d - 4.5), a, 10 + r() * 8, 85 + r() * 60, 8, 'sky');
    }
  });
}

/* ---------- 雲 ---------- */
function clouds() {
  const r = rng(12), list = [];
  let tries = 0, made = 0;
  while (made < 54 && tries++ < 900) {
    const a = r() * TAU, d = 120 + Math.sqrt(r()) * 1350, x = Math.cos(a) * d, z = Math.sin(a) * d, y = made < 34 ? 185 + r() * 100 : 390 + r() * 90;
    if (L.ISLANDS.some((I) => Math.hypot(x - I.x, z - I.z) < I.r + 50 && Math.abs(y - I.y) < 70)) continue;
    made++;
    const L0 = 34 + r() * 52, ang = r() * 3.14, n = 9 + ((r() * 7) | 0), id = r() * 6;
    for (let i = 0; i < n; i++) { const t = (i / (n - 1)) * 2 - 1, k = 1 - t * t * 0.7; list.push([x + Math.cos(ang) * t * L0 + (r() - 0.5) * 18, y + r() * 11 * k, z + Math.sin(ang) * t * L0 + (r() - 0.5) * 26, (15 + r() * 15) * (0.55 + k * 0.6), r(), id]); }
  }
  const g = new THREE.InstancedBufferGeometry(), pl = new THREE.PlaneGeometry(2, 2);
  g.index = pl.index; g.setAttribute('position', pl.attributes.position); g.setAttribute('uv', pl.attributes.uv);
  const A = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4), B = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 2), 2);
  g.setAttribute('inst', A); g.setAttribute('seed', B); g.instanceCount = list.length;
  const mesh = new THREE.Mesh(g, cloudMaterial()); mesh.frustumCulled = false; mesh.renderOrder = 5;
  const order = list.map((o) => ({ o, d: 0 }));
  const sort = (c) => { // 由遠到近排序，雲疊起來才自然
    for (const e of order) e.d = (e.o[0] - c.x) ** 2 + (e.o[1] - c.y) ** 2 + (e.o[2] - c.z) ** 2;
    order.sort((a, b) => b.d - a.d); order.forEach(({ o }, i) => { A.array.set(o.slice(0, 4), i * 4); B.array.set(o.slice(4), i * 2); }); A.needsUpdate = B.needsUpdate = true;
  };
  return { mesh, sort };
}

/* ---------- 遠景：東邊的八卦山台地與中央山脈 ---------- */
function skyline() {
  const pos = [], cols = [], idx = [], N = 200, c0 = [new THREE.Color('#5f7f52'), new THREE.Color('#4f6a72'), new THREE.Color('#5a6f86')];
  [[2500, 95, 0.95], [3500, 380, 1.2], [4300, 640, 1.32]].forEach(([R, hh, w], ring) => {
    const b = pos.length / 3;
    for (let i = 0; i <= N; i++) {
      const a = ((i / N) * 2 - 1) * w, c = Math.cos(a), s = Math.sin(a), e = ss(1, 0.72, Math.abs(i / N * 2 - 1)), rid = 1 - Math.abs(n2(a * (ring ? 5.5 : 3) + ring * 7, 3)) * 1.5, h = hh * e * (0.42 + 0.5 * rid + 0.16 * n2(a * 24, ring) + 0.07 * n2(a * 70, ring + 4));
      pos.push(c * R, -20, s * R, c * R, Math.max(-19, h), s * R); for (let q = 0; q < 2; q++) cols.push(c0[ring].r, c0[ring].g, c0[ring].b);
      if (i < N) idx.push(b + i * 2, b + i * 2 + 1, b + i * 2 + 2, b + i * 2 + 1, b + i * 2 + 3, b + i * 2 + 2);
    }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })); m.frustumCulled = false; return m;
}

/* ---------- 會動的：高鐵、白鷺鷥 ---------- */
function train() {
  const g = new THREE.Group(), body = (end) => {
    const k = new Kit(), w = '#f6f4ee';
    k.add(rbox(5, 5.2, 19, 1), w, { p: [0, 3.2, 0] }); k.add(box(5.1, 0.55, 18.4), '#3f9a4e', { p: [0, 2.2, 0] }); k.add(box(5.08, 0.3, 18.4), '#e6b93c', { p: [0, 1.6, 0] }); k.add(box(5.06, 1.3, end ? 13 : 17), '#2f3b44', { p: [0, 3.9, end ? -2 : 0] });
    if (end) { k.add(rbox(4.5, 3.6, 9, 1.5), w, { p: [0, 2.6, 11], r: [0.16, 0, 0] }); k.add(rbox(3.4, 1.2, 3.4, 0.4), '#2f3b44', { p: [0, 4.6, 10], r: [0.42, 0, 0] }); k.add(rbox(3.4, 1.2, 4, 0.5), '#3f9a4e', { p: [0, 1.7, 13.6], r: [0.2, 0, 0] }); for (const s of [-1, 1]) k.add(ico(0.35, 0), '#fff2c0', { p: [s * 1.3, 2.4, 15.3], glow: 2 }); }
    return k.build();
  }, A = body(true), B = body(false), cars = [];
  for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(i === 0 || i === 9 ? A : B, MT.solid); m.castShadow = true; g.add(m); cars.push(m); }
  const len = rail.getLength(), p = new THREE.Vector3(), t = new THREE.Vector3(); group.surface.add(g);
  return (time) => {
    const T = 34, n = Math.floor(time / T), u = (time / T - n) * 1.25, dir = n % 2 ? -1 : 1; g.visible = u < 1.12;
    cars.forEach((m, i) => { let s = u * len - i * 20.4; m.visible = s > 0 && s < len; if (!m.visible) return; if (dir < 0) s = len - s; const f = s / len; rail.getPointAt(f, p); rail.getTangentAt(f, t).multiplyScalar(dir); m.position.set(p.x - t.z * 2.9, 47.8, p.z + t.x * 2.9); m.rotation.y = Math.atan2(t.x, t.z) + (i === 9 ? Math.PI : 0); });
  };
}
function egrets() {
  const k = new Kit(), w = '#fffdf6'; k.add(ico(0.5, 1), w, { s: [0.75, 0.7, 1.9] }); k.add(M.limb([[0, 0.1, 0.8], [0, 0.6, 1.2], [0, 0.35, 1.7]], () => 0.13, 5, 4), w); k.add(cone(0.08, 0.7, 4), '#f0b13a', { p: [0, 0.32, 2.05], r: [Math.PI / 2, 0, 0] }); for (const s of [-1, 1]) k.add(box(0.06, 0.06, 1.2), '#3a3a3a', { p: [s * 0.14, -0.1, -1.4] });
  for (const s of [-1, 1]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.1, 0.6, s * 1.6, 0.1, 0.75, 0, 0.1, -0.6, s * 1.6, 0.1, 0.75, s * 1.7, 0.1, -0.55, 0, 0.1, -0.6, s * 1.6, 0.1, 0.75, s * 3.2, 0.1, -0.1, s * 1.7, 0.1, -0.55], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 27 }, (_, i) => +(i % 3 === 1)), 3)); k.add(g, w); }
  const m = propMaterial({ side: THREE.DoubleSide }), old = m.onBeforeCompile; m.customProgramCacheKey = () => 'egret';
  m.onBeforeCompile = (s) => { old(s); s.vertexShader = s.vertexShader.replace('#include <project_vertex>', 'float fl = sin(uTime*5.5 + float(gl_InstanceID)*1.7), ax = abs(transformed.x); transformed.y += ax*fl*.42 + max(ax-1.6,0.)*fl*.35*sin(uTime*5.5+float(gl_InstanceID)*1.7-.9);\n#include <project_vertex>'); };
  const r = rng(61), flocks = [[-60, 330, 90], [260, 120, 80], [-420, -240, 100], [520, 300, 70], [-150, -420, 90], [420, -300, 80], [120, 470, 110]], n = 9, im = new THREE.InstancedMesh(k.build(), m, flocks.length * n), b = []; im.frustumCulled = false; group.surface.add(im);
  flocks.forEach(([x, z, R], f) => { for (let i = 0; i < n; i++) { const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1; b.push({ x, z, R: R + side * row * 4.5 + r(), y: 34 + f * 4 + r() * 2, lag: row * 5, w: (f % 2 ? 1 : -1) * 15, f }); } });
  const q = new THREE.Object3D(); q.scale.setScalar(1.15);
  return (t) => { b.forEach((e, i) => { const a = (t * e.w - e.lag * Math.sign(e.w)) / e.R + e.f * 2, s = Math.sign(e.w); q.position.set(e.x + Math.cos(a) * e.R * 1.3, e.y + Math.sin(t * 0.5 + i) * 0.9 + Math.sin(a * 2) * 7, e.z + Math.sin(a) * e.R); q.rotation.set(0, Math.atan2(-Math.sin(a) * s * 1.3, Math.cos(a) * s), -s * 0.2, 'YXZ'); q.updateMatrix(); im.setMatrixAt(i, q.matrix); }); im.instanceMatrix.needsUpdate = true; };
}

/* ---------- 組裝 ---------- */
export async function buildProps(scene, progress) {
  const tick = (p, s) => { progress(p, s); return new Promise((r) => setTimeout(r)); };
  MT = { solid: propMaterial({ side: THREE.DoubleSide }), inst: propMaterial({ tinted: true, side: THREE.DoubleSide }) };
  await tick(0.83, '蓋三合院和透天厝'); settlements();
  await tick(0.87, '廟口點燈'); temples(); landmarks();
  await tick(0.90, '架起大橋和高鐵'); crossings();
  await tick(0.92, '種竹子、檳榔和木棉'); plants();
  await tick(0.96, '放飛花布熱氣球');
  const wheel = skyIsles(); waterfalls(); const runTrain = train(), runEgrets = egrets();
  for (const pts of L.SKYWAYS) {
    const c = new THREE.CatmullRomCurve3(pts.slice(0, -1).map((p) => new THREE.Vector3(...p)), true, 'centripetal');
    const t = new THREE.Mesh(new THREE.TubeGeometry(c, 420, 6.2, 12, true), flowMaterial()); t.renderOrder = 6; t.frustumCulled = false; group.sky.add(t);
  }
  const balloons = [[-150, 120, 190, 0], [70, 165, -250, 1], [-330, 175, -120, 2], [330, 150, 160, 3], [-480, 190, 40, 1], [420, 200, -330, 2], [640, 170, 120, 0], [-60, 230, -520, 3]].map(([x, y, z, h], i) => { const m = new THREE.Mesh(balloon(h), MT.solid); m.position.set(x, y, z); m.scale.setScalar(1.25); m.userData = { y, i }; m.castShadow = true; group.sky.add(m); return m; });
  const cl = clouds(); group.sky.add(cl.mesh, skyline()); scene.add(group.surface, group.sky);
  let acc = 1;
  return {
    group, placed,
    update(t, dt, cam) {
      wheel.rotation.z = -t * 0.22;
      for (const b of balloons) { b.position.y = b.userData.y + Math.sin(t * 0.35 + b.userData.i) * 5; b.rotation.y = t * 0.05 + b.userData.i; }
      acc += dt; if (acc > 0.35) { acc = 0; cl.sort(cam); }
      runTrain(t); runEgrets(t);
    },
  };
}

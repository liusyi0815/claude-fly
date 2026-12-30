// 小型建模工具：把很多基本形狀合併成一個帶頂點色的網格
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const cache = new Map();
export const col = (c) => {
  if (c.isColor) return c;
  if (!cache.has(c)) cache.set(c, new THREE.Color(c));
  return cache.get(c);
};
const V = new THREE.Vector3(), E = new THREE.Euler(), Qn = new THREE.Quaternion(), S = new THREE.Vector3();
export function mat({ p = [0, 0, 0], r = [0, 0, 0], s = 1 } = {}) {
  S.fromArray(Array.isArray(s) ? s : [s, s, s]);
  return new THREE.Matrix4().compose(V.fromArray(p), Qn.setFromEuler(E.set(r[0], r[1], r[2], 'YXZ')), S);
}

export class Kit {
  constructor(base = null) { this.parts = []; this.base = base; }
  // c: 顏色，或 [底色, 頂色] 漸層；glow 發光、wind 擺動、tint 可染色
  add(geo, c, o = {}) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.computeBoundingBox();
    const y0 = g.boundingBox.min.y, y1 = g.boundingBox.max.y, n = g.attributes.position.count;
    if (o.flat) { g.deleteAttribute('normal'); g.computeVertexNormals(); }
    const cols = new Float32Array(n * 3), fx = new Float32Array(n * 3);
    const a = col(Array.isArray(c) ? c[0] : c), b = Array.isArray(c) ? col(c[1]) : a, P = g.attributes.position;
    for (let i = 0; i < n; i++) {
      const t = (P.getY(i) - y0) / (y1 - y0 || 1);
      const f = o.paint ? col(o.paint(P.getX(i), P.getY(i), P.getZ(i), (i / 3) | 0)) : null;
      cols[i * 3] = f ? f.r : a.r + (b.r - a.r) * t;
      cols[i * 3 + 1] = f ? f.g : a.g + (b.g - a.g) * t;
      cols[i * 3 + 2] = f ? f.b : a.b + (b.b - a.b) * t;
      fx[i * 3] = o.glow || 0;
      fx[i * 3 + 1] = typeof o.wind === 'number' ? o.wind : o.windTop ? o.windTop * t : 0;
      fx[i * 3 + 2] = o.tint ? 1 : 0;
    }
    g.setAttribute('col', new THREE.BufferAttribute(cols, 3));
    g.setAttribute('fx', new THREE.BufferAttribute(fx, 3));
    g.applyMatrix4(o.m || mat(o));
    if (this.base) g.applyMatrix4(this.base);
    this.parts.push(g);
    return this;
  }
  // 把另一組零件用矩陣放進來
  put(kit, m) { for (const g of kit.parts) { const q = g.clone(); q.applyMatrix4(m); this.parts.push(q); } return this; }
  build() { return mergeGeometries(this.parts, false); }
}

export const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
export const rbox = (x, y, z, r = 0.1, s = 2) => new RoundedBoxGeometry(x, y, z, s, r);
export const cyl = (a, b, h, n = 8, open = false) => new THREE.CylinderGeometry(a, b, h, n, 1, open);
export const cone = (r, h, n = 8) => new THREE.ConeGeometry(r, h, n);
export const ico = (r, d = 1) => new THREE.IcosahedronGeometry(r, d);
export const torus = (R, r, a = 6, b = 24, arc = Math.PI * 2) => new THREE.TorusGeometry(R, r, a, b, arc);

// 葉片：沿 +Z 彎曲的尖葉
export function blade(len, w, rise, droop, seg = 4) {
  const pos = [], q = [];
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, ww = w * Math.sin(Math.PI * Math.min(1, 0.18 + t * 0.82)) * 0.5 + (i === seg ? 0 : 0.01);
    q.push([ww, rise * t - droop * t * t, len * t]);
  }
  for (let i = 0; i < seg; i++) {
    const [w0, y0, z0] = q[i], [w1, y1, z1] = q[i + 1], k = 0.18;
    const L0 = [-w0, y0 + w0 * k, z0], R0 = [w0, y0 + w0 * k, z0], M0 = [0, y0, z0];
    const L1 = [-w1, y1 + w1 * k, z1], R1 = [w1, y1 + w1 * k, z1], M1 = [0, y1, z1];
    for (const t of [[L0, M1, M0], [L0, L1, M1], [M0, M1, R1], [M0, R1, R0]]) for (const v of t) pos.push(...v);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // 讓葉片光照偏向上方，避免背面全黑
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) {
    V.set(n.getX(i), Math.abs(n.getY(i)) + 0.7, n.getZ(i)).normalize();
    n.setXYZ(i, V.x, V.y, V.z);
  }
  return g;
}

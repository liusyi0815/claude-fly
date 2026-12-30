// 可重現的亂數與 Perlin 雜訊
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const P = new Uint8Array(512);
{
  const r = rng(20261226);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = (r() * (i + 1)) | 0;
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
}

const G2 = new Float32Array(512);
for (let i = 0; i < 256; i++) {
  const a = (i / 256) * Math.PI * 2;
  G2[i * 2] = Math.cos(a) * 1.41;
  G2[i * 2 + 1] = Math.sin(a) * 1.41;
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

export function n2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi, X = xi & 255, Y = yi & 255;
  const u = fade(xf), v = fade(yf);
  const a = P[P[X] + Y] * 2, b = P[P[X + 1] + Y] * 2;
  const c = P[P[X] + Y + 1] * 2, d = P[P[X + 1] + Y + 1] * 2;
  const n00 = G2[a] * xf + G2[a + 1] * yf;
  const n10 = G2[b] * (xf - 1) + G2[b + 1] * yf;
  const n01 = G2[c] * xf + G2[c + 1] * (yf - 1);
  const n11 = G2[d] * (xf - 1) + G2[d + 1] * (yf - 1);
  const x0 = n00 + u * (n10 - n00), x1 = n01 + u * (n11 - n01);
  return x0 + v * (x1 - x0);
}

function g3(h, x, y, z) {
  h &= 15;
  const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
}
export function n3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const X = xi & 255, Y = yi & 255, Z = zi & 255;
  x -= xi; y -= yi; z -= zi;
  const u = fade(x), v = fade(y), w = fade(z);
  const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z;
  const B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
  const l = (a, b, t) => a + t * (b - a);
  return l(
    l(l(g3(P[AA], x, y, z), g3(P[BA], x - 1, y, z), u),
      l(g3(P[AB], x, y - 1, z), g3(P[BB], x - 1, y - 1, z), u), v),
    l(l(g3(P[AA + 1], x, y, z - 1), g3(P[BA + 1], x - 1, y, z - 1), u),
      l(g3(P[AB + 1], x, y - 1, z - 1), g3(P[BB + 1], x - 1, y - 1, z - 1), u), v), w);
}

export function fbm2(x, y, oct = 4) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * n2(x * f + i * 17.3, y * f - i * 9.1);
    a *= 0.5; f *= 2.03;
  }
  return s;
}

export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const ss = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a, b, k) => -smin(-a, -b, k);

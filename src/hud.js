// 介面：高度尺、速度、小地圖、區域與地名
import * as L from './layout.js';
import { H, lookup } from './world.js';
import { smallMap, placeList, makeBigMap } from './map.js';
import { clamp } from './noise.js';

const $ = (id) => document.getElementById(id);
export const LAYERS = {
  sky: { name: '天上', sub: '雲端蘆竹塘', c: '#2f86d8' },
  land: { name: '地上', sub: '濁水米鄉', c: '#4d8f3a' },
};

export function makeHud(temples = []) {
  const land = smallMap(), places = placeList(temples), big = makeBigMap(places), cv = $('map'), S = 176, dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = cv.height = S * dpr; const g = cv.getContext('2d');
  const marker = $('alt-mark'), spd = $('spd'), bar = $('spd-bar'), alt = $('alt-num'), toast = $('zone'), tip = $('tip'), place = $('place');
  let layer = null, tt = 0, cand = null, candT = 0, tipT = 0, f = 0, here = '';
  const say = (s, sec = 3) => { tip.textContent = s; tip.classList.add('on'); tipT = sec; };

  const drawMap = (p) => {
    const R = S / 2, z = 0.46; // 每單位幾像素
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, S, S); g.save();
    g.beginPath(); g.arc(R, R, R - 3, 0, 7); g.clip(); g.fillStyle = '#9fb86a'; g.fillRect(0, 0, S, S); g.imageSmoothingEnabled = true;
    g.drawImage(land, R + (-800 - p.pos.x) * z, R + (-800 - p.pos.z) * z, 1600 * z, 1600 * z);
    g.translate(R, R); g.rotate(-p.yaw); g.beginPath(); g.moveTo(0, -9); g.lineTo(6.5, 7); g.lineTo(0, 3.6); g.lineTo(-6.5, 7); g.closePath(); g.fillStyle = '#ff7a2e'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff6e4'; g.stroke();
    g.restore();
  };
  const near = (p) => { // 腳下是哪裡
    let b = 1, n = ''; for (const q of places) { const d = Math.hypot(p.x - q[1], p.z - q[2]) / q[3]; if (d < b) { b = d; n = q[0]; } }
    return n || (lookup(H, p.x, p.z) < 11 ? '濁水溪' : '');
  };
  const where = (p) => {
    if (layer !== 'sky') return near(p);
    const I = L.ISLANDS[0]; return Math.hypot(p.x - I.x, p.z - I.z) < 130 && p.y > 270 ? I.name : '';
  };

  return {
    say,
    openMap(p) { const n = where(p.pos) || near(p.pos); $('bm-here').textContent = n ? `你在${n}${layer === 'sky' && n !== L.ISLANDS[0].name ? '上空' : ''}` : '你在竹塘的田野上空'; big.show(p); },
    update(dt, t, p) {
      const y = p.pos.y, now = y > (layer === 'sky' ? 195 : 215) ? 'sky' : 'land';
      if (now !== layer) { if (cand !== now) { cand = now; candT = 0; } candT += dt; if (candT > 0.35 || !layer) {
        layer = now; const Z = LAYERS[now]; toast.querySelector('b').textContent = Z.name; toast.querySelector('span').textContent = Z.sub; toast.style.setProperty('--c', Z.c);
        toast.classList.remove('on'); void toast.offsetWidth; toast.classList.add('on'); tt = 3; document.body.dataset.layer = now;
      } } else cand = null;
      if ((tt -= dt) < 0) toast.classList.remove('on');
      if ((tipT -= dt) < 0) tip.classList.remove('on');
      if (p.edge && tipT < 0.2) say('再過去就出竹塘了，風把你吹回來', 2);
      // 高度尺：天上、地上各佔一半
      const k = y < 205 ? clamp(y / 205, 0, 1) / 2 : 0.5 + clamp((y - 205) / 280, 0, 1) / 2;
      marker.style.transform = `translateY(${(1 - k) * 210}px)`;
      if (f++ % 4 === 0) {
        alt.textContent = Math.round(y); spd.textContent = Math.round(p.speed * 1.8); bar.style.transform = `scaleX(${clamp(p.speed / 118, 0, 1)})`;
        document.body.dataset.gear = p.boost > 0.3 ? 'boost' : p.slow > 0.4 ? 'slow' : 'cruise';
        drawMap(p);
        const n = where(p.pos); if (n !== here) { here = n; if (n) place.textContent = n; place.classList.toggle('on', !!n); }
      }
    },
  };
}

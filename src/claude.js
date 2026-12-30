// 主角：橘色方塊身體、棕色帽簷花盆、頭上的星芒花、> < 眼睛
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rbox } from './kit.js';

const ORANGE = '#f26e26', BROWN = '#96695a', DARK = '#5b3a31', EYE = '#2a201d';

// 星芒花：12 根長短不一的圓頭花瓣
function flowerGeometry() {
  const parts = [], len = [1.0, 0.94, 1.0, 0.92, 1.02, 0.95, 0.9, 1.0, 0.93, 1.03, 0.95, 0.98];
  for (let i = 0; i < 12; i++) {
    const L = 0.98 * len[i], w0 = 0.058, w1 = 0.1, s = new THREE.Shape();
    s.moveTo(-w0, 0); s.lineTo(-w1, L - w1);
    s.absarc(0, L - w1, w1, Math.PI, 0, true);
    s.lineTo(w0, 0); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.13, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.035, bevelSegments: 2, curveSegments: 8 });
    g.translate(0, 0, -0.065);
    g.rotateZ((i / 12) * Math.PI * 2 + 0.06 * Math.sin(i * 2.4));
    parts.push(g);
  }
  const hub = new THREE.CylinderGeometry(0.27, 0.27, 0.2, 20); hub.rotateX(Math.PI / 2);
  parts.push(hub.toNonIndexed());
  return mergeGeometries(parts.map((g) => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }));
}

export function makeClaude() {
  const root = new THREE.Group();      // 位置與飛行方向
  const body = new THREE.Group();      // 額外的傾斜、擠壓
  root.add(body);
  const rimmed = (color, rough, emi = 0, shade = false) => {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0 });
    m.emissive.set(color); m.emissiveIntensity = emi;
    m.customProgramCacheKey = () => 'claude' + shade;
    m.onBeforeCompile = (s) => {
      if (shade) { // 帽簷下與底部的接觸陰影
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vL = position;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= mix(vec3(.62,.46,.42), vec3(1.), smoothstep(1.2,.62,vL.y)) * mix(vec3(.80,.70,.68), vec3(1.), smoothstep(-1.25,-.1,vL.y));');
      }
      s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>',
        `float rim = pow(1.-saturate(dot(normal, normalize(vViewPosition))), 3.);
         outgoingLight += diffuseColor.rgb*rim*.35 + vec3(1.,.72,.45)*rim*.07;
         #include <opaque_fragment>`);
    };
    return m;
  };
  const orange = rimmed(ORANGE, 0.55, 0.02), shell = rimmed(ORANGE, 0.55, 0.02, true), brown = rimmed(BROWN, 0.72, 0.03), dark = rimmed(DARK, 0.9), eye = rimmed(EYE, 0.45);
  const petal = rimmed(ORANGE, 0.5, 0.12);
  const add = (geo, m, p, parent = body) => { const q = new THREE.Mesh(geo, m); q.position.set(...p); q.castShadow = true; q.receiveShadow = true; parent.add(q); return q; };

  // 面向 -Z
  add(rbox(3.3, 2.35, 2.5, 0.14, 3), shell, [0, 0, 0]);
  add(rbox(4.2, 0.36, 3.4, 0.07, 2), brown, [0, 1.33, 0]);
  // 花盆：四面牆圍成的方盆
  const H = 0.92, W = 2.15, D = 1.75, T = 0.2, y = 1.5 + H / 2;
  add(rbox(W, H, T, 0.05), brown, [0, y, -D / 2 + T / 2]);
  add(rbox(W, H, T, 0.05), brown, [0, y, D / 2 - T / 2]);
  add(rbox(T, H, D, 0.05), brown, [-W / 2 + T / 2, y, 0]);
  add(rbox(T, H, D, 0.05), brown, [W / 2 - T / 2, y, 0]);
  add(new THREE.BoxGeometry(W - T * 2, 0.1, D - T * 2), dark, [0, 2.02, 0]);
  // 花莖與花
  add(rbox(0.24, 1.35, 0.2, 0.08), petal, [0, 2.6, 0]);
  const flower = add(flowerGeometry(), petal, [0, 3.62, 0]);
  flower.scale.setScalar(1.28);

  // 眼睛 > <（從正面看：左眼 >、右眼 <）
  const bar = rbox(0.64, 0.15, 0.14, 0.05);
  for (const s of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(s * 1.02, 0.52, -1.29); body.add(e);
    for (const k of [-1, 1]) {
      const b = add(bar, eye, [s * 0.02, k * 0.145, 0], e);
      b.rotation.z = -s * k * -0.46;
    }
  }
  // 手
  const arms = [-1, 1].map((s) => {
    const g = new THREE.Group(); g.position.set(s * 1.6, 0.12, 0); body.add(g);
    add(rbox(0.92, 0.88, 0.95, 0.1, 2), orange, [s * 0.44, 0, 0], g);
    return g;
  });
  // 腳：前後各四隻
  const legs = [];
  for (const z of [-0.88, 0.88]) for (const x of [-1.32, -0.62, 0.62, 1.32]) {
    const g = new THREE.Group(); g.position.set(x, -1.05, z); body.add(g);
    add(rbox(0.5, 0.82, 0.5, 0.07), orange, [0, -0.38, 0], g);
    legs.push(g);
  }

  const st = { spin: 0, squash: 0 };
  return {
    root, body, flower,
    armTips: [new THREE.Vector3(-2.5, 0.1, 0.4), new THREE.Vector3(2.5, 0.1, 0.4)],
    bump() { st.squash = 1; },
    // s: { t, dt, speed, boost(0~1), slow(0~1), yawVel, pitchVel }
    update(s) {
      st.spin += s.dt * (1.6 + s.speed * 0.13 + s.boost * 9);
      flower.rotation.z = -st.spin;
      flower.position.y = 3.62 + Math.sin(s.t * 2.1) * 0.03;
      st.squash *= Math.exp(-6 * s.dt);
      const wob = st.squash * Math.sin(st.squash * 16) * 0.22;
      body.scale.set(1 + wob, 1 - wob, 1 + wob);
      body.rotation.x = -0.16 - s.boost * 0.62 + s.slow * 0.24 + s.pitchVel * 0.12;
      body.position.y = Math.sin(s.t * 2.4) * 0.16 * (1 - s.boost);
      const flap = Math.sin(s.t * (5 + s.boost * 8)) * (0.24 - s.boost * 0.12);
      arms.forEach((a, i) => {
        const k = i ? 1 : -1;
        a.rotation.z = k * (flap + 0.18 * s.slow) + s.yawVel * 0.18;
        a.rotation.y = -k * s.boost * 0.7;
      });
      legs.forEach((l, i) => {
        l.rotation.x = (0.35 + s.boost * 0.55) * (1 - s.slow * 0.7) + Math.sin(s.t * (6 + s.boost * 10) + i * 1.7) * 0.16;
        l.rotation.z = s.yawVel * 0.12;
      });
      petal.emissiveIntensity = 0.05 + s.boost * 0.2;
    },
  };
}

// 稻浪：跟著鏡頭走的作物，種類和顏色跟地面的田地用同一套規則；低空飛過會被風壓開
import * as THREE from 'three';
import * as L from './layout.js';
import { X0, Z0, NX, NZ, CELL } from './world.js';
import { FIELD } from './ground.js';
import { CROP, U } from './shaders.js';

const N = 168, SP = 0.98; // 每邊幾叢、間距
export function makeCrops(player) {
  const pos = [], tip = [], idx = [];
  for (let b = 0; b < 4; b++) { // 四片葉子
    const a = b * 1.57 + 0.4, c = Math.cos(a), s = Math.sin(a), v = pos.length / 3;
    for (const [t, w] of [[0, 0.16], [0.55, 0.13], [1, 0.015]]) for (const e of [-1, 1]) { const o = 0.12 + t * t * 0.42; pos.push(c * o - s * w * e, t, s * o + c * w * e); tip.push(t); }
    idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2, v + 2, v + 3, v + 4, v + 3, v + 5, v + 4);
  }
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => +(i % 3 === 1)), 3));
  g.setAttribute('tip', new THREE.Float32BufferAttribute(tip, 1)); g.setIndex(idx); g.instanceCount = N * N;
  const u = { uCam: { value: new THREE.Vector2() }, uPl: { value: new THREE.Vector4() } };
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute float tip; varying vec3 vCr; uniform float uTime; uniform vec2 uCam; uniform vec4 uPl; uniform sampler2D uMap;
      ${FIELD}
      ${CROP}`)
      .replace('#include <begin_vertex>', /* glsl */`
      float gi = float(gl_InstanceID); vec2 lat = floor(uCam/${SP}) + vec2(mod(gi, ${N}.), floor(gi/${N}.)) - ${N / 2}.;
      vec4 jr = rnd4(lat); vec2 w = (lat + (jr.xy-.5)*.8)*${SP}; float D = length(w - uCam);
      Fld f = fieldAt(w); vec3 mk = maskAt(w);
      vec2 mu = (w - vec2(${X0.toFixed(1)},${Z0.toFixed(1)}) + ${(CELL / 2).toFixed(1)}) / vec2(${((NX + 1) * CELL).toFixed(1)},${((NZ + 1) * CELL).toFixed(1)});
      float gy = texture2D(uMap, clamp(mu, 0., 1.)).r;
      float ty = f.type, hgt = ty<.5 ? .42 : ty<1.5 ? 1.0 : ty<2.5 ? 1.75 : ty<3.5 ? 1.8 : ty<4.5 ? .75 : ty<5.5 ? 0. : ty<6.5 ? 1.15 : 4.4;
      if(ty>3.5 && ty<4.5 && abs(fract(f.uv.x/3.)-.5)<.24) hgt = 0.;
      if(ty<.5 && (abs(fract(f.uv.x/1.5)-.5)<.22)) hgt = 0.;
      if(ty>6.5 && abs(fract(f.uv.x/2.4)-.5)<.2) hgt = 0.;
      vec2 ed = min(f.uv, f.sz - f.uv); if(min(ed.x,ed.y)<.8 || f.reg<4.4) hgt = 0.;
      if(max(mk.r, mk.b)>.05 || mk.g>.30 || gy<14.2 || gy>17.6) hgt = 0.;
      hgt *= smoothstep(${(N * SP * 0.5).toFixed(1)}, ${(N * SP * 0.36).toFixed(1)}, D) * (.8+.4*jr.z);
      vec3 cr = ty>3.5&&ty<4.5 ? mix(${'vec3(.09,.29,.05)'},vec3(.24,.43,.07),step(.5,f.r.x)) : cropBase(ty, f.r);
      if(ty<.5) cr = vec3(.29,.52,.08);
      vec3 stem = ty>5.5&&ty<6.5 ? vec3(.15,.34,.05) : cr*.55;
      vCr = mix(stem, cr*(1.05+.3*jr.w), smoothstep(.1,.95,tip)) * (.45+.65*tip);
      float an = jr.w*6.283, ca = cos(an), sa = sin(an);
      vec3 transformed = vec3(position.x*ca-position.z*sa, 0., position.x*sa+position.z*ca) * (.75+.45*hgt); transformed *= step(.05,hgt);
      transformed.y = position.y*hgt - .05;
      float gust = sin(w.x*.055+w.y*.038-uTime*1.5)*.5+.5; vec2 bend = vec2(.42,-.26)*(gust*gust*.8+.12*sin(uTime*4.+jr.x*9.));
      vec2 aw = w - uPl.xy; float ad = length(aw), pr = smoothstep(17.,2.,ad)*smoothstep(17.,2.5,uPl.z-gy)*uPl.w; bend += aw/max(ad,.1)*pr*1.5;
      transformed.xz += bend*hgt*tip*tip*.62; transformed.y -= dot(bend,bend)*hgt*tip*.16;
      transformed += vec3(w.x, gy, w.y);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCr;').replace('#include <color_fragment>', 'diffuseColor.rgb = clamp(vCr, 0., 1.);')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); vec3 nonPerturbedNormal = normal;');
  };
  const q = new THREE.Mesh(g, m); q.frustumCulled = false; q.receiveShadow = true;
  return {
    mesh: q,
    update(cam) {
      q.visible = cam.y > 4 && cam.y < 95;
      u.uCam.value.set(cam.x, cam.z); u.uPl.value.set(player.pos.x, player.pos.z, player.pos.y, 0.35 + 0.65 * Math.min(1, player.speed / 80));
    },
  };
}

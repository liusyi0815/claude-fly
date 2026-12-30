import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as L from './layout.js';
import { clamp, lerp, ss } from './noise.js';
import { generate, grid, H, NX, NY, NZ, Y0, CELL, SUN, heightAt, density, lookup } from './world.js';
import { rndTex, maskTex } from './ground.js';
import { makeCrops } from './crops.js';
import { U, makeNoiseTexture, terrainMaterial, makeSky, makeSea } from './shaders.js';
import { buildProps } from './props.js';
import { makeClaude } from './claude.js';
import { makeInput, Player, ChaseCam } from './player.js';
import { makeFx } from './fx.js';
import { makeHud } from './hud.js';
import { makeTouch, isTouch } from './touch.js';

const $ = (id) => document.getElementById(id), body = document.body;
const debug = location.hash.includes('debug');

// 地圖外圍：平原、堤防和濁水溪一路延伸到地平線，西邊接海
function outerLand(material) {
  const ax = []; for (let v = 0; v < 6400; v += v < 780 ? 12 : v < 1100 ? 11 : v < 1700 ? 30 : v < 3000 ? 90 : 420) ax.push(v);
  const c = [...ax.slice(1).reverse().map((v) => -v), ...ax], n = c.length, pos = [], idx = [];
  for (const z of c) for (const x of c) pos.push(x, heightAt(x, z) - 0.3, z);
  for (let k = 0; k < n - 1; k++) for (let i = 0; i < n - 1; i++) {
    if (Math.max(Math.abs(c[i]), Math.abs(c[i + 1])) < 791 && Math.max(Math.abs(c[k]), Math.abs(c[k + 1])) < 791) continue;
    const a = k * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('bake', new THREE.BufferAttribute(new Float32Array(n * n * 2).fill(1), 2)); g.setIndex(idx); g.computeVertexNormals();
  const q = new THREE.Mesh(g, material); q.receiveShadow = true; q.frustumCulled = false; return q;
}

async function boot() {
  const progress = (p, s) => { $('load-bar').style.transform = `scaleX(${p})`; $('load-txt').textContent = s; };
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false }); }
  catch { $('load-txt').textContent = '這個瀏覽器沒有開啟 WebGL 2，請改用新版 Chrome 或 Edge，並開啟硬體加速。'; return; }
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  $('stage').appendChild(renderer.domElement);

  const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#ffffff', 1, 2);
  const cam = new THREE.PerspectiveCamera(60, 1, 0.5, 6500);
  const sun = new THREE.DirectionalLight('#ffe3bb', 4.3); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.9; sun.shadow.radius = 2.2;
  Object.assign(sun.shadow.camera, { left: -190, right: 190, top: 190, bottom: -190, near: 10, far: 900 });
  scene.add(sun, sun.target);

  U.uNoise.value = makeNoiseTexture(); U.uRnd.value = rndTex();
  progress(0.01, '攤開竹塘的地圖'); await new Promise((r) => setTimeout(r)); U.uMask.value = maskTex(renderer.capabilities.maxTextureSize);
  const terrain = terrainMaterial(), chunks = [];
  await generate(progress, (m) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3));
    g.setAttribute('bake', new THREE.BufferAttribute(m.bake, 2)); g.setIndex(new THREE.BufferAttribute(m.idx, 1)); g.computeBoundingSphere();
    const q = new THREE.Mesh(g, terrain); q.castShadow = q.receiveShadow = true; scene.add(q); chunks.push(q);
  });
  { // R 地表高、G 水面處的密度
    const n = (NX + 1) * (NZ + 1), d = new Uint16Array(n * 4), h = THREE.DataUtils.toHalfFloat, PY = NY + 1;
    const js = Math.round((L.SEA - Y0) / CELL);
    for (let i = 0; i < n; i++) {
      d[i * 4] = h(H[i]); d[i * 4 + 1] = h(clamp(grid[i * PY + js] / 64, -60, 60)); d[i * 4 + 3] = h(1);
    }
    const t = new THREE.DataTexture(d, NX + 1, NZ + 1, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; U.uMap.value = t;
  }
  const sky = makeSky(), sea = makeSea(), outer = outerLand(terrain); scene.add(sky, sea, outer);
  const props = await buildProps(scene, progress);
  const claude = makeClaude(); scene.add(claude.root);
  const input = makeInput(), player = new Player(claude), chase = new ChaseCam(cam, player), fx = makeFx(scene, player), hud = makeHud(props.placed.temples), crops = makeCrops(player); scene.add(crops.mesh); makeTouch(input);

  /* ---------- 後製與畫質自動調整 ---------- */
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt), bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.3, 0.55, 1.0);
  composer.addPass(new RenderPass(scene, cam)); composer.addPass(bloom); composer.addPass(new OutputPass());
  const levels = [1.5, 1.25, 1, 0.8, 0.62].filter((v, i) => i > 1 || v <= (devicePixelRatio || 1) + 0.01);
  let lv = 0;
  const resize = () => {
    const w = Math.max(2, innerWidth), h = Math.max(2, innerHeight), pr = levels[lv];
    renderer.setPixelRatio(pr); renderer.setSize(w, h); composer.setPixelRatio(pr); composer.setSize(w, h); bloom.setSize((w * pr) / 2, (h * pr) / 2);
    cam.aspect = w / h; cam.updateProjectionMatrix();
  };
  addEventListener('resize', resize); resize();
  let acc = 0, cnt = 0, cool = 0;
  const adapt = (ms) => {
    if (ms > 250) return; acc += ms; if (++cnt < 45) return;
    const m = acc / cnt; acc = cnt = 0; if (cool-- > 0) return;
    if (m > 23 && lv < levels.length - 1) { lv++; cool = 2; resize(); }
  };

  /* ---------- 狀態：標題 → 飛行 ⇄ 暫停、看地圖 ---------- */
  let state = 'title', T = 0, intro = 0, first = true, locked = false;
  const tPos = new THREE.Vector3(), tLook = new THREE.Vector3(), v = new THREE.Vector3(), m4 = new THREE.Matrix4(), qa = new THREE.Quaternion();
  const setState = (s) => { state = s; body.dataset.state = s; input.on = s === 'play'; input.clear(); };
  // 看地圖時多鎖 Esc，這樣按 Esc 只會關地圖，不會連全螢幕一起退出
  const lockKeys = async (esc = false) => { if (!navigator.keyboard?.lock) return; try { await navigator.keyboard.lock([...(esc ? ['Escape'] : []), 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']); locked = true; } catch { /* 不支援就算了，還有 C 鍵 */ } };
  const canFull = !!document.fullscreenEnabled; // 例如被嵌在 iframe 裡時就沒有全螢幕
  body.dataset.full = canFull ? 'yes' : 'no';
  const start = (full) => {
    // 不等全螢幕回應就起飛：有些環境根本不會回應請求
    if (full && canFull && !document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {});
    const fresh = first; document.activeElement?.blur?.(); setState('play');
    setTimeout(() => { if (state === 'play' && !locked && !isTouch()) hud.say('減速請按 C，Ctrl+W 會關掉分頁', 6); else if (state === 'play' && isTouch() && fresh) hud.say('搖桿往上推，就會往上飛', 5); }, 1500);
    if (first) { first = false; setTimeout(() => state === 'play' && hud.say(isTouch() ? '點左上角的小地圖，可以看大地圖' : '按左上角的小地圖，或按 M，可以看大地圖', 6), 9000); }
  };
  const openMap = () => { if (state !== 'play' || intro < 1) return; setState('map'); hud.openMap(player); if (document.fullscreenElement) lockKeys(true); $('bm-close').focus({ preventScroll: true }); };
  const closeMap = () => { if (state !== 'map') return; document.activeElement?.blur?.(); setState('play'); if (document.fullscreenElement) lockKeys(); };
  $('map-btn').onclick = openMap; $('bm-close').onclick = closeMap; $('bigmap').onclick = (e) => { if (e.target.id === 'bigmap') closeMap(); };
  addEventListener('resize', () => { if (state === 'map') hud.openMap(player); });
  $('pause-btn').onclick = () => { if (state === 'play') setState('pause'); };
  $('go-full').onclick = () => start(true); $('go-win').onclick = () => start(false);
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && (state === 'play' || state === 'map')) { e.preventDefault(); if (state === 'map') closeMap(); else openMap(); }
    else if (e.code === 'Escape' && state === 'map') { e.preventDefault(); closeMap(); }
    else if (e.code === 'Escape' && state === 'play') setState('pause');
    else if (state !== 'map' && (e.code === 'Enter' || e.code === 'Space') && state !== 'play' && state !== 'load' && e.target.tagName !== 'BUTTON') { e.preventDefault(); start(false); }
  });
  document.addEventListener('fullscreenchange', () => { if (document.fullscreenElement) lockKeys(); else { locked = false; if (state === 'play' || state === 'map') setState('pause'); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play' && !debug) setState('pause'); });
  // 視窗模式下 Ctrl+W 會關分頁，瀏覽器不讓網頁攔截，只能先跳確認
  addEventListener('beforeunload', (e) => { if (state === 'play' && input.ctrl) { e.preventDefault(); e.returnValue = ''; } });

  const ease = (x) => x * x * (3 - 2 * x);
  const update = (dt) => {
    T += dt; U.uTime.value = T;
    if (state === 'play') { intro = Math.min(1, intro + dt / 1.5); const go = ss(0.35, 1, intro); if (go > 0) player.step(dt * go, input); }
    const still = state === 'pause' || state === 'map'; if (!still) player.apply(T, dt);
    if (intro < 1) { // 標題畫面：角色面向鏡頭，開始後轉身起飛
      const e = ease(intro); claude.root.rotation.y = player.yaw + (Math.PI - 0.42) * (1 - e) + Math.sin(T * 0.6) * 0.12 * (1 - e);
      chase.update(dt, T, input); player.forward(v, player.yaw, 0);
      const wide = clamp((innerWidth / innerHeight - 0.8) / 0.9, 0, 1);
      tPos.copy(player.pos).addScaledVector(v, -13.5); tPos.y += 1.2;
      const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
      tLook.copy(player.pos).addScaledVector(v, 6); tLook.y += 1.7 - 1.6 * (1 - wide); tLook.x -= rx * 4.6 * wide * 1.2; tLook.z -= rz * 4.6 * wide * 1.2;
      m4.lookAt(tPos, tLook, cam.up); qa.setFromRotationMatrix(m4);
      cam.position.lerp(tPos, 1 - e); cam.quaternion.slerp(qa, 1 - e);
    } else if (state === 'play') chase.update(dt, T, input);
    if (!still) { fx.update(dt, cam); hud.update(dt, T, player); }
    props.update(T, dt, cam.position); crops.update(cam.position);

    // 陰影跟著角色走，對齊貼圖格避免閃爍
    const st = 380 / 2048; v.copy(player.pos).addScaledVector(player.fwd, 70 * intro);
    sun.target.position.set(Math.round(v.x / st) * st, Math.round(v.y / st) * st, Math.round(v.z / st) * st);
    sun.position.set(...SUN).multiplyScalar(430).add(sun.target.position);
    U.uPx.value = (renderer.domElement.height / 2) / Math.tan((cam.fov * Math.PI) / 360);
  };
  const draw = () => composer.render();

  progress(0.97, '調亮陽光');
  await renderer.compileAsync(scene, cam).catch(() => {});
  update(0.016); draw(); progress(1, '準備起飛');
  setState('title');
  let last = performance.now();
  const loop = (now) => { requestAnimationFrame(loop); const ms = now - last; last = now; if (document.hidden) return; update(Math.min(ms / 1000, 0.05)); draw(); if (state === 'play') adapt(ms); };
  if (debug) {
    window.__fly = {
      player, input, cam, crops, outer, U, density, lookup, H, L, renderer, scene, chunks, props, update, draw, setState, THREE, chase, hud, get lv() { return lv; }, set lv(n) { lv = n; resize(); },
      // 測試用：瞬移並靜止取景
      view(x, y, z, yaw = 0, pitch = 0, n = 1) { first = false; if (state !== 'play') setState('play'); intro = 1; player.pos.set(x, y, z); player.yaw = chase.yaw = yaw; player.pitch = chase.pitch = pitch; chase.clear = 1; for (let i = 0; i < n; i++) update(1 / 60); draw(); },
      run(keys, sec) { for (const k of keys) dispatchEvent(new KeyboardEvent('keydown', { code: k, shiftKey: k.startsWith('Shift'), ctrlKey: k.startsWith('Control') })); for (let i = 0; i < sec * 60; i++) update(1 / 60); for (const k of keys) dispatchEvent(new KeyboardEvent('keyup', { code: k })); draw(); return { p: player.pos.toArray().map((q) => +q.toFixed(1)), v: +player.speed.toFixed(1), pitch: +player.pitch.toFixed(2), yaw: +player.yaw.toFixed(2) }; },
    };
    if (location.hash.includes('manual')) return;
  }
  requestAnimationFrame(loop);
}
boot().catch((e) => { console.error(e); $('load-txt').textContent = '載入失敗：' + e.message; });

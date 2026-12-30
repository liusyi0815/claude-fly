// 飛行與鏡頭。要調手感就改 TUNE
import * as THREE from 'three';
import * as L from './layout.js';
import { clamp, lerp, ss } from './noise.js';
import { density, gradient, lookup, H } from './world.js';

export const TUNE = {
  slow: 13, cruise: 44, boost: 118,          // 三段速度
  accelUp: 1.7, accelDown: 2.2,              // 加減速反應
  yaw: 1.35, yawSlow: 1.75, yawBoost: 1.0,   // 轉向速度（弧度/秒）
  maxPitch: 1.28, pitchRate: 1.45, level: 0.95, // 俯仰上限、反應、放開後自動回正
  radius: 3.1,
};
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));

/* ---------- 輸入 ---------- */
export function makeInput() {
  const k = new Set(), tk = new Set(), map = {
    KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
    ShiftLeft: 'boost', ShiftRight: 'boost', ControlLeft: 'slow', ControlRight: 'slow', KeyC: 'slow',
  };
  const input = { on: false, ctrl: false, look: { x: 0, y: 0, active: false, t: 0 }, stick: { x: 0, y: 0 }, onPress: null, onClear: null,
    has: (n) => k.has(n) || tk.has(n), hold: (n, on) => { if (on) tk.add(n); else tk.delete(n); }, // hold 給觸控按鈕用
    clear() { k.clear(); tk.clear(); input.onClear?.(); } };
  let lookId = null, lx = 0, ly = 0;
  addEventListener('keydown', (e) => {
    input.ctrl = e.ctrlKey;
    const a = map[e.code];
    if (!input.on) return;
    if (a) { k.add(a); e.preventDefault(); if (!e.repeat) input.onPress?.(a); }
    else if (e.ctrlKey || e.code === 'Tab' || e.code === 'Space') e.preventDefault(); // 按住 Ctrl 時別觸發瀏覽器快捷鍵
  }, { capture: true });
  addEventListener('keyup', (e) => {
    input.ctrl = e.ctrlKey;
    const a = map[e.code]; if (a) k.delete(a);
    if (!e.shiftKey) k.delete('boost');
  }, { capture: true });
  const endLook = () => { lookId = null; input.look.active = false; };
  addEventListener('blur', () => { input.clear(); input.ctrl = false; endLook(); });
  // 拖曳滑鼠或手指環視；認手指編號，才不會和搖桿、按鈕互相打斷
  addEventListener('pointerdown', (e) => { if (input.on && e.target.tagName === 'CANVAS' && (lookId === null || e.pointerType === 'mouse')) { lookId = e.pointerId; lx = e.clientX; ly = e.clientY; input.look.active = true; } });
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, (e) => { if (e.pointerId === lookId) endLook(); });
  addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookId) return;
    const touch = e.pointerType === 'touch', mx = touch ? e.clientX - lx : e.movementX, my = touch ? e.clientY - ly : e.movementY; lx = e.clientX; ly = e.clientY;
    input.look.x -= mx * 0.0055; input.look.y = clamp(input.look.y - my * 0.004, -1.1, 1.1); input.look.t = 0;
  });
  addEventListener('contextmenu', (e) => input.on && e.preventDefault());
  return input;
}

/* ---------- 飛行 ---------- */
const g = new THREE.Vector3(), n = new THREE.Vector3(), f2 = new THREE.Vector3();
export class Player {
  constructor(claude) {
    this.claude = claude;
    this.pos = new THREE.Vector3(L.START.x, L.START.y, L.START.z);
    this.yaw = L.START.yaw; this.pitch = 0; this.roll = 0;
    this.yawVel = 0; this.pitchVel = 0; this.speed = TUNE.cruise;
    this.boost = 0; this.slow = 0; this.fwd = new THREE.Vector3(0, 0, -1);
    this.wall = 0; this.splash = 0; this.edge = false; this.hit = null; this.bumpCd = 0;
  }
  forward(out, yaw = this.yaw, pitch = this.pitch) {
    const c = Math.cos(pitch); return out.set(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
  }
  step(dt, input) {
    const s = input.stick, ix = clamp(input.has('left') - input.has('right') - (s?.x || 0), -1, 1), iy = clamp(input.has('up') - input.has('down') + (s?.y || 0), -1, 1);
    const wantB = input.has('boost'), wantS = input.has('slow');
    const target = wantB && !wantS ? TUNE.boost : wantS && !wantB ? TUNE.slow : TUNE.cruise;
    this.speed = damp(this.speed, target, target > this.speed ? TUNE.accelUp : TUNE.accelDown, dt);
    this.boost = ss(TUNE.cruise + 8, TUNE.boost - 10, this.speed); this.slow = ss(TUNE.cruise - 6, TUNE.slow + 6, this.speed);

    let rate = lerp(lerp(TUNE.yaw, TUNE.yawBoost, this.boost), TUNE.yawSlow, this.slow);
    let yawT = ix * rate;
    // 俯仰：按住往上/下，放開慢慢回正
    let pT = iy ? clamp((iy * TUNE.maxPitch - this.pitch) * 2.4, -TUNE.pitchRate, TUNE.pitchRate) : clamp(-this.pitch * 1.8, -TUNE.level, TUNE.level);

    // 鄉界外：風把你慢慢吹回來（邊界是圓角方形）
    const r = Math.pow(Math.abs(this.pos.x) ** 8 + Math.abs(this.pos.z) ** 8, 1 / 8), out = ss(L.LIMIT - 60, L.LIMIT + 60, r);
    this.edge = out > 0.1;
    if (out > 0) {
      const home = Math.atan2(this.pos.x, this.pos.z), d = Math.atan2(Math.sin(home - this.yaw), Math.cos(home - this.yaw));
      yawT = lerp(yawT, clamp(d * 1.5, -1.6, 1.6), out);
    }
    const top = ss(L.CEILING - 60, L.CEILING, this.pos.y);
    if (top > 0 && this.pitch > -0.1) pT = lerp(pT, -this.pitch * 3 - 0.3, top);

    this.yawVel = damp(this.yawVel, yawT, 5, dt); this.pitchVel = damp(this.pitchVel, pT, 6, dt);
    this.yaw += this.yawVel * dt; this.pitch = clamp(this.pitch + this.pitchVel * dt, -TUNE.maxPitch, TUNE.maxPitch);
    this.roll = damp(this.roll, this.yawVel * 0.52, 5, dt);

    this.forward(this.fwd);
    const steps = Math.max(1, Math.ceil((this.speed * dt) / 2)); this.hit = null;
    for (let i = 0; i < steps; i++) { this.pos.addScaledVector(this.fwd, (this.speed * dt) / steps); this.collide(dt / steps); }
    this.bumpCd -= dt; this.wall = Math.max(0, this.wall - dt * 3);

    // 水面
    this.splash = 0;
    if (this.pos.y > -12 && this.pos.y < 9 && density(this.pos.x, 0, this.pos.z) < 0 && this.overSea()) {
      if (this.pos.y < 2.6) { this.pos.y = damp(this.pos.y, 2.6, 14, dt); if (this.pitch < 0) this.pitch = damp(this.pitch, 0.04, 7, dt); }
      this.splash = ss(9, 3, this.pos.y);
    }
  }
  overSea() { return lookup(H, this.pos.x, this.pos.z) < 1; } // 在濁水溪的水面上
  collide(dt) {
    const p = this.pos, d0 = density(p.x, p.y, p.z);
    if (d0 < -24) return;
    gradient(p.x, p.y, p.z, 3, g);
    const m = g.length() || 1, dist = -d0 / clamp(m, 0.35, lerp(5, 1.2, clamp((-d0 - 4) / 7, 0, 1))); // 到表面的近似距離；崖邊梯度會偏大，離得遠時設上限
    n.copy(g).multiplyScalar(-1 / m).normalize();
    const R = TUNE.radius, into = -this.fwd.dot(n);
    // 快撞到時先輕輕把方向帶開
    const soft = R + 3 + this.speed * 0.07;
    if (dist < soft && into > 0) {
      const w = 1 - clamp((dist - R) / (soft - R), 0, 1);
      f2.copy(this.fwd).addScaledVector(n, into * 1.04);
      if (f2.lengthSq() < 0.02) f2.set(-this.fwd.z, 0.25, this.fwd.x);
      f2.normalize();
      const ty = Math.atan2(-f2.x, -f2.z), tp = Math.asin(clamp(f2.y, -1, 1)), k = 1 - Math.exp(-(1 + w * w * 13) * dt);
      if (Math.hypot(f2.x, f2.z) > 0.08) this.yaw += Math.atan2(Math.sin(ty - this.yaw), Math.cos(ty - this.yaw)) * k;
      this.pitch = clamp(lerp(this.pitch, tp, k), -TUNE.maxPitch, TUNE.maxPitch); this.forward(this.fwd);
    }
    if (dist < R) {
      p.addScaledVector(n, Math.min(R - dist, 6));
      if (into > 0.45 && this.bumpCd <= 0) {
        this.bumpCd = 0.5; this.wall = 1; this.speed *= 1 - 0.55 * into; this.claude.bump();
        this.hit = p.clone().addScaledVector(n, -R);
      }
    }
  }
  apply(t, dt) {
    const c = this.claude;
    c.root.position.copy(this.pos); c.root.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    c.update({ t, dt, speed: this.speed, boost: this.boost, slow: this.slow, yawVel: this.yawVel, pitchVel: this.pitchVel });
  }
}

/* ---------- 跟隨鏡頭 ---------- */
const a = new THREE.Vector3(), b = new THREE.Vector3(), look = new THREE.Vector3();
export class ChaseCam {
  constructor(cam, player) { this.cam = cam; this.p = player; this.yaw = player.yaw; this.pitch = player.pitch; this.dist = 17; this.clear = 1; this.fov = 60; this.shake = 0; }
  update(dt, t, input) {
    const p = this.p, o = input.look;
    o.t += dt;
    if (!o.active && o.t > 0.6) { const k = Math.exp(-3.2 * dt); o.x = Math.atan2(Math.sin(o.x), Math.cos(o.x)) * k; o.y *= k; }
    this.yaw = damp(this.yaw, p.yaw, 4.6, dt); this.pitch = damp(this.pitch, p.pitch, 3.8, dt);
    const tall = clamp((1 - this.cam.aspect) / 0.5, 0, 1); // 手機直拿：畫面窄，鏡頭拉遠、視角放大
    this.dist = damp(this.dist, (17 + p.boost * 4.5 - p.slow * 3) * (1 + tall * 0.55), 3, dt);
    const yaw = this.yaw + o.x, pit = clamp(this.pitch * 0.82 - 0.17 + o.y, -1.45, 1.4);
    p.forward(a, yaw, pit);
    look.copy(p.pos); look.y += 2.6;
    // 鏡頭不穿牆
    let ok = 1;
    for (let i = 1; i <= 10; i++) {
      const d = (this.dist * i) / 10; b.copy(look).addScaledVector(a, -d);
      if (density(b.x, b.y, b.z) > -1.1) { ok = Math.max(0.2, (i - 1.2) / 10); break; }
    }
    this.clear = ok < this.clear ? damp(this.clear, ok, 16, dt) : damp(this.clear, ok, 2.2, dt);
    this.cam.position.copy(look).addScaledVector(a, -this.dist * this.clear);
    if (p.pos.y > -4 && p.overSea()) this.cam.position.y = Math.max(this.cam.position.y, 1.4);
    this.shake = Math.max(p.wall * 0.5, p.boost * 0.05);
    this.cam.position.x += Math.sin(t * 51) * this.shake; this.cam.position.y += Math.sin(t * 43 + 1) * this.shake;
    // 視線略為超前，讓角色落在畫面中下方
    p.forward(b, yaw, pit); look.addScaledVector(b, 26);
    this.cam.up.set(0, 1, 0); this.cam.lookAt(look);
    this.cam.rotateZ(p.roll * 0.16);
    const fov = 60 + tall * 12 + p.boost * 19 - p.slow * 5;
    this.fov = damp(this.fov, fov, 3.5, dt);
    if (Math.abs(this.cam.fov - this.fov) > 0.01) { this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); }
  }
}

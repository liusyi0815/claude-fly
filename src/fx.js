// 特效：手臂拖尾、速度線、火花粒子、環境微粒
import * as THREE from 'three';
import { LIB, U } from './shaders.js';
import { clamp } from './noise.js';

const v = new THREE.Vector3(), w = new THREE.Vector3(), s = new THREE.Vector3();

class Trail {
  constructor(scene, n = 46) {
    this.n = n; this.pts = []; this.a = new Float32Array(n);
    const g = (this.g = new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    g.setAttribute('al', new THREE.BufferAttribute(new Float32Array(n * 2), 1));
    const idx = []; for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'attribute float al; varying float vA; void main(){ vA=al; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying float vA; void main(){ gl_FragColor=vec4(mix(vec3(1.5,.62,.22),vec3(1.45,1.3,1.1),vA),vA*.62); }',
    });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8; scene.add(this.mesh); this.t = 0;
  }
  update(p, k, cam, dt) {
    this.t += dt;
    if (!this.pts.length || this.t > 0.016) { this.t = 0; this.pts.unshift({ p: p.clone(), k }); if (this.pts.length > this.n) this.pts.pop(); }
    this.pts[0].p.copy(p); this.pts[0].k = k;
    const P = this.g.attributes.position, A = this.g.attributes.al;
    for (let i = 0; i < this.n; i++) {
      const q = this.pts[Math.min(i, this.pts.length - 1)], r = this.pts[Math.min(i + 1, this.pts.length - 1)], f = 1 - i / (this.n - 1);
      v.subVectors(q.p, r.p); if (v.lengthSq() < 1e-6) v.set(0, 0, 1);
      w.subVectors(cam.position, q.p); s.crossVectors(v, w).normalize().multiplyScalar((0.05 + 0.12 * f) * q.k + 0.004);
      P.setXYZ(i * 2, q.p.x + s.x, q.p.y + s.y, q.p.z + s.z); P.setXYZ(i * 2 + 1, q.p.x - s.x, q.p.y - s.y, q.p.z - s.z);
      const al = f * q.k * clamp((w.length() - 5) / 14, 0, 1); A.setX(i * 2, al); A.setX(i * 2 + 1, al);
    }
    P.needsUpdate = A.needsUpdate = true;
  }
}

const pointVS = (body) => `attribute float size; varying vec4 vC; uniform float uTime,uPx; ${body}`;
class Sparks {
  constructor(scene, n = 700) {
    this.n = n; this.i = 0; this.d = Array.from({ length: n }, () => ({ life: 0, max: 1, v: new THREE.Vector3(), g: 0, s: 1 }));
    const g = (this.g = new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('color4', new THREE.BufferAttribute(new Float32Array(n * 4), 4));
    g.setAttribute('size', new THREE.BufferAttribute(new Float32Array(n), 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: U,
      vertexShader: pointVS('attribute vec4 color4; void main(){ vC=color4; vec4 p=viewMatrix*vec4(position,1.); vC.a*=smoothstep(4.,13.,-p.z); gl_Position=projectionMatrix*p; gl_PointSize=min(size*uPx/max(-p.z,1.),uPx*.03); }'),
      fragmentShader: 'varying vec4 vC; void main(){ float r=length(gl_PointCoord*2.-1.); gl_FragColor=vec4(vC.rgb,vC.a*smoothstep(1.,.45,r)); }',
    });
    this.p = new THREE.Points(g, m); this.p.frustumCulled = false; this.p.renderOrder = 9; scene.add(this.p);
  }
  emit(pos, vel, spread, life, size, c, grav = 0) {
    const i = (this.i = (this.i + 1) % this.n), d = this.d[i], R = () => Math.random() - 0.5;
    d.life = d.max = life * (0.7 + Math.random() * 0.6); d.v.set(vel.x + R() * spread, vel.y + R() * spread, vel.z + R() * spread); d.g = grav; d.s = size;
    this.g.attributes.position.setXYZ(i, pos.x + R() * 1.4, pos.y + R() * 1.4, pos.z + R() * 1.4); this.g.attributes.color4.setXYZW(i, c[0], c[1], c[2], 1);
  }
  update(dt) {
    const P = this.g.attributes.position, C = this.g.attributes.color4, S = this.g.attributes.size;
    for (let i = 0; i < this.n; i++) {
      const d = this.d[i]; if (d.life <= 0) { S.setX(i, 0); continue; }
      d.life -= dt; d.v.y -= d.g * dt; d.v.multiplyScalar(Math.exp(-1.2 * dt));
      P.setXYZ(i, P.getX(i) + d.v.x * dt, P.getY(i) + d.v.y * dt, P.getZ(i) + d.v.z * dt);
      const k = clamp(d.life / d.max, 0, 1); C.setW(i, Math.min(1, k * 2)); S.setX(i, d.s * (0.35 + 0.65 * k));
    }
    P.needsUpdate = C.needsUpdate = S.needsUpdate = true;
  }
}

// 圍繞鏡頭循環的微粒：低空飄著稻花花粉，越高越少
function motes(scene, n = 900) {
  const g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), z = new Float32Array(n);
  for (let i = 0; i < n; i++) { p[i * 3] = Math.random(); p[i * 3 + 1] = Math.random(); p[i * 3 + 2] = Math.random(); z[i] = 0.5 + Math.random(); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('size', new THREE.BufferAttribute(z, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
    vertexShader: pointVS(`${LIB}
    void main(){ const float B=130.; vec3 q=position*B; q.y+=uTime*(1.2+size)*1.1; q.x+=sin(uTime*.5+position.z*40.)*3.; 
      vec3 w=cameraPosition+mod(q-cameraPosition,B)-B*.5; float d=length(w-cameraPosition);
      vec3 c=vec3(1.,.9,.6)*.55; float k=.5*(1.-smoothstep(70.,150.,w.y));
      float tw=.55+.45*sin(uTime*2.+position.x*80.);
      vC=vec4(c,k*tw*smoothstep(B*.5,B*.32,d)*smoothstep(3.,12.,d));
      vec4 v=viewMatrix*vec4(w,1.); gl_Position=projectionMatrix*v; gl_PointSize=min(size*uPx*.34/max(-v.z,1.),14.); }`),
    fragmentShader: 'varying vec4 vC; void main(){ float r=length(gl_PointCoord*2.-1.); gl_FragColor=vec4(vC.rgb,vC.a*smoothstep(1.,.1,r)); }',
  });
  const q = new THREE.Points(g, m); q.frustumCulled = false; q.renderOrder = 9; scene.add(q); return q;
}

// 加速時的風線
function windLines(scene, n = 90) {
  const g = new THREE.InstancedBufferGeometry(), pl = new THREE.PlaneGeometry(1, 1), r = new Float32Array(n * 4).map(() => Math.random());
  g.index = pl.index; g.setAttribute('position', pl.attributes.position); g.setAttribute('r', new THREE.InstancedBufferAttribute(r, 4)); g.instanceCount = n;
  const u = { ...U, uDir: { value: new THREE.Vector3(0, 0, -1) }, uK: { value: 0 }, uO: { value: new THREE.Vector3() }, uRun: { value: 0 } };
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: u,
    vertexShader: `attribute vec4 r; varying float vA; uniform vec3 uDir,uO; uniform float uK,uRun;
    void main(){ vec3 sd=normalize(cross(uDir,vec3(.01,1.,.02))), up=cross(sd,uDir); float a=r.x*6.283, d=9.+r.y*34.;
      float z=mod(r.z*150.-uRun*(1.+r.w*.5),150.)-55.; float len=(8.+r.w*22.)*uK;
      vec3 c=uO+(sd*cos(a)+up*sin(a))*d+uDir*(z+position.x*len);
      vec3 wv=normalize(cross(uDir,cameraPosition-c)); c+=wv*position.y*(.07+.05*r.w);
      vA=uK*smoothstep(-55.,-30.,z)*smoothstep(95.,50.,z)*(.5-abs(position.x))*2.;
      gl_Position=projectionMatrix*viewMatrix*vec4(c,1.); }`,
    fragmentShader: 'varying float vA; void main(){ gl_FragColor=vec4(vec3(1.25,1.2,1.12),vA*.5); }',
  });
  const q = new THREE.Mesh(g, m); q.frustumCulled = false; q.renderOrder = 9; scene.add(q); return { q, u };
}

export function makeFx(scene, player) {
  U.uPx = { value: 600 };
  const trails = [new Trail(scene), new Trail(scene)], sparks = new Sparks(scene), wl = windLines(scene); motes(scene);
  const O = [[2.2, 0.75, 0.16], [2.4, 1.3, 0.35], [1.6, 0.42, 0.12]]; let acc = 0, wacc = 0;
  return {
    update(dt, cam) {
      const p = player, c = p.claude;
      c.root.updateMatrixWorld();
      trails.forEach((t, i) => t.update(c.body.localToWorld(v.copy(c.armTips[i])).clone(), clamp(p.boost * 1.15, 0, 1), cam, dt));
      wl.u.uK.value = p.boost; wl.u.uDir.value.copy(p.fwd); wl.u.uO.value.copy(p.pos); wl.u.uRun.value += p.speed * dt; wl.q.visible = p.boost > 0.02;
      acc += dt * Math.max(0, p.boost - 0.08) * 80;
      while (acc > 1) { acc -= 1; w.copy(p.fwd).multiplyScalar(-2.6).add(p.pos); w.y += 1; sparks.emit(w, s.copy(p.fwd).multiplyScalar(p.speed * 0.25), 7 + p.boost * 8, 0.5, 0.3 + p.boost * 0.25, O[(Math.random() * 3) | 0]); }
      if (p.hit) for (let i = 0; i < 26; i++) sparks.emit(p.hit, s.set(0, 5, 0), 34, 0.9, 0.9, [0.62, 0.62 + 0.2 * Math.random(), 0.28], 22);
      if (p.splash > 0) { wacc += dt * p.splash * p.speed * 2.6; while (wacc > 1) { wacc -= 1; w.copy(p.pos); w.y = 0.4; w.addScaledVector(p.fwd, -2); sparks.emit(w, s.copy(p.fwd).multiplyScalar(p.speed * 0.3).setY(6 + p.speed * 0.09), 9 + p.speed * 0.1, 0.7, 0.22 + Math.random() * 0.3, [0.95, 0.92, 0.84], 26); } }
      sparks.update(dt);
    },
  };
}

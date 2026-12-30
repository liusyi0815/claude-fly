import * as THREE from 'three';
import * as L from './layout.js';
import { SUN, X0, Z0, NX, NZ, CELL } from './world.js';
import { FIELD } from './ground.js';

const C = (hex, m = 1) => { const k = new THREE.Color(hex); return `vec3(${[k.r, k.g, k.b].map((v) => (v * m).toFixed(4)).join(',')})`; };
const F = (v) => Number(v).toFixed(4);

export const U = { uTime: { value: 0 }, uNoise: { value: null }, uMap: { value: null }, uRnd: { value: null }, uMask: { value: null },
  uIsle: { value: L.ISLANDS.map((s) => new THREE.Vector4(s.x, s.z, s.r, s.kind === 'paddy' || s.kind === 'terrace' ? 1 : 0)) } };

/* ---------- 共用函式庫：天空色、空氣透視 ---------- */
export const LIB = /* glsl */`
#ifndef FLYLIB
#define FLYLIB
const vec3 SUN = vec3(${SUN.map(F).join(',')});
vec3 skyCol(vec3 d){
  float h = clamp(d.y, 0., 1.);
  float s = max(dot(d, SUN), 0.);
  vec3 c = mix(${C('#ffeacd', 0.96)}, ${C('#93d6f4')}, smoothstep(-.03, .15, h));
  c = mix(c, ${C('#2f86d8')}, smoothstep(.12, .62, h));
  c = mix(c, ${C('#1d5fb8')}, smoothstep(.5, 1., h));
  c += ${C('#ffb466')} * (pow(s, 5.) * .22 + pow(s, 40.) * .35) * (1. - h * .5);
  return c;
}
vec3 applyFog(vec3 col, vec3 wp){
  vec3 v = wp - cameraPosition; float dist = length(v); vec3 dir = v / max(dist, .001);
  float hz = exp(-max(min(wp.y, cameraPosition.y), 0.) * .0022);
  float air = 1. - exp(-pow(dist * .00058 * (.45 + .55 * hz), 1.45));
  col = mix(col, skyCol(normalize(vec3(dir.x, max(dir.y, .075), dir.z))), air);
  return min(max(col, vec3(0.)), vec3(8.)); // 保險：不讓壞像素流進泛光
}
#endif
`;

function patchChunks() {
  const S = THREE.ShaderChunk;
  S.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogW;\n#endif';
  S.fog_vertex = '#ifdef USE_FOG\n vFogW = cameraPosition + mvPosition.xyz * mat3(viewMatrix);\n#endif';
  S.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vFogW;\n uniform vec3 fogColor;\n${LIB}\n#endif`;
  S.fog_fragment = '#ifdef USE_FOG\n gl_FragColor.rgb = applyFog(gl_FragColor.rgb, vFogW);\n#endif';
  const swap = (name, a, b) => {
    if (!S[name].includes(a)) throw new Error('shader patch failed: ' + a);
    S[name] = S[name].replace(a, b);
  };
  swap('lights_fragment_begin', 'getDirectionalLightInfo( directionalLight, directLight );',
    `getDirectionalLightInfo( directionalLight, directLight );
    #if defined(USE_FOG) && defined(TERRAIN)
      directLight.color *= clamp(vBake.y, 0., 1.);
    #endif`);
  swap('lights_fragment_begin', 'vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );',
    `vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
    #ifdef USE_FOG
      vec3 flyN = normalize(geometryNormal * mat3(viewMatrix));
      irradiance += mix(${C('#b9ad7a', 1.5)}, ${C('#a9d4ff', 2.7)}, .5 + .5 * flyN.y);
    #endif`);
}
patchChunks();

/* ---------- 雜訊貼圖（可無縫重複） ---------- */
export function makeNoiseTexture() {
  const N = 256, data = new Uint8Array(N * N * 4);
  const layer = (freq, seed) => {
    const g = new Float32Array(freq * freq);
    let s = seed;
    for (let i = 0; i < g.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; g[i] = s / 4294967296; }
    return (x, y) => {
      const fx = (x / N) * freq, fy = (y / N) * freq, i = fx | 0, j = fy | 0;
      let u = fx - i, v = fy - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const q = (a, b) => g[(b % freq) * freq + (a % freq)];
      return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v;
    };
  };
  for (let c = 0; c < 4; c++) {
    const ls = [4, 8, 16, 32, 64].map((f, i) => layer(f, 7919 * (c + 1) + i * 104729));
    const buf = new Float32Array(N * N); let mn = 9, mx = -9;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let a = 0.5, s = 0; for (const l of ls) { s += a * l(x, y); a *= 0.52; }
      buf[y * N + x] = s; mn = Math.min(mn, s); mx = Math.max(mx, s);
    }
    for (let i = 0; i < buf.length; i++) data[i * 4 + c] = ((buf[i] - mn) / (mx - mn)) * 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export const CROP = /* glsl */`
      // 作物底色：0 水田 1 秧苗 2 稻子 3 稻穗 4 菜園 5 翻土 6 花田 7 甘蔗
      vec3 cropBase(float t, vec2 r){
        if(t<.5) return ${C('#8b9584')};
        if(t<1.5) return mix(${C('#a4cc52')}, ${C('#8fc04a')}, r.x);
        if(t<2.5) return mix(${C('#69ab3a')}, ${C('#4f9636')}, r.x);
        if(t<3.5) return mix(${C('#e8c24a')}, ${C('#c9b244')}, r.x);
        if(t<4.5) return ${C('#73604e')};
        if(t<5.5) return mix(${C('#6e6056')}, ${C('#857363')}, r.x);
        if(t<6.5) return r.x<.6 ? ${C('#f2cf34')} : ${C('#e58bb2')};
        return mix(${C('#83b04a')}, ${C('#74a040')}, r.x);
      }`;

/* ---------- 地形 ---------- */
export function terrainMaterial() {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
  m.defines = { TERRAIN: 1 };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 bake; varying vec2 vBake; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vBake = bake; vWN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n#define ISLES ${L.ISLANDS.length}\nvarying vec2 vBake; varying vec3 vWN; uniform sampler2D uNoise; uniform float uTime; uniform vec4 uIsle[ISLES];\n${FIELD}`)
      .replace('void main() {', /* glsl */`
      vec4 tri(vec3 p, vec3 w){ return texture2D(uNoise, p.zy)*w.x + texture2D(uNoise, p.xz)*w.y + texture2D(uNoise, p.xy)*w.z; }
      float hh(float n){ return fract(sin(n*127.1)*43758.5453); }
      vec3 strat(float i){
        float h = hh(i);
        if(h<.20) return ${C('#a8906c')};
        if(h<.40) return ${C('#7f6b55')};
        if(h<.58) return ${C('#c9b48e')};
        if(h<.74) return ${C('#8d8474')};
        if(h<.88) return ${C('#5f5449')};
        return ${C('#b98e5c')};
      }
      vec3 gFlyN;
${CROP}
      vec3 cropCol(vec2 p, float dist, vec4 nA, vec4 nB, vec4 nD, out float wet){
        Fld f = fieldAt(p); vec3 c = cropBase(f.type, f.r); wet = 0.;
        float near = smoothstep(260., 40., dist), sp = f.type<3.5 ? 1.5 : f.type>6.5 ? 2.4 : f.type>5.5 ? 2.0 : 3.0;
        float row = abs(fract(f.uv.x/sp) - .5)*2.;
        if(f.type<.5){ wet = .92; float s = smoothstep(.55,.95,row)*smoothstep(.35,.8,abs(fract(f.uv.y/1.5)-.5)*2.); c = mix(c, ${C('#8fbf4e')}, s*.75*mix(.5,1.,near)); c = mix(c, c*.8, nB.r*.6); wet *= 1. - s*.6; }
        else if(f.type<1.5){ wet = .30; c = mix(c*.72, c, mix(.8, smoothstep(.1,.7,row), near)); }
        else if(f.type<3.5) c *= mix(1., .74 + .36*row, near*.8);
        else if(f.type<4.5){ vec3 leaf = mix(${C('#4f9440')}, ${C('#86b04c')}, step(.5,f.r.x)); c = mix(c, leaf*(.8+.4*nD.r), mix(.62, smoothstep(.25,.5,row), near)); }
        else if(f.type<5.5) c *= mix(1., .72 + .45*row, near);
        else if(f.type<6.5) c = mix(${C('#6d9c3e')}, c, mix(.72, smoothstep(.30,.62,nD.r+.15*row), near));
        else c *= mix(1., .66 + .5*row, near);
        c *= .84 + .30*nB.b; c *= .92 + .16*nA.g; c *= .90 + .2*f.r.y;
        // 田埂、田區之間的小路
        float ex = min(f.uv.x, f.sz.x - f.uv.x), ey = min(f.uv.y, f.sz.y - f.uv.y), aa = .25 + dist*.0022;
        float ridge = 1. - smoothstep(.55, .55+aa, min(ex, ey)), lane = 1. - smoothstep(1.9, 1.9+aa, f.reg), verge = 1. - smoothstep(3.6, 4.6+aa, f.reg);
        vec3 weed = mix(${C('#93a955')}, ${C('#aeb468')}, nB.g)*(.8+.35*nD.g);
        c = mix(c, weed, max(ridge*.9, verge)); c = mix(c, ${C('#c3b79c')}*(.8+.3*nD.r), lane);
        wet *= (1.-ridge)*(1.-verge); return c;
      }
      void main() {`)
      .replace('#include <color_fragment>', /* glsl */`
      vec3 P = vFogW, N = normalize(vWN);
      vec3 tw = pow(abs(N), vec3(4.)); tw /= tw.x+tw.y+tw.z;
      vec4 nA = tri(P*.0031, tw), nB = tri(P*.021, tw), nC = tri(P*.0011, tw), nD = tri(P*.083, tw);
      float dist = length(P - cameraPosition);
      vec3 emi = vec3(0.); float wet = 0., flatK = 0.;

      // 沖積層剖面：一層礫石、一層砂、一層黏土
      float yy = P.y + (nA.r-.5)*14. + (nB.g-.5)*3.;
      float b = yy/5.2, bi = floor(b), bf = fract(b);
      vec3 rock = mix(strat(bi), strat(bi+1.), smoothstep(.70,.95,bf));
      rock *= .78 + .44*nB.r; rock *= .80 + .40*nD.b;
      rock = mix(rock, ${C('#d8cbb0')}*(.7+.5*nD.r), smoothstep(.62,.70,nD.g)*step(.55,hh(bi+3.))*.7);

      // 雜草與堤坡
      vec3 grass = mix(${C('#7da044')}, ${C('#b3bd5c')}, smoothstep(.35,.7,nA.g));
      grass = mix(grass, ${C('#5c9440')}, smoothstep(.55,.8,nC.r)*.7);
      grass *= .74 + .5*nB.r; grass *= .80 + .40*nD.g;

      vec3 col = mix(rock, grass*vec3(1.05,1.,.86), smoothstep(8.6,10.2,P.y)*step(P.y,60.)*smoothstep(.45,.66,N.y)*.86);
      float isle = step(120., P.y), up = smoothstep(.62,.80, N.y + (nB.g-.5)*.22);
      if (up > 0.) {
        vec3 g = grass; vec2 fp = P.xz; float farm = 0.;
        if (isle > .5) { // 浮空島：外圈是草，中間是空中水田
          for (int i=0;i<ISLES;i++) { vec2 e = P.xz - uIsle[i].xy; float q = length(e)/uIsle[i].z; if (q < 1.4) { farm = uIsle[i].w * smoothstep(.80,.74,q + (nB.r-.5)*.12); fp = e*1.5 + vec2(float(i)*331., 77.); } }
          farm *= smoothstep(.97,.985,N.y);
        } else farm = smoothstep(19.5,18.2,P.y) * smoothstep(6.,8.,P.y) * smoothstep(.93,.97,N.y);
        if (farm > 0.) {
          float w; vec3 f = cropCol(fp, dist, nA, nB, nD, w);
          float flood = isle > .5 ? 0. : smoothstep(13.,11.,P.y);           // 高灘地：半是田、半是芒草和砂土
          float keep = mix(1., smoothstep(.46,.54,nA.b), flood);
          f = mix(f, f*vec3(1.08,1.02,.9), flood);
          g = mix(g, f, farm*keep); wet = w*farm*keep;
        }
        if (isle < .5) {
          vec3 m = maskAt(P.xz);
          float vil = smoothstep(.34,.52, m.g + (nB.r-.5)*.34 + (nA.g-.5)*.2) * smoothstep(13.,15.,P.y);
          vec3 yard = mix(${C('#c4b69c')}, ${C('#a99c86')}, nB.g) * (.86+.28*nD.r);
          yard = mix(yard, grass, smoothstep(.56,.66,nB.b + (nA.a-.5)*.3)*.85);
          g = mix(g, yard, vil); wet *= 1. - vil;
          // 圳溝：水泥護岸加水面
          float bank = smoothstep(.16,.32,m.b), wat = smoothstep(.62,.80,m.b);
          g = mix(g, ${C('#b9b3a6')}*(.75+.35*nD.r), bank);
          g = mix(g, mix(${C('#6f8a78')}, ${C('#8a917c')}, nA.r)*.62, wat); wet = mix(wet*(1.-bank), .95, wat);
          // 道路
          float conc = smoothstep(.14,.28,m.r), asp = smoothstep(.50,.66,m.r), ln = smoothstep(.84,.95,m.r);
          g = mix(g, ${C('#c2bbad')}*(.80+.28*nD.r), conc);
          g = mix(g, ${C('#6d6c72')}*(.82+.26*nD.g), asp);
          g = mix(g, ${C('#f6e6b0')}, ln*.85); wet *= 1. - conc;
          // 堤頂道路
          float lev = smoothstep(26.6,27.3,P.y) * smoothstep(.93,.98,N.y) * step(P.y,29.);
          g = mix(g, ${C('#b3ab9c')}*(.82+.28*nD.r), lev);
        }
        col = mix(col, g, up); wet *= up;
        // 河床：濁水溪的灰黑砂
        vec3 sand = mix(${C('#bfb29a')}, ${C('#8f8779')}, smoothstep(3.2,.4,P.y + (nB.g-.5)*2.)) * (.82+.34*nB.r) * (.88+.24*nD.g);
        float bed = isle > .5 ? 0. : 1. - smoothstep(5.2,7.4, P.y + (nB.g-.5)*2.4);
        col = mix(col, sand, bed); wet *= 1. - bed;
      }

      // 起伏與水面反光
      gFlyN = normalize(N + ((nB.xyz - .5) * .42 + (nD.xyz - .5) * .34 * smoothstep(260., 40., dist)) * (1. - .75*wet) * mix(1., .55, step(.95,N.y)));
      if (wet > .02) {
        vec3 V = normalize(cameraPosition - P);
        vec2 rp = texture2D(uNoise, P.xz*.05 + uTime*.012).rg - .5;
        vec3 wn = normalize(vec3(rp.x*.10, 1., rp.y*.10)), R = reflect(-V, wn); R.y = abs(R.y);
        float fr = .16 + .84*pow(clamp(1. - dot(V, wn), 0., 1.), 3.);
        float sunK = clamp(vBake.y, 0., 1.);
        emi += skyCol(R) * fr * wet * .72;
        emi += vec3(3.,2.2,1.3) * pow(max(dot(R, SUN), 0.), 420.) * wet * sunK;
        col *= 1. - wet*.5*fr;
      }

      diffuseColor.rgb = col;
      `)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize((viewMatrix * vec4(gFlyN, 0.)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += emi;')
      .replace('#include <aomap_fragment>', 'float aoK = clamp(vBake.x, .05, 1.); reflectedLight.indirectDiffuse *= mix(vec3(aoK), pow(vec3(aoK), vec3(.75,1.,1.15)), .6); reflectedLight.directDiffuse *= mix(.7, 1., aoK);');
  };
  return m;
}

/* ---------- 道具：頂點色 + fx(發光, 擺動, 染色) ---------- */
export function propMaterial({ tinted = false, side = THREE.FrontSide } = {}) {
  const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side });
  if (tinted) m.defines = { TINTED: 1 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = U.uTime;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
      attribute vec3 col; attribute vec3 fx; varying vec3 vCol; varying float vGlow; uniform float uTime;
      #ifdef TINTED
      attribute vec3 tint;
      #endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vCol = col; vGlow = fx.x;
      #ifdef TINTED
        vCol *= mix(vec3(1.), tint, fx.z);
      #endif
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x*.06 + instanceMatrix[3].z*.045;
      #else
        float ph = position.x*.06 + position.z*.045;
      #endif
      transformed.x += (sin(uTime*1.7+ph)+.5*sin(uTime*3.1+ph*2.3+position.y))*fx.y;
      transformed.z += cos(uTime*1.4+ph*1.3)*fx.y*.7;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCol; varying float vGlow;')
      .replace('#include <color_fragment>', 'vec3 cIn = clamp(vCol, 0., 1.); diffuseColor.rgb *= cIn;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += cIn * clamp(vGlow, 0., 3.);');
  };
  return m;
}

/* ---------- 天空 ---------- */
export function makeSky() {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: U,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix)*position, 1.); gl_Position.z = gl_Position.w*.99999; }',
    fragmentShader: /* glsl */`varying vec3 vD; uniform float uTime; uniform sampler2D uNoise; ${LIB}
    void main(){
      vec3 d = normalize(vD); vec3 c = skyCol(d);
      float s = max(dot(d,SUN),0.);
      c += vec3(14.,10.,6.) * smoothstep(.9991,.9996,s);
      if(d.y>.0){
        vec2 p = d.xz/(d.y+.16);
        float a = texture2D(uNoise, p*.045 + uTime*.0006).r, b = texture2D(uNoise, p*vec2(.16,.10) - uTime*.0012).g;
        float w = smoothstep(.50,.86, a*.72 + b*.38) * smoothstep(.02,.22,d.y);
        c = mix(c, mix(vec3(1.0,.93,.86), vec3(1.25,1.08,.88), pow(s,3.)), w*.62);
      }
      gl_FragColor = vec4(c, 1.);
    }`,
  });
  const q = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), m);
  q.frustumCulled = false; q.renderOrder = -100;
  return q;
}

/* ---------- 海與河 ---------- */
export function makeSea() {
  const m = new THREE.ShaderMaterial({
    transparent: true, uniforms: U,
    vertexShader: 'varying vec3 vP; void main(){ vP = (modelMatrix*vec4(position,1.)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vP,1.); }',
    fragmentShader: /* glsl */`varying vec3 vP; uniform float uTime; uniform sampler2D uNoise, uMap; ${LIB}
    void main(){
      vec2 muv = (vP.xz - vec2(${F(X0)},${F(Z0)}) + ${F(CELL * 0.5)}) / vec2(${F((NX + 1) * CELL)},${F((NZ + 1) * CELL)});
      vec4 mp = texture2D(uMap, clamp(muv,0.,1.));
      float inside = step(0.,muv.x)*step(muv.x,1.)*step(0.,muv.y)*step(muv.y,1.);
      float landH = mix(-17., mp.r, inside), dist0 = mix(-17., mp.g, inside);
      if(landH > 3.5) discard;
      vec3 V = cameraPosition - vP; float dist = length(V); V /= dist;
      float lod = exp(-dist*.0022);
      vec2 p = vP.xz;
      vec3 a = texture2D(uNoise, p*.011 + vec2(uTime*.010, uTime*.006)).rgb, b = texture2D(uNoise, p*.029 - vec2(uTime*.014, -uTime*.011)).gbr;
      vec3 N = normalize(vec3((a.x+b.x-1.)*.34*(.25+lod), 1., (a.y+b.y-1.)*.34*(.25+lod)));
      float depth = clamp(-dist0/13., 0., 1.);
      vec3 body = mix(${C('#b8ab93')}, ${C('#978d7b')}, smoothstep(0.,.5,depth));
      body = mix(body, ${C('#7b7668')}, smoothstep(.45,1.,depth));
      body *= .86 + .28*texture2D(uNoise, p*vec2(.004,.017) + vec2(-uTime*.004,0.)).r;
      body = mix(body, ${C('#1f86ad')}, smoothstep(-2350.,-3000.,p.x));
      float fr = .04 + .72*pow(clamp(1.-dot(N,V),0.,1.),5.);
      vec3 R = reflect(-V,N); R.y = abs(R.y);
      vec3 c = mix(body*.92, skyCol(R), fr);
      float sp = pow(max(dot(normalize(V+SUN),N),0.), 260.);
      c += vec3(3.,2.3,1.5)*sp*.8;
      float ca = 1. - abs(a.z+b.z-1.)*3.2;
      c += vec3(.30,.27,.22)*smoothstep(.72,1.,ca)*(1.-depth)*.35*lod;
      // 岸邊浪花
      float sh = -dist0 + (b.y-.5)*2.6;
      float foam = smoothstep(1.7,.5,sh) + smoothstep(.55,1.,sin(sh*1.5 + uTime*1.4))*smoothstep(7.,1.5,sh)*.6;
      c = mix(c, vec3(.93,.89,.80), clamp(foam*(.30+.5*a.y),0.,.62));
      float alpha = mix(.62, .98, smoothstep(0.,.4,depth));
       alpha = mix(alpha,1.,smoothstep(200.,900.,dist));
      gl_FragColor = vec4(applyFog(c, vP), alpha);
    }`,
  });
  const g = new THREE.CircleGeometry(6800, 64); g.rotateX(-Math.PI / 2);
  const q = new THREE.Mesh(g, m); q.position.y = L.SEA; q.renderOrder = 1;
  return q;
}

/* ---------- 流動的水：天上水道、瀑布 ---------- */
export function flowMaterial({ fall = false } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: fall ? THREE.DoubleSide : THREE.FrontSide, uniforms: U,
    defines: fall ? { FALL: 1 } : {},
    vertexShader: /* glsl */`varying vec2 vUv; varying vec3 vP, vN; uniform float uTime;
    void main(){ vUv = uv; vec3 p = position;
      #ifndef FALL
        p += normal*(sin(uv.x*260.-uTime*2.4)*.5 + sin(uv.y*18.85+uv.x*90.+uTime)*.45);
      #endif
      vP = (modelMatrix*vec4(p,1.)).xyz; vN = normalize(mat3(modelMatrix)*normal);
      gl_Position = projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fragmentShader: /* glsl */`varying vec2 vUv; varying vec3 vP, vN; uniform float uTime; uniform sampler2D uNoise; ${LIB}
    void main(){
      vec3 V = normalize(cameraPosition-vP), Nn = normalize(vN); // 反鋸齒會讓插值超出三角形，法線要重新正規化
      #ifdef FALL
        float n = texture2D(uNoise, vec2(vUv.x*.35 + vP.x*.01, vUv.y*.55*(1.+vUv.y) + uTime*.22)).r;
        float n2 = texture2D(uNoise, vec2(vUv.x*1.1, vUv.y*.9 + uTime*.42)).g;
        float body = smoothstep(.25,.75,n*.6+n2*.5);
        float ed = smoothstep(0.,.18,vUv.x)*smoothstep(1.,.82,vUv.x);
        float fade = smoothstep(0.,.30,vUv.y)*smoothstep(1.,.985,vUv.y);
        vec3 c = mix(${C('#5fd6e6')}, vec3(1.05,1.05,1.02), body);
        float al = (.45+.55*body)*ed*mix(smoothstep(.42,.7,n2+vUv.y*.9),1.,smoothstep(.2,.7,vUv.y))*smoothstep(0.,.12,vUv.y);
        al *= smoothstep(4.,24.,length(cameraPosition-vP));
      #else
        float n = texture2D(uNoise, vec2(vUv.x*14. - uTime*.10, vUv.y*1.)).r;
        float n2 = texture2D(uNoise, vec2(vUv.x*34. - uTime*.22, vUv.y*2. + vUv.x*6.)).g;
        float fr = pow(clamp(1.-abs(dot(Nn,V)),0.,1.),1.6);
        float line = smoothstep(.60,.78,n*.55+n2*.5);
        vec3 c = mix(${C('#35c3ea')}, ${C('#c8f6ff')}, fr) + vec3(.6)*line;
        c += vec3(1.,.8,.5)*pow(clamp(dot(reflect(-V,Nn),SUN),0.,1.),24.);
        float al = .26 + .55*fr + .5*line;
        al *= smoothstep(6.,30.,length(cameraPosition-vP));
      #endif
      gl_FragColor = vec4(applyFog(c, vP), clamp(al,0.,.95));
    }`,
  });
}

export function flameMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: U,
    vertexShader: `varying vec2 vUv; varying float vD; void main(){ vUv=uv;
      vec3 o=(modelMatrix*vec4(0.,0.,0.,1.)).xyz; vec3 t=cameraPosition-o; vec3 r=normalize(vec3(t.z,0.,-t.x));
      vec3 p=o+r*position.x+vec3(0.,position.y,0.); vD=length(t); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
    fragmentShader: /* glsl */`varying vec2 vUv; varying float vD; uniform float uTime; uniform sampler2D uNoise;
    void main(){ vec2 p=vec2(vUv.x*2.-1.,vUv.y);
      float n=texture2D(uNoise,vec2(p.x*.22,p.y*.28-uTime*.30)).r, m=texture2D(uNoise,vec2(p.x*.5+.3,p.y*.6-uTime*.55)).g;
      p.x += (n-.5)*p.y*1.3;
      float w=.62*sqrt(max(p.y,0.))*max(1.-p.y,0.)*2.1+.03;
      float d=1.-abs(p.x)/w; float f=smoothstep(0.,.55,d+(m-.5)*.9*p.y)*smoothstep(1.,.55,p.y+(n-.5)*.35)*smoothstep(0.,.04,p.y);
      vec3 c=mix(vec3(1.6,.22,.03),vec3(3.2,1.5,.30),smoothstep(.2,.9,d-p.y*.35));
      gl_FragColor=vec4(c,f*.92*exp(-vD*.0004)); }`,
  });
}

/* ---------- 雲 ---------- */
export function cloudMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: U,
    vertexShader: /* glsl */`attribute vec4 inst; attribute vec2 seed; varying vec2 vUv; varying vec3 vP; varying float vF,vS,vY;
    uniform float uTime;
    void main(){ vUv=uv; vS=seed.x; vec3 o=inst.xyz; o.x += sin(uTime*.02+seed.y)*14.;
      float a=seed.x*6.28; vec2 q=position.xy; q=mat2(cos(a),sin(a),-sin(a),cos(a))*q;
      vec3 r=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), u=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
      vP=o+(r*q.x+u*q.y*.72)*inst.w; vY=q.y;
      vF=smoothstep(inst.w*.35,inst.w*1.5,length(cameraPosition-o));
      gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fragmentShader: /* glsl */`varying vec2 vUv; varying vec3 vP; varying float vF,vS,vY; uniform sampler2D uNoise; ${LIB}
    void main(){ vec2 p=vUv*2.-1.; float r=length(p);
      float n=texture2D(uNoise,vUv*.42+vS*7.).r, m=texture2D(uNoise,vUv*1.1+vS*3.).g;
      float a=smoothstep(1.,.25,r+(n-.5)*.95+(m-.5)*.35)*smoothstep(1.,.72,r);
      if(a<.01) discard;
      vec3 dir=normalize(vP-cameraPosition); float s=pow(max(dot(dir,SUN),0.),4.);
      vec3 c=mix(${C('#c9b6d6')},${C('#fffaf2', 1.06)},smoothstep(-.75,.45,vY+(n-.5)*.7));
      c+=vec3(.5,.32,.14)*s*(1.-a*.6);
      gl_FragColor=vec4(applyFog(c,vP),a*.80*vF); }`,
  });
}

/* ---------- 浮空島的水塘 ---------- */
export function pondMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, uniforms: U,
    vertexShader: 'varying vec3 vP; void main(){ vP=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }',
    fragmentShader: /* glsl */`varying vec3 vP; uniform float uTime; uniform sampler2D uNoise; ${LIB}
    void main(){ vec3 V=normalize(cameraPosition-vP); vec2 p=vP.xz;
      vec3 a=texture2D(uNoise,p*.022+uTime*.010).rgb, b=texture2D(uNoise,p*.06-uTime*.014).gbr;
      vec3 N=normalize(vec3((a.x+b.x-1.)*.16,1.,(a.y+b.y-1.)*.16)), R=reflect(-V,N); R.y=abs(R.y);
      float fr=.10+.80*pow(clamp(1.-dot(N,V),0.,1.),4.);
      vec3 c=mix(mix(${C('#3f8f86')},${C('#7fd0bd')},a.z),skyCol(R),fr);
      c+=vec3(3.,2.3,1.4)*pow(max(dot(R,SUN),0.),300.)+vec3(.35)*smoothstep(.93,1.,1.-abs(a.z+b.z-1.)*2.4);
      gl_FragColor=vec4(applyFog(c,vP),.88); }`,
  });
}

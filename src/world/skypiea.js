import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanvas, canvasTexture, rng } from '../gfx.js';
import { buildSunny } from './sunny.js';
import { SHIPS } from '../data.js';

/*
 * Monde ouvert, chapitre III : Skypiea, l'île céleste.
 *
 * Repère (le même qu'Alabasta, pour que la passerelle et le débarquement
 * fonctionnent à l'identique) : la mer blanche s'étend vers -Z, Angel Beach
 * monte doucement vers +Z depuis le ponton où le Sunny est amarré. Plus loin
 * vers +X+Z, reliée à la plage par un isthme de nuage, l'île de terre d'Upper
 * Yard porte la jungle géante, les ruines de Shandora et le Giant Jack, dont
 * le sommet soutient un nuage et la Cloche d'or.
 *
 * Toute la terre ferme est une fonction analytique (groundHeight) : union lisse
 * de deux ellipses et d'un isthme. Le shader de la mer blanche reprend la même
 * distance signée (écume au rivage, trouées loin des côtes).
 *
 * Performance : bâtiments, ruines et décor fusionnés par matériau (couleurs par
 * sommet) ; arbres, palmiers, buissons et volutes de nuage instanciés ; une
 * seule lumière projette des ombres, figées après la première image.
 */

const SUN_DIR = new THREE.Vector3(-0.42, 0.66, -0.62).normalize();
const SUNNY_POS = new THREE.Vector3(10, 0, -14.3);
const PIER_Z = -9;            // bord du ponton côté navire
const PIER_Y = 1.64;          // dessus du ponton (même hauteur que le quai d'Alabasta)
const PIER = { x0: -6, x1: 26, z0: PIER_Z, z1: -4.2, sx0: 5.5, sx1: 12.5, sz1: 13 };
const BEACH = { x: -15, z: 54, rx: 80, rz: 56 };
const UY = { x: 150, z: 178, rx: 86, rz: 80 };
const ISTH = { ax: 28, az: 86, bx: 98, bz: 142, r: 15 };
const SH = { x: 142, z: 160, r: 27 };          // place de Shandora
const PLAT = { x: 142, z: 176, hx: 13, hz: 7, h: 5 };   // estrade du temple
const STAIR = { z0: 157, z1: 169, hw: 5.5 };   // grand escalier (z1 = pied de l'estrade)
const GJ = { x: 186, z: 206, top: 228 };       // pied du Giant Jack, altitude du nuage sommital
const CONCH = { x: -16, z: 24 };
const SPAWN = { x: 9, z: 18 };

/* ------------------------------------------------------------------ */
/*  Relief                                                             */
/* ------------------------------------------------------------------ */
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

const ellSd = (x, z, e) => (Math.hypot((x - e.x) / e.rx, (z - e.z) / e.rz) - 1) * Math.min(e.rx, e.rz);
function capSd(x, z, c) {
  const vx = c.bx - c.ax, vz = c.bz - c.az;
  const t = clamp01(((x - c.ax) * vx + (z - c.az) * vz) / (vx * vx + vz * vz));
  return Math.hypot(x - c.ax - vx * t, z - c.az - vz * t) - c.r;
}
function smin(a, b, k) {
  const h = clamp01(0.5 + 0.5 * (b - a) / k);
  return mix(b, a, h) - k * h * (1 - h);
}
const wobble = (x, z) => 2.2 * Math.sin(x * 0.071 + z * 0.033) + 1.6 * Math.sin(z * 0.113 - x * 0.052 + 1.3);
/** distance signée au rivage (négative sur la terre ferme) */
export function landSd(x, z) {
  return smin(smin(ellSd(x, z, BEACH), ellSd(x, z, UY), 14), capSd(x, z, ISTH), 16) + wobble(x, z);
}
const uyIn = (x, z) => -ellSd(x, z, UY);

const LAND_GLSL = /* glsl */`
  float ellSd(vec2 p, vec2 c, vec2 r) { return (length((p - c) / r) - 1.0) * min(r.x, r.y); }
  float capSd(vec2 p, vec2 a, vec2 b, float r) {
    vec2 v = b - a; float t = clamp(dot(p - a, v) / dot(v, v), 0.0, 1.0);
    return length(p - a - v * t) - r;
  }
  float smin(float a, float b, float k) { float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
  float landSd(vec2 p) {
    float d = smin(ellSd(p, vec2(${BEACH.x}.0, ${BEACH.z}.0), vec2(${BEACH.rx}.0, ${BEACH.rz}.0)),
                   ellSd(p, vec2(${UY.x}.0, ${UY.z}.0), vec2(${UY.rx}.0, ${UY.rz}.0)), 14.0);
    d = smin(d, capSd(p, vec2(${ISTH.ax}.0, ${ISTH.az}.0), vec2(${ISTH.bx}.0, ${ISTH.bz}.0), ${ISTH.r}.0), 16.0);
    return d + 2.2 * sin(p.x * 0.071 + p.y * 0.033) + 1.6 * sin(p.y * 0.113 - p.x * 0.052 + 1.3);
  }
`;

/** relief sans les ouvrages (place, estrade, ponton) */
function baseH(x, z) {
  const sd = landSd(x, z);
  if (sd > 0) return -2.6 * (1 - Math.exp(-0.06 * sd));
  const d = -sd;
  // nuage tassé : une marche douce au rivage puis de molles ondulations
  let h = 2.0 * smoothstep(0, 12, d) + 0.7 * smoothstep(12, 50, d);
  h += (0.38 * Math.sin(x * 0.21) * Math.sin(z * 0.17) + 0.3 * Math.sin(x * 0.09 + z * 0.13)) * smoothstep(3, 16, d);
  // Vearth : la terre d'Upper Yard se soulève au-dessus du nuage
  const u = uyIn(x, z);
  if (u > 0) {
    h += 11 * smoothstep(5, 38, u);
    h += (3.2 * Math.sin(x * 0.047 + 0.6) * Math.sin(z * 0.052) + 1.4 * Math.sin(x * 0.13 - z * 0.07)) * smoothstep(22, 50, u);
  }
  return h;
}
const SH_Y = baseH(SH.x, SH.z);

export function groundHeight(x, z) {
  let h = baseH(x, z);
  // place de Shandora : un parvis aplani
  const ds = Math.hypot(x - SH.x, z - SH.z);
  if (ds < SH.r + 12) h = mix(h, SH_Y, smoothstep(SH.r + 12, SH.r + 2, ds));
  // estrade du temple et son escalier
  const ax = Math.abs(x - PLAT.x);
  if (ax < PLAT.hx && Math.abs(z - PLAT.z) < PLAT.hz) h = SH_Y + PLAT.h;
  else if (ax < STAIR.hw && z > STAIR.z0 && z <= STAIR.z1 + 0.01) h = SH_Y + PLAT.h * (z - STAIR.z0) / (STAIR.z1 - STAIR.z0);
  // le ponton de nuage
  if (onPier(x, z)) h = Math.max(h, PIER_Y);
  return h;
}
function onPier(x, z) {
  if (x > PIER.x0 && x < PIER.x1 && z > PIER.z0 && z < PIER.z1) return true;
  return x > PIER.sx0 && x < PIER.sx1 && z >= PIER.z1 - 0.01 && z < PIER.sz1;
}

/* ------------------------------------------------------------------ */
/*  Textures procédurales (petites, neutres : la teinte vient des sommets) */
/* ------------------------------------------------------------------ */
function grainTexture(seed, base, light, dark, n, blot = 0.12) {
  const S = 256;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  x.fillStyle = base;
  x.fillRect(0, 0, S, S);
  const r = rng(seed);
  for (let i = 0; i < 40; i++) {
    const px = r() * S, py = r() * S, rad = 14 + r() * 50;
    const g = x.createRadialGradient(px, py, 0, px, py, rad);
    const v = r() > 0.5 ? light : dark;
    g.addColorStop(0, `rgba(${v},${blot})`);
    g.addColorStop(1, `rgba(${v},0)`);
    x.fillStyle = g;
    x.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < n; i++) {
    x.fillStyle = r() > 0.5 ? `rgba(${light},0.16)` : `rgba(${dark},0.1)`;
    x.fillRect(r() * S, r() * S, 1 + r(), 1 + r());
  }
  return canvasTexture(c, { repeat: [1, 1] });
}

/** pierre de Shandora : appareil de blocs, bandeaux gravés de spirales et de chevrons */
function shandoraTexture() {
  const S = 512;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  x.fillStyle = '#d8d0c0';
  x.fillRect(0, 0, S, S);
  const r = rng(733);
  const rowH = S / 6;
  for (let row = 0; row < 6; row++) {
    let px = row % 2 ? -rowH * 0.6 : 0;
    while (px < S) {
      const w = rowH * (1.2 + r() * 1.1);
      const v = 214 + Math.floor(r() * 34);
      x.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
      x.fillRect(px + 2, row * rowH + 2, w - 4, rowH - 4);
      px += w;
    }
  }
  // bandeaux gravés (rangs 1 et 4) : creux sombres, arête éclairée décalée
  const carve = (draw) => {
    x.lineCap = 'round'; x.lineJoin = 'round';
    x.strokeStyle = 'rgba(70,55,35,0.55)'; x.lineWidth = 5; draw(0);
    x.strokeStyle = 'rgba(255,248,230,0.45)'; x.lineWidth = 2; draw(-2);
  };
  for (const row of [1, 4]) {
    const y0 = row * rowH, cy = y0 + rowH / 2;
    carve((o) => {
      x.beginPath(); x.moveTo(0, y0 + 10 + o); x.lineTo(S, y0 + 10 + o); x.stroke();
      x.beginPath(); x.moveTo(0, y0 + rowH - 10 + o); x.lineTo(S, y0 + rowH - 10 + o); x.stroke();
      for (let k = 0; k < 4; k++) {
        const sx = 64 + k * 128;
        if (row === 1) {
          // spirales (le motif solaire des Shandia)
          x.beginPath();
          for (let a = 0; a < Math.PI * 5; a += 0.15) {
            const rr = 3 + a * 3.1;
            x.lineTo(sx + Math.cos(a) * rr + o, cy + Math.sin(a) * rr * 0.9 + o);
          }
          x.stroke();
        } else {
          // chevrons et yeux
          x.beginPath();
          for (let i = -2; i <= 2; i++) { x.moveTo(sx + i * 14 - 10, cy - 16 + o); x.lineTo(sx + i * 14, cy + o); x.lineTo(sx + i * 14 - 10, cy + 16 + o); }
          x.stroke();
          x.beginPath(); x.arc(sx + 52 + o, cy + o, 9, 0, Math.PI * 2); x.stroke();
        }
      }
    });
  }
  for (let i = 0; i < 14000; i++) {
    x.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.13)' : 'rgba(60,45,30,0.15)';
    x.fillRect(r() * S, r() * S, 1.5, 1.5);
  }
  // lichens
  for (let i = 0; i < 26; i++) {
    const px = r() * S, py = r() * S, rad = 8 + r() * 26;
    const g = x.createRadialGradient(px, py, 0, px, py, rad);
    g.addColorStop(0, 'rgba(110,120,70,0.28)');
    g.addColorStop(1, 'rgba(110,120,70,0)');
    x.fillStyle = g;
    x.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
  return canvasTexture(c, { repeat: [1, 1] });
}

function frondTexture() {
  const c = makeCanvas(128, 512);
  const x = c.getContext('2d');
  x.clearRect(0, 0, 128, 512);
  for (let i = 0; i < 44; i++) {
    const y = 18 + i * 11;
    const len = 58 * Math.sin(Math.min(1, (i + 2) / 46) * Math.PI) + 6;
    const g = x.createLinearGradient(64, y, 64 + len, y + 30);
    g.addColorStop(0, '#3f7a34');
    g.addColorStop(1, '#9cc75a');
    x.strokeStyle = g;
    x.lineWidth = 3.4;
    x.lineCap = 'round';
    for (const s of [-1, 1]) {
      x.beginPath();
      x.moveTo(64, y);
      x.quadraticCurveTo(64 + s * len * 0.45, y + 8, 64 + s * len, y + 30);
      x.stroke();
    }
  }
  x.strokeStyle = '#7c8a3a';
  x.lineWidth = 5;
  x.beginPath(); x.moveTo(64, 8); x.lineTo(64, 504); x.stroke();
  return canvasTexture(c);
}

/** feuille du haricot géant : cœur charnu, nervures claires */
function leafTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  x.clearRect(0, 0, S, S);
  x.beginPath();
  x.moveTo(128, 250);
  x.bezierCurveTo(10, 180, 0, 40, 70, 18);
  x.bezierCurveTo(100, 8, 122, 26, 128, 44);
  x.bezierCurveTo(134, 26, 156, 8, 186, 18);
  x.bezierCurveTo(256, 40, 246, 180, 128, 250);
  const g = x.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, '#5fa43c');
  g.addColorStop(1, '#2f6a28');
  x.fillStyle = g;
  x.fill();
  x.strokeStyle = 'rgba(200,235,140,0.55)';
  x.lineWidth = 3;
  x.beginPath(); x.moveTo(128, 246); x.lineTo(128, 50); x.stroke();
  x.lineWidth = 1.6;
  for (let k = 0; k < 6; k++) {
    const y = 210 - k * 28;
    for (const s of [-1, 1]) { x.beginPath(); x.moveTo(128, y); x.quadraticCurveTo(128 + s * 40, y - 20, 128 + s * (70 - k * 4), y - 46); x.stroke(); }
  }
  return canvasTexture(c);
}

function glowTexture() {
  const c = makeCanvas(128, 128);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.32)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return canvasTexture(c);
}

/* ------------------------------------------------------------------ */
/*  Lots de géométrie fusionnés par matériau                           */
/* ------------------------------------------------------------------ */
const _c = new THREE.Color();
class Batch {
  constructor(uvScale = 0.25) { this.list = []; this.uvScale = uvScale; }
  add(g, color, { keepUV = false, shade = 1, base = null } = {}) {
    const p = g.attributes.position;
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.normal;
    if (!keepUV || !g.attributes.uv) {
      const uv = new Float32Array(p.count * 2);
      const s = this.uvScale;
      for (let i = 0; i < p.count; i++) {
        const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
        let u, v;
        if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); }
        else if (ax >= az) { u = p.getZ(i); v = p.getY(i); }
        else { u = p.getX(i); v = p.getY(i); }
        uv[i * 2] = u * s; uv[i * 2 + 1] = v * s;
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    _c.set(color).multiplyScalar(shade);
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = base === null ? 1 : 0.78 + 0.22 * smoothstep(0, 2.2, p.getY(i) - base);
      col[i * 3] = _c.r * k; col[i * 3 + 1] = _c.g * k; col[i * 3 + 2] = _c.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    for (const key of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(key)) g.deleteAttribute(key);
    }
    g.clearGroups();
    this.list.push(g);
    return g;
  }
  box(w, h, d, x, y, z, color, opts = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (opts.rx) g.rotateX(opts.rx);
    if (opts.rz) g.rotateZ(opts.rz);
    if (opts.ry) g.rotateY(opts.ry);
    g.translate(x, y, z);
    return this.add(g, color, opts);
  }
  cyl(rt, rb, h, x, y, z, color, seg = 16, opts = {}) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, opts.open ?? false);
    if (opts.rx) g.rotateX(opts.rx);
    if (opts.rz) g.rotateZ(opts.rz);
    if (opts.ry) g.rotateY(opts.ry);
    g.translate(x, y, z);
    return this.add(g, color, opts);
  }
  mesh(mat, { cast = true, receive = true } = {}) {
    const geo = mergeGeometries(this.list, false);
    for (const g of this.list) g.dispose();
    this.list.length = 0;
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = receive;
    return m;
  }
}

/** tube balayé le long d'une courbe, rayon variable radius(t) */
function sweep(curve, radius, tub = 32, rad = 8) {
  const frames = curve.computeFrenetFrames(tub, false);
  const pos = [], nor = [], uv = [], idx = [];
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i <= tub; i++) {
    const t = i / tub;
    curve.getPointAt(t, P);
    const r = radius(t);
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * Math.PI * 2;
      N.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a));
      pos.push(P.x + N.x * r, P.y + N.y * r, P.z + N.z * r);
      nor.push(N.x, N.y, N.z);
      uv.push(j / rad, t);
    }
  }
  for (let i = 0; i < tub; i++) {
    for (let j = 0; j < rad; j++) {
      const a = i * (rad + 1) + j, b = a + rad + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

function instanced(geo, mat, list, { cast = true, receive = true } = {}) {
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
  list.forEach((o, i) => {
    q.setFromEuler(e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, o.order ?? 'XYZ'));
    p.set(o.x, o.y, o.z);
    if (o.sv) s.copy(o.sv); else s.setScalar(o.s ?? 1);
    m.compose(p, q, s);
    im.setMatrixAt(i, m);
    if (o.c !== undefined) im.setColorAt(i, _c.set(o.c));
  });
  im.castShadow = cast;
  im.receiveShadow = receive;
  im.instanceMatrix.needsUpdate = true;
  im.computeBoundingSphere();
  return im;
}

/* ------------------------------------------------------------------ */
/*  Ciel à 10 000 m                                                    */
/* ------------------------------------------------------------------ */
const SKY = {
  zenith: new THREE.Color(0x0b3a96), mid: new THREE.Color(0x3d86e0),
  horizon: new THREE.Color(0xcfe2f6), below: new THREE.Color(0xe6eefa),
};
function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: {
      uZenith: { value: SKY.zenith }, uMid: { value: SKY.mid }, uHorizon: { value: SKY.horizon }, uBelow: { value: SKY.below },
      uSunDir: { value: SUN_DIR.clone() },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uZenith, uMid, uHorizon, uBelow, uSunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.16, h));
        col = mix(col, uZenith, smoothstep(0.12, 0.7, h));
        col = mix(col, uBelow, smoothstep(0.0, -0.06, h));
        float s = max(dot(d, uSunDir), 0.0);
        // soleil d'altitude : disque éclatant et large halo
        col += vec3(1.0, 0.94, 0.82) * (pow(s, 6.0) * 0.2 + pow(s, 90.0) * 0.5 + pow(s, 2400.0) * 7.0);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), mat);
  m.frustumCulled = false;
  m.renderOrder = -1;
  return m;
}

/* ------------------------------------------------------------------ */
/*  La mer blanche                                                     */
/* ------------------------------------------------------------------ */
function makeWhiteSea(fogColor) {
  const geo = new THREE.PlaneGeometry(4200, 4200, 220, 220);
  geo.rotateX(-Math.PI / 2);
  geo.translate(60, 0, 100);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIR.clone() },
      uFog: { value: fogColor.clone() },
      uDeep: { value: new THREE.Color(0x2a62c4) },
      uSky: { value: SKY.mid.clone() },
    },
    vertexShader: /* glsl */`
      uniform float uTime;
      varying vec3 vWorld;
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
        p.y += 0.25 * sin(p.x * 0.05 + uTime * 0.4) * sin(p.z * 0.043 - uTime * 0.3);
        vWorld = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform vec3 uSunDir, uFog, uDeep, uSky;
      varying vec3 vWorld;
      ${LAND_GLSL}
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      // bruit de valeur et ses dérivées analytiques (une seule lecture par octave)
      vec3 vnoised(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
        float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
        float k1 = b - a, k2 = c - a, k4 = a - b - c + d;
        return vec3(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * vec2(k1 + k4 * u.y, k2 + k4 * u.x));
      }
      // moutonnement : bosses arrondies (bruit à crêtes inversées), lentement charriées ; renvoie hauteur et pente
      float cloud(vec2 p, float detail, out vec2 grad) {
        vec2 q = p * 0.026 + vec2(uTime * 0.010, uTime * 0.004);
        float h = 0.0, a = 0.56, fr = 0.026;
        grad = vec2(0.0);
        for (int i = 0; i < 4; i++) {
          vec3 n = vnoised(q);
          float sg = n.x * 2.0 - 1.0;
          float b = 1.0 - abs(sg);
          vec2 db = -sign(sg) * 2.0 * n.yz;
          float w = a * (i < 2 ? 1.0 : detail);
          h += w * b * b;
          grad += w * 2.0 * b * db * fr;
          q = q * 2.03 + vec2(3.1, 1.7) + uTime * 0.006 * float(i);
          fr *= 2.03;
          a *= 0.5;
        }
        return h;
      }
      void main() {
        vec2 p = vWorld.xz;
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam);
        vec3 v = toCam / dist;
        float detail = exp(-dist * 0.004);
        vec2 grad;
        float h = cloud(p, detail, grad);
        float S = 8.5 * (0.35 + 0.65 * detail);
        vec3 n = normalize(vec3(-grad.x * S, 1.0, -grad.y * S));
        // lumière enveloppante : les creux virent au bleu ciel, les dômes au blanc chaud
        float diff = clamp(dot(n, uSunDir) * 0.55 + 0.45, 0.0, 1.0);
        vec3 col = mix(vec3(0.56, 0.66, 0.89), vec3(1.0, 0.985, 0.955), smoothstep(0.12, 0.95, diff));
        // grands moutons : de larges bourrelets plus clairs, des vallons plus bleutés
        float big = vnoise(p * 0.0075 + vec2(uTime * 0.002, 0.0));
        col *= (0.76 + 0.24 * smoothstep(0.15, 0.75, h)) * (0.92 + 0.1 * big);
        // reflets nacrés : une irisation discrète qui suit le relief et l'angle de vue
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        vec3 irid = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + h * 1.6 + fres * 0.8));
        col += (irid - 0.5) * 0.07 * (0.4 + fres);
        col = mix(col, vec3(0.86, 0.92, 1.0), fres * 0.35);
        float sp = max(dot(reflect(-v, n), uSunDir), 0.0);
        col += vec3(1.0, 0.95, 0.86) * (pow(sp, 22.0) * 0.3 + pow(sp, 300.0) * 0.6);
        // trouées : loin des côtes, la mer s'ouvre sur le bleu du vide
        float sd = landSd(p);
        float hn = vnoise(p * 0.0045 + vec2(13.0, 7.0) + uTime * 0.0015) * 0.62 + vnoise(p * 0.013 + 3.0) * 0.38;
        float away = smoothstep(25.0, 90.0, sd);
        float hole = smoothstep(0.69, 0.76, hn) * away;
        float rim = smoothstep(0.61, 0.69, hn) * (1.0 - hole) * away;
        vec3 holeCol = mix(uSky, uDeep, smoothstep(0.72, 0.86, hn));
        col += rim * 0.06;
        col = mix(col, holeCol, hole * 0.88);
        // écume de nuage au rivage
        float foam = smoothstep(7.0, 0.0, sd) * (0.55 + 0.45 * vnoise(p * 0.35 + uTime * 0.25));
        col = mix(col, vec3(1.02, 1.02, 1.0), foam * 0.55);
        float fog = 1.0 - exp(-pow(dist * 0.00062, 1.6));
        col = mix(col, uFog, fog);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.receiveShadow = false;
  return mesh;
}

/* ------------------------------------------------------------------ */
/*  Terre ferme : Angel Beach (nuage) et Upper Yard (Vearth)            */
/* ------------------------------------------------------------------ */
function makeTerrain() {
  const X0 = -112, X1 = 252, Z0 = -24, Z1 = 272;
  const NX = 290, NZ = 236;
  const geo = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0, NX, NZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, groundHeight(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const nor = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const C = {
    cloud: new THREE.Color(0xfbfbfd), cloudShade: new THREE.Color(0xdde6f4), cloudWarm: new THREE.Color(0xfff8ec),
    earth: new THREE.Color(0x8a6a44), moss: new THREE.Color(0x4e6c2c), mossLight: new THREE.Color(0x6f8a38),
    rock: new THREE.Color(0xa8875a), stone: new THREE.Color(0xcdb07a),
  };
  const t = new THREE.Color(), t2 = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const sd = landSd(x, z);
    const lump = 0.38 * Math.sin(x * 0.21) * Math.sin(z * 0.17) + 0.3 * Math.sin(x * 0.09 + z * 0.13);
    // nuage : creux bleutés, bosses blanc chaud
    t.copy(C.cloudShade).lerp(C.cloud, smoothstep(-0.5, 0.35, lump)).lerp(C.cloudWarm, smoothstep(10, 40, -sd) * 0.6);
    const u = uyIn(x, z);
    if (u > 2) {
      const k = smoothstep(3, 13, u);
      t2.copy(C.earth).lerp(C.moss, smoothstep(10, 22, u)).lerp(C.mossLight, smoothstep(0.2, 1, Math.sin(x * 0.11) * Math.sin(z * 0.09)) * 0.45 * smoothstep(14, 30, u));
      const steep = smoothstep(0.9, 0.65, nor.getY(i));
      t2.lerp(C.rock, steep * 0.8);
      t.lerp(t2, k);
    }
    // parvis de Shandora : dalles dorées sous la mousse
    const ds = Math.hypot(x - SH.x, z - SH.z);
    if (ds < SH.r + 4) t.lerp(C.stone, smoothstep(SH.r + 4, SH.r - 2, ds) * 0.7);
    if (y < 0.05) t.lerp(C.cloudShade, 0.4);
    colors[i * 3] = t.r; colors[i * 3 + 1] = t.g; colors[i * 3 + 2] = t.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.deleteAttribute('uv');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) / 6; uv[i * 2 + 1] = pos.getZ(i) / 6; }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const mat = new THREE.MeshStandardMaterial({
    map: grainTexture(5, '#f2f2f2', '255,255,255', '150,160,190', 1500, 0.1), vertexColors: true, roughness: 1, metalness: 0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

/* ------------------------------------------------------------------ */
/*  Volutes de nuage (instanciées) : rivages, ponton, îlots, cumulus     */
/* ------------------------------------------------------------------ */
function cloudMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, emissive: 0xa8bce0, emissiveIntensity: 0.24 });
  // liseré argenté : les bords des volutes s'éclairent, le nuage paraît moelleux
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      float cloudRim = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.2);
      totalEmissiveRadiance += vec3(0.95, 0.97, 1.0) * cloudRim * 0.42;`);
  };
  return m;
}

/** boule de nuage bosselée (chou-fleur) : sphère déformée par quelques ondes */
function puffGeometry(detail = 3) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.09 * Math.sin(x * 5.1 + 1.3) * Math.sin(y * 4.7 + 0.4) * Math.sin(z * 5.3)
      + 0.05 * Math.sin(x * 11 + z * 9.4) * Math.sin(y * 10.3 + 2.1) - 0.12 * Math.max(0, -y) ** 2;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** amas de boules de nuage autour de (x, y, z), étalé selon (sx, sz), haut de h */
function cluster(out, r, x, y, z, { n = 12, sx = 10, sz = 10, rad = [2, 4], h = 4, flat = 0.7 } = {}) {
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r());
    const px = x + Math.cos(a) * d * sx, pz = z + Math.sin(a) * d * sz;
    const s = mix(rad[0], rad[1], r()) * (1.15 - 0.5 * d);
    const py = y + (1 - d) * h * r();
    out.push({ x: px, y: py, z: pz, sv: new THREE.Vector3(s, s * flat, s * (0.9 + r() * 0.2)), ry: r() * 6.28 });
  }
}

function makePuffs() {
  const list = [];
  const r = rng(2024);
  // le long des rivages : le nuage tassé moutonne dans la mer blanche
  for (let i = 0; list.length < 420 && i < 40000; i++) {
    const x = -110 + r() * 360, z = -20 + r() * 290;
    const sd = landSd(x, z);
    if (Math.abs(sd + 0.5) > 2.5) continue;
    if (x > PIER.x0 - 6 && x < PIER.x1 + 6 && z < PIER.sz1 + 4) continue;   // dégager le ponton et le navire
    if (list.some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < 16)) continue;
    const s = 1.6 + r() * 2.4;
    list.push({ x, y: -0.2 + r() * 0.5, z, sv: new THREE.Vector3(s * 1.4, s * 0.42, s), ry: r() * 6.28 });
  }
  // flancs du ponton
  for (let x = PIER.x0 + 0.6; x < PIER.x1; x += 1.5 + r() * 0.6) {
    const s = 0.8 + r() * 0.4;
    list.push({ x, y: 0.7, z: PIER_Z + 0.7, sv: new THREE.Vector3(1.3 * s, 0.85 * s, 0.75), ry: r() * 6 });
    if (x + 0.8 > PIER.sx0 - 0.8 && x + 0.8 < PIER.sx1 + 0.8) continue;   // pas sur le passage vers la plage
    list.push({ x: x + 0.8, y: 0.8, z: PIER.z1 + 0.1, sv: new THREE.Vector3(1.4 * s, 0.9 * s, 1.0 * s), ry: r() * 6 });
  }
  for (let z = PIER.z1 + 1; z < PIER.sz1; z += 1.5 + r() * 0.6) {
    for (const x of [PIER.sx0 - 0.1, PIER.sx1 + 0.1]) { const s = 0.8 + r() * 0.45; list.push({ x, y: 0.65, z, sv: new THREE.Vector3(1.0 * s, 0.9 * s, 1.3 * s), ry: r() * 6 }); }
  }
  for (const x of [PIER.x0 - 0.1, PIER.x1 + 0.1]) for (let z = PIER_Z + 1.2; z < PIER.z1; z += 1.6) list.push({ x, y: 0.75, z, sv: new THREE.Vector3(1.1, 0.85, 1.1) });
  // nuages-îles posés sur la mer blanche
  const isles = [[-190, -150, 28], [-330, 60, 40], [240, -120, 24], [380, 40, 46], [-120, -330, 36], [120, -420, 50]];
  for (const [x, z, s] of isles) cluster(list, r, x, 0, z, { n: 16, sx: s, sz: s * 0.7, rad: [s * 0.22, s * 0.42], h: s * 0.3 });
  // cumulus sous l'horizon : des tours de nuage qui montent de la mer blanche
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2 + r() * 0.3;
    const d = 1050 + r() * 450;
    const x = 60 + Math.cos(a) * d, z = 100 + Math.sin(a) * d;
    const s = 70 + r() * 70;
    cluster(list, r, x, -20, z, { n: 12, sx: s * 1.4, sz: s * 0.8, rad: [s * 0.35, s * 0.6], h: s * (0.6 + r() * 1.0), flat: 0.8 });
  }
  return list;
}

/** nuages qui dérivent dans le ciel (chacun fusionné en un seul maillage) */
function makeSkyClouds(mat) {
  const r = rng(91);
  const out = [];
  const sphere = puffGeometry(3);
  for (let k = 0; k < 8; k++) {
    const parts = [];
    const n = 7 + Math.floor(r() * 6);
    const s = 18 + r() * 22;
    for (let i = 0; i < n; i++) {
      const g = sphere.clone();
      const rad = s * (0.35 + r() * 0.4);
      g.scale(rad, rad * 0.62, rad);
      g.translate((r() - 0.5) * s * 2.4, r() * s * 0.35, (r() - 0.5) * s * 1.1);
      parts.push(g);
    }
    const m = new THREE.Mesh(mergeGeometries(parts), mat);
    for (const g of parts) g.dispose();
    const a = r() * Math.PI * 2, d = 260 + r() * 560;
    m.userData = { x: 60 + Math.cos(a) * d, z: 100 + Math.sin(a) * d, y: 70 + r() * 160, sp: 1.2 + r() * 1.6 };
    m.position.set(m.userData.x, m.userData.y, m.userData.z);
    out.push(m);
  }
  sphere.dispose();
  return out;
}

/* ------------------------------------------------------------------ */
/*  Palmiers d'Angel Beach : troncs fins et souples                     */
/* ------------------------------------------------------------------ */
function makePalms(spots, colliders) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.15, 4, 0), new THREE.Vector3(0.6, 8, 0), new THREE.Vector3(1.4, 11.4, 0),
  ]);
  const trunk = sweep(curve, (t) => 0.22 * (1 - 0.4 * t), 28, 7);
  const tc = new Float32Array(trunk.attributes.position.count * 3);
  for (let i = 0; i < trunk.attributes.position.count; i++) {
    const ring = Math.floor(i / 8);
    const k = ring % 2 ? 0.78 : 1;
    tc[i * 3] = 0.56 * k; tc[i * 3 + 1] = 0.42 * k; tc[i * 3 + 2] = 0.28 * k;
  }
  trunk.setAttribute('color', new THREE.BufferAttribute(tc, 3));
  const top = curve.getPointAt(1);
  const fronds = [];
  const FL = 4.4;
  for (let k = 0; k < 14; k++) {
    const g = new THREE.PlaneGeometry(1.3, FL, 1, 10);
    const p = g.attributes.position;
    const up = k < 4 ? 0.8 : 0.35;
    for (let i = 0; i < p.count; i++) {
      const s = p.getY(i) / FL + 0.5;
      const along = s * FL;
      p.setXYZ(i, p.getX(i) * (0.3 + 0.7 * Math.sin(Math.min(1, s * 1.2) * Math.PI * 0.9)), up * along - 0.66 * along * along / FL * 1.5, along);
    }
    g.computeVertexNormals();
    g.rotateY((k / 14) * Math.PI * 2 + (k % 3) * 0.3);
    fronds.push(g);
  }
  const crown = mergeGeometries(fronds);
  crown.translate(top.x, top.y, top.z);
  const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const frondMat = new THREE.MeshStandardMaterial({ map: frondTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7 });
  const r = rng(808);
  const list = spots.map((sp) => {
    const s = (sp.s ?? 1) * (0.8 + r() * 0.4);
    if (!sp.noCollide) colliders.circles.push({ x: sp.x, z: sp.z, r: 0.35 });
    return { x: sp.x, y: groundHeight(sp.x, sp.z) - 0.2, z: sp.z, s, ry: sp.ry ?? r() * Math.PI * 2 };
  });
  return [instanced(trunk, trunkMat, list), instanced(crown, frondMat, list)];
}

/* ------------------------------------------------------------------ */
/*  Maisons rondes d'Angel Beach                                        */
/* ------------------------------------------------------------------ */
const WALL_COLORS = [0xfff6e6, 0xfdf0dc, 0xf6f3ff, 0xfff1ea, 0xf1f8ef, 0xfdf5d8];
const ROOF_COLORS = [0x8fc4ec, 0xf2a28c, 0xf6d36e, 0x9fd8bf, 0xc6b2ea, 0xffffff, 0x7fb3e6];
const BAND_COLORS = [0x4f8fd0, 0xe0705a, 0xd9a637, 0x3fa58a];
const DARK = 0x3c4458, WOOD = 0x9a7a54;

function buildHouse(W, R, list, colliders, r, x, z, rad) {
  const g = Math.min(groundHeight(x - rad, z), groundHeight(x + rad, z), groundHeight(x, z - rad), groundHeight(x, z + rad));
  const h = 2.8 + r() * 1.6;
  const face = Math.atan2(-z + 2, -x + 8);   // la porte regarde vers le ponton
  const wall = WALL_COLORS[Math.floor(r() * WALL_COLORS.length)];
  const band = BAND_COLORS[Math.floor(r() * BAND_COLORS.length)];
  W.cyl(rad, rad * 1.04, h + 1, x, g - 1 + (h + 1) / 2, z, wall, 32, { shade: 0.97 + r() * 0.04, base: g });
  // soubassement et bandeau peints
  W.cyl(rad * 1.05 + 0.03, rad * 1.06 + 0.03, 0.5, x, g + 0.2, z, band, 32, { shade: 0.9 });
  W.cyl(rad + 0.04, rad + 0.04, 0.22, x, g + h - 0.45, z, band, 32);
  // corniche, coupole basse et lanternon
  W.cyl(rad + 0.3, rad + 0.3, 0.32, x, g + h + 0.1, z, 0xffffff, 32);
  const roofCol = ROOF_COLORS[Math.floor(r() * ROOF_COLORS.length)];
  const rh = 0.45 + r() * 0.15;
  const roof = new THREE.SphereGeometry(rad + 0.35, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  roof.scale(1, rh, 1);
  roof.translate(x, g + h + 0.22, z);
  R.add(roof, roofCol);
  // un second dôme plus petit, en lanternon
  const lr = rad * 0.38;
  W.cyl(lr, lr, 0.7, x, g + h + 0.22 + (rad + 0.35) * rh - 0.1, z, wall, 20);
  const lant = new THREE.SphereGeometry(lr + 0.1, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  lant.scale(1, 0.7, 1);
  lant.translate(x, g + h + 0.22 + (rad + 0.35) * rh + 0.25, z);
  R.add(lant, roofCol);
  const tip = new THREE.SphereGeometry(0.16, 10, 6);
  tip.translate(x, g + h + 0.22 + (rad + 0.35) * rh + 0.25 + (lr + 0.1) * 0.7 + 0.1, z);
  R.add(tip, 0xf2c94c);
  // porte en arc et hublots ronds
  const dx = Math.cos(face), dz = Math.sin(face);
  const px = x + dx * (rad + 0.02), pz = z + dz * (rad + 0.02);
  const ry = -face + Math.PI / 2;
  W.box(1.1, 1.7, 0.16, px, g + 0.85, pz, DARK, { ry });
  W.cyl(0.55, 0.55, 0.16, px, g + 1.7, pz, DARK, 14, { rx: Math.PI / 2, ry });
  W.box(1.5, 0.14, 0.5, px + dx * 0.2, g + 2.45, pz + dz * 0.2, WOOD, { ry });
  for (const da of [-0.9, 0.9, 2.2, -2.2, Math.PI]) {
    if (r() < 0.25) continue;
    const a = face + da;
    const wx = x + Math.cos(a) * (rad + 0.03), wz = z + Math.sin(a) * (rad + 0.03);
    W.cyl(0.38, 0.38, 0.1, wx, g + h * 0.6, wz, 0xc9d6e6, 16, { rx: Math.PI / 2, ry: -a + Math.PI / 2 });
    W.cyl(0.29, 0.29, 0.14, wx, g + h * 0.6, wz, 0x2d4060, 16, { rx: Math.PI / 2, ry: -a + Math.PI / 2 });
  }
  // un bourrelet de nuage au pied, quelques volutes au bord du toit
  for (let k = 0; k < 7; k++) {
    const a = r() * Math.PI * 2;
    const s = 0.7 + r() * 0.6;
    list.push({ x: x + Math.cos(a) * (rad + 0.2), y: g + 0.1, z: z + Math.sin(a) * (rad + 0.2), sv: new THREE.Vector3(s * 1.3, s * 0.6, s) });
  }
  for (let k = 0; k < 4; k++) {
    const a = face + Math.PI * (0.5 + r()) ;
    const s = 0.5 + r() * 0.35;
    list.push({ x: x + Math.cos(a) * (rad + 0.15), y: g + h + 0.25, z: z + Math.sin(a) * (rad + 0.15), sv: new THREE.Vector3(s * 1.4, s * 0.7, s) });
  }
  colliders.circles.push({ x, z, r: rad + 0.15 });
}

/* ------------------------------------------------------------------ */
/*  La conque d'Angel Beach (un Dial géant, emblème de la plage)        */
/* ------------------------------------------------------------------ */
function conchGeometry() {
  // profil : apex pointu, spire en gradins, dernier tour renflé, canal siphonal
  const prof = [[0, 4.6], [0.3, 4.2], [0.62, 3.75], [0.7, 3.62], [1.02, 3.25], [1.1, 3.1], [1.5, 2.7], [1.62, 2.5], [1.95, 2.05], [2.0, 1.6], [1.85, 1.05], [1.45, 0.6], [0.9, 0.25], [0.45, -0.25], [0.22, -0.7], [0, -0.85]];
  const shell = new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 36);
  // côte spirale qui suit la spire
  const pts = [];
  for (let i = 0; i <= 120; i++) {
    const t = i / 120;
    const y = 4.3 - t * 2.6;
    let rr = 0;
    for (let k = 0; k < prof.length - 1; k++) {
      const [r0, y0] = prof[k], [r1, y1] = prof[k + 1];
      if (y <= y0 && y >= y1) { rr = mix(r0, r1, (y0 - y) / (y0 - y1)); break; }
    }
    const a = t * Math.PI * 2 * 3.2;
    pts.push(new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr));
  }
  const ridge = sweep(new THREE.CatmullRomCurve3(pts), (t) => 0.08 + 0.12 * t, 120, 6);
  // ouverture : une lèvre rosée, évasée, sur le flanc
  const lip = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  lip.scale(0.55, 0.2, 1.25);
  lip.rotateZ(Math.PI / 2);
  lip.translate(1.92, 1.15, 0);
  return [shell, ridge, lip];
}

/* ------------------------------------------------------------------ */
/*  Upper Yard : arbres géants, sous-bois, lianes                       */
/* ------------------------------------------------------------------ */
function trunkGeometry() {
  const prof = [[1.9, -0.02], [1.55, 0.01], [1.15, 0.035], [1.0, 0.07], [0.9, 0.2], [0.8, 0.45], [0.7, 0.72], [0.6, 0.9], [0.5, 1.0]];
  const g = new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 18);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    // contreforts : arêtes radiales au pied
    const butt = 1 + 0.45 * Math.pow(Math.max(0, Math.cos(a * 5)), 3) * (1 - smoothstep(0, 0.12, y));
    const groove = 1 + 0.04 * Math.sin(a * 13);
    p.setX(i, x * butt * groove); p.setZ(i, z * butt * groove);
    const k = 0.82 + 0.18 * Math.sin(a * 13);
    const moss = smoothstep(0.12, 0, y) * 0.6;
    col[i * 3] = mix(0.46, 0.3, moss) * k; col[i * 3 + 1] = mix(0.36, 0.42, moss) * k; col[i * 3 + 2] = mix(0.26, 0.2, moss) * k;
  }
  g.computeVertexNormals();
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function canopyGeometry() {
  const r = rng(77);
  const parts = [];
  const base = puffGeometry(2);
  for (let i = 0; i < 12; i++) {
    const g = base.clone();
    const a = r() * Math.PI * 2, d = i === 0 ? 0 : 0.3 + r() * 0.65;
    const s = i === 0 ? 0.62 : 0.3 + r() * 0.28;
    g.scale(s, s * 0.82, s);
    g.translate(Math.cos(a) * d, (r() - 0.4) * 0.55 + (i === 0 ? 0.2 : 0) + (0.8 - d) * 0.25, Math.sin(a) * d);
    parts.push(g);
  }
  const g = mergeGeometries(parts);
  // dessous à l'ombre, dessus éclairé par le ciel
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = 0.55 + 0.45 * smoothstep(-0.5, 0.55, p.getY(i));
    col[i * 3] = k * 0.95; col[i * 3 + 1] = k; col[i * 3 + 2] = k * 0.85;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function makeJungle(colliders) {
  const r = rng(4711);
  const trees = [];
  const pathSd = (x, z) => capSd(x, z, { ax: 92, az: 136, bx: SH.x - 6, bz: SH.z - 22, r: 6 });
  const free = (x, z, rad) => {
    const u = uyIn(x, z);
    if (u < 5 + rad) return false;
    if (Math.hypot(x - SH.x, z - SH.z) < SH.r + 9 + rad) return false;
    if (Math.hypot(x - GJ.x, z - GJ.z) < 20 + rad) return false;
    if (pathSd(x, z) < rad + 2) return false;
    return !trees.some((t) => Math.hypot(t.x - x, t.z - z) < (t.rad + rad) * 1.7 + 3.5);
  };
  // arbres géants
  for (let i = 0; trees.length < 64 && i < 8000; i++) {
    const x = UY.x + (r() - 0.5) * UY.rx * 2, z = UY.z + (r() - 0.5) * UY.rz * 2;
    const rad = 2.2 + r() * 2.2;
    if (!free(x, z, rad)) continue;
    // la canopée monte vers le cœur de l'île : silhouette en dôme
    trees.push({ x, z, rad, H: 28 + 46 * smoothstep(10, 58, uyIn(x, z)) + rad * 5 + r() * 10 });
  }
  // arbres moyens pour combler
  for (let i = 0; trees.length < 230 && i < 12000; i++) {
    const x = UY.x + (r() - 0.5) * UY.rx * 2, z = UY.z + (r() - 0.5) * UY.rz * 2;
    const rad = 0.8 + r() * 0.9;
    if (uyIn(x, z) < 5 + rad || !free(x, z, rad)) continue;
    trees.push({ x, z, rad, H: 14 + 20 * smoothstep(4, 40, uyIn(x, z)) + r() * 8 });
  }
  const trunkList = [], canopyList = [];
  for (const t of trees) {
    const y = groundHeight(t.x, t.z) - 0.6;
    trunkList.push({ x: t.x, y, z: t.z, sv: new THREE.Vector3(t.rad, t.H, t.rad), ry: r() * 6.28, rx: (r() - 0.5) * 0.05, rz: (r() - 0.5) * 0.05, c: new THREE.Color().setHSL(0.07 + r() * 0.04, 0.2 + r() * 0.15, 0.55 + r() * 0.25) });
    const C = t.H * (0.3 + r() * 0.08);
    const hue = 0.2 + r() * 0.12, light = 0.13 + r() * 0.1;
    canopyList.push({ x: t.x, y: y + t.H * 0.97, z: t.z, sv: new THREE.Vector3(C, C * (0.72 + r() * 0.15), C), ry: r() * 6.28, c: new THREE.Color().setHSL(hue, 0.45 + r() * 0.2, light) });
    // les géants portent un second étage de feuillage, plus bas
    if (t.H > 40) canopyList.push({ x: t.x + (r() - 0.5) * 6, y: y + t.H * (0.72 + r() * 0.08), z: t.z + (r() - 0.5) * 6, sv: new THREE.Vector3(C * 0.7, C * 0.45, C * 0.7), ry: r() * 6.28, c: new THREE.Color().setHSL(hue + 0.02, 0.5, light * 0.9) });
    colliders.circles.push({ x: t.x, z: t.z, r: t.rad * 1.25 });
    t.y = y;
  }
  // sous-bois : buissons
  const bushes = [];
  for (let i = 0; bushes.length < 420 && i < 12000; i++) {
    const x = UY.x + (r() - 0.5) * UY.rx * 2, z = UY.z + (r() - 0.5) * UY.rz * 2;
    const u = uyIn(x, z);
    if (u < 4 || Math.hypot(x - SH.x, z - SH.z) < SH.r + 2 || pathSd(x, z) < 1.5) continue;
    if (Math.abs(x - PLAT.x) < PLAT.hx + 2 && z > STAIR.z0 - 2 && z < PLAT.z + PLAT.hz + 2) continue;
    // à la lisière, une haie dense et haute ; plus loin, des touffes éparses
    const rim = 1 - smoothstep(8, 20, u);
    if (rim < 0.2 && r() < 0.45) continue;
    const s = (1.2 + r() * 2.4) * (1 + rim * 1.4);
    bushes.push({ x, y: groundHeight(x, z) + s * 0.2, z, sv: new THREE.Vector3(s, s * 0.7, s), ry: r() * 6.28, c: new THREE.Color().setHSL(0.22 + r() * 0.08, 0.5, 0.15 + r() * 0.08) });
  }
  const barkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, map: grainTexture(9, '#dadada', '255,255,255', '40,30,20', 12000) });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.8 });
  const bushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });
  const canopyGeo = canopyGeometry();
  const bushGeo = puffGeometry(1);
  return {
    trees,
    meshes: [instanced(trunkGeometry(), barkMat, trunkList), instanced(canopyGeo, leafMat, canopyList), instanced(bushGeo, bushMat, bushes, { cast: false })],
  };
}

function makeLianas(trees, extra) {
  const r = rng(303);
  const parts = [];
  const big = trees.filter((t) => t.H > 40);
  for (let k = 0; k < big.length; k++) {
    const a = big[k];
    // vers l'arbre voisin le plus proche : une liane en guirlande
    let best = null, bd = 1e9;
    for (const b of big) {
      if (b === a) continue;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d < bd) { bd = d; best = b; }
    }
    if (best && bd < 60) {
      const ya = a.y + a.H * (0.6 + r() * 0.25), yb = best.y + best.H * (0.6 + r() * 0.25);
      const pa = new THREE.Vector3(a.x, ya, a.z), pb = new THREE.Vector3(best.x, yb, best.z);
      const m = pa.clone().lerp(pb, 0.5); m.y -= bd * (0.35 + r() * 0.2);
      parts.push(sweep(new THREE.QuadraticBezierCurve3(pa, m, pb), () => 0.14 + r() * 0.05, 18, 5));
    }
    // lianes pendantes jusqu'au sol
    for (let j = 0; j < 2; j++) {
      const ang = r() * 6.28, off = a.rad * (0.9 + r() * 2.5);
      const x = a.x + Math.cos(ang) * off, z = a.z + Math.sin(ang) * off;
      const top = new THREE.Vector3(x, a.y + a.H * (0.75 + r() * 0.2), z);
      const bot = new THREE.Vector3(x + (r() - 0.5) * 2, groundHeight(x, z) + 0.3, z + (r() - 0.5) * 2);
      const m = top.clone().lerp(bot, 0.5); m.x += (r() - 0.5) * 3; m.z += (r() - 0.5) * 3;
      parts.push(sweep(new THREE.QuadraticBezierCurve3(top, m, bot), (t) => 0.09 + 0.05 * t, 14, 4));
    }
  }
  for (const c of extra) parts.push(sweep(c, () => 0.09, 14, 4));
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x4a5a26, roughness: 0.9 }));
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/* ------------------------------------------------------------------ */
/*  Giant Jack : trois tiges de haricot tressées jusqu'au ciel          */
/* ------------------------------------------------------------------ */
/** axe du Giant Jack à l'altitude y */
const jackAxis = (y, out = new THREE.Vector3()) => out.set(GJ.x + Math.sin(y * 0.011) * 9 - y * 0.02, y, GJ.z + Math.sin(y * 0.014 + 1) * 7 - y * 0.03);

function makeGiantJack(leafList) {
  const B = new Batch(0.2);
  const base = groundHeight(GJ.x, GJ.z) - 2;
  const r = rng(1234);
  for (let s = 0; s < 3; s++) {
    const pts = [];
    const a0 = (s / 3) * Math.PI * 2;
    for (let i = 0; i <= 48; i++) {
      const y = base + (GJ.top - 3 - base) * (i / 48);
      const c = jackAxis(y);
      const R = mix(7.5, 2.8, i / 48);
      const a = a0 + y * 0.034;
      pts.push(new THREE.Vector3(c.x + Math.cos(a) * R, y, c.z + Math.sin(a) * R));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const g = sweep(curve, (t) => mix(5.2, 2.0, t) * (1 + 0.08 * Math.sin(t * 60)), 220, 14);
    B.add(g, s === 1 ? 0x6a9a3c : 0x5c8f36, { keepUV: true });
    // feuilles le long de la tige
    for (let k = 0; k < 22; k++) {
      const t = 0.06 + (k / 22) * 0.88;
      const p = curve.getPointAt(t);
      const c = jackAxis(p.y);
      const out = new THREE.Vector3(p.x - c.x, 0, p.z - c.z).normalize();
      const sc = mix(12, 6, t) * (0.8 + r() * 0.4);
      leafList.push({ x: p.x + out.x * 2.5, y: p.y, z: p.z + out.z * 1.5, s: sc, ry: Math.atan2(out.x, out.z) + (r() - 0.5) * 0.6, rx: -0.3 - r() * 0.5, order: 'YXZ' });
    }
  }
  // racines qui plongent dans la terre d'Upper Yard
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + r() * 0.4;
    const p0 = jackAxis(base + 10).add(new THREE.Vector3(Math.cos(a) * 3, 0, Math.sin(a) * 3));
    const x2 = GJ.x + Math.cos(a) * (18 + r() * 6), z2 = GJ.z + Math.sin(a) * (18 + r() * 6);
    const p2 = new THREE.Vector3(x2, groundHeight(x2, z2) - 1.2, z2);
    const p1 = p0.clone().lerp(p2, 0.5); p1.y += 2.5;
    B.add(sweep(new THREE.QuadraticBezierCurve3(p0, p1, p2), (t) => mix(2.6, 0.6, t), 20, 8), 0x557f33, { keepUV: true });
  }
  return B;
}

function leafGeometry() {
  const g = new THREE.PlaneGeometry(1, 1, 4, 4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), v = p.getY(i) + 0.5;
    // la feuille part de la tige (origine), s'incurve en gouttière et retombe
    p.setXYZ(i, x, 0.35 * v - 0.5 * v * v + 0.3 * x * x, v);
  }
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------------ */
/*  Shandora : parvis, temple, colonnes, murs gravés                    */
/* ------------------------------------------------------------------ */
const STONE = [0xdcb873, 0xd0a964, 0xc69c58, 0xe2c385, 0xbf9352];

function buildShandora(S, colliders, vines) {
  const y0 = SH_Y;
  const r = rng(616);
  const stone = () => STONE[Math.floor(r() * STONE.length)];
  // dallage du parvis
  const pave = new THREE.CircleGeometry(SH.r, 48);
  pave.rotateX(-Math.PI / 2);
  pave.translate(SH.x, y0 + 0.04, SH.z);
  S.add(pave, 0xcfb27a, { shade: 0.92 });
  // l'estrade du temple et sa corniche
  S.box(PLAT.hx * 2, PLAT.h + 2, PLAT.hz * 2, PLAT.x, y0 - 2 + (PLAT.h + 2) / 2, PLAT.z, 0xd4ad68, { base: y0 });
  S.box(PLAT.hx * 2 + 0.8, 0.5, PLAT.hz * 2 + 0.8, PLAT.x, y0 + PLAT.h - 0.2, PLAT.z, 0xe2c386);
  for (let k = 0; k < 3; k++) S.box(PLAT.hx * 2 + 1.6 - k * 0.6, 0.8, PLAT.hz * 2 + 1.6 - k * 0.6, PLAT.x, y0 + 0.4 + k * 0.8, PLAT.z, 0xc89d5a);
  // grand escalier
  const n = 13;
  for (let i = 0; i < n; i++) {
    const z0 = mix(STAIR.z0, STAIR.z1, i / n), z1 = mix(STAIR.z0, STAIR.z1, (i + 1) / n);
    const top = y0 + PLAT.h * (i + 1) / n;
    S.box(STAIR.hw * 2, top - y0 + 0.2, z1 - z0 + 0.02, PLAT.x, (top + y0 - 0.2) / 2, (z0 + z1) / 2, i % 2 ? 0xd8b676 : 0xcfa96a);
  }
  // rampes de l'escalier, couronnées de têtes de serpent stylisées
  for (const sx of [-1, 1]) {
    const x = PLAT.x + sx * (STAIR.hw + 0.6);
    const len = STAIR.z1 - STAIR.z0;
    const g = new THREE.BoxGeometry(1.2, 1.2, len + 1.5);
    g.rotateX(-Math.atan2(PLAT.h, len));
    g.translate(x, y0 + PLAT.h / 2 + 0.7, (STAIR.z0 + STAIR.z1) / 2);
    S.add(g, 0xc79a55);
    S.box(1.6, 1.8, 1.8, x, y0 + 0.9, STAIR.z0 - 0.4, 0xbf9352);
    colliders.rects.push({ x0: x - 0.7, x1: x + 0.7, z0: STAIR.z0 - 1.4, z1: STAIR.z1 });
  }
  // colonnade du temple (certaines brisées)
  const column = (x, z, h, broken) => {
    const g = groundHeight(x, z);
    S.cyl(1.25, 1.25, 0.6, x, g + 0.3, z, 0xc89d5a, 16);
    const hh = broken ? h * (0.35 + r() * 0.45) : h;
    for (let k = 0, y = g + 0.6; y < g + 0.6 + hh - 0.05; k++) {
      const dh = Math.min(1.5, g + 0.6 + hh - y);
      S.cyl(0.92, 0.95, dh, x, y + dh / 2, z, stone(), 14, { ry: r() * 6 });
      y += dh;
    }
    if (!broken) {
      S.box(2.4, 0.5, 2.4, x, g + 0.6 + hh + 0.25, z, 0xdcb873);
      S.box(2.8, 0.6, 2.8, x, g + 0.6 + hh + 0.8, z, 0xd4ad68);
    } else if (r() < 0.8) {
      // tambours tombés au pied
      const a = r() * 6.28, d = 2.5 + r() * 2;
      const fx = x + Math.cos(a) * d, fz = z + Math.sin(a) * d;
      S.cyl(0.92, 0.92, 1.4, fx, groundHeight(fx, fz) + 0.75, fz, stone(), 14, { rz: Math.PI / 2, ry: r() * 6 });
      colliders.circles.push({ x: fx, z: fz, r: 0.9 });
    }
    colliders.circles.push({ x, z, r: 1.2 });
    return g + 0.6 + hh;
  };
  const tops = [];
  for (let k = 0; k < 6; k++) {
    const x = PLAT.x - PLAT.hx + 2.2 + k * ((PLAT.hx * 2 - 4.4) / 5);
    tops.push({ x, y: column(x, PLAT.z + PLAT.hz - 2, 10, k === 1 || k === 4), z: PLAT.z + PLAT.hz - 2 });
  }
  for (const sx of [-1, 1]) column(PLAT.x + sx * (PLAT.hx - 2.2), PLAT.z - PLAT.hz + 2.2, 8, sx > 0);
  // anneau de colonnes autour du parvis, laissant l'entrée libre
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2 + 0.1;
    const x = SH.x + Math.cos(a) * (SH.r - 2.5), z = SH.z + Math.sin(a) * (SH.r - 2.5);
    if (z < SH.z - 8 && Math.abs(x - SH.x) < 16) continue;   // entrée vers l'isthme
    if (Math.abs(x - PLAT.x) < PLAT.hx + 2 && z > PLAT.z - PLAT.hz - 2) continue;
    const top = column(x, z, 7 + r() * 4, r() < 0.45);
    if (r() < 0.5) {
      const p = new THREE.Vector3(x, top - 0.2, z);
      vines.push(new THREE.QuadraticBezierCurve3(p, p.clone().add(new THREE.Vector3(1, -top * 0.2 + SH_Y * 0.2, 0.5)), new THREE.Vector3(x + 1.5, SH_Y + 0.2, z + 0.8)));
    }
  }
  // murs gravés en ruine : arcs de cercle derrière la place
  const wall = (a0, a1, rad, H) => {
    const steps = Math.ceil(((a1 - a0) * rad) / 2.2);
    for (let k = 0; k < steps; k++) {
      const a = mix(a0, a1, (k + 0.5) / steps);
      const x = SH.x + Math.cos(a) * rad, z = SH.z + Math.sin(a) * rad;
      const g = groundHeight(x, z);
      const ruin = Math.sin(k * 0.9 + a0 * 3) * 0.5 + 0.5;
      const h = H * (0.35 + 0.65 * (ruin > 0.25 ? 1 : ruin * 2)) - (r() < 0.25 ? r() * 2 : 0);
      S.box(((a1 - a0) * rad) / steps + 0.08, h + 2, 1.6, x, g - 2 + (h + 2) / 2, z, stone(), { ry: -a + Math.PI / 2, base: g });
      colliders.circles.push({ x, z, r: 1.3 });
      if (r() < 0.2) {
        const p = new THREE.Vector3(x, g + h, z);
        vines.push(new THREE.QuadraticBezierCurve3(p, p.clone().add(new THREE.Vector3(0.3, -h * 0.5, 1.4)), new THREE.Vector3(x + 0.4, g + 0.2, z + 1.2)));
      }
    }
  };
  wall(0.35, 1.25, SH.r + 3, 7);
  wall(1.9, 2.75, SH.r + 3, 6);
  wall(-0.55, 0.05, SH.r + 3.5, 5);
  // porte monumentale vers l'isthme
  const gate = (x, z) => {
    const g = groundHeight(x, z);
    for (const sz of [-5, 5]) {
      S.box(2.4, 10, 2.4, x, g + 4.4, z + sz, 0xd0a964, { base: g });
      S.box(3.0, 0.7, 3.0, x, g + 0.35, z + sz, 0xc89d5a);
      colliders.circles.push({ x, z: z + sz, r: 1.7 });
    }
    S.box(2.8, 1.8, 14, x, g + 10.2, z, 0xdcb873);
    S.box(2.2, 1.0, 9, x, g + 11.6, z, 0xd4ad68);
  };
  gate(SH.x - 24, SH.z - 23);
  // autel solaire sur l'estrade
  S.cyl(2.2, 2.6, 1.2, PLAT.x, SH_Y + PLAT.h + 0.6, PLAT.z, 0xe2c386, 24);
  S.cyl(1.6, 1.6, 2.6, PLAT.x, SH_Y + PLAT.h + 2.5, PLAT.z, 0xd8b676, 24);
  colliders.circles.push({ x: PLAT.x, z: PLAT.z, r: 2.6 });
  // blocs épars dans la jungle
  for (let i = 0; i < 24; i++) {
    const a = r() * 6.28, d = SH.r + 4 + r() * 20;
    const x = SH.x + Math.cos(a) * d, z = SH.z + Math.sin(a) * d;
    if (uyIn(x, z) < 12) continue;
    const s = 1 + r() * 1.6;
    S.box(s * 1.6, s, s, x, groundHeight(x, z) + s * 0.35, z, stone(), { ry: r() * 6, rz: (r() - 0.5) * 0.4 });
    colliders.circles.push({ x, z, r: s });
  }
  return tops;
}

/* ------------------------------------------------------------------ */
/*  La Cloche d'or, au sommet du Giant Jack                             */
/* ------------------------------------------------------------------ */
function bellGeometry() {
  const prof = [[0, 0.02], [0.8, 0], [1.25, -0.25], [1.5, -0.9], [1.6, -1.9], [1.75, -3.0], [2.1, -3.9], [2.6, -4.6], [2.9, -4.95], [2.95, -5.1], [2.7, -5.05], [2.3, -4.75]];
  return new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), 40);
}

function buildBellTop(S, G, puffList, r) {
  const top = jackAxis(GJ.top);
  // nuage sommital
  cluster(puffList, r, top.x, top.y - 3, top.z, { n: 34, sx: 26, sz: 22, rad: [4, 8.5], h: 3, flat: 0.55 });
  // socle de Shandora haute et portique de la cloche
  const y = top.y + 1.2;
  S.box(20, 2.4, 14, top.x, y - 0.4, top.z, 0xcfa96a);
  S.box(16, 0.8, 10, top.x, y + 1.2, top.z, 0xdcb873);
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 7; k++) S.cyl(1.0, 1.05, 1.6, top.x + sx * 5.2, y + 1.6 + k * 1.6 + 0.8, top.z, STONE[(k + (sx > 0 ? 1 : 0)) % STONE.length], 14);
    S.box(2.6, 0.6, 2.6, top.x + sx * 5.2, y + 1.6 + 7 * 1.6 + 0.3, top.z, 0xe2c386);
  }
  const ly = y + 1.6 + 7 * 1.6 + 1.3;
  S.box(14.5, 1.6, 2.4, top.x, ly, top.z, 0xd8b676);
  // colonnes brisées autour
  for (const [dx, dz, h] of [[-8.5, -5, 3.5], [8.5, -5.5, 5], [-8, 5.5, 6.5], [8.8, 5, 2.2]]) S.cyl(0.85, 0.9, h, top.x + dx, y + 1.6 + h / 2, top.z + dz, STONE[Math.floor(r() * STONE.length)], 14);
  // la cloche elle-même (pivot sous le linteau)
  const bell = new THREE.Group();
  bell.position.set(top.x, ly - 0.8, top.z);
  return { bell, top, lintelY: ly };
}

/* ------------------------------------------------------------------ */
/*  Milky Road : un ruban de nuage qui file vers le sommet              */
/* ------------------------------------------------------------------ */
function makeMilkyRoad(fogColor, end) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(560, -16, 520), new THREE.Vector3(430, 30, 560), new THREE.Vector3(290, 105, 500),
    new THREE.Vector3(215, 175, 380), new THREE.Vector3(end.x + 12, end.y - 3, end.z + 26),
  ]);
  const N = 260, RING = 14, W = 13, T = 2.6;
  const frames = curve.computeFrenetFrames(N, false);
  const pos = [], nor = [], uv = [], idx = [];
  const P = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), tan = new THREE.Vector3();
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    curve.getPointAt(t, P);
    tan.copy(frames.tangents[i]);
    side.crossVectors(tan, THREE.Object3D.DEFAULT_UP).normalize();
    up.crossVectors(side, tan).normalize();
    const w = W * (0.6 + 0.4 * smoothstep(0, 0.1, t)) * (1 + 0.12 * Math.sin(t * 40));
    for (let j = 0; j <= RING; j++) {
      const a = (j / RING) * Math.PI * 2;
      const cx = Math.cos(a), cy = Math.sin(a);
      // section en coussin : dessus bombé, dessous plus plat
      const yy = cy > 0 ? cy * T : cy * T * 0.5;
      pos.push(P.x + side.x * cx * w + up.x * yy, P.y + side.y * cx * w + up.y * yy, P.z + side.z * cx * w + up.z * yy);
      const nx = side.x * cx / w + up.x * cy / T, ny = side.y * cx / w + up.y * cy / T, nz = side.z * cx / w + up.z * cy / T;
      const l = Math.hypot(nx, ny, nz);
      nor.push(nx / l, ny / l, nz / l);
      uv.push(t, j / RING);
    }
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < RING; j++) {
      const a = i * (RING + 1) + j, b = a + RING + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uSunDir: { value: SUN_DIR.clone() }, uFog: { value: fogColor.clone() } },
    vertexShader: /* glsl */`
      varying vec3 vN; varying vec2 vUv; varying vec3 vWorld;
      void main() {
        vUv = uv;
        vN = normalize(mat3(modelMatrix) * normal);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uSunDir, uFog;
      varying vec3 vN; varying vec2 vUv; varying vec3 vWorld;
      void main() {
        float diff = clamp(dot(normalize(vN), uSunDir) * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(vec3(0.66, 0.76, 0.93), vec3(1.0, 0.99, 0.96), diff);
        // le courant file le long du ruban
        float flow = sin(vUv.x * 900.0 - uTime * 2.2 + sin(vUv.y * 12.56) * 1.5) * 0.5 + 0.5;
        col += flow * 0.05 * smoothstep(0.2, 0.5, vUv.y) * smoothstep(0.8, 0.5, vUv.y);
        float dist = length(cameraPosition - vWorld);
        col = mix(col, uFog, 1.0 - exp(-pow(dist * 0.0007, 1.5)));
        // bords effilochés : le ruban se dissout en vapeur sur ses flancs
        float edge = abs(cos(vUv.y * 6.2831));
        float fray = 0.5 + 0.5 * sin(vUv.x * 1400.0 + sin(vUv.x * 300.0 + uTime * 0.6) * 3.0);
        float alpha = 1.0 - smoothstep(0.55 - fray * 0.2, 1.0, edge);
        gl_FragColor = vec4(col, alpha * smoothstep(0.0, 0.03, vUv.x));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  mat.side = THREE.DoubleSide;
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.userData.curve = curve;
  return m;
}

/* ------------------------------------------------------------------ */
/*  Wavers : petites embarcations à Dial qui glissent sur la mer blanche */
/* ------------------------------------------------------------------ */
function makeWaver(glowTex, tint) {
  const B = new Batch(1);
  const hull = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  hull.scale(1.7, 0.45, 0.62);
  hull.translate(0, 0.3, 0);
  B.add(hull, 0xf4f0e6, { keepUV: true });
  const deck = new THREE.CylinderGeometry(1, 1, 0.08, 18);
  deck.scale(1.72, 1, 0.64);
  deck.translate(0, 0.32, 0);
  B.add(deck, tint, { keepUV: true });
  // nez effilé, un peu relevé
  const prow = new THREE.SphereGeometry(1, 14, 8);
  prow.scale(0.55, 0.2, 0.32);
  prow.rotateZ(0.35);
  prow.translate(1.5, 0.45, 0);
  B.add(prow, tint, { keepUV: true });
  // moteur à Dial (une conque) à l'arrière
  const dial = new THREE.SphereGeometry(0.34, 12, 8);
  dial.scale(1.3, 0.9, 0.9);
  dial.translate(-1.45, 0.5, 0);
  B.add(dial, 0xf2d7c2, { keepUV: true });
  // le pilote : robe blanche, petites ailes dans le dos
  const body = new THREE.CylinderGeometry(0.18, 0.28, 0.95, 10);
  body.translate(-0.3, 0.85, 0);
  B.add(body, 0xf7f4ee, { keepUV: true });
  const head = new THREE.SphereGeometry(0.17, 12, 8);
  head.translate(-0.28, 1.45, 0);
  B.add(head, 0xe2b48c, { keepUV: true });
  for (const s of [-1, 1]) {
    const w = new THREE.SphereGeometry(0.3, 10, 6);
    w.scale(0.3, 0.75, 0.5);
    w.rotateX(s * 0.5);
    w.translate(-0.52, 1.1, s * 0.22);
    B.add(w, 0xffffff, { keepUV: true });
  }
  const g = new THREE.Group();
  const m = B.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), { cast: false, receive: false });
  m.scale.setScalar(1.45);
  g.add(m);
  // sillage : une traînée d'écume blanche
  const wake = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.2), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.75, depthWrite: false }));
  wake.rotation.x = -Math.PI / 2;
  wake.position.set(-6, 0.35, 0);
  g.add(wake);
  return g;
}

/* ------------------------------------------------------------------ */
/*  Oiseaux du ciel                                                    */
/* ------------------------------------------------------------------ */
function makeBirds() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0, -1.4, 0.25, -0.4, -0.3, 0, 0.45,
    0, 0, 0, 0.3, 0, 0.45, 1.4, 0.25, -0.4,
    -0.13, 0, 0.3, 0.13, 0, 0.3, 0, 0, -0.8,
  ], 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshBasicMaterial({ color: 0xf4f2ec, side: THREE.DoubleSide, fog: true });
  const group = new THREE.Group();
  const birds = [];
  const r = rng(17);
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(geo, mat);
    const far = i > 4;
    m.userData = { rad: 14 + r() * 24, h: (far ? 40 : 18) + r() * 20, sp: 0.1 + r() * 0.08, ph: r() * 6.28, cx: far ? 120 + r() * 60 : -30 + r() * 50, cz: far ? 150 + r() * 50 : 10 + r() * 40 };
    group.add(m);
    birds.push(m);
  }
  return {
    group,
    tick(t) {
      for (const m of birds) {
        const u = m.userData;
        const a = u.ph + t * u.sp;
        m.position.set(u.cx + Math.cos(a) * u.rad, u.h + Math.sin(t * 0.4 + u.ph) * 2, u.cz + Math.sin(a) * u.rad);
        m.rotation.set(0, -a, 0.3);
        m.scale.set(1, 1 + Math.sin(t * 3 + u.ph * 3) * 0.6, 1);
      }
    },
  };
}

/* ------------------------------------------------------------------ */
/*  Construction                                                       */
/* ------------------------------------------------------------------ */
export function createSkypiea(renderer) {
  const scene = new THREE.Scene();
  const fogColor = SKY.horizon.clone();
  scene.fog = new THREE.Fog(fogColor, 320, 2100);

  const sky = makeSky();
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(makeSky());
  const envRT = pmrem.fromScene(envScene, 0, 1, 3000);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.5;
  pmrem.dispose();
  envScene.children[0].geometry.dispose();
  envScene.children[0].material.dispose();

  const sun = new THREE.DirectionalLight(0xfff4e2, 3.4);
  const focus = new THREE.Vector3(70, 10, 105);
  sun.position.copy(focus).addScaledVector(SUN_DIR, 420);
  sun.target.position.copy(focus);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -200; sc.right = 200; sc.top = 200; sc.bottom = -200; sc.near = 120; sc.far = 760;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.08;
  scene.add(sun, sun.target);
  // le nuage renvoie la lumière : un hémisphère clair par en dessous
  scene.add(new THREE.HemisphereLight(0xb8d4ff, 0xf2f4fa, 0.75));

  const colliders = { circles: [], rects: [] };
  const interactives = [];
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const glowTex = glowTexture();

  scene.add(makeTerrain());
  const sea = makeWhiteSea(fogColor);
  scene.add(sea);

  const cloudMat = cloudMaterial();
  const puffList = makePuffs();

  // matériaux partagés
  const W = new Batch(0.4);    // enduit des maisons, menuiseries
  const R = new Batch(0.4);    // coupoles
  const S = new Batch(0.2);    // pierre de Shandora
  const G = new Batch(0.25);   // or
  const P = new Batch(0.5);    // bois (ponton, passerelle, parasols)
  const vines = [];

  /* ---------- Angel Beach ---------- */
  const r = rng(1999);
  const houses = [];
  for (let i = 0; houses.length < 15 && i < 4000; i++) {
    const x = BEACH.x + (r() - 0.5) * BEACH.rx * 1.8, z = BEACH.z + (r() - 0.5) * BEACH.rz * 1.8;
    const rad = 2.6 + r() * 1.8;
    if (-landSd(x, z) < 16 + rad) continue;
    if (Math.abs(x - SPAWN.x) < 9 && z < 48) continue;                 // l'allée du ponton
    if (Math.hypot(x - CONCH.x, z - CONCH.z) < 10) continue;
    if (capSd(x, z, ISTH) < 8 || x > 34) continue;                     // l'isthme reste dégagé
    if (houses.some((h) => Math.hypot(h.x - x, h.z - z) < h.rad + rad + 6)) continue;
    houses.push({ x, z, rad });
  }
  for (const h of houses) buildHouse(W, R, puffList, colliders, r, h.x, h.z, h.rad);

  const palmSpots = [];
  for (let i = 0; palmSpots.length < 34 && i < 6000; i++) {
    const x = BEACH.x + (r() - 0.5) * BEACH.rx * 2, z = BEACH.z + (r() - 0.5) * BEACH.rz * 2;
    const d = -landSd(x, z);
    if (d < 5 || d > 40) continue;
    if (x > PIER.sx0 - 3 && x < PIER.sx1 + 3 && z < 30) continue;
    if (x > 22 && capSd(x, z, ISTH) < 4) continue;   // l'isthme est planté à part
    if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 5 || Math.hypot(x - CONCH.x, z - CONCH.z) < 6) continue;
    if (houses.some((h) => Math.hypot(h.x - x, h.z - z) < h.rad + 2.5)) continue;
    if (palmSpots.some((p) => Math.hypot(p.x - x, p.z - z) < 6)) continue;
    palmSpots.push({ x, z, s: 0.9 + r() * 0.35 });
  }
  // quelques palmiers sur l'isthme, vers Upper Yard
  for (const [x, z] of [[30, 104], [36, 96], [70, 132], [84, 100]]) palmSpots.push({ x, z, s: 1.05 });
  for (const m of makePalms(palmSpots, colliders)) scene.add(m);

  // parasols et transats de plage, face à la mer blanche
  for (const [x, z, c] of [[-34, 10, 0xe2574c], [-27, 8, 0x4b8fd8], [24, 9, 0xf2c14e], [33, 12, 0x5fb88a]]) {
    const g = groundHeight(x, z);
    P.cyl(0.05, 0.05, 2.6, x, g + 1.3, z, 0xe8e2d4, 6);
    const top = new THREE.ConeGeometry(1.7, 0.6, 16, 1, true);
    top.translate(x, g + 2.6, z);
    W.add(top, c);
    for (const s of [-1, 1]) {
      const ch = new THREE.BoxGeometry(0.7, 0.12, 1.9);
      ch.rotateX(-0.25);
      ch.translate(x + s * 0.9, g + 0.4, z - 0.6);
      P.add(ch, 0xe9dcc0);
    }
    colliders.circles.push({ x, z, r: 0.4 });
  }

  // la conque géante d'Angel Beach, sur un socle de nuage
  {
    const g = groundHeight(CONCH.x, CONCH.z);
    const [shell, ridge, lip] = conchGeometry();
    for (const geo of [shell, ridge, lip]) {
      geo.scale(1.05, 1.05, 1.05);
      geo.rotateZ(0.28);
      geo.rotateY(-2.3);
      geo.translate(CONCH.x, g + 1.6, CONCH.z);
    }
    R.add(shell, 0xf9dcc6, { keepUV: true });
    R.add(ridge, 0xc98a6a, { keepUV: true });
    R.add(lip, 0xf4a99a, { keepUV: true });
    cluster(puffList, rng(5), CONCH.x, g + 0.2, CONCH.z, { n: 9, sx: 2.8, sz: 2.8, rad: [1.2, 1.9], h: 0.8 });
    colliders.circles.push({ x: CONCH.x, z: CONCH.z, r: 3.4 });
  }
  const conchHit = new THREE.Mesh(new THREE.BoxGeometry(7, 7, 7), hitMat);
  conchHit.position.set(CONCH.x, groundHeight(CONCH.x, CONCH.z) + 3.4, CONCH.z);
  conchHit.userData.exhibit = {
    title: 'Angel Beach', sub: 'La plage de nuage de l’île des Anges',
    text: "Ici, le sable est un nuage : on y marche comme sur un édredon, au bord d'une mer si blanche qu'elle se confond avec le ciel. Les habitants de Skypiea y glissent sur leurs Wavers, et les conques — les Dials — gardent le son, la lumière ou le vent. L'équipage de Luffy y a goûté la paix céleste… le temps d'une après-midi.",
    kind: 'art',
  };
  scene.add(conchHit);

  // le ponton de nuage : dessus tassé, bittes de bois, lanternes
  {
    const top = new THREE.BoxGeometry(PIER.x1 - PIER.x0, 1.4, PIER.z1 - PIER.z0);
    top.translate((PIER.x0 + PIER.x1) / 2, PIER_Y - 0.7, (PIER.z0 + PIER.z1) / 2);
    W.add(top, 0xf4f6fb);
    const stem = new THREE.BoxGeometry(PIER.sx1 - PIER.sx0, 1.4, PIER.sz1 - PIER.z1);
    stem.translate((PIER.sx0 + PIER.sx1) / 2, PIER_Y - 0.7, (PIER.z1 + PIER.sz1) / 2);
    W.add(stem, 0xf4f6fb);
    // un chemin de planches au milieu
    P.box(2.2, 0.08, PIER.sz1 - PIER.z0 - 0.6, (PIER.sx0 + PIER.sx1) / 2, PIER_Y + 0.04, (PIER.z0 + PIER.sz1) / 2 + 0.3, 0xb48a5c);
    P.box(PIER.x1 - PIER.x0 - 1.2, 0.08, 1.6, (PIER.x0 + PIER.x1) / 2, PIER_Y + 0.04, PIER_Z + 1.6, 0xb48a5c);
    for (const x of [PIER.x0 + 1, 3, 16, PIER.x1 - 1.5]) {   // la passerelle tombe vers x = 9 : rien devant elle
      P.cyl(0.26, 0.3, 0.9, x, PIER_Y + 0.45, PIER_Z + 0.6, 0x7a5a3a, 10);
      colliders.circles.push({ x, z: PIER_Z + 0.6, r: 0.35 });
    }
    for (const [x, z] of [[PIER.sx0 + 0.4, 4], [PIER.sx1 - 0.4, 4], [PIER.sx0 + 0.4, 11], [PIER.sx1 - 0.4, 11]]) {
      P.cyl(0.08, 0.08, 2.6, x, PIER_Y + 1.3, z, 0x7a5a3a, 6);
      const lamp = new THREE.SphereGeometry(0.28, 12, 8);
      lamp.translate(x, PIER_Y + 2.75, z);
      R.add(lamp, 0xfff1c8);
      colliders.circles.push({ x, z, r: 0.2 });
    }
  }

  /* ---------- Upper Yard ---------- */
  const jungle = makeJungle(colliders);
  for (const m of jungle.meshes) scene.add(m);
  buildShandora(S, colliders, vines);
  const leafList = [];
  const jackBatch = makeGiantJack(leafList);
  colliders.circles.push({ x: GJ.x, z: GJ.z, r: 13 });
  scene.add(jackBatch.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, map: grainTexture(11, '#e0e0e0', '255,255,255', '30,50,20', 9000) })));
  const leafMat = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6 });
  scene.add(instanced(leafGeometry(), leafMat, leafList));
  scene.add(makeLianas(jungle.trees, vines));

  // la Cloche d'or
  const bellTop = buildBellTop(S, G, puffList, rng(42));
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xf0c24e, metalness: 1, roughness: 0.22, emissive: 0x6a4608, emissiveIntensity: 0.35, envMapIntensity: 1.8, side: THREE.DoubleSide });
  {
    const bell = bellTop.bell;
    const shell = new THREE.Mesh(bellGeometry(), goldMat);
    shell.scale.setScalar(1.25);
    bell.add(shell);
    for (const [y, rad] of [[-1.25, 1.62], [-5.7, 3.4], [-4.9, 2.9]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(rad * 1.0, 0.12, 8, 40), goldMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      bell.add(ring);
    }
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.16, 8, 20), goldMat);
    crown.position.y = 0.45;
    bell.add(crown);
    const clap = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 10), goldMat);
    clap.position.y = -5.4;
    bell.add(clap);
    scene.add(bell);
    // halo doux autour de la cloche
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd47a, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    halo.scale.setScalar(30);
    halo.position.set(bellTop.top.x, bellTop.lintelY - 3.8, bellTop.top.z);
    scene.add(halo);
    bellTop.halo = halo;
  }

  // Milky Road : un ruban de nuage aux bords vaporeux
  const road = makeMilkyRoad(fogColor, bellTop.top);
  scene.add(road);
  // nuages : volutes instanciées et nuages du ciel
  scene.add(instanced(puffGeometry(2), cloudMat, puffList, { cast: false, receive: true }));
  const skyClouds = makeSkyClouds(cloudMat);
  for (const m of skyClouds) scene.add(m);

  const stoneMat = new THREE.MeshStandardMaterial({ map: shandoraTexture(), vertexColors: true, roughness: 0.82 });
  const plasterMat = new THREE.MeshStandardMaterial({ map: grainTexture(21, '#f4f4f4', '255,255,255', '150,140,130', 2500, 0.08), vertexColors: true, roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.02 });
  const woodMat = new THREE.MeshStandardMaterial({ map: grainTexture(33, '#d0d0d0', '255,240,220', '60,40,20', 9000), vertexColors: true, roughness: 0.85 });

  /* ---------- le Thousand Sunny, amarré au ponton ---------- */
  const sunny = buildSunny();
  sunny.group.rotation.order = 'YXZ';
  const baseYaw = Math.PI;
  sunny.group.position.copy(SUNNY_POS);
  sunny.group.rotation.y = baseYaw;
  scene.add(sunny.group);
  const sunnyInfo = SHIPS.find((s) => s.id === 'sunny');
  sunny.hit.userData.exhibit = { ...sunnyInfo, title: 'Le Thousand Sunny', sub: 'Monter à bord par la passerelle', kind: 'boat' };
  interactives.push(sunny.hit);
  sunny.group.updateMatrixWorld(true);
  const gangTop = sunny.deck.ladderTop(new THREE.Vector3());
  gangTop.y = sunny.deck.height + 0.85;
  sunny.group.localToWorld(gangTop);
  const gangFoot = new THREE.Vector3(gangTop.x, PIER_Y + 0.02, PIER_Z + 1.1);
  const gangHit = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, gangFoot.distanceTo(gangTop) + 0.6), hitMat);
  gangHit.position.copy(gangFoot).lerp(gangTop, 0.5);
  gangHit.lookAt(gangTop);
  gangHit.userData.exhibit = { title: 'La passerelle', sub: 'Monter à bord', kind: 'boat' };
  scene.add(gangHit);
  interactives.push(gangHit);
  {
    const len = gangFoot.distanceTo(gangTop);
    const orient = (g, a, b) => {
      const m = new THREE.Matrix4().lookAt(b, a, new THREE.Vector3(0, 1, 0));
      m.setPosition(a.clone().lerp(b, 0.5));
      return g.applyMatrix4(m);
    };
    P.add(orient(new THREE.BoxGeometry(1.15, 0.1, len + 0.3), gangFoot.clone().setY(gangFoot.y + 0.05), gangTop.clone().setY(gangTop.y + 0.05)), 0x8a6440);
    const dir = gangTop.clone().sub(gangFoot).normalize().multiplyScalar(0.01);
    for (let i = 1; i < 7; i++) {
      const c = gangFoot.clone().lerp(gangTop, i / 7);
      c.y += 0.12;
      P.add(orient(new THREE.BoxGeometry(1.0, 0.05, 0.08), c, c.clone().add(dir)), 0x6d4c2e);
    }
    for (const sx of [-0.56, 0.56]) {
      const a = gangFoot.clone().add(new THREE.Vector3(sx, 0.95, 0));
      const b = gangTop.clone().add(new THREE.Vector3(sx, 0.95, 0));
      const m = a.clone().lerp(b, 0.5); m.y -= 0.18;
      P.add(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, m, b), 12, 0.035, 5), 0xcbb48a);
      for (const q of [a, b]) {
        const post = new THREE.CylinderGeometry(0.05, 0.05, 1.0, 6);
        post.translate(q.x, q.y - 0.5, q.z);
        P.add(post, 0x6d4c2e);
      }
    }
    // amarres vers les bittes du ponton
    for (const [bx, sx] of [[3, SUNNY_POS.x - 9.5], [16, SUNNY_POS.x + 9.5]]) {
      const a = new THREE.Vector3(bx, PIER_Y + 0.8, PIER_Z + 0.6);
      const b = new THREE.Vector3(sx, 4.2, SUNNY_POS.z + 2.8);
      const m = a.clone().lerp(b, 0.5); m.y -= 1.0;
      P.add(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, m, b), 16, 0.07, 6), 0xcbb48a);
    }
  }

  scene.add(W.mesh(plasterMat), R.mesh(roofMat), S.mesh(stoneMat), P.mesh(woodMat));
  if (G.list.length) scene.add(G.mesh(goldMat, { cast: false }));

  // Wavers et oiseaux
  const wavers = [makeWaver(glowTex, 0xd9443c), makeWaver(glowTex, 0x3f7fd0)];
  for (const w of wavers) scene.add(w);
  const birds = makeBirds();
  scene.add(birds.group);

  /* ---------- cibles invisibles ---------- */
  const bellHit = new THREE.Mesh(new THREE.BoxGeometry(18, 16, 14), hitMat);
  bellHit.position.set(bellTop.top.x, bellTop.top.y + 8, bellTop.top.z);
  bellHit.userData.exhibit = {
    title: 'La Cloche d’or', sub: 'Shandora · au sommet du Giant Jack',
    text: "La grande cloche de Shandora, la cité d'or, sonnait autrefois pour dire au monde : « nous sommes là ». Projetée dans le ciel avec la moitié de la cité il y a quatre siècles, elle attendait au-dessus des nuages. Quand Luffy l'a fait retentir, son chant a traversé la mer blanche jusqu'à Jaya, où Cricket et les singes guettaient la preuve que l'île dans le ciel existait.",
    kind: 'art',
  };
  const shHit = new THREE.Mesh(new THREE.BoxGeometry(SH.r * 2, 16, SH.r * 2 + 6), hitMat);
  shHit.position.set(SH.x, SH_Y + 6, SH.z + 4);
  shHit.userData.exhibit = {
    title: 'Les ruines de Shandora', sub: 'La cité d’or des Shandia',
    text: "Escaliers, colonnes brisées et murs couverts de spirales : voici ce qui reste de la cité des Shandia, arrachée à la mer bleue par le Knock-Up Stream. Depuis, ses descendants se battent pour reprendre leur terre aux habitants du ciel — et les pierres gardent, gravée, une écriture que seule Nico Robin sait lire.",
    kind: 'art',
  };
  const jackHit = new THREE.Mesh(new THREE.CylinderGeometry(9, 12, GJ.top - SH_Y, 10), hitMat);
  jackHit.position.copy(jackAxis((GJ.top + SH_Y) / 2));
  jackHit.userData.exhibit = {
    title: 'Le Giant Jack', sub: 'Upper Yard · le haricot géant',
    text: "Un haricot gigantesque qui pousse sur la terre d'Upper Yard et monte jusqu'au-dessus des nuages, là où repose l'autre moitié de Shandora. Luffy l'a gravi jusqu'au sommet pour faire sonner la Cloche d'or ; abattu, il s'est couché en travers de l'île, comme un pont végétal.",
    kind: 'art',
  };
  scene.add(bellHit, shHit, jackHit);
  interactives.push(bellHit, shHit, jackHit, conchHit);

  /* ---------------- API ---------------- */
  const slopeBlocked = (x, z) => {
    const e = 0.45;
    return Math.abs(groundHeight(x + e, z) - groundHeight(x - e, z)) > 0.9
      || Math.abs(groundHeight(x, z + e) - groundHeight(x, z - e)) > 0.9;
  };
  function blocked(x, z) {
    if (Math.abs(x - 70) > 330 || z > 360 || z < -60) return true;
    if (groundHeight(x, z) < -0.25) return true;   // on ne marche pas sur la mer blanche
    for (const c of colliders.circles) {
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz < (c.r + 0.3) ** 2) return true;
    }
    for (const b of colliders.rects) {
      if (x > b.x0 - 0.3 && x < b.x1 + 0.3 && z > b.z0 - 0.3 && z < b.z1 + 0.3) return true;
    }
    return slopeBlocked(x, z);
  }

  const spawn = {
    pos: new THREE.Vector3(SPAWN.x, groundHeight(SPAWN.x, SPAWN.z), SPAWN.z),
    look: new THREE.Vector3(70, 30, 140),
  };
  const view = {
    pos: new THREE.Vector3(-85, 34, -80),
    look: new THREE.Vector3(80, 52, 120),
  };

  let shadowsDone = false;
  const tick = (dt, t) => {
    sea.material.uniforms.uTime.value = t;
    road.material.uniforms.uTime.value = t;
    // le navire repose sur le nuage : il ne fait que respirer
    sunny.group.position.y = SUNNY_POS.y + Math.sin(t * 0.6) * 0.06;
    sunny.group.rotation.set(Math.sin(t * 0.5) * 0.006, baseYaw, Math.sin(t * 0.62 + 0.6) * 0.01);
    sunny.group.updateMatrixWorld();
    if (interiorWarmup > 0 && --interiorWarmup === 0) sunny.setInterior(aboard);
    sunny.tick(t);

    // les Wavers tournent au large, en se couchant dans les virages
    for (let i = 0; i < wavers.length; i++) {
      const w = wavers[i];
      const sp = i ? 0.075 : 0.06;
      const a = t * sp * (i ? -1 : 1) + i * 2.4;
      const cx = i ? 70 : -55, cz = i ? -95 : -70, rx = i ? 80 : 95, rz = i ? 34 : 38;
      w.position.set(cx + Math.cos(a) * rx, 0.12 + Math.sin(t * 2.1 + i) * 0.05, cz + Math.sin(a) * rz);
      const vx = -Math.sin(a) * rx * (i ? -1 : 1), vz = Math.cos(a) * rz * (i ? -1 : 1);
      w.rotation.set(0, Math.atan2(-vz, vx), (i ? -1 : 1) * 0.12);
    }
    birds.tick(t);
    for (const m of skyClouds) {
      const u = m.userData;
      m.position.x = 60 + ((u.x - 60 + t * u.sp + 900) % 1800) - 900;
    }
    // la cloche oscille à peine, son halo respire
    bellTop.bell.rotation.z = Math.sin(t * 0.7) * 0.03;
    bellTop.halo.material.opacity = 0.36 + Math.sin(t * 1.3) * 0.06;

    if (!shadowsDone) { shadowsDone = true; renderer.shadowMap.needsUpdate = true; }
  };

  /* ---------- à bord du Sunny (même interface que la plage et Alabasta) ---------- */
  const onShore = interactives.slice();
  const onDeck = [sunny.lionHit, gangHit];
  sunny.lionHit.userData.exhibit = { title: 'La tête du lion', sub: 'La place préférée de Luffy', kind: 'lion' };
  let aboard = false;
  let interiorWarmup = 3;
  function setAboard(v) {
    aboard = v;
    if (interiorWarmup <= 0) sunny.setInterior(v);
    interactives.length = 0;
    interactives.push(...(v ? onDeck : onShore));
    gangHit.userData.exhibit.sub = v ? 'Redescendre sur le ponton' : 'Monter à bord';
  }

  return {
    scene,
    interactives,
    groundHeight,
    blocked,
    atPortal: () => false,
    get aboard() { return aboard; },
    setAboard,
    deck: sunny.deck,
    shipLength: sunny.length,
    shipToWorld: (v, out = new THREE.Vector3()) => out.copy(v).applyMatrix4(sunny.group.matrixWorld),
    worldToShip: (v, out = new THREE.Vector3()) => sunny.group.worldToLocal(out.copy(v)),
    shipQuaternion: () => sunny.group.quaternion,
    /** amarré au ponton : on monte par la passerelle */
    gangway: { foot: gangFoot, top: gangTop, look: new THREE.Vector3(40, 14, 120) },
    spawn,
    view,
    tick,
    exposure: 0.86,
    bloom: { strength: 0.2, threshold: 0.9 },
    far: 2000,
    pickDist: 320,
    invalidateShadows: () => { shadowsDone = false; },
    stats: { houses: houses.length, trees: jungle.trees.length, puffs: puffList.length },
    /** arrêts de la visite guidée */
    stops: STOPS(bellTop),
  };
}

/** points de vue de la visite guidée de Skypiea */
function STOPS(bellTop) {
  const at = (x, z, h) => new THREE.Vector3(x, groundHeight(x, z) + h, z);
  const b = bellTop.top;
  return [
    {
      key: 'angel', label: 'Angel Beach',
      pos: at(-51, 25, 5.2), look: new THREE.Vector3(5, 2, 0),
      sub: 'Angel Beach, la plage de nuage',
      text: "Le sol cède un peu sous le pas, comme un édredon : c'est du nuage. Maisons rondes aux coupoles pastel, palmiers graciles et, au bord de la mer blanche, la grande conque — un Dial, ces coquillages qui gardent le son, la lumière ou le vent. Le Sunny attend au ponton.",
    },
    {
      key: 'jack', label: 'Upper Yard',
      pos: at(46, 86, 5.9), look: new THREE.Vector3(178, 100, 196),
      sub: 'Upper Yard et le Giant Jack',
      text: "Au bout de l'isthme de nuage commence la terre sacrée : une jungle aux arbres si hauts qu'on ne voit plus le ciel, et, au milieu, le Giant Jack — un haricot géant dont les tiges tressées montent jusqu'au-dessus des nuages.",
    },
    {
      key: 'shandora', label: 'Shandora',
      pos: at(SH.x - 4, SH.z - 30, 3.1), look: new THREE.Vector3(PLAT.x, SH_Y + 4.8, PLAT.z),
      sub: 'Les ruines de Shandora',
      text: "Le grand escalier mène au temple de la cité d'or. Les colonnes sont tombées, la jungle a repris le parvis, mais les murs portent encore leurs spirales gravées : l'histoire d'un peuple arraché à la mer bleue il y a quatre siècles.",
    },
    {
      key: 'cloche', label: 'La Cloche d’or',
      pos: new THREE.Vector3(b.x - 21, b.y + 9, b.z - 18), look: new THREE.Vector3(b.x, b.y + 7.5, b.z),
      sub: 'La Cloche d’or, au-dessus des nuages',
      text: "Au sommet du Giant Jack, sur un nuage, l'autre moitié de Shandora garde la Cloche d'or. Quand elle sonne, on l'entend jusqu'à la mer bleue : c'est par elle que Luffy a dit à Cricket, resté à Jaya, que l'île dans le ciel existait bien.",
    },
  ];
}

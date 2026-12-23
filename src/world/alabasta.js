import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanvas, canvasTexture, rng } from '../gfx.js';
import { buildSunny } from './sunny.js';
import { SHIPS } from '../data.js';

/*
 * Monde ouvert, chapitre II : Alabasta, le royaume des sables.
 *
 * Repère : la mer s'étend vers -Z, la ville d'Alubarna monte vers +Z depuis le
 * port, l'eau est à y = 0. Le quai de pierre borde la mer de x = -36 à x = 36 ;
 * le Sunny y est amarré. Le palais royal se dresse sur une mesa (plateau
 * rocheux) au fond de l'avenue, à laquelle on accède par un grand escalier.
 *
 * Comme pour la plage, le relief est une fonction analytique (groundHeight)
 * utilisée pour la marche, les collisions et le placement ; le shader de la mer
 * en reprend la partie littorale (écume et transparence cohérentes avec le quai).
 *
 * Performance : toute la ville (maisons, remparts, palais, tour) est fusionnée
 * par matériau (couleurs par sommet, UV monde) ; palmiers, jarres et canards
 * sont instanciés ; une seule lumière projette des ombres, figées après la
 * première image.
 */

const SUN_DIR = new THREE.Vector3(-0.62, 0.6, -0.5).normalize();
const SUNNY_POS = new THREE.Vector3(10, 0, -14.3);
const MESA = { x: 0, z: 122, hx: 36, hz: 24, r: 9, top: 22 };
const PLAZA = { x: 0, z: 60, r: 16 };
const TOWER = { x: -12.5, z: 67 };
const OASIS = { x: -90, z: 52 };
const QUAY_Z = -9;
/** portail du palais (façade du corps principal, cf. buildPalace) */
const PALACE_DOOR = { x: 0, z: MESA.z - 1 - 15 / 2 };
const BOUNDS = { x: 380, zBack: 430 };

/* ------------------------------------------------------------------ */
/*  Relief                                                             */
/* ------------------------------------------------------------------ */
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

const natShore = (x) => 5 - 3 * Math.sin(x * 0.031) - 2.2 * Math.sin(x * 0.083 + 0.7);
/** 1 le long du quai (|x| < 36), 0 ailleurs */
const quayK = (x) => 1 - smoothstep(35.5, 36.5, Math.abs(x));
const shoreZ = (x) => mix(natShore(x), QUAY_Z, 1 - smoothstep(36, 54, Math.abs(x)));
const seaH = (d, q) => mix(-3 * (1 - Math.exp(0.02 * d)), -5 * (1 - Math.exp(0.6 * d)), q);
const cityH = (z) => 1.6 + 0.045 * Math.max(z, 0);

/* la même chose côté GPU : seule la partie littorale sert (profondeur de l'eau) */
const GROUND_GLSL = /* glsl */`
  float natShore(float x) { return 5.0 - 3.0 * sin(x * 0.031) - 2.2 * sin(x * 0.083 + 0.7); }
  float quayK(float x) { return 1.0 - smoothstep(35.5, 36.5, abs(x)); }
  float shoreZ(float x) { return mix(natShore(x), ${QUAY_Z.toFixed(1)}, 1.0 - smoothstep(36.0, 54.0, abs(x))); }
  float groundHeight(vec2 p) {
    float d = p.y - shoreZ(p.x);
    if (d >= 0.0) return 0.07 * d;
    return mix(-3.0 * (1.0 - exp(0.02 * d)), -5.0 * (1.0 - exp(0.6 * d)), quayK(p.x));
  }
`;

function mesaSd(x, z) {
  const qx = Math.abs(x - MESA.x) - (MESA.hx - MESA.r);
  const qz = Math.abs(z - MESA.z) - (MESA.hz - MESA.r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - MESA.r;
}

/** champ de dunes : crêtes vives (1 - |sin|) déformées, plus une houle large */
function duneField(x, z) {
  const a = x * 0.019 + 0.8 * Math.sin(z * 0.012);
  const b = z * 0.016 + 0.6 * Math.sin(x * 0.01 + 1.0);
  const r = 1 - Math.abs(Math.sin(a + b * 1.7));
  const big = 3.2 * Math.sin(x * 0.008 + 1.1) * Math.sin(z * 0.010 + 0.4);
  return 5.5 * r * r + big + 1.2 * Math.sin(x * 0.047 + z * 0.031) + 4.4;
}

const RAMP = { z0: 76, z1: 101, hw: 5 };
const rampH = (z) => mix(cityH(RAMP.z0), MESA.top, clamp01((z - RAMP.z0) / (RAMP.z1 - RAMP.z0)));

export function groundHeight(x, z) {
  const d = z - shoreZ(x);
  const q = quayK(x);
  if (d < 0) return seaH(d, q);
  const ax = Math.abs(x);
  const cm = (1 - smoothstep(50, 64, ax)) * (1 - smoothstep(168, 190, z));
  const blend = cm * Math.max(q, smoothstep(0, 22, d));
  let h = mix(0.07 * d, cityH(z), blend);
  // dunes hors les murs, de plus en plus amples vers l'horizon
  const far = Math.hypot(x, z - 80);
  const dk = (1 - cm) * smoothstep(4, 40, d) * (0.8 + 1.4 * smoothstep(120, 420, far));
  if (dk > 0) h += dk * duneField(x, z);
  // oasis : cuvette aplanie et bassin
  const od = Math.hypot(x - OASIS.x, z - OASIS.z);
  if (od < 32) {
    h = mix(h, 3.0, smoothstep(30, 16, od));
    h -= 2.4 * smoothstep(12, 3, od);
  }
  // mesa du palais, falaise un peu déchiquetée
  // (la paroi elle-même est un maillage de roche à facettes, posé par-dessus : voir makeCliffs)
  const sd = mesaSd(x, z);
  if (sd < 9) {
    h += 2.8 * smoothstep(8, 1.5, sd) * (0.75 + 0.25 * Math.sin(x * 0.21 + z * 0.17));   // éboulis au pied de la falaise
    h = mix(h, MESA.top, smoothstep(0.6, -0.9, sd));
  }
  // grand escalier
  const rk = (1 - smoothstep(RAMP.hw, RAMP.hw + 1.2, ax)) * smoothstep(RAMP.z0 - 3, RAMP.z0, z) * (1 - smoothstep(RAMP.z1, RAMP.z1 + 3, z));
  if (rk > 0) h = mix(h, rampH(z), rk);
  return h;
}

/* ------------------------------------------------------------------ */
/*  Textures procédurales                                              */
/* ------------------------------------------------------------------ */
function noiseCanvas(size, base, seed, draw) {
  const c = makeCanvas(size, size);
  const x = c.getContext('2d');
  x.fillStyle = base;
  x.fillRect(0, 0, size, size);
  draw(x, rng(seed), size);
  return c;
}

/** enduit de terre crue : neutre (la teinte vient des couleurs de sommets) */
function adobeTexture() {
  const c = noiseCanvas(512, '#ececec', 31, (x, r, S) => {
    // larges taches d'enduit repris
    for (let i = 0; i < 70; i++) {
      const px = r() * S, py = r() * S, rad = 20 + r() * 90;
      const g = x.createRadialGradient(px, py, 0, px, py, rad);
      const v = r() > 0.5 ? '255,255,255' : '150,140,130';
      g.addColorStop(0, `rgba(${v},${0.08 + r() * 0.1})`);
      g.addColorStop(1, `rgba(${v},0)`);
      x.fillStyle = g;
      x.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }
    // grain
    for (let i = 0; i < 30000; i++) {
      const v = r();
      x.fillStyle = v > 0.55 ? 'rgba(255,255,255,0.22)' : 'rgba(90,80,70,0.16)';
      x.fillRect(r() * S, r() * S, 1 + r() * 1.5, 1 + r() * 1.5);
    }
    // fines fissures
    x.strokeStyle = 'rgba(80,70,60,0.22)';
    x.lineWidth = 0.8;
    for (let i = 0; i < 26; i++) {
      let px = r() * S, py = r() * S;
      x.beginPath(); x.moveTo(px, py);
      for (let k = 0; k < 6; k++) { px += (r() - 0.5) * 22; py += (r() - 0.5) * 22; x.lineTo(px, py); }
      x.stroke();
    }
  });
  return canvasTexture(c, { repeat: [1, 1] });
}

/** appareil de pierre (quai, escalier, dallage) */
function stoneTexture() {
  const c = noiseCanvas(512, '#8a8172', 47, (x, r, S) => {
    const rowH = S / 8;
    for (let row = 0; row < 8; row++) {
      let px = row % 2 ? -rowH * 0.7 : 0;
      while (px < S) {
        const w = rowH * (1.1 + r() * 1.3);
        const v = 205 + Math.floor(r() * 40);
        x.fillStyle = `rgb(${v},${v - 6},${v - 16})`;
        x.fillRect(px + 2, row * rowH + 2, w - 4, rowH - 4);
        // patine
        const g = x.createLinearGradient(0, row * rowH, 0, row * rowH + rowH);
        g.addColorStop(0, 'rgba(255,255,255,0.10)');
        g.addColorStop(1, 'rgba(60,50,40,0.12)');
        x.fillStyle = g;
        x.fillRect(px + 2, row * rowH + 2, w - 4, rowH - 4);
        px += w;
      }
    }
    for (let i = 0; i < 16000; i++) {
      x.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(60,50,40,0.14)';
      x.fillRect(r() * S, r() * S, 1.4, 1.4);
    }
  });
  return canvasTexture(c, { repeat: [1, 1] });
}

function sandTexture() {
  const c = noiseCanvas(512, '#e0e0e0', 77, (x, r, S) => {
    for (let i = 0; i < 30000; i++) {
      const v = r();
      x.fillStyle = v > 0.6 ? 'rgba(255,255,255,0.35)' : v > 0.25 ? 'rgba(140,130,120,0.2)' : 'rgba(80,70,60,0.22)';
      x.fillRect(r() * S, r() * S, 1 + r() * 1.4, 1 + r() * 1.4);
    }
  });
  return canvasTexture(c, { repeat: [1, 1] });
}

/** rides de vent sur le sable, en carte de normales */
function rippleNormalTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  const img = x.createImageData(S, S);
  const h = (i, j) => {
    const u = i / S, v = j / S;
    const ph = (v + 0.035 * Math.sin(u * Math.PI * 4) + 0.02 * Math.sin(u * Math.PI * 10 + v * 6)) * Math.PI * 2 * 14;
    const s = Math.sin(ph);
    return Math.sign(s) * Math.pow(Math.abs(s), 0.6);
  };
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const dx = h((i + 1) % S, j) - h((i - 1 + S) % S, j);
      const dy = h(i, (j + 1) % S) - h(i, (j - 1 + S) % S);
      const n = new THREE.Vector3(-dx * 0.6, -dy * 0.6, 1).normalize();
      const k = (j * S + i) * 4;
      img.data[k] = (n.x * 0.5 + 0.5) * 255;
      img.data[k + 1] = (n.y * 0.5 + 0.5) * 255;
      img.data[k + 2] = (n.z * 0.5 + 0.5) * 255;
      img.data[k + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return canvasTexture(c, { repeat: [1, 1], srgb: false });
}

/** rayures de tissu, neutres : la couleur vient des sommets */
function clothTexture() {
  const c = makeCanvas(128, 128);
  const x = c.getContext('2d');
  x.fillStyle = '#f4f4f4';
  x.fillRect(0, 0, 128, 128);
  const bands = [[0, 10, 0.55], [14, 4, 0.75], [22, 3, 0.9], [70, 12, 0.6], [86, 3, 0.85], [112, 6, 0.7]];
  for (const [y, h, a] of bands) {
    x.fillStyle = `rgba(255,255,255,${1 - a})`;
    x.fillStyle = `rgba(40,30,20,${(1 - a) * 0.9})`;
    x.fillRect(0, y, 128, h);
  }
  x.fillStyle = 'rgba(255,240,200,0.55)';
  x.fillRect(0, 30, 128, 2);
  x.fillRect(0, 64, 128, 2);
  const r = rng(3);
  for (let i = 0; i < 2500; i++) {
    x.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.06)';
    x.fillRect(r() * 128, r() * 128, 1, 1);
  }
  return canvasTexture(c, { repeat: [1, 1] });
}

function frondTexture() {
  const c = makeCanvas(128, 512);
  const x = c.getContext('2d');
  x.clearRect(0, 0, 128, 512);
  for (let i = 0; i < 46; i++) {
    const y = 18 + i * 10.6;
    const len = 56 * Math.sin(Math.min(1, (i + 2) / 48) * Math.PI) + 6;
    const g = x.createLinearGradient(64, y, 64 + len, y + 30);
    g.addColorStop(0, '#4b6f2a');
    g.addColorStop(1, '#93a84a');
    x.strokeStyle = g;
    x.lineWidth = 3.6;
    x.lineCap = 'round';
    for (const s of [-1, 1]) {
      x.beginPath();
      x.moveTo(64, y);
      x.quadraticCurveTo(64 + s * len * 0.45, y + 8, 64 + s * len, y + 30);
      x.stroke();
    }
  }
  x.strokeStyle = '#6b6a32';
  x.lineWidth = 5;
  x.beginPath(); x.moveTo(64, 8); x.lineTo(64, 504); x.stroke();
  return canvasTexture(c);
}

/** cadran de la tour de l'horloge, arrêté sur 4 h 30 — l'heure de la bombe */
function clockTexture() {
  const S = 512;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  x.fillStyle = '#c9a874';
  x.fillRect(0, 0, S, S);
  const g = x.createRadialGradient(S / 2, S / 2, 40, S / 2, S / 2, S * 0.46);
  g.addColorStop(0, '#fbf3df');
  g.addColorStop(1, '#eadcbc');
  x.fillStyle = g;
  x.beginPath(); x.arc(S / 2, S / 2, S * 0.44, 0, Math.PI * 2); x.fill();
  x.lineWidth = 18; x.strokeStyle = '#b48a3c';
  x.stroke();
  x.lineWidth = 4; x.strokeStyle = '#6d5124';
  x.beginPath(); x.arc(S / 2, S / 2, S * 0.36, 0, Math.PI * 2); x.stroke();
  x.fillStyle = '#4a3418';
  x.font = 'bold 44px Georgia, serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  const num = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    x.save();
    x.translate(S / 2 + Math.sin(a) * S * 0.29, S / 2 - Math.cos(a) * S * 0.29);
    x.fillText(num[i], 0, 0);
    x.restore();
    x.fillRect(S / 2 + Math.sin(a) * S * 0.39 - 4, S / 2 - Math.cos(a) * S * 0.39 - 4, 8, 8);
  }
  const hand = (ang, len, w) => {
    x.save();
    x.translate(S / 2, S / 2);
    x.rotate(ang);
    x.fillStyle = '#2a1d0e';
    x.beginPath();
    x.moveTo(-w, 20); x.lineTo(0, -len); x.lineTo(w, 20); x.closePath();
    x.fill();
    x.restore();
  };
  hand(((4.5) / 12) * Math.PI * 2, S * 0.2, 12);
  hand(Math.PI, S * 0.32, 8);
  x.fillStyle = '#b48a3c';
  x.beginPath(); x.arc(S / 2, S / 2, 14, 0, Math.PI * 2); x.fill();
  return canvasTexture(c);
}

/** étendard du royaume : pourpre, galons d'or, faucon stylisé */
function flagTexture() {
  const c = makeCanvas(256, 160);
  const x = c.getContext('2d');
  x.fillStyle = '#5b2a6e';
  x.fillRect(0, 0, 256, 160);
  x.fillStyle = '#e2b34c';
  x.fillRect(0, 18, 256, 8);
  x.fillRect(0, 134, 256, 8);
  x.beginPath();
  x.moveTo(128, 44); x.lineTo(176, 70); x.lineTo(150, 74); x.lineTo(128, 118); x.lineTo(106, 74); x.lineTo(80, 70);
  x.closePath();
  x.fill();
  return canvasTexture(c);
}

function glowTexture() {
  const c = makeCanvas(128, 128);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return canvasTexture(c);
}

/* ------------------------------------------------------------------ */
/*  Lots de géométrie fusionnés par matériau                           */
/* ------------------------------------------------------------------ */
const _c = new THREE.Color();
/**
 * Accumule des géométries (position, normale, uv, couleur) pour un seul draw call.
 * UV « monde » (projection selon la normale dominante) : la texture garde la même
 * échelle sur un mur de 2 m ou de 30 m.
 */
class Batch {
  constructor(uvScale = 0.25) { this.list = []; this.uvScale = uvScale; }
  add(g, color, { base = null, keepUV = false, shade = 1 } = {}) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    if (!keepUV) {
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
      // pied des murs plus sombre : poussière et éclaboussures
      const k = base === null ? 1 : 0.8 + 0.2 * smoothstep(0, 1.6, p.getY(i) - base);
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

/** dôme bulbeux (oignon) par révolution, rayon 1, hauteur ~2.1 */
function onionGeometry(r, seg = 20) {
  const pts = [[1, 0], [1.1, 0.22], [1.17, 0.5], [1.12, 0.78], [0.94, 1.05], [0.68, 1.3], [0.4, 1.55], [0.16, 1.8], [0.05, 2.0], [0, 2.1]]
    .map(([a, b]) => new THREE.Vector2(a * r, b * r));
  return new THREE.LatheGeometry(pts, seg);
}
function domeGeometry(r, squash = 1, seg = 20) {
  const g = new THREE.SphereGeometry(r, seg, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(1, squash, 1);
  return g;
}

/**
 * Toile tendue entre quatre coins (a, b le long du premier bord ; d, c en face),
 * creusée au milieu par la pesanteur.
 */
function clothGeometry(a, b, c, d, sag, segU = 8, segV = 4) {
  const g = new THREE.PlaneGeometry(1, 1, segU, segV);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  const P = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    A.lerpVectors(a, b, u);
    B.lerpVectors(d, c, u);
    P.lerpVectors(A, B, v);
    P.y -= sag * Math.sin(u * Math.PI) * (0.35 + 0.65 * Math.sin(v * Math.PI));
    p.setXYZ(i, P.x, P.y, P.z);
  }
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------------ */
/*  Ciel du désert                                                     */
/* ------------------------------------------------------------------ */
const SKY = { zenith: new THREE.Color(0x3f7fc6), mid: new THREE.Color(0x9cc4e2), horizon: new THREE.Color(0xf4e2c4) };
function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    uniforms: {
      uZenith: { value: SKY.zenith }, uMid: { value: SKY.mid }, uHorizon: { value: SKY.horizon },
      uSunDir: { value: SUN_DIR.clone() }, uTime: { value: 0 },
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
      uniform vec3 uZenith, uMid, uHorizon, uSunDir;
      uniform float uTime;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        // brume de chaleur : l'horizon ondule très légèrement
        float wob = sin(atan(d.z, d.x) * 90.0 + uTime * 2.3) * sin(atan(d.z, d.x) * 37.0 - uTime * 1.7) * 0.004;
        float h = max(d.y + wob, 0.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, h));
        col = mix(col, uZenith, smoothstep(0.22, 0.8, h));
        float s = max(dot(d, uSunDir), 0.0);
        col += vec3(1.0, 0.86, 0.6) * (pow(s, 5.0) * 0.22 + pow(s, 64.0) * 0.35 + pow(s, 1400.0) * 5.0);
        // bande blanchie de chaleur au ras du sol
        col = mix(col, vec3(1.0, 0.95, 0.86), smoothstep(0.05, 0.0, h) * 0.35);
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
/*  Mer (même modèle que la plage, eau plus turquoise)                 */
/* ------------------------------------------------------------------ */
function makeOcean(fogColor) {
  const geo = new THREE.PlaneGeometry(2600, 1200, 180, 90);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -560);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: SUN_DIR.clone() },
      uSunColor: { value: new THREE.Color(1.0, 0.9, 0.74) },
      uZenith: { value: SKY.mid.clone() },
      uHorizon: { value: SKY.horizon.clone() },
      uDeep: { value: new THREE.Color(0x0a5a78) },
      uShallow: { value: new THREE.Color(0x45d0c4) },
      uFog: { value: fogColor.clone() },
    },
    vertexShader: /* glsl */`
      uniform float uTime;
      varying vec3 vWorld;
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
        float shoreFade = smoothstep(-12.0, -45.0, p.z);
        float h = 0.0;
        h += 0.2 * sin(dot(p.xz, vec2(0.08, 0.6)) * 0.12 + uTime * 0.9);
        h += 0.1 * sin(dot(p.xz, vec2(-0.5, 0.86)) * 0.09 + uTime * 0.7);
        h += 0.07 * sin(dot(p.xz, vec2(0.9, 0.4)) * 0.17 + uTime * 1.3);
        p.y += h * (0.2 + 0.8 * shoreFade);
        vWorld = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform vec3 uSunDir, uSunColor, uZenith, uHorizon, uDeep, uShallow, uFog;
      varying vec3 vWorld;
      ${GROUND_GLSL}
      vec2 waveGrad(vec2 p, vec2 dir, float freq, float amp, float speed) {
        float ph = dot(p, normalize(dir)) * freq + uTime * speed;
        return normalize(dir) * freq * amp * cos(ph);
      }
      void main() {
        vec2 p = vWorld.xz;
        float dist = length(cameraPosition - vWorld);
        float detail = exp(-dist * 0.006);
        vec2 g = vec2(0.0);
        g += waveGrad(p, vec2(0.1, 1.0), 0.12, 0.2, 0.9);
        g += waveGrad(p, vec2(-0.6, 1.0), 0.21, 0.09, 1.1);
        g += waveGrad(p, vec2(1.0, 0.3), 0.37, 0.05, 1.6);
        g += waveGrad(p, vec2(0.7, -0.4), 0.9, 0.028, 2.3) * detail;
        g += waveGrad(p, vec2(-0.3, -0.9), 1.7, 0.015, 3.1) * detail;
        g += waveGrad(p, vec2(0.95, 0.6), 3.1, 0.008, 4.0) * detail;
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 r = reflect(-v, n);
        vec3 sky = mix(uHorizon, uZenith, clamp(r.y * 1.8, 0.0, 1.0));
        float spec = pow(max(dot(r, uSunDir), 0.0), 260.0) * 6.0 + pow(max(dot(r, uSunDir), 0.0), 40.0) * 0.25;
        float depth = max(0.0, -groundHeight(p)) - vWorld.y;
        depth = max(depth, 0.0);
        vec3 body = mix(uDeep, uShallow, exp(-depth * 0.45));
        vec3 col = mix(body, sky, fres) + uSunColor * spec;
        float d = p.y - shoreZ(p.x);
        float breakup = sin(p.x * 0.31 + p.y * 0.7) * sin(p.x * 0.17 - uTime * 0.4) * 0.5 + 0.5;
        float swash = sin(d * 0.75 + uTime * 1.1 + sin(p.x * 0.09) * 2.4) * 0.5 + 0.5;
        float foam = smoothstep(0.32, 0.0, depth) * (0.45 + 0.55 * swash * breakup);
        foam += smoothstep(0.8, 0.55, depth) * smoothstep(0.82, 1.0, swash) * breakup * 0.45;
        // clapot blanc au pied du quai
        float qk = quayK(p.x) * smoothstep(-2.2, -0.2, d);
        foam = max(foam, qk * (0.25 + 0.35 * breakup * swash));
        col = mix(col, vec3(0.97, 0.98, 0.96), clamp(foam, 0.0, 1.0));
        float alpha = clamp(0.35 + depth * 1.6 + fres * 0.5 + foam, 0.0, 1.0);
        float fog = 1.0 - exp(-pow(dist * 0.0014, 1.6));
        col = mix(col, uFog, fog);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}

/* ------------------------------------------------------------------ */
/*  Terrain : grille resserrée sur la ville, lâche vers l'horizon      */
/* ------------------------------------------------------------------ */
function makeTerrain() {
  const NX = 360, NZ = 300;
  const geo = new THREE.PlaneGeometry(2, 2, NX, NZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const mapX = (u) => 230 * u + 370 * u * u * u;          // ±600 m, ~1.3 m de pas au centre
  const mapZ = (v) => 70 + 210 * v + 260 * v * v * v;     // -400 … 540 m
  for (let i = 0; i < pos.count; i++) {
    const x = mapX(pos.getX(i)), z = mapZ(pos.getZ(i));
    pos.setXYZ(i, x, groundHeight(x, z), z);
    uv.setXY(i, x / 3.2, z / 3.2);
  }
  geo.computeVertexNormals();
  const nor = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const C = {
    dry: new THREE.Color(0xe8c48c), crest: new THREE.Color(0xf7dfb2), trough: new THREE.Color(0xcf9558),
    wet: new THREE.Color(0xa9875c), under: new THREE.Color(0x7f9a86), city: new THREE.Color(0xd8bc90),
    rock: new THREE.Color(0xc4845a), rockDark: new THREE.Color(0x9a5c3c), grass: new THREE.Color(0x8a9a4a),
  };
  const t = new THREE.Color(), t2 = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const d = z - shoreZ(x);
    if (d < 0) t.copy(C.wet).lerp(C.under, smoothstep(0, -16, d));
    else {
      // dunes : crêtes claires, creux orangés
      const df = duneField(x, z);
      t.copy(C.trough).lerp(C.dry, smoothstep(2, 7, df)).lerp(C.crest, smoothstep(9, 13, df));
      t.lerp(C.wet, smoothstep(4, 0.3, d) * 0.8);
      const ax = Math.abs(x);
      const cm = (1 - smoothstep(48, 60, ax)) * (1 - smoothstep(166, 182, z)) * smoothstep(-2, 12, d);
      t.lerp(C.city, cm);
      // herbe rase autour de l'oasis
      const od = Math.hypot(x - OASIS.x, z - OASIS.z);
      t.lerp(C.grass, smoothstep(22, 13, od) * 0.75);
      t.lerp(C.wet, smoothstep(12, 9, od) * 0.8);
      // falaises : grès rouge stratifié
      const steep = smoothstep(0.86, 0.6, nor.getY(i));
      if (steep > 0) {
        t2.copy(C.rock).lerp(C.rockDark, 0.5 + 0.5 * Math.sin(y * 1.9 + Math.sin(x * 0.3) * 0.8));
        t.lerp(t2, steep);
      }
    }
    colors[i * 3] = t.r; colors[i * 3 + 1] = t.g; colors[i * 3 + 2] = t.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const ripples = rippleNormalTexture();
  ripples.repeat.set(0.5, 0.5);
  const mat = new THREE.MeshStandardMaterial({
    map: sandTexture(), normalMap: ripples, normalScale: new THREE.Vector2(0.45, 0.45),
    vertexColors: true, roughness: 0.95, metalness: 0,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;   // la mesa projette son ombre sur la ville
  return mesh;
}

/* ------------------------------------------------------------------ */
/*  Palmiers dattiers (instanciés)                                     */
/* ------------------------------------------------------------------ */
function palmGeometries() {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.25, 3.5, 0),
    new THREE.Vector3(0.8, 7, 0), new THREE.Vector3(1.5, 10, 0),
  ]);
  const RINGS = 30, SEG = 8;
  const frames = curve.computeFrenetFrames(RINGS, false);
  const pos = [], nor = [], col = [], idx = [];
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    curve.getPointAt(t, P);
    const r = 0.36 * (1 - 0.35 * t) * (i % 2 ? 1.0 : 1.1);
    const shade = i % 2 ? 0.72 : 1.0;
    for (let j = 0; j <= SEG; j++) {
      const a = (j / SEG) * Math.PI * 2;
      N.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a));
      pos.push(P.x + N.x * r, P.y + N.y * r, P.z + N.z * r);
      nor.push(N.x, N.y, N.z);
      col.push(0.6 * shade, 0.47 * shade, 0.33 * shade);
    }
  }
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SEG; j++) {
      const a = i * (SEG + 1) + j, b = a + SEG + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const trunk = new THREE.BufferGeometry();
  trunk.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  trunk.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  trunk.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  trunk.setIndex(idx);
  const top = curve.getPointAt(1);
  const fronds = [];
  const FL = 4.6;
  for (let k = 0; k < 14; k++) {
    const g = new THREE.PlaneGeometry(1.4, FL, 1, 10);
    const p = g.attributes.position;
    const up = k < 5 ? 0.9 : 0.45;   // quelques palmes dressées, les autres retombent
    for (let i = 0; i < p.count; i++) {
      const s = p.getY(i) / FL + 0.5;
      const along = s * FL;
      p.setXYZ(i, p.getX(i) * (0.3 + 0.7 * Math.sin(Math.min(1, s * 1.2) * Math.PI * 0.9)), up * along - 0.62 * along * along / FL * 1.5, along);
    }
    g.computeVertexNormals();
    g.rotateY((k / 14) * Math.PI * 2 * (k < 5 ? 1 : 1) + (k % 3) * 0.3);
    fronds.push(g);
  }
  const crown = mergeGeometries(fronds);
  crown.translate(top.x, top.y, top.z);
  // grappes de dattes
  const dates = [];
  for (let k = 0; k < 4; k++) {
    const s = new THREE.SphereGeometry(0.2, 8, 6);
    s.scale(1, 1.7, 1);
    const a = k * 1.6;
    s.translate(top.x + Math.cos(a) * 0.4, top.y - 0.6, top.z + Math.sin(a) * 0.4);
    dates.push(s);
  }
  return { trunk, crown, dates: mergeGeometries(dates) };
}

function makePalms(spots, colliders) {
  const { trunk, crown, dates } = palmGeometries();
  const r = rng(808);
  const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const frondMat = new THREE.MeshStandardMaterial({ map: frondTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75 });
  const dateMat = new THREE.MeshStandardMaterial({ color: 0x9a5a26, roughness: 0.6 });
  const n = spots.length;
  const trunks = new THREE.InstancedMesh(trunk, trunkMat, n);
  const crowns = new THREE.InstancedMesh(crown, frondMat, n);
  const datesM = new THREE.InstancedMesh(dates, dateMat, n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const e = new THREE.Euler();
  spots.forEach((sp, i) => {
    const sc = (sp.s ?? 1) * (0.8 + r() * 0.4);
    q.setFromEuler(e.set(0, r() * Math.PI * 2, 0));
    s.set(sc, sc, sc);
    p.set(sp.x, (sp.y ?? groundHeight(sp.x, sp.z)) - 0.2, sp.z);
    m.compose(p, q, s);
    trunks.setMatrixAt(i, m);
    crowns.setMatrixAt(i, m);
    datesM.setMatrixAt(i, m);
    if (!sp.noCollide) colliders.circles.push({ x: sp.x, z: sp.z, r: 0.5 * sc });
  });
  for (const im of [trunks, crowns, datesM]) {
    im.castShadow = true;
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
  }
  return [trunks, crowns, datesM];
}

/* ------------------------------------------------------------------ */
/*  Jarres (instanciées, teintes par instance)                         */
/* ------------------------------------------------------------------ */
function makeJars(spots) {
  const pts = [[0, 0], [0.18, 0.01], [0.3, 0.12], [0.36, 0.35], [0.33, 0.58], [0.2, 0.74], [0.13, 0.8], [0.15, 0.88], [0.17, 0.9], [0.12, 0.9]]
    .map(([a, b]) => new THREE.Vector2(a, b));
  const geo = new THREE.LatheGeometry(pts, 14);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
  const im = new THREE.InstancedMesh(geo, mat, spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const palette = [0xb0603a, 0xc27a48, 0x9c4f2e, 0xc98f5a, 0x2f6e9a, 0xd8c3a0];
  const r = rng(61);
  spots.forEach((sp, i) => {
    const sc = sp.s * (0.85 + r() * 0.35);
    s.set(sc, sc * (0.9 + r() * 0.3), sc);
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, r() * 6.28);
    p.set(sp.x, sp.y ?? groundHeight(sp.x, sp.z), sp.z);
    m.compose(p, q, s);
    im.setMatrixAt(i, m);
    im.setColorAt(i, _c.set(palette[r() < 0.12 ? 4 + Math.floor(r() * 2) : Math.floor(r() * 4)]));
  });
  im.castShadow = true;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

/* ------------------------------------------------------------------ */
/*  Canards de course (Karoo stylisé)                                  */
/* ------------------------------------------------------------------ */
function duckGeometries() {
  const B = new Batch(1);
  const body = new THREE.SphereGeometry(1, 18, 12);
  body.scale(1.15, 0.82, 0.78);
  body.translate(0, 1.75, 0);
  B.add(body, 0xf0dfb6, { keepUV: true });
  // ailes repliées, un ton plus brun
  for (const sz of [-1, 1]) {
    const w = new THREE.SphereGeometry(1, 14, 8);
    w.scale(0.85, 0.42, 0.18);
    w.rotateZ(-0.25);
    w.translate(-0.15, 1.85, sz * 0.7);
    B.add(w, 0xc89b62, { keepUV: true });
  }
  // queue relevée
  const tail = new THREE.ConeGeometry(0.42, 0.9, 10);
  tail.rotateZ(Math.PI / 2 + 0.6);
  tail.translate(-1.25, 2.05, 0);
  B.add(tail, 0xc89b62, { keepUV: true });
  // cou
  const neck = new THREE.CylinderGeometry(0.24, 0.34, 1.5, 12);
  neck.rotateZ(-0.3);
  neck.translate(0.85, 2.7, 0);
  B.add(neck, 0xf0dfb6, { keepUV: true });
  const head = new THREE.SphereGeometry(0.46, 16, 12);
  head.scale(1.1, 0.95, 0.9);
  head.translate(1.12, 3.5, 0);
  B.add(head, 0xf3e4c0, { keepUV: true });
  // bec large, pointe noire
  const beak = new THREE.SphereGeometry(1, 14, 8);
  beak.scale(0.55, 0.13, 0.26);
  beak.translate(1.68, 3.4, 0);
  B.add(beak, 0xe9a23a, { keepUV: true });
  const tip = new THREE.SphereGeometry(0.1, 8, 6);
  tip.translate(2.18, 3.42, 0);
  B.add(tip, 0x222222, { keepUV: true });
  // yeux et mèche du front (les plumes de Karoo)
  for (const sz of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.07, 8, 6);
    eye.translate(1.42, 3.62, sz * 0.34);
    B.add(eye, 0x141414, { keepUV: true });
  }
  const tuft = new THREE.ConeGeometry(0.1, 0.5, 6);
  tuft.rotateZ(0.5);
  tuft.translate(1.0, 4.0, 0);
  B.add(tuft, 0xc89b62, { keepUV: true });
  // selle de course rouge et galon jaune
  const saddle = new THREE.CylinderGeometry(0.62, 0.62, 0.9, 16, 1, true, -Math.PI / 2, Math.PI);
  saddle.rotateX(Math.PI / 2);
  saddle.rotateY(Math.PI / 2);
  saddle.scale(1, 1, 1.3);
  saddle.translate(-0.1, 2.25, 0);
  B.add(saddle, 0xb5262c, { keepUV: true });
  const bodyGeo = mergeGeometries(B.list);
  // patte (origine à la hanche), réutilisée à gauche et à droite
  const L = new Batch(1);
  const leg = new THREE.CylinderGeometry(0.08, 0.1, 1.15, 8);
  leg.translate(0, -0.58, 0);
  L.add(leg, 0xe39a3a, { keepUV: true });
  const foot = new THREE.BoxGeometry(0.55, 0.06, 0.38);
  foot.translate(0.18, -1.15, 0);
  L.add(foot, 0xe39a3a, { keepUV: true });
  return { body: bodyGeo, leg: mergeGeometries(L.list) };
}

function makeDucks(count) {
  const { body, leg } = duckGeometries();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  const bodies = new THREE.InstancedMesh(body, mat, count);
  const legs = new THREE.InstancedMesh(leg, mat, count * 2);
  for (const im of [bodies, legs]) {
    im.castShadow = false;   // les ombres sont figées : un canard qui court n'en projette pas
    im.receiveShadow = false;
    im.frustumCulled = false;
  }
  const M = new THREE.Matrix4(), H = new THREE.Matrix4(), R = new THREE.Matrix4(), L = new THREE.Matrix4();
  const q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
  const e = new THREE.Euler();
  /** place le canard i en (x, y, z), cap yaw, cycle de foulée phase, amplitude stride */
  function set(i, x, y, z, yaw, phase, stride, scale = 1) {
    const bob = Math.abs(Math.sin(phase)) * 0.18 * stride;
    q.setFromEuler(e.set(0, yaw, Math.sin(phase * 2) * 0.04 * stride - 0.12 * stride));
    p.set(x, y + bob, z);
    s.setScalar(scale);
    M.compose(p, q, s);
    bodies.setMatrixAt(i, M);
    for (let k = 0; k < 2; k++) {
      const sw = Math.sin(phase + k * Math.PI) * 0.75 * stride;
      H.makeTranslation(0.05, 1.2, k ? 0.32 : -0.32);
      R.makeRotationZ(sw);
      legs.setMatrixAt(i * 2 + k, L.copy(M).multiply(H).multiply(R));
    }
  }
  return {
    meshes: [bodies, legs],
    set,
    commit() { bodies.instanceMatrix.needsUpdate = true; legs.instanceMatrix.needsUpdate = true; },
  };
}

/* ------------------------------------------------------------------ */
/*  Tourbillon de sable                                                */
/* ------------------------------------------------------------------ */
function makeWhirlwind(fogColor) {
  const pts = [[1.0, 0], [1.4, 3], [2.2, 8], [3.6, 16], [5.6, 25], [8.2, 34], [10.5, 41], [11.5, 45]]
    .map(([a, b]) => new THREE.Vector2(a, b));
  const geo = new THREE.LatheGeometry(pts, 40);
  const make = (speed, freq, opacity, scale) => new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 }, uSpeed: { value: speed }, uFreq: { value: freq }, uOpacity: { value: opacity },
      uFog: { value: fogColor.clone() }, uScale: { value: scale },
    },
    vertexShader: /* glsl */`
      uniform float uTime, uScale;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vec3 p = position * vec3(uScale, 1.0, uScale);
        // la colonne serpente
        p.x += sin(p.y * 0.07 + uTime * 0.8) * p.y * 0.08;
        p.z += cos(p.y * 0.06 + uTime * 0.6) * p.y * 0.06;
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime, uSpeed, uFreq, uOpacity;
      uniform vec3 uFog;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        float a = vUv.x * 6.28318;
        float s1 = sin(a * 3.0 + vUv.y * uFreq - uTime * uSpeed) * 0.5 + 0.5;
        float s2 = sin(a * 5.0 - vUv.y * uFreq * 1.7 - uTime * uSpeed * 1.4 + 1.7) * 0.5 + 0.5;
        float s3 = sin(a * 9.0 + vUv.y * 40.0 - uTime * uSpeed * 2.1) * 0.5 + 0.5;
        float streak = smoothstep(0.18, 0.85, s1 * 0.55 + s2 * 0.45) * (0.65 + 0.35 * s3);
        float fade = smoothstep(0.0, 0.1, vUv.y) * smoothstep(1.0, 0.5, vUv.y);
        float alpha = streak * fade * uOpacity * (0.55 + 0.45 * (1.0 - vUv.y));
        vec3 col = mix(vec3(0.55, 0.38, 0.22), vec3(0.86, 0.68, 0.46), s2);
        float dist = length(cameraPosition - vWorld);
        float fog = 1.0 - exp(-pow(dist * 0.0014, 1.6));
        col = mix(col, uFog, fog * 0.8);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  }));
  const g = new THREE.Group();
  const outer = make(5.0, 16.0, 0.85, 1.0);
  const mid = make(6.2, 19.0, 0.9, 0.8);
  const inner = make(7.5, 22.0, 1.0, 0.6);
  g.add(outer, mid, inner);
  g.scale.setScalar(1.25);
  // jupe de poussière au sol
  const skirt = new THREE.Mesh(new THREE.CircleGeometry(14, 32), new THREE.MeshBasicMaterial({
    map: glowTexture(), color: 0xd9b07c, transparent: true, opacity: 0.55, depthWrite: false,
  }));
  skirt.rotation.x = -Math.PI / 2;
  skirt.position.y = 0.6;
  g.add(skirt);
  const mats = [outer.material, mid.material, inner.material];
  return {
    group: g,
    tick(t) { for (const m of mats) m.uniforms.uTime.value = t; },
  };
}

/* ------------------------------------------------------------------ */
/*  Vautours qui tournent au-dessus du désert                          */
/* ------------------------------------------------------------------ */
function makeVultures() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0, -1.6, 0.2, -0.5, -0.3, 0, 0.5,
    0, 0, 0, 0.3, 0, 0.5, 1.6, 0.2, -0.5,
    -0.15, 0, 0.3, 0.15, 0, 0.3, 0, 0, -0.9,
  ], 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshBasicMaterial({ color: 0x2b211b, side: THREE.DoubleSide });
  const group = new THREE.Group();
  const birds = [];
  const r = rng(17);
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(geo, mat);
    m.userData = { rad: 18 + r() * 20, h: 55 + r() * 25, sp: 0.08 + r() * 0.06, ph: r() * 6.28, cx: -60 + r() * 120, cz: 120 + r() * 90 };
    group.add(m);
    birds.push(m);
  }
  const tick = (t) => {
    for (const m of birds) {
      const u = m.userData;
      const a = u.ph + t * u.sp;
      m.position.set(u.cx + Math.cos(a) * u.rad, u.h + Math.sin(t * 0.3 + u.ph) * 2, u.cz + Math.sin(a) * u.rad);
      m.rotation.set(0, -a, 0.35);
      m.scale.set(1.4, 1 + Math.sin(t * 1.2 + u.ph) * 0.25, 1.4);
    }
  };
  return { group, tick };
}

/* ------------------------------------------------------------------ */
/*  Remparts                                                           */
/* ------------------------------------------------------------------ */
const WALL = [[-36.3, 2], [-46, 8], [-56, 22], [-58, 150], [-42, 176], [42, 176], [58, 150], [56, 22], [46, 8], [36.3, 2]];
const GATES = [{ seg: 2, z0: 51, z1: 59 }, { seg: 6, z0: 51, z1: 59 }];
const WALL_H = 7.5, WALL_T = 2.4;

function inGate(seg, z) {
  return GATES.some((g) => g.seg === seg && z > g.z0 && z < g.z1);
}

function buildWalls(A, colliders) {
  const col = 0xd2aa74;
  const r = rng(12);
  for (let s = 0; s < WALL.length - 1; s++) {
    const [ax, az] = WALL[s], [bx, bz] = WALL[s + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    const n = Math.ceil(len / 2.4);
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n, tm = (t0 + t1) / 2;
      const x = mix(ax, bx, tm), z = mix(az, bz, tm);
      if (inGate(s, z)) continue;
      const g = Math.min(groundHeight(mix(ax, bx, t0), mix(az, bz, t0)), groundHeight(mix(ax, bx, t1), mix(az, bz, t1)));
      const seg = len / n + 0.06;
      const shade = 0.94 + r() * 0.1;
      A.box(seg, WALL_H + 4, WALL_T, x, g - 4 + (WALL_H + 4) / 2, z, col, { ry: yaw, base: g, shade });
      // chemin de ronde à merlons
      for (const off of [-0.6, 0.6]) {
        const px = x + Math.cos(yaw) * off * seg * 0.5, pz = z - Math.sin(yaw) * off * seg * 0.5;
        A.box(0.75, 1.1, WALL_T + 0.1, px, g + WALL_H + 0.5, pz, col, { ry: yaw, shade: shade * 0.97 });
      }
    }
    colliders.walls.push({ ax, az, bx, bz, seg: s });
  }
  // tours rondes aux angles
  const tower = (x, z, rad, h, dome) => {
    const g = groundHeight(x, z);
    A.cyl(rad, rad * 1.08, h + 4, x, g - 4 + (h + 4) / 2, z, 0xd8b27c, 20, { base: g });
    A.cyl(rad + 0.25, rad + 0.25, 0.5, x, g + h - 0.2, z, 0xc79e68, 20);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      A.box(0.8, 1.1, 0.6, x + Math.cos(a) * (rad - 0.1), g + h + 0.55, z + Math.sin(a) * (rad - 0.1), 0xd8b27c, { ry: -a });
    }
    colliders.circles.push({ x, z, r: rad + 0.2 });
    return g + h;
  };
  const tops = [];
  for (let i = 1; i < WALL.length - 1; i++) tops.push({ x: WALL[i][0], z: WALL[i][1], y: tower(WALL[i][0], WALL[i][1], 3.4, WALL_H + 2.5) });
  // portes de la ville : deux tours, un linteau, un arc
  for (const gate of GATES) {
    const [ax, az] = WALL[gate.seg], [bx, bz] = WALL[gate.seg + 1];
    const xAt = (z) => mix(ax, bx, (z - az) / (bz - az));
    tower(xAt(gate.z0 - 1.6), gate.z0 - 1.6, 3.0, WALL_H + 4);
    tower(xAt(gate.z1 + 1.6), gate.z1 + 1.6, 3.0, WALL_H + 4);
    const zm = (gate.z0 + gate.z1) / 2, xm = xAt(zm);
    const g = groundHeight(xm, zm);
    A.box(WALL_T + 0.4, 2.6, gate.z1 - gate.z0 + 1, xm, g + WALL_H - 0.4, zm, 0xcfa56f);
    for (let k = -2; k <= 2; k++) A.box(WALL_T + 0.5, 1.0, 0.8, xm, g + WALL_H + 1.4, zm + k * 1.8, 0xd2aa74);
  }
  return tops;
}

/* ------------------------------------------------------------------ */
/*  Maisons d'Alubarna                                                 */
/* ------------------------------------------------------------------ */
const WALL_COLORS = [0xe9d3a8, 0xe2c391, 0xf1e2c2, 0xd9b27f, 0xecd0a6, 0xe6c9a2, 0xf3e6cc, 0xd8a978, 0xe7b9a0];
const DOME_COLORS = [0xf4efe4, 0xf4efe4, 0x4fa6a0, 0x3f74b0, 0xd6a24a];
const CLOTH_COLORS = [0xc0392b, 0xe08a1e, 0x2a8a8a, 0x2c4f9e, 0xa8326e, 0xe2b93b, 0x6a3d9a, 0xd35400];
const DARK = 0x3a2a1e, WOOD = 0x6b4a2e;

function plazaDist(x, z) { return Math.hypot(x - PLAZA.x, z - PLAZA.z); }

/** vrai si un rectangle de maison est constructible (hors avenue, place, mesa, quai, remparts) */
function lotFree(x, z, w, d) {
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
  if (Math.abs(x0) > 51 || Math.abs(x1) > 51 || z0 < 9 || z1 > 168) return false;
  if (z0 < RAMP.z1 + 2 && x1 > -8.5 && x0 < 8.5) return false;   // avenue et escalier
  if (z0 < 58.5 && z1 > 51.5) return false;                         // rue transversale, d'une porte à l'autre
  for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [x, z]]) {
    if (plazaDist(cx, cz) < PLAZA.r + 2) return false;
    if (mesaSd(cx, cz) < 3.5) return false;
  }
  if (Math.hypot(Math.max(Math.abs(x - TOWER.x) - w / 2, 0), Math.max(Math.abs(z - TOWER.z) - d / 2, 0)) < 7) return false;
  // contre les remparts, garder une ruelle
  if (x0 < -50 + (z < 22 ? (22 - z) * 0.8 : 0) || x1 > 50 - (z < 22 ? (22 - z) * 0.8 : 0)) return false;
  return true;
}

function buildHouse(A, D, Cl, jars, colliders, r, x, z, w, d) {
  // assise : le point le plus bas du lot, la maison s'enfonce dans la pente
  const g = Math.min(groundHeight(x - w / 2, z - d / 2), groundHeight(x + w / 2, z - d / 2), groundHeight(x - w / 2, z + d / 2), groundHeight(x + w / 2, z + d / 2));
  const gTop = Math.max(groundHeight(x - w / 2, z - d / 2), groundHeight(x + w / 2, z + d / 2), groundHeight(x, z));
  const h = 3.6 + r() * 3.4 + (gTop - g);
  const col = WALL_COLORS[Math.floor(r() * WALL_COLORS.length)];
  const shade = 0.93 + r() * 0.1;
  const top = g + h;
  A.box(w, h + 2, d, x, g - 2 + (h + 2) / 2, z, col, { base: gTop, shade });
  // parapet
  const pc = 0.32, ph = 0.45;
  A.box(w + 0.1, ph, pc, x, top + ph / 2, z - d / 2 + pc / 2, col, { shade: shade * 0.97 });
  A.box(w + 0.1, ph, pc, x, top + ph / 2, z + d / 2 - pc / 2, col, { shade: shade * 0.97 });
  A.box(pc, ph, d, x - w / 2 + pc / 2, top + ph / 2, z, col, { shade: shade * 0.97 });
  A.box(pc, ph, d, x + w / 2 - pc / 2, top + ph / 2, z, col, { shade: shade * 0.97 });
  // poutres (vigas) qui dépassent sous le toit, façade avant et un côté
  const side = x >= 0 ? -1 : 1;   // le côté tourné vers l'avenue
  for (let bx = -w / 2 + 0.7; bx < w / 2 - 0.4; bx += 1.15) A.box(0.2, 0.2, 0.7, x + bx, top - 0.45, z - d / 2 - 0.2, WOOD);
  for (let bz = -d / 2 + 0.7; bz < d / 2 - 0.4; bz += 1.15) A.box(0.7, 0.2, 0.2, x + side * (w / 2 + 0.2), top - 0.45, z + bz, WOOD);
  // porte (côté mer) et petites fenêtres
  const doorX = x + (r() - 0.5) * (w - 2.4);
  const gd = groundHeight(doorX, z - d / 2 - 0.3);
  A.box(1.15, 2.1, 0.14, doorX, gd + 1.05, z - d / 2 - 0.02, DARK);
  A.box(1.6, 0.22, 0.3, doorX, gd + 2.25, z - d / 2 - 0.08, WOOD);
  const rows = h > 6 ? 2 : 1;
  for (let row = 0; row < rows; row++) {
    const wy = top - 1.35 - row * 2.6;
    if (wy < gTop + 2.6 && row > 0) continue;
    for (let wx = -w / 2 + 1.0; wx < w / 2 - 0.6; wx += 1.8) {
      if (Math.abs(x + wx - doorX) < 1.1 && wy < gd + 3) continue;
      if (r() < 0.25) continue;
      A.box(0.6, 0.85, 0.12, x + wx, wy, z - d / 2 - 0.02, DARK);
    }
    for (let wz = -d / 2 + 1.2; wz < d / 2 - 0.8; wz += 2.2) {
      if (r() < 0.4) continue;
      A.box(0.12, 0.85, 0.6, x + side * (w / 2 + 0.02), wy, z + wz, DARK);
    }
  }
  // étage en retrait
  if (r() < 0.45 && w > 6 && d > 6) {
    const uw = w * (0.4 + r() * 0.2), ud = d * (0.4 + r() * 0.2), uh = 2.4 + r() * 0.8;
    const ux = x + (r() < 0.5 ? -1 : 1) * (w - uw) / 2 * 0.9, uz = z + (d - ud) / 2 * 0.9;
    A.box(uw, uh, ud, ux, top + uh / 2, uz, col, { shade: shade * 1.02 });
    A.box(uw + 0.1, 0.4, ud + 0.1, ux, top + uh + 0.2, uz, col, { shade });
    A.box(0.55, 0.8, 0.12, ux, top + uh - 1.1, uz - ud / 2 - 0.02, DARK);
    if (r() < 0.35) {
      const dr = Math.min(uw, ud) * 0.34;
      D.cyl(dr, dr, 0.5, ux, top + uh + 0.65, uz, col, 18);
      D.add(domeGeometry(dr, 1.05).translate(ux, top + uh + 0.9, uz), DOME_COLORS[Math.floor(r() * DOME_COLORS.length)]);
    }
  } else if (r() < 0.28) {
    // coupole sur le toit
    const dr = Math.min(w, d) * 0.27;
    const dx = x + (r() - 0.5) * (w - dr * 2 - 0.8), dz = z + (r() - 0.5) * (d - dr * 2 - 0.8);
    D.cyl(dr, dr, 0.7, dx, top + 0.35, dz, col, 20);
    D.add(domeGeometry(dr, 1.0 + r() * 0.3).translate(dx, top + 0.7, dz), DOME_COLORS[Math.floor(r() * DOME_COLORS.length)]);
  }
  // auvent de toile au-dessus de la porte
  if (r() < 0.45) {
    const zf = z - d / 2, y0 = gd + 2.7;
    const c = CLOTH_COLORS[Math.floor(r() * CLOTH_COLORS.length)];
    Cl.add(clothGeometry(
      new THREE.Vector3(doorX - 1.4, y0, zf), new THREE.Vector3(doorX + 1.4, y0, zf),
      new THREE.Vector3(doorX + 1.4, y0 - 0.7, zf - 1.5), new THREE.Vector3(doorX - 1.4, y0 - 0.7, zf - 1.5), 0.12, 4, 2,
    ), c, { keepUV: true });
    A.box(0.07, y0 - 0.7 - gd, 0.07, doorX - 1.35, gd + (y0 - 0.7 - gd) / 2, zf - 1.45, WOOD);
    A.box(0.07, y0 - 0.7 - gd, 0.07, doorX + 1.35, gd + (y0 - 0.7 - gd) / 2, zf - 1.45, WOOD);
  }
  if (r() < 0.5) {
    const n = 1 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) jars.push({ x: doorX + (k % 2 ? 1 : -1) * (1.0 + k * 0.35), z: z - d / 2 - 0.45 - r() * 0.3, s: 0.9 + r() * 0.4 });
  }
  colliders.rects.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
}

function buildCity(A, D, Cl, jars, colliders) {
  const r = rng(1999);
  const CELL = 9.2;
  let count = 0;
  for (let gx = -46; gx <= 46.1; gx += CELL) {
    for (let gz = 13; gz <= 170; gz += CELL) {
      if (r() < 0.06) continue;   // une cour intérieure de temps en temps
      for (let tries = 0; tries < 8; tries++) {
        const w = 4.6 + r() * 3.4 * (tries < 4 ? 1 : 0.5), d = 4.6 + r() * 3.4 * (tries < 4 ? 1 : 0.5);
        const x = gx + (r() - 0.5) * (CELL - w - 1.4), z = gz + (r() - 0.5) * (CELL - d - 1.4);
        if (!lotFree(x, z, w, d)) continue;
        buildHouse(A, D, Cl, jars, colliders, r, x, z, w, d);
        count++;
        break;
      }
    }
  }
  return count;
}

/* ------------------------------------------------------------------ */
/*  Palais royal, sur sa mesa                                          */
/* ------------------------------------------------------------------ */
const PAL = 0xf1e2c4, PAL2 = 0xe6cfa6, TEAL = 0x3c9d97, GOLD = 0xd9b45a;

function archOpening(A, x, y, z, w, h, nz = -1, color = DARK, ry = 0) {
  // ouverture en plein cintre, posée sur la façade (normale -Z, ou tournée de ry)
  A.box(w, h - w / 2, 0.16, x, y + (h - w / 2) / 2, z + nz * 0.04, color, { ry });
  A.cyl(w / 2, w / 2, 0.16, x, y + h - w / 2, z + nz * 0.04, color, 14, { rx: Math.PI / 2, ry });
}

function buildPalace(A, D, S, G, colliders) {
  const y0 = MESA.top;
  const cz = MESA.z;
  // terrasse dallée
  S.box(60, 1.2, 38, 0, y0 - 0.3, cz + 2, 0xd9cdb6);
  // corps principal
  const mw = 32, md = 15, mh = 13, mz = cz - 1;
  A.box(mw, mh + 1, md, 0, y0 + 0.3 + mh / 2, mz, PAL, { base: y0 });
  A.box(mw + 0.8, 0.7, md + 0.8, 0, y0 + mh + 0.6, mz, PAL2);
  A.box(mw * 0.62, 4.6, md * 0.7, 0, y0 + mh + 3, mz, PAL);
  A.box(mw * 0.62 + 0.6, 0.5, md * 0.7 + 0.6, 0, y0 + mh + 5.4, mz, PAL2);
  // merlons en dents de scie sur la corniche
  for (let k = -15; k <= 15; k += 1.5) A.box(0.7, 0.9, 0.5, k, y0 + mh + 1.4, mz - md / 2 - 0.1, PAL);
  // grand tambour et coupole centrale
  const dy = y0 + mh + 5.6;
  A.cyl(7.2, 7.2, 3.6, 0, dy + 1.8, mz, PAL, 32);
  A.cyl(7.5, 7.5, 0.45, 0, dy + 3.6, mz, TEAL, 32);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    A.box(0.7, 1.8, 0.2, Math.cos(a) * 7.22, dy + 1.8, mz + Math.sin(a) * 7.22, DARK, { ry: -a + Math.PI / 2 });
  }
  D.add(domeGeometry(7.2, 1.18, 36).translate(0, dy + 3.8, mz), 0xf6ecd8);
  G.cyl(0.25, 0.4, 1.6, 0, dy + 3.8 + 7.2 * 1.18 + 0.7, mz, GOLD, 10);
  G.add(new THREE.SphereGeometry(0.55, 12, 10).translate(0, dy + 3.8 + 7.2 * 1.18 + 1.8, mz), GOLD);
  G.add(new THREE.ConeGeometry(0.18, 1.6, 8).translate(0, dy + 3.8 + 7.2 * 1.18 + 3.0, mz), GOLD);
  // portique à colonnes devant l'entrée
  const pz = mz - md / 2 - 3.2;
  for (let k = 0; k < 8; k++) {
    const x = -10.5 + k * 3;
    A.cyl(0.55, 0.62, 9.6, x, y0 + 0.3 + 4.8, pz, 0xf6ead2, 16);
    A.box(1.4, 0.5, 1.4, x, y0 + 0.55, pz, PAL2);
    A.box(1.4, 0.5, 1.4, x, y0 + 9.9, pz, PAL2);
    colliders.circles.push({ x, z: pz, r: 0.7 });
  }
  A.box(24.5, 1.6, 3.8, 0, y0 + 10.9, pz + 0.6, PAL);
  A.box(25, 0.4, 4.2, 0, y0 + 11.8, pz + 0.6, TEAL);
  for (let k = -11.5; k <= 11.5; k += 1.4) A.box(0.6, 0.8, 0.4, k, y0 + 12.4, pz - 1.3, PAL);
  // portail et fenêtres en arc sur la façade
  archOpening(A, 0, y0 + 0.4, mz - md / 2, 4.2, 8.2);
  A.box(5.2, 0.5, 0.3, 0, y0 + 8.9, mz - md / 2 - 0.1, GOLD);
  for (const sx of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const x = sx * (5.2 + k * 3.4);
      archOpening(A, x, y0 + 1.2, mz - md / 2, 1.5, 3.6);
      archOpening(A, x, y0 + 7.0, mz - md / 2, 1.3, 3.2);
    }
  }
  // ailes latérales
  for (const sx of [-1, 1]) {
    const wx = sx * 25, ww = 12, wd = 17, wh = 8.5;
    A.box(ww, wh + 1, wd, wx, y0 + 0.3 + wh / 2, cz + 2, PAL, { base: y0 });
    A.box(ww + 0.6, 0.5, wd + 0.6, wx, y0 + wh + 0.55, cz + 2, PAL2);
    for (let k = -5; k <= 5; k += 1.5) A.box(0.6, 0.8, 0.45, wx + k, y0 + wh + 1.1, cz + 2 - wd / 2 - 0.05, PAL);
    for (let k = 0; k < 3; k++) archOpening(A, wx + (k - 1) * 3.4, y0 + 1.4, cz + 2 - wd / 2, 1.4, 3.6);
    colliders.rects.push({ x0: wx - ww / 2, x1: wx + ww / 2, z0: cz + 2 - wd / 2, z1: cz + 2 + wd / 2 });
  }
  colliders.rects.push({ x0: -mw / 2, x1: mw / 2, z0: mz - md / 2, z1: mz + md / 2 });
  // quatre tours rondes coiffées de bulbes
  const towerAt = (x, z, rad, h, bulb) => {
    A.cyl(rad, rad * 1.06, h, x, y0 + h / 2, z, PAL, 24, { base: y0 });
    for (const yy of [h * 0.45, h * 0.78]) A.cyl(rad + 0.18, rad + 0.18, 0.4, x, y0 + yy, z, PAL2, 24);
    A.cyl(rad + 0.45, rad + 0.2, 0.9, x, y0 + h + 0.2, z, PAL2, 24);
    A.cyl(rad + 0.5, rad + 0.5, 0.35, x, y0 + h + 0.8, z, TEAL, 24);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      archOpening(A, x + Math.cos(a) * (rad + 0.02), y0 + h * 0.6, z + Math.sin(a) * (rad + 0.02), 0.8, 2.2, 0, DARK, -a - Math.PI / 2);
    }
    D.add(onionGeometry(rad * bulb, 24).translate(x, y0 + h + 0.95, z), 0xf3e8d2);
    const ty = y0 + h + 0.95 + rad * bulb * 2.1;
    G.cyl(0.12, 0.2, 1.4, x, ty + 0.6, z, GOLD, 8);
    G.add(new THREE.SphereGeometry(0.3, 10, 8).translate(x, ty + 1.2, z), GOLD);
    colliders.circles.push({ x, z, r: rad + 0.3 });
    return ty + 1.4;
  };
  const flags = [];
  for (const sx of [-1, 1]) {
    towerAt(sx * 18.5, mz - md / 2 - 0.5, 3.3, 24, 1.0);
    towerAt(sx * 18.5, mz + md / 2 + 1, 3.3, 24, 1.0);
    flags.push({ x: sx * 9.5, z: cz + 14, y: towerAt(sx * 9.5, cz + 14, 1.9, 33, 1.15) });
  }
  // balustrade au bord de la mesa (sauf au débouché de l'escalier)
  const inset = 2.6;
  const hx = MESA.hx - inset, hz = MESA.hz - inset, rr = MESA.r - inset;
  const outline = [];
  const corners = [[hx - rr, hz - rr, 0], [-(hx - rr), hz - rr, Math.PI / 2], [-(hx - rr), -(hz - rr), Math.PI], [hx - rr, -(hz - rr), Math.PI * 1.5]];
  for (const [cx, czz, a0] of corners) {
    for (let k = 0; k <= 6; k++) {
      const a = a0 + (k / 6) * Math.PI / 2;
      outline.push([MESA.x + cx + Math.cos(a) * rr, MESA.z + czz + Math.sin(a) * rr]);
    }
  }
  outline.push(outline[0]);
  for (let i = 0; i < outline.length - 1; i++) {
    const [ax, az] = outline[i], [bx, bz] = outline[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / 3));
    const yaw = Math.atan2(-(bz - az), bx - ax);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = mix(ax, bx, t), z = mix(az, bz, t);
      if (Math.abs(x) < RAMP.hw + 0.8 && z < MESA.z) continue;
      A.box(len / n + 0.05, 1.0, 0.5, x, y0 + 0.5, z, PAL2, { ry: yaw });
      A.box(len / n + 0.15, 0.18, 0.7, x, y0 + 1.05, z, PAL, { ry: yaw });
    }
  }
  return flags;
}

/* ------------------------------------------------------------------ */
/*  Grand escalier                                                     */
/* ------------------------------------------------------------------ */
function buildStairs(S, A) {
  const n = 50;
  const dz = (RAMP.z1 - RAMP.z0) / n;
  const h0 = cityH(RAMP.z0);
  const rise = (MESA.top - h0) / n;
  for (let k = 0; k < n; k++) {
    const z = RAMP.z0 + (k + 0.5) * dz;
    const top = h0 + (k + 1) * rise;
    S.box(RAMP.hw * 2, rise + 1.2, dz + 0.02, 0, top - (rise + 1.2) / 2, z, 0xe8dcc4, { shade: k % 2 ? 0.97 : 1 });
    if (k % 2 === 0) {
      for (const sx of [-1, 1]) {
        const bt = top + 1.1;
        A.box(1.2, bt - (h0 - 2), dz * 2 + 0.03, sx * (RAMP.hw + 0.6), (bt + h0 - 2) / 2, z + dz * 0.5, PAL2, { base: h0 });
      }
    }
  }
  // pylônes au pied de l'escalier
  for (const sx of [-1, 1]) {
    const x = sx * (RAMP.hw + 0.8), z = RAMP.z0 - 0.4, g = groundHeight(x, z - 1);
    A.box(2, 4.2, 2, x, g + 2.1 - 0.5, z, PAL, { base: g });
    A.box(2.4, 0.4, 2.4, x, g + 3.8, z, PAL2);
  }
}

/* ------------------------------------------------------------------ */
/*  Tour de l'horloge                                                  */
/* ------------------------------------------------------------------ */
function buildClockTower(A, D, G, colliders) {
  const { x, z } = TOWER;
  const g = groundHeight(x, z) - 0.1;
  const C1 = 0xe8d2a6, C2 = 0xdcc092;
  A.box(8.4, 1.4, 8.4, x, g + 0.5, z, C2, { base: g });
  A.box(7, 20, 7, x, g + 10, z, C1, { base: g + 1 });
  for (const yy of [7, 13.5]) A.box(7.4, 0.4, 7.4, x, g + yy, z, C2);
  A.box(7.8, 0.6, 7.8, x, g + 20.2, z, C2);
  A.box(6.1, 7, 6.1, x, g + 23.9, z, C1);
  A.box(6.8, 0.6, 6.8, x, g + 27.6, z, C2);
  // arcades du beffroi : piliers d'angle et linteaux
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) A.box(1.3, 4.6, 1.3, x + sx * 2.45, g + 30.2, z + sz * 2.45, C1);
  // la cloche, dans l'ombre du beffroi
  G.add(new THREE.SphereGeometry(1.1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 1.3, 1).translate(x, g + 30.6, z), 0x8a6a2e);
  A.box(6.6, 1.0, 6.6, x, g + 32.8, z, C2);
  A.box(5.2, 0.6, 5.2, x, g + 33.6, z, C1);
  D.add(domeGeometry(2.9, 1.25, 28).translate(x, g + 33.9, z), 0xf3e8d2);
  G.cyl(0.1, 0.18, 1.5, x, g + 38.3, z, GOLD, 8);
  G.add(new THREE.SphereGeometry(0.32, 10, 8).translate(x, g + 39.2, z), GOLD);
  // portes et meurtrières
  archOpening(A, x, g + 1.2, z - 3.5, 2.2, 3.8);
  for (const yy of [8.5, 15]) archOpening(A, x, g + yy, z - 3.5, 0.9, 2.2);
  colliders.rects.push({ x0: x - 4.2, x1: x + 4.2, z0: z - 4.2, z1: z + 4.2 });
  // cadrans
  const faces = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ map: clockTexture(), roughness: 0.5 });
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const f = new THREE.Mesh(new THREE.CircleGeometry(2.35, 40), mat);
    f.position.set(x + Math.sin(a) * 3.08, g + 24, z + Math.cos(a) * 3.08);
    f.rotation.y = a;
    f.receiveShadow = true;
    faces.add(f);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.16, 8, 40), new THREE.MeshStandardMaterial({ color: GOLD, metalness: 0.9, roughness: 0.3 }));
    ring.position.copy(f.position);
    ring.rotation.y = a;
    faces.add(ring);
  }
  return { faces, top: g + 39.5 };
}

/* ------------------------------------------------------------------ */
/*  Fontaine de la grand-place                                         */
/* ------------------------------------------------------------------ */
function buildFountain(S, A, waterMat, colliders) {
  const { x, z } = PLAZA;
  const g = groundHeight(x, z);
  const ring = new THREE.TorusGeometry(4.2, 0.45, 8, 40);
  ring.rotateX(Math.PI / 2);
  ring.scale(1, 1.6, 1);
  ring.translate(x, g + 0.75, z);
  S.add(ring, 0xe6dac4);
  S.cyl(4.2, 4.3, 0.6, x, g + 0.2, z, 0xb9ad98, 40);
  S.cyl(0.7, 1.0, 2.6, x, g + 1.3, z, 0xe6dac4, 16);
  S.cyl(1.7, 0.9, 0.4, x, g + 2.7, z, 0xe6dac4, 20);
  A.cyl(0.3, 0.5, 1.0, x, g + 3.3, z, TEAL, 12);
  const water = new THREE.Mesh(new THREE.CircleGeometry(4.0, 40), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(x, g + 0.85, z);
  colliders.circles.push({ x, z, r: 4.7 });
  return water;
}

/* ------------------------------------------------------------------ */
/*  Port : quai, bittes, étals, barils                                 */
/* ------------------------------------------------------------------ */
function buildPort(S, A, Cl, jars, colliders) {
  const front = QUAY_Z - 0.25;
  const back = 3;
  S.box(72.6, 6.7, back - front, 0, 1.64 - 3.35, (front + back) / 2, 0xd8ccb4);
  // margelle en pierre plus claire au bord du quai
  S.box(72.6, 0.22, 0.9, 0, 1.73, front + 0.45, 0xeee4cf);
  // bittes d'amarrage
  for (let x = -33; x <= 33; x += 6) {
    A.cyl(0.32, 0.38, 0.8, x, 2.05, front + 0.7, 0x3d342b, 12);
    A.add(new THREE.SphereGeometry(0.38, 12, 8).translate(x, 2.45, front + 0.7), 0x3d342b);
    colliders.circles.push({ x, z: front + 0.7, r: 0.45 });
  }
  // échelles de fer contre le quai
  for (const x of [-24, 30]) {
    for (let k = 0; k < 7; k++) A.box(0.9, 0.06, 0.06, x, 1.4 - k * 0.45, front - 0.08, 0x2e2a26);
  }
  // étals du marché sous des toiles
  const r = rng(404);
  const stall = (x, z, c) => {
    const w = 3.4, d = 2.6, h = 2.6;
    const g = 1.64;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) A.box(0.12, h + (sz > 0 ? 0.5 : 0), 0.12, x + sx * w / 2, g + (h + (sz > 0 ? 0.5 : 0)) / 2, z + sz * d / 2, WOOD);
    A.box(w - 0.3, 0.12, d - 0.6, x, g + 0.95, z, 0x8a6440);
    A.box(w - 0.5, 0.9, d - 0.8, x, g + 0.45, z, 0x6b4a2e);
    // marchandises : petits tas colorés (épices, fruits)
    for (let k = 0; k < 4; k++) {
      const s = new THREE.SphereGeometry(0.3, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      s.scale(1, 0.7, 1);
      s.translate(x - 1.1 + k * 0.72, g + 1.01, z - 0.2);
      A.add(s, [0xc0392b, 0xe2a32b, 0x8a5a2b, 0x6e8b3d][k]);
    }
    Cl.add(clothGeometry(
      new THREE.Vector3(x - w / 2 - 0.2, g + h, z - d / 2 - 0.3), new THREE.Vector3(x + w / 2 + 0.2, g + h, z - d / 2 - 0.3),
      new THREE.Vector3(x + w / 2 + 0.2, g + h + 0.6, z + d / 2 + 0.1), new THREE.Vector3(x - w / 2 - 0.2, g + h + 0.6, z + d / 2 + 0.1), 0.25, 6, 4,
    ), c, { keepUV: true });
    colliders.rects.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
    for (let k = 0; k < 3; k++) jars.push({ x: x + w / 2 + 0.5, z: z - 0.8 + k * 0.7, y: g, s: 1.0 + r() * 0.3 });
  };
  stall(-28, -1, CLOTH_COLORS[0]);
  stall(-22.5, -0.6, CLOTH_COLORS[1]);
  stall(-17, -1.2, CLOTH_COLORS[2]);
  stall(22, -0.8, CLOTH_COLORS[3]);
  stall(27.5, -1, CLOTH_COLORS[5]);
  // caisses et tonneaux près du navire
  for (const [x, z, s] of [[-6, -6.2, 1], [-5, -5.5, 0.8], [-6.3, -4.9, 0.7], [18, -6.4, 1.1], [19.3, -6.6, 0.8]]) {
    A.box(s, s, s, x, 1.64 + s / 2, z, 0x8f6a42, { ry: s * 3 });
    colliders.circles.push({ x, z, r: s * 0.75 });
  }
  for (const [x, z] of [[-8, -7], [-8.9, -6.4], [15.5, -7.2]]) {
    A.cyl(0.42, 0.42, 1.1, x, 1.64 + 0.55, z, 0x7a5434, 14);
    A.cyl(0.45, 0.45, 0.08, x, 1.64 + 0.3, z, 0x2e2a26, 14);
    A.cyl(0.45, 0.45, 0.08, x, 1.64 + 0.8, z, 0x2e2a26, 14);
    colliders.circles.push({ x, z, r: 0.55 });
  }
}

/* ------------------------------------------------------------------ */
/*  Tissus tendus au-dessus de l'avenue et voiles d'ombrage de la place */
/* ------------------------------------------------------------------ */
function buildCanopies(A, Cl, colliders) {
  const r = rng(77);
  for (const z of [12, 19, 26, 33, 40]) {
    const y = cityH(z) + 5.2 + r() * 0.8;
    for (const sx of [-1, 1]) {
      const x = sx * 7.4;
      A.box(0.18, y - cityH(z) + 0.3, 0.18, x, cityH(z) + (y - cityH(z)) / 2, z, WOOD);
      colliders.circles.push({ x, z, r: 0.25 });
    }
    // trois lés de couleurs différentes, légèrement décalés
    for (let k = 0; k < 3; k++) {
      const c = CLOTH_COLORS[Math.floor(r() * CLOTH_COLORS.length)];
      const z0 = z - 2.1 + k * 1.45;
      Cl.add(clothGeometry(
        new THREE.Vector3(-7.4, y - k * 0.05, z0), new THREE.Vector3(7.4, y - k * 0.05, z0),
        new THREE.Vector3(7.4, y - k * 0.05, z0 + 1.35), new THREE.Vector3(-7.4, y - k * 0.05, z0 + 1.35), 1.1 + k * 0.15, 12, 2,
      ), c, { keepUV: true });
    }
  }
  // voiles triangulaires d'ombrage sur la place
  for (const [ax, az, bx, bz, cx, cz, c] of [
    [13, 52, 6, 47, 9, 61, CLOTH_COLORS[4]],
    [14, 64, 6, 73, 12, 70, CLOTH_COLORS[6]],
  ]) {
    const pts = [[ax, az], [bx, bz], [cx, cz]].map(([x, z], i) => new THREE.Vector3(x, cityH(z) + 5.4 + i * 0.7, z));
    for (const p of pts) {
      A.box(0.16, p.y - cityH(p.z) + 0.2, 0.16, p.x, cityH(p.z) + (p.y - cityH(p.z)) / 2, p.z, WOOD);
      colliders.circles.push({ x: p.x, z: p.z, r: 0.22 });
    }
    const mid = pts[1].clone().lerp(pts[2], 0.5);
    Cl.add(clothGeometry(pts[0], pts[1], mid, pts[2], 0.6, 6, 6), c, { keepUV: true });
  }
}

/* ------------------------------------------------------------------ */
/*  Rochers : éboulis au pied de la mesa et blocs épars dans les dunes */
/* ------------------------------------------------------------------ */
function makeRocks(colliders) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  const r = rng(321);
  const cache = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!cache.has(key)) cache.set(key, 0.75 + r() * 0.45);
    const k = cache.get(key);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.7, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  const list = [];
  for (let i = 0; list.length < 30 && i < 3000; i++) {
    const x = MESA.x + (r() - 0.5) * (MESA.hx + 7) * 2, z = MESA.z + (r() - 0.5) * (MESA.hz + 7) * 2;
    const sd = mesaSd(x, z);
    if (sd < 0.8 || sd > 3.2) continue;
    if (Math.abs(x) < RAMP.hw + 3 && z < MESA.z) continue;
    list.push({ x, z, s: 1.2 + r() * 2.2, near: true });
  }
  for (let i = 0; list.length < 52 && i < 3000; i++) {
    const a = r() * Math.PI * 2, d = 90 + r() * 200;
    const x = Math.cos(a) * d, z = 80 + Math.sin(a) * d;
    if (z - shoreZ(x) < 15 || Math.hypot(x - OASIS.x, z - OASIS.z) < 34) continue;
    if (Math.abs(x) < 66 && z < 186) continue;
    list.push({ x, z, s: 1.5 + r() * 3.5, near: false });
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
  const im = new THREE.InstancedMesh(g, mat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3();
  const e = new THREE.Euler();
  list.forEach((o, i) => {
    q.setFromEuler(e.set((r() - 0.5) * 0.4, r() * 6.28, (r() - 0.5) * 0.4));
    sc.set(o.s * (0.8 + r() * 0.5), o.s, o.s * (0.8 + r() * 0.5));
    pos.set(o.x, groundHeight(o.x, o.z) - o.s * 0.25, o.z);
    m.compose(pos, q, sc);
    im.setMatrixAt(i, m);
    im.setColorAt(i, _c.setHSL(0.06 + r() * 0.025, 0.42 + r() * 0.12, 0.4 + r() * 0.1));
    colliders.circles.push({ x: o.x, z: o.z, r: o.s * 0.9 });
  });
  im.castShadow = true;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

/* ------------------------------------------------------------------ */
/*  Falaises de la mesa : paroi de grès à facettes et strates          */
/* ------------------------------------------------------------------ */
/** points du contour (rectangle arrondi) de la mesa, décalé de off, avec normales sortantes */
function mesaOutline(off, step) {
  const ax = MESA.hx - MESA.r, az = MESA.hz - MESA.r, R = MESA.r + off;
  const corners = [[ax, az, 0], [-ax, az, Math.PI / 2], [-ax, -az, Math.PI], [ax, -az, Math.PI * 1.5]];
  const pts = [];
  for (let c = 0; c < 4; c++) {
    const [cx, cz, a0] = corners[c];
    const nArc = Math.max(2, Math.ceil((Math.PI / 2 * R) / step));
    for (let k = 0; k < nArc; k++) {
      const a = a0 + (k / nArc) * Math.PI / 2;
      pts.push({ x: MESA.x + cx + Math.cos(a) * R, z: MESA.z + cz + Math.sin(a) * R, nx: Math.cos(a), nz: Math.sin(a) });
    }
    const [ncx, ncz, na0] = corners[(c + 1) % 4];
    const a1 = a0 + Math.PI / 2;
    const sx = cx + Math.cos(a1) * R, sz = cz + Math.sin(a1) * R;
    const ex = ncx + Math.cos(na0) * R, ez = ncz + Math.sin(na0) * R;
    const n = Math.max(1, Math.ceil(Math.hypot(ex - sx, ez - sz) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      pts.push({ x: MESA.x + mix(sx, ex, t), z: MESA.z + mix(sz, ez, t), nx: Math.cos(a1), nz: Math.sin(a1) });
    }
  }
  return pts;
}

function makeCliffs() {
  const r = rng(4242);
  const cols = mesaOutline(0, 1.8);
  const N = cols.length;
  const ROWS = 11;
  // décalages (vers l'extérieur) : la paroi s'évase vers le pied, la crête est irrégulière
  const off = [], jit = [];
  for (let i = 0; i < N; i++) {
    off.push([]); jit.push([]);
    for (let j = 0; j <= ROWS; j++) { off[i].push((r() - 0.3) * 1.3); jit[i].push((r() - 0.5) * 0.5); }
  }
  const P = (i, j, out) => {
    const c = cols[i % N];
    const t = j / ROWS;
    const o = mix(1.6, -0.75, t) + off[i % N][j] * (j === ROWS ? 0.3 : 1);
    const x = c.x + c.nx * o, z = c.z + c.nz * o;
    const yb = groundHeight(c.x + c.nx * 3.5, c.z + c.nz * 3.5) - 1.2;
    const y = j === ROWS ? MESA.top + 0.2 : mix(yb, MESA.top, Math.pow(t, 0.9)) + jit[i % N][j] * (j > 0 ? 1 : 0);
    out.push(x, y, z);
  };
  const skip = (i) => { const c = cols[i % N]; return Math.abs(c.x) < RAMP.hw + 1.3 && c.z < MESA.z; };
  const pos = [], col = [];
  const tmp = [];
  const band = [0xbf8a62, 0xc99670, 0xb27b55, 0xd3a37c, 0xbb8560, 0xc69370, 0xa97452, 0xcfa07a, 0xb98762, 0xd8ad86, 0xc08d66, 0xd1a47e];
  for (let i = 0; i < N; i++) {
    if (skip(i) || skip(i + 1)) continue;
    for (let j = 0; j < ROWS; j++) {
      tmp.length = 0;
      P(i, j, tmp); P(i + 1, j, tmp); P(i + 1, j + 1, tmp); P(i, j + 1, tmp);
      // deux triangles, sens tel que la face regarde vers l'extérieur
      const quad = [0, 2, 1, 0, 3, 2];
      for (const k of quad) pos.push(tmp[k * 3], tmp[k * 3 + 1], tmp[k * 3 + 2]);
      // une teinte par strate, à peine nuancée d'une facette à l'autre
      _c.set(band[(j + (r() < 0.12 ? 1 : 0)) % band.length]).multiplyScalar(0.95 + r() * 0.08);
      for (let v = 0; v < 6; v++) col.push(_c.r, _c.g, _c.b);
    }
    // rebord : la crête se replie sur le plateau
    tmp.length = 0;
    P(i, ROWS, tmp); P(i + 1, ROWS, tmp);
    const ci = cols[i % N], cn = cols[(i + 1) % N];
    tmp.push(cn.x - cn.nx * 1.9, MESA.top + 0.04, cn.z - cn.nz * 1.9, ci.x - ci.nx * 1.9, MESA.top + 0.04, ci.z - ci.nz * 1.9);
    for (const k of [0, 2, 1, 0, 3, 2]) pos.push(tmp[k * 3], tmp[k * 3 + 1], tmp[k * 3 + 2]);
    for (let v = 0; v < 6; v++) col.push(0.86, 0.72, 0.55);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, side: THREE.DoubleSide }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/* ------------------------------------------------------------------ */
/*  Buttes de grès à l'horizon                                         */
/* ------------------------------------------------------------------ */
function makeButtes() {
  const B = new Batch(0.05);
  const r = rng(9);
  const list = [[-430, 300, 60, 46], [-260, 520, 40, 70], [120, 640, 90, 52], [420, 420, 70, 60], [560, 140, 50, 38], [-560, 120, 55, 34], [300, 700, 60, 80]];
  for (const [x, z, rad, h] of list) {
    const g = new THREE.CylinderGeometry(rad * 0.72, rad, h, 18, 6);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), py = p.getY(i), pz = p.getZ(i);
      const a = Math.atan2(pz, px);
      const k = 1 + 0.12 * Math.sin(a * 5 + x) + 0.08 * Math.sin(a * 11 + py * 0.2) + (py > h / 2 - 0.1 ? 0 : 0.04 * (r() - 0.5));
      p.setXYZ(i, px * k, py, pz * k);
    }
    g.translate(x, h / 2 - 6, z);
    g.computeVertexNormals();
    B.add(g, 0xc98a5c, { shade: 0.9 + r() * 0.15 });
  }
  const mesh = B.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }), { cast: false, receive: false });
  return mesh;
}

/* ------------------------------------------------------------------ */
/*  Construction                                                       */
/* ------------------------------------------------------------------ */
export function createAlabasta(renderer) {
  const scene = new THREE.Scene();
  const fogColor = new THREE.Color(0xeedcbc);
  scene.fog = new THREE.Fog(fogColor, 180, 1250);

  const sky = makeSky();
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(makeSky());
  const envRT = pmrem.fromScene(envScene, 0, 1, 3000);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.42;
  pmrem.dispose();
  envScene.children[0].geometry.dispose();
  envScene.children[0].material.dispose();

  const sun = new THREE.DirectionalLight(0xfff0d6, 3.7);
  const focus = new THREE.Vector3(0, 8, 78);
  sun.position.copy(focus).addScaledVector(SUN_DIR, 180);
  sun.target.position.copy(focus);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -108; sc.right = 108; sc.top = 108; sc.bottom = -108; sc.near = 40; sc.far = 380;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0xcfe2ff, 0xd9b07a, 0.55));

  const colliders = { circles: [], rects: [], walls: [] };
  const interactives = [];
  const jars = [];

  scene.add(makeTerrain());
  const ocean = makeOcean(fogColor);
  scene.add(ocean);
  scene.add(makeButtes());
  scene.add(makeRocks(colliders));
  scene.add(makeCliffs());

  // matériaux partagés de la ville
  const adobeTex = adobeTexture();
  const A = new Batch(0.25);   // terre crue, bois, ouvertures
  const S = new Batch(0.25);   // pierre de taille
  const D = new Batch(0.25);   // coupoles
  const G = new Batch(0.25);   // dorures
  const Cl = new Batch(1);     // toiles

  buildPort(S, A, Cl, jars, colliders);
  const towers = buildWalls(A, colliders);
  const houses = buildCity(A, D, Cl, jars, colliders);
  const flags = buildPalace(A, D, S, G, colliders);
  buildStairs(S, A);
  const clock = buildClockTower(A, D, G, colliders);
  buildCanopies(A, Cl, colliders);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x2a9fa4, roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.88, envMapIntensity: 1.2 });
  scene.add(buildFountain(S, A, waterMat, colliders));

  // dallage de l'avenue et de la place (posé sur le relief)
  {
    const pave = [];
    const av = new THREE.PlaneGeometry(15, 46, 15, 46);
    av.rotateX(-Math.PI / 2);
    av.translate(0, 0, 1 + 23);
    pave.push(av);
    const esp = new THREE.PlaneGeometry(72.6, 8, 72, 8);
    esp.rotateX(-Math.PI / 2);
    esp.translate(0, 0, 3.5);
    pave.push(esp);
    const pl = new THREE.CircleGeometry(PLAZA.r + 1.5, 48, 0, Math.PI * 2);
    pl.rotateX(-Math.PI / 2);
    pl.translate(PLAZA.x, 0, PLAZA.z);
    pave.push(pl);
    for (const g of pave) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, groundHeight(p.getX(i), p.getZ(i)) + 0.05);
      g.deleteAttribute('uv');
      g.computeVertexNormals();
      S.add(g, 0xe3d6bd, { shade: 1 });
    }
  }

  const adobeMat = new THREE.MeshStandardMaterial({ map: adobeTex, vertexColors: true, roughness: 0.93 });
  const stoneMat = new THREE.MeshStandardMaterial({ map: stoneTexture(), vertexColors: true, roughness: 0.86 });
  const domeMat = new THREE.MeshStandardMaterial({ map: adobeTex, vertexColors: true, roughness: 0.5, metalness: 0.02 });
  const goldMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.28, envMapIntensity: 1.6 });
  const clothMat = new THREE.MeshStandardMaterial({ map: clothTexture(), vertexColors: true, roughness: 0.88, side: THREE.DoubleSide });
  scene.add(A.mesh(adobeMat), S.mesh(stoneMat), D.mesh(domeMat), G.mesh(goldMat, { cast: false }), Cl.mesh(clothMat));
  scene.add(clock.faces);

  // étendards au sommet des minarets
  const flagMat = new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide, roughness: 0.85 });
  const flagMeshes = [];
  for (const f of flags) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4, 6), goldMat);
    pole.position.set(f.x, f.y + 2, f.z);
    scene.add(pole);
    const geo = new THREE.PlaneGeometry(3.2, 2, 10, 2);
    geo.translate(1.6, 0, 0);
    const m = new THREE.Mesh(geo, flagMat);
    m.position.set(f.x + 0.05, f.y + 3, f.z);
    m.userData.base = geo.attributes.position.array.slice();
    scene.add(m);
    flagMeshes.push(m);
  }

  // oasis
  const oasisY = 2.45;
  const pond = new THREE.Mesh(new THREE.CircleGeometry(10.6, 48), waterMat);
  pond.rotation.x = -Math.PI / 2;
  pond.position.set(OASIS.x, oasisY, OASIS.z);
  scene.add(pond);

  // palmiers
  const palmSpots = [];
  for (const z of [11, 21, 31]) for (const sx of [-1, 1]) palmSpots.push({ x: sx * 6.0, z, s: 0.9 });
  for (let k = 0; k < 7; k++) {
    const a = -0.4 + (k / 7) * Math.PI * 2;
    const x = PLAZA.x + Math.cos(a) * (PLAZA.r - 2.5), z = PLAZA.z + Math.sin(a) * (PLAZA.r - 2.5);
    if (Math.abs(x) < 7.5 && z < PLAZA.z) continue;
    if (Math.hypot(x - TOWER.x, z - TOWER.z) < 7) continue;
    palmSpots.push({ x, z });
  }
  const ro = rng(55);
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2 + ro() * 0.3;
    const rad = 12 + ro() * 4;
    palmSpots.push({ x: OASIS.x + Math.cos(a) * rad, z: OASIS.z + Math.sin(a) * rad, s: 1.0 + ro() * 0.25 });
  }
  for (const [x, z] of [[-26, 104], [26, 104], [-31, 112], [31, 112], [-28, 138], [28, 138], [-14, 141], [14, 141]]) {
    palmSpots.push({ x, z, y: MESA.top, s: 0.85 });
  }
  for (const [x, z] of [[-62, 12], [-70, 18], [64, 14], [72, 22], [-66, 34], [70, 40], [-48, 4], [50, 5]]) palmSpots.push({ x, z });
  for (const m of makePalms(palmSpots, colliders)) scene.add(m);

  // jarres
  for (const [x, z] of [[-3.5, -3], [-2.9, -2.6], [3.6, -4.5], [-5.8, 1.5], [9.5, 40], [-9, 46], [8.5, 72]]) jars.push({ x, z, s: 1.2 });
  scene.add(makeJars(jars));

  // le Thousand Sunny, amarré au quai (bâbord de l'échelle contre le quai)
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
  // passerelle : du quai jusqu'au plat-bord, au droit de l'échelle du navire
  const gangTop = sunny.deck.ladderTop(new THREE.Vector3());
  gangTop.y = sunny.deck.height + 0.85;
  sunny.group.localToWorld(gangTop);
  const gangFoot = new THREE.Vector3(gangTop.x, 1.66, QUAY_Z + 1.1);
  const gangHit = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, gangFoot.distanceTo(gangTop) + 0.6), new THREE.MeshBasicMaterial({ visible: false }));
  gangHit.position.copy(gangFoot).lerp(gangTop, 0.5);
  gangHit.lookAt(gangTop);
  gangHit.userData.exhibit = { title: 'La passerelle', sub: 'Monter à bord', kind: 'boat' };
  scene.add(gangHit);
  interactives.push(gangHit);
  // passerelle et amarres
  {
    const P = new Batch(0.5);
    const len = gangFoot.distanceTo(gangTop);
    const orient = (g, a, b) => {
      const m = new THREE.Matrix4().lookAt(b, a, new THREE.Vector3(0, 1, 0));
      m.setPosition(a.clone().lerp(b, 0.5));
      return g.applyMatrix4(m);
    };
    P.add(orient(new THREE.BoxGeometry(1.15, 0.1, len + 0.3), gangFoot.clone().setY(gangFoot.y + 0.05), gangTop.clone().setY(gangTop.y + 0.05)), 0x8a6440);
    // tasseaux antidérapants
    for (let i = 1; i < 7; i++) {
      const c = gangFoot.clone().lerp(gangTop, i / 7);
      const cl = new THREE.BoxGeometry(1.0, 0.05, 0.08);
      P.add(orient(cl, c.clone().setY(c.y + 0.12).addScaledVector(new THREE.Vector3(0, 0, 0.01), 0), c.clone().setY(c.y + 0.12).add(gangTop.clone().sub(gangFoot).normalize().multiplyScalar(0.01))), 0x6d4c2e);
    }
    // mains courantes de corde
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
    for (const [bx, sx] of [[-3, SUNNY_POS.x - 9.5], [27, SUNNY_POS.x + 9.5]]) {
      const a = new THREE.Vector3(bx, 2.4, QUAY_Z + 0.45);
      const b = new THREE.Vector3(sx, 4.2, SUNNY_POS.z + 2.8);
      const m = a.clone().lerp(b, 0.5); m.y -= 1.0;
      P.add(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, m, b), 16, 0.07, 6), 0xcbb48a);
    }
    scene.add(P.mesh(new THREE.MeshStandardMaterial({ map: adobeTex, vertexColors: true, roughness: 0.85 })));
  }

  // canards de course : un Karoo au repos sur le quai, cinq en course autour de l'oasis
  const DUCKS = 6;
  const ducks = makeDucks(DUCKS);
  for (const m of ducks.meshes) scene.add(m);
  const karooPos = new THREE.Vector3(-11, 1.64, -3.5);
  colliders.circles.push({ x: karooPos.x, z: karooPos.z, r: 1.4 });
  const karooHit = new THREE.Mesh(new THREE.BoxGeometry(3.4, 4.4, 2), new THREE.MeshBasicMaterial({ visible: false }));
  karooHit.position.set(karooPos.x + 0.4, karooPos.y + 2.2, karooPos.z);
  karooHit.rotation.y = -0.5;
  karooHit.userData.exhibit = {
    title: 'Karoo', sub: 'Super canard de course · escadron des Super Spot-Billed',
    text: "Fidèle monture de Vivi, Karoo est un canard de course d'Alabasta : le plus rapide de l'escadron royal, capable de traverser le désert en quelques heures. Il a porté la princesse jusqu'à Alubarna pour arrêter la guerre, et ne la quitte jamais.",
    kind: 'art',
  };
  scene.add(karooHit);
  interactives.push(karooHit);

  // tourbillon de sable qui erre dans le désert, à l'ouest des remparts
  const whirl = makeWhirlwind(fogColor);
  scene.add(whirl.group);
  const vultures = makeVultures();
  scene.add(vultures.group);

  // cibles invisibles pour le palais et la tour
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  // la cible du palais commence derrière la façade : la porte, devant, reste cliquable
  const palaceHit = new THREE.Mesh(new THREE.BoxGeometry(62, 34, 30), hitMat);
  palaceHit.position.set(0, MESA.top + 14, PALACE_DOOR.z + 15.1);
  const doorHit = new THREE.Mesh(new THREE.BoxGeometry(4.4, 8.4, 1.2), hitMat);
  doorHit.position.set(0, MESA.top + 4.4, PALACE_DOOR.z - 0.4);
  doorHit.userData.exhibit = { title: "Le palais d'Alubarna", sub: 'Entrer dans la salle du trône', kind: 'enter', to: 'palace' };
  scene.add(doorHit);
  interactives.push(doorHit);
  palaceHit.userData.exhibit = {
    title: "Le palais d'Alubarna", sub: 'Résidence de la famille Nefertari',
    text: "Perché sur son plateau de grès au-dessus de la capitale, le palais royal d'Alabasta a vu le roi Cobra, la princesse Vivi et le capitaine Chaka tenir tête à Crocodile. C'est sur sa place que Luffy a affronté le Shichibukai, et de ses remparts que Vivi a appelé à cesser la guerre.",
    kind: 'art',
  };
  const towerHit = new THREE.Mesh(new THREE.BoxGeometry(8, 40, 8), hitMat);
  towerHit.position.set(TOWER.x, groundHeight(TOWER.x, TOWER.z) + 20, TOWER.z);
  towerHit.userData.exhibit = {
    title: "La tour de l'horloge", sub: 'Alubarna · 4 h 30',
    text: "La bombe de Crocodile devait souffler la place à 4 h 30. Nico Robin l'y avait cachée ; Pell, le faucon de la garde royale, l'a emportée dans le ciel au prix de sa vie. Depuis, les aiguilles du cadran sont restées sur cette heure, en mémoire.",
    kind: 'art',
  };
  scene.add(palaceHit, towerHit);
  interactives.push(towerHit, palaceHit);

  /* ---------------- API ---------------- */
  const slopeBlocked = (x, z) => {
    const e = 0.45;
    return Math.abs(groundHeight(x + e, z) - groundHeight(x - e, z)) > 0.9
      || Math.abs(groundHeight(x, z + e) - groundHeight(x, z - e)) > 0.9;
  };
  function blocked(x, z) {
    if (Math.abs(x) > BOUNDS.x || z > BOUNDS.zBack) return true;
    const d = z - shoreZ(x);
    if (quayK(x) > 0.5 && d < 0.45) return true;   // bord du quai
    if (groundHeight(x, z) < -0.85) return true;
    if (Math.hypot(x - OASIS.x, z - OASIS.z) < 10.2) return true;   // pas dans le bassin
    for (const c of colliders.circles) {
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz < (c.r + 0.3) ** 2) return true;
    }
    for (const b of colliders.rects) {
      if (x > b.x0 - 0.3 && x < b.x1 + 0.3 && z > b.z0 - 0.3 && z < b.z1 + 0.3) return true;
    }
    for (const w of colliders.walls) {
      const vx = w.bx - w.ax, vz = w.bz - w.az;
      const t = clamp01(((x - w.ax) * vx + (z - w.az) * vz) / (vx * vx + vz * vz));
      const px = w.ax + vx * t, pz = w.az + vz * t;
      if ((x - px) ** 2 + (z - pz) ** 2 < (WALL_T / 2 + 0.4) ** 2 && !inGate(w.seg, pz)) return true;
    }
    return slopeBlocked(x, z);
  }

  const spawn = {
    pos: new THREE.Vector3(2, groundHeight(2, -4), -4),
    look: new THREE.Vector3(0, 16, 100),
  };
  const view = {
    pos: new THREE.Vector3(34, 13, -50),
    look: new THREE.Vector3(-6, 19, 95),
  };

  let shadowsDone = false;
  const tick = (dt, t) => {
    ocean.material.uniforms.uTime.value = t;
    sky.material.uniforms.uTime.value = t;
    // le navire, à quai, ne fait que respirer avec le clapot
    sunny.group.position.y = SUNNY_POS.y + Math.sin(t * 0.8) * 0.07;
    sunny.group.rotation.set(Math.sin(t * 0.6) * 0.008, baseYaw, Math.sin(t * 0.75 + 0.6) * 0.012);
    sunny.group.updateMatrixWorld();
    if (interiorWarmup > 0 && --interiorWarmup === 0) sunny.setInterior(aboard);
    sunny.tick(t);

    // Karoo au repos : il dodeline
    ducks.set(0, karooPos.x, karooPos.y, karooPos.z, -0.5 + Math.sin(t * 0.4) * 0.15, t * 0.6, 0.12, 1);
    // la course autour de l'oasis
    for (let i = 1; i < DUCKS; i++) {
      const speed = 0.2 + i * 0.012;
      const a = t * speed + i * 0.55;
      const x = OASIS.x + Math.cos(a) * (24 + (i % 2) * 2.5);
      const z = OASIS.z + Math.sin(a) * (19 + (i % 2) * 2.5);
      // cap = tangente de l'ellipse (le canard regarde vers +X dans son repère)
      const yaw = Math.atan2(-Math.cos(a) * (19 + (i % 2) * 2.5), -Math.sin(a) * (24 + (i % 2) * 2.5));
      ducks.set(i, x, groundHeight(x, z), z, yaw, t * 11 + i, 1, 0.9);
    }
    ducks.commit();

    // tourbillon : il dérive lentement dans les dunes, à l'est
    const wx = -104 + Math.sin(t * 0.045) * 22, wz = 150 + Math.sin(t * 0.031 + 1) * 30;
    whirl.group.position.set(wx, groundHeight(wx, wz) - 0.5, wz);
    whirl.group.rotation.y = t * 0.9;
    whirl.tick(t);
    vultures.tick(t);

    // étendards au vent
    for (const f of flagMeshes) {
      const p = f.geometry.attributes.position;
      const b = f.userData.base;
      for (let i = 0; i < p.count; i++) {
        const x = b[i * 3];
        p.setZ(i, Math.sin(x * 1.6 - t * 5.5) * 0.18 * (x / 3.2));
      }
      p.needsUpdate = true;
    }

    if (!shadowsDone) { shadowsDone = true; renderer.shadowMap.needsUpdate = true; }
  };

  /* ---------- à bord du Sunny (même interface que la plage) ---------- */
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
    gangHit.userData.exhibit.sub = v ? 'Redescendre sur le quai' : 'Monter à bord';
  }

  return {
    scene,
    interactives,
    groundHeight,
    blocked,
    /** franchir le portail du palais mène à la salle du trône */
    atPortal: (x, z) => Math.abs(x) < 1.2 && z > PALACE_DOOR.z - 0.9,
    portalTo: 'palace',
    /** devant le portail, sur la terrasse : là où l'on ressort du palais */
    palaceExit: {
      pos: new THREE.Vector3(0, groundHeight(0, PALACE_DOOR.z - 5), PALACE_DOOR.z - 5),
      look: new THREE.Vector3(0, MESA.top - 4, 40),
    },
    get aboard() { return aboard; },
    setAboard,
    deck: sunny.deck,
    shipLength: sunny.length,
    shipToWorld: (v, out = new THREE.Vector3()) => out.copy(v).applyMatrix4(sunny.group.matrixWorld),
    worldToShip: (v, out = new THREE.Vector3()) => sunny.group.worldToLocal(out.copy(v)),
    shipQuaternion: () => sunny.group.quaternion,
    /** à quai : on monte par la passerelle, pas en barque */
    gangway: { foot: gangFoot, top: gangTop, look: new THREE.Vector3(-4, 8, 60) },
    spawn,
    view,
    tick,
    exposure: 0.9,
    bloom: { strength: 0.14, threshold: 0.96 },
    far: 2000,
    invalidateShadows: () => { shadowsDone = false; },
    /** le Sunny amarré : position et cap, pour qui voudra y monter */
    dock: { pos: SUNNY_POS.clone(), yaw: baseYaw, gangway: new THREE.Vector3(SUNNY_POS.x - 1.2, 1.64, QUAY_Z + 0.6) },
    stats: { houses, wallTowers: towers.length },
    /** arrêts de la visite guidée */
    stops: STOPS(),
  };
}

/** points de vue de la visite guidée d'Alubarna (caméra posée au sol, regard vers le sujet) */
function STOPS() {
  const at = (x, z, h) => new THREE.Vector3(x, groundHeight(x, z) + h, z);
  return [
    {
      key: 'port', label: 'Le port',
      pos: at(-26, -3, 3.4), look: new THREE.Vector3(6, 5, -12),
      sub: 'Le port d’Alubarna',
      text: "Les étals débordent de tissus, de jarres et d'épices ; le Thousand Sunny a pris sa place au bout du quai, à côté de Karoo qui somnole. C'est ici qu'arrivent les marchands du désert — et, un jour, un équipage au chapeau de paille.",
    },
    {
      key: 'place', label: 'La grand-place',
      pos: at(9, 45, 2.2), look: new THREE.Vector3(TOWER.x, 12, TOWER.z),
      sub: 'La grand-place et la tour de l’horloge',
      text: "Au cœur de la capitale, la fontaine rafraîchit la place sous les voiles d'ombrage. La tour de l'horloge s'est arrêtée à 4 h 30 : l'heure où, pendant la guerre civile, une bombe devait raser Alubarna — avant que Pell ne l'emporte dans le ciel.",
    },
    {
      key: 'palais', label: 'Le palais',
      pos: at(15, 70, 3.2), look: new THREE.Vector3(0, MESA.top + 6, MESA.z),
      sub: 'Le palais royal',
      text: "Perché sur son plateau de grès, le palais de la famille Nefertari domine la ville. C'est de cette terrasse que Vivi a supplié son peuple de déposer les armes, et qu'Alabasta a retrouvé la pluie.",
    },
    { key: 'interieur', label: 'Entrer dans le palais', enter: 'palace' },
    {
      key: 'oasis', label: 'L’oasis',
      pos: at(-62, 30, 5.5), look: new THREE.Vector3(OASIS.x, 1, OASIS.z),
      sub: 'L’oasis',
      text: "Dans les dunes, à l'ouest des remparts, les palmiers dattiers entourent un bassin d'eau claire. Les canards de course y tournent sans fin — les plus rapides de tout le royaume, Karoo en tête.",
    },
  ];
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanvas, canvasTexture, rng } from '../gfx.js';

/*
 * Le Thousand Sunny, version stylisée, entièrement procédurale.
 *
 * Repère local : la proue pointe vers +X, bâbord vers -Z (côté plage, échelle),
 * le pont-pelouse est à y = DECK, la ligne de flottaison à y = 0.
 *
 * Toutes les géométries de même matériau sont fusionnées (classe Batch) : le
 * navire extérieur tient en une trentaine de draw calls, les deux intérieurs
 * visitables (cuisine de Sanji, aquarium-salon) en une vingtaine de plus, et
 * ces derniers ne sont affichés qu'à bord (setInterior).
 *
 * Les intérieurs n'ajoutent aucune lumière à la scène : leurs matériaux
 * atténuent le soleil (qui traverserait sinon les toits, le navire ne portant
 * pas d'ombres) et ajoutent un éclairage d'appoint calculé dans le shader
 * (lampe chaude au-dessus de la table, lueur bleue ondulante de l'aquarium).
 */

const L = 28;          // longueur de coque
const B = 9.4;         // largeur maximale
const DECK = 3.1;      // hauteur du pont au-dessus de l'eau
const KEEL = -1.6;     // quille
const BUL = 0.85;      // hauteur du pavois au-dessus de la ligne de tonture

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const DEG = Math.PI / 180;

/** Demi-largeur de la coque à l'abscisse t (0 = poupe, 1 = proue). */
function halfBeam(t) {
  if (t < 0.34) return (B / 2) * (0.8 + 0.2 * Math.sin((t / 0.34) * Math.PI / 2));
  return (B / 2) * Math.pow(Math.cos(((t - 0.34) / 0.66) * Math.PI / 2), 0.62) + 0.05;
}
const tAt = (x) => (x + L / 2) / L;
const sheer = (t) => DECK + 1.1 * smooth(0.72, 1, t) + 0.9 * smooth(0.22, 0, t);
const hullTop = (t) => sheer(t) + BUL;
const keelAt = (t) => KEEL + 1.2 * smooth(0.7, 1, t) + 0.5 * smooth(0.15, 0, t);
/** Demi-largeur intérieure du pavois au niveau du pont (bord de la pelouse). */
const innerBeam = (t) => hullZAt(t, DECK) - 0.14;

/* ------------------------------------------------------------------ */
/*  Plan du navire (repère local)                                      */
/* ------------------------------------------------------------------ */
const MAST_X = 0;
const LADDER_X = 1.0;
const LION_TOP = sheer(1) + 1.3 + 1.2 * 1.7;   // tonture à la proue + décalage + rayon du lion mis à l'échelle

// château arrière : deux pièces au niveau du pont, un pont supérieur sur le toit
const CAB = { x0: -12.6, x1: -4.0, z: 2.9, h: 2.8, t: 0.15 };
const ROOF_Y = DECK + CAB.h + 0.1;              // dessus du toit-terrasse
const KIT = { x0: -8.0, x1: CAB.x1, z0: -CAB.z, z1: 1.1 };   // cuisine (avant bâbord)
const HALL = { z0: KIT.z1, z1: CAB.z };                       // couloir vers l'aquarium (avant tribord)
const DOOR_K = [-1.5, -0.3];                                  // porte de la cuisine (intervalle en z)
const DOOR_H = [1.45, 2.65];                                  // porte du couloir
const DOOR_TOP = 2.15;
const TANK = { x: -10.4, z: -0.35, r: 1.2 };
const BENCH = { r0: 1.85, r1: 2.35, a0: 210, a1: 330 };
const TABLE = { x: -5.95, z: -0.85, r: 0.52 };
// trois tabourets : le côté de la porte reste dégagé
const STOOLS = [90, 180, 270].map((a) => ({ x: TABLE.x + Math.cos(a * DEG) * 0.82, z: TABLE.z + Math.sin(a * DEG) * 0.82 }));
const BAR_STOOLS = [1.35, 1.95, 2.5].map((z) => ({ x: -11.75, z }));
const STAIR = { x0: -3.9, run: 0.233, n: 12, w: 0.8, z: 3.0 };      // escaliers le long des flancs du château
const STAIR_TOP = STAIR.x0 - STAIR.run * STAIR.n;                   // -6.7
const FORE = { x0: L / 2 - 7.4, x1: L / 2 - 4.8, z: 1.2, h: 2.0 }; // cabine avant (atelier)
const SWING = { x: MAST_X + 0.25, z: 2.4 };

/* ---------------- collisions du pont ---------------- */
const R = 0.38;   // rayon du promeneur
const T2 = CAB.t / 2;
/** rectangles pleins [x0, x1, z0, z1] */
const SOLID_RECTS = [
  // façade avant du château, percée de deux portes
  [CAB.x1 - T2, CAB.x1 + T2, -CAB.z - T2, DOOR_K[0]],
  [CAB.x1 - T2, CAB.x1 + T2, DOOR_K[1], DOOR_H[0]],
  [CAB.x1 - T2, CAB.x1 + T2, DOOR_H[1], CAB.z + T2],
  // vantaux ouverts à plat contre la façade
  [CAB.x1, CAB.x1 + 0.14, DOOR_K[0] - 1.2, DOOR_K[0]],
  [CAB.x1, CAB.x1 + 0.14, DOOR_H[0] - 1.2, DOOR_H[0]],
  // flancs (avec les escaliers extérieurs) et cloison de poupe
  [CAB.x0 - 0.2, CAB.x1 + 0.1, -5, -CAB.z + T2],
  [CAB.x0 - 0.2, CAB.x1 + 0.1, CAB.z - T2, 5],
  [CAB.x0 - T2, CAB.x0 + T2, -CAB.z, CAB.z],
  // cloisons intérieures
  [KIT.x0, KIT.x1, KIT.z1 - T2, KIT.z1 + T2],
  [KIT.x0 - T2, KIT.x0 + T2, -CAB.z, KIT.z1],
  // cuisine : plan de travail, frigo, buffet
  [KIT.x0, -7.3, -CAB.z, 0.38],
  [KIT.x0, -7.22, 0.38, KIT.z1],
  [-7.0, -4.6, -CAB.z, -2.45],
  // aquarium : comptoir du bar contre la poupe
  [CAB.x0, -12.0, 0.95, CAB.z],
  // toboggan
  [-3.4, -0.2, 2.9, 5],
  // cabine avant
  [FORE.x0, FORE.x1, -FORE.z, FORE.z],
];
/** cercles pleins [x, z, r] */
const SOLID_CIRCLES = [
  [MAST_X, 0, 0.36],
  [SWING.x, SWING.z, 0.5],
  [TABLE.x, TABLE.z, TABLE.r],
  ...STOOLS.map((s) => [s.x, s.z, 0.17]),
  [TANK.x, TANK.z, TANK.r + 0.12],
  ...BAR_STOOLS.map((s) => [s.x, s.z, 0.18]),
];

/** Repère local du navire. Vrai si le point (lx, lz) du pont n'est pas praticable. */
function deckBlocked(lx, lz) {
  if (lx < -L / 2 + 1.0 || lx > L / 2 - 1.2) return true;
  if (Math.abs(lz) > innerBeam(tAt(lx)) - 0.42) return true;
  for (const [x0, x1, z0, z1] of SOLID_RECTS) {
    if (lx > x0 - R && lx < x1 + R && lz > z0 - R && lz < z1 + R) return true;
  }
  for (const [x, z, r] of SOLID_CIRCLES) {
    const dx = lx - x, dz = lz - z;
    if (dx * dx + dz * dz < (r + R) ** 2) return true;
  }
  // banquette en arc autour du bassin
  const dx = lx - TANK.x, dz = lz - TANK.z;
  const rr = Math.hypot(dx, dz);
  if (rr > BENCH.r0 - R && rr < BENCH.r1 + R) {
    let a = Math.atan2(dz, dx) / DEG;
    if (a < 0) a += 360;
    const pad = (R / Math.max(rr, 0.5)) / DEG;
    if (a > BENCH.a0 - pad && a < BENCH.a1 + pad) return true;
  }
  return false;
}

/** Pièce où se trouve le point (lx, lz), ou null sur le pont. */
function roomAt(lx, lz) {
  if (lx >= CAB.x1 || Math.abs(lz) >= CAB.z) return null;
  if (lx > KIT.x0 && lz < KIT.z1) return 'kitchen';
  return 'aquarium';
}

const E = 1.72;   // hauteur des yeux
const DECK_API = {
  height: DECK,
  blocked: deckBlocked,
  roomAt,
  /** arrivée en haut de l'échelle */
  spawn: { x: LADDER_X + 0.6, z: -2.4 },
  /** haut de l'échelle, côté extérieur puis plat-bord */
  ladderFoot: (out) => out.set(LADDER_X, 0.9, -halfBeam(tAt(LADDER_X)) - 0.9),
  ladderTop: (out) => out.set(LADDER_X, DECK + 1.75, -halfBeam(tAt(LADDER_X)) + 0.25),
  /** point d'amarrage de la barque, le long du flanc bâbord */
  dock: (out) => out.set(LADDER_X - 0.6, 0, -halfBeam(tAt(LADDER_X)) - 1.55),
  /** vue « visite guidée » à bord : à l'avant, tournée vers la pelouse, le mât et le château arrière */
  view: { pos: [L / 2 - 1.4, DECK + 5.0, -0.8], look: [-6, DECK + 1.9, 0.6] },
  /** assis sur la tête du lion, comme Luffy */
  // regard vers l'avant, un peu sur tribord (+Z) : le large plutôt que la côte
  perch: { pos: [L / 2 + 0.7, LION_TOP + 0.95, 0], look: [L / 2 + 40, LION_TOP - 3, 28] },
  /** au pied du lion quand on en redescend */
  perchExit: { x: L / 2 - 2.4, z: 0 },
  /**
   * Pièces visitables. Pour chacune : le trajet de caméra de la visite guidée,
   * du pont jusqu'à la vue finale (path : seuil extérieur, seuil intérieur…,
   * vue), l'endroit où l'on reprend pied en marche libre (spawn), le libellé
   * du bouton et la légende.
   */
  rooms: {
    kitchen: {
      label: 'La cuisine de Sanji',
      path: [
        { pos: [-1.0, DECK + E, -0.9], look: [-7.5, DECK + 1.2, -0.9] },
        { pos: [-4.7, DECK + E, -0.9], look: [-7.6, DECK + 1.0, -0.4] },
        { pos: [-4.4, DECK + 1.9, -2.4], look: [-7.6, DECK + 0.8, 1.4] },
      ],
      spawn: { x: -4.25, z: -0.9 },
      caption: {
        sub: 'La cuisine de Sanji',
        text: "Le royaume du cuisinier : fourneaux toujours chauds, casseroles alignées et la grande table où l'équipage se dispute la viande. Le frigo est fermé par un cadenas — la seule défense contre les raids nocturnes de Luffy.",
      },
    },
    aquarium: {
      label: 'L’aquarium',
      path: [
        { pos: [-1.0, DECK + E, 2.05], look: [-8.6, DECK + 1.3, 2.05] },
        { pos: [-4.6, DECK + E, 2.05], look: [-9.5, DECK + 1.3, 1.7] },
        { pos: [-7.3, DECK + E, 2.05], look: [-10.4, DECK + 1.2, 0.2] },
        { pos: [-8.15, DECK + 1.95, 2.5], look: [-10.9, DECK + 0.95, -1.0] },
      ],
      spawn: { x: -8.5, z: 2.1 },
      caption: {
        sub: 'L’aquarium-salon',
        text: "Au cœur du navire, un grand bassin rond où nagent les prises de l'équipage. Franky en a fait un salon : une banquette en arc, une lueur bleue qui ondule sur les murs, et la mer jusque dans la maison.",
      },
    },
  },
};
// la vue guidée d'une pièce est le dernier point de son trajet
for (const r of Object.values(DECK_API.rooms)) r.view = r.path[r.path.length - 1];

/* ------------------------------------------------------------------ */
/*  Textures                                                           */
/* ------------------------------------------------------------------ */
function hullTexture() {
  const c = makeCanvas(1024, 256);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#c98f4c');
  g.addColorStop(0.55, '#a8692f');
  g.addColorStop(0.66, '#8a5426');
  g.addColorStop(0.67, '#3b291b');
  g.addColorStop(1, '#271b12');
  x.fillStyle = g;
  x.fillRect(0, 0, 1024, 256);
  const r = rng(31);
  // bordages : joints, aboutages décalés, veinure
  for (let y = 18; y < 170; y += 12) {
    x.fillStyle = 'rgba(58,30,10,0.42)';
    x.fillRect(0, y, 1024, 1.6);
    x.fillStyle = 'rgba(255,222,170,0.1)';
    x.fillRect(0, y + 2, 1024, 1);
    for (let k = 0; k < 6; k++) {
      const jx = (y * 53 + k * 181) % 1024;
      x.fillStyle = 'rgba(58,30,10,0.34)';
      x.fillRect(jx, y - 10, 1.5, 10);
    }
  }
  for (let i = 0; i < 900; i++) {
    x.fillStyle = r() > 0.5 ? 'rgba(90,50,20,0.10)' : 'rgba(255,215,160,0.07)';
    x.fillRect(r() * 1024, 18 + r() * 150, 10 + r() * 40, 0.8);
  }
  // préceinte crème au sommet du pavois, filet sombre dessous
  x.fillStyle = '#efe2c2';
  x.fillRect(0, 0, 1024, 12);
  x.fillStyle = 'rgba(70,40,15,0.6)';
  x.fillRect(0, 12, 1024, 2);
  return canvasTexture(c, { repeat: null });
}

function lawnTexture() {
  const c = makeCanvas(256, 256);
  const x = c.getContext('2d');
  x.fillStyle = '#5f9a37';
  x.fillRect(0, 0, 256, 256);
  let s = 7;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 2600; i++) {
    x.fillStyle = r() > 0.5 ? 'rgba(130,190,70,0.35)' : 'rgba(40,90,25,0.3)';
    x.fillRect(r() * 256, r() * 256, 1.5, 3 + r() * 3);
  }
  return canvasTexture(c, { repeat: [4, 2] });
}

/** Lames de bois (1 unité UV = 1 m) : planchers, toits, terrasses. */
function plankTexture(base, seed = 3) {
  const c = makeCanvas(256, 256);
  const x = c.getContext('2d');
  x.fillStyle = base;
  x.fillRect(0, 0, 256, 256);
  const r = rng(seed);
  const rows = 8;   // 8 lames par mètre ≈ 12 cm
  for (let i = 0; i < rows; i++) {
    const y = (i * 256) / rows;
    const tint = r();
    x.fillStyle = tint > 0.5 ? `rgba(255,230,190,${0.05 + 0.06 * r()})` : `rgba(60,30,10,${0.06 + 0.08 * r()})`;
    x.fillRect(0, y, 256, 256 / rows);
    for (let k = 0; k < 14; k++) {
      x.fillStyle = 'rgba(60,32,12,0.10)';
      x.fillRect(r() * 256, y + 2 + r() * 26, 30 + r() * 80, 0.8);
    }
    x.fillStyle = 'rgba(40,20,8,0.55)';
    x.fillRect(0, y, 256, 1.4);
    const j = r() * 256;
    x.fillRect(j, y, 1.4, 256 / rows);
  }
  return canvasTexture(c, { repeat: [1, 1] });
}

/** Faïence blanche de la crédence (1 unité UV = 1 m). */
function tileTexture() {
  const c = makeCanvas(256, 256);
  const x = c.getContext('2d');
  x.fillStyle = '#b9b2a2';
  x.fillRect(0, 0, 256, 256);
  const n = 8;
  const s = 256 / n;
  const r = rng(12);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const v = 236 + Math.floor(r() * 14);
      x.fillStyle = (i + j) % 7 === 3 ? '#8fb5c4' : `rgb(${v},${v - 4},${v - 12})`;
      x.fillRect(i * s + 1.5, j * s + 1.5, s - 3, s - 3);
    }
  }
  return canvasTexture(c, { repeat: [1, 1] });
}

/** Tête de mort au chapeau de paille. fg = trait, bg = fond. */
function drawJollyRoger(x, cx, cy, size, fg, bg) {
  const s = size;
  x.save();
  x.translate(cx, cy);
  x.lineCap = 'round';
  // tibias croisés
  x.strokeStyle = fg;
  x.lineWidth = s * 0.13;
  for (const a of [-1, 1]) {
    x.beginPath();
    x.moveTo(-s * 0.78, a * s * 0.62 + s * 0.2);
    x.lineTo(s * 0.78, -a * s * 0.62 + s * 0.2);
    x.stroke();
    for (const e of [-1, 1]) {
      x.fillStyle = fg;
      x.beginPath();
      x.arc(e * s * 0.8, (e * -a) * s * 0.62 + s * 0.2 - s * 0.05, s * 0.09, 0, Math.PI * 2);
      x.arc(e * s * 0.8, (e * -a) * s * 0.62 + s * 0.2 + s * 0.08, s * 0.09, 0, Math.PI * 2);
      x.fill();
    }
  }
  // crâne
  x.fillStyle = fg;
  x.beginPath();
  x.ellipse(0, 0, s * 0.46, s * 0.42, 0, 0, Math.PI * 2);
  x.fill();
  x.fillRect(-s * 0.26, s * 0.2, s * 0.52, s * 0.3);
  x.fillStyle = bg;
  for (const e of [-1, 1]) {
    x.beginPath();
    x.ellipse(e * s * 0.17, s * 0.04, s * 0.1, s * 0.12, 0, 0, Math.PI * 2);
    x.fill();
  }
  x.beginPath();
  x.moveTo(0, s * 0.15); x.lineTo(-s * 0.05, s * 0.25); x.lineTo(s * 0.05, s * 0.25);
  x.fill();
  for (let k = -2; k <= 2; k++) x.fillRect(k * s * 0.09 - s * 0.012, s * 0.34, s * 0.024, s * 0.15);
  // chapeau de paille : bord, calotte, ruban rouge
  x.fillStyle = '#f0c63a';
  x.beginPath();
  x.ellipse(0, -s * 0.28, s * 0.78, s * 0.14, 0, 0, Math.PI * 2);
  x.fill();
  x.beginPath();
  x.ellipse(0, -s * 0.42, s * 0.44, s * 0.3, 0, Math.PI, Math.PI * 2);
  x.fill();
  x.fillStyle = '#c4262e';
  x.fillRect(-s * 0.44, -s * 0.42, s * 0.88, s * 0.11);
  x.strokeStyle = 'rgba(120,80,10,0.55)';
  x.lineWidth = s * 0.02;
  x.beginPath();
  x.ellipse(0, -s * 0.28, s * 0.78, s * 0.14, 0, 0, Math.PI * 2);
  x.stroke();
  x.restore();
}

function sailTexture() {
  const c = makeCanvas(512, 400);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 400);
  g.addColorStop(0, '#fbf6ea');
  g.addColorStop(1, '#ece2cc');
  x.fillStyle = g;
  x.fillRect(0, 0, 512, 400);
  x.strokeStyle = 'rgba(120,100,70,0.18)';
  x.lineWidth = 2;
  for (let k = 1; k < 6; k++) { x.beginPath(); x.moveTo(k * 512 / 6, 0); x.lineTo(k * 512 / 6, 400); x.stroke(); }
  drawJollyRoger(x, 256, 214, 150, '#141110', '#fbf6ea');
  return canvasTexture(c);
}

function flagTexture() {
  const c = makeCanvas(256, 170);
  const x = c.getContext('2d');
  x.fillStyle = '#111';
  x.fillRect(0, 0, 256, 170);
  drawJollyRoger(x, 128, 92, 66, '#f4f1ea', '#111');
  return canvasTexture(c);
}

/* ------------------------------------------------------------------ */
/*  Outils de géométrie                                                */
/* ------------------------------------------------------------------ */
/** Normalise une géométrie pour mergeGeometries : indexée, avec normales et UV. */
function prep(g) {
  for (const k of Object.keys(g.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  }
  const n = g.attributes.position.count;
  if (!g.index) g.setIndex([...Array(n).keys()]);
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  g.clearGroups();
  return g;
}

/** Regroupe les géométries par matériau, puis les fusionne en un seul mesh chacun. */
class Batch {
  constructor() { this.lists = new Map(); }
  add(mat, geo) {
    if (!this.lists.has(mat)) this.lists.set(mat, []);
    this.lists.get(mat).push(prep(geo));
    return geo;
  }
  build(parent) {
    const out = [];
    for (const [mat, list] of this.lists) {
      const m = new THREE.Mesh(mergeGeometries(list), mat);
      m.castShadow = false;
      m.receiveShadow = false;
      parent.add(m);
      out.push(m);
    }
    this.lists.clear();
    return out;
  }
}

/** Boîte définie par ses bornes. */
function boxB(x0, x1, y0, y1, z0, z1) {
  const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}
/** Cylindre vertical centré en (x, z), de y0 à y1. */
function cylY(r0, r1, y0, y1, x, z, seg = 16) {
  const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, seg);
  g.translate(x, (y0 + y1) / 2, z);
  return g;
}
/** Barreau cylindrique entre deux points. */
const _up = new THREE.Vector3(0, 1, 0);
function rod(a, b, r, seg = 6) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_up, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);
/** UV planaires en mètres (axes 'xz', 'xy' ou 'zy'), pour les textures à motif répété. */
function planarUV(g, axes = 'xz', scale = 1) {
  const p = g.attributes.position;
  const uv = new Float32Array(p.count * 2);
  const ia = 'xyz'.indexOf(axes[0]);
  const ib = 'xyz'.indexOf(axes[1]);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.array[i * 3 + ia] * scale;
    uv[i * 2 + 1] = p.array[i * 3 + ib] * scale;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
/** Secteur d'anneau extrudé vers le haut (angles en degrés, x = cos, z = sin). */
function arcSlab(cx, cz, r0, r1, a0, a1, y0, y1, seg = 28) {
  const s = new THREE.Shape();
  for (let i = 0; i <= seg; i++) {
    const a = (a0 + (a1 - a0) * (i / seg)) * DEG;
    const p = [Math.cos(a) * r1, -Math.sin(a) * r1];
    if (i === 0) s.moveTo(p[0], p[1]); else s.lineTo(p[0], p[1]);
  }
  for (let i = seg; i >= 0; i--) {
    const a = (a0 + (a1 - a0) * (i / seg)) * DEG;
    s.lineTo(Math.cos(a) * r0, -Math.sin(a) * r0);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(cx, y0, cz);
  return g;
}
/** z de la coque (valeur absolue) à l'abscisse t et à la hauteur y. */
function hullZAt(t, y) {
  const top = hullTop(t), bot = keelAt(t);
  const s = Math.min(1, Math.max(0, (top - y) / (top - bot)));
  const phi = Math.asin(Math.pow(s, 1 / 1.6));
  return halfBeam(t) * Math.pow(Math.cos(phi), 0.55);
}

/* ------------------------------------------------------------------ */
/*  Matériaux d'intérieur : soleil atténué, éclairage d'appoint fictif  */
/* ------------------------------------------------------------------ */
const INTERIOR_U = { uTime: { value: 0 } };
const CAUSTIC_GLSL = /* glsl */`
  float sunnyCaustic(vec3 p, float t) {
    vec2 q = p.xz * 2.3 + vec2(p.y * 0.9, -p.y * 0.6);
    float c = sin(q.x * 1.3 + t * 1.1 + sin(q.y * 1.7 + t * 0.7));
    c += sin(q.y * 1.5 - t * 0.9 + sin(q.x * 1.9 - t * 0.8));
    c += 0.6 * sin((q.x + q.y) * 2.1 + t * 1.6);
    c = c * 0.19 + 0.5;
    return pow(clamp(c, 0.0, 1.0), 3.0) * 2.4;
  }
`;
/**
 * tint : couleur de l'éclairage d'appoint ; lamp : [x, y, z] d'une lampe
 * fictive (atténuation en 1/d²) ; caustic : amplitude de l'ondulation bleue.
 */
function interiorMat(params, { tint = 0xffd6a0, strength = 0.55, lamp = null, caustic = 0, basic = 0.35 } = {}) {
  const m = new THREE.MeshStandardMaterial(params);
  const lampV = new THREE.Vector4(...(lamp || [0, 0, 0]), lamp ? 1 : 0);
  const tintC = new THREE.Color(tint);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = INTERIOR_U.uTime;
    sh.uniforms.uTint = { value: tintC };
    sh.uniforms.uLamp = { value: lampV };
    sh.uniforms.uFill = { value: new THREE.Vector3(strength, caustic, basic) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShip;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShip = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vShip;
        uniform float uTime;
        uniform vec3 uTint;
        uniform vec4 uLamp;
        uniform vec3 uFill;
        ${CAUSTIC_GLSL}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // le soleil ne traverse pas les toits : on n'en garde qu'un reflet
        reflectedLight.directDiffuse *= 0.1;
        reflectedLight.directSpecular *= 0.1;
        reflectedLight.indirectDiffuse *= 0.45;
        reflectedLight.indirectSpecular *= 0.45;
        vec3 dl = vShip - uLamp.xyz;
        float lampF = uLamp.w > 0.5 ? 1.0 / (1.0 + 0.55 * dot(dl, dl)) : 0.5;
        vec3 fill = uTint * uFill.x * (uFill.z + 1.25 * lampF);
        if (uFill.y > 0.0) fill *= 0.55 + uFill.y * sunnyCaustic(vShip, uTime);
        totalEmissiveRadiance += diffuseColor.rgb * fill;`);
  };
  m.customProgramCacheKey = () => 'sunny-interior';
  return m;
}

/* ------------------------------------------------------------------ */
/*  Coque, pavois, pont                                                */
/* ------------------------------------------------------------------ */
function hullGeometry() {
  const NS = 48;      // sections
  const NM = 10;      // points par demi-section
  const pos = [];
  const uv = [];
  const idx = [];
  const cols = NM * 2 + 1;
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;
    const xP = -L / 2 + t * L;
    const b = halfBeam(t);
    const top = hullTop(t);
    const bot = keelAt(t);
    for (let j = 0; j < cols; j++) {
      // j = 0 : plat-bord tribord, j = NM : quille, j = 2NM : plat-bord bâbord
      const side = j < NM ? 1 : -1;
      const f = j <= NM ? j / NM : (2 * NM - j) / NM;   // 0 au plat-bord, 1 à la quille
      const phi = f * Math.PI / 2;
      const z = side * b * Math.pow(Math.cos(phi), 0.55);
      const y = top - (top - bot) * Math.pow(Math.sin(phi), 1.6);
      pos.push(xP, y, j === NM ? 0 : z);
      uv.push(t * 3.4, 1 - (top - y) / (top - KEEL) * 0.98);
    }
  }
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j, b2 = a + cols, c = a + 1, d = b2 + 1;
      idx.push(a, c, b2, c, d, b2);
    }
  }
  // tableau arrière (poupe) : éventail
  const center = pos.length / 3;
  pos.push(-L / 2, (hullTop(0) + keelAt(0)) / 2, 0);
  uv.push(0, 0.5);
  for (let j = 0; j < cols - 1; j++) idx.push(center, j + 1, j);
  idx.push(center, 0, cols - 1);   // referme le haut du tableau
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Face intérieure du pavois (bande tournée vers le pont), de la poupe à la proue. */
function bulwarkInner() {
  const N = 48, NR = 4;   // sections, rangées (le pavois suit l'évasement de la coque)
  const pos = [], idx = [], uv = [];
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) {
      const t = 0.005 + (i / N) * 0.975;
      const x = -L / 2 + t * L;
      for (let k = 0; k <= NR; k++) {
        const y = DECK - 0.06 + (hullTop(t) - 0.02 - DECK + 0.06) * (k / NR);
        pos.push(x, y, side * (hullZAt(t, y) - 0.14));
        uv.push(x, k / NR);
      }
    }
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < NR; k++) {
        const a = base + i * (NR + 1) + k, c = a + NR + 1;
        if (side > 0) idx.push(a, c, a + 1, a + 1, c, c + 1);
        else idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Lisse (main courante) posée sur le pavois, côté par côté. */
function capRail() {
  const geos = [];
  for (const side of [1, -1]) {
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const t = 0.004 + (i / 40) * 0.985;
      pts.push(V(-L / 2 + t * L, hullTop(t) + 0.04, side * (halfBeam(t) - 0.1)));
    }
    geos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.13, 6, false));
  }
  return geos;
}

function deckGeometry() {
  const shape = new THREE.Shape();
  const N = 40;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const p = [-L / 2 + t * L * 0.985, innerBeam(t)];
    if (i === 0) shape.moveTo(p[0], p[1]); else shape.lineTo(p[0], p[1]);
  }
  for (let i = N; i >= 0; i--) {
    const t = i / N;
    shape.lineTo(-L / 2 + t * L * 0.985, -innerBeam(t));
  }
  const g = new THREE.ShapeGeometry(shape, 2);
  g.rotateX(-Math.PI / 2);   // forme symétrique : le plan XY devient XZ, face vers le haut
  g.translate(0, DECK - 0.05, 0);
  planarUV(g, 'xz', 0.25);
  return g;
}

/* ------------------------------------------------------------------ */
/*  Figure de proue : le lion-soleil                                   */
/* ------------------------------------------------------------------ */
function buildLion(mats) {
  const g = new THREE.Group();
  const face = new THREE.Mesh(new THREE.SphereGeometry(1.2, 32, 22), mats.lionFace);
  face.scale.set(0.8, 1, 1);
  g.add(face);

  // crinière en pétales arrondis, sur deux couronnes décalées
  const outer = [];
  const inner = [];
  const N = 16;
  for (let k = 0; k < N; k++) {
    for (const ring of [0, 1]) {
      const a = ((k + ring * 0.5) / N) * Math.PI * 2;
      const p = new THREE.SphereGeometry(1, 12, 8);
      if (ring === 0) { p.scale(0.2, 0.78, 0.44); p.translate(-0.38, 1.72, 0); }
      else { p.scale(0.22, 0.62, 0.38); p.translate(-0.2, 1.48, 0); }
      p.applyMatrix4(new THREE.Matrix4().makeRotationX(a));
      (ring === 0 ? outer : inner).push(p);
    }
  }
  g.add(new THREE.Mesh(mergeGeometries(outer), mats.mane));
  g.add(new THREE.Mesh(mergeGeometries(inner), mats.maneLight));

  // yeux, sourire
  const darks = [];
  for (const e of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.16, 12, 10);
    eye.scale(0.6, 1.3, 1);
    eye.translate(0.9, 0.35, e * 0.42);
    darks.push(eye);
  }
  const smile = new THREE.TorusGeometry(0.42, 0.05, 6, 20, Math.PI);
  smile.rotateZ(Math.PI);
  smile.rotateY(Math.PI / 2);
  smile.translate(0.93, -0.2, 0);
  darks.push(smile);
  g.add(new THREE.Mesh(mergeGeometries(darks.map(prep)), mats.dark));
  const snout = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), mats.lionNose);
  snout.scale.set(0.8, 0.7, 1.15);
  snout.position.set(1.0, 0.0, 0);
  g.add(snout);
  return g;
}

/* ------------------------------------------------------------------ */
/*  Balustrades                                                        */
/* ------------------------------------------------------------------ */
/** Balustrade le long d'une polyligne horizontale [[x, z], ...] posée à y0. */
function balustrade(batch, mats, pts, y0, h = 0.9, step = 0.32) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = V(pts[i][0], y0, pts[i][1]);
    const b = V(pts[i + 1][0], y0, pts[i + 1][1]);
    const len = a.distanceTo(b);
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k <= n; k++) {
      const p = a.clone().lerp(b, k / n);
      const post = k === 0 || k === n;
      batch.add(post ? mats.wood : mats.cream, cylY(post ? 0.06 : 0.035, post ? 0.06 : 0.03, y0, y0 + h, p.x, p.z, post ? 8 : 6));
    }
    batch.add(mats.wood, rod(V(a.x, y0 + h, a.z), V(b.x, y0 + h, b.z), 0.055, 6));
    batch.add(mats.wood, rod(V(a.x, y0 + 0.12, a.z), V(b.x, y0 + 0.12, b.z), 0.03, 5));
  }
}

/* ------------------------------------------------------------------ */
/*  Navire complet                                                     */
/* ------------------------------------------------------------------ */
export function buildSunny() {
  const woodTex = plankTexture('#8a5a2e', 3);
  const lightWoodTex = plankTexture('#b58450', 9);
  const mats = {
    hull: new THREE.MeshStandardMaterial({ map: hullTexture(), roughness: 0.68, metalness: 0.02 }),
    lawn: new THREE.MeshStandardMaterial({ map: lawnTexture(), roughness: 0.95 }),
    cream: new THREE.MeshStandardMaterial({ color: 0xf3e9d2, roughness: 0.55 }),
    bulwark: new THREE.MeshStandardMaterial({ color: 0xeee2c6, roughness: 0.6, side: THREE.DoubleSide }),
    wood: new THREE.MeshStandardMaterial({ color: 0x7a4a24, roughness: 0.72 }),
    planks: new THREE.MeshStandardMaterial({ map: lightWoodTex, roughness: 0.78 }),
    darkWood: new THREE.MeshStandardMaterial({ color: 0x4a2c17, roughness: 0.8 }),
    rope: new THREE.MeshStandardMaterial({ color: 0xb99b6b, roughness: 0.95 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xc89b3c, roughness: 0.35, metalness: 0.85 }),
    lionFace: new THREE.MeshStandardMaterial({ color: 0xf7c62f, roughness: 0.45 }),
    lionNose: new THREE.MeshStandardMaterial({ color: 0xffd65a, roughness: 0.45 }),
    mane: new THREE.MeshStandardMaterial({ color: 0xe0662a, roughness: 0.5 }),
    maneLight: new THREE.MeshStandardMaterial({ color: 0xf29a30, roughness: 0.5 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x2e5b6f, roughness: 0.12, metalness: 0.3, emissive: 0x0c1c22 }),
    slide: new THREE.MeshStandardMaterial({ color: 0xf1b43a, roughness: 0.4, side: THREE.DoubleSide }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x3f7f35, roughness: 0.85, flatShading: true }),
    mikan: new THREE.MeshStandardMaterial({ color: 0xf08a1c, roughness: 0.5 }),
    soil: new THREE.MeshStandardMaterial({ color: 0x4a3322, roughness: 1 }),
    sail: new THREE.MeshStandardMaterial({ map: sailTexture(), roughness: 0.9, side: THREE.DoubleSide }),
    flag: new THREE.MeshStandardMaterial({ map: flagTexture(), roughness: 0.9, side: THREE.DoubleSide }),
    doorway: new THREE.MeshBasicMaterial({ color: 0x1a120c }),
  };

  const ship = new THREE.Group();
  const ext = new Batch();

  /* ---------- coque, pavois, pelouse ---------- */
  const hull = new THREE.Mesh(hullGeometry(), mats.hull);
  ship.add(hull);
  ext.add(mats.bulwark, bulwarkInner());
  for (const g of capRail()) ext.add(mats.wood, g);
  ext.add(mats.lawn, deckGeometry());
  // liston de bois entre pelouse et pavois
  {
    const pts = [];
    for (const side of [1, -1]) {
      for (let i = 0; i < 40; i++) {
        const t0 = 0.01 + (i / 40) * 0.97, t1 = 0.01 + ((i + 1) / 40) * 0.97;
        const a = V(-L / 2 + t0 * L, DECK - 0.02, side * (innerBeam(t0) - 0.06));
        const b = V(-L / 2 + t1 * L, DECK - 0.02, side * (innerBeam(t1) - 0.06));
        pts.push(rod(a, b, 0.13, 4));
      }
    }
    for (const g of pts) ext.add(mats.wood, g);
  }
  // hublots le long des flancs arrière (cuisine, aquarium)
  for (const side of [1, -1]) {
    for (const x of [-11.2, -9.7, -8.2, -6.4, -4.9]) {
      const t = tAt(x);
      const y = DECK - 0.8;
      const z = side * (hullZAt(t, y) + 0.02);
      const rim = new THREE.TorusGeometry(0.3, 0.06, 6, 18);
      rim.translate(x, y, z);
      ext.add(mats.brass, rim);
      const gl = new THREE.CircleGeometry(0.28, 18);
      if (side < 0) gl.rotateY(Math.PI);
      gl.translate(x, y, z + side * 0.005);
      ext.add(mats.glass, gl);
    }
  }
  // fenêtres de poupe
  for (const z of [-1.7, 0, 1.7]) {
    const w = new THREE.CylinderGeometry(0.44, 0.44, 0.08, 20);
    w.rotateZ(Math.PI / 2);
    w.translate(-L / 2 - 0.02, DECK + 0.5, z);
    ext.add(mats.glass, w);
    const rim = new THREE.TorusGeometry(0.46, 0.06, 6, 20);
    rim.rotateY(Math.PI / 2);
    rim.translate(-L / 2 - 0.05, DECK + 0.5, z);
    ext.add(mats.brass, rim);
  }

  /* ---------- lion de proue ---------- */
  const lion = buildLion(mats);
  lion.scale.setScalar(1.7);   // la tête de lion du Sunny est presque aussi haute que la coque
  lion.position.set(L / 2 + 0.9, sheer(1) + 1.3, 0);
  ship.add(lion);

  /* ---------- château arrière : coque extérieure ---------- */
  const H = DECK + CAB.h;
  const t2 = T2;
  // façade avant percée de deux portes, flancs, poupe
  ext.add(mats.cream, boxB(CAB.x1 - t2, CAB.x1 + t2, DECK, H, -CAB.z - t2, DOOR_K[0]));
  ext.add(mats.cream, boxB(CAB.x1 - t2, CAB.x1 + t2, DECK, H, DOOR_K[1], DOOR_H[0]));
  ext.add(mats.cream, boxB(CAB.x1 - t2, CAB.x1 + t2, DECK, H, DOOR_H[1], CAB.z + t2));
  for (const d of [DOOR_K, DOOR_H]) ext.add(mats.cream, boxB(CAB.x1 - t2, CAB.x1 + t2, DECK + DOOR_TOP, H, d[0], d[1]));
  for (const s of [-1, 1]) ext.add(mats.cream, boxB(CAB.x0 - t2, CAB.x1 + t2, DECK, H, s * CAB.z - t2, s * CAB.z + t2));
  ext.add(mats.cream, boxB(CAB.x0 - t2, CAB.x0 + t2, DECK, H, -CAB.z, CAB.z));
  // soubassement, poteaux d'angle et corniche en bois
  for (const [x, z] of [[CAB.x1, -CAB.z], [CAB.x1, CAB.z], [CAB.x0, -CAB.z], [CAB.x0, CAB.z]]) {
    ext.add(mats.wood, boxB(x - 0.13, x + 0.13, DECK, H, z - 0.13, z + 0.13));
  }
  ext.add(mats.wood, boxB(CAB.x1 - 0.1, CAB.x1 + 0.12, DECK, DECK + 0.22, -CAB.z, DOOR_K[0]));
  ext.add(mats.wood, boxB(CAB.x1 - 0.1, CAB.x1 + 0.12, DECK, DECK + 0.22, DOOR_K[1], DOOR_H[0]));
  ext.add(mats.wood, boxB(CAB.x1 - 0.1, CAB.x1 + 0.12, DECK, DECK + 0.22, DOOR_H[1], CAB.z));
  // toit-terrasse en lames, débordant
  const roof = boxB(CAB.x0 - 0.2, CAB.x1 + 0.25, H, ROOF_Y, -CAB.z - 0.15, CAB.z + 0.15);
  ext.add(mats.wood, roof);
  const roofTop = new THREE.PlaneGeometry(CAB.x1 - CAB.x0 + 0.4, 2 * CAB.z + 0.25);
  roofTop.rotateX(-Math.PI / 2);
  roofTop.translate((CAB.x0 + CAB.x1) / 2, ROOF_Y + 0.005, 0);
  ext.add(mats.planks, planarUV(roofTop, 'xz', 1));
  // encadrements de portes (bois) et vantaux ouverts à plat contre la façade
  for (const d of [DOOR_K, DOOR_H]) {
    for (const z of d) ext.add(mats.wood, boxB(CAB.x1 - 0.1, CAB.x1 + 0.14, DECK, DECK + DOOR_TOP + 0.1, z - 0.09, z + 0.09));
    ext.add(mats.wood, boxB(CAB.x1 - 0.1, CAB.x1 + 0.16, DECK + DOOR_TOP, DECK + DOOR_TOP + 0.16, d[0] - 0.16, d[1] + 0.16));
    // vantail : bois, hublot laiton
    const z0 = d[0] - 1.16, z1 = d[0] - 0.04;
    ext.add(mats.wood, boxB(CAB.x1 + 0.08, CAB.x1 + 0.14, DECK + 0.02, DECK + DOOR_TOP - 0.06, z0, z1));
    const rim = new THREE.TorusGeometry(0.2, 0.04, 6, 16);
    rim.rotateY(Math.PI / 2);
    rim.translate(CAB.x1 + 0.16, DECK + 1.5, (z0 + z1) / 2);
    ext.add(mats.brass, rim);
    const gl = new THREE.CircleGeometry(0.19, 16);
    gl.rotateY(Math.PI / 2);
    gl.translate(CAB.x1 + 0.15, DECK + 1.5, (z0 + z1) / 2);
    ext.add(mats.glass, gl);
    const knob = new THREE.SphereGeometry(0.05, 8, 6);
    knob.translate(CAB.x1 + 0.18, DECK + 1.0, z0 + 0.12);
    ext.add(mats.brass, knob);
  }
  // hublot central de la façade et lanternes de part et d'autre des portes
  {
    const rim = new THREE.TorusGeometry(0.34, 0.06, 6, 20);
    rim.rotateY(Math.PI / 2);
    rim.translate(CAB.x1 + 0.09, DECK + 1.6, 0.58);
    ext.add(mats.brass, rim);
    const gl = new THREE.CircleGeometry(0.32, 20);
    gl.rotateY(Math.PI / 2);
    gl.translate(CAB.x1 + 0.08, DECK + 1.6, 0.58);
    ext.add(mats.glass, gl);
    for (const z of [DOOR_K[1] + 0.25, DOOR_H[1] + 0.22]) {
      ext.add(mats.brass, boxB(CAB.x1 + 0.08, CAB.x1 + 0.28, DECK + 1.95, DECK + 1.99, z - 0.03, z + 0.03));
      ext.add(mats.brass, cylY(0.09, 0.11, DECK + 1.62, DECK + 1.92, CAB.x1 + 0.28, z, 6));
    }
  }
  // fenêtres des flancs : rectangulaires, encadrées de bois
  for (const s of [-1, 1]) {
    for (const x of [-11.0, -9.4, -6.0]) {
      const zf = s * (CAB.z + t2 + 0.01);
      ext.add(mats.glass, boxB(x - 0.42, x + 0.42, DECK + 1.05, DECK + 1.95, zf - 0.01, zf + 0.01));
      ext.add(mats.wood, boxB(x - 0.52, x + 0.52, DECK + 0.95, DECK + 1.05, zf - 0.04, zf + 0.05));
      ext.add(mats.wood, boxB(x - 0.52, x + 0.52, DECK + 1.95, DECK + 2.05, zf - 0.04, zf + 0.05));
      for (const e of [-1, 0, 1]) ext.add(mats.wood, boxB(x + e * 0.47 - 0.05, x + e * 0.47 + 0.05, DECK + 1.0, DECK + 2.0, zf - 0.03, zf + 0.04));
    }
  }
  // seuils sombres des portes : visibles seulement quand l'intérieur est masqué (vu de la plage)
  const doorways = new THREE.Group();
  for (const d of [DOOR_K, DOOR_H]) {
    const p = new THREE.PlaneGeometry(d[1] - d[0], DOOR_TOP);
    p.rotateY(Math.PI / 2);
    p.translate(CAB.x1 - 0.02, DECK + DOOR_TOP / 2, (d[0] + d[1]) / 2);
    doorways.add(new THREE.Mesh(p, mats.doorway));
  }
  ship.add(doorways);

  /* ---------- pont supérieur : cabine, mandariniers, balustrades ---------- */
  {
    const ux0 = -12.3, ux1 = -8.4, uz = 2.3, uh = 2.0;
    ext.add(mats.cream, boxB(ux0, ux1, ROOF_Y, ROOF_Y + uh, -uz, uz));
    ext.add(mats.wood, boxB(ux0 - 0.25, ux1 + 0.3, ROOF_Y + uh, ROOF_Y + uh + 0.18, -uz - 0.25, uz + 0.25));
    for (const [x, z] of [[ux1, -uz], [ux1, uz], [ux0, -uz], [ux0, uz]]) ext.add(mats.wood, boxB(x - 0.1, x + 0.1, ROOF_Y, ROOF_Y + uh, z - 0.1, z + 0.1));
    // façade : porte et deux hublots ; flancs : hublots
    ext.add(mats.wood, boxB(ux1, ux1 + 0.06, ROOF_Y, ROOF_Y + 1.75, -0.45, 0.45));
    for (const [x, y, z, ry] of [[ux1 + 0.02, ROOF_Y + 1.15, -1.4, Math.PI / 2], [ux1 + 0.02, ROOF_Y + 1.15, 1.4, Math.PI / 2],
      [-11.3, ROOF_Y + 1.15, uz + 0.02, 0], [-9.4, ROOF_Y + 1.15, uz + 0.02, 0], [-11.3, ROOF_Y + 1.15, -uz - 0.02, Math.PI], [-9.4, ROOF_Y + 1.15, -uz - 0.02, Math.PI]]) {
      const rim = new THREE.TorusGeometry(0.32, 0.06, 6, 18);
      rim.rotateY(ry);
      rim.translate(x, y, z);
      ext.add(mats.brass, rim);
      const gl = new THREE.CircleGeometry(0.3, 18);
      gl.rotateY(ry);
      gl.translate(x, y, z);
      ext.add(mats.glass, gl);
    }
    // les mandariniers de Nami, en bacs
    const r = rng(17);
    for (const z of [-1.9, 0, 1.9]) {
      const x = -6.3;
      ext.add(mats.wood, boxB(x - 0.45, x + 0.45, ROOF_Y, ROOF_Y + 0.5, z - 0.45, z + 0.45));
      ext.add(mats.soil, boxB(x - 0.4, x + 0.4, ROOF_Y + 0.5, ROOF_Y + 0.52, z - 0.4, z + 0.4));
      ext.add(mats.darkWood, cylY(0.07, 0.05, ROOF_Y + 0.5, ROOF_Y + 1.25, x, z, 6));
      for (let k = 0; k < 5; k++) {
        const s = new THREE.IcosahedronGeometry(0.42 + r() * 0.12, 1);
        s.translate(x + (r() - 0.5) * 0.5, ROOF_Y + 1.45 + r() * 0.35, z + (r() - 0.5) * 0.5);
        ext.add(mats.leaf, s);
      }
      for (let k = 0; k < 9; k++) {
        const a = r() * Math.PI * 2, h = r();
        const o = new THREE.SphereGeometry(0.075, 8, 6);
        o.translate(x + Math.cos(a) * 0.55, ROOF_Y + 1.3 + h * 0.6, z + Math.sin(a) * 0.55);
        ext.add(mats.mikan, o);
      }
    }
    // balustrades du toit-terrasse (ouvertes au départ du toboggan et en haut des escaliers)
    const zr = CAB.z + 0.08, xf = CAB.x1 + 0.15, xb = CAB.x0 - 0.1;
    balustrade(ext, mats, [[xf, 1.65], [xf, -zr], [STAIR_TOP, -zr]], ROOF_Y);
    balustrade(ext, mats, [[xf, 2.35], [xf, zr], [STAIR_TOP, zr]], ROOF_Y);
    balustrade(ext, mats, [[STAIR_TOP - 0.9, -zr], [xb, -zr], [xb, zr], [STAIR_TOP - 0.9, zr]], ROOF_Y);
  }

  /* ---------- escaliers extérieurs le long du château ---------- */
  {
    const rise = (ROOF_Y - DECK) / STAIR.n;
    for (const s of [-1, 1]) {
      const zi = s * STAIR.z, zo = s * (STAIR.z + STAIR.w);
      const z0 = Math.min(zi, zo), z1 = Math.max(zi, zo);
      for (let i = 0; i < STAIR.n; i++) {
        const xa = STAIR.x0 - STAIR.run * (i + 1), xb = STAIR.x0 - STAIR.run * i;
        const y = DECK + rise * (i + 1);
        ext.add(mats.planks, planarUV(boxB(xa, xb + 0.04, y - 0.06, y, z0, z1), 'xz', 1));
      }
      // limons inclinés
      const a = V(STAIR.x0 + 0.1, DECK - 0.05, 0), b = V(STAIR_TOP, ROOF_Y - 0.1, 0);
      for (const z of [zi, zo]) {
        const len = a.distanceTo(b);
        const g = new THREE.BoxGeometry(len, 0.26, 0.06);
        g.rotateZ(Math.atan2(b.y - a.y, b.x - a.x));
        g.translate((a.x + b.x) / 2, (a.y + b.y) / 2 - 0.04, z);
        ext.add(mats.wood, g);
      }
      // palier en haut et son poteau
      ext.add(mats.planks, planarUV(boxB(STAIR_TOP - 0.9, STAIR_TOP, ROOF_Y - 0.12, ROOF_Y, z0, z1), 'xz', 1));
      ext.add(mats.wood, cylY(0.07, 0.07, DECK, ROOF_Y - 0.1, STAIR_TOP - 0.8, zo, 8));
      // main courante extérieure, balustres
      const hr = 0.92;
      const n = 6;
      for (let k = 0; k <= n; k++) {
        const u = k / n;
        const x = STAIR.x0 + (STAIR_TOP - STAIR.x0) * u;
        const y = DECK + (ROOF_Y - DECK) * u;
        ext.add(k === 0 ? mats.wood : mats.cream, cylY(k === 0 ? 0.07 : 0.035, k === 0 ? 0.07 : 0.03, y, y + hr, x, zo, 6));
      }
      ext.add(mats.wood, rod(V(STAIR.x0, DECK + hr, zo), V(STAIR_TOP, ROOF_Y + hr, zo), 0.055, 6));
      balustrade(ext, mats, [[STAIR_TOP, zo], [STAIR_TOP - 0.9, zo], [STAIR_TOP - 0.9, s * (CAB.z + 0.08)]], ROOF_Y);
    }
  }

  /* ---------- toboggan : du toit-terrasse à la pelouse, côté tribord ---------- */
  {
    const curve = new THREE.CatmullRomCurve3([
      V(CAB.x1 - 0.2, ROOF_Y + 0.25, 2.0), V(-3.3, ROOF_Y - 0.45, 2.55), V(-2.3, DECK + 1.35, 3.2),
      V(-1.1, DECK + 0.5, 3.45), V(-0.25, DECK + 0.32, 3.5),
    ], false, 'centripetal');
    const N = 40, M = 10, r = 0.36;
    const pos = [], idx = [];
    const P = V(0, 0, 0), T = V(0, 0, 0), S = V(0, 0, 0), U = V(0, 0, 0);
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      curve.getPointAt(u, P);
      curve.getTangentAt(u, T);
      S.crossVectors(T, _up).normalize();
      U.crossVectors(S, T).normalize();
      for (let j = 0; j <= M; j++) {
        const a = Math.PI + (j / M) * Math.PI;   // demi-tube ouvert vers le haut
        pos.push(P.x + S.x * Math.cos(a) * r + U.x * Math.sin(a) * r,
          P.y + S.y * Math.cos(a) * r + U.y * Math.sin(a) * r + r * 0.55,
          P.z + S.z * Math.cos(a) * r + U.z * Math.sin(a) * r);
      }
    }
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < M; j++) {
        const a = i * (M + 1) + j, b = a + M + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    ext.add(mats.slide, g);
    // rebords en bois et pieds
    for (const side of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 20; i++) {
        const u = i / 20;
        curve.getPointAt(u, P);
        curve.getTangentAt(u, T);
        S.crossVectors(T, _up).normalize();
        pts.push(P.clone().addScaledVector(S, side * r).add(V(0, r * 0.55, 0)));
      }
      ext.add(mats.wood, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.045, 5, false));
    }
    for (const u of [0.45, 0.72]) {
      curve.getPointAt(u, P);
      ext.add(mats.wood, cylY(0.06, 0.06, DECK, P.y + 0.1, P.x, P.z, 6));
    }
  }

  /* ---------- cabine avant (atelier de Franky) ---------- */
  {
    const { x0, x1, z, h } = FORE;
    ext.add(mats.cream, boxB(x0, x1, DECK, DECK + h, -z, z));
    ext.add(mats.wood, boxB(x0 - 0.18, x1 + 0.18, DECK + h, DECK + h + 0.16, -z - 0.18, z + 0.18));
    const top = new THREE.PlaneGeometry(x1 - x0 + 0.3, 2 * z + 0.3);
    top.rotateX(-Math.PI / 2);
    top.translate((x0 + x1) / 2, DECK + h + 0.165, 0);
    ext.add(mats.planks, planarUV(top, 'xz', 1));
    for (const [x, zz] of [[x0, -z], [x0, z], [x1, -z], [x1, z]]) ext.add(mats.wood, boxB(x - 0.09, x + 0.09, DECK, DECK + h, zz - 0.09, zz + 0.09));
    ext.add(mats.wood, boxB(x0 - 0.06, x0, DECK, DECK + 1.75, -0.42, 0.42));
    ext.add(mats.brass, cylY(0.04, 0.04, DECK + 0.95, DECK + 1.05, x0 - 0.08, 0.28, 8));
    for (const s of [-1, 1]) {
      const rim = new THREE.TorusGeometry(0.26, 0.05, 6, 16);
      rim.translate((x0 + x1) / 2, DECK + 1.25, s * (z + 0.02));
      ext.add(mats.brass, rim);
      const gl = new THREE.CircleGeometry(0.24, 16);
      if (s < 0) gl.rotateY(Math.PI);
      gl.translate((x0 + x1) / 2, DECK + 1.25, s * (z + 0.03));
      ext.add(mats.glass, gl);
    }
    balustrade(ext, mats, [[x0 - 0.1, -z - 0.1], [x1 + 0.1, -z - 0.1], [x1 + 0.1, z + 0.1], [x0 - 0.1, z + 0.1], [x0 - 0.1, -z - 0.1]], DECK + h + 0.16, 0.7, 0.34);
  }

  /* ---------- grand mât, vergues, nid-de-pie, haubans ---------- */
  const NEST_Y = DECK + 14.2;
  {
    ext.add(mats.wood, cylY(0.36, 0.24, DECK, DECK + 17, MAST_X, 0, 14));
    ext.add(mats.darkWood, cylY(0.46, 0.46, DECK, DECK + 0.4, MAST_X, 0, 14));
    for (const y of [DECK + 2.5, DECK + 7.5]) {
      const band = new THREE.TorusGeometry(0.33, 0.05, 6, 16);
      band.rotateX(Math.PI / 2);
      band.translate(MAST_X, y, 0);
      ext.add(mats.brass, band);
    }
    const yardTop = new THREE.CylinderGeometry(0.12, 0.12, 10.4, 8); yardTop.rotateX(Math.PI / 2); yardTop.translate(MAST_X + 0.25, DECK + 12.2, 0); ext.add(mats.darkWood, yardTop);
    const yardBot = new THREE.CylinderGeometry(0.13, 0.13, 9.8, 8); yardBot.rotateX(Math.PI / 2); yardBot.translate(MAST_X + 0.25, DECK + 4.6, 0); ext.add(mats.darkWood, yardBot);
    ext.add(mats.darkWood, cylY(0.07, 0.06, DECK + 15.8, DECK + 19.9, MAST_X, 0, 6));
    // nid-de-pie : salle ronde, bandeau vitré à meneaux, dôme
    ext.add(mats.cream, cylY(1.25, 1.45, NEST_Y - 0.85, NEST_Y + 0.85, MAST_X, 0, 24));
    ext.add(mats.wood, cylY(1.1, 1.3, NEST_Y - 1.15, NEST_Y - 0.85, MAST_X, 0, 24));
    const band = new THREE.CylinderGeometry(1.47, 1.47, 0.5, 24, 1, true);
    band.translate(MAST_X, NEST_Y + 0.3, 0);
    ext.add(mats.glass, band);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      ext.add(mats.wood, boxB(-0.04, 0.04, NEST_Y + 0.03, NEST_Y + 0.57, -0.05, 0.05)
        .translate(MAST_X + Math.cos(a) * 1.49, 0, Math.sin(a) * 1.49));
    }
    for (const y of [NEST_Y + 0.02, NEST_Y + 0.58, NEST_Y - 0.85]) {
      const ring = new THREE.TorusGeometry(1.48, 0.06, 6, 32);
      ring.rotateX(Math.PI / 2);
      ring.translate(MAST_X, y, 0);
      ext.add(mats.wood, ring);
    }
    const dome = new THREE.SphereGeometry(1.5, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    dome.scale(1, 0.75, 1);
    dome.translate(MAST_X, NEST_Y + 0.85, 0);
    ext.add(mats.wood, dome);
    ext.add(mats.brass, new THREE.SphereGeometry(0.16, 10, 8).translate(MAST_X, NEST_Y + 2.0, 0));
    // haubans et enfléchures, de chaque bord jusqu'au nid-de-pie
    const xs = [-2.0, -1.2, -0.4];
    for (const s of [1, -1]) {
      const lows = xs.map((x) => V(x, hullTop(tAt(x)) + 0.05, s * (halfBeam(tAt(x)) - 0.06)));
      const highs = xs.map((x, i) => V(MAST_X + (i - 1) * 0.45, NEST_Y - 1.1, s * 1.05));
      for (let i = 0; i < xs.length; i++) ext.add(mats.rope, rod(lows[i], highs[i], 0.028, 4));
      for (let k = 1; k < 22; k++) {
        const u = k / 22;
        const a = lows[0].clone().lerp(highs[0], u);
        const b = lows[2].clone().lerp(highs[2], u);
        ext.add(mats.rope, rod(a, b, 0.018, 3));
      }
    }
  }

  // grande voile gonflée
  const sw = 9.6, sh = 7.2;
  const sailGeo = new THREE.PlaneGeometry(sw, sh, 14, 10);
  const sp = sailGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    const u = sp.getX(i) / sw + 0.5;
    const v = sp.getY(i) / sh + 0.5;
    sp.setZ(i, 1.35 * Math.sin(Math.PI * u) * Math.sin(Math.PI * (0.15 + 0.85 * v)));
  }
  sailGeo.computeVertexNormals();
  sailGeo.rotateY(Math.PI / 2);   // la voile fait face à +X (vers la proue)
  const sail = new THREE.Mesh(sailGeo, mats.sail);
  sail.position.set(MAST_X + 0.45, DECK + 8.4, 0);
  ship.add(sail);

  // pavillon noir en tête de mât (ondule dans tick)
  const flagGeo = new THREE.PlaneGeometry(2.4, 1.6, 10, 4);
  flagGeo.translate(1.2, 0, 0);   // vent arrière : le pavillon flotte vers la proue, comme la voile
  const flagBase = Float32Array.from(flagGeo.attributes.position.array);
  const flag = new THREE.Mesh(flagGeo, mats.flag);
  flag.position.set(MAST_X, DECK + 19.0, 0);
  ship.add(flag);

  /* ---------- balançoire, suspendue à la basse vergue ---------- */
  const swing = new THREE.Group();
  {
    const top = DECK + 4.6, seat = DECK + 0.62;
    const ropes = [];
    for (const dz of [-0.36, 0.36]) ropes.push(prep(rod(V(0, 0, dz), V(0, seat - top + 0.04, dz), 0.022, 4)));
    swing.add(new THREE.Mesh(mergeGeometries(ropes), mats.rope));
    const plank = new THREE.Mesh(boxB(-0.17, 0.17, seat - top - 0.04, seat - top + 0.03, -0.45, 0.45), mats.wood);
    swing.add(plank);
    swing.position.set(SWING.x, top, SWING.z);
  }
  ship.add(swing);

  /* ---------- échelle de corde sur le flanc bâbord (-Z, tourné vers la plage) ---------- */
  {
    const hbL = halfBeam(tAt(LADDER_X));
    const topY = hullTop(tAt(LADDER_X)) + 0.05;
    for (let y = 0.25; y < topY - 0.1; y += 0.36) {
      const rung = new THREE.CylinderGeometry(0.035, 0.035, 0.8, 6);
      rung.rotateZ(Math.PI / 2);
      rung.translate(LADDER_X, y, -hullZAt(tAt(LADDER_X), y) - 0.14);
      ext.add(mats.darkWood, rung);
    }
    for (const dx of [-0.4, 0.4]) {
      const pts = [];
      for (let y = 0; y <= topY; y += 0.4) pts.push(V(LADDER_X + dx, y, -hullZAt(tAt(LADDER_X), Math.min(y, topY - 0.01)) - 0.14));
      pts.push(V(LADDER_X + dx, topY + 0.1, -hbL + 0.05));
      ext.add(mats.rope, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.03, 4, false));
    }
  }

  ext.build(ship);

  /* ------------------------------------------------------------------ */
  /*  Intérieurs                                                         */
  /* ------------------------------------------------------------------ */
  const interior = buildInterior();
  ship.add(interior.group);

  ship.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });

  let interiorOn = true;
  function setInterior(on) {
    interiorOn = on;
    interior.group.visible = on;
    doorways.visible = !on;
  }

  let swingT = 0;
  const tick = (t) => {
    const p = flagGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const bx = flagBase[i * 3];
      const k = bx / 2.4;
      p.setZ(i, Math.sin(t * 4.2 + bx * 2.2) * 0.22 * k);
    }
    p.needsUpdate = true;
    swingT = t;
    swing.rotation.z = Math.sin(swingT * 1.25) * 0.09 + Math.sin(swingT * 0.53) * 0.03;
    if (interiorOn) interior.tick(t);
  };

  // cible de clic pour s'asseoir sur le lion (la face, pas la crinière)
  const lionHit = lion.children[0];

  return { group: ship, hit: hull, lionHit, tick, length: L, deck: DECK_API, setInterior };
}

/* ------------------------------------------------------------------ */
/*  Intérieurs : cuisine de Sanji, couloir, aquarium-salon             */
/* ------------------------------------------------------------------ */
function buildInterior() {
  const group = new THREE.Group();
  group.name = 'sunny-interior';
  const b = new Batch();

  const lampK = [TABLE.x, DECK + 2.1, TABLE.z];
  const lampA = [TANK.x, DECK + 1.3, TANK.z];
  const lampH = [-6.0, DECK + 2.2, 2.0];
  const floorTex = plankTexture('#9a6a3c', 21);
  const darkFloorTex = plankTexture('#5a3b24', 22);
  const tiles = tileTexture();

  const K = { tint: 0xffd29a, lamp: lampK, strength: 0.62 };
  const A = { tint: 0x6fbaff, lamp: lampA, strength: 0.68, caustic: 1.0, basic: 0.4 };
  const Hh = { tint: 0xffd6a6, lamp: lampH, strength: 0.5 };
  const m = {
    kFloor: interiorMat({ map: floorTex, roughness: 0.7 }, K),
    kWall: interiorMat({ color: 0xf2e6cc, roughness: 0.8 }, K),
    kWood: interiorMat({ color: 0x8a5530, roughness: 0.6 }, K),
    kDark: interiorMat({ color: 0x5a3820, roughness: 0.7 }, K),
    kTile: interiorMat({ map: tiles, roughness: 0.35 }, K),
    kStone: interiorMat({ color: 0xe7dfcf, roughness: 0.35 }, K),
    kIron: interiorMat({ color: 0x2b2b2e, roughness: 0.45, metalness: 0.6 }, K),
    kSteel: interiorMat({ color: 0xc9cdd2, roughness: 0.28, metalness: 0.85 }, K),
    kCopper: interiorMat({ color: 0xc8744a, roughness: 0.3, metalness: 0.85 }, K),
    kGold: interiorMat({ color: 0xe0ac3e, roughness: 0.25, metalness: 0.95 }, K),
    kFridge: interiorMat({ color: 0xf6f1e4, roughness: 0.25 }, K),
    kRug: interiorMat({ color: 0x9b2a2f, roughness: 0.95 }, K),
    kPlate: interiorMat({ color: 0xfbf8f0, roughness: 0.3 }, K),
    kMeat: interiorMat({ color: 0x9a4320, roughness: 0.55 }, K),
    kJar: interiorMat({ color: 0x5b8f6a, roughness: 0.3 }, K),
    kJar2: interiorMat({ color: 0xd7a53a, roughness: 0.3 }, K),
    hFloor: interiorMat({ map: floorTex, roughness: 0.7 }, Hh),
    hWall: interiorMat({ color: 0xf2e6cc, roughness: 0.8 }, Hh),
    hWood: interiorMat({ color: 0x8a5530, roughness: 0.6 }, Hh),
    hGold: interiorMat({ color: 0xe0ac3e, roughness: 0.25, metalness: 0.95 }, Hh),
    aFloor: interiorMat({ map: darkFloorTex, roughness: 0.6 }, A),
    aWall: interiorMat({ color: 0x86a3b8, roughness: 0.75 }, A),
    aPanel: interiorMat({ color: 0x334a63, roughness: 0.6 }, A),
    aWood: interiorMat({ color: 0x6a4126, roughness: 0.55 }, A),
    aVelvet: interiorMat({ color: 0x9a2b3b, roughness: 0.85 }, A),
    aGold: interiorMat({ color: 0xe0ac3e, roughness: 0.25, metalness: 0.95 }, A),
    aSand: interiorMat({ color: 0xd9c28c, roughness: 0.95 }, { ...A, caustic: 1.3, strength: 0.6 }),
    aRock: interiorMat({ color: 0x8a8278, roughness: 0.9, flatShading: true }, { ...A, caustic: 1.4 }),
    aWeed: interiorMat({ color: 0x2f8a4a, roughness: 0.7, side: THREE.DoubleSide }, { ...A, strength: 1.0 }),
    aCoral: interiorMat({ color: 0xff7a6a, roughness: 0.7 }, { ...A, strength: 1.0 }),
    aBottle: interiorMat({ color: 0x2f6fd0, roughness: 0.15, metalness: 0.1 }, A),
    sky: new THREE.MeshBasicMaterial({ color: 0xd6ecf6 }),
    bulb: new THREE.MeshBasicMaterial({ color: 0xffe2b0 }),
    bulbBlue: new THREE.MeshBasicMaterial({ color: 0xbfeaff }),
  };

  const F = DECK + 0.005;           // niveau des planchers
  const C = DECK + CAB.h - 0.02;    // plafond
  const inX0 = CAB.x0 + T2, inX1 = CAB.x1 - T2, inZ = CAB.z - T2;

  /** plancher / plafond rectangulaires */
  const floor = (mat, x0, x1, z0, z1, y = F, down = false) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
    g.rotateX(down ? Math.PI / 2 : -Math.PI / 2);
    g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    b.add(mat, planarUV(g, 'xz', 1));
  };
  /**
   * Habillage d'un mur : enduit au-dessus, lambris en bois en bas, cimaise.
   * Mur le long de x (axis 'x', à z = c, normale n = ±1 en z) ou le long de z.
   */
  const lining = (wallMat, woodMat, axis, c, n, a0, a1, y0 = F, y1 = C, wains = 0.95) => {
    // plaque d'épaisseur « depth » posée contre la face intérieure c, du côté de la normale n
    const mk = (ya, yb, mat, depth) => {
      const p0 = Math.min(c, c + n * depth), p1 = Math.max(c, c + n * depth);
      if (axis === 'x') b.add(mat, boxB(a0, a1, ya, yb, p0, p1));
      else b.add(mat, boxB(p0, p1, ya, yb, a0, a1));
    };
    if (wains > 0 && y0 < F + 0.1) {
      mk(y0, Math.min(y1, F + wains), woodMat, 0.035);
      if (y1 > F + wains) {
        mk(F + wains, y1, wallMat, 0.02);
        mk(F + wains - 0.02, F + wains + 0.05, woodMat, 0.06);
      }
    } else {
      mk(y0, y1, wallMat, 0.02);
    }
  };
  /** hublot vu de l'intérieur (ciel clair + cerclage laiton) */
  const porthole = (goldMat, x, y, z, ry, r = 0.3) => {
    const gl = new THREE.CircleGeometry(r, 18);
    gl.rotateY(ry);
    gl.translate(x, y, z);
    b.add(m.sky, gl);
    const rim = new THREE.TorusGeometry(r + 0.03, 0.05, 6, 18);
    rim.rotateY(ry);
    rim.translate(x, y, z);
    b.add(goldMat, rim);
  };

  /* ================= cuisine ================= */
  {
    const x0 = KIT.x0 + T2, x1 = inX1, z0 = -inZ, z1 = KIT.z1 - T2;
    floor(m.kFloor, x0, x1, z0, z1);
    floor(m.kWall, x0, x1, z0, z1, C, true);
    // plafond à poutres
    for (let x = x0 + 0.5; x < x1; x += 0.9) b.add(m.kWood, boxB(x - 0.07, x + 0.07, C - 0.16, C, z0, z1));
    // murs : bâbord, cloison du couloir, cloison de l'aquarium, façade (de part et d'autre de la porte)
    lining(m.kWall, m.kWood, 'x', -inZ, 1, x0, x1);
    lining(m.kWall, m.kWood, 'x', KIT.z1 - T2, -1, x0, x1);
    lining(m.kWall, m.kWood, 'z', KIT.x0 + T2, 1, z0, z1);
    lining(m.kWall, m.kWood, 'z', inX1, -1, z0, DOOR_K[0]);
    lining(m.kWall, m.kWood, 'z', inX1, -1, DOOR_K[1], z1);
    lining(m.kWall, m.kWood, 'z', inX1, -1, DOOR_K[0], DOOR_K[1], DECK + DOOR_TOP, C, 0);
    // chambranle intérieur
    for (const z of DOOR_K) b.add(m.kWood, boxB(inX1 - 0.08, inX1, F, DECK + DOOR_TOP + 0.08, z - 0.07, z + 0.07));
    b.add(m.kWood, boxB(inX1 - 0.08, inX1, DECK + DOOR_TOP, DECK + DOOR_TOP + 0.12, DOOR_K[0] - 0.07, DOOR_K[1] + 0.07));
    // tapis rond sous la table
    const rug = new THREE.CircleGeometry(1.2, 40);
    rug.rotateX(-Math.PI / 2);
    rug.translate(TABLE.x, F + 0.008, TABLE.z);
    b.add(m.kRug, rug);

    // --- plan de travail contre la cloison arrière, fourneau au centre ---
    const cx0 = x0, cx1 = -7.3, top = F + 0.9;
    const stove = [-1.65, -0.35];
    const sink = [-2.55, -1.95];
    for (const [za, zb] of [[z0, stove[0]], [stove[1], 0.38]]) {
      b.add(m.kWood, boxB(cx0, cx1, F, top - 0.05, za, zb));
      b.add(m.kStone, boxB(cx0, cx1 + 0.04, top - 0.05, top, za, zb));
      // portes de placard et poignées
      for (let z = za + 0.05; z < zb - 0.3; z += 0.55) {
        const w = Math.min(0.5, zb - 0.05 - z);
        b.add(m.kDark, boxB(cx1, cx1 + 0.02, F + 0.12, top - 0.12, z, z + w));
        b.add(m.kGold, boxB(cx1 + 0.02, cx1 + 0.05, top - 0.3, top - 0.22, z + w - 0.1, z + w - 0.06));
      }
    }
    b.add(m.kDark, boxB(cx0, cx1, F, F + 0.1, z0, 0.38));
    // évier
    b.add(m.kSteel, boxB(cx0 + 0.1, cx1 - 0.08, top - 0.002, top + 0.004, sink[0], sink[1]));
    b.add(m.kIron, boxB(cx0 + 0.16, cx1 - 0.14, top - 0.001, top + 0.006, sink[0] + 0.05, sink[1] - 0.05));
    const tap = [V(cx0 + 0.08, top, (sink[0] + sink[1]) / 2), V(cx0 + 0.08, top + 0.32, (sink[0] + sink[1]) / 2), V(cx0 + 0.3, top + 0.32, (sink[0] + sink[1]) / 2)];
    b.add(m.kSteel, rod(tap[0], tap[1], 0.02));
    b.add(m.kSteel, rod(tap[1], tap[2], 0.018));
    // fourneau en fonte, quatre feux, four
    b.add(m.kIron, boxB(cx0, cx1 + 0.03, F, top, stove[0], stove[1]));
    b.add(m.kSteel, boxB(cx1 + 0.03, cx1 + 0.05, F + 0.18, top - 0.2, stove[0] + 0.1, stove[1] - 0.1));
    b.add(m.kIron, boxB(cx1 + 0.05, cx1 + 0.06, F + 0.3, top - 0.32, stove[0] + 0.22, stove[1] - 0.22));
    b.add(m.kGold, rod(V(cx1 + 0.12, top - 0.14, stove[0] + 0.15), V(cx1 + 0.12, top - 0.14, stove[1] - 0.15), 0.018));
    const burners = [[-7.75, -1.3], [-7.48, -1.3], [-7.75, -0.7], [-7.48, -0.7]];
    for (const [x, z] of burners) {
      const ring = new THREE.TorusGeometry(0.1, 0.018, 5, 16);
      ring.rotateX(Math.PI / 2);
      ring.translate(x, top + 0.01, z);
      b.add(m.kSteel, ring);
    }
    // casseroles : marmite, faitout, poêle, bouilloire
    b.add(m.kSteel, cylY(0.17, 0.17, top + 0.02, top + 0.3, -7.75, -1.3, 20));
    b.add(m.kSteel, cylY(0.175, 0.04, top + 0.3, top + 0.34, -7.75, -1.3, 20));
    b.add(m.kIron, new THREE.SphereGeometry(0.03, 8, 6).translate(-7.75, top + 0.36, -1.3));
    b.add(m.kCopper, cylY(0.12, 0.12, top + 0.02, top + 0.15, -7.48, -0.7, 18));
    b.add(m.kIron, boxB(-7.4, -7.1, top + 0.11, top + 0.13, -0.72, -0.68));
    b.add(m.kIron, cylY(0.15, 0.13, top + 0.02, top + 0.06, -7.48, -1.3, 18));
    b.add(m.kDark, boxB(-7.38, -7.05, top + 0.045, top + 0.065, -1.32, -1.28));
    b.add(m.kCopper, new THREE.SphereGeometry(0.12, 12, 8).scale(1, 0.85, 1).translate(-7.75, top + 0.12, -0.7));
    b.add(m.kCopper, rod(V(-7.75, top + 0.15, -0.7), V(-7.6, top + 0.24, -0.7), 0.02));
    // hotte
    const hood = new THREE.CylinderGeometry(0.42, 0.78, 0.42, 4, 1, true);
    hood.rotateY(Math.PI / 4);
    hood.scale(0.62, 1, 1.2);
    hood.translate(-7.62, F + 2.12, -1.0);
    b.add(m.kSteel, hood);
    b.add(m.kSteel, boxB(x0, -7.45, F + 2.33, C, -1.25, -0.75));
    // crédence en faïence
    b.add(m.kTile, planarUV(boxB(x0 + 0.02, x0 + 0.035, top, F + 1.75, z0, 0.38), 'zy', 1));
    // barre à ustensiles : louches, écumoire, couteaux
    b.add(m.kSteel, rod(V(x0 + 0.06, F + 1.62, -2.5), V(x0 + 0.06, F + 1.62, -1.8), 0.012));
    for (let k = 0; k < 5; k++) {
      const z = -2.45 + k * 0.15;
      b.add(m.kSteel, rod(V(x0 + 0.08, F + 1.62, z), V(x0 + 0.08, F + 1.3, z), 0.01));
      b.add(k % 2 ? m.kSteel : m.kCopper, new THREE.SphereGeometry(0.045, 8, 6).scale(1, 0.6, 1).translate(x0 + 0.08, F + 1.28, z));
    }
    // étagère haute au-dessus du plan : bocaux et assiettes
    b.add(m.kWood, boxB(x0, x0 + 0.32, F + 1.9, F + 1.94, z0, -1.75));
    b.add(m.kWood, boxB(x0, x0 + 0.32, F + 1.9, F + 1.94, -0.25, 0.38));
    const r = rng(41);
    for (let z = z0 + 0.12; z < -1.85; z += 0.17) {
      const h = 0.14 + r() * 0.1;
      b.add(r() > 0.5 ? m.kJar : m.kJar2, cylY(0.06, 0.06, F + 1.94, F + 1.94 + h, x0 + 0.16, z, 10));
    }
    for (let z = -0.18; z < 0.32; z += 0.1) {
      const p = new THREE.CylinderGeometry(0.13, 0.13, 0.02, 18);
      p.rotateZ(Math.PI / 2);
      p.rotateY(0.25);
      p.translate(x0 + 0.17, F + 2.08, z);
      b.add(m.kPlate, p);
    }

    // --- le frigo de Sanji, fermé à clé ---
    {
      const fx0 = x0, fx1 = -7.24, fz0 = 0.42, fz1 = KIT.z1 - T2 - 0.02, fh = F + 1.95;
      b.add(m.kFridge, boxB(fx0, fx1 - 0.04, F + 0.05, fh, fz0, fz1));
      b.add(m.kFridge, boxB(fx1 - 0.04, fx1, F + 0.08, fh - 0.03, fz0 + 0.02, fz1 - 0.02));
      b.add(m.kDark, boxB(fx0, fx1, F, F + 0.06, fz0, fz1));
      b.add(m.kSteel, boxB(fx1, fx1 + 0.005, F + 1.32, F + 1.34, fz0 + 0.02, fz1 - 0.02));
      const hz = fz0 + 0.08;
      b.add(m.kSteel, rod(V(fx1 + 0.05, F + 0.75, hz), V(fx1 + 0.05, F + 1.25, hz), 0.018));
      b.add(m.kSteel, rod(V(fx1 + 0.05, F + 1.45, hz), V(fx1 + 0.05, F + 1.75, hz), 0.018));
      // moraillon et gros cadenas doré
      const ly = F + 1.18, lz = fz0 + 0.06;
      b.add(m.kGold, boxB(fx1, fx1 + 0.02, ly - 0.06, ly + 0.06, lz - 0.05, lz + 0.05));
      b.add(m.kGold, boxB(fx1 + 0.03, fx1 + 0.09, ly - 0.22, ly - 0.06, lz - 0.08, lz + 0.08));
      const shackle = new THREE.TorusGeometry(0.055, 0.014, 6, 14, Math.PI);
      shackle.rotateY(Math.PI / 2);
      shackle.translate(fx1 + 0.06, ly - 0.06, lz);
      b.add(m.kSteel, shackle);
      for (let k = 0; k < 3; k++) b.add(m.kIron, cylY(0.016, 0.016, ly - 0.2 + k * 0.045, ly - 0.17 + k * 0.045, fx1 + 0.09, lz, 8).rotateZ(0));
      b.add(m.kDark, boxB(fx1 + 0.09, fx1 + 0.095, ly - 0.2, ly - 0.08, lz - 0.02, lz + 0.02));
    }

    // --- buffet bâbord, sous le hublot ---
    b.add(m.kWood, boxB(-7.0, -4.6, F, F + 0.85, z0, -2.45));
    b.add(m.kStone, boxB(-7.02, -4.58, F + 0.85, F + 0.9, z0, -2.42));
    for (let x = -6.95; x < -4.7; x += 0.6) {
      b.add(m.kDark, boxB(x, x + 0.54, F + 0.12, F + 0.78, -2.45, -2.43));
      b.add(m.kGold, boxB(x + 0.24, x + 0.3, F + 0.6, F + 0.66, -2.43, -2.4));
    }
    b.add(m.kSteel, cylY(0.11, 0.09, F + 0.9, F + 1.12, -6.6, -2.65, 14));
    b.add(m.kCopper, cylY(0.14, 0.12, F + 0.9, F + 1.0, -4.95, -2.65, 14));
    porthole(m.kGold, -5.8, F + 1.55, z0 + 0.03, 0);
    b.add(m.kWood, boxB(-7.0, -6.3, F + 2.0, F + 2.04, z0, -2.55));
    b.add(m.kWood, boxB(-5.3, -4.6, F + 2.0, F + 2.04, z0, -2.55));

    // --- table ronde, tabourets, festin ---
    const ty = F + 0.76;
    b.add(m.kWood, cylY(TABLE.r, TABLE.r, ty - 0.06, ty, TABLE.x, TABLE.z, 36));
    b.add(m.kDark, cylY(0.07, 0.07, F + 0.05, ty - 0.06, TABLE.x, TABLE.z, 10));
    b.add(m.kDark, cylY(0.32, 0.36, F, F + 0.05, TABLE.x, TABLE.z, 20));
    for (const s of STOOLS) {
      b.add(m.kDark, cylY(0.13, 0.15, F, F + 0.42, s.x, s.z, 12));
      b.add(m.kRug, cylY(0.17, 0.17, F + 0.42, F + 0.48, s.x, s.z, 14));
      const a = Math.atan2(s.z - TABLE.z, s.x - TABLE.x);
      const px = TABLE.x + Math.cos(a) * 0.36, pz = TABLE.z + Math.sin(a) * 0.36;
      b.add(m.kPlate, cylY(0.13, 0.11, ty, ty + 0.02, px, pz, 18));
    }
    // plat de viande sur l'os, le classique de Luffy
    b.add(m.kPlate, cylY(0.2, 0.17, ty, ty + 0.03, TABLE.x, TABLE.z, 22));
    for (const [dx, dz, ry] of [[-0.05, -0.04, 0.4], [0.07, 0.06, -0.7]]) {
      const meat = new THREE.SphereGeometry(0.11, 14, 10);
      meat.scale(1.35, 0.8, 1);
      meat.rotateY(ry);
      meat.translate(TABLE.x + dx, ty + 0.11, TABLE.z + dz);
      b.add(m.kMeat, meat);
      const dir = V(Math.cos(ry), 0, -Math.sin(ry));
      const c0 = V(TABLE.x + dx, ty + 0.11, TABLE.z + dz);
      const e0 = c0.clone().addScaledVector(dir, 0.27), e1 = c0.clone().addScaledVector(dir, -0.27);
      b.add(m.kPlate, rod(e0, e1, 0.022));
      for (const e of [e0, e1]) {
        for (const o of [-0.025, 0.025]) b.add(m.kPlate, new THREE.SphereGeometry(0.03, 8, 6).translate(e.x, e.y + o, e.z));
      }
    }
    b.add(m.kSteel, cylY(0.06, 0.05, ty, ty + 0.18, TABLE.x + 0.32, TABLE.z - 0.2, 12));
    // suspension au-dessus de la table
    b.add(m.kIron, rod(V(lampK[0], C, lampK[2]), V(lampK[0], lampK[1] + 0.14, lampK[2]), 0.012));
    b.add(m.kCopper, new THREE.CylinderGeometry(0.08, 0.3, 0.22, 20, 1, true).translate(lampK[0], lampK[1] + 0.06, lampK[2]));
    b.add(m.bulb, new THREE.SphereGeometry(0.075, 12, 8).translate(lampK[0], lampK[1] - 0.02, lampK[2]));
  }

  /* ================= couloir ================= */
  {
    const x0 = KIT.x0 - T2, x1 = inX1, z0 = HALL.z0 + T2, z1 = inZ;
    floor(m.hFloor, x0, x1, z0, z1);
    floor(m.hWall, x0, x1, z0, z1, C, true);
    lining(m.hWall, m.hWood, 'x', z0, 1, x0, x1);
    lining(m.hWall, m.hWood, 'x', z1, -1, x0, x1);
    lining(m.hWall, m.hWood, 'z', inX1, -1, z0, DOOR_H[0]);
    lining(m.hWall, m.hWood, 'z', inX1, -1, DOOR_H[1], z1);
    lining(m.hWall, m.hWood, 'z', inX1, -1, DOOR_H[0], DOOR_H[1], DECK + DOOR_TOP, C, 0);
    for (const z of DOOR_H) b.add(m.hWood, boxB(inX1 - 0.08, inX1, F, DECK + DOOR_TOP + 0.08, z - 0.07, z + 0.07));
    b.add(m.hWood, boxB(inX1 - 0.08, inX1, DECK + DOOR_TOP, DECK + DOOR_TOP + 0.12, DOOR_H[0] - 0.07, DOOR_H[1] + 0.07));
    // arche vers l'aquarium
    b.add(m.hWood, boxB(KIT.x0 - 0.12, KIT.x0 + 0.12, F, C, z0, z0 + 0.1));
    b.add(m.hWood, boxB(KIT.x0 - 0.12, KIT.x0 + 0.12, F, C, z1 - 0.1, z1));
    b.add(m.hWood, boxB(KIT.x0 - 0.12, KIT.x0 + 0.12, C - 0.3, C, z0, z1));
    porthole(m.hGold, -5.0, F + 1.55, z1 - 0.03, Math.PI);
    porthole(m.hGold, -6.9, F + 1.55, z1 - 0.03, Math.PI);
    // tapis de couloir et applique
    const runner = new THREE.PlaneGeometry(3.4, 0.8);
    runner.rotateX(-Math.PI / 2);
    runner.translate(-5.9, F + 0.008, (z0 + z1) / 2);
    b.add(m.kRug, runner);
    b.add(m.hGold, boxB(-6.05, -5.95, F + 1.9, F + 2.2, z0 + 0.02, z0 + 0.06));
    b.add(m.bulb, new THREE.SphereGeometry(0.07, 10, 8).translate(-6.0, F + 2.1, z0 + 0.12));
  }

  /* ================= aquarium-salon ================= */
  const fish = { mesh: null, list: [] };
  const bubbles = { mesh: null, list: [] };
  {
    const x0 = inX0, x1 = KIT.x0 - T2, z0 = -inZ, z1 = inZ;
    floor(m.aFloor, x0, x1, z0, z1);
    floor(m.aPanel, x0, x1, z0, z1, C, true);
    // murs : lambris bleu nuit et enduit clair que la lumière de l'eau fait onduler
    lining(m.aWall, m.aPanel, 'x', z0, 1, x0, x1, F, C, 1.1);
    lining(m.aWall, m.aPanel, 'x', z1, -1, x0, x1, F, C, 1.1);
    lining(m.aWall, m.aPanel, 'z', x0, 1, z0, z1, F, C, 1.1);
    lining(m.aWall, m.aPanel, 'z', x1, -1, z0, HALL.z0 + T2, F, C, 1.1);
    porthole(m.aGold, -10.4, F + 1.7, z0 + 0.03, 0, 0.34);
    porthole(m.aGold, -9.0, F + 1.7, z1 - 0.03, Math.PI, 0.34);
    porthole(m.aGold, x0 + 0.03, F + 1.7, -1.6, Math.PI / 2, 0.34);
    // corniche dorée
    for (const [a, c2, ax] of [[z0, 1, 'x'], [z1, -1, 'x']]) b.add(m.aGold, boxB(x0, x1, C - 0.06, C - 0.02, a + c2 * 0.02 - 0.02, a + c2 * 0.02 + 0.02));

    // --- bassin circulaire ---
    const T = TANK;
    const gy0 = F + 0.45, gy1 = F + 2.35;
    b.add(m.aWood, cylY(T.r + 0.15, T.r + 0.2, F, gy0, T.x, T.z, 40));
    b.add(m.aGold, new THREE.TorusGeometry(T.r + 0.05, 0.045, 6, 40).rotateX(Math.PI / 2).translate(T.x, gy0, T.z));
    b.add(m.aGold, new THREE.TorusGeometry(T.r + 0.05, 0.045, 6, 40).rotateX(Math.PI / 2).translate(T.x, gy1, T.z));
    b.add(m.aWood, cylY(T.r + 0.2, T.r + 0.15, gy1, C, T.x, T.z, 40));
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.3;
      b.add(m.aGold, cylY(0.03, 0.03, gy0, gy1, T.x + Math.cos(a) * (T.r + 0.04), T.z + Math.sin(a) * (T.r + 0.04), 6));
    }
    // fond de sable, rochers, algues, coraux
    b.add(m.aSand, cylY(T.r - 0.02, T.r - 0.02, gy0, gy0 + 0.12, T.x, T.z, 36));
    const r = rng(73);
    for (let k = 0; k < 6; k++) {
      const a = r() * Math.PI * 2, d = 0.3 + r() * 0.7;
      const s = new THREE.IcosahedronGeometry(0.1 + r() * 0.14, 0);
      s.scale(1, 0.7, 1);
      s.translate(T.x + Math.cos(a) * d, gy0 + 0.14, T.z + Math.sin(a) * d);
      b.add(m.aRock, s);
    }
    for (let k = 0; k < 11; k++) {
      const a = r() * Math.PI * 2, d = 0.25 + r() * 0.8;
      const h = 0.5 + r() * 0.9;
      const w = new THREE.PlaneGeometry(0.09, h, 1, 6);
      const p = w.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const v = p.getY(i) / h + 0.5;
        p.setX(i, p.getX(i) * (1 - v * 0.6) + Math.sin(v * 5 + k) * 0.06 * v);
      }
      w.computeVertexNormals();
      w.rotateY(r() * Math.PI);
      w.translate(T.x + Math.cos(a) * d, gy0 + 0.12 + h / 2, T.z + Math.sin(a) * d);
      b.add(m.aWeed, w);
    }
    for (let k = 0; k < 4; k++) {
      const a = r() * Math.PI * 2, d = 0.5 + r() * 0.45;
      for (let j = 0; j < 4; j++) {
        const c = new THREE.ConeGeometry(0.04, 0.22 + r() * 0.12, 5);
        c.rotateZ((r() - 0.5) * 0.9);
        c.rotateY(r() * 6);
        c.translate(T.x + Math.cos(a) * d + (r() - 0.5) * 0.08, gy0 + 0.22, T.z + Math.sin(a) * d + (r() - 0.5) * 0.08);
        b.add(m.aCoral, c);
      }
    }
    // eau et verre : transparents, sans écriture de profondeur
    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(T.r - 0.01, T.r - 0.01, gy1 - gy0 - 0.12, 40, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x2f9ad0, transparent: true, opacity: 0.32, side: THREE.BackSide, depthWrite: false })
    );
    water.position.set(T.x, (gy0 + gy1 - 0.12) / 2, T.z);
    water.renderOrder = 2;
    group.add(water);
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(T.r, T.r, gy1 - gy0, 40, 1, true),
      new THREE.MeshStandardMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.16, roughness: 0.04, metalness: 0.1, depthWrite: false, emissive: 0x0b3550 })
    );
    glass.position.set(T.x, (gy0 + gy1) / 2, T.z);
    glass.renderOrder = 3;
    group.add(glass);
    const surf = new THREE.Mesh(
      new THREE.CircleGeometry(T.r - 0.01, 40).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x9fe3ff, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })
    );
    surf.position.set(T.x, gy1 - 0.12, T.z);
    surf.renderOrder = 2;
    group.add(surf);
    // lueur au plafond du bassin
    b.add(m.bulbBlue, new THREE.CircleGeometry(T.r - 0.1, 32).rotateX(Math.PI / 2).translate(T.x, C - 0.005, T.z));

    // --- poissons (instanciés : un seul draw call) ---
    const fg = [];
    const body = new THREE.SphereGeometry(0.1, 12, 8);
    body.scale(1.3, 0.75, 0.45);
    fg.push(body);
    const tail = new THREE.ConeGeometry(0.07, 0.12, 4);
    tail.rotateZ(Math.PI / 2);
    tail.scale(1, 1, 0.3);
    tail.translate(-0.17, 0, 0);
    fg.push(tail);
    const fin = new THREE.ConeGeometry(0.035, 0.08, 4);
    fin.scale(1.4, 1, 0.3);
    fin.translate(-0.01, 0.09, 0);
    fg.push(fin);
    const fishGeo = mergeGeometries(fg.map(prep));
    const fishMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const NF = 22;
    const fishMesh = new THREE.InstancedMesh(fishGeo, fishMat, NF);
    const palette = [0xff8a2a, 0xffd23f, 0x4fc3f7, 0xf06292, 0xffffff, 0x9ccc65, 0xff5a3c, 0x7e8cff];
    const col = new THREE.Color();
    for (let i = 0; i < NF; i++) {
      const big = i < 3;
      fish.list.push({
        rad: 0.3 + r() * (T.r - 0.48), y: gy0 + 0.35 + r() * 1.35, sp: (0.25 + r() * 0.45) * (r() > 0.3 ? 1 : -1),
        ph: r() * Math.PI * 2, bob: r() * 6, s: big ? 1.7 + r() * 0.4 : 0.7 + r() * 0.6,
      });
      fishMesh.setColorAt(i, col.set(palette[i % palette.length]).multiplyScalar(0.85));
    }
    fishMesh.frustumCulled = false;
    group.add(fishMesh);
    fish.mesh = fishMesh;
    // bulles
    const NB = 16;
    const bubMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.025, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0xe6f8ff, transparent: true, opacity: 0.7, depthWrite: false }), NB);
    for (let i = 0; i < NB; i++) {
      const a = r() * Math.PI * 2, d = r() * (T.r - 0.2);
      bubbles.list.push({ x: T.x + Math.cos(a) * d, z: T.z + Math.sin(a) * d, ph: r(), sp: 0.18 + r() * 0.2 });
    }
    bubMesh.frustumCulled = false;
    bubMesh.renderOrder = 4;
    group.add(bubMesh);
    bubbles.mesh = bubMesh;
    bubbles.y0 = gy0 + 0.15;
    bubbles.y1 = gy1 - 0.14;

    // --- banquette en arc autour du bassin ---
    const { r0, r1, a0, a1 } = BENCH;
    b.add(m.aWood, arcSlab(T.x, T.z, r0 + 0.05, r1 - 0.05, a0, a1, F, F + 0.12));
    b.add(m.aVelvet, arcSlab(T.x, T.z, r0, r1 - 0.1, a0, a1, F + 0.12, F + 0.46));
    b.add(m.aVelvet, arcSlab(T.x, T.z, r1 - 0.16, r1, a0, a1, F + 0.12, F + 1.0));
    b.add(m.aWood, arcSlab(T.x, T.z, r1 - 0.18, r1 + 0.02, a0 - 1, a1 + 1, F + 1.0, F + 1.06));
    // capitons : boutons dorés sur le dossier
    for (let k = 0; k <= 10; k++) {
      const a = (a0 + ((a1 - a0) * (k + 0.5)) / 11.5) * DEG;
      for (const y of [F + 0.65, F + 0.85]) {
        b.add(m.aGold, new THREE.SphereGeometry(0.018, 6, 4).translate(T.x + Math.cos(a) * (r1 - 0.17), y, T.z + Math.sin(a) * (r1 - 0.17)));
      }
    }
    // accoudoirs en bout de banquette
    for (const a of [a0, a1]) {
      b.add(m.aWood, arcSlab(T.x, T.z, r0, r1, a - 2.5, a, F, F + 0.62, 2));
    }

    // --- petit bar contre la poupe : comptoir, bouteilles de cola, tabourets ---
    b.add(m.aWood, boxB(x0, -12.05, F, F + 1.05, 0.95, z1));
    b.add(m.aGold, boxB(-12.08, -12.0, F + 1.05, F + 1.1, 0.95, z1));
    b.add(m.aWood, boxB(x0, -11.98, F + 1.1, F + 1.14, 0.93, z1));
    for (let k = 0; k < 7; k++) {
      const z = 1.1 + k * 0.24;
      b.add(m.aBottle, cylY(0.04, 0.04, F + 1.14, F + 1.36, -12.3, z, 8));
      b.add(m.aBottle, cylY(0.04, 0.015, F + 1.36, F + 1.44, -12.3, z, 8));
    }
    for (const s of BAR_STOOLS) {
      b.add(m.aGold, cylY(0.03, 0.03, F, F + 0.7, s.x, s.z, 6));
      b.add(m.aGold, cylY(0.16, 0.16, F, F + 0.02, s.x, s.z, 12));
      b.add(m.aVelvet, cylY(0.17, 0.17, F + 0.7, F + 0.78, s.x, s.z, 14));
    }
    // lampes de plafond
    for (const [x, z] of [[-8.8, 2.0], [-12.0, -2.2], [-8.8, -2.2]]) {
      b.add(m.aGold, cylY(0.14, 0.1, C - 0.08, C, x, z, 12));
      b.add(m.bulbBlue, new THREE.CircleGeometry(0.1, 12).rotateX(Math.PI / 2).translate(x, C - 0.085, z));
    }
  }

  b.build(group);

  const dummy = new THREE.Object3D();
  const tick = (t) => {
    INTERIOR_U.uTime.value = t;
    const T = TANK;
    for (let i = 0; i < fish.list.length; i++) {
      const f = fish.list[i];
      const a = f.ph + t * f.sp / Math.max(0.3, f.rad);
      const dir = Math.sign(f.sp);
      dummy.position.set(T.x + Math.cos(a) * f.rad, f.y + Math.sin(t * 0.7 + f.bob) * 0.08, T.z + Math.sin(a) * f.rad);
      // cap tangent au cercle, petit frétillement
      const vx = -Math.sin(a) * dir, vz = Math.cos(a) * dir;
      dummy.rotation.set(0, Math.atan2(-vz, vx) + Math.sin(t * 9 + f.bob) * 0.12, 0);
      dummy.scale.setScalar(f.s);
      dummy.updateMatrix();
      fish.mesh.setMatrixAt(i, dummy.matrix);
    }
    fish.mesh.instanceMatrix.needsUpdate = true;
    const span = bubbles.y1 - bubbles.y0;
    for (let i = 0; i < bubbles.list.length; i++) {
      const bu = bubbles.list[i];
      const u = (bu.ph + t * bu.sp) % 1;
      dummy.position.set(bu.x + Math.sin(t * 3 + i) * 0.02, bubbles.y0 + u * span, bu.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(0.6 + u * 0.8);
      dummy.updateMatrix();
      bubbles.mesh.setMatrixAt(i, dummy.matrix);
    }
    bubbles.mesh.instanceMatrix.needsUpdate = true;
  };
  tick(0);
  return { group, tick };
}

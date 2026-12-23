import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanvas, canvasTexture } from '../gfx.js';

/*
 * Le Thousand Sunny, version stylisée, entièrement procédurale.
 * Repère local : la proue pointe vers +X, le pont est à y = DECK, la ligne
 * de flottaison à y = 0. Les géométries de même matériau sont fusionnées
 * pour garder le navire sous la trentaine de draw calls.
 */

const L = 24;          // longueur de coque
const B = 8.4;         // largeur maximale
const DECK = 3.1;      // hauteur du pont au-dessus de l'eau
const KEEL = -1.5;     // quille

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Demi-largeur de la coque à l'abscisse t (0 = poupe, 1 = proue). */
function halfBeam(t) {
  if (t < 0.34) return (B / 2) * (0.8 + 0.2 * Math.sin((t / 0.34) * Math.PI / 2));
  return (B / 2) * Math.pow(Math.cos(((t - 0.34) / 0.66) * Math.PI / 2), 0.62) + 0.05;
}
const sheer = (t) => DECK + 1.1 * smooth(0.72, 1, t) + 0.9 * smooth(0.22, 0, t);
const keelAt = (t) => KEEL + 1.2 * smooth(0.7, 1, t) + 0.5 * smooth(0.15, 0, t);

/* ---------------- pont : marche, collisions, points remarquables ---------------- */
const LADDER_X = 1.0;
const MAST_X = -0.6;
const LION_TOP = DECK + 1.1 + 1.3 + 1.2 * 1.7;   // sheer(1) + décalage + rayon du lion mis à l'échelle

/** Repère local du navire. Vrai si le point (lx, lz) du pont n'est pas praticable. */
function deckBlocked(lx, lz) {
  const R = 0.38;
  if (lx < -L / 2 + 1.0 || lx > L / 2 - 1.2) return true;
  const t = (lx + L / 2) / L;
  if (Math.abs(lz) > halfBeam(t) * 0.93 - 0.5) return true;
  // cabines arrière et avant
  if (lx > -L / 2 + 1.3 - R && lx < -L / 2 + 7.5 + R && Math.abs(lz) < 3.1 + R) return true;
  if (lx > L / 2 - 7.5 - R && lx < L / 2 - 4.9 + R && Math.abs(lz) < 2.1 + R) return true;
  // grand mât
  const dx = lx - MAST_X;
  if (dx * dx + lz * lz < (0.3 + R) ** 2) return true;
  return false;
}

const DECK_API = {
  height: DECK,
  blocked: deckBlocked,
  /** arrivée en haut de l'échelle */
  spawn: { x: LADDER_X + 0.6, z: -2.4 },
  /** haut de l'échelle, côté extérieur puis plat-bord */
  ladderFoot: (out) => out.set(LADDER_X, 0.9, -halfBeam((LADDER_X + L / 2) / L) - 0.9),
  ladderTop: (out) => out.set(LADDER_X, DECK + 1.6, -halfBeam((LADDER_X + L / 2) / L) + 0.25),
  /** point d'amarrage de la barque, le long du flanc bâbord */
  dock: (out) => out.set(LADDER_X - 0.6, 0, -halfBeam((LADDER_X + L / 2) / L) - 1.55),
  /** vue « visite guidée » à bord : près de la proue, tournée vers la pelouse, le mât et la voile */
  view: { pos: [L / 2 - 2.2, DECK + 2.9, 2.9], look: [-4, DECK + 5.0, -0.5] },
  /** assis sur la tête du lion, comme Luffy */
  // regard vers l'avant, un peu sur tribord (+Z) : le large plutôt que la côte
  perch: { pos: [L / 2 + 0.7, LION_TOP + 0.95, 0], look: [L / 2 + 40, LION_TOP - 3, 28] },
  /** au pied du lion quand on en redescend */
  perchExit: { x: L / 2 - 2.4, z: 0 },
};

/* ---------------- textures ---------------- */
function hullTexture() {
  const c = makeCanvas(1024, 256);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#c58a46');
  g.addColorStop(0.62, '#a96a31');
  g.addColorStop(0.63, '#3d2a1c');
  g.addColorStop(1, '#2a1d14');
  x.fillStyle = g;
  x.fillRect(0, 0, 1024, 256);
  // bordages
  for (let y = 10; y < 158; y += 13) {
    x.fillStyle = 'rgba(60,32,12,0.38)';
    x.fillRect(0, y, 1024, 1.6);
    x.fillStyle = 'rgba(255,220,170,0.08)';
    x.fillRect(0, y + 2, 1024, 1);
    for (let k = 0; k < 7; k++) {
      const jx = ((y * 37 + k * 173) % 1024);
      x.fillStyle = 'rgba(60,32,12,0.3)';
      x.fillRect(jx, y - 11, 1.4, 11);
    }
  }
  // liseré crème sous le plat-bord
  x.fillStyle = '#efe2c2';
  x.fillRect(0, 0, 1024, 7);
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

/* ---------------- coque ---------------- */
function hullGeometry() {
  const NS = 40;      // sections
  const NM = 9;       // points par demi-section
  const pos = [];
  const uv = [];
  const idx = [];
  const cols = NM * 2 + 1;
  for (let i = 0; i <= NS; i++) {
    const t = i / NS;
    const xP = -L / 2 + t * L;
    const b = halfBeam(t);
    const top = sheer(t);
    const bot = keelAt(t);
    for (let j = 0; j < cols; j++) {
      // j = 0 : plat-bord tribord, j = NM : quille, j = 2NM : plat-bord bâbord
      const side = j < NM ? 1 : -1;
      const f = j <= NM ? j / NM : (2 * NM - j) / NM;   // 0 au plat-bord, 1 à la quille
      const phi = f * Math.PI / 2;
      const z = side * b * Math.pow(Math.cos(phi), 0.55);
      const y = top - (top - bot) * Math.pow(Math.sin(phi), 1.6);
      pos.push(xP, y, j === NM ? 0 : z);
      uv.push(t * 3, 1 - f * 0.95);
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
  pos.push(-L / 2, (sheer(0) + keelAt(0)) / 2, 0);
  uv.push(0, 0.5);
  for (let j = 0; j < cols - 1; j++) idx.push(center, j + 1, j);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function deckGeometry() {
  const shape = new THREE.Shape();
  const N = 32;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const p = [-L / 2 + t * L * 0.985, halfBeam(t) * 0.93];
    if (i === 0) shape.moveTo(p[0], p[1]); else shape.lineTo(p[0], p[1]);
  }
  for (let i = N; i >= 0; i--) {
    const t = i / N;
    shape.lineTo(-L / 2 + t * L * 0.985, -halfBeam(t) * 0.93);
  }
  const g = new THREE.ShapeGeometry(shape, 2);
  g.rotateX(-Math.PI / 2);
  g.translate(0, DECK - 0.05, 0);
  return g;
}

function railGeometry() {
  const geos = [];
  for (const side of [1, -1]) {
    const pts = [];
    for (let i = 0; i <= 30; i++) {
      const t = i / 30;
      pts.push(new THREE.Vector3(-L / 2 + t * L, sheer(t) + 0.05, side * halfBeam(t)));
    }
    geos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.13, 6, false));
  }
  return mergeGeometries(geos);
}

/* ---------------- figure de proue : le lion-soleil ---------------- */
function buildLion(mats) {
  const g = new THREE.Group();
  const face = new THREE.Mesh(new THREE.SphereGeometry(1.2, 28, 20), mats.lionFace);
  face.scale.set(0.8, 1, 1);
  g.add(face);

  const petalsA = [];
  const petalsB = [];
  const N = 18;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    const p = new THREE.ConeGeometry(0.42, 1.25, 8);
    p.translate(0, 1.55, 0);
    p.rotateX(0); // pétale dans le plan YZ (face vers +X)
    const m = new THREE.Matrix4().makeRotationX(a);
    p.applyMatrix4(m);
    p.translate(-0.25, 0, 0);
    (k % 2 ? petalsA : petalsB).push(p);
  }
  g.add(new THREE.Mesh(mergeGeometries(petalsA), mats.mane));
  g.add(new THREE.Mesh(mergeGeometries(petalsB), mats.maneLight));

  // yeux, museau, sourire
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
  g.add(new THREE.Mesh(mergeGeometries(darks), mats.dark));
  const snout = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), mats.lionNose);
  snout.scale.set(0.8, 0.7, 1.15);
  snout.position.set(1.0, 0.0, 0);
  g.add(snout);
  return g;
}

/* ---------------- navire complet ---------------- */
export function buildSunny() {
  const mats = {
    hull: new THREE.MeshStandardMaterial({ map: hullTexture(), roughness: 0.7, metalness: 0.02 }),
    lawn: new THREE.MeshStandardMaterial({ map: lawnTexture(), roughness: 0.95 }),
    cream: new THREE.MeshStandardMaterial({ color: 0xf1e6cc, roughness: 0.55 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x7a4a24, roughness: 0.75 }),
    darkWood: new THREE.MeshStandardMaterial({ color: 0x4a2c17, roughness: 0.8 }),
    lionFace: new THREE.MeshStandardMaterial({ color: 0xf7c62f, roughness: 0.45 }),
    lionNose: new THREE.MeshStandardMaterial({ color: 0xffd65a, roughness: 0.45 }),
    mane: new THREE.MeshStandardMaterial({ color: 0xe5702a, roughness: 0.5 }),
    maneLight: new THREE.MeshStandardMaterial({ color: 0xf2a335, roughness: 0.5 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1a1210, roughness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x2e5b6f, roughness: 0.15, metalness: 0.3, emissive: 0x0c1c22 }),
    sail: new THREE.MeshStandardMaterial({ map: sailTexture(), roughness: 0.9, side: THREE.DoubleSide }),
    flag: new THREE.MeshStandardMaterial({ map: flagTexture(), roughness: 0.9, side: THREE.DoubleSide }),
  };

  const ship = new THREE.Group();
  const hull = new THREE.Mesh(hullGeometry(), mats.hull);
  ship.add(hull);
  ship.add(new THREE.Mesh(deckGeometry(), mats.lawn));
  ship.add(new THREE.Mesh(railGeometry(), mats.cream));

  // lion de proue
  const lion = buildLion(mats);
  lion.scale.setScalar(1.7);   // la tête de lion du Sunny est presque aussi haute que la coque
  lion.position.set(L / 2 + 0.9, sheer(1) + 1.3, 0);
  ship.add(lion);

  // cabines arrière (deux niveaux) et cabine avant
  const cabins = [];
  const c1 = new THREE.BoxGeometry(6.2, 2.4, 6.2); c1.translate(-L / 2 + 4.4, DECK + 1.2, 0); cabins.push(c1);
  const c2 = new THREE.BoxGeometry(4.2, 1.9, 4.8); c2.translate(-L / 2 + 4.0, DECK + 3.35, 0); cabins.push(c2);
  const c3 = new THREE.BoxGeometry(2.6, 1.6, 4.2); c3.translate(L / 2 - 6.2, DECK + 0.8, 0); cabins.push(c3);
  ship.add(new THREE.Mesh(mergeGeometries(cabins), mats.cream));
  const roofs = [];
  const r1 = new THREE.BoxGeometry(6.6, 0.22, 6.6); r1.translate(-L / 2 + 4.4, DECK + 2.5, 0); roofs.push(r1);
  const r2 = new THREE.BoxGeometry(4.6, 0.22, 5.2); r2.translate(-L / 2 + 4.0, DECK + 4.4, 0); roofs.push(r2);
  const r3 = new THREE.BoxGeometry(2.9, 0.2, 4.5); r3.translate(L / 2 - 6.2, DECK + 1.7, 0); roofs.push(r3);
  ship.add(new THREE.Mesh(mergeGeometries(roofs), mats.wood));
  // hublots
  const ports = [];
  for (const z of [-3.12, 3.12]) {
    for (const xx of [-L / 2 + 2.6, -L / 2 + 4.4, -L / 2 + 6.2]) {
      const w = new THREE.CylinderGeometry(0.36, 0.36, 0.06, 18);
      w.rotateX(Math.PI / 2);
      w.translate(xx, DECK + 1.3, z);
      ports.push(w);
    }
  }
  for (const xx of [-L / 2 + 0.25]) {
    for (const z of [-1.6, 0, 1.6]) {
      const w = new THREE.CylinderGeometry(0.42, 0.42, 0.06, 18);
      w.rotateZ(Math.PI / 2);
      w.translate(xx, DECK + 0.4, z);
      ports.push(w);
    }
  }
  ship.add(new THREE.Mesh(mergeGeometries(ports), mats.glass));

  // grand mât, vergues, nid-de-pie rond
  const mastX = -0.6;
  const spars = [];
  const mast = new THREE.CylinderGeometry(0.2, 0.3, 17, 10); mast.translate(mastX, DECK + 8.5, 0); spars.push(mast);
  const yardTop = new THREE.CylinderGeometry(0.12, 0.12, 10.4, 8); yardTop.rotateX(Math.PI / 2); yardTop.translate(mastX + 0.25, DECK + 12.2, 0); spars.push(yardTop);
  const yardBot = new THREE.CylinderGeometry(0.12, 0.12, 9.6, 8); yardBot.rotateX(Math.PI / 2); yardBot.translate(mastX + 0.25, DECK + 4.6, 0); spars.push(yardBot);
  const pole = new THREE.CylinderGeometry(0.07, 0.07, 2.6, 6); pole.translate(mastX, DECK + 18.6, 0); spars.push(pole);
  ship.add(new THREE.Mesh(mergeGeometries(spars), mats.darkWood));

  const nestGeo = [];
  const nest = new THREE.CylinderGeometry(1.45, 1.25, 1.7, 20); nest.translate(mastX, DECK + 14.2, 0); nestGeo.push(nest);
  ship.add(new THREE.Mesh(mergeGeometries(nestGeo), mats.cream));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.45, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), mats.wood);
  dome.position.set(mastX, DECK + 15.05, 0);
  ship.add(dome);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1.47, 1.47, 0.42, 20, 1, true), mats.glass);
  band.position.set(mastX, DECK + 14.45, 0);
  ship.add(band);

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
  sail.position.set(mastX + 0.45, DECK + 8.4, 0);
  ship.add(sail);

  // pavillon noir en tête de mât (ondule dans tick)
  const flagGeo = new THREE.PlaneGeometry(2.4, 1.6, 10, 4);
  flagGeo.translate(1.2, 0, 0);   // vent arrière : le pavillon flotte vers la proue, comme la voile
  const flagBase = Float32Array.from(flagGeo.attributes.position.array);
  const flag = new THREE.Mesh(flagGeo, mats.flag);
  flag.position.set(mastX, DECK + 19.0, 0);
  ship.add(flag);

  // échelle de corde sur le flanc bâbord (-Z, tourné vers la plage) : on y monte depuis la barque
  const hbL = halfBeam((LADDER_X + L / 2) / L);
  const ladder = [];
  for (let y = 0.25; y < DECK + 0.2; y += 0.36) {
    const rung = new THREE.CylinderGeometry(0.035, 0.035, 0.8, 6);
    rung.rotateZ(Math.PI / 2);
    rung.translate(LADDER_X, y, -hbL - 0.14);
    ladder.push(rung);
  }
  for (const dx of [-0.4, 0.4]) {
    const rope = new THREE.CylinderGeometry(0.03, 0.03, DECK + 0.6, 5);
    rope.translate(LADDER_X + dx, (DECK + 0.6) / 2, -hbL - 0.14);
    ladder.push(rope);
  }
  ship.add(new THREE.Mesh(mergeGeometries(ladder), mats.darkWood));

  ship.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });

  const tick = (t) => {
    const p = flagGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const bx = flagBase[i * 3];
      const k = bx / 2.4;
      p.setZ(i, Math.sin(t * 4.2 + bx * 2.2) * 0.22 * k);
    }
    p.needsUpdate = true;
  };

  // cible de clic pour s'asseoir sur le lion (la face, pas la crinière)
  const lionHit = lion.children[0];

  return { group: ship, hit: hull, lionHit, tick, length: L, deck: DECK_API };
}

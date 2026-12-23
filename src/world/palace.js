import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanvas, canvasTexture, MAT, rng, makeWallTextTexture, makeTextPlane, makeGlowTexture, WALL_PALETTE } from '../gfx.js';

/*
 * Intérieur du palais d'Alubarna : la salle du trône. Une nef de grès entre
 * deux rangées de colonnes à chapiteaux turquoise et or, des moucharabiehs qui
 * laissent entrer le soleil du désert, un tapis rouge jusqu'au trône des
 * Nefertari, et dans le bas-côté, le Ponéglyphe du tombeau royal.
 */

const L = 40;          // longueur de la nef (axe z)
const W = 20;          // largeur intérieure (axe x)
const H = 10;          // hauteur sous plafond
const COL_X = 5;       // rangées de colonnes
const COL_H = 6.4;
const DAIS_Z = -13;    // première marche du trône
const DOOR_Z = L / 2 - 0.05;
const PONE = { x: -7.4, z: -1.5, s: 1.5 };

const SAND = '#d9c09a';

/* ---------------- textures ---------------- */

function floorTexture() {
  const S = 512;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  x.fillStyle = '#cdb08a';
  x.fillRect(0, 0, S, S);
  const n = 4, t = S / n;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const cx = i * t + t / 2, cy = j * t + t / 2;
      x.fillStyle = (i + j) % 2 ? '#d8bd95' : '#c9a982';
      x.fillRect(i * t + 2, j * t + 2, t - 4, t - 4);
      // étoile à huit branches turquoise et terre cuite
      x.save();
      x.translate(cx, cy);
      for (const [r, col] of [[t * 0.36, '#2f7f7a'], [t * 0.24, '#b5562f'], [t * 0.1, '#e7c77b']]) {
        x.fillStyle = col;
        x.beginPath();
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const rr = k % 2 ? r * 0.62 : r;
          x.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        x.closePath();
        x.fill();
      }
      x.restore();
    }
  }
  const r = rng(4);
  for (let i = 0; i < 6000; i++) {
    x.fillStyle = `rgba(${r() > 0.5 ? '255,245,225' : '60,40,20'},${r() * 0.07})`;
    x.fillRect(r() * S, r() * S, 2, 2);
  }
  return canvasTexture(c, { repeat: [W / 4, L / 4] });
}

function plasterTexture(seed, repeat) {
  const S = 256;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  x.fillStyle = SAND;
  x.fillRect(0, 0, S, S);
  const r = rng(seed);
  for (let i = 0; i < 5000; i++) {
    x.fillStyle = `rgba(${r() > 0.5 ? '255,240,215' : '120,85,45'},${r() * 0.06})`;
    const s = 1 + r() * 3;
    x.fillRect(r() * S, r() * S, s, s);
  }
  return canvasTexture(c, { repeat });
}

/** frise géométrique turquoise, terre cuite et or */
function friezeTexture() {
  const c = makeCanvas(512, 64);
  const x = c.getContext('2d');
  x.fillStyle = '#2f7f7a';
  x.fillRect(0, 0, 512, 64);
  x.fillStyle = '#d6b25e';
  x.fillRect(0, 0, 512, 6);
  x.fillRect(0, 58, 512, 6);
  for (let i = 0; i < 8; i++) {
    const cx = i * 64 + 32;
    x.fillStyle = '#e8cf8a';
    x.beginPath();
    x.moveTo(cx, 12); x.lineTo(cx + 20, 32); x.lineTo(cx, 52); x.lineTo(cx - 20, 32);
    x.closePath();
    x.fill();
    x.fillStyle = '#b5562f';
    x.beginPath();
    x.arc(cx, 32, 7, 0, Math.PI * 2);
    x.fill();
  }
  return canvasTexture(c, { repeat: [L / 8, 1] });
}

/** plafond à caissons */
function ceilingTexture() {
  const S = 256;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  x.fillStyle = '#8a6a44';
  x.fillRect(0, 0, S, S);
  x.fillStyle = '#245f5c';
  x.fillRect(18, 18, S - 36, S - 36);
  x.fillStyle = '#c9a25a';
  x.fillRect(34, 34, S - 68, S - 68);
  x.fillStyle = '#1d4c4a';
  x.fillRect(42, 42, S - 84, S - 84);
  x.fillStyle = '#d6b25e';
  x.beginPath();
  x.arc(S / 2, S / 2, 22, 0, Math.PI * 2);
  x.fill();
  return canvasTexture(c, { repeat: [W / 4, L / 4] });
}

/** moucharabieh : ciel aveuglant vu à travers un treillis étoilé */
function latticeTexture() {
  const Wp = 128, Hp = 256;
  const c = makeCanvas(Wp, Hp);
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, Hp);
  g.addColorStop(0, '#fff6dc');
  g.addColorStop(1, '#ffd79a');
  x.fillStyle = g;
  x.fillRect(0, 0, Wp, Hp);
  x.strokeStyle = '#3a2614';
  x.lineWidth = 5;
  const s = 32;
  for (let j = -1; j <= Hp / s; j++) {
    for (let i = -1; i <= Wp / s; i++) {
      const cx = i * s + s / 2, cy = j * s + s / 2;
      x.beginPath();
      for (let k = 0; k <= 8; k++) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        const rr = k % 2 ? s * 0.28 : s * 0.5;
        x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      x.stroke();
    }
  }
  return canvasTexture(c);
}

/** étendard rouge et or : soleil levant sur les dunes (motif original) */
function bannerTexture() {
  const Wp = 256, Hp = 640;
  const c = makeCanvas(Wp, Hp);
  const x = c.getContext('2d');
  x.fillStyle = '#8f1d1d';
  x.fillRect(0, 0, Wp, Hp);
  x.strokeStyle = '#d9b45a';
  x.lineWidth = 10;
  x.strokeRect(14, 14, Wp - 28, Hp - 60);
  // pointe basse
  x.fillStyle = '#8f1d1d';
  x.clearRect(0, Hp - 50, Wp, 50);
  x.beginPath();
  x.moveTo(0, Hp - 50); x.lineTo(Wp / 2, Hp); x.lineTo(Wp, Hp - 50);
  x.fill();
  // soleil
  x.fillStyle = '#e8c56a';
  x.beginPath();
  x.arc(Wp / 2, 250, 58, 0, Math.PI * 2);
  x.fill();
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    x.beginPath();
    x.moveTo(Wp / 2 + Math.cos(a - 0.07) * 66, 250 + Math.sin(a - 0.07) * 66);
    x.lineTo(Wp / 2 + Math.cos(a) * 100, 250 + Math.sin(a) * 100);
    x.lineTo(Wp / 2 + Math.cos(a + 0.07) * 66, 250 + Math.sin(a + 0.07) * 66);
    x.fill();
  }
  // dunes
  for (const [y, col] of [[400, '#d9b45a'], [440, '#b8923f']]) {
    x.fillStyle = col;
    x.beginPath();
    x.moveTo(24, y + 40);
    x.quadraticCurveTo(Wp * 0.3, y - 30, Wp * 0.55, y + 10);
    x.quadraticCurveTo(Wp * 0.78, y + 40, Wp - 24, y);
    x.lineTo(Wp - 24, y + 50); x.lineTo(24, y + 50);
    x.fill();
  }
  return canvasTexture(c);
}

function carpetTexture() {
  const c = makeCanvas(128, 512);
  const x = c.getContext('2d');
  x.fillStyle = '#7d1518';
  x.fillRect(0, 0, 128, 512);
  x.fillStyle = '#d2a64e';
  x.fillRect(6, 0, 8, 512);
  x.fillRect(114, 0, 8, 512);
  x.fillStyle = '#2f6f6a';
  x.fillRect(18, 0, 4, 512);
  x.fillRect(106, 0, 4, 512);
  for (let y = 32; y < 512; y += 64) {
    x.fillStyle = '#b8873a';
    x.beginPath();
    x.moveTo(64, y - 18); x.lineTo(82, y); x.lineTo(64, y + 18); x.lineTo(46, y);
    x.closePath();
    x.fill();
  }
  return canvasTexture(c, { repeat: [1, 6] });
}

/** écriture inconnue gravée dans la pierre noire (glyphes inventés) */
function glyphTexture() {
  const S = 512;
  const c = makeCanvas(S, S);
  const x = c.getContext('2d');
  x.fillStyle = '#1b2226';
  x.fillRect(0, 0, S, S);
  const r = rng(91);
  x.strokeStyle = 'rgba(150, 175, 170, 0.55)';
  x.lineWidth = 3;
  x.lineCap = 'round';
  const cell = 34;
  for (let j = 1; j < S / cell - 1; j++) {
    for (let i = 1; i < S / cell - 1; i++) {
      const cx = i * cell + cell / 2, cy = j * cell + cell / 2;
      const kind = Math.floor(r() * 5);
      x.beginPath();
      if (kind === 0) { x.arc(cx, cy, 9, r() * 3, r() * 3 + 4); }
      else if (kind === 1) { x.moveTo(cx - 9, cy - 9); x.lineTo(cx + 9, cy + 9); x.moveTo(cx - 9, cy + 6); x.lineTo(cx + 2, cy + 6); }
      else if (kind === 2) { x.rect(cx - 7, cy - 9, 14, 18); x.moveTo(cx, cy - 9); x.lineTo(cx, cy + 9); }
      else if (kind === 3) { x.moveTo(cx - 10, cy); x.quadraticCurveTo(cx, cy - 14, cx + 10, cy); x.moveTo(cx, cy); x.lineTo(cx, cy + 10); }
      else { x.arc(cx, cy, 4, 0, 6.3); x.moveTo(cx - 10, cy - 10); x.lineTo(cx + 10, cy - 10); }
      x.stroke();
    }
  }
  return canvasTexture(c);
}

/* ---------------- construction ---------------- */

export function createPalace(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1e150d);
  scene.fog = new THREE.Fog(0x3a2a1a, 30, 80);

  // reflets : une petite scène chaude et lumineuse
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x6a4c2c);
  const sunBall = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), new THREE.MeshBasicMaterial({ color: 0xfff0d0 }));
  sunBall.position.set(4, 5, 0);
  sunBall.scale.setScalar(2.5);
  envScene.add(sunBall);
  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.8;
  pmrem.dispose();

  const glowTex = makeGlowTexture();
  const interactives = [];
  const circles = [];

  const stone = new THREE.MeshStandardMaterial({ map: plasterTexture(3, [1, 3]), color: 0xfff4e4, roughness: 0.75 });
  const stoneDark = new THREE.MeshStandardMaterial({ color: 0xb8976c, roughness: 0.7 });
  const teal = new THREE.MeshStandardMaterial({ color: 0x2f7f7a, roughness: 0.45, metalness: 0.1 });

  // sol de mosaïque, poli
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.32, envMapIntensity: 0.9 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // murs (sans ombre portée : le soleil « traverse » les moucharabiehs)
  const wallMat = new THREE.MeshStandardMaterial({ map: plasterTexture(7, [L / 6, H / 6]), roughness: 0.85 });
  const endMat = new THREE.MeshStandardMaterial({ map: plasterTexture(8, [W / 6, H / 6]), roughness: 0.85 });
  for (const sx of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(L, H), wallMat);
    w.position.set(sx * W / 2, H / 2, 0);
    w.rotation.y = -sx * Math.PI / 2;
    w.receiveShadow = true;
    scene.add(w);
  }
  for (const sz of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(W, H), endMat);
    w.position.set(0, H / 2, sz * L / 2);
    w.rotation.y = sz > 0 ? Math.PI : 0;
    w.receiveShadow = true;
    scene.add(w);
  }
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshStandardMaterial({ map: ceilingTexture(), roughness: 0.6, metalness: 0.15 }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = H;
  scene.add(ceil);

  // frise haute et lambris bas
  const friezeTex = friezeTexture();
  const friezeMat = new THREE.MeshStandardMaterial({ map: friezeTex, roughness: 0.5, metalness: 0.15 });
  for (const sx of [-1, 1]) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(L, 0.8), friezeMat);
    f.position.set(sx * (W / 2 - 0.02), H - 1.0, 0);
    f.rotation.y = -sx * Math.PI / 2;
    scene.add(f);
  }
  {
    const parts = [];
    for (const sx of [-1, 1]) {
      const b = new THREE.BoxGeometry(0.12, 1.1, L);
      b.translate(sx * (W / 2 - 0.06), 0.55, 0);
      parts.push(b);
    }
    for (const sz of [-1, 1]) {
      const b = new THREE.BoxGeometry(W, 1.1, 0.12);
      b.translate(0, 0.55, sz * (L / 2 - 0.06));
      parts.push(b);
    }
    scene.add(new THREE.Mesh(mergeGeometries(parts), stoneDark));
  }

  // colonnades et arcs
  {
    const shafts = [], gold = [], tealParts = [];
    const zs = [];
    for (let z = -L / 2 + 6; z <= L / 2 - 4; z += 4) zs.push(z);
    for (const sx of [-1, 1]) {
      for (const z of zs) {
        const x = sx * COL_X;
        const shaft = new THREE.CylinderGeometry(0.42, 0.5, COL_H, 20);
        shaft.translate(x, COL_H / 2 + 0.4, z);
        shafts.push(shaft);
        const base = new THREE.BoxGeometry(1.25, 0.4, 1.25);
        base.translate(x, 0.2, z);
        shafts.push(base);
        const cap = new THREE.CylinderGeometry(0.85, 0.45, 0.7, 20);
        cap.translate(x, COL_H + 0.75, z);
        tealParts.push(cap);
        const abacus = new THREE.BoxGeometry(1.5, 0.22, 1.5);
        abacus.translate(x, COL_H + 1.2, z);
        gold.push(abacus);
        for (const yy of [1.4, COL_H - 0.2]) {
          const ring = new THREE.TorusGeometry(0.47, 0.06, 6, 20);
          ring.rotateX(Math.PI / 2);
          ring.translate(x, yy, z);
          gold.push(ring);
        }
        circles.push({ x, z, r: 0.65 });
      }
      // arcs outrepassés entre les colonnes
      for (let k = 0; k < zs.length - 1; k++) {
        const arch = new THREE.TorusGeometry(2, 0.26, 8, 28, Math.PI);
        arch.rotateY(Math.PI / 2);
        arch.translate(sx * COL_X, COL_H + 1.3, (zs[k] + zs[k + 1]) / 2);
        shafts.push(arch);
      }
      // architrave au-dessus des arcs
      const beam = new THREE.BoxGeometry(0.7, 0.7, zs[zs.length - 1] - zs[0] + 1.6);
      beam.translate(sx * COL_X, COL_H + 3.65, (zs[0] + zs[zs.length - 1]) / 2);
      shafts.push(beam);
      const band = new THREE.BoxGeometry(0.74, 0.16, zs[zs.length - 1] - zs[0] + 1.64);
      band.translate(sx * COL_X, COL_H + 3.25, (zs[0] + zs[zs.length - 1]) / 2);
      gold.push(band);
    }
    const colMesh = new THREE.Mesh(mergeGeometries(shafts), new THREE.MeshStandardMaterial({ map: plasterTexture(5, [1, 2]), color: 0xfff6ea, roughness: 0.55 }));
    colMesh.castShadow = true;
    colMesh.receiveShadow = true;
    const goldMesh = new THREE.Mesh(mergeGeometries(gold), MAT.gold);
    goldMesh.castShadow = true;
    const tealMesh = new THREE.Mesh(mergeGeometries(tealParts), teal);
    tealMesh.castShadow = true;
    scene.add(colMesh, goldMesh, tealMesh);
  }

  // moucharabiehs (fenêtres en arc) et rais de soleil
  const latTex = latticeTexture();
  const winMat = new THREE.MeshBasicMaterial({ map: latTex, toneMapped: false });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.6 });
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffe2a8, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const patchMat = new THREE.MeshBasicMaterial({ map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false });
  const winZ = [-10, -2, 6, 14];
  const winShape = new THREE.Shape();
  winShape.moveTo(-1.1, 0); winShape.lineTo(1.1, 0); winShape.lineTo(1.1, 3.6);
  winShape.absarc(0, 3.6, 1.1, 0, Math.PI, false);
  winShape.lineTo(-1.1, 0);
  const winGeo = new THREE.ShapeGeometry(winShape, 16);
  // UV de la forme → 0..1
  {
    const p = winGeo.attributes.position, uv = winGeo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 1.1) / 2.2, p.getY(i) / 4.7);
  }
  for (const sx of [-1, 1]) {
    for (const z of winZ) {
      const w = new THREE.Mesh(winGeo, winMat);
      w.position.set(sx * (W / 2 - 0.03), 2.6, z);
      w.rotation.y = -sx * Math.PI / 2;
      scene.add(w);
      const fr = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.09, 6, 20, Math.PI), frameMat);
      fr.position.set(sx * (W / 2 - 0.05), 6.2, z);
      fr.rotation.y = Math.PI / 2;
      scene.add(fr);
      if (sx > 0) {
        // le soleil entre par le côté est : un rai oblique jusqu'au sol de la nef
        const top = new THREE.Vector3(W / 2 - 0.1, 5.2, z);
        const bot = new THREE.Vector3(W / 2 - 6.8, 0.02, z + 0.6);
        const len = top.distanceTo(bot);
        const ray = new THREE.Mesh(new THREE.BoxGeometry(1.9, len, 2.0), beamMat);
        ray.position.copy(top).lerp(bot, 0.5);
        ray.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(bot).normalize());
        scene.add(ray);
        const patch = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 4.4), patchMat);
        patch.rotation.x = -Math.PI / 2;
        patch.position.set(bot.x, 0.02, bot.z);
        scene.add(patch);
      }
    }
  }

  // grande baie derrière le trône : le ciel blanc du désert
  {
    const s = new THREE.Shape();
    s.moveTo(-2.6, 0); s.lineTo(2.6, 0); s.lineTo(2.6, 4.6);
    s.absarc(0, 4.6, 2.6, 0, Math.PI, false);
    s.lineTo(-2.6, 0);
    const g = new THREE.ShapeGeometry(s, 20);
    const c = makeCanvas(64, 256);
    const x = c.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#9fc6e6'); gr.addColorStop(0.6, '#f6e6c8'); gr.addColorStop(1, '#e8c58c');
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 256);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 2.6) / 5.2, p.getY(i) / 7.2);
    const bay = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: canvasTexture(c), toneMapped: false }));
    bay.position.set(0, 1.6, -L / 2 + 0.03);
    scene.add(bay);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(2.75, 0.18, 8, 28, Math.PI), MAT.gold);
    arch.position.set(0, 6.2, -L / 2 + 0.08);
    scene.add(arch);
  }

  // tapis rouge, de la porte au trône
  const carpet = new THREE.Mesh(new THREE.PlaneGeometry(2.6, L / 2 - DAIS_Z - 0.6), new THREE.MeshStandardMaterial({ map: carpetTexture(), roughness: 0.95 }));
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.set(0, 0.012, (L / 2 - 0.6 + DAIS_Z) / 2);
  carpet.receiveShadow = true;
  scene.add(carpet);

  // estrade à trois marches
  const STEP = 0.24;
  for (let k = 0; k < 3; k++) {
    const d = (L / 2 + DAIS_Z) - k * 1.0;
    const st = new THREE.Mesh(new THREE.BoxGeometry(11 - k * 2, STEP, d), k === 2 ? MAT.marbleDark : MAT.marble);
    st.position.set(0, STEP / 2 + k * STEP, -L / 2 + d / 2);
    st.receiveShadow = true;
    st.castShadow = true;
    scene.add(st);
  }
  const daisTop = 3 * STEP;

  // le trône des Nefertari
  const throne = new THREE.Group();
  {
    const red = new THREE.MeshStandardMaterial({ color: 0x8f1d22, roughness: 0.8 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 1.2), MAT.gold);
    seat.position.y = 0.45;
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.18, 1.0), red);
    cushion.position.set(0, 0.79, 0.05);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.2, 0.22), MAT.gold);
    back.position.set(0, 1.6, -0.5);
    const backTop = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.22, 24, 1, false, 0, Math.PI), MAT.gold);
    backTop.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    backTop.position.set(0, 2.7, -0.5);
    const backPad = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.7, 0.06), red);
    backPad.position.set(0, 1.55, -0.37);
    const sun = new THREE.Mesh(new THREE.CircleGeometry(0.32, 24), MAT.goldBright);
    sun.position.set(0, 2.75, -0.38);
    throne.add(seat, cushion, back, backTop, backPad, sun);
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.5, 1.15), MAT.gold);
      arm.position.set(sx * 0.8, 1.0, 0);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), MAT.goldBright);
      knob.position.set(sx * 0.8, 1.3, 0.55);
      throne.add(arm, knob);
    }
    throne.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    throne.position.set(0, daisTop, -L / 2 + 2.6);
    scene.add(throne);
    circles.push({ x: 0, z: throne.position.z, r: 1.0 });
  }
  const throneHit = new THREE.Mesh(new THREE.BoxGeometry(2, 3.4, 1.8), new THREE.MeshBasicMaterial({ visible: false }));
  throneHit.position.set(0, daisTop + 1.6, -L / 2 + 2.6);
  throneHit.userData.exhibit = {
    title: 'Le trône des Nefertari', sub: "Salle du trône · palais d'Alubarna",
    text: "C'est ici que siège le roi Nefertari Cobra. Sa fille Vivi a quitté ce palais en secret pour infiltrer Baroque Works, au péril de sa vie, afin de démasquer Crocodile. Le trône n'a jamais été pour elle une fin : « Si vous êtes mes amis… » — elle a choisi de rester avec son peuple.",
    kind: 'art',
  };
  scene.add(throneHit);
  interactives.push(throneHit);

  // étendards de part et d'autre de la baie, et le long des murs
  {
    const banTex = bannerTexture();
    const banMat = new THREE.MeshStandardMaterial({ map: banTex, roughness: 0.85, side: THREE.DoubleSide });
    const geo = new THREE.PlaneGeometry(1.6, 4.0, 1, 8);
    const banners = [];
    for (const sx of [-1, 1]) {
      const b = new THREE.Mesh(geo, banMat);
      b.position.set(sx * 4.4, 5.6, -L / 2 + 0.12);
      banners.push(b);
      for (const z of [-6, 2, 10]) {
        const s = new THREE.Mesh(geo, banMat);
        s.scale.setScalar(0.8);
        s.position.set(sx * (W / 2 - 0.1), 6.0, z);
        s.rotation.y = -sx * Math.PI / 2;
        banners.push(s);
      }
    }
    scene.add(...banners);
  }

  // braseros de part et d'autre de l'estrade
  const fires = [];
  for (const sx of [-1, 1]) {
    const x = sx * 3.6, z = DAIS_Z + 0.9;
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 1.5, 10), MAT.bronze);
    stand.position.set(x, 0.75, z);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.25, 0.4, 16), MAT.bronze);
    bowl.position.set(x, 1.65, z);
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff9a3c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    flame.position.set(x, 2.2, z);
    const light = new THREE.PointLight(0xff9a48, 10, 12, 1.8);
    light.position.set(x, 2.4, z);
    scene.add(stand, bowl, flame, light);
    fires.push({ flame, light, ph: sx * 2 });
    circles.push({ x, z, r: 0.45 });
  }

  // lanternes de laiton suspendues au-dessus de la nef
  const lanterns = [];
  {
    const glass = new THREE.MeshStandardMaterial({ color: 0xffc66e, emissive: 0xffa640, emissiveIntensity: 2.2, roughness: 0.4 });
    for (const z of [-8, 0, 8, 15]) {
      const g = new THREE.Group();
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.6, 4), MAT.bronze);
      chain.position.y = 1.3;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.8, 8), glass);
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.5, 8), MAT.bronze);
      top.position.y = 0.62;
      const foot = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.3, 8), MAT.bronze);
      foot.rotation.x = Math.PI;
      foot.position.y = -0.55;
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffc070, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(2.2, 2.2, 1);
      g.add(chain, body, top, foot, halo);
      g.position.set(0, H - 2.9, z);
      scene.add(g);
      lanterns.push(g);
    }
    for (const z of [-4, 10]) {
      const l = new THREE.PointLight(0xffb060, 14, 16, 1.6);
      l.position.set(0, H - 3.2, z);
      scene.add(l);
    }
  }

  // le Ponéglyphe, dans le bas-côté, sous un rai de lumière
  const pone = new THREE.Mesh(
    new THREE.BoxGeometry(PONE.s, PONE.s, PONE.s),
    new THREE.MeshStandardMaterial({ map: glyphTexture(), color: 0xffffff, roughness: 0.32, metalness: 0.2, envMapIntensity: 0.6 }),
  );
  pone.position.set(PONE.x, PONE.s / 2 + 0.12, PONE.z);
  pone.rotation.y = 0.35;
  pone.castShadow = true;
  pone.receiveShadow = true;
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(PONE.s + 0.5, 0.12, PONE.s + 0.5), MAT.marbleDark);
  plinth.position.set(PONE.x, 0.06, PONE.z);
  plinth.rotation.y = 0.35;
  scene.add(pone, plinth);
  const poneLight = new THREE.SpotLight(0xcfe6ff, 60, 12, 0.38, 0.5, 1.6);
  poneLight.position.set(PONE.x + 0.6, H - 0.4, PONE.z + 0.6);
  poneLight.target = pone;
  scene.add(poneLight);
  pone.userData.exhibit = {
    title: 'Le Ponéglyphe', sub: "Le tombeau royal d'Alabasta",
    text: "Sous le palais, dans le tombeau des rois, repose un bloc de pierre indestructible couvert d'une écriture que plus personne ne sait lire — sauf Nico Robin. Elle est venue à Alabasta pour lui, aux côtés de Crocodile : il y cherchait l'arme antique Pluton. Robin y a lu l'emplacement de l'arme, mais pas l'histoire qu'elle espérait… et a menti pour la protéger.",
    kind: 'art',
  };
  interactives.push(pone);
  circles.push({ x: PONE.x, z: PONE.z, r: 1.35 });

  // panneau d'accueil à l'entrée
  {
    const tex = makeWallTextTexture({
      kicker: "Palais d'Alubarna",
      title: 'La salle du trône',
      body: "Ici siège la famille Nefertari, qui règne sur Alabasta depuis huit cents ans. C'est l'une des vingt familles fondatrices du Gouvernement mondial — la seule à être restée sur ses terres au lieu de monter à Marie Joie.",
    }, { widthPx: 1100, heightPx: 620, align: 'center', palette: WALL_PALETTE.goldOnDark });
    const panel = makeTextPlane(tex, 3.6, 2.03);
    panel.position.set(-W / 2 + 0.08, 2.4, L / 2 - 4.6);
    panel.rotation.y = Math.PI / 2;
    const back = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 2.3), new THREE.MeshStandardMaterial({ color: 0x1d1510, roughness: 0.6 }));
    back.position.set(-W / 2 + 0.06, 2.4, L / 2 - 4.6);
    back.rotation.y = Math.PI / 2;
    scene.add(back, panel);
  }

  // la porte : retour sur la terrasse, sous le soleil
  const door = new THREE.Group();
  {
    const s = new THREE.Shape();
    s.moveTo(-1.6, 0); s.lineTo(1.6, 0); s.lineTo(1.6, 3.4);
    s.absarc(0, 3.4, 1.6, 0, Math.PI, false);
    s.lineTo(-1.6, 0);
    const g = new THREE.ShapeGeometry(s, 16);
    const c = makeCanvas(64, 128);
    const x = c.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#bfe0f6'); gr.addColorStop(0.55, '#fff3dc'); gr.addColorStop(1, '#e2bd82');
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 128);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 1.6) / 3.2, p.getY(i) / 5);
    const view = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: canvasTexture(c), toneMapped: false }));
    const arch = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.16, 8, 24, Math.PI), MAT.gold);
    arch.position.y = 3.4;
    door.add(view, arch);
    for (const sx of [-1, 1]) {
      const j = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.4, 0.3), MAT.gold);
      j.position.set(sx * 1.75, 1.7, 0);
      door.add(j);
    }
    door.position.set(0, 0, DOOR_Z);
    door.rotation.y = Math.PI;
    scene.add(door);
    view.userData.exhibit = { title: "Le palais d'Alubarna", sub: 'Sortir sur la terrasse', kind: 'portal' };
    interactives.push(view);
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(5, 4), patchMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.set(0, 0.03, DOOR_Z - 2);
    scene.add(halo);
  }

  // lumières : soleil rasant par les fenêtres est (ombres des colonnes), ciel chaud, baie
  const sun = new THREE.DirectionalLight(0xffe2b0, 2.6);
  sun.position.set(28, 22, 4);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 80 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0xffe6c4, 0x5a3c22, 0.9));
  const bayLight = new THREE.SpotLight(0xfff0d8, 70, 30, 0.6, 0.6, 1.4);
  bayLight.position.set(0, 7, -L / 2 + 0.6);
  bayLight.target.position.set(0, 0, -L / 2 + 8);
  scene.add(bayLight, bayLight.target);

  /* ---------------- marche ---------------- */
  // les trois marches de l'estrade (de plus en plus étroites et profondes)
  const groundHeight = (x, z) => {
    let h = 0;
    for (let k = 0; k < 3; k++) if (Math.abs(x) < (11 - k * 2) / 2 && z < DAIS_Z - k) h = (k + 1) * STEP;
    return h;
  };
  function blocked(x, z) {
    if (Math.abs(x) > W / 2 - 0.6 || z < -L / 2 + 0.7 || z > L / 2 - 0.6) return true;
    for (const c of circles) if ((x - c.x) ** 2 + (z - c.z) ** 2 < (c.r + 0.3) ** 2) return true;
    return false;
  }
  const atPortal = (x, z) => Math.abs(x) < 1.3 && z > DOOR_Z - 1.0;

  const spawn = { pos: new THREE.Vector3(0, 0, L / 2 - 2.6), look: new THREE.Vector3(0, 2.2, -L / 2) };
  const view = { pos: new THREE.Vector3(2.6, 3.4, L / 2 - 2.2), look: new THREE.Vector3(-0.6, 2.6, -L / 2 + 2) };
  const stops = [
    {
      key: 'trone', label: 'Le trône',
      pos: new THREE.Vector3(2.2, 2.2, DAIS_Z + 5.5), look: new THREE.Vector3(0, 2.2, -L / 2 + 2.4),
      sub: 'Le trône des Nefertari',
      text: "Au bout du tapis rouge, sur l'estrade de marbre, le trône d'or et de pourpre fait face à la grande baie. Derrière lui, le ciel blanc du désert ; de part et d'autre, les étendards au soleil levant et deux braseros qui ne s'éteignent jamais.",
    },
    {
      key: 'poneglyphe', label: 'Le Ponéglyphe',
      pos: new THREE.Vector3(PONE.x + 3.4, 2.0, PONE.z + 3.8), look: new THREE.Vector3(PONE.x, 0.9, PONE.z),
      sub: 'Le Ponéglyphe du tombeau royal',
      text: "Un cube de pierre noire que rien ne peut entamer, gravé d'une écriture interdite. Seule Nico Robin sait encore la lire : c'est pour ce bloc qu'elle a suivi Crocodile jusqu'à Alubarna. Il ne parlait pas du Siècle oublié, mais de l'arme antique Pluton.",
    },
    {
      key: 'nef', label: 'La colonnade',
      pos: new THREE.Vector3(8.2, 2.0, 15.5), look: new THREE.Vector3(1.5, 3.2, -10),
      sub: 'La colonnade',
      text: "Seize colonnes à chapiteaux turquoise portent des arcs en fer à cheval. Par les moucharabiehs du côté est, le soleil d'Alabasta trace sur la mosaïque de grandes flaques de lumière — et l'ombre des colonnes, comme un cadran solaire.",
    },
  ];

  let shadowsDone = false;
  const tick = (dt, t) => {
    for (const f of fires) {
      const k = 0.85 + Math.sin(t * 9 + f.ph) * 0.08 + Math.sin(t * 23 + f.ph * 2) * 0.05;
      f.light.intensity = 10 * k;
      f.flame.scale.set(1.0 * k, 1.5 * (0.9 + (k - 0.85) * 2), 1);
    }
    for (let i = 0; i < lanterns.length; i++) lanterns[i].rotation.z = Math.sin(t * 0.6 + i) * 0.015;
    beamMat.opacity = 0.045 + Math.sin(t * 0.5) * 0.008;
    if (!shadowsDone) { shadowsDone = true; renderer.shadowMap.needsUpdate = true; }
  };

  return {
    scene,
    interactives,
    groundHeight,
    blocked,
    atPortal,
    /** la porte ramène sur la terrasse d'Alubarna */
    portalTo: 'alabasta',
    spawn,
    view,
    stops,
    tick,
    exposure: 1.0,
    bloom: { strength: 0.3, threshold: 0.86 },
    far: 120,
    pickDist: 40,
    invalidateShadows: () => { shadowsDone = false; },
  };
}

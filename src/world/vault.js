import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanvas, canvasTexture, MAT, rng, makeWallTextTexture, makeTextPlane, makeGlowTexture, WALL_PALETTE } from '../gfx.js';

/*
 * Salle secrète : la chambre du trésor, ouverte quand les dix avis de
 * recherche de l'équipage ont été retrouvés. Une rotonde de pierre sous une
 * coupole percée d'un oculus ; au centre, sur une estrade, le coffre
 * entrouvert déborde de lumière, entouré de montagnes de pièces d'or.
 */

const R = 13;            // rayon intérieur de la rotonde
const WALL_H = 8;
const PORTAL_Z = R - 0.6;

function stoneTexture(seed, base = '#5d5246', repeat = [6, 2]) {
  const c = makeCanvas(512, 512);
  const x = c.getContext('2d');
  x.fillStyle = base;
  x.fillRect(0, 0, 512, 512);
  const r = rng(seed);
  // appareil de pierres taillées
  const rows = 8;
  for (let j = 0; j < rows; j++) {
    const h = 512 / rows, off = (j % 2) * 40;
    for (let i = -1; i < 6; i++) {
      const w = 100 + r() * 20;
      const l = 30 + r() * 20;
      x.fillStyle = `hsl(32, ${12 + r() * 10}%, ${l}%)`;
      x.fillRect(i * 110 + off + 2, j * h + 2, w - 4, h - 4);
    }
  }
  for (let i = 0; i < 9000; i++) {
    x.fillStyle = `rgba(${r() > 0.5 ? '255,240,220' : '0,0,0'},${r() * 0.08})`;
    x.fillRect(r() * 512, r() * 512, 2, 2);
  }
  return canvasTexture(c, { repeat });
}

/** pièces d'or empilées en tas : un seul InstancedMesh */
function makeCoins() {
  const coin = new THREE.CylinderGeometry(0.11, 0.11, 0.025, 14);
  const r = rng(7);
  const heaps = [[-4.6, -3.2, 2.2], [4.8, -2.4, 2.6], [-5.6, 2.8, 1.8], [5.2, 3.6, 1.6], [0, -5.4, 1.9], [-2.4, 5.6, 1.2], [2.8, 6.2, 1.1]];
  const list = [];
  for (const [hx, hz, hr] of heaps) {
    const n = Math.round(hr * hr * 220);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * hr;
      const y = Math.max(0, (1 - d / hr)) * hr * 0.55 + r() * 0.05;
      list.push([hx + Math.cos(a) * d, y, hz + Math.sin(a) * d, r() * 0.9, r() * 6.28]);
    }
  }
  const im = new THREE.InstancedMesh(coin, MAT.goldBright, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  list.forEach(([x, y, z, tilt, rot], i) => {
    q.setFromEuler(e.set(tilt * (r() - 0.5), rot, tilt * (r() - 0.5)));
    im.setMatrixAt(i, m.compose(p.set(x, y, z), q, s));
  });
  im.castShadow = true;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  // les tas eux-mêmes (le cœur des piles, sous les pièces)
  const mounds = heaps.map(([hx, hz, hr]) => {
    const g = new THREE.SphereGeometry(hr, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(1, 0.5, 1);
    g.translate(hx, -0.02, hz);
    return g;
  });
  const moundMesh = new THREE.Mesh(mergeGeometries(mounds), MAT.gold);
  moundMesh.receiveShadow = true;
  const colliders = heaps.map(([x, z, r2]) => ({ x, z, r: r2 * 0.9 }));
  return { meshes: [im, moundMesh], colliders };
}

/** gemmes : rubis, émeraudes, saphirs parsemés sur l'or */
function makeGems() {
  const geo = new THREE.OctahedronGeometry(0.13, 0);
  const cols = [0xd0213a, 0x1fae6a, 0x2a5fd6, 0xb060e0];
  const r = rng(17);
  const group = new THREE.Group();
  for (const c of cols) {
    const mat = new THREE.MeshStandardMaterial({ color: c, metalness: 0.1, roughness: 0.08, emissive: c, emissiveIntensity: 0.25 });
    const im = new THREE.InstancedMesh(geo, mat, 26);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 26; i++) {
      const a = r() * 6.28, d = 2.2 + r() * 5.5;
      m.makeRotationFromEuler(new THREE.Euler(r() * 3, r() * 3, 0));
      m.setPosition(Math.cos(a) * d, 0.1 + r() * 0.9, Math.sin(a) * d);
      im.setMatrixAt(i, m);
    }
    group.add(im);
  }
  return group;
}

function makeChest(glowTex) {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a2f17, roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 1.3), wood);
  body.position.y = 0.55;
  g.add(body);
  // ferrures dorées
  for (const x of [-0.85, 0, 0.85]) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.14, 1.34), MAT.gold);
    band.position.set(x, 0.55, 0);
    g.add(band);
  }
  const rim = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.08, 1.36), MAT.goldBright);
  rim.position.y = 1.1;
  g.add(rim);
  // couvercle bombé, entrouvert
  const lidGeo = new THREE.CylinderGeometry(0.65, 0.65, 2.2, 20, 1, false, 0, Math.PI);
  lidGeo.rotateZ(Math.PI / 2);
  const lid = new THREE.Mesh(lidGeo, wood);
  const hinge = new THREE.Group();
  hinge.position.set(0, 1.1, -0.65);
  lid.position.set(0, 0, 0.65);
  hinge.add(lid);
  hinge.rotation.x = -1.05;
  g.add(hinge);
  // l'or qui déborde, et la lumière
  const inner = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.2, 1.1), MAT.goldBright);
  inner.position.y = 1.08;
  g.add(inner);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd27a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.scale.set(5, 4, 1);
  glow.position.y = 1.7;
  g.add(glow);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return { group: g, hit: body, glow };
}

function makePortal(glowTex) {
  const g = new THREE.Group();
  const ow = 2.5, oh = 3.9, jamb = 0.34;
  const c = makeCanvas(128, 200);
  const x = c.getContext('2d');
  const grad = x.createRadialGradient(64, 130, 6, 64, 130, 150);
  grad.addColorStop(0, '#fff1cf'); grad.addColorStop(0.4, '#e9bb6a'); grad.addColorStop(1, '#3a2210');
  x.fillStyle = grad;
  x.fillRect(0, 0, 128, 200);
  const view = new THREE.Mesh(new THREE.PlaneGeometry(ow, oh), new THREE.MeshBasicMaterial({ map: canvasTexture(c), toneMapped: false }));
  view.position.set(0, oh / 2, 0);
  g.add(view);
  for (const sx of [-1, 1]) {
    const j = new THREE.Mesh(new THREE.BoxGeometry(jamb, oh + 0.1, 0.5), MAT.marble);
    j.position.set(sx * (ow / 2 + jamb / 2), (oh + 0.1) / 2, 0.05);
    g.add(j);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(ow + jamb * 2 + 0.3, 0.38, 0.6), MAT.marble);
  lintel.position.set(0, oh + 0.3, 0.05);
  g.add(lintel);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.set(4, 5, 1);
  halo.position.set(0, oh * 0.55, 0.4);
  g.add(halo);
  return { group: g, hit: view };
}

export function createVault(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0806);
  scene.fog = new THREE.Fog(0x0b0806, 18, 60);

  // éclairage d'ambiance doré (IBL) : une petite scène de lumières chaudes
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x2a1a0c);
  const envLight = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8), new THREE.MeshBasicMaterial({ color: 0xffd28a }));
  envLight.position.set(0, 6, 0);
  envLight.scale.setScalar(2);
  envScene.add(envLight);
  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.9;
  pmrem.dispose();

  const glowTex = makeGlowTexture();

  // sol dallé et rotonde
  const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 0.5, 64), new THREE.MeshStandardMaterial({ map: stoneTexture(3, '#4a4036', [5, 5]), roughness: 0.75 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(R, R, WALL_H, 72, 1, true),
    new THREE.MeshStandardMaterial({ map: stoneTexture(5), roughness: 0.85, side: THREE.BackSide }),
  );
  wall.position.y = WALL_H / 2;
  wall.receiveShadow = true;
  scene.add(wall);
  // coupole percée d'un oculus
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(R, 64, 20, 0, Math.PI * 2, 0.16, Math.PI / 2 - 0.16),
    new THREE.MeshStandardMaterial({ map: stoneTexture(9, '#4c4238', [8, 3]), roughness: 0.9, side: THREE.BackSide }),
  );
  dome.position.y = WALL_H;
  scene.add(dome);

  // pilastres à chapiteau d'or
  const pil = [], caps = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    const px = Math.sin(a) * (R - 0.35), pz = Math.cos(a) * (R - 0.35);
    const b = new THREE.BoxGeometry(0.9, WALL_H, 0.6);
    b.rotateY(a);
    b.translate(px, WALL_H / 2, pz);
    pil.push(b);
    const c = new THREE.BoxGeometry(1.15, 0.35, 0.8);
    c.rotateY(a);
    c.translate(px, WALL_H - 0.2, pz);
    caps.push(c);
  }
  const pilMesh = new THREE.Mesh(mergeGeometries(pil), new THREE.MeshStandardMaterial({ map: stoneTexture(11, '#6a5d4e', [1, 3]), roughness: 0.8 }));
  pilMesh.castShadow = true;
  pilMesh.receiveShadow = true;
  scene.add(pilMesh, new THREE.Mesh(mergeGeometries(caps), MAT.gold));

  // estrade à trois marches
  for (let k = 0; k < 3; k++) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(3.4 - k * 0.7, 3.5 - k * 0.7, 0.22, 48), k === 2 ? MAT.marbleDark : MAT.marble);
    st.position.y = 0.11 + k * 0.22;
    st.receiveShadow = true;
    st.castShadow = true;
    scene.add(st);
  }
  const chest = makeChest(glowTex);
  chest.group.position.y = 0.66;
  chest.group.rotation.y = 0;
  scene.add(chest.group);

  const coins = makeCoins();
  for (const m of coins.meshes) scene.add(m);
  scene.add(makeGems());

  // lumières : le rai de l'oculus (ombres), le coffre, quatre torchères
  const shaft = new THREE.SpotLight(0xfff0d0, 220, 40, 0.42, 0.6, 1.6);
  shaft.position.set(0, WALL_H + R - 1, 0);
  shaft.target.position.set(0, 0, 0);
  shaft.castShadow = true;
  shaft.shadow.mapSize.set(1024, 1024);
  shaft.shadow.bias = -0.0005;
  scene.add(shaft, shaft.target);
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 3.6, WALL_H + R - 2, 32, 1, true), beamMat);
  beam.position.y = (WALL_H + R - 2) / 2;
  scene.add(beam);
  const chestLight = new THREE.PointLight(0xffc870, 30, 14, 1.8);
  chestLight.position.set(0, 2.4, 0);
  scene.add(chestLight);
  const torches = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const px = Math.sin(a) * (R - 1.1), pz = Math.cos(a) * (R - 1.1);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.18, 0.3, 16), MAT.bronze);
    bowl.position.set(px, 2.6, pz);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 2.5, 8), MAT.bronze);
    stand.position.set(px, 1.25, pz);
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff9a3c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    flame.position.set(px, 3.0, pz);
    flame.scale.set(1.1, 1.6, 1);
    const light = new THREE.PointLight(0xff9a48, 9, 11, 1.8);
    light.position.set(px, 3.1, pz);
    scene.add(bowl, stand, flame, light);
    torches.push({ flame, light, ph: i * 1.7 });
  }
  scene.add(new THREE.HemisphereLight(0x6a5238, 0x120c08, 0.5));

  // inscriptions
  const textSpec = {
    kicker: 'Salle secrète',
    title: 'Le One Piece',
    body: "Vous avez retrouvé les dix avis de recherche de l'équipage. Au bout de la route, Gol D. Roger a laissé son trésor : « Cherchez-le ! J'ai tout laissé là-bas. » Ce que contient vraiment le coffre, seul Eiichiro Oda le sait — mais le voyage, lui, est déjà à vous.",
  };
  const panel = makeTextPlane(makeWallTextTexture(textSpec, { widthPx: 1200, heightPx: 640, align: 'center', palette: WALL_PALETTE.goldOnDark }), 5.4, 2.88);
  panel.position.set(0, 4.3, -R + 0.62);
  scene.add(panel);

  // porte de retour, face à l'inscription
  const portal = makePortal(glowTex);
  portal.group.position.set(0, 0, PORTAL_Z);
  portal.group.rotation.y = Math.PI;
  scene.add(portal.group);
  portal.hit.userData.exhibit = { title: 'Le Musée des Grands Lignes', sub: 'Retour', kind: 'portal' };
  chest.hit.userData.exhibit = {
    title: 'Le One Piece', sub: 'Le trésor de Gol D. Roger', kind: 'treasure',
  };
  const interactives = [portal.hit, chest.hit];

  const colliders = [...coins.colliders, { x: 0, z: 0, r: 2.4 }];
  function blocked(x, z) {
    if (x * x + z * z > (R - 1.4) ** 2) return true;
    if (Math.abs(x) < 1.7 && z > PORTAL_Z - 0.7) return true;
    for (const c of colliders) if ((x - c.x) ** 2 + (z - c.z) ** 2 < (c.r + 0.3) ** 2) return true;
    return false;
  }
  const atPortal = (x, z) => Math.abs(x) < 1.0 && z > PORTAL_Z - 1.2 && z < PORTAL_Z - 0.7;

  const spawn = { pos: new THREE.Vector3(0, 0, PORTAL_Z - 2.4), look: new THREE.Vector3(0, 1.6, 0) };
  const view = { pos: new THREE.Vector3(3.6, 3.0, 9.2), look: new THREE.Vector3(0, 1.4, -0.5) };

  let shadowsDone = false;
  const tick = (dt, t) => {
    for (const tr of torches) {
      const f = 0.85 + Math.sin(t * 9 + tr.ph) * 0.08 + Math.sin(t * 23 + tr.ph * 2) * 0.05;
      tr.light.intensity = 9 * f;
      tr.flame.scale.set(1.1 * f, 1.6 * (0.9 + (f - 0.85) * 2), 1);
    }
    chest.glow.material.opacity = 0.75 + Math.sin(t * 1.3) * 0.1;
    beamMat.opacity = 0.06 + Math.sin(t * 0.7) * 0.012;
    if (!shadowsDone) { shadowsDone = true; renderer.shadowMap.needsUpdate = true; }
  };

  return {
    scene,
    interactives,
    groundHeight: () => 0,
    blocked,
    atPortal,
    spawn,
    view,
    tick,
    exposure: 1.05,
    bloom: { strength: 0.42, threshold: 0.82 },
    far: 120,
    pickDist: 30,
    invalidateShadows: () => { shadowsDone = false; },
  };
}

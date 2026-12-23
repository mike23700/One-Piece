import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  MAT, WALL_PALETTE, makeCanvas, canvasTexture, setAnisotropy,
  makeWallTexture, makePlasterTexture, makeFloorTexture, makeCarpetTexture,
  makeArtTexture, makeMapTexture, makeFloorCompassTexture,
  makeWallTextTexture, makePlaqueTexture, makeTimelineTexture, makeLabelTexture, makeBookSpineTexture, makeBookCoverTexture,
  makeGlowTexture, makeDustTexture, makeWashTexture, makeSoftShadowTexture,
  makeSwirlTexture, makeLogoTexture, makeFramedArtwork, makePlaque, makeTextPlane,
  makeRopeBarrier, trackedText,
} from './gfx.js';
import {
  CREW, SHIPS, ODA, TIMELINE, ARCS, FRUITS, VIDEOS, WALL_TEXT,
} from './data.js';
import { BOOKS } from './booksList.js';

export const LAYOUT = {
  W: 18, H: 7.2, D: 26, T: 0.8, PITCH: 26.8, HALLS: 6,
  DOOR_W: 5.0, DOOR_H: 4.7,
  hallZ: (i) => -i * 26.8,
};

const { W, H, D, T, DOOR_W, DOOR_H, hallZ } = LAYOUT;
const HALF = W / 2;

/** Porte de sortie vers la plage, mur gauche de la salle VI (dz relatif au centre de la salle). */
export const EXIT = { dz: -9.6, w: 2.5, h: 3.9 };

const PALETTES = [
  {
    name: 'entree',
    wall: { base: '#e2d6bf', top: '#efe5d1', baseBottom: '#d3c5aa', wainscot: '#a5885c', panel: 'rgba(0,0,0,0.10)', gold: '#c9a25a', crown: 'rgba(255,255,255,0.16)', seed: 11 },
    floor: { base: '#3a2d24', base2: '#2a2019', seed: 101, veins: 36, lightVeins: true },
    grey: '#b9a98d',
  },
  {
    name: 'oda',
    wall: { base: '#2b3d34', top: '#36493e', baseBottom: '#1f2e27', wainscot: '#192721', panel: 'rgba(0,0,0,0.20)', gold: '#c9a25a', crown: 'rgba(255,255,255,0.07)', seed: 12 },
    floor: { base: '#2c211a', base2: '#1f1712', seed: 102, veins: 26, lightVeins: true },
    grey: '#1c2a23',
  },
  {
    name: 'equipage',
    wall: { base: '#e4d8c1', top: '#f0e7d4', baseBottom: '#d4c6ab', wainscot: '#a3865b', panel: 'rgba(0,0,0,0.09)', gold: '#c9a25a', crown: 'rgba(255,255,255,0.18)', seed: 13 },
    floor: { base: '#36291f', base2: '#271d16', seed: 103, veins: 36, lightVeins: true },
    grey: '#baa98c',
  },
  {
    name: 'grandline',
    wall: { base: '#1f3042', top: '#293d54', baseBottom: '#152332', wainscot: '#11202e', panel: 'rgba(0,0,0,0.18)', gold: '#d2ad66', crown: 'rgba(255,255,255,0.06)', seed: 14 },
    floor: { base: '#232b31', base2: '#181e23', seed: 104, veins: 30, lightVeins: true, veinLight: 'rgba(190,220,255,0.10)' },
    grey: '#16232f',
  },
  {
    name: 'edits',
    wall: { base: '#17110e', top: '#1e1612', baseBottom: '#0f0b09', wainscot: '#0d0a08', panel: 'rgba(0,0,0,0.25)', gold: '#a8853f', crown: 'rgba(255,255,255,0.04)', seed: 15 },
    floor: { base: '#3a0c11', base2: '#2b080c', seed: 105, carpet: true },
    grey: '#120d0a',
  },
  {
    name: 'chefdoeuvre',
    wall: { base: '#360d12', top: '#441319', baseBottom: '#27080c', wainscot: '#1d0609', panel: 'rgba(0,0,0,0.22)', gold: '#d4ad64', crown: 'rgba(255,255,255,0.06)', seed: 16 },
    floor: { base: '#1f1613', base2: '#130d0b', seed: 106, veins: 30, lightVeins: true, veinLight: 'rgba(255,210,170,0.08)' },
    grey: '#22070a',
  },
];

function addSpotFixture(scene, x, y, z, scale = 1) {
  const g = new THREE.Group();
  const can = new THREE.Mesh(new THREE.CylinderGeometry(0.085 * scale, 0.1 * scale, 0.26, 12), MAT.darkMetal);
  g.add(can);
  const lens = new THREE.Mesh(
    new THREE.CircleGeometry(0.07 * scale, 16),
    new THREE.MeshBasicMaterial({ color: 0xffe2b0 })
  );
  lens.rotation.x = Math.PI / 2;
  lens.position.y = -0.135;
  g.add(lens);
  g.position.set(x, y, z);
  scene.add(g);
}

function makeColumn() {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.32, 1.08), MAT.marble);
  base.position.y = 0.16;
  g.add(base);
  const torus = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 10, 28), MAT.gold);
  torus.rotation.x = Math.PI / 2;
  torus.position.y = 0.4;
  g.add(torus);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.38, 5.72, 24), MAT.marble);
  shaft.position.y = 0.36 + 2.86;
  shaft.castShadow = true;
  g.add(shaft);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.26, 0.98), MAT.marble);
  cap.position.y = 6.21;
  g.add(cap);
  const capTrim = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.04, 1.02), MAT.gold);
  capTrim.position.y = 6.07;
  g.add(capTrim);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.82, 0.86), MAT.marble);
  top.position.y = 6.78;
  g.add(top);
  return g;
}

function makeBench(width = 3.0) {
  const g = new THREE.Group();
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(width - 0.35, 0.34, 0.52), MAT.marbleDark);
  plinth.position.y = 0.19;
  g.add(plinth);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(width - 0.35, 0.035, 0.54), MAT.gold);
  trim.position.y = 0.35;
  g.add(trim);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(width, 0.14, 0.64), MAT.leather);
  seat.position.y = 0.46;
  seat.castShadow = true;
  g.add(seat);
  for (let i = -1; i <= 1; i += 2) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.5), MAT.gold);
    leg.position.set(i * (width / 2 - 0.28), 0.35, 0);
    g.add(leg);
  }
  g.userData.collider = { hw: width / 2, hd: 0.4 };
  return g;
}

function makeSconce(scene, glowTex, x, z, side) {
  const bar = new THREE.Mesh(
    new THREE.BoxGeometry(0.055, 1.5, 0.09),
    new THREE.MeshBasicMaterial({ color: 0xffc98a })
  );
  bar.position.set(x - side * 0.0, 3.25, z);
  scene.add(bar);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0xff9a55, transparent: true, opacity: 0.42,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  sp.scale.set(1.9, 2.6, 1);
  sp.position.set(x - side * 0.12, 3.25, z);
  scene.add(sp);
}


/* ================= FUSION DES OBJETS FIXES ================= */
/*
 * Le musée compte des centaines de petits meshes immobiles (cadres, moulures,
 * colonnes, verrières, plaques de bronze...) qui partagent une poignée de
 * matériaux. Chacun coûtait un appel de dessin. On les regroupe ici, salle par
 * salle (pour que le frustum culling garde son effet), par matériau et par
 * réglage d'ombre : même aspect, beaucoup moins d'appels.
 *
 * Restent à part : tout ce qui est cliquable (raycast), animé, vidéo, transparent
 * ou additif (ordre de tri), les matériaux multiples et les objets qui ont des enfants.
 */
function materialKey(m) {
  // matériaux sans texture créés à l'identique (lentilles, appliques, tiges...) : même clé
  for (const k in m) {
    const v = m[k];
    if (v && v.isTexture) return m.uuid;
  }
  const json = m.toJSON();
  delete json.uuid;
  delete json.name;
  delete json.metadata;
  return JSON.stringify(json);
}

function mergeStaticMeshes(scene, keep) {
  scene.updateMatrixWorld(true);
  const groups = new Map();
  const matKeys = new Map();
  const tmpBox = new THREE.Box3();
  const center = new THREE.Vector3();

  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || keep.has(o)) return;
    if (o.children.length || !o.visible || o.renderOrder !== 0 || o.userData.exhibit) return;
    const m = o.material;
    if (!m || Array.isArray(m) || m.transparent || !m.depthWrite || m.blending !== THREE.NormalBlending) return;
    if (m.map && m.map.isVideoTexture) return;
    const geo = o.geometry;
    if (Object.keys(geo.morphAttributes).length || geo.drawRange.start !== 0 || geo.drawRange.count !== Infinity) return;
    if (o.matrixWorld.determinant() <= 0) return;

    if (!matKeys.has(m)) matKeys.set(m, materialKey(m));
    const attrs = Object.keys(geo.attributes).sort();
    if (attrs.some((a) => geo.attributes[a].isInterleavedBufferAttribute)) return;

    // salle d'appartenance : d'après le centre de l'objet dans le monde
    if (!geo.boundingBox) geo.computeBoundingBox();
    tmpBox.copy(geo.boundingBox).applyMatrix4(o.matrixWorld).getCenter(center);
    const room = THREE.MathUtils.clamp(Math.round(-center.z / LAYOUT.PITCH), 0, LAYOUT.HALLS - 1);

    const key = [room, matKeys.get(m), o.castShadow, o.receiveShadow, o.frustumCulled,
      attrs.map((a) => `${a}${geo.attributes[a].itemSize}`).join(',')].join('|');
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { material: m, cast: o.castShadow, receive: o.receiveShadow, culled: o.frustumCulled, meshes: [] }));
    g.meshes.push(o);
  });

  let merged = 0;
  for (const g of groups.values()) {
    if (g.meshes.length < 2) continue;
    const geos = g.meshes.map((o) => {
      const geo = o.geometry.clone();
      geo.applyMatrix4(o.matrixWorld);
      geo.clearGroups();
      if (!geo.index) {
        // ExtrudeGeometry, Icosahedron... : un index séquentiel pour fusionner avec les géométries indexées
        const n = geo.attributes.position.count;
        const idx = new Array(n);
        for (let k = 0; k < n; k++) idx[k] = k;
        geo.setIndex(idx);
      }
      return geo;
    });
    const geo = mergeGeometries(geos, false);
    geos.forEach((gg) => gg.dispose());
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, g.material);
    mesh.castShadow = g.cast;
    mesh.receiveShadow = g.receive;
    mesh.frustumCulled = g.culled;
    mesh.matrixAutoUpdate = false;
    mesh.name = 'fusion';
    scene.add(mesh);
    for (const o of g.meshes) o.removeFromParent();
    merged += g.meshes.length;
  }

  // groupes vidés par la fusion
  const empties = [];
  scene.traverse((o) => { if (o.isGroup && o.children.length === 0) empties.push(o); });
  for (let o of empties) {
    while (o && o.isGroup && o.children.length === 0 && o.parent) {
      const p = o.parent;
      o.removeFromParent();
      o = p;
    }
  }
  return merged;
}

export async function buildMuseum(scene, renderer, images) {
  setAnisotropy(renderer.capabilities.getMaxAnisotropy());

  const interactives = [];
  const colliders = [];
  const animated = {};
  const videos = [];
  let cinema = null;

  const addCollider = (minX, maxX, minZ, maxZ) => colliders.push({ minX, maxX, minZ, maxZ });

  /* ---------------- shared textures ---------------- */
  const glowTex = makeGlowTexture();
  const washTex = makeWashTexture();
  const shadowTex = makeSoftShadowTexture();
  const dustTex = makeDustTexture();
  const floorCompassTex = makeFloorCompassTexture();
  const logo = makeLogoTexture(images.logo);

  const floorPatchMats = [];

  function wallTextPlane(spec, wM, hM, palette, opts = {}) {
    const widthPx = opts.widthPx || 1200;
    const tex = makeWallTextTexture(spec, {
      widthPx, heightPx: Math.round(widthPx * (hM / wM)), align: opts.align || 'left', palette, valign: opts.valign,
    });
    return makeTextPlane(tex, wM, hM);
  }

  function addExhibit(hit, item, kind = 'art', roomIndex = 0) {
    hit.userData.exhibit = { ...item, kind, room: roomIndex };
    interactives.push(hit);
  }

  function wallRot(side) { return side === 'left' ? Math.PI / 2 : -Math.PI / 2; }
  function wallX(side) { return side === 'left' ? -HALF + 0.01 : HALF - 0.01; }

  /* ================= ROOM SHELLS ================= */
  const wallMats = [];
  const plasterMats = [];
  const floorMats = [];
  const wainscotMats = [];
  const ceilMats = [];

  PALETTES.forEach((p, i) => {
    const floorP = p.floor;
    const floorTex = floorP.carpet ? makeCarpetTexture(floorP) : makeFloorTexture(floorP);
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(floorP.carpet ? W / 3 : W / 6, floorP.carpet ? D / 3 : D / 6);
    floorMats.push(new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: floorP.carpet ? 0.96 : 0.24,
      metalness: floorP.carpet ? 0.0 : 0.4,
      envMapIntensity: floorP.carpet ? 0.1 : 0.7,
    }));

    const wallTex = makeWallTexture(p.wall);
    wallMats.push(new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9, metalness: 0.02, envMapIntensity: 0.3 }));

    const plasterTex = makePlasterTexture({ base: p.wall.base, seed: p.wall.seed + 40 });
    plasterTex.wrapS = plasterTex.wrapT = THREE.RepeatWrapping;
    plasterMats.push(new THREE.MeshStandardMaterial({ map: plasterTex, color: new THREE.Color(p.wall.base).multiplyScalar(1.06), roughness: 0.92, metalness: 0.02, envMapIntensity: 0.25 }));

    wainscotMats.push(new THREE.MeshStandardMaterial({ color: p.wall.wainscot, roughness: 0.72, metalness: 0.08, envMapIntensity: 0.5 }));

    ceilMats.push(new THREE.MeshStandardMaterial({ color: new THREE.Color(p.wall.top).multiplyScalar(0.82), roughness: 0.95, metalness: 0, envMapIntensity: 0.1 }));
  });

  const tunnelMat = new THREE.MeshStandardMaterial({ color: 0x2c2118, roughness: 0.85, metalness: 0.05, envMapIntensity: 0.3 });

  function addDoorWall(zc, which, i) {
    const facing = which === 'back' ? 1 : -1; // +Z normal for back wall of room, -Z for front wall
    const z = which === 'back' ? zc - D / 2 : zc + D / 2;
    const ry = facing === 1 ? 0 : Math.PI;
    const mat = plasterMats[i];
    const pieceW = (W - DOOR_W) / 2;
    const pieceH = H - DOOR_H;

    const mk = (w, h, x, y) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      m.receiveShadow = true;
      scene.add(m);
    };
    mk(pieceW, H, -(DOOR_W / 2 + pieceW / 2), H / 2);
    mk(pieceW, H, DOOR_W / 2 + pieceW / 2, H / 2);
    mk(DOOR_W, pieceH, 0, DOOR_H + pieceH / 2);

    // dressing: base wainscot, gold rail, crown
    const zo = facing * 0.035;
    const dress = (w, h, d, x, y, m) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      b.position.set(x, y, z + zo);
      b.receiveShadow = true;
      scene.add(b);
    };
    for (const sx of [-1, 1]) {
      const cx = sx * (DOOR_W / 2 + pieceW / 2);
      dress(pieceW, 1.08, 0.07, cx, 0.54, wainscotMats[i]);
      dress(pieceW, 0.045, 0.09, cx, 1.1, MAT.gold);
      dress(pieceW, 0.17, 0.09, cx, H - 0.085, wainscotMats[i]);
    }
  }

  for (let i = 0; i < LAYOUT.HALLS; i++) {
    const zc = hallZ(i);

    // side walls
    const left = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMats[i]);
    left.rotation.y = Math.PI / 2;
    left.position.set(-HALF, H / 2, zc);
    left.receiveShadow = true;
    scene.add(left);
    const right = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMats[i]);
    right.rotation.y = -Math.PI / 2;
    right.position.set(HALF, H / 2, zc);
    right.receiveShadow = true;
    scene.add(right);

    // floor
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), floorMats[i]);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, zc);
    floor.receiveShadow = true;
    scene.add(floor);

    // ceiling
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), ceilMats[i]);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, H, zc);
    scene.add(ceil);

    // front wall
    if (i === 0) {
      const front = new THREE.Mesh(new THREE.PlaneGeometry(W, H), plasterMats[i]);
      front.rotation.y = Math.PI;
      front.position.set(0, H / 2, zc + D / 2);
      front.receiveShadow = true;
      scene.add(front);
      // dressing
      const z = zc + D / 2 - 0.035;
      const d1 = new THREE.Mesh(new THREE.BoxGeometry(W, 1.08, 0.07), wainscotMats[i]);
      d1.position.set(0, 0.54, z); scene.add(d1);
      const d2 = new THREE.Mesh(new THREE.BoxGeometry(W, 0.045, 0.09), MAT.gold);
      d2.position.set(0, 1.1, z); scene.add(d2);
      const d3 = new THREE.Mesh(new THREE.BoxGeometry(W, 0.17, 0.09), wainscotMats[i]);
      d3.position.set(0, H - 0.085, z); scene.add(d3);
    } else {
      addDoorWall(zc, 'front', i);
    }
    // back wall
    if (i === LAYOUT.HALLS - 1) {
      const back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), plasterMats[i]);
      back.position.set(0, H / 2, zc - D / 2);
      back.receiveShadow = true;
      scene.add(back);
      const z = zc - D / 2 + 0.035;
      const d1 = new THREE.Mesh(new THREE.BoxGeometry(W, 1.08, 0.07), wainscotMats[i]);
      d1.position.set(0, 0.54, z); scene.add(d1);
      const d2 = new THREE.Mesh(new THREE.BoxGeometry(W, 0.045, 0.09), MAT.gold);
      d2.position.set(0, 1.1, z); scene.add(d2);
      const d3 = new THREE.Mesh(new THREE.BoxGeometry(W, 0.17, 0.09), wainscotMats[i]);
      d3.position.set(0, H - 0.085, z); scene.add(d3);
    } else {
      addDoorWall(zc, 'back', i);
    }

    // skylight + beams for bright halls, else dark ceiling
    if (i <= 3) {
      const sky = new THREE.Mesh(
        new THREE.PlaneGeometry(4.8, 16.5),
        new THREE.MeshBasicMaterial({ color: i === 3 ? 0xd8cdb8 : 0xe6d6b6 })
      );
      sky.rotation.x = Math.PI / 2;
      sky.position.set(0, H - 0.06, zc);
      scene.add(sky);
      // frame + mullions
      const barMat = MAT.darkMetal;
      for (let k = -3; k <= 3; k++) {
        const mul = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.05, 0.075), barMat);
        mul.position.set(k % 2 ? 1.2 : -1.2, H - 0.075, zc + k * 2.75);
        scene.add(mul);
      }
      for (const x of [-1.2, 1.2]) {
        const lon = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.05, 16.5), barMat);
        lon.position.set(x, H - 0.075, zc);
        scene.add(lon);
      }
      for (const x of [-2.42, 2.42]) {
        const fr = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 16.6), barMat);
        fr.position.set(x, H - 0.075, zc);
        scene.add(fr);
      }
      for (const zz of [-8.25, 8.25]) {
        const fr = new THREE.Mesh(new THREE.BoxGeometry(4.94, 0.09, 0.1), barMat);
        fr.position.set(0, H - 0.075, zc + zz);
        scene.add(fr);
      }
      // cross beams
      for (const lz of [-9.75, -3.25, 3.25, 9.75]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(W, 0.16, 0.2), i === 1 || i === 3 ? MAT.darkMetal : MAT.wood);
        beam.position.set(0, H - 0.12, zc + lz);
        scene.add(beam);
      }
    }
  }

  // doorway tunnels + portal trims
  for (let i = 0; i < LAYOUT.HALLS - 1; i++) {
    const z1 = hallZ(i) - D / 2; // room i back inner face
    const z2 = z1 - T;           // room i+1 front inner face
    const zm = (z1 + z2) / 2;
    const jl = new THREE.Mesh(new THREE.PlaneGeometry(T, DOOR_H), tunnelMat);
    jl.rotation.y = Math.PI / 2;
    jl.position.set(-DOOR_W / 2, DOOR_H / 2, zm);
    scene.add(jl);
    const jr = new THREE.Mesh(new THREE.PlaneGeometry(T, DOOR_H), tunnelMat);
    jr.rotation.y = -Math.PI / 2;
    jr.position.set(DOOR_W / 2, DOOR_H / 2, zm);
    scene.add(jr);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(DOOR_W, T), tunnelMat);
    top.rotation.x = Math.PI / 2;
    top.position.set(0, DOOR_H, zm);
    scene.add(top);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(DOOR_W, T), floorMats[i]);
    fl.rotation.x = -Math.PI / 2;
    fl.position.set(0, 0.003, zm);
    scene.add(fl);

    for (const [z, off] of [[z1 + 0.035, 1], [z2 - 0.035, -1]]) {
      for (const sx of [-1, 1]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16, DOOR_H + 0.16, 0.08), MAT.gold);
        bar.position.set(sx * (DOOR_W / 2 + 0.08), (DOOR_H + 0.16) / 2, z);
        scene.add(bar);
      }
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(DOOR_W + 0.32, 0.16, 0.08), MAT.gold);
      topBar.position.set(0, DOOR_H + 0.08, z);
      scene.add(topBar);
    }
  }

  /* ================= HALL 0 — ENTRÉE ================= */
  {
    const zc = hallZ(0);
    // ships
    const shipDefs = [
      { item: SHIPS[0], side: 'left', z: zc - 3.2, img: images.merry },
      { item: SHIPS[1], side: 'right', z: zc - 3.2, img: images.sunny },
    ];
    for (const sd of shipDefs) {
      const tex = makeArtTexture(sd.img, 3.5, 2.92, { seed: 51 });
      const { group, hit } = makeFramedArtwork({ tex, width: 3.5, height: 2.92, frame: 0.19, shadowTex, washTex });
      group.position.set(wallX(sd.side), 3.36, sd.z);
      group.rotation.y = wallRot(sd.side);
      scene.add(group);
      addExhibit(hit, sd.item, 'art', 0);
      const plq = makePlaque(makePlaqueTexture({ title: sd.item.name, sub: sd.item.role }), 2.75, 0.75);
      plq.position.set(wallX(sd.side) + (sd.side === 'left' ? 0.01 : -0.01), 1.52, sd.z);
      plq.rotation.y = wallRot(sd.side);
      scene.add(plq);
    }
    // welcome panels
    for (const [side, spec] of [['left', WALL_TEXT.hall0.welcome], ['right', WALL_TEXT.hall0.concept]]) {
      const tp = wallTextPlane(spec, 3.9, 3.35, WALL_PALETTE.darkOnLight);
      tp.position.set(wallX(side) - (side === 'left' ? -0.02 : 0.02) + (side === 'left' ? 0.02 : -0.02), 3.42, zc + 4.4);
      tp.rotation.y = wallRot(side);
      scene.add(tp);
    }
    // back-wall logo above doorway (facing +Z into hall 0)
    const logoBack = new THREE.Mesh(
      new THREE.PlaneGeometry(4.7, 4.7 / logo.aspect),
      new THREE.MeshBasicMaterial({ map: logo.texture, transparent: true, depthWrite: false, color: 0x4a3119 })
    );
    logoBack.position.set(0, 5.86, zc - D / 2 + 0.03);
    logoBack.renderOrder = 2;
    scene.add(logoBack);
    // glow aura behind logo
    const aura = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xffb050, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    aura.scale.set(8.5, 4.2, 1);
    aura.position.set(0, 5.8, zc - D / 2 + 0.06);
    scene.add(aura);

    // front wall title (behind visitor at start)
    const logoFront = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 4.4 / logo.aspect),
      new THREE.MeshBasicMaterial({ map: logo.texture, transparent: true, depthWrite: false })
    );
    logoFront.position.set(0, 5.55, zc + D / 2 - 0.04);
    logoFront.rotation.y = Math.PI;
    scene.add(logoFront);
    const frontText = wallTextPlane(WALL_TEXT.hall0.front, 4.6, 1.5, WALL_PALETTE.darkOnLight, { align: 'center' });
    frontText.position.set(0, 3.55, zc + D / 2 - 0.05);
    frontText.rotation.y = Math.PI;
    scene.add(frontText);

    // columns
    for (const cx of [-6.4, 6.4]) for (const cz of [-8.3, 8.3]) {
      const col = makeColumn();
      col.position.set(cx, 0, zc + cz);
      scene.add(col);
      addCollider(cx - 0.62, cx + 0.62, zc + cz - 0.62, zc + cz + 0.62);
    }

    // the treasure
    const tx = 3.9, tz = zc + 0.0;
    const ped = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.02, 0.14, 24), MAT.marbleDark);
    base.position.y = 0.07;
    ped.add(base);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.78, 1.02, 8), MAT.marble);
    body.position.y = 0.14 + 0.51;
    body.castShadow = true;
    ped.add(body);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.66, 0.09, 24), MAT.gold);
    collar.position.y = 1.2;
    ped.add(collar);
    const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.08, 24), MAT.rope);
    cushion.position.y = 1.29;
    ped.add(cushion);
    ped.position.set(tx, 0, tz);
    scene.add(ped);
    addCollider(tx - 1.0, tx + 1.0, tz - 1.0, tz + 1.0);

    const gem = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.4, 0),
      new THREE.MeshStandardMaterial({
        color: 0xffc65c, metalness: 1, roughness: 0.12, emissive: 0xff9a2e, emissiveIntensity: 0.85,
        envMapIntensity: 2.0, flatShading: true,
      })
    );
    gem.position.set(tx, 1.98, tz);
    gem.castShadow = false;
    scene.add(gem);
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.016, 8, 72), MAT.goldBright);
    ring1.position.set(tx, 1.98, tz);
    ring1.rotation.x = Math.PI / 2.4;
    scene.add(ring1);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.012, 8, 72), MAT.gold);
    ring2.position.set(tx, 1.98, tz);
    ring2.rotation.x = Math.PI / 1.7;
    ring2.rotation.y = 0.5;
    scene.add(ring2);
    const tGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xffb650, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    tGlow.scale.set(3.4, 3.4, 1);
    tGlow.position.set(tx, 1.98, tz);
    scene.add(tGlow);
    animated.gem = gem;
    animated.ring1 = ring1;
    animated.ring2 = ring2;

    // treasure plaque
    const tPlq = makePlaque(makePlaqueTexture({ title: 'Le One Piece', sub: 'Le trésor ultime' }), 0.95, 0.26);
    tPlq.position.set(tx, 0.78, tz + 0.75);
    scene.add(tPlq);
    addExhibit(tPlq.children[1], {
      title: 'Le One Piece',
      sub: 'Le trésor ultime',
      text: "Nul ne sait encore ce qu'est le One Piece : un trésor, un rire, une promesse ? Ce que l'on sait, c'est que Gol D. Roger, le Roi des Pirates, l'a laissé au bout de la Grand Line, à Laugh Tale. Et que Luffy compte bien le trouver.",
      img: '/img/roger.jpg',
    }, 'treasure', 0);
    {
      const tre = tPlq.children[1].userData.exhibit;
      for (const m of [gem, ring1, ring2, ...ped.children]) {
        m.userData.exhibit = tre;
        interactives.push(m);
      }
    }

    // rope barrier square
    const halfB = 1.65;
    const bFront = makeRopeBarrier(halfB * 2, 2); bFront.position.set(tx, 0, tz + halfB); scene.add(bFront);
    const bBack = makeRopeBarrier(halfB * 2, 2); bBack.position.set(tx, 0, tz - halfB); scene.add(bBack);
    const bLeft = makeRopeBarrier(halfB * 2, 2); bLeft.rotation.y = Math.PI / 2; bLeft.position.set(tx - halfB, 0, tz); scene.add(bLeft);
    const bRight = makeRopeBarrier(halfB * 2, 2); bRight.rotation.y = Math.PI / 2; bRight.position.set(tx + halfB, 0, tz); scene.add(bRight);
    addCollider(tx - halfB - 0.15, tx + halfB + 0.15, tz - halfB - 0.15, tz + halfB + 0.15);
  }

  /* ================= HALL 1 — ODA ================= */
  {
    const zc = hallZ(1);
    const localZ = [7.5, 2.5, -2.5, -7.5];
    for (let k = 0; k < 4; k++) {
      for (const side of ['left', 'right']) {
        const idx = (side === 'left' ? 0 : 4) + k;
        const t = TIMELINE[idx];
        const tex = makeTimelineTexture(t.year, t.text);
        const plq = makePlaque(tex, 3.2, 1.9);
        const z = zc + localZ[k];
        plq.position.set(wallX(side), 3.32, z);
        plq.rotation.y = wallRot(side);
        scene.add(plq);
        addExhibit(plq.children[1], {
          title: `${t.year} — Eiichiro Oda`,
          sub: 'Chronique du mangaka',
          text: `${t.year} : ${t.text}`,
          img: '/img/oda.png',
        }, 'art', 1);
      }
    }

    // Oda portrait on back wall, left section
    const backZ = zc - D / 2;
    const odaTex = makeArtTexture(images.oda, 2.1, 3.25, { seed: 61, ppm: 360 });
    const oda = makeFramedArtwork({ tex: odaTex, width: 2.1, height: 3.25, frame: 0.19, shadowTex, washTex });
    oda.group.position.set(-5.75, 3.95, backZ + 0.02);
    scene.add(oda.group);
    addExhibit(oda.hit, ODA, 'art', 1);
    const odaPlq = makePlaque(makePlaqueTexture({ title: 'Eiichiro Oda', sub: 'Mangaka · né le 1er janvier 1975' }), 2.45, 0.67);
    odaPlq.position.set(-5.75, 1.62, backZ + 0.04);
    scene.add(odaPlq);
    addExhibit(odaPlq.children[1], ODA, 'art', 1);
    // kicker above portrait
    const kick = wallTextPlane({ kicker: ODA.kicker }, 3.0, 0.42, WALL_PALETTE.goldOnDark, { align: 'center' });
    kick.position.set(-5.75, 6.28, backZ + 0.03);
    scene.add(kick);

    // bio panel on back wall, right section
    const bio = wallTextPlane(WALL_TEXT.hall1.bio, 4.5, 3.7, WALL_PALETTE.creamOnDark);
    bio.position.set(5.75, 3.75, backZ + 0.03);
    scene.add(bio);

    addSpotFixture(scene, -5.75, 7.0, backZ + 1.3);
  }

  /* ================= HALL 2 — CREW ================= */
  {
    const zc = hallZ(2);
    const localZ = [10, 5, 0, -5, -10];
    for (let k = 0; k < 5; k++) {
      for (const side of ['left', 'right']) {
        const idx = (side === 'left' ? 0 : 5) + k;
        const c = CREW[idx];
        const tex = makeArtTexture(images[c.id], 2.2, 3.0, { seed: 70 + idx, margin: 0.065 });
        const { group, hit } = makeFramedArtwork({ tex, width: 2.2, height: 3.0, frame: 0.17, shadowTex, washTex });
        const z = zc + localZ[k];
        group.position.set(wallX(side), 3.2, z);
        group.rotation.y = wallRot(side);
        scene.add(group);
        addExhibit(hit, c, 'art', 2);
        const plq = makePlaque(makePlaqueTexture({ title: c.name, sub: c.role }), 2.15, 0.586);
        plq.position.set(wallX(side), 1.58, z);
        plq.rotation.y = wallRot(side);
        scene.add(plq);
        addExhibit(plq.children[1], c, 'art', 2);
        addSpotFixture(scene, side === 'left' ? -7.4 : 7.4, 7.02, z);
      }
    }

    // pilasters
    for (const side of ['left', 'right']) {
      for (const lz of [7.5, 2.5, -2.5, -7.5, 12.4, -12.4]) {
        const px = wallX(side) + (side === 'left' ? 0.11 : -0.11);
        const g = new THREE.Group();
        const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.22, 5.12, 0.42), plasterMats[2]);
        shaft.position.y = 1.08 + 2.56;
        g.add(shaft);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.56), MAT.gold);
        cap.position.y = 6.3;
        g.add(cap);
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.56), MAT.gold);
        base.position.y = 1.14;
        g.add(base);
        g.position.set(px, 0, zc + lz);
        scene.add(g);
      }
    }

    // benches
    for (const bx of [-3.6, 3.6]) {
      const b = makeBench(3.0);
      b.position.set(bx, 0, zc + 11.3);
      scene.add(b);
      addCollider(bx - 1.6, bx + 1.6, zc + 11.3 - 0.45, zc + 11.3 + 0.45);
    }

    // back wall texts
    const backZ = zc - D / 2;
    const leftT = wallTextPlane(WALL_TEXT.hall2.crewLeft, 4.5, 3.8, WALL_PALETTE.darkOnLight);
    leftT.position.set(-5.75, 3.55, backZ + 0.03);
    scene.add(leftT);
    const rightT = wallTextPlane(WALL_TEXT.hall2.crewRight, 4.5, 3.8, WALL_PALETTE.darkOnLight);
    rightT.position.set(5.75, 3.55, backZ + 0.03);
    scene.add(rightT);
  }

  /* ================= HALL 3 — GRAND LINE ================= */
  {
    const zc = hallZ(3);
    // arcs on right wall
    for (let k = 0; k < 9; k++) {
      const a = ARCS[k];
      const lz = (k - 4) * 2.75;
      const tex = makeArtTexture(images['arc_' + a.id] || images.arc_eastblue, 1.72, 2.42, { seed: 90 + k, margin: 0.06, ppm: 360 });
      const { group, hit } = makeFramedArtwork({ tex, width: 1.72, height: 2.42, frame: 0.115, depth: 0.12, shadowTex, washTex, cornerSize: 0.5 });
      group.position.set(wallX('right'), 3.5, zc + lz);
      group.rotation.y = wallRot('right');
      scene.add(group);
      addExhibit(hit, a, 'art', 3);
      const plq = makePlaque(makePlaqueTexture({ title: a.title, sub: `${a.year} · ${a.chapters}` }), 1.82, 0.496);
      plq.position.set(wallX('right'), 1.67, zc + lz);
      plq.rotation.y = wallRot('right');
      scene.add(plq);
      addExhibit(plq.children[1], a, 'art', 3);
    }

    // map on left wall
    const mapTex = makeMapTexture(images.map, WALL_TEXT.hall3.mapTitle, WALL_TEXT.hall3.mapSub);
    const mapFrame = makeFramedArtwork({ tex: mapTex, width: 5.2, height: 5.2, frame: 0.17, shadowTex, washTex: null });
    mapFrame.group.position.set(wallX('left'), 3.92, zc + 5.55);
    mapFrame.group.rotation.y = wallRot('left');
    scene.add(mapFrame.group);
    addExhibit(mapFrame.hit, {
      title: 'La carte du monde de One Piece',
      sub: 'Grand Line · Calm Belt · Red Line',
      text: WALL_TEXT.hall3.map.body + " Pour naviguer, pas de boussole : un Log Pose, et beaucoup de courage.",
      img: '/img/map.png',
    }, 'art', 3);
    // spot fixtures for map
    addSpotFixture(scene, -7.3, 7.02, zc + 5.55, 1.1);

    // map text on left wall
    const mapT = wallTextPlane(WALL_TEXT.hall3.map, 4.1, 3.6, WALL_PALETTE.creamOnDark);
    mapT.position.set(wallX('left'), 3.45, zc - 4.4);
    mapT.rotation.y = wallRot('left');
    scene.add(mapT);

    // compass medallion
    const med = new THREE.Mesh(
      new THREE.PlaneGeometry(2.5, 2.5),
      new THREE.MeshBasicMaterial({ map: floorCompassTex, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    med.position.set(wallX('left') + 0.03, 4.0, zc - 10.0);
    med.rotation.y = wallRot('left');
    med.renderOrder = 2;
    scene.add(med);

    // floor compass
    const fc = new THREE.Mesh(
      new THREE.PlaneGeometry(6.6, 6.6),
      new THREE.MeshBasicMaterial({ map: floorCompassTex, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    fc.rotation.x = -Math.PI / 2;
    fc.rotation.z = Math.PI / 5;
    fc.position.set(0, 0.016, zc);
    fc.renderOrder = 1;
    scene.add(fc);

    // back wall texts
    const backZ = zc - D / 2;
    const bl = wallTextPlane(WALL_TEXT.hall3.backLeft, 4.5, 3.8, WALL_PALETTE.creamOnDark);
    bl.position.set(-5.75, 3.65, backZ + 0.03);
    scene.add(bl);
    const br = wallTextPlane(WALL_TEXT.hall3.backRight, 4.5, 3.8, WALL_PALETTE.creamOnDark);
    br.position.set(5.75, 3.65, backZ + 0.03);
    scene.add(br);
  }

  /* ================= HALL 4 — CINEMA DES ÉDITS ================= */
  {
    const zc = hallZ(4);
    const backZ = zc - D / 2;
    const slots = [
      [-6.85, 5.25], [-4.95, 5.25], [-6.85, 1.95], [-4.95, 1.95],
      [4.95, 5.25], [6.85, 5.25], [4.95, 1.95], [6.85, 1.95],
    ];
    const screenW = 1.45, screenH = 2.58;

    slots.forEach(([sx, sy], k) => {
      const item = VIDEOS[k];
      const el = document.createElement('video');
      el.preload = 'none';
      el.muted = true;
      el.loop = true;
      el.playsInline = true;
      el.crossOrigin = 'anonymous';
      el.src = item.src;
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      const vt = new THREE.VideoTexture(el);
      vt.colorSpace = THREE.SRGBColorSpace;
      vt.minFilter = THREE.LinearFilter;
      vt.magFilter = THREE.LinearFilter;
      vt.generateMipmaps = false;
      videos.push({ el, texture: vt, item });

      const { group, hit } = makeFramedArtwork({
        tex: vt, width: screenW, height: screenH, frame: 0.085, depth: 0.1,
        mat: MAT.darkMetal, lipMat: MAT.gold, shadowTex: null, washTex: null, cornerSize: 0.45,
      });
      group.position.set(sx, sy, backZ + 0.02);
      scene.add(group);
      addExhibit(hit, { ...item, img: null }, 'video', 4);

      // label under the screen
      const lab = new THREE.Mesh(
        new THREE.PlaneGeometry(1.45, 0.3625),
        new THREE.MeshBasicMaterial({ map: makeLabelTexture(item.title, item.sub), transparent: false })
      );
      lab.position.set(sx, sy === 5.25 ? 3.6 : 0.36, backZ + 0.045);
      scene.add(lab);

      // glow behind screens
      const gl = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: 0xff8c4a, transparent: true, opacity: 0.20, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      gl.scale.set(3.2, 4.2, 1);
      gl.position.set(sx, sy, backZ + 0.08);
      scene.add(gl);
    });

    // corner spot fixtures above the wall
    for (const sx of [-7.6, -4.2, 4.2, 7.6]) addSpotFixture(scene, sx, 7.05, backZ + 1.0);

    // deux banquettes : s'asseoir lance la séance de cinéma
    const seats = [];
    for (const [k, bx] of [-3.3, 3.3].entries()) {
      const b = makeBench(3.4);
      b.position.set(bx, 0, zc + 2.7);
      scene.add(b);
      addCollider(bx - 1.8, bx + 1.8, zc + 2.7 - 0.45, zc + 2.7 + 0.45);
      const seatItem = {
        title: 'Le Cinéma des Édits',
        sub: k === 0 ? 'Banquette de gauche' : 'Banquette de droite',
        text: "Prenez place : la salle s'éteint et toute la collection de montages défile sur grand écran, comme dans une vraie salle de cinéma.",
        seatIndex: k,
      };
      b.traverse((o) => { if (o.isMesh) addExhibit(o, seatItem, 'seat', 4); });
      seats.push({
        pos: new THREE.Vector3(bx, 1.2, zc + 2.52),
        look: new THREE.Vector3(0, 3.3, backZ + 0.05),
      });
    }
    cinema = { seats };

    // side texts
    for (const [side, spec] of [['left', WALL_TEXT.hall4.left], ['right', WALL_TEXT.hall4.right]]) {
      const tp = wallTextPlane(spec, 4.3, 3.5, WALL_PALETTE.goldOnDark);
      tp.position.set(wallX(side), 3.6, zc - 3.2);
      tp.rotation.y = wallRot(side);
      scene.add(tp);
    }
    // sconces
    for (const side of ['left', 'right']) {
      for (const lz of [8.5, 2.2, -8.2, -11.8]) {
        makeSconce(scene, glowTex, side === 'left' ? -HALF + 0.07 : HALF - 0.07, zc + lz, side === 'left' ? -1 : 1);
      }
    }
  }

  /* ================= HALL 5 — CHEF-D'ŒUVRE ================= */
  {
    const zc = hallZ(5);
    const backZ = zc - D / 2;

    // hero painting
    const heroTex = makeArtTexture(images.gear5, 4.2, 5.29, { seed: 111, margin: 0.05, paperA: '#f4e9d1', paperB: '#ddceb0' });
    const hero = makeFramedArtwork({ tex: heroTex, width: 4.2, height: 5.29, frame: 0.22, depth: 0.2, shadowTex, washTex: null, cornerSize: 0.7 });
    hero.group.position.set(0, 3.85, backZ + 0.02);
    scene.add(hero.group);
    const heroItem = {
      title: "L'Éveil de Nika",
      sub: 'Monkey D. Luffy — Gear 5',
      text: "Luffy éveille enfin son fruit : le Hito Hito no Mi, modèle Nika. Cheveux blanchis, nuage autour du cou, sourcil de feu : le Gear 5 transforme le combat en dessin animé joyeux. C'est la liberté faite peinture — le rêve d'un garçon devenu légende.",
      img: '/img/gear5.png',
    };
    addExhibit(hero.hit, heroItem, 'art', 5);

    // halo behind painting
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xffa050, transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    halo.scale.set(8.5, 8.5, 1);
    halo.position.set(0, 4.0, backZ + 0.06);
    scene.add(halo);

    // flanking wall texts
    const lT = wallTextPlane(WALL_TEXT.hall5.left, 3.7, 4.1, WALL_PALETTE.goldOnDark);
    lT.position.set(-5.95, 4.15, backZ + 0.04);
    scene.add(lT);
    const rT = wallTextPlane(WALL_TEXT.hall5.right, 3.7, 4.1, WALL_PALETTE.goldOnDark);
    rT.position.set(5.95, 4.15, backZ + 0.04);
    scene.add(rT);
    addSpotFixture(scene, 0, 6.98, backZ + 8.4, 1.25);

    // bench + rope barrier
    const bench = makeBench(3.3);
    bench.position.set(0, 0, zc + 5.35);
    scene.add(bench);
    addCollider(-1.8, 1.8, zc + 5.35 - 0.45, zc + 5.35 + 0.45);

    const rope = makeRopeBarrier(6.2, 3);
    rope.position.set(0, 0, zc + 2.15);
    scene.add(rope);
    addCollider(-3.3, 3.3, zc + 2.15 - 0.28, zc + 2.15 + 0.28);

    // ---- devil fruits ----
    const fruitSlots = [
      { fruit: FRUITS[0], x: -4.35, z: zc - 5.8 },   // Gomu, near the painting, left
      { fruit: FRUITS[1], x: 4.35, z: zc - 5.8 },    // Mera, near the painting, right
      { fruit: FRUITS[2], x: -6.3, z: zc + 3.4 },
      { fruit: FRUITS[3], x: 6.3, z: zc + 3.4 },
      { fruit: FRUITS[4], x: -6.3, z: zc + 8.2 },
    ];
    const domeMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, transparent: true, opacity: 0.12, roughness: 0.04, metalness: 0,
      clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 2.4, depthWrite: false,
    });
    for (const slot of fruitSlots) {
      const f = slot.fruit;
      const g = new THREE.Group();
      const baseD = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.66, 0.14, 24), MAT.marbleDark);
      baseD.position.y = 0.07;
      g.add(baseD);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.52, 0.92, 24), MAT.marble);
      shaft.position.y = 0.14 + 0.46;
      shaft.castShadow = true;
      g.add(shaft);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.48, 0.08, 24), MAT.gold);
      cap.position.y = 1.1;
      g.add(cap);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: new THREE.Color(f.colors[0]), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      glow.scale.set(1.9, 1.9, 1);
      glow.position.y = 1.45;
      g.add(glow);
      const fruit = new THREE.Mesh(
        new THREE.SphereGeometry(0.215, 36, 24),
        new THREE.MeshStandardMaterial({
          map: makeSwirlTexture(f.colors), roughness: 0.32, metalness: 0.15,
          emissive: new THREE.Color(f.colors[1]), emissiveIntensity: 0.28, envMapIntensity: 1.2,
        })
      );
      fruit.position.y = 1.42;
      g.add(fruit);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.032, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0x3a2a16, roughness: 0.7 }));
      stem.position.set(0.02, 1.66, 0);
      stem.rotation.z = -0.35;
      g.add(stem);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.44, 36, 24), domeMat);
      dome.position.y = 1.56;
      g.add(dome);
      const domeBase = new THREE.Mesh(new THREE.TorusGeometry(0.455, 0.022, 10, 48), MAT.goldBright);
      domeBase.rotation.x = Math.PI / 2;
      domeBase.position.y = 1.13;
      g.add(domeBase);

      // plaque facing the aisle
      const dir = new THREE.Vector3(0 - slot.x, 0, (zc + 4.6) - slot.z).normalize();
      const plq = makePlaque(makePlaqueTexture({ title: f.name, sub: f.type, align: 'center' }), 0.92, 0.251);
      plq.position.set(slot.x + dir.x * 0.5, 0.62, slot.z + dir.z * 0.5);
      plq.rotation.y = Math.atan2(dir.x, dir.z);
      g.add(plq);

      g.position.set(slot.x, 0, slot.z);
      // per-slot offsets
      g.position.x = slot.x;
      g.position.z = slot.z;
      // fix plaque & children placed in local coords: since g at slot, children added in local coords above used slot-absolute; rebuild by shifting
      // (children positions above are local; adjust to be relative)
      plq.position.set(dir.x * 0.5, 0.62, dir.z * 0.5);
      scene.add(g);

      addCollider(slot.x - 0.7, slot.x + 0.7, slot.z - 0.7, slot.z + 0.7);
      addExhibit(dome, f, 'fruit', 5);
      addExhibit(plq.children[1], f, 'fruit', 5);
      addSpotFixture(scene, slot.x > 0 ? slot.x - 0.9 : slot.x + 0.9, 7.02, slot.z);
    }

    // side wall: second artwork (left)
    const sideTex = makeArtTexture(images.gear5_action, 4.3, 3.225, { seed: 121, margin: 0.055, paperA: '#f2e7cf', paperB: '#dbcbac' });
    const sideArt = makeFramedArtwork({ tex: sideTex, width: 4.3, height: 3.225, frame: 0.19, shadowTex, washTex });
    const sideZ = zc + 5.0;
    sideArt.group.position.set(wallX('left'), 4.05, sideZ);
    sideArt.group.rotation.y = wallRot('left');
    scene.add(sideArt.group);
    const sideItem = {
      title: "L'Éveil", sub: 'Gear 5 — le guerrier libérateur',
      text: WALL_TEXT.hall5.sideLeft.body, img: '/img/gear5_action.png',
    };
    addExhibit(sideArt.hit, sideItem, 'art', 5);
    const sidePlq = makePlaque(makePlaqueTexture({ title: "L'Éveil", sub: 'Gear 5 · d’après Eiichiro Oda' }), 2.6, 0.71);
    sidePlq.position.set(wallX('left'), 1.6, sideZ);
    sidePlq.rotation.y = wallRot('left');
    scene.add(sidePlq);
    addExhibit(sidePlq.children[1], sideItem, 'art', 5);

    // side wall: third artwork (right) — Gol D. Roger
    const sideTexR = makeArtTexture(images.roger, 4.3, 3.225, { seed: 122, margin: 0.06, paperA: '#f2e7cf', paperB: '#dbcbac' });
    const sideArtR = makeFramedArtwork({ tex: sideTexR, width: 4.3, height: 3.225, frame: 0.19, shadowTex, washTex });
    sideArtR.group.position.set(wallX('right'), 4.05, sideZ);
    sideArtR.group.rotation.y = wallRot('right');
    scene.add(sideArtR.group);
    const rogerItem = {
      title: 'Gol D. Roger', sub: 'Le Roi des Pirates',
      text: "Celui par qui tout a commencé. En montant sur l'échafaud de Loguetown, Gol D. Roger lance ses derniers mots au monde entier : « Mon trésor ? Si vous le voulez, je vous le laisse. Cherchez-le ! » Ce jour-là, la Grande Course au One Piece commence, et des milliers de pirates prennent la mer.",
      img: '/img/roger.jpg',
    };
    addExhibit(sideArtR.hit, rogerItem, 'art', 5);
    const sidePlqR = makePlaque(makePlaqueTexture({ title: 'Gol D. Roger', sub: 'Le Roi des Pirates · 5 564 800 000 ฿' }), 2.6, 0.71);
    sidePlqR.position.set(wallX('right'), 1.6, sideZ);
    sidePlqR.rotation.y = wallRot('right');
    scene.add(sidePlqR);
    addExhibit(sidePlqR.children[1], rogerItem, 'art', 5);

    // side walls texts
    const sideL = wallTextPlane(WALL_TEXT.hall5.sideLeft, 3.9, 3.6, WALL_PALETTE.goldOnDark);
    sideL.position.set(wallX('left'), 3.8, zc - 2.2);
    sideL.rotation.y = wallRot('left');
    scene.add(sideL);
    const sideR = wallTextPlane(WALL_TEXT.hall5.sideRight, 4.1, 3.8, WALL_PALETTE.goldOnDark);
    sideR.position.set(wallX('right'), 3.9, zc + 0.2);
    sideR.rotation.y = wallRot('right');
    scene.add(sideR);
    const med = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 2.6),
      new THREE.MeshBasicMaterial({ map: floorCompassTex, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    med.position.set(wallX('right') - 0.03, 4.2, zc - 5.4);
    med.rotation.y = wallRot('right');
    med.renderOrder = 2;
    scene.add(med);

    // ---- porte de sortie : vers la plage du Sunny (mur gauche) ----
    {
      const doorZ = zc + EXIT.dz;
      const wallFace = -HALF + 0.01;
      const ow = EXIT.w, oh = EXIT.h;
      const g = new THREE.Group();

      // l'ouverture : la lumière du dehors (ciel, mer, sable) dessinée en canvas
      const c = makeCanvas(512, 900);
      const x = c.getContext('2d');
      const sky = x.createLinearGradient(0, 0, 0, 900);
      sky.addColorStop(0, '#7fb6e6');
      sky.addColorStop(0.42, '#cfe6f2');
      sky.addColorStop(0.56, '#ffe9c4');
      sky.addColorStop(0.585, '#2f86a6');
      sky.addColorStop(0.7, '#5fb7c2');
      sky.addColorStop(0.74, '#f4e3bd');
      sky.addColorStop(1, '#e9cf9c');
      x.fillStyle = sky;
      x.fillRect(0, 0, 512, 900);
      const sun = x.createRadialGradient(330, 480, 4, 330, 480, 260);
      sun.addColorStop(0, 'rgba(255,250,225,0.95)');
      sun.addColorStop(0.25, 'rgba(255,230,170,0.45)');
      sun.addColorStop(1, 'rgba(255,220,160,0)');
      x.fillStyle = sun;
      x.fillRect(0, 0, 512, 900);
      x.fillStyle = 'rgba(255,255,255,0.55)';
      for (let k = 0; k < 6; k++) x.fillRect(0, 640 + k * 9 + (k % 2) * 3, 512, 1.5);
      const view = new THREE.Mesh(
        new THREE.PlaneGeometry(ow, oh),
        new THREE.MeshBasicMaterial({ map: canvasTexture(c), color: 0xffffff, toneMapped: false })
      );
      view.position.set(0, oh / 2, 0.012);
      g.add(view);

      // encadrement de marbre, linteau et fronton dorés
      const jamb = 0.32;
      for (const sx of [-1, 1]) {
        const j = new THREE.Mesh(new THREE.BoxGeometry(jamb, oh + 0.1, 0.34), MAT.marble);
        j.position.set(sx * (ow / 2 + jamb / 2), (oh + 0.1) / 2, 0.17);
        g.add(j);
        const base = new THREE.Mesh(new THREE.BoxGeometry(jamb + 0.12, 0.34, 0.44), MAT.marbleDark);
        base.position.set(sx * (ow / 2 + jamb / 2), 0.17, 0.22);
        g.add(base);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(ow + jamb * 2 + 0.3, 0.36, 0.44), MAT.marble);
      lintel.position.set(0, oh + 0.28, 0.22);
      g.add(lintel);
      const goldBand = new THREE.Mesh(new THREE.BoxGeometry(ow + jamb * 2 + 0.32, 0.06, 0.46), MAT.gold);
      goldBand.position.set(0, oh + 0.1, 0.22);
      g.add(goldBand);
      // fronton triangulaire en marbre, clé de voûte dorée
      const pw = (ow + jamb * 2) / 2 + 0.2;
      const tri = new THREE.Shape([new THREE.Vector2(-pw, 0), new THREE.Vector2(pw, 0), new THREE.Vector2(0, 0.62)]);
      const ped = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.4, bevelEnabled: false }), MAT.marble);
      ped.position.set(0, oh + 0.46, 0.02);
      g.add(ped);
      const key = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.42, 0.5), MAT.gold);
      key.position.set(0, oh + 0.28, 0.24);
      g.add(key);

      // vantaux dorés grand ouverts vers la salle
      for (const sx of [-1, 1]) {
        const leaf = new THREE.Group();
        const panel = new THREE.Mesh(new THREE.BoxGeometry(ow / 2, oh - 0.04, 0.07), MAT.wood);
        panel.position.set(-sx * ow / 4, 0, 0);
        leaf.add(panel);
        for (const py of [-0.95, 0.75]) {
          const inset = new THREE.Mesh(new THREE.BoxGeometry(ow / 2 - 0.32, py < 0 ? 1.5 : 1.9, 0.02), MAT.gold);
          inset.position.set(-sx * ow / 4, py, 0.045 * -sx);
          leaf.add(inset);
        }
        leaf.position.set(sx * ow / 2, oh / 2, 0.06);
        leaf.rotation.y = sx * 1.25;
        g.add(leaf);
      }

      // halo de lumière du dehors
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: 0xfff0cf, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      halo.scale.set(5.6, 6.4, 1);
      halo.position.set(0, oh * 0.55, 0.5);
      g.add(halo);
      const spill = new THREE.Mesh(
        new THREE.PlaneGeometry(ow + 1.4, 3.2),
        new THREE.MeshBasicMaterial({ map: washTex, color: 0xffe9c0, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })
      );
      spill.rotation.x = -Math.PI / 2;
      spill.position.set(0, 0.012, 1.5);
      g.add(spill);

      // cartel au-dessus
      const sign = wallTextPlane({ kicker: 'Sortie', title: 'La plage du Sunny', body: 'Le Thousand Sunny mouille juste derrière cette porte.' }, 3.4, 1.05, WALL_PALETTE.goldOnDark, { align: 'center', widthPx: 1000 });
      sign.position.set(0, oh + 1.75, 0.05);
      g.add(sign);

      g.position.set(wallFace, 0, doorZ);
      g.rotation.y = Math.PI / 2;
      scene.add(g);

      addExhibit(view, {
        title: 'Sortie — La plage du Sunny',
        sub: 'Le monde ouvert',
        text: 'Une porte vers le dehors.',
      }, 'exit', 5);
      addCollider(-HALF, -HALF + 0.75, doorZ - ow / 2 - jamb - 0.2, doorZ - ow / 2);
      addCollider(-HALF, -HALF + 0.75, doorZ + ow / 2, doorZ + ow / 2 + jamb + 0.2);
    }

    // ---- la bibliothèque : cinq tomes de l'édition couleur, sur le mur droit ----
    {
      const shelfW = 3.6, shelfD = 0.44, shelfT = 0.075;
      const shelfZ = zc - 10.6;
      const shelfY = 1.52;
      const wallFace = HALF - 0.02;
      const boardX = wallFace - shelfD / 2;

      // étagère murale en bois, liseré et équerres dorés
      const board = new THREE.Mesh(new THREE.BoxGeometry(shelfD, shelfT, shelfW), MAT.wood);
      board.position.set(boardX, shelfY, shelfZ);
      board.castShadow = true;
      board.receiveShadow = true;
      scene.add(board);
      const lip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.055, shelfW), MAT.gold);
      lip.position.set(boardX - shelfD / 2 + 0.006, shelfY - 0.006, shelfZ);
      scene.add(lip);
      for (const dz of [-1.3, 1.3]) {
        const brk = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.36, 0.1), MAT.bronze);
        brk.position.set(boardX - shelfD / 2 + 0.05, shelfY - shelfT / 2 - 0.18, shelfZ + dz);
        scene.add(brk);
      }

      // lumière chaude dédiée à la bibliothèque
      const bLight = new THREE.PointLight(0xffbf7a, 7.5, 9.5, 2);
      bLight.position.set(wallFace - 1.9, 4.0, shelfZ);
      scene.add(bLight);
      makeSconce(scene, glowTex, HALF - 0.07, shelfZ + 2.1, 1);
      makeSconce(scene, glowTex, HALF - 0.07, shelfZ - 2.1, 1);

      // texte mural au-dessus de l'étagère
      const libText = wallTextPlane(WALL_TEXT.hall5.library, 3.6, 2.3, WALL_PALETTE.goldOnDark);
      libText.position.set(HALF - 0.05, 4.62, shelfZ);
      libText.rotation.y = wallRot('right');
      scene.add(libText);

      // cartel sous l'étagère
      const libPlq = makePlaque(makePlaqueTexture({ title: 'La Bibliothèque', sub: 'One Piece · édition couleur · tomes 1 à 5', align: 'center' }), 1.9, 0.52);
      libPlq.position.set(HALF - 0.06, 1.08, shelfZ);
      libPlq.rotation.y = wallRot('right');
      scene.add(libPlq);

      // les cinq volumes
      const topY = shelfY + shelfT / 2;
      const gapB = 0.05;
      const dims = BOOKS.map((b, k) => ({
        th: 0.27 + ((k * 7) % 3) * 0.024,
        h: 1.5 - ((k * 5) % 3) * 0.045,
        d: 0.33 + ((k + 1) % 2) * 0.025,
      }));
      const totalW = dims.reduce((s, d) => s + d.th, 0) + gapB * (BOOKS.length - 1);
      let cursor = shelfZ - totalW / 2;
      const pagesMat = new THREE.MeshStandardMaterial({ color: 0xe9dfc6, roughness: 0.88 });
      const slabMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });

      BOOKS.forEach((b, k) => {
        const dm = dims[k];
        cursor += dm.th / 2;
        const g = new THREE.Group();
        g.position.set(boardX - 0.025, topY, cursor);
        const coverMat = new THREE.MeshStandardMaterial({
          map: makeBookCoverTexture({ num: b.id, color: b.color, color2: b.color2 }),
          roughness: 0.6, metalness: 0.06, envMapIntensity: 0.8,
        });
        const spineMat = new THREE.MeshStandardMaterial({
          map: makeBookSpineTexture({ num: b.id, color: b.color, color2: b.color2 }),
          roughness: 0.56, metalness: 0.06, envMapIntensity: 0.8,
        });
        // BoxGeometry : +X arrière, -X reliure, +Y tête, -Y pied, ±Z plats
        const book = new THREE.Mesh(
          new THREE.BoxGeometry(dm.d, dm.h, dm.th),
          [pagesMat, spineMat, pagesMat, coverMat, coverMat, coverMat]
        );
        book.position.y = dm.h / 2;
        book.castShadow = true;
        g.add(book);
        const head = new THREE.Mesh(new THREE.BoxGeometry(dm.d + 0.012, 0.018, dm.th + 0.012), MAT.gold);
        head.position.y = dm.h + 0.009;
        g.add(head);
        scene.add(g);

        const exItem = {
          title: `Tome ${b.id} — ${b.name}`,
          sub: `${b.sub} · ${b.pages} pages`,
          text: "Un volume de l'édition couleur de One Piece, relié pour la bibliothèque du musée. Ouvrez-le pour tourner les pages.",
          bookIndex: k,
        };
        // zone de clic généreuse devant la reliure
        const slab = new THREE.Mesh(new THREE.BoxGeometry(0.5, dm.h + 0.28, dm.th + 0.03), slabMat);
        slab.position.set(g.position.x - 0.03, topY + dm.h / 2, cursor);
        scene.add(slab);
        addExhibit(slab, exItem, 'book', 5);

        cursor += dm.th / 2 + gapB;
      });
    }

    // gold rosette on ceiling around the spot
    const rosette = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 10, 48), MAT.gold);
    rosette.rotation.x = Math.PI / 2;
    rosette.position.set(0, H - 0.06, backZ + 8.4);
    scene.add(rosette);
  }

  /* ================= LIGHTS ================= */
  scene.add(new THREE.HemisphereLight(0xfff0dc, 0x241a14, 0.30));

  const roomLights = [
    { z: hallZ(0), intensity: 24, color: 0xffe5c2 },
    { z: hallZ(1), intensity: 17, color: 0xffd9b2 },
    { z: hallZ(2), intensity: 26, color: 0xffe8c8 },
    { z: hallZ(3), intensity: 17, color: 0xffd8ae },
    { z: hallZ(4), intensity: 6, color: 0xffb070 },
    { z: hallZ(5), intensity: 5, color: 0xff9070 },
  ];
  for (const l of roomLights) {
    const pl = new THREE.PointLight(l.color, l.intensity, 32, 2);
    pl.position.set(0, 5.7, l.z);
    scene.add(pl);
  }
  // extra fills
  const fill0 = new THREE.PointLight(0xffe2c0, 10, 22, 2);
  fill0.position.set(0, 5.2, hallZ(0) - 7.5);
  scene.add(fill0);
  const fill2 = new THREE.PointLight(0xffe2c0, 11, 22, 2);
  fill2.position.set(0, 5.2, hallZ(2) - 7.5);
  scene.add(fill2);
  const fill3 = new THREE.PointLight(0xffe0ba, 9, 22, 2);
  fill3.position.set(0, 5.2, hallZ(3) - 7.5);
  scene.add(fill3);

  // treasure lights
  const tLight = new THREE.PointLight(0xffb050, 12, 13, 2);
  tLight.position.set(3.9, 2.3, 0.35);
  scene.add(tLight);
  const tSpot = new THREE.SpotLight(0xffd49a, 70, 20, 0.34, 0.6, 1.6);
  tSpot.position.set(3.9, 7.0, 2.6);
  tSpot.target.position.set(3.9, 1.6, 0);
  tSpot.castShadow = true;
  tSpot.shadow.mapSize.set(1024, 1024);
  tSpot.shadow.camera.near = 2;
  tSpot.shadow.camera.far = 18;
  tSpot.shadow.bias = -0.0006;
  scene.add(tSpot, tSpot.target);

  // cinema screen glow
  for (const sx of [-5.9, 5.9]) {
    const pl = new THREE.PointLight(0xff9a5c, 7, 11, 2);
    pl.position.set(sx, 2.7, hallZ(4) - D / 2 + 1.5);
    scene.add(pl);
  }

  // masterpiece hero light
  const heroSpot = new THREE.SpotLight(0xffe3b6, 190, 28, 0.36, 0.55, 1.5);
  heroSpot.position.set(0, 6.9, hallZ(5) - D / 2 + 8.6);
  heroSpot.target.position.set(0, 3.7, hallZ(5) - D / 2 + 0.3);
  heroSpot.castShadow = true;
  heroSpot.shadow.mapSize.set(2048, 2048);
  heroSpot.shadow.camera.near = 4;
  heroSpot.shadow.camera.far = 22;
  heroSpot.shadow.bias = -0.0005;
  scene.add(heroSpot, heroSpot.target);

  const fruitGlow = new THREE.PointLight(0xff9a60, 6, 12, 2);
  fruitGlow.position.set(0, 3.4, hallZ(5) - 2.0);
  scene.add(fruitGlow);

  // side wall artworks glow (hall VI)
  for (const sx of [-7.3, 7.3]) {
    const sl = new THREE.PointLight(0xffd9a8, 13, 11, 2);
    sl.position.set(sx, 4.5, hallZ(5) + 5.0);
    scene.add(sl);
  }

  /* ================= DUST ================= */
  const dustCount = 800;
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeed = new Float32Array(dustCount);
  let seed = 12345;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = -8 + rand() * 16;
    dustPos[i * 3 + 1] = 0.3 + rand() * 6.4;
    dustPos[i * 3 + 2] = 12 - rand() * 160;
    dustSeed[i] = rand() * 100;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    map: dustTex, size: 0.055, transparent: true, opacity: 0.55, depthWrite: false,
    blending: THREE.AdditiveBlending, color: 0xffe2b8, sizeAttenuation: true,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);

  /* ================= TICKERS ================= */
  const tick = (dt, t) => {
    if (animated.gem) {
      animated.gem.rotation.y += dt * 0.55;
      animated.gem.rotation.x += dt * 0.22;
      animated.gem.position.y = 1.98 + Math.sin(t * 1.2) * 0.06;
      animated.ring1.rotation.z += dt * 0.5;
      animated.ring2.rotation.z -= dt * 0.35;
    }
    // dust drift
    const arr = dustGeo.attributes.position.array;
    for (let i = 0; i < dustCount; i++) {
      const s = dustSeed[i];
      arr[i * 3 + 1] += Math.sin(t * 0.25 + s) * dt * 0.035 + dt * 0.012;
      arr[i * 3] += Math.cos(t * 0.18 + s * 1.7) * dt * 0.03;
      if (arr[i * 3 + 1] > 6.9) arr[i * 3 + 1] = 0.25;
    }
    dustGeo.attributes.position.needsUpdate = true;
  };

  /* ================= FUSION ================= */
  mergeStaticMeshes(scene, new Set([...interactives, animated.gem, animated.ring1, animated.ring2]));

  return { interactives, videos, cinema, colliders, tick, heroSpot, tSpot };
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCanvas, canvasTexture, MAT, rng } from '../gfx.js';
import { buildSunny } from './sunny.js';
import { SHIPS } from '../data.js';

/*
 * Monde ouvert, premier chapitre : la plage où mouille le Thousand Sunny.
 *
 * Repère : la mer s'étend vers -Z, la plage remonte vers +Z, l'eau est à y = 0.
 * Le relief est une fonction analytique (groundHeight) partagée entre le CPU
 * (marche, collisions, placement) et le shader de l'océan (écume, transparence),
 * ce qui garde le rivage parfaitement cohérent sans lecture de texture.
 */

const SUN_DIR = new THREE.Vector3(-0.6, 0.38, 0.7).normalize();
const SUNNY_POS = new THREE.Vector3(15, 0, -50);
const PORTAL_POS = new THREE.Vector3(0, 0, 21);
const BOUNDS = { x: 122, zBack: 50, wade: -0.85 };

/* ------------------------------------------------------------------ */
/*  Relief                                                             */
/* ------------------------------------------------------------------ */
const GROUND_GLSL = /* glsl */`
  float shoreZ(float x) { return -3.5 * sin(x * 0.045) - 1.8 * sin(x * 0.11 + 1.3); }
  float groundHeight(vec2 p) {
    float d = p.y - shoreZ(p.x);
    float base = d >= 0.0 ? 0.06 * d : -3.0 * (1.0 - exp(0.02 * d));
    float dune = smoothstep(22.0, 48.0, d) * (1.8 + 0.6 * sin(p.x * 0.07) + 0.4 * sin(p.x * 0.19 + p.y * 0.11));
    return base + dune;
  }
`;
const shoreZ = (x) => -3.5 * Math.sin(x * 0.045) - 1.8 * Math.sin(x * 0.11 + 1.3);
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function groundHeight(x, z) {
  const d = z - shoreZ(x);
  const base = d >= 0 ? 0.06 * d : -3.0 * (1 - Math.exp(0.02 * d));
  const dune = smoothstep(22, 48, d) * (1.8 + 0.6 * Math.sin(x * 0.07) + 0.4 * Math.sin(x * 0.19 + z * 0.11));
  return base + dune;
}

/* ------------------------------------------------------------------ */
/*  Textures                                                           */
/* ------------------------------------------------------------------ */
function sandTexture() {
  const c = makeCanvas(512, 512);
  const x = c.getContext('2d');
  x.fillStyle = '#d9c09a';
  x.fillRect(0, 0, 512, 512);
  const r = rng(77);
  for (let i = 0; i < 26000; i++) {
    const v = r();
    x.fillStyle = v > 0.6 ? 'rgba(255,245,225,0.35)' : v > 0.25 ? 'rgba(150,120,85,0.22)' : 'rgba(90,70,50,0.25)';
    x.fillRect(r() * 512, r() * 512, 1 + r() * 1.4, 1 + r() * 1.4);
  }
  return canvasTexture(c, { repeat: [90, 45] });
}

function frondTexture() {
  const c = makeCanvas(128, 512);
  const x = c.getContext('2d');
  x.clearRect(0, 0, 128, 512);
  // folioles obliques de part et d'autre de la nervure
  for (let i = 0; i < 46; i++) {
    const y = 18 + i * 10.6;
    const len = 58 * Math.sin(Math.min(1, (i + 2) / 48) * Math.PI) + 6;
    const g = x.createLinearGradient(64, y, 64 + len, y + 26);
    g.addColorStop(0, '#3f7a2a');
    g.addColorStop(1, '#79a83f');
    x.strokeStyle = g;
    x.lineWidth = 4.2;
    x.lineCap = 'round';
    for (const s of [-1, 1]) {
      x.beginPath();
      x.moveTo(64, y);
      x.quadraticCurveTo(64 + s * len * 0.5, y + 6, 64 + s * len, y + 26);
      x.stroke();
    }
  }
  x.strokeStyle = '#5b6b2a';
  x.lineWidth = 5;
  x.beginPath(); x.moveTo(64, 8); x.lineTo(64, 504); x.stroke();
  return canvasTexture(c);
}

function portalViewTexture() {
  const c = makeCanvas(256, 420);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(128, 260, 10, 128, 260, 300);
  g.addColorStop(0, '#fff1cf');
  g.addColorStop(0.35, '#f0c77e');
  g.addColorStop(0.75, '#8a5a2a');
  g.addColorStop(1, '#2a1a0e');
  x.fillStyle = g;
  x.fillRect(0, 0, 256, 420);
  // perspective de couloir doré
  x.strokeStyle = 'rgba(255,230,170,0.55)';
  x.lineWidth = 3;
  for (let k = 0; k < 4; k++) {
    const w = 210 - k * 50, h = 360 - k * 86;
    x.strokeRect(128 - w / 2, 395 - h, w, h);
  }
  return canvasTexture(c);
}

/* ------------------------------------------------------------------ */
/*  Ciel : dôme dégradé (zénith → horizon) + halo solaire              */
/* ------------------------------------------------------------------ */
const SKY = { zenith: new THREE.Color(0x2f6fc0), mid: new THREE.Color(0x7fb3e3), horizon: new THREE.Color(0xdcecf2) };
function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    uniforms: {
      uZenith: { value: SKY.zenith }, uMid: { value: SKY.mid }, uHorizon: { value: SKY.horizon },
      uSunDir: { value: SUN_DIR.clone() },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;   // toujours au fond
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 uZenith, uMid, uHorizon, uSunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.18, h));
        col = mix(col, uZenith, smoothstep(0.18, 0.75, h));
        float s = max(dot(d, uSunDir), 0.0);
        col += vec3(1.0, 0.9, 0.7) * (pow(s, 6.0) * 0.18 + pow(s, 900.0) * 4.0);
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
/*  Océan                                                              */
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
      uSunColor: { value: new THREE.Color(1.0, 0.92, 0.78) },
      uZenith: { value: SKY.mid.clone() },
      uHorizon: { value: SKY.horizon.clone() },
      uDeep: { value: new THREE.Color(0x0b4a6b) },
      uShallow: { value: new THREE.Color(0x3fc0c0) },
      uFog: { value: fogColor.clone() },
    },
    vertexShader: /* glsl */`
      uniform float uTime;
      varying vec3 vWorld;
      void main() {
        vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
        // houle longue (déplacement) atténuée près du rivage pour garder un trait de côte net
        float shoreFade = smoothstep(-6.0, -40.0, p.z);
        float h = 0.0;
        h += 0.22 * sin(dot(p.xz, vec2(0.08, 0.6)) * 0.12 + uTime * 0.9);
        h += 0.12 * sin(dot(p.xz, vec2(-0.5, 0.86)) * 0.09 + uTime * 0.7);
        h += 0.08 * sin(dot(p.xz, vec2(0.9, 0.4)) * 0.17 + uTime * 1.3);
        p.y += h * (0.25 + 0.75 * shoreFade);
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
        g += waveGrad(p, vec2(0.1, 1.0), 0.12, 0.22, 0.9);
        g += waveGrad(p, vec2(-0.6, 1.0), 0.21, 0.10, 1.1);
        g += waveGrad(p, vec2(1.0, 0.3), 0.37, 0.06, 1.6);
        g += waveGrad(p, vec2(0.7, -0.4), 0.9, 0.03, 2.3) * detail;
        g += waveGrad(p, vec2(-0.3, -0.9), 1.7, 0.016, 3.1) * detail;
        g += waveGrad(p, vec2(0.95, 0.6), 3.1, 0.008, 4.0) * detail;
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));

        vec3 v = normalize(cameraPosition - vWorld);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 r = reflect(-v, n);
        vec3 sky = mix(uHorizon, uZenith, clamp(r.y * 1.8, 0.0, 1.0));
        float spec = pow(max(dot(r, uSunDir), 0.0), 260.0) * 6.0 + pow(max(dot(r, uSunDir), 0.0), 40.0) * 0.25;

        float depth = max(0.0, -groundHeight(p)) - (vWorld.y);
        depth = max(depth, 0.0);
        vec3 body = mix(uDeep, uShallow, exp(-depth * 0.55));
        vec3 col = mix(body, sky, fres) + uSunColor * spec;

        // écume : bande au bord + lignes de ressac qui montent et descendent
        float d = p.y - shoreZ(p.x);
        float breakup = sin(p.x * 0.31 + p.y * 0.7) * sin(p.x * 0.17 - uTime * 0.4) * 0.5 + 0.5;
        float swash = sin(d * 0.75 + uTime * 1.1 + sin(p.x * 0.09) * 2.4) * 0.5 + 0.5;
        float foam = smoothstep(0.32, 0.0, depth) * (0.45 + 0.55 * swash * breakup);
        foam += smoothstep(0.8, 0.55, depth) * smoothstep(0.82, 1.0, swash) * breakup * 0.45;
        col = mix(col, vec3(0.97, 0.98, 0.96), clamp(foam, 0.0, 1.0));

        float alpha = clamp(0.35 + depth * 1.6 + fres * 0.5 + foam, 0.0, 1.0);

        float fog = 1.0 - exp(-pow(dist * 0.0013, 1.6));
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
/*  Sol                                                                */
/* ------------------------------------------------------------------ */
function makeSand() {
  const geo = new THREE.PlaneGeometry(320, 190, 220, 130);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, -25);   // z ∈ [-120, 70]
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const dry = new THREE.Color(0xfbe8c4);
  const wet = new THREE.Color(0xa88a63);
  const under = new THREE.Color(0x8f9a7e);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = groundHeight(x, z);
    pos.setY(i, h);
    const d = z - shoreZ(x);
    if (d < 0) tmp.copy(wet).lerp(under, smoothstep(0, -18, d));
    else tmp.copy(wet).lerp(dry, smoothstep(0.5, 6, d));
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: sandTexture(), vertexColors: true, roughness: 0.96, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/* ------------------------------------------------------------------ */
/*  Palmiers (instanciés : 2 draw calls pour toute la cocoteraie)      */
/* ------------------------------------------------------------------ */
function palmGeometries() {
  // tronc courbé et effilé, anneaux marqués
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.5, 3, 0),
    new THREE.Vector3(1.6, 6, 0), new THREE.Vector3(3.2, 8.6, 0),
  ]);
  const RINGS = 28, SEG = 8;
  const frames = curve.computeFrenetFrames(RINGS, false);
  const pos = [], nor = [], col = [], idx = [];
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i <= RINGS; i++) {
    const t = i / RINGS;
    curve.getPointAt(t, P);
    const r = 0.34 * (1 - 0.45 * t) * (i % 2 ? 1.0 : 1.08);
    const shade = i % 2 ? 0.78 : 1.0;
    for (let j = 0; j <= SEG; j++) {
      const a = (j / SEG) * Math.PI * 2;
      N.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a));
      pos.push(P.x + N.x * r, P.y + N.y * r, P.z + N.z * r);
      nor.push(N.x, N.y, N.z);
      col.push(0.55 * shade, 0.42 * shade, 0.3 * shade);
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

  // couronne : 9 palmes arquées + noix de coco
  const fronds = [];
  const FL = 4.2;
  for (let k = 0; k < 9; k++) {
    const g = new THREE.PlaneGeometry(1.5, FL, 1, 10);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const s = p.getY(i) / FL + 0.5;      // 0 à la base, 1 au bout
      const along = s * FL;
      p.setXYZ(i, p.getX(i) * (0.35 + 0.65 * Math.sin(Math.min(1, s * 1.2) * Math.PI * 0.9)), 0.6 * along - 0.55 * along * along / FL * 1.6, along);
    }
    g.computeVertexNormals();
    g.rotateY((k / 9) * Math.PI * 2 + (k % 2) * 0.2);
    g.rotateX(0);
    fronds.push(g);
  }
  const crown = mergeGeometries(fronds);
  crown.translate(top.x, top.y, top.z);
  const nuts = [];
  for (let k = 0; k < 3; k++) {
    const s = new THREE.SphereGeometry(0.2, 10, 8);
    const a = k * 2.1;
    s.translate(top.x + Math.cos(a) * 0.25, top.y - 0.25, top.z + Math.sin(a) * 0.25);
    nuts.push(s);
  }
  return { trunk, crown, nuts: mergeGeometries(nuts), top };
}

function makePalms(colliders) {
  const { trunk, crown, nuts } = palmGeometries();
  const r = rng(2024);
  const spots = [];
  for (let i = 0; spots.length < 26 && i < 400; i++) {
    const x = -110 + r() * 220;
    const d = 16 + r() * 26;
    const z = shoreZ(x) + d;
    if (Math.abs(x - PORTAL_POS.x) < 9 && Math.abs(z - PORTAL_POS.z) < 9) continue;
    if (Math.abs(x) < 7 && z < 22) continue;   // couloir d'arrivée dégagé
    if (spots.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < 36)) continue;
    spots.push({ x, z });
  }
  // petit bosquet près de l'arrivée et palmiers penchés sur l'eau pour cadrer la vue
  spots.push({ x: -10.5, z: 17 }, { x: 11.5, z: 19.5 }, { x: -16, z: 23 });
  spots.push({ x: -12.5, z: 4.5 }, { x: -17.5, z: 8 }, { x: 34, z: shoreZ(34) + 10 }, { x: 42, z: shoreZ(42) + 14 });

  const trunkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const frondMat = new THREE.MeshStandardMaterial({ map: frondTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75 });
  const nutMat = new THREE.MeshStandardMaterial({ color: 0x5a4020, roughness: 0.7 });
  const n = spots.length;
  const trunks = new THREE.InstancedMesh(trunk, trunkMat, n);
  const crowns = new THREE.InstancedMesh(crown, frondMat, n);
  const nutsM = new THREE.InstancedMesh(nuts, nutMat, n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  spots.forEach((sp, i) => {
    const sc = 0.85 + r() * 0.45;
    // les palmiers se penchent globalement vers la mer
    q.setFromEuler(new THREE.Euler(0, Math.PI / 2 + (r() - 0.5) * 1.6, 0));
    s.set(sc, sc, sc);
    p.set(sp.x, groundHeight(sp.x, sp.z) - 0.2, sp.z);
    m.compose(p, q, s);
    trunks.setMatrixAt(i, m);
    crowns.setMatrixAt(i, m);
    nutsM.setMatrixAt(i, m);
    colliders.push({ x: sp.x, z: sp.z, r: 0.55 * sc });
  });
  for (const im of [trunks, crowns, nutsM]) {
    im.castShadow = true;
    im.receiveShadow = false;
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
  }
  return [trunks, crowns, nutsM];
}

/* ------------------------------------------------------------------ */
/*  Rochers, falaises, îles lointaines                                 */
/* ------------------------------------------------------------------ */
function rockGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  const r = rng(seed);
  const cache = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!cache.has(key)) cache.set(key, 0.78 + r() * 0.42);
    const k = cache.get(key);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

function makeRocks(colliders) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x7d7468, roughness: 0.92, flatShading: true });
  const list = [];
  const r = rng(99);
  // rochers épars au bord de l'eau
  for (let i = 0; i < 22; i++) {
    const x = -105 + r() * 210;
    if (Math.abs(x) < 12) continue;
    const z = shoreZ(x) - 2 + r() * 9;
    const sc = 0.5 + r() * 1.6;
    list.push({ x, z, sc, sy: 0.7 + r() * 0.5, ry: r() * 6 });
  }
  // deux caps rocheux qui ferment la crique
  for (const side of [-1, 1]) {
    for (let k = 0; k < 14; k++) {
      const x = side * (112 + r() * 34);
      const z = -70 + k * 9 + r() * 6;
      list.push({ x, z, sc: 7 + r() * 9, sy: 1.1 + r() * 0.8, ry: r() * 6 });
    }
  }
  const geo = rockGeometry(5);
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  list.forEach((o, i) => {
    q.setFromEuler(new THREE.Euler(0, o.ry, 0));
    s.set(o.sc, o.sc * o.sy, o.sc * (0.8 + (i % 3) * 0.15));
    p.set(o.x, groundHeight(o.x, o.z) - o.sc * 0.25, o.z);
    m.compose(p, q, s);
    im.setMatrixAt(i, m);
    if (o.sc < 5) colliders.push({ x: o.x, z: o.z, r: o.sc * 0.95 });
  });
  im.castShadow = true;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

function makeIslands() {
  const g = new THREE.Group();
  const green = new THREE.MeshStandardMaterial({ color: 0x4d7a3e, roughness: 1, flatShading: true });
  const rock = new THREE.MeshStandardMaterial({ color: 0x7a7365, roughness: 1, flatShading: true });
  // îles lointaines : rochers déformés, très aplatis, coiffés de végétation
  const add = (x, z, r, h, seed) => {
    const base = new THREE.Mesh(rockGeometry(seed), rock);
    base.scale.set(r, h * 0.55, r * 0.7);
    base.position.set(x, h * 0.12 - 3, z);
    g.add(base);
    const top = new THREE.Mesh(rockGeometry(seed + 1), green);
    top.scale.set(r * 0.82, h, r * 0.58);
    top.position.set(x + r * 0.08, h * 0.2, z);
    g.add(top);
  };
  add(-270, -520, 70, 46, 11);
  add(-190, -560, 32, 22, 21);
  add(330, -650, 95, 40, 31);
  add(110, -860, 55, 70, 41);
  return g;
}

/* ------------------------------------------------------------------ */
/*  Porte de retour vers le musée                                      */
/* ------------------------------------------------------------------ */
function makePortal(glowTex) {
  const g = new THREE.Group();
  const ow = 2.5, oh = 3.9, jamb = 0.34;
  const view = new THREE.Mesh(
    new THREE.PlaneGeometry(ow, oh),
    new THREE.MeshBasicMaterial({ map: portalViewTexture(), toneMapped: false })
  );
  view.position.set(0, oh / 2, 0);
  g.add(view);
  const back = new THREE.Mesh(new THREE.BoxGeometry(ow + jamb * 2, oh + 0.5, 0.3), MAT.marble);
  back.position.set(0, (oh + 0.5) / 2, -0.17);
  g.add(back);
  for (const sx of [-1, 1]) {
    const j = new THREE.Mesh(new THREE.BoxGeometry(jamb, oh + 0.1, 0.5), MAT.marble);
    j.position.set(sx * (ow / 2 + jamb / 2), (oh + 0.1) / 2, 0.05);
    g.add(j);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(ow + jamb * 2 + 0.3, 0.38, 0.6), MAT.marble);
  lintel.position.set(0, oh + 0.3, 0.05);
  g.add(lintel);
  const band = new THREE.Mesh(new THREE.BoxGeometry(ow + jamb * 2 + 0.32, 0.06, 0.62), MAT.gold);
  band.position.set(0, oh + 0.1, 0.05);
  g.add(band);
  const step = new THREE.Mesh(new THREE.BoxGeometry(ow + jamb * 2 + 0.6, 0.22, 1.2), MAT.marble);
  step.position.set(0, 0.0, 0.3);
  g.add(step);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  halo.scale.set(5, 6, 1);
  halo.position.set(0, oh * 0.55, 0.4);
  g.add(halo);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  view.castShadow = false;
  return { group: g, hit: view };
}

function makeGlowTex() {
  const c = makeCanvas(128, 128);
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,240,210,1)');
  g.addColorStop(0.4, 'rgba(255,210,150,0.35)');
  g.addColorStop(1, 'rgba(255,200,140,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  return canvasTexture(c);
}

/* ------------------------------------------------------------------ */
/*  Barque : du rivage au flanc du Sunny                               */
/* ------------------------------------------------------------------ */
function makeRowboat() {
  const wood = new THREE.MeshStandardMaterial({ color: 0x8c5a2c, roughness: 0.78, side: THREE.DoubleSide });
  const inner = new THREE.MeshStandardMaterial({ color: 0x5e3b1d, roughness: 0.85 });
  const g = new THREE.Group();

  // coque : demi-ellipsoïde ouverte (proue vers +X)
  const hullGeo = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  hullGeo.scale(2.3, 0.62, 0.95);
  const hull = new THREE.Mesh(hullGeo, wood);
  hull.position.y = 0.5;
  g.add(hull);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 6, 40), new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.6 }));
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(2.3, 0.95, 1);
  rim.position.y = 0.5;
  g.add(rim);
  const benches = [];
  for (const x of [-1.1, 0.15, 1.2]) {
    const b = new THREE.BoxGeometry(0.34, 0.06, 1.6 * Math.sqrt(1 - (x / 2.3) ** 2));
    b.translate(x, 0.36, 0);
    benches.push(b);
  }
  g.add(new THREE.Mesh(mergeGeometries(benches), inner));

  // rames montées sur des pivots (animées pendant la traversée)
  const oars = [];
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(0.15, 0.55, side * 0.92);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.8, 6), wood);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = side * 0.9;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.03, 0.7), wood);
    blade.position.z = side * 2.15;
    pivot.add(shaft, blade);
    pivot.userData.side = side;
    g.add(pivot);
    oars.push(pivot);
  }
  const setOars = (phase, rowing) => {
    for (const o of oars) {
      const sd = o.userData.side;
      if (!rowing) { o.rotation.set(0, sd * 0.5, sd * 0.32); continue; }
      o.rotation.y = sd * Math.sin(phase) * 0.55;
      o.rotation.z = sd * (0.22 + Math.max(0, Math.cos(phase)) * 0.22);
    }
  };
  setOars(0, false);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, hit: hull, setOars };
}

/* ------------------------------------------------------------------ */
/*  Mouettes                                                           */
/* ------------------------------------------------------------------ */
function makeGulls() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0, -0.9, 0.25, -0.3, -0.15, 0, 0.25,
    0, 0, 0, 0.15, 0, 0.25, 0.9, 0.25, -0.3,
  ], 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshBasicMaterial({ color: 0xf6f3ec, side: THREE.DoubleSide });
  const gulls = [];
  const r = rng(5);
  const group = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const m = new THREE.Mesh(geo, mat);
    m.userData = { rad: 10 + r() * 22, h: 16 + r() * 12, sp: 0.12 + r() * 0.12, ph: r() * 6.28, cx: SUNNY_POS.x - 6 + r() * 12, cz: SUNNY_POS.z + 8 + r() * 14 };
    group.add(m);
    gulls.push(m);
  }
  const tick = (t) => {
    for (const m of gulls) {
      const u = m.userData;
      const a = u.ph + t * u.sp;
      m.position.set(u.cx + Math.cos(a) * u.rad, u.h + Math.sin(t * 0.7 + u.ph) * 1.2, u.cz + Math.sin(a) * u.rad);
      m.rotation.set(0, -a, 0);
      m.scale.set(1.3, 1 + Math.sin(t * 6 + u.ph) * 0.9, 1.3);
    }
  };
  return { group, tick };
}

/* ------------------------------------------------------------------ */
/*  Construction                                                       */
/* ------------------------------------------------------------------ */
export function createBeach(renderer) {
  const scene = new THREE.Scene();
  const fogColor = new THREE.Color(0xd6e8ef);
  scene.fog = new THREE.Fog(fogColor, 260, 1500);

  // ciel + éclairage d'ambiance (IBL) dérivé de ce même ciel
  const sky = makeSky();
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(makeSky());
  const envRT = pmrem.fromScene(envScene, 0, 1, 3000);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.6;
  pmrem.dispose();
  envScene.children[0].geometry.dispose();
  envScene.children[0].material.dispose();

  const sun = new THREE.DirectionalLight(0xffe7c4, 2.6);
  sun.position.copy(SUN_DIR).multiplyScalar(120);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -85; sc.right = 85; sc.top = 85; sc.bottom = -85; sc.near = 20; sc.far = 300;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0xcfe6ff, 0xe0c497, 0.85));

  const colliders = [];
  const interactives = [];

  scene.add(makeSand());
  scene.add(makeOcean(fogColor));
  const ocean = scene.children[scene.children.length - 1];
  for (const m of makePalms(colliders)) scene.add(m);
  scene.add(makeRocks(colliders));
  scene.add(makeIslands());

  // le Thousand Sunny, au mouillage
  const sunny = buildSunny();
  const heading = new THREE.Vector3(-0.9, 0, 0.45).normalize();
  sunny.group.rotation.order = 'YXZ';
  const baseYaw = Math.atan2(-heading.z, heading.x);
  sunny.group.position.copy(SUNNY_POS);
  scene.add(sunny.group);
  const sunnyInfo = SHIPS.find((s) => s.id === 'sunny');
  sunny.hit.userData.exhibit = { ...sunnyInfo, kind: 'art' };
  interactives.push(sunny.hit);

  // porte du musée, plantée dans le sable, ouverte vers la mer
  const glowTex = makeGlowTex();
  const portal = makePortal(glowTex);
  portal.group.position.set(PORTAL_POS.x, groundHeight(PORTAL_POS.x, PORTAL_POS.z), PORTAL_POS.z);
  portal.group.rotation.y = Math.PI;
  scene.add(portal.group);
  portal.hit.userData.exhibit = { title: 'Le Musée des Grands Lignes', sub: 'Retour', kind: 'portal' };
  interactives.push(portal.hit);

  const gulls = makeGulls();
  scene.add(gulls.group);

  // pose « au repos » du navire (sans houle) : sert à tracer la route de la barque
  const shipRest = new THREE.Object3D();
  shipRest.position.copy(SUNNY_POS);
  shipRest.rotation.set(0, baseYaw, 0, 'YXZ');
  shipRest.updateMatrixWorld(true);
  const deck = sunny.deck;

  // la barque et sa route : rivage → large → le long du flanc bâbord du Sunny
  const rowboat = makeRowboat();
  scene.add(rowboat.group);
  const shoreX = 6;
  const shorePos = new THREE.Vector3(shoreX, 0, shoreZ(shoreX) - 3.6);
  const dockPos = shipRest.localToWorld(deck.dock(new THREE.Vector3()));
  const shipFwd = new THREE.Vector3(1, 0, 0).applyQuaternion(shipRest.quaternion);
  const approach = dockPos.clone().addScaledVector(shipFwd, -7).add(new THREE.Vector3(0, 0, 0));
  const route = new THREE.CatmullRomCurve3([
    shorePos.clone(),
    shorePos.clone().add(new THREE.Vector3(1.5, 0, -6)),
    shorePos.clone().lerp(approach, 0.55).add(new THREE.Vector3(-4, 0, 0)),
    approach,
    dockPos.clone().addScaledVector(shipFwd, -1.5),
    dockPos,
  ], false, 'centripetal');
  const boat = { t: 0, rowing: false };
  const boatTan = new THREE.Vector3();
  const boatSeatLocal = new THREE.Vector3(-1.1, 1.45, 0);
  rowboat.hit.userData.exhibit = { title: 'La barque', sub: 'Vers le Thousand Sunny', kind: 'boat' };
  lionHitSetup();
  function lionHitSetup() {
    sunny.lionHit.userData.exhibit = { title: 'La tête du lion', sub: 'La place préférée de Luffy', kind: 'lion' };
  }

  /* ---------------- API ---------------- */
  const onShore = [sunny.hit, portal.hit, rowboat.hit];
  const onDeck = [sunny.lionHit, rowboat.hit];
  interactives.length = 0;
  interactives.push(...onShore);
  let aboard = false;
  function setAboard(v) {
    aboard = v;
    interactives.length = 0;
    interactives.push(...(v ? onDeck : onShore));
    rowboat.hit.userData.exhibit.sub = v ? 'Retour à la plage' : 'Vers le Thousand Sunny';
  }

  const PORTAL_R = { x: 2.2, z: 0.9 };
  function blocked(x, z) {
    if (Math.abs(x) > BOUNDS.x || z > BOUNDS.zBack) return true;
    if (groundHeight(x, z) < BOUNDS.wade) return true;
    if (Math.abs(x - PORTAL_POS.x) < PORTAL_R.x && Math.abs(z - PORTAL_POS.z) < PORTAL_R.z) return true;
    for (const c of colliders) {
      const dx = x - c.x, dz = z - c.z;
      if (dx * dx + dz * dz < (c.r + 0.3) ** 2) return true;
    }
    // la barque amarrée au rivage
    if (boat.t < 0.01) {
      const p = rowboat.group.position;
      if (Math.abs(x - p.x) < 2.6 && Math.abs(z - p.z) < 1.6) return true;
    }
    return false;
  }

  /** Vrai quand le promeneur franchit la porte (devant elle, au centre). */
  function atPortal(x, z) {
    return Math.abs(x - PORTAL_POS.x) < 1.05 && z > PORTAL_POS.z - 1.35 && z < PORTAL_POS.z - 0.85;
  }

  const spawnZ = PORTAL_POS.z - 3.2;
  const spawn = {
    pos: new THREE.Vector3(0, groundHeight(0, spawnZ), spawnZ),
    look: new THREE.Vector3(SUNNY_POS.x - 4, 3.2, SUNNY_POS.z),
  };
  const view = {
    pos: new THREE.Vector3(-9, groundHeight(-9, 15) + 3.0, 15),
    look: new THREE.Vector3(SUNNY_POS.x - 4, 3.2, SUNNY_POS.z),
  };

  let shadowsDone = false;
  const tick = (dt, t) => {
    ocean.material.uniforms.uTime.value = t;
    // le navire épouse la houle
    sunny.group.position.y = SUNNY_POS.y + Math.sin(t * 0.9) * 0.18 + Math.sin(t * 0.53 + 1) * 0.1;
    sunny.group.rotation.set(Math.sin(t * 0.7) * 0.025, baseYaw + Math.sin(t * 0.21) * 0.02, Math.sin(t * 0.9 + 0.6) * 0.035);
    sunny.group.updateMatrixWorld();
    sunny.tick(t);
    gulls.tick(t);

    // barque : suit sa route, se balance, rame quand elle avance
    route.getPointAt(boat.t, rowboat.group.position);
    route.getTangentAt(Math.min(0.999, Math.max(0.001, boat.t)), boatTan);
    rowboat.group.position.y = 0.02 + Math.sin(t * 1.3 + 0.5) * 0.06;
    rowboat.group.rotation.set(Math.sin(t * 1.1) * 0.03, Math.atan2(-boatTan.z, boatTan.x), Math.sin(t * 0.9 + 1) * 0.045, 'YXZ');
    rowboat.setOars(t * 3.2, boat.rowing);
    rowboat.group.updateMatrixWorld();
    if (!shadowsDone) { shadowsDone = true; renderer.shadowMap.needsUpdate = true; }
  };

  return {
    scene,
    interactives,
    groundHeight,
    blocked,
    atPortal,
    spawn,
    view,
    tick,
    exposure: 0.95,
    bloom: { strength: 0.16, threshold: 0.95 },
    far: 2000,
    invalidateShadows: () => { shadowsDone = false; },

    /* ---------- à bord du Sunny ---------- */
    boat,
    get aboard() { return aboard; },
    setAboard,
    deck,
    /** convertit un point du repère du navire (houle comprise) en coordonnées monde */
    shipToWorld: (v, out = new THREE.Vector3()) => out.copy(v).applyMatrix4(sunny.group.matrixWorld),
    worldToShip: (v, out = new THREE.Vector3()) => sunny.group.worldToLocal(out.copy(v)),
    shipQuaternion: () => sunny.group.quaternion,
    boatSeat: (out = new THREE.Vector3()) => out.copy(boatSeatLocal).applyMatrix4(rowboat.group.matrixWorld),
    boatAhead: (out = new THREE.Vector3()) => out.set(6, 1.2, 0).applyMatrix4(rowboat.group.matrixWorld),
    /** point de débarquement sur le sable, juste derrière la barque */
    landing: new THREE.Vector3(shoreX, 0, shoreZ(shoreX) + 2.2),
    sunnyCenter: SUNNY_POS,
  };
}

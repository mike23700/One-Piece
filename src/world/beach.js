import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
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
    float hills = smoothstep(52.0, 118.0, d) * (16.0 + 7.0 * sin(p.x * 0.031 + 0.7) + 4.0 * sin(p.x * 0.083 + p.y * 0.05));
    return base + dune + hills;
  }
`;
const shoreZ = (x) => -3.5 * Math.sin(x * 0.045) - 1.8 * Math.sin(x * 0.11 + 1.3);
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function groundHeight(x, z) {
  const d = z - shoreZ(x);
  const base = d >= 0 ? 0.06 * d : -3.0 * (1 - Math.exp(0.02 * d));
  const dune = smoothstep(22, 48, d) * (1.8 + 0.6 * Math.sin(x * 0.07) + 0.4 * Math.sin(x * 0.19 + z * 0.11));
  const hills = smoothstep(52, 118, d) * (16 + 7 * Math.sin(x * 0.031 + 0.7) + 4 * Math.sin(x * 0.083 + z * 0.05));
  return base + dune + hills;
}
/** distance au trait de côte (positive vers la terre) */
const landDepth = (x, z) => z - shoreZ(x);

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
  return canvasTexture(c, { repeat: [90, 88] });
}

/** rides de sable laissées par le vent, en carte de normales */
function sandNormalTexture() {
  const N = 256;
  const c = makeCanvas(N, N);
  const x = c.getContext('2d');
  const img = x.createImageData(N, N);
  const r = rng(13);
  const ph = Array.from({ length: 4 }, () => r() * 6.28);
  const h = (u, v) => {
    const w = (u + 0.06 * Math.sin(v * 6.28 * 3 + ph[0])) * 6.28;
    return Math.sin(w * 9 + Math.sin(v * 6.28 * 2 + ph[1]) * 1.4) * 0.6
      + Math.sin(w * 17 + v * 6.28 * 4 + ph[2]) * 0.25
      + Math.sin(v * 6.28 * 23 + w * 3 + ph[3]) * 0.12;
  };
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const u = i / N, v = j / N, e = 1 / N;
      const dx = (h(u + e, v) - h(u - e, v)) * 1.6;
      const dy = (h(u, v + e) - h(u, v - e)) * 1.6;
      const n = new THREE.Vector3(-dx, -dy, 1).normalize();
      const k = (j * N + i) * 4;
      img.data[k] = (n.x * 0.5 + 0.5) * 255;
      img.data[k + 1] = (n.y * 0.5 + 0.5) * 255;
      img.data[k + 2] = (n.z * 0.5 + 0.5) * 255;
      img.data[k + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  const t = canvasTexture(c, { repeat: [110, 104] });
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

function grassTexture() {
  const c = makeCanvas(128, 128);
  const x = c.getContext('2d');
  x.clearRect(0, 0, 128, 128);
  const r = rng(31);
  for (let i = 0; i < 46; i++) {
    const bx = 18 + r() * 92, lean = (r() - 0.5) * 50, hgt = 60 + r() * 64;
    const g = x.createLinearGradient(0, 128, 0, 128 - hgt);
    g.addColorStop(0, '#5d6b2c');
    g.addColorStop(0.6, r() > 0.5 ? '#9db054' : '#86a043');
    g.addColorStop(1, '#d9d48e');
    x.strokeStyle = g;
    x.lineWidth = 1.6 + r() * 1.8;
    x.beginPath();
    x.moveTo(bx, 128);
    x.quadraticCurveTo(bx + lean * 0.3, 128 - hgt * 0.6, bx + lean, 128 - hgt);
    x.stroke();
  }
  return canvasTexture(c);
}

function frondTexture() {
  const c = makeCanvas(128, 512);
  const x = c.getContext('2d');
  x.clearRect(0, 0, 128, 512);
  // folioles obliques de part et d'autre de la nervure
  for (let i = 0; i < 62; i++) {
    const y = 14 + i * 7.9;
    const len = 60 * Math.sin(Math.min(1, (i + 2) / 64) * Math.PI) + 6;
    const g = x.createLinearGradient(64, y, 64 + len, y + 26);
    g.addColorStop(0, i % 3 ? '#356f25' : '#2f6420');
    g.addColorStop(1, i % 2 ? '#84b347' : '#6f9c38');
    x.strokeStyle = g;
    x.lineWidth = 3.4;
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
function makeSky(withClouds = true) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    defines: withClouds ? { CLOUDS: '' } : {},
    uniforms: {
      uZenith: { value: SKY.zenith.clone() }, uMid: { value: SKY.mid.clone() }, uHorizon: { value: SKY.horizon.clone() },
      uSunDir: { value: SUN_DIR.clone() },
      uSunColor: { value: new THREE.Color(1.0, 0.9, 0.7) },
      uGlow: { value: 0.18 },
      uCloudLit: { value: new THREE.Color(0xffffff) },
      uCloudShade: { value: new THREE.Color(0xaebfd2) },
      uTime: { value: 0 },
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
      uniform vec3 uZenith, uMid, uHorizon, uSunDir, uSunColor, uCloudLit, uCloudShade;
      uniform float uGlow, uTime;
      varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
        return v;
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.18, h));
        col = mix(col, uZenith, smoothstep(0.18, 0.75, h));
        float s = max(dot(d, uSunDir), 0.0);
        col += uSunColor * (pow(s, 6.0) * uGlow + pow(s, 900.0) * 4.0);
        #ifdef CLOUDS
        if (d.y > 0.0) {
          // nuages de beau temps projetés sur un plafond, plus denses vers l'horizon
          vec2 uv = d.xz / (d.y + 0.12) * 1.25 + vec2(uTime * 0.0035, uTime * 0.0012);
          float n = fbm(uv);
          float cover = smoothstep(0.5, 0.74, n) * smoothstep(0.0, 0.07, d.y) * (1.0 - smoothstep(0.5, 0.85, d.y));
          float lit = fbm(uv + uSunDir.xz * 0.06);
          vec3 cc = mix(uCloudShade, uCloudLit, clamp(0.55 + (n - lit) * 4.0, 0.0, 1.0));
          cc += uSunColor * pow(s, 10.0) * 0.5;
          col = mix(col, cc, cover * 0.92);
        }
        #endif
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
  const geo = new THREE.PlaneGeometry(440, 320, 260, 210);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, 40);   // z ∈ [-120, 200] : plage, dunes puis collines de jungle
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const dry = new THREE.Color(0xfbe8c4);
  const wet = new THREE.Color(0xa88a63);
  const under = new THREE.Color(0x8f9a7e);
  const grass = new THREE.Color(0x7d9a45);
  const jungle = new THREE.Color(0x3d6229);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = groundHeight(x, z);
    pos.setY(i, h);
    const d = z - shoreZ(x);
    if (d < 0) tmp.copy(wet).lerp(under, smoothstep(0, -18, d));
    else {
      tmp.copy(wet).lerp(dry, smoothstep(0.5, 6, d));
      // l'herbe gagne sur le sable en haut des dunes, puis la jungle couvre les collines
      const edge = 46 + 5 * Math.sin(x * 0.13) + 3 * Math.sin(x * 0.37 + 1.1);
      tmp.lerp(grass, smoothstep(edge, edge + 9, d));
      tmp.lerp(jungle, smoothstep(edge + 14, edge + 40, d));
    }
    colors[i * 3] = tmp.r; colors[i * 3 + 1] = tmp.g; colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    map: sandTexture(), normalMap: sandNormalTexture(), normalScale: new THREE.Vector2(0.14, 0.14),
    vertexColors: true, roughness: 0.96, metalness: 0,
  });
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
      col.push(0.40 * shade, 0.31 * shade, 0.22 * shade);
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
  const layers = [{ n: 11, FL: 4.6, lift: 0.55, droop: 1.75, off: 0 }, { n: 6, FL: 3.2, lift: 1.05, droop: 1.1, off: 0.5 }];
  for (const L of layers) {
    for (let k = 0; k < L.n; k++) {
      const FL = L.FL * (0.88 + ((k * 37) % 10) / 40);
      const g = new THREE.PlaneGeometry(1.6, FL, 2, 12);
      const p = g.attributes.position;
      const twist = ((k * 53) % 7 - 3) * 0.05;
      for (let i = 0; i < p.count; i++) {
        const s = p.getY(i) / FL + 0.5;      // 0 à la base, 1 au bout
        const along = s * FL;
        const w = p.getX(i) * (0.3 + 0.7 * Math.sin(Math.min(1, s * 1.15) * Math.PI * 0.9));
        // les folioles retombent de part et d'autre de la nervure (section en V)
        const v = -Math.abs(w) * 0.35;
        p.setXYZ(i, w, L.lift * along - L.droop * 0.55 * along * along / FL + v + w * twist, along);
      }
      g.computeVertexNormals();
      g.rotateY(((k + L.off) / L.n) * Math.PI * 2 + (k % 2) * 0.15);
      fronds.push(g);
    }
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
  for (let i = 0; spots.length < 46 && i < 900; i++) {
    const x = -125 + r() * 250;
    const d = 16 + r() * 44;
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
/**
 * Rocher : sphère subdivisée et soudée (normales lisses), bosselée par du bruit
 * à trois octaves, aplatie à la base et striée de strates. Couleurs par sommet :
 * creux sombres, arêtes claires, mousse ou sel selon l'orientation.
 */
function rockGeometry(seed, { detail = 3, moss = 0, flat = 0.8 } = {}) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const r = rng(seed);
  const o = [r() * 10, r() * 10, r() * 10, r() * 10];
  const n3 = (x, y, z) =>
    0.5 * Math.sin(x * 1.7 + o[0]) * Math.sin(y * 2.1 + o[1]) * Math.sin(z * 1.9 + o[2])
    + 0.25 * Math.sin(x * 4.3 + o[1]) * Math.sin(y * 3.7 + o[2]) * Math.sin(z * 4.1 + o[3])
    + 0.12 * Math.sin(x * 9.1 + o[2]) * Math.sin(y * 8.3 + o[3]) * Math.sin(z * 7.7 + o[0]);
  const bump = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.5 * n3(x, y, z);
    bump[i] = k;
    let ny = y * k * flat;
    if (ny < -0.25) ny = -0.25 + (ny + 0.25) * 0.35;   // base posée
    ny += 0.035 * Math.sin(ny * 16 + o[3]);            // strates
    p.setXYZ(i, x * k, ny, z * k);
  }
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  const colors = new Float32Array(p.count * 3);
  const dark = new THREE.Color(0x3e3832), light = new THREE.Color(0x857a6a), mossC = new THREE.Color(0x587a35), salt = new THREE.Color(0xb8ae98);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    c.copy(dark).lerp(light, THREE.MathUtils.clamp((bump[i] - 0.75) * 1.6, 0, 1));
    const up = nrm.getY(i);
    if (moss > 0) c.lerp(mossC, Math.min(1, THREE.MathUtils.clamp((up - 0.45) * 2.2, 0, 1) * moss));
    else c.lerp(salt, THREE.MathUtils.clamp((p.getY(i) + 0.1) * 0.4, 0, 0.18));
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

const ROCK_MAT = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, metalness: 0, envMapIntensity: 0.55 });

function instanceList(geo, mat, list, colliders, collideBelow = 5) {
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  list.forEach((o, i) => {
    q.setFromEuler(new THREE.Euler(0, o.ry, 0));
    s.set(o.sc, o.sc * o.sy, o.sc * (0.8 + (i % 3) * 0.15));
    p.set(o.x, groundHeight(o.x, o.z) - o.sc * 0.22, o.z);
    m.compose(p, q, s);
    im.setMatrixAt(i, m);
    if (colliders && o.sc < collideBelow) colliders.push({ x: o.x, z: o.z, r: o.sc * 0.95 });
  });
  im.castShadow = true;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  return im;
}

function makeRocks(colliders) {
  const mat = ROCK_MAT();
  const r = rng(99);
  // rochers épars au bord de l'eau, en trois formes
  const shore = [[], [], []];
  for (let i = 0; i < 30; i++) {
    const x = -112 + r() * 224;
    if (Math.abs(x) < 12) continue;
    const z = shoreZ(x) - 2.5 + r() * 10;
    const sc = 0.45 + r() * 1.7;
    shore[i % 3].push({ x, z, sc, sy: 0.65 + r() * 0.5, ry: r() * 6 });
  }
  // deux caps rocheux, verdis au sommet, qui ferment la crique
  const capes = [[], []];
  for (const side of [-1, 1]) {
    for (let k = 0; k < 16; k++) {
      const x = side * (110 + r() * 36);
      const z = -78 + k * 9.5 + r() * 6;
      capes[k % 2].push({ x, z, sc: 7 + r() * 10, sy: 1.0 + r() * 0.9, ry: r() * 6 });
    }
  }
  return [
    ...shore.map((l, i) => instanceList(rockGeometry(5 + i * 7, { detail: 3 }), mat, l, colliders)),
    ...capes.map((l, i) => instanceList(rockGeometry(40 + i * 3, { detail: 4, moss: 0.9, flat: 0.9 }), mat, l, colliders)),
  ];
}

/* ------------------------------------------------------------------ */
/*  Végétation : touffes d'herbe, buissons, arbres de la jungle        */
/* ------------------------------------------------------------------ */
function blobGeometry(seed, n, spread, color1, color2, detail = 2) {
  const r = rng(seed);
  const parts = [];
  for (let i = 0; i < n; i++) {
    let g = new THREE.IcosahedronGeometry(1, detail);
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    g = mergeVertices(g);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const f = 1 + 0.18 * Math.sin(p.getX(k) * 5 + i) * Math.sin(p.getY(k) * 4.3 + i * 2) * Math.sin(p.getZ(k) * 4.7);
      p.setXYZ(k, p.getX(k) * f, p.getY(k) * f * 0.82, p.getZ(k) * f);
    }
    const sc = 0.55 + r() * 0.5;
    g.scale(sc, sc, sc);
    const a = r() * 6.28, d = r() * spread;
    g.translate(Math.cos(a) * d, (r() - 0.2) * spread * 0.7, Math.sin(a) * d);
    g.computeVertexNormals();
    const cols = new Float32Array(g.attributes.position.count * 3);
    const c = new THREE.Color();
    for (let k = 0; k < g.attributes.position.count; k++) {
      c.copy(color1).lerp(color2, THREE.MathUtils.clamp(g.attributes.normal.getY(k) * 0.6 + 0.4 + (r() - 0.5) * 0.15, 0, 1));
      cols[k * 3] = c.r; cols[k * 3 + 1] = c.g; cols[k * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    parts.push(g);
  }
  return mergeGeometries(parts);
}

function makeVegetation(colliders) {
  const out = [];
  const r = rng(404);
  const clearOf = (x, z) =>
    !(Math.abs(x - PORTAL_POS.x) < 6 && Math.abs(z - PORTAL_POS.z) < 6) && !(Math.abs(x) < 6 && z < 24) && !(x > 2 && x < 17 && landDepth(x, z) < 10);

  // touffes d'herbe des dunes (3 plans croisés, aucun coût d'ombre)
  const tuft = [];
  for (let k = 0; k < 3; k++) {
    const g = new THREE.PlaneGeometry(1.3, 0.95);
    g.translate(0, 0.47, 0);
    g.rotateY((k / 3) * Math.PI);
    tuft.push(g);
  }
  const tuftGeo = mergeGeometries(tuft);
  const tuftMat = new THREE.MeshStandardMaterial({ map: grassTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 });
  const tufts = [];
  for (let i = 0; tufts.length < 620 && i < 6000; i++) {
    const x = -125 + r() * 250;
    const d = 9 + Math.pow(r(), 0.6) * 52;
    const z = shoreZ(x) + d;
    if (!clearOf(x, z) || r() > smoothstep(8, 40, d) + 0.15) continue;
    tufts.push({ x, z, s: 0.7 + r() * 0.9, ry: r() * 6.28 });
  }
  const tuftIM = new THREE.InstancedMesh(tuftGeo, tuftMat, tufts.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
  tufts.forEach((o, i) => {
    q.setFromEuler(new THREE.Euler(0, o.ry, 0));
    sv.set(o.s, o.s * (0.8 + r() * 0.5), o.s);
    pv.set(o.x, groundHeight(o.x, o.z) - 0.05, o.z);
    tuftIM.setMatrixAt(i, m.compose(pv, q, sv));
  });
  tuftIM.receiveShadow = true;
  tuftIM.computeBoundingSphere();
  out.push(tuftIM);

  // buissons en lisière
  const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const bushGeo = blobGeometry(7, 5, 0.9, new THREE.Color(0x2c5420), new THREE.Color(0x6d9a3c));
  const bushes = [];
  for (let i = 0; bushes.length < 120 && i < 3000; i++) {
    const x = -130 + r() * 260;
    const d = 34 + r() * 40;
    const z = shoreZ(x) + d;
    if (!clearOf(x, z)) continue;
    bushes.push({ x, z, s: 0.9 + r() * 1.3, ry: r() * 6.28 });
  }
  const bushIM = new THREE.InstancedMesh(bushGeo, leafMat, bushes.length);
  bushes.forEach((o, i) => {
    q.setFromEuler(new THREE.Euler(0, o.ry, 0));
    sv.setScalar(o.s);
    pv.set(o.x, groundHeight(o.x, o.z) + 0.2 * o.s, o.z);
    bushIM.setMatrixAt(i, m.compose(pv, q, sv));
    if (landDepth(o.x, o.z) < 52) colliders.push({ x: o.x, z: o.z, r: o.s * 0.9 });
  });
  bushIM.castShadow = true;
  bushIM.receiveShadow = true;
  bushIM.computeBoundingSphere();
  out.push(bushIM);

  // arbres de la jungle : tronc + houppier bosselé, sur les collines
  const trunkGeo = new THREE.CylinderGeometry(0.3, 0.5, 4.2, 7);
  trunkGeo.translate(0, 2.1, 0);
  const crownGeo = blobGeometry(19, 10, 2.6, new THREE.Color(0x1d4017), new THREE.Color(0x5b8a33));
  crownGeo.scale(1.35, 1.1, 1.35);
  crownGeo.translate(0, 5.6, 0);
  const trees = [];
  for (let i = 0; trees.length < 300 && i < 4000; i++) {
    const x = -165 + r() * 330;
    const d = 54 + r() * 120;
    const z = shoreZ(x) + d;
    if (z > 198) continue;
    trees.push({ x, z, s: 1.2 + r() * 1.2, ry: r() * 6.28 });
  }
  const trunkIM = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x5a4330, roughness: 0.95 }), trees.length);
  const crownIM = new THREE.InstancedMesh(crownGeo, leafMat, trees.length);
  trees.forEach((o, i) => {
    q.setFromEuler(new THREE.Euler(0, o.ry, 0));
    sv.setScalar(o.s);
    pv.set(o.x, groundHeight(o.x, o.z) - 0.3, o.z);
    m.compose(pv, q, sv);
    trunkIM.setMatrixAt(i, m);
    crownIM.setMatrixAt(i, m);
  });
  for (const im of [trunkIM, crownIM]) { im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); }
  out.push(trunkIM, crownIM);

  // bois flotté échoué
  const drift = new THREE.MeshStandardMaterial({ color: 0x7d6a55, roughness: 0.98, envMapIntensity: 0.5 });
  for (const [x, dz, ry, len] of [[-22, 3.5, 0.4, 4.2], [27, 5, -0.9, 3.1], [-48, 6, 1.3, 5]]) {
    const z = shoreZ(x) + dz;
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, len, 8), drift);
    log.rotation.set(0, ry, Math.PI / 2);
    log.position.set(x, groundHeight(x, z) + 0.16, z);
    log.castShadow = true;
    out.push(log);
    colliders.push({ x, z, r: len * 0.4 });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  Ponton : là où la barque est amarrée                               */
/* ------------------------------------------------------------------ */
const PIER = { x: 10.6, w: 2.4, from: 6, to: -11, deck: 0.95 };   // from/to : distance au rivage
function makePier() {
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: 0.85 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x4e3826, roughness: 0.9 });
  const z0 = shoreZ(PIER.x);
  const planks = [], posts = [];
  for (let d = PIER.to; d <= PIER.from; d += 0.42) {
    const b = new THREE.BoxGeometry(PIER.w, 0.08, 0.36);
    b.translate(PIER.x + Math.sin(d * 7.1) * 0.04, PIER.deck, z0 + d);
    planks.push(b);
  }
  for (let d = PIER.to; d <= PIER.from; d += 3) {
    for (const sx of [-1, 1]) {
      const b = new THREE.CylinderGeometry(0.13, 0.15, 4.4, 7);
      b.translate(PIER.x + sx * (PIER.w / 2 - 0.05), PIER.deck - 2.1, z0 + d);
      posts.push(b);
      const tip = new THREE.CylinderGeometry(0.11, 0.13, 0.5, 7);
      tip.translate(PIER.x + sx * (PIER.w / 2 - 0.05), PIER.deck + 0.25, z0 + d);
      posts.push(tip);
    }
  }
  const g = new THREE.Group();
  const a = new THREE.Mesh(mergeGeometries(planks), wood);
  const b = new THREE.Mesh(mergeGeometries(posts), dark);
  for (const o of [a, b]) { o.castShadow = true; o.receiveShadow = true; g.add(o); }
  return g;
}
/** hauteur du platelage si (x,z) est sur le ponton, sinon null */
function pierHeight(x, z) {
  const d = z - shoreZ(PIER.x);
  if (Math.abs(x - PIER.x) < PIER.w / 2 - 0.15 && d > PIER.to + 0.2 && d < PIER.from) return Math.max(PIER.deck + 0.04, groundHeight(x, z));
  return null;
}

function makeIslands() {
  const g = new THREE.Group();
  const mat = ROCK_MAT();
  // îles lointaines : falaises claires, sommets couverts de végétation
  const add = (x, z, r, h, seed) => {
    const geo = rockGeometry(seed, { detail: 4, moss: 1.4, flat: 1 });
    const m = new THREE.Mesh(geo, mat);
    m.scale.set(r, h, r * 0.7);
    m.position.set(x, h * 0.05 - 2, z);
    g.add(m);
  };
  add(-270, -520, 70, 52, 11);
  add(-190, -560, 32, 26, 21);
  add(330, -650, 95, 46, 31);
  add(110, -860, 55, 78, 41);
  add(-60, -980, 120, 40, 51);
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
  const envSky = makeSky(false);
  envScene.add(envSky);
  let envRT = pmrem.fromScene(envScene, 0, 1, 3000);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.6;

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
  const hemi = new THREE.HemisphereLight(0xcfe6ff, 0xe0c497, 0.85);
  scene.add(hemi);

  const colliders = [];
  const interactives = [];

  scene.add(makeSand());
  scene.add(makeOcean(fogColor));
  const ocean = scene.children[scene.children.length - 1];
  for (const m of makePalms(colliders)) scene.add(m);
  for (const m of makeRocks(colliders)) scene.add(m);
  for (const m of makeVegetation(colliders)) scene.add(m);
  scene.add(makePier());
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
  // les intérieurs du Sunny restent affichés les premières images (compilation
  // des shaders pendant le chargement), puis seulement à bord
  let interiorWarmup = 3;
  function setAboard(v) {
    aboard = v;
    if (interiorWarmup <= 0) sunny.setInterior(v);
    interactives.length = 0;
    interactives.push(...(v ? onDeck : onShore));
    rowboat.hit.userData.exhibit.sub = v ? 'Retour à la plage' : 'Vers le Thousand Sunny';
  }

  const PORTAL_R = { x: 2.2, z: 0.9 };
  const walkHeight = (x, z) => pierHeight(x, z) ?? groundHeight(x, z);
  function blocked(x, z) {
    if (Math.abs(x) > BOUNDS.x || z > BOUNDS.zBack) return true;
    const onPier = pierHeight(x, z) !== null;
    if (!onPier && groundHeight(x, z) < BOUNDS.wade) return true;
    // garde-corps implicite : on ne tombe pas du ponton
    if (!onPier && Math.abs(x - PIER.x) < PIER.w / 2 + 0.25 && z - shoreZ(PIER.x) < PIER.from && z - shoreZ(PIER.x) > PIER.to - 0.3 && groundHeight(x, z) < 0.6) return true;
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

  /* ---------------- jour → coucher de soleil → jour ---------------- */
  const dir = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
  const C = (h) => new THREE.Color(h);
  const DAY = {
    sun: SUN_DIR.clone(), sunCol: C(0xffe7c4), sunI: 2.6, glow: 0.18, skySun: new THREE.Color(1.0, 0.9, 0.7),
    zen: C(0x2f6fc0), mid: C(0x7fb3e3), hor: C(0xdcecf2), fog: C(0xd6e8ef),
    hemiSky: C(0xcfe6ff), hemiGround: C(0xe0c497), hemiI: 0.85, env: 0.6,
    cloudLit: C(0xffffff), cloudShade: C(0xaebfd2), oceanSun: new THREE.Color(1.0, 0.92, 0.78), deep: C(0x0b4a6b), shallow: C(0x3fc0c0),
  };
  const DUSK = {
    sun: dir(0.22, 0.075, -0.97), sunCol: C(0xffa25e), sunI: 1.9, glow: 0.6, skySun: new THREE.Color(1.0, 0.55, 0.25),
    zen: C(0x27336a), mid: C(0xb9708a), hor: C(0xffb36e), fog: C(0xe2a27e),
    hemiSky: C(0x9a86b8), hemiGround: C(0x9a6444), hemiI: 0.62, env: 0.45,
    cloudLit: C(0xffb27a), cloudShade: C(0x6c4a6e), oceanSun: new THREE.Color(1.0, 0.6, 0.3), deep: C(0x173556), shallow: C(0x2d8590),
  };
  // durées (s) : jour, bascule, coucher, retour
  const CYCLE = [75, 35, 85, 35];
  const CYCLE_LEN = CYCLE.reduce((a, b) => a + b, 0);
  const cyc = { time: 0, k: -1, envK: -1, shadowT: 0 };
  const sunDir = new THREE.Vector3();
  const lerpC = (out, a, b, k) => out.copy(a).lerp(b, k);
  const ease = (x) => x * x * (3 - 2 * x);
  function ambienceAt(time) {
    let u = time % CYCLE_LEN;
    if (u < CYCLE[0]) return 0;
    u -= CYCLE[0];
    if (u < CYCLE[1]) return ease(u / CYCLE[1]);
    u -= CYCLE[1];
    if (u < CYCLE[2]) return 1;
    u -= CYCLE[2];
    return 1 - ease(u / CYCLE[3]);
  }
  function applyAmbience(k) {
    sunDir.copy(DAY.sun).lerp(DUSK.sun, k).normalize();
    sun.position.copy(sunDir).multiplyScalar(120);
    lerpC(sun.color, DAY.sunCol, DUSK.sunCol, k);
    sun.intensity = THREE.MathUtils.lerp(DAY.sunI, DUSK.sunI, k);
    lerpC(hemi.color, DAY.hemiSky, DUSK.hemiSky, k);
    lerpC(hemi.groundColor, DAY.hemiGround, DUSK.hemiGround, k);
    hemi.intensity = THREE.MathUtils.lerp(DAY.hemiI, DUSK.hemiI, k);
    scene.environmentIntensity = THREE.MathUtils.lerp(DAY.env, DUSK.env, k);
    lerpC(scene.fog.color, DAY.fog, DUSK.fog, k);
    for (const sk of [sky, envSky]) {
      const u = sk.material.uniforms;
      u.uSunDir.value.copy(sunDir);
      lerpC(u.uZenith.value, DAY.zen, DUSK.zen, k);
      lerpC(u.uMid.value, DAY.mid, DUSK.mid, k);
      lerpC(u.uHorizon.value, DAY.hor, DUSK.hor, k);
      lerpC(u.uSunColor.value, DAY.skySun, DUSK.skySun, k);
      u.uGlow.value = THREE.MathUtils.lerp(DAY.glow, DUSK.glow, k);
      lerpC(u.uCloudLit.value, DAY.cloudLit, DUSK.cloudLit, k);
      lerpC(u.uCloudShade.value, DAY.cloudShade, DUSK.cloudShade, k);
    }
    const ou = ocean.material.uniforms;
    ou.uSunDir.value.copy(sunDir);
    lerpC(ou.uSunColor.value, DAY.oceanSun, DUSK.oceanSun, k);
    lerpC(ou.uZenith.value, DAY.mid, DUSK.mid, k);
    lerpC(ou.uHorizon.value, DAY.hor, DUSK.hor, k);
    lerpC(ou.uDeep.value, DAY.deep, DUSK.deep, k);
    lerpC(ou.uShallow.value, DAY.shallow, DUSK.shallow, k);
    ou.uFog.value.copy(scene.fog.color);
    // l'éclairage d'ambiance (IBL) suit le ciel, par paliers
    if (Math.abs(k - cyc.envK) > 0.08 || (k !== cyc.envK && (k === 0 || k === 1))) {
      cyc.envK = k;
      const next = pmrem.fromScene(envScene, 0, 1, 3000);
      scene.environment = next.texture;
      envRT.dispose();
      envRT = next;
    }
  }

  /* ---------------- Coup de Burst : décalage du navire + souffle et gerbes ---------------- */
  const burst = { dist: 0, h: 0, pitch: 0, active: false };
  const fx = [];
  const puffMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, depthWrite: false, opacity: 0 });
  function puff(local, { color = 0xffffff, size = 6, grow = 4, life = 1.2, rise = 0, additive = false } = {}) {
    const mat = puffMat.clone();
    mat.color.set(color);
    if (additive) mat.blending = THREE.AdditiveBlending;
    const sp = new THREE.Sprite(mat);
    sunny.group.localToWorld(sp.position.copy(local));
    sp.scale.setScalar(size);
    scene.add(sp);
    fx.push({ sp, age: 0, life, size, grow, rise });
  }
  function tickFx(dt) {
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i];
      f.age += dt;
      const k = f.age / f.life;
      if (k >= 1) { scene.remove(f.sp); f.sp.material.dispose(); fx.splice(i, 1); continue; }
      f.sp.scale.setScalar(f.size + f.grow * k);
      f.sp.position.y += f.rise * dt;
      f.sp.material.opacity = Math.sin(Math.PI * Math.min(1, k * 1.6)) * (1 - k) * 1.4;
    }
  }
  const shipFwdRest = new THREE.Vector3(1, 0, 0).applyQuaternion(shipRest.quaternion);

  let shadowsDone = false;
  const tick = (dt, t) => {
    tickFx(dt);
    ocean.material.uniforms.uTime.value = t;
    sky.material.uniforms.uTime.value = t;
    cyc.time += dt;
    const k = ambienceAt(cyc.time);
    if (k !== cyc.k) {
      cyc.k = k;
      applyAmbience(k);
      // le soleil tourne : les ombres suivent, sans être recalculées à chaque image
      cyc.shadowT += dt;
      if (cyc.shadowT > 0.4 || k === 0 || k === 1) { cyc.shadowT = 0; renderer.shadowMap.needsUpdate = true; }
    }
    // le navire épouse la houle
    sunny.group.position.copy(SUNNY_POS).addScaledVector(shipFwdRest, burst.dist);
    sunny.group.position.y = SUNNY_POS.y + burst.h + (Math.sin(t * 0.9) * 0.18 + Math.sin(t * 0.53 + 1) * 0.1) * (burst.h > 0.5 ? 0.2 : 1);
    sunny.group.rotation.set(Math.sin(t * 0.7) * 0.025, baseYaw + Math.sin(t * 0.21) * 0.02, Math.sin(t * 0.9 + 0.6) * 0.035 + burst.pitch);
    // le navire quitte son mouillage : ses ombres doivent le suivre
    if (burst.active) renderer.shadowMap.needsUpdate = true;
    sunny.group.updateMatrixWorld();
    if (interiorWarmup > 0 && --interiorWarmup === 0) sunny.setInterior(aboard);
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
    groundHeight: walkHeight,
    blocked,
    atPortal,
    spawn,
    view,
    tick,
    exposure: 0.95,
    bloom: { strength: 0.16, threshold: 0.95 },
    far: 2000,
    invalidateShadows: () => { shadowsDone = false; },
    /** 'day' ou 'sunset' : l'ambiance du moment, pour la playlist */
    get ambience() { return cyc.k > 0.5 ? 'sunset' : 'day'; },
    /** bascule aussitôt au coucher de soleil (ou au plein jour s'il est déjà là) */
    skipAmbience: () => {
      cyc.time = cyc.k < 0.5 ? CYCLE[0] + CYCLE[1] : 0;
    },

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

    /** ajoute un objet cliquable sur la plage (ou à bord si where = 'deck') */
    addInteractive(obj, where = 'shore') {
      (where === 'deck' ? onDeck : onShore).push(obj);
      if ((where === 'deck') === aboard) interactives.push(obj);
    },
    /** cachettes de la chasse aux affiches qui dépendent du décor */
    huntSpots: {
      portal: { pos: [PORTAL_POS.x, 1.95, PORTAL_POS.z + 0.33], face: [0, 0, 1] },
      pier: { pos: [PIER.x + PIER.w / 2 - 0.05, PIER.deck + 0.2, shoreZ(PIER.x) + PIER.to - 0.15], face: [0, 0, 1] },
      drift: { pos: [-48, groundHeight(-48, shoreZ(-48) + 6) + 0.5, shoreZ(-48) + 5.55], face: [0.25, 0.35, -1] },
    },

    /* ---------- Coup de Burst ---------- */
    burst,
    shipLength: sunny.length,
    /** souffle d'air à la poupe, ou gerbe d'écume autour de la coque (repère du navire) */
    burstPuff: (x, y, z, opts) => puff(new THREE.Vector3(x, y, z), opts),
    splash: () => {
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        puff(new THREE.Vector3(Math.cos(a) * sunny.length * 0.46, 0.5, Math.sin(a) * 5), { color: 0xf4fbff, size: 4 + Math.random() * 3, grow: 7, life: 1.5 + Math.random() * 0.6, rise: 3.5 });
      }
    },
  };
}

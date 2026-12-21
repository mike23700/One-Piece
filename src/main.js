import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import gsap from 'gsap';
import { buildMuseum, LAYOUT } from './museum.js';
import { ROOMS, ROMAN } from './data.js';

/* ------------------------------------------------------------------ */
/*  DOM                                                                */
/* ------------------------------------------------------------------ */
const $ = (s) => document.querySelector(s);
const canvas = $('#scene');
const loaderFill = $('#loader-fill');
const loaderPct = $('#loader-pct');
const landing = $('#landing');
const heroVideo = $('#hero-video');
const captionEl = $('#caption');
const tooltipEl = $('#tooltip');
const crosshairEl = $('#crosshair');
const modalEl = $('#modal');
const modalCard = $('#modal-card');
const toastEl = $('#toast');
const exploreBtn = $('#explore-btn');
const soundBtn = $('#sound-btn');
const navEl = $('#rooms-nav');

const IS_TOUCH = window.matchMedia('(pointer: coarse)').matches;
const EYE = 1.72;

function bootError(msg) {
  const k = document.querySelector('.loader-kicker');
  if (!k) return;
  k.textContent = msg;
  k.style.maxWidth = 'min(560px, 86vw)';
  k.style.lineHeight = '1.9';
}

/* ------------------------------------------------------------------ */
/*  Renderer / scene                                                   */
/* ------------------------------------------------------------------ */
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
} catch (err) {
  bootError("WebGL n'est pas disponible dans ce navigateur : activez l'accélération matérielle puis rechargez la page (Ctrl + Maj + R).");
  throw err;
}
let DPR = Math.min(window.devicePixelRatio || 1, 1.6);
if (IS_TOUCH) DPR = Math.min(DPR, 1.25);
renderer.setPixelRatio(DPR);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050403);
scene.fog = new THREE.FogExp2(0x070504, 0.0072);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.08, 340);

const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envTex;
scene.environmentIntensity = 0.55;

/* Post-processing */
const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main(){
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      vec2 q = vUv - 0.5;
      float d = length(q * vec2(1.1, 1.0)) * 1.32;
      float vig = 1.0 - smoothstep(0.5, 1.15, d);
      col *= mix(0.58, 1.0, vig);
      col = pow(max(col, 0.0), vec3(0.99, 1.0, 1.025));
      float n = hash(floor(vUv * vec2(1600.0, 900.0)) + floor(uTime * 24.0) * 17.0) - 0.5;
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      col += n * 0.028 * (0.4 + 0.6 * (1.0 - lum));
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
};

const rt = new THREE.WebGLRenderTarget(window.innerWidth * DPR, window.innerHeight * DPR, {
  type: THREE.HalfFloatType, samples: 4,
});
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(DPR);
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.34, 0.62, 0.86);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());
const finalPass = new ShaderPass(FinalShader);
composer.addPass(finalPass);

/* ------------------------------------------------------------------ */
/*  Images / boot                                                      */
/* ------------------------------------------------------------------ */
const IMG = {
  luffy: '/img/luffy.png', zoro: '/img/zoro.png', nami: '/img/nami.png', usopp: '/img/usopp.png',
  sanji: '/img/sanji.png', chopper: '/img/chopper.png', robin: '/img/robin.png', franky: '/img/franky.png',
  brook: '/img/brook.png', jinbe: '/img/jinbe.png',
  merry: '/img/merry.png', sunny: '/img/sunny.png', oda: '/img/oda.png',
  gear5: '/img/gear5.png', gear5_action: '/img/gear5_action.png', roger: '/img/roger.jpg', logo: '/img/logo_gold.png', map: '/img/map.png',
  arc_eastblue: '/img/arc_eastblue.png', arc_skypiea: '/img/arc_skypiea.png', arc_enies: '/img/arc_enies.png',
  arc_marineford: '/img/arc_marineford.png', arc_fishman: '/img/arc_fishman.png', arc_dressrosa: '/img/arc_dressrosa.png',
  arc_wci: '/img/arc_wci.png', arc_wano: '/img/arc_wano.png', arc_egghead: '/img/arc_egghead.png',
};

let progressTarget = 0, progressShown = 0, progressTimer = 0;
function renderProgress() {
  loaderFill.style.width = `${progressShown.toFixed(2)}%`;
  loaderPct.textContent = String(Math.round(progressShown));
}
function tickProgress() {
  progressTimer = 0;
  const diff = progressTarget - progressShown;
  if (diff <= 0.4) {
    progressShown = progressTarget;
    renderProgress();
    return;
  }
  progressShown += Math.max(diff * 0.14, 0.35);
  renderProgress();
  progressTimer = setTimeout(tickProgress, 18);
}
function setProgress(p) {
  if (p > progressTarget) progressTarget = p;
  if (!progressTimer) tickProgress();
}
function progressDone(limit = 2000) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const check = () => {
      if (progressShown >= 100 || performance.now() - t0 > limit) resolve();
      else setTimeout(check, 30);
    };
    check();
  });
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('Image introuvable : ' + src));
    im.src = src;
  });
}

function fallbackImage(label) {
  const c = document.createElement('canvas');
  c.width = 600; c.height = 800;
  const x = c.getContext('2d');
  x.fillStyle = '#e9dfc9'; x.fillRect(0, 0, 600, 800);
  x.fillStyle = '#3a2a18'; x.font = '700 40px Cinzel, serif'; x.textAlign = 'center';
  x.fillText(label || 'One Piece', 300, 400);
  const im = new Image();
  im.src = c.toDataURL();
  return im;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uiYield = () => sleep(45);

/* ------------------------------------------------------------------ */
/*  Tour views & state                                                 */
/* ------------------------------------------------------------------ */
const VIEWS = [
  { pos: [0, 1.72, 10.2], look: [0.4, 2.55, -6.0] },
  { pos: [0.5, 1.72, -22.2], look: [-2.4, 2.8, -39.7] },
  { pos: [0, 1.72, -43.9], look: [0, 2.8, -66.5] },
  { pos: [-1.8, 1.72, -69.6], look: [4.6, 2.8, -86.5] },
  { pos: [0.4, 1.72, -104.2], look: [0, 2.95, -120.2] },
  { pos: [0.3, 1.70, -126.0], look: [-0.5, 3.5, -146.8] },
];

const PITCH = LAYOUT.PITCH;
const state = { mode: 'tour', room: 0, flying: false, started: false, modalOpen: false };
let resumeWalkOnClose = false;
const tour = { look: new THREE.Vector3(...VIEWS[0].look) };
const dummy = new THREE.PerspectiveCamera();
const baseQuat = new THREE.Quaternion();
const parallaxQuat = new THREE.Quaternion();
const parallaxEuler = new THREE.Euler(0, 0, 0, 'YXZ');

const mouse = { x: 0, y: 0, px: 0, py: 0, active: false };
let museum = null;
let flightToken = 0;
let activeFlight = null;

camera.position.set(...VIEWS[0].pos);

/* ------------------------------------------------------------------ */
/*  Tour flight                                                        */
/* ------------------------------------------------------------------ */
function buildCurve(from, to) {
  const pts = [from.clone()];
  const zFrom = from.z, zTo = to.z;
  const boundaries = [];
  for (let k = 1; k <= LAYOUT.HALLS - 1; k++) {
    const zc = -k * PITCH + 13.4;
    if ((zc - zFrom) * (zc - zTo) < 0) boundaries.push(zc);
  }
  boundaries.sort((a, b) => Math.abs(a - zFrom) - Math.abs(b - zFrom));
  for (const zc of boundaries) {
    const sgn = Math.sign(zFrom - zc) || 1;
    const y = 1.72;
    pts.push(new THREE.Vector3(0, y, zc + sgn * 1.25));
    pts.push(new THREE.Vector3(0, y, zc - sgn * 1.25));
  }
  pts.push(to.clone());
  // de-duplicate near-identical points
  const clean = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].distanceTo(clean[clean.length - 1]) > 0.05) clean.push(pts[i]);
  }
  return new THREE.CatmullRomCurve3(clean, false, 'centripetal', 0.5);
}

function goToRoom(idx, opts = {}) {
  if (!state.started) return;
  idx = ((idx % ROOMS.length) + ROOMS.length) % ROOMS.length;
  if (state.modalOpen) closeModal(true);
  if (state.mode === 'walk') {
    state.mode = 'tour';
    document.body.classList.remove('is-walking');
    if (controls.isLocked) controls.unlock();
  }
  const token = ++flightToken;
  if (activeFlight) gsap.killTweensOf(activeFlight);
  state.flying = true;

  const to = new THREE.Vector3(...VIEWS[idx].pos);
  const toLook = new THREE.Vector3(...VIEWS[idx].look);

  if (opts.instant) {
    camera.position.copy(to);
    tour.look.copy(toLook);
    state.flying = false;
    state.room = idx;
    camera.fov = 50; camera.updateProjectionMatrix();
    updateChrome(idx);
    showCaption(idx, false);
    return;
  }

  hideTooltip();
  const from = camera.position.clone();
  const fromLook = tour.look.clone();
  const curve = buildCurve(from, to);
  const dist = curve.getLength();
  const duration = opts.duration ?? THREE.MathUtils.clamp(dist * 0.048 + 1.0, 1.5, 4.6);
  const fl = { t: 0 };
  activeFlight = fl;
  gsap.to(fl, {
    t: 1, duration, ease: 'power2.inOut',
    onStart: () => { hideCaption(); },
    onUpdate: () => {
      if (token !== flightToken) return;
      const e = fl.t;
      camera.position.copy(curve.getPointAt(Math.min(1, Math.max(0, e))));
      tour.look.lerpVectors(fromLook, toLook, e);
      camera.fov = 50 + Math.sin(e * Math.PI) * 3.6;
      camera.updateProjectionMatrix();
    },
    onComplete: () => {
      if (token !== flightToken) return;
      state.flying = false;
      state.room = idx;
      camera.fov = 50; camera.updateProjectionMatrix();
      updateChrome(idx);
      showCaption(idx, true);
    },
  });
}

function playIntro() {
  const token = ++flightToken;
  state.flying = true;
  const fromPos = new THREE.Vector3(0, 2.6, 11.75);
  const fromLook = new THREE.Vector3(0, 4.5, -12.6);
  camera.position.copy(fromPos);
  tour.look.copy(fromLook);
  const toPos = new THREE.Vector3(...VIEWS[0].pos);
  const toLook = new THREE.Vector3(...VIEWS[0].look);
  const fl = { t: 0 };
  activeFlight = fl;
  gsap.to(fl, {
    t: 1, duration: 3.0, ease: 'power2.inOut', delay: 0.45,
    onUpdate: () => {
      if (token !== flightToken) return;
      const e = fl.t;
      camera.position.lerpVectors(fromPos, toPos, e);
      tour.look.lerpVectors(fromLook, toLook, e);
      camera.fov = 50 + Math.sin(e * Math.PI) * 3.0;
      camera.updateProjectionMatrix();
    },
    onComplete: () => {
      if (token !== flightToken) return;
      state.flying = false;
      camera.fov = 50; camera.updateProjectionMatrix();
      updateChrome(0);
      showCaption(0, true);
    },
  });
}

/* ------------------------------------------------------------------ */
/*  Caption / nav / pager                                              */
/* ------------------------------------------------------------------ */
function showCaption(idx, animate = true) {
  const r = ROOMS[idx];
  $('#cap-num').textContent = `Salle ${ROMAN[idx]}`;
  $('#cap-title').textContent = r.title;
  $('#cap-sub').textContent = r.sub;
  $('#cap-text').textContent = r.text;
  $('#cap-hint').textContent = r.hint;
  const reveals = captionEl.querySelectorAll('.cap-reveal');
  gsap.killTweensOf([captionEl, reveals]);
  if (animate) {
    gsap.fromTo(captionEl, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.7, ease: 'power3.out' });
    gsap.fromTo(reveals, { opacity: 0, y: 9 }, { opacity: 1, y: 0, duration: 0.55, stagger: 0.055, ease: 'power2.out', delay: 0.06 });
  } else {
    gsap.set(captionEl, { opacity: 1, y: 0 });
    gsap.set(reveals, { opacity: 1, y: 0 });
  }
}
function hideCaption() {
  gsap.killTweensOf([captionEl, captionEl.querySelectorAll('.cap-reveal')]);
  gsap.to(captionEl, { opacity: 0, y: 10, duration: 0.28, ease: 'power2.in' });
}
function updateChrome(idx) {
  navEl.querySelectorAll('.room-link').forEach((b, k) => b.classList.toggle('is-active', k === idx));
  $('#pager-label').textContent = `0${idx + 1} / 0${ROOMS.length}`;
}

function buildNav() {
  navEl.innerHTML = '';
  ROOMS.forEach((r, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'room-link';
    b.dataset.room = String(i);
    b.innerHTML = `<span class="bar"></span><span class="num">${ROMAN[i]}</span><span class="name">${r.nav}</span>`;
    b.addEventListener('click', () => goToRoom(i));
    navEl.appendChild(b);
  });
}

/* ------------------------------------------------------------------ */
/*  Tooltip / hover / raycasting                                       */
/* ------------------------------------------------------------------ */
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let hovered = null;

function pickAt(nx, ny) {
  if (!museum) return null;
  ndc.set(nx, ny);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(museum.interactives, false);
  if (hits.length && hits[0].distance < 27) return hits[0].object;
  return null;
}

function placeTooltip(x, y) {
  tooltipEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}
function hideTooltip() {
  tooltipEl.classList.remove('is-on');
  canvas.style.cursor = '';
  crosshairEl.classList.remove('aim');
  hovered = null;
}

function updateHover() {
  if (!state.started || state.modalOpen) { if (tooltipEl.classList.contains('is-on')) hideTooltip(); return; }

  if (state.mode === 'walk') {
    if (!controls.isLocked) { hideTooltip(); return; }
    const obj = pickAt(0, 0);
    if (obj) {
      const ex = obj.userData.exhibit;
      if (hovered !== obj) {
        hovered = obj;
        tooltipEl.innerHTML = `${ex.title || ex.name}<small>Cliquez pour examiner</small>`;
      }
      tooltipEl.classList.add('is-on');
      crosshairEl.classList.add('aim');
      const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
      const tw = tooltipEl.offsetWidth;
      placeTooltip(cx - tw / 2, cy + 30);
    } else {
      hideTooltip();
    }
    return;
  }

  if (state.flying || !mouse.active) { if (tooltipEl.classList.contains('is-on')) hideTooltip(); return; }
  const obj = pickAt(mouse.x, mouse.y);
  if (obj) {
    const ex = obj.userData.exhibit;
    if (hovered !== obj) {
      hovered = obj;
      tooltipEl.innerHTML = `${ex.title || ex.name}<small>${ex.kind === 'video' ? 'Montage fan · voir la fiche' : 'Cliquez pour examiner'}</small>`;
      canvas.style.cursor = 'pointer';
    }
    tooltipEl.classList.add('is-on');
    const tw = tooltipEl.offsetWidth, th = tooltipEl.offsetHeight;
    const x = Math.min(window.innerWidth - tw - 14, mouse.px + 22);
    const y = Math.min(window.innerHeight - th - 14, mouse.py + 22);
    placeTooltip(x, y);
  } else {
    hideTooltip();
  }
}

/* ------------------------------------------------------------------ */
/*  Modal                                                              */
/* ------------------------------------------------------------------ */
function openModal(ex) {
  if (!ex) return;
  state.modalOpen = true;
  const isVideo = ex.kind === 'video';
  modalCard.classList.toggle('no-img', isVideo || !ex.img);
  const img = $('#modal-img');
  if (ex.img) { img.src = ex.img; img.alt = ex.name || ex.title || ''; }
  else { img.removeAttribute('src'); img.alt = ''; }

  $('#modal-kicker').textContent = ex.kind === 'video' ? 'Le Cinéma des Édits' : ex.kind === 'fruit' ? 'Salle des reliques · Fruit du démon' : ex.kind === 'treasure' ? "L'Entrée d'honneur" : 'Musée des Grands Lignes';
  $('#modal-title').textContent = ex.name || ex.title || '';
  $('#modal-sub').textContent = ex.sub || ex.role || '';
  $('#modal-text').textContent = ex.text || '';

  let foot = '';
  if (isVideo) foot = 'Montage fan · collection personnelle · boucle silencieuse';
  else if (ex.prime) foot = `Prime : ${ex.prime}`;
  else if (ex.id && ['eastblue', 'skypiea', 'enies', 'marineford', 'fishman', 'dressrosa', 'wci', 'wano', 'egghead'].includes(ex.id)) foot = `One Piece · ${ex.year} · ${ex.chapters}`;
  else if (ex.kind === 'fruit') foot = `${ex.type} · ${ex.name}`;
  else foot = 'One Piece — Le Musée des Grands Lignes';
  $('#modal-foot').textContent = foot;

  modalEl.classList.add('is-open');
  modalEl.setAttribute('aria-hidden', 'false');
  hideTooltip();
  document.body.classList.add('is-modal');
  $('#modal-close').focus({ preventScroll: true });
}

function closeModal(silent = false, relock = true) {
  if (!state.modalOpen) return;
  state.modalOpen = false;
  modalEl.classList.remove('is-open');
  modalEl.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('is-modal');
  if (silent) { resumeWalkOnClose = false; return; }
  if (state.mode === 'walk' && resumeWalkOnClose) {
    resumeWalkOnClose = false;
    if (relock) requestWalkLock();
    return;
  }
  canvas.focus({ preventScroll: true });
}

/* ------------------------------------------------------------------ */
/*  Free exploration (pointer lock)                                    */
/* ------------------------------------------------------------------ */
const controls = new PointerLockControls(camera, canvas);
const keys = new Set();
const walkVel = new THREE.Vector3();
const walkTmp = { fwd: new THREE.Vector3(), right: new THREE.Vector3(), wish: new THREE.Vector3(), target: new THREE.Vector3() };
let bobT = 0;

function blocked(x, z) {
  const R = 0.36;
  if (Math.abs(x) > 8.55) return true;
  if (z > 12.55) return true;
  if (z < -146.35) return true;
  for (let k = 1; k <= LAYOUT.HALLS - 1; k++) {
    const zb = -k * PITCH + 13.4;
    if (Math.abs(z - zb) < 0.86 && Math.abs(x) > 2.0) return true;
  }
  if (museum) {
    for (const c of museum.colliders) {
      if (x > c.minX - R && x < c.maxX + R && z > c.minZ - R && z < c.maxZ + R) return true;
    }
  }
  return false;
}

function requestWalkLock() {
  if (state.mode !== 'walk' || state.modalOpen || controls.isLocked) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (e) { /* */ }
}

function enterWalk() {
  if (!state.started) return;
  if (IS_TOUCH || !window.matchMedia('(pointer: fine)').matches) {
    showToast("L'exploration libre nécessite un clavier et une souris — la visite guidée reste disponible.");
    return;
  }
  if (state.modalOpen) closeModal(true);
  if (activeFlight) gsap.killTweensOf(activeFlight);
  flightToken++;
  state.flying = false;
  hideTooltip();
  state.mode = 'walk';
  walkVel.set(0, 0, 0);
  keys.clear();
  requestWalkLock();
}

controls.addEventListener('lock', () => {
  if (state.mode !== 'walk') state.mode = 'walk';
  document.body.classList.add('is-walking');
  camera.position.y = EYE;
  camera.fov = 56; camera.updateProjectionMatrix();
  hideCaption();
});

controls.addEventListener('unlock', () => {
  document.body.classList.remove('is-walking');
  crosshairEl.classList.remove('aim');
  if (resumeWalkOnClose || state.modalOpen) return;
  if (state.mode === 'walk') returnToTour();
});

document.addEventListener('pointerlockerror', () => {
  if (state.mode === 'walk' && !state.modalOpen) {
    showToast('Cliquez sur la scène pour reprendre l’exploration.');
  }
});

function toggleWalk() {
  if (state.mode === 'walk') {
    if (controls.isLocked) controls.unlock();
    else returnToTour();
  } else {
    enterWalk();
  }
}

function returnToTour() {
  state.mode = 'tour';
  state.flying = false;
  keys.clear();
  camera.fov = 50; camera.updateProjectionMatrix();
  camera.position.y = 1.72;
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  dir.y = 0;
  if (dir.lengthSq() < 1e-5) dir.set(0, 0, -1);
  dir.normalize();
  tour.look.copy(camera.position).addScaledVector(dir, 10);
  const idx = Math.min(ROOMS.length - 1, Math.max(0, Math.round(-camera.position.z / PITCH)));
  state.room = idx;
  hideTooltip();
  updateChrome(idx);
  showCaption(idx, true);
}

function updateWalk(dt) {
  if (!controls.isLocked) return;
  const k = keys;
  const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
  const s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
  const running = k.has('ShiftLeft') || k.has('ShiftRight');

  camera.getWorldDirection(walkTmp.fwd);
  walkTmp.fwd.y = 0;
  if (walkTmp.fwd.lengthSq() < 1e-5) walkTmp.fwd.set(0, 0, -1);
  walkTmp.fwd.normalize();
  walkTmp.right.crossVectors(walkTmp.fwd, camera.up).normalize();
  walkTmp.wish.set(0, 0, 0).addScaledVector(walkTmp.fwd, f).addScaledVector(walkTmp.right, s);
  if (walkTmp.wish.lengthSq() > 0) walkTmp.wish.normalize();
  const speed = running ? 7.0 : 4.1;
  walkTmp.target.copy(walkTmp.wish).multiplyScalar(speed);
  const a = 1 - Math.exp(-9 * dt);
  walkVel.lerp(walkTmp.target, a);

  const curX = camera.position.x, curZ = camera.position.z;
  let nx = curX + walkVel.x * dt;
  let nz = curZ + walkVel.z * dt;
  if (blocked(nx, curZ)) { nx = curX; walkVel.x *= 0.2; }
  if (blocked(nx, nz)) { nz = curZ; walkVel.z *= 0.2; }
  camera.position.x = nx;
  camera.position.z = nz;

  const moving = walkVel.length();
  bobT += dt * (running ? 11 : 8) * Math.min(1, moving / 4);
  camera.position.y = EYE + Math.sin(bobT) * 0.018 * Math.min(1, moving / 4);
}

/* ------------------------------------------------------------------ */
/*  Toast                                                              */
/* ------------------------------------------------------------------ */
let toastTl = null;
function showToast(text, dur = 3000) {
  toastEl.textContent = text;
  if (toastTl) toastTl.kill();
  toastTl = gsap.timeline()
    .set(toastEl, { visibility: 'visible' })
    .fromTo(toastEl, { opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: 0.4, ease: 'power2.out' })
    .to(toastEl, { opacity: 0, y: -8, duration: 0.45, ease: 'power2.in', delay: dur / 1000 })
    .set(toastEl, { visibility: 'hidden' });
}

/* ------------------------------------------------------------------ */
/*  Ambient sound (procedural ocean + pad)                             */
/* ------------------------------------------------------------------ */
class Ambience {
  constructor() { this.ctx = null; this.on = false; this.master = null; }
  build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);

    // brown-ish noise buffer
    const len = ctx.sampleRate * 6;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      d[i] = last * 3.2;
    }
    // waves
    const src = ctx.createBufferSource();
    src.buffer = buf; src.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.4;
    const wg = ctx.createGain(); wg.gain.value = 0.42;
    src.connect(lp).connect(wg).connect(this.master);
    // slow swell LFO
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.085;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.2;
    lfo.connect(lfoG).connect(wg.gain);
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.13;
    const lfo2G = ctx.createGain(); lfo2G.gain.value = 160;
    lfo2.connect(lfo2G).connect(lp.frequency);
    // hiss layer
    const src2 = ctx.createBufferSource();
    src2.buffer = buf; src2.loop = true;
    src2.playbackRate.value = 1.7;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.6;
    const hg = ctx.createGain(); hg.gain.value = 0.045;
    src2.connect(bp).connect(hg).connect(this.master);
    const lfo3 = ctx.createOscillator(); lfo3.frequency.value = 0.06;
    const lfo3G = ctx.createGain(); lfo3G.gain.value = 0.03;
    lfo3.connect(lfo3G).connect(hg.gain);
    // warm pad
    const padG = ctx.createGain(); padG.gain.value = 0.035;
    const padF = ctx.createBiquadFilter(); padF.type = 'lowpass'; padF.frequency.value = 360;
    padF.connect(padG).connect(this.master);
    for (const freq of [55, 82.4, 110.5, 164.8]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq;
      const g = ctx.createGain(); g.gain.value = freq > 120 ? 0.35 : 0.8;
      o.connect(g).connect(padF);
      o.start();
    }
    // gentle shimmer
    const src3 = ctx.createBufferSource();
    src3.buffer = buf; src3.loop = true; src3.playbackRate.value = 2.3;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2400;
    const sg = ctx.createGain(); sg.gain.value = 0.012;
    const trem = ctx.createOscillator(); trem.frequency.value = 0.17;
    const tremG = ctx.createGain(); tremG.gain.value = 0.01;
    trem.connect(tremG).connect(sg.gain);
    src3.connect(hp).connect(sg).connect(this.master);

    src.start(); src2.start(); src3.start(); lfo.start(); lfo2.start(); lfo3.start(); trem.start();
  }
  set(on) {
    if (!this.ctx) this.build();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.on = on;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.linearRampToValueAtTime(on ? 0.55 : 0.0, t + (on ? 1.6 : 0.7));
  }
}
const ambience = new Ambience();
let soundOn = false;
soundBtn.addEventListener('click', () => {
  soundOn = !soundOn;
  soundBtn.classList.toggle('is-on', soundOn);
  soundBtn.setAttribute('aria-pressed', String(soundOn));
  $('#sound-label').textContent = soundOn ? 'Son activé' : 'Son';
  ambience.set(soundOn);
});

/* ------------------------------------------------------------------ */
/*  Enter museum                                                       */
/* ------------------------------------------------------------------ */
function enterMuseum() {
  if (state.started) return;
  state.started = true;
  hideTooltip();
  gsap.to(landing, {
    opacity: 0, duration: 1.25, ease: 'power2.inOut',
    onComplete: () => { landing.style.display = 'none'; },
  });
  setTimeout(() => { try { heroVideo.pause(); } catch (e) { /* */ } }, 1300);
  document.body.classList.add('is-live');
  gsap.fromTo('#hud-top', { opacity: 0, y: -10 }, { opacity: 1, y: 0, duration: 1.0, delay: 0.55, ease: 'power2.out' });
  gsap.fromTo('#rooms-nav', { opacity: 0, x: 14 }, { opacity: 1, x: 0, duration: 1.0, delay: 0.85, ease: 'power2.out' });
  gsap.fromTo('#pager', { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 1.0, delay: 0.85, ease: 'power2.out' });

  // videos
  if (museum) museum.videos.forEach((v) => { v.el.play().catch(() => {}); });

  state.mode = 'tour';
  playIntro();
}

$('#enter-btn').addEventListener('click', enterMuseum);
exploreBtn.addEventListener('click', enterWalk);
$('#prev-btn').addEventListener('click', () => goToRoom(state.room - 1));
$('#next-btn').addEventListener('click', () => goToRoom(state.room + 1));

$('#modal-close').addEventListener('click', () => closeModal());
modalEl.addEventListener('pointerdown', (e) => { if (e.target === modalEl) closeModal(); });

/* Global input */
window.addEventListener('pointermove', (e) => {
  if (state.mode === 'walk') return;
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
  mouse.px = e.clientX; mouse.py = e.clientY;
  mouse.active = e.target === canvas;
});

canvas.addEventListener('click', (e) => {
  if (!state.started || state.modalOpen) return;
  if (state.mode === 'walk') { requestWalkLock(); return; }
  if (state.flying) return;
  const nx = (e.clientX / window.innerWidth) * 2 - 1;
  const ny = -(e.clientY / window.innerHeight) * 2 + 1;
  const obj = pickAt(nx, ny);
  if (obj) openModal(obj.userData.exhibit);
});

canvas.addEventListener('mousedown', (e) => {
  if (state.mode !== 'walk' || !controls.isLocked || state.modalOpen || e.button !== 0) return;
  const obj = pickAt(0, 0);
  if (obj) {
    resumeWalkOnClose = true;
    openModal(obj.userData.exhibit);
    controls.unlock();
  }
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && state.modalOpen) {
    const wasWalking = state.mode === 'walk' && resumeWalkOnClose;
    closeModal(false, false);
    if (wasWalking) showToast('Cliquez sur la scène pour reprendre l’exploration.');
    return;
  }
  if (e.code === 'KeyE' && !e.repeat && !state.modalOpen && state.started) {
    e.preventDefault();
    toggleWalk();
    return;
  }
  if (state.mode === 'walk') {
    keys.add(e.code);
    if (e.code === 'Space') e.preventDefault();
    return;
  }
  if (!state.started || state.modalOpen) return;
  if (e.code === 'ArrowRight') goToRoom(state.room + 1);
  if (e.code === 'ArrowLeft') goToRoom(state.room - 1);
  if (e.code === 'Enter' && !state.started) enterMuseum();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

/* touch swipe (mobile guided tour) */
let touchStart = null;
canvas.addEventListener('touchstart', (e) => {
  if (e.touches.length === 1) touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: performance.now() };
}, { passive: true });
canvas.addEventListener('touchend', (e) => {
  if (!touchStart || !state.started || state.modalOpen || state.flying || state.mode !== 'tour') { touchStart = null; return; }
  const t = e.changedTouches[0];
  const dx = t.clientX - touchStart.x, dy = t.clientY - touchStart.y;
  const dt = performance.now() - touchStart.t;
  touchStart = null;
  if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 700) {
    goToRoom(state.room + (dx < 0 ? 1 : -1));
  }
}, { passive: true });

window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  bloomPass.resolution.set(w, h);
});

/* ------------------------------------------------------------------ */
/*  Frame loop                                                         */
/* ------------------------------------------------------------------ */
const clock = new THREE.Clock();
function updateTourCamera() {
  dummy.position.copy(camera.position);
  dummy.up.set(0, 1, 0);
  dummy.lookAt(tour.look);
  baseQuat.copy(dummy.quaternion);
  const f = state.flying ? 0 : 1;
  const px = -mouse.x * 0.03 * f;
  const py = -mouse.y * 0.018 * f;
  parallaxEuler.set(py, px, 0, 'YXZ');
  parallaxQuat.setFromEuler(parallaxEuler);
  camera.quaternion.copy(baseQuat).multiply(parallaxQuat);
}

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;

  if (state.mode === 'tour') {
    updateTourCamera();
  } else if (state.mode === 'walk') {
    updateWalk(dt);
  }

  if (museum) museum.tick(dt, t);
  updateHover();
  finalPass.uniforms.uTime.value = t;
  composer.render();
}

/* ------------------------------------------------------------------ */
/*  Boot                                                               */
/* ------------------------------------------------------------------ */
async function boot() {
  setProgress(5);
  const watchdog = setTimeout(() => {
    if (progressTarget >= 100 || document.body.classList.contains('is-ready')) return;
    bootError('Le chargement se prolonge… rechargez la page (Ctrl + Maj + R) si rien ne se passe.');
  }, 20000);

  // landing hero video (non-blocking)
  heroVideo.addEventListener('canplay', () => heroVideo.classList.add('is-on'), { once: true });
  heroVideo.addEventListener('loadeddata', () => heroVideo.classList.add('is-on'), { once: true });
  heroVideo.load();
  const heroPlay = heroVideo.play();
  if (heroPlay && heroPlay.catch) heroPlay.catch(() => {});

  // fonts
  const fontsP = Promise.all([
    document.fonts.load('600 24px Cinzel'), document.fonts.load('700 80px Cinzel'), document.fonts.load('900 100px Cinzel'),
    document.fonts.load('500 40px "Cormorant Garamond"'), document.fonts.load('600 40px "Cormorant Garamond"'),
    document.fonts.load('700 40px "Cormorant Garamond"'), document.fonts.load('italic 500 40px "Cormorant Garamond"'),
  ]).catch(() => {});

  // images
  const entries = Object.entries(IMG);
  const images = {};
  let loaded = 0;
  await Promise.all(entries.map(async ([key, src]) => {
    try { images[key] = await loadImage(src); }
    catch (err) { console.warn(err.message); images[key] = fallbackImage(key); }
    loaded++;
    setProgress(6 + (loaded / entries.length) * 62);
  }));
  await fontsP;
  try { await document.fonts.ready; } catch (e) { /* */ }

  setProgress(74);
  await uiYield();

  museum = await buildMuseum(scene, renderer, images);
  setProgress(94);
  await uiYield();

  buildNav();
  updateChrome(0);
  // get first frame rendered before revealing the landing
  updateTourCamera();
  composer.render();
  await sleep(260);

  setProgress(100);
  await progressDone();
  await sleep(180);
  clearTimeout(watchdog);
  document.body.classList.add('is-ready');
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error(err);
  bootError('Une erreur est survenue : ' + (err && err.message ? err.message : err));
});

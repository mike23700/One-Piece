import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import gsap from 'gsap';
import { buildMuseum, LAYOUT, EXIT } from './museum.js';
import { ROOMS, ROMAN, CREW } from './data.js';
import { CINEMA_VIDEOS } from './cinemaList.js';
import { BOOKS } from './booksList.js';
import { createMusic } from './music.js';
import { createEyecatch } from './eyecatch.js';
import { createHunt } from './hunt.js';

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
const cinemaEl = $('#cinema');
const cineVideo = $('#cine-video');
const cineBackdropEl = $('#cine-backdrop');
const cineMuteBtn = $('#cine-mute');
const cineMuteLabel = $('#cine-mute-label');
const cineInfoEl = $('#cine-info');
const cineTitleEl = $('#cine-title');
const cineSubEl = $('#cine-sub');
const cineCountEl = $('#cine-count');
const cineFillEl = $('#cine-progress-fill');
const cineFadeEl = $('#cine-fade');
const readerEl = $('#reader');
const readerImg = $('#reader-img');
const readerTitleEl = $('#reader-title');
const readerCountEl = $('#reader-count');
const readerTomesEl = $('#reader-tomes');
const readerStage = $('#reader-stage');
const readerPageEl = $('#reader-page');
const readerPrevBtn = $('#reader-prev');
const readerNextBtn = $('#reader-next');
const travelBtn = $('#travel-btn');
const travelLabel = $('#travel-label');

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
const DPR_MAX = IS_TOUCH ? Math.min(window.devicePixelRatio || 1, 1.25) : Math.min(window.devicePixelRatio || 1, 1.6);
const DPR_MIN = Math.min(DPR_MAX, 0.85);
let DPR = DPR_MAX;
renderer.setPixelRatio(DPR);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// les ombres du musée sont statiques : on ne redessine les shadow maps que sur demande
renderer.shadowMap.autoUpdate = false;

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
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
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
  { pos: [0.3, 1.72, -97.8], look: [0, 2.75, -120.2] },
  { pos: [0.3, 1.70, -126.0], look: [-0.5, 3.5, -146.8] },
];

const PITCH = LAYOUT.PITCH;
const state = { mode: 'tour', room: 0, flying: false, started: false, modalOpen: false, world: 'museum', cine: false };
let resumeWalkOnClose = false;
const tour = { look: new THREE.Vector3(...VIEWS[0].look) };
const dummy = new THREE.PerspectiveCamera();
const baseQuat = new THREE.Quaternion();
const parallaxQuat = new THREE.Quaternion();
const parallaxEuler = new THREE.Euler(0, 0, 0, 'YXZ');

const mouse = { x: 0, y: 0, px: 0, py: 0, active: false };
let museum = null;
/*
 * Écrans muraux du cinéma : chargés à la première approche, puis lus uniquement
 * quand la caméra est assez près pour les voir (salles IV et abords). Ailleurs, ou
 * onglet masqué, ou pendant la séance, ils sont en pause : plus de décodage vidéo
 * ni d'envoi de frames au GPU pour rien.
 */
const WALL_ZONE = { near: -70, far: -121 };
let wallVideosLoaded = false;
let wallVideosPlaying = false;
function startWallVideos() {
  if (wallVideosLoaded || !museum) return;
  wallVideosLoaded = true;
  museum.videos.forEach((v) => {
    v.el.preload = 'auto';
    v.el.load();
  });
  syncWallVideos();
}
function syncWallVideos() {
  if (!museum || !wallVideosLoaded) return;
  const z = camera.position.z;
  const want = state.started && state.world === 'museum' && state.mode !== 'cinema' && !document.hidden
    && z < WALL_ZONE.near && z > WALL_ZONE.far;
  if (want === wallVideosPlaying) return;
  wallVideosPlaying = want;
  museum.videos.forEach((v) => {
    if (want) { const p = v.el.play(); if (p && p.catch) p.catch(() => {}); }
    else v.el.pause();
  });
}
document.addEventListener('visibilitychange', syncWallVideos);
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
  if (!state.started || state.mode === 'cinema' || state.world !== 'museum' || traveling) return;
  idx = ((idx % ROOMS.length) + ROOMS.length) % ROOMS.length;
  if (idx === 4) startWallVideos();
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
  $('#seat-btn').hidden = idx !== 4;
  $('#seat-label').textContent = 'S’asseoir — lancer la séance';
  captionEl.classList.remove('is-outside');
  travelBtn.hidden = idx !== 5;
  burstBtn.hidden = true;
  travelLabel.textContent = 'Sortir sur la plage';
  revealCaption(animate);
}
function revealCaption(animate) {
  syncShipStops();
  syncWorldStops();
  // on hisse les voiles depuis le pont : un bouton par destination
  const sailOn = onShip() && !aboard.perch && !shipStop;
  $('#sail-dests').hidden = !sailOn;
  if (sailOn) for (const b of $('#sail-dests').querySelectorAll('[data-dest]')) b.hidden = b.dataset.dest === state.world;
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
  if (idx === 5) prefetchBeach().catch(() => {});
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
  const list = ext() ? ext().interactives : museum?.interactives;
  if (!list) return null;
  ndc.set(nx, ny);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(list, false);
  const maxDist = ext() ? (ext().pickDist ?? 140) : 27;
  if (hits.length && hits[0].distance < maxDist) return hits[0].object;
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

function examineHint(ex) {
  if (ex.kind === 'seat') return 'Cliquez pour vous asseoir';
  if (ex.kind === 'book') return 'Cliquez pour ouvrir le livre';
  if (ex.kind === 'exit') return 'Cliquez pour sortir sur la plage';
  if (ex.kind === 'portal') return 'Cliquez pour rentrer au musée';
  if (ex.kind === 'boat') return onShip() ? (state.world !== 'beach' ? `Cliquez pour redescendre sur ${dockWord()}` : 'Cliquez pour regagner la plage') : 'Cliquez pour embarquer';
  if (ex.kind === 'lion') return 'Cliquez pour vous asseoir sur le lion';
  if (ex.kind === 'sail') return 'Cliquez pour reprendre la mer';
  if (ex.kind === 'enter') return 'Cliquez pour entrer';
  if (ex.kind === 'bounty') return 'Cliquez pour récupérer l’avis de recherche';
  if (ex.kind === 'secret') return 'Cliquez pour entrer dans la salle secrète';
  if (ex.kind === 'treasure') return 'Cliquez pour ouvrir le coffre';
  return 'Cliquez pour examiner';
}

function updateHover() {
  if (!state.started || state.modalOpen || state.mode === 'cinema' || state.cine) { if (tooltipEl.classList.contains('is-on')) hideTooltip(); return; }

  if (state.mode === 'walk') {
    if (!controls.isLocked) { hideTooltip(); return; }
    const obj = pickAt(0, 0);
    if (obj) {
      const ex = obj.userData.exhibit;
      if (hovered !== obj) {
        hovered = obj;
        tooltipEl.innerHTML = `${ex.title || ex.name}<small>${examineHint(ex)}</small>`;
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
      tooltipEl.innerHTML = `${ex.title || ex.name}<small>${examineHint(ex)}</small>`;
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
  if (ext()) return ext().blocked(x, z);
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
  if (state.room === 4) startWallVideos();
  walkVel.set(0, 0, 0);
  keys.clear();
  requestWalkLock();
}

controls.addEventListener('lock', () => {
  if (state.mode !== 'walk') state.mode = 'walk';
  if (music.isOpen) music.close();
  document.body.classList.add('is-walking');
  if (onShip()) {
    // depuis la vue guidée (toit de la cabine), on reprend pied sur la pelouse
    if (!aboard.perch && !state.cine && sh().deck.blocked(aboard.lx, aboard.lz)) { aboard.lx = -3.2; aboard.lz = 0; }
  } else if (!state.cine) {
    const w = ext();
    if (w && w.blocked(camera.position.x, camera.position.z)) {
      // la vue guidée peut être prise depuis la mer ou une hauteur : on reprend pied au point d'apparition
      camera.position.copy(w.spawn.pos);
      camera.lookAt(w.spawn.look);
    }
    walkGround = groundAt(camera.position.x, camera.position.z);
    camera.position.y = walkGround + EYE;
  }
  camera.fov = 56; camera.updateProjectionMatrix();
  hideCaption();
});

controls.addEventListener('unlock', () => {
  document.body.classList.remove('is-walking');
  crosshairEl.classList.remove('aim');
  if (resumeWalkOnClose || state.modalOpen || state.cine || traveling) return;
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
  if (shipWorld() || state.world === 'palace') {
    if (onShip()) tourAboard();
    else flyToBeachView();
    return;
  }
  if (state.world === 'vault') {
    camera.fov = 50; camera.updateProjectionMatrix();
    camera.position.copy(vault.view.pos);
    tour.look.copy(vault.view.look);
    updateTourCamera();
    showVaultCaption(true);
    return;
  }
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

let walkGround = 0;
function groundAt(x, z) {
  return ext() ? ext().groundHeight(x, z) : 0;
}
function museumExitReached(x, z) {
  return x < -8.2 && Math.abs(z - (LAYOUT.hallZ(5) + EXIT.dz)) < EXIT.w / 2 - 0.2;
}

function updateWalk(dt) {
  if (onShip()) { updateDeckWalk(dt); return; }
  if (!controls.isLocked || traveling) return;
  if (!wallVideosLoaded && camera.position.z < -92 && camera.position.z > -122) startWallVideos();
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
  walkGround += (groundAt(nx, nz) - walkGround) * (1 - Math.exp(-12 * dt));
  camera.position.y = walkGround + EYE + Math.sin(bobT) * 0.018 * Math.min(1, moving / 4);

  // franchir une porte en marchant fait changer de monde
  if (state.world === 'museum' && museumExitReached(nx, nz)) travel('beach');
  else if (ext() && ext().atPortal(nx, nz)) travel(ext().portalTo || 'museum');
}

/* ------------------------------------------------------------------ */
/*  Cinéma des Édits — s'asseoir sur une banquette                    */
/* ------------------------------------------------------------------ */
const cinema = { active: false, index: 0, errors: 0, sound: true, fadeTl: null, infoTl: null, h: null, loadToken: 0 };
const cineTmp = { look: new THREE.Vector3(), dir: new THREE.Vector3() };

function pad2(n) { return String(n).padStart(2, '0'); }

function syncMuteBtn() {
  const m = cineVideo.muted;
  cineMuteBtn.classList.toggle('is-off', m);
  cineMuteBtn.setAttribute('aria-pressed', String(!m));
  cineMuteBtn.setAttribute('aria-label', m ? 'Activer le son' : 'Couper le son');
  cineMuteLabel.textContent = m ? 'Muet' : 'Son';
}

function clearLoadHandlers() {
  const h = cinema.h;
  if (!h) return;
  clearTimeout(h.timer);
  cineVideo.removeEventListener('canplay', h.begin);
  cineVideo.removeEventListener('loadeddata', h.begin);
  cineVideo.removeEventListener('error', h.onErr);
  cinema.h = null;
}

function showEditInfo() {
  const v = CINEMA_VIDEOS[cinema.index];
  cineCountEl.textContent = `${pad2(cinema.index + 1)} / ${pad2(CINEMA_VIDEOS.length)}`;
  cineTitleEl.textContent = v.title;
  cineSubEl.textContent = v.sub;
  if (cinema.infoTl) cinema.infoTl.kill();
  cinema.infoTl = gsap.timeline()
    .fromTo(cineInfoEl, { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.8, ease: 'power2.out' })
    .to(cineInfoEl, { opacity: 0, y: 6, duration: 0.9, ease: 'power2.in', delay: 5.2 });
}

function loadEdit(reveal = false) {
  clearLoadHandlers();
  if (!cinema.active) return;
  const item = CINEMA_VIDEOS[cinema.index];
  const token = ++cinema.loadToken;
  cineVideo.pause();
  cineVideo.src = item.src;
  cineVideo.load();
  cineFillEl.style.width = '0%';
  let done = false;

  const begin = () => {
    if (done || token !== cinema.loadToken || !cinema.active) return;
    done = true;
    clearLoadHandlers();
    cinema.errors = 0;
    const p = cineVideo.play();
    if (p && p.catch) p.catch(() => {
      if (token !== cinema.loadToken || !cinema.active) return;
      cinema.sound = false;
      cineVideo.muted = true;
      syncMuteBtn();
      const p2 = cineVideo.play();
      if (p2 && p2.catch) p2.catch(() => {});
    });
    gsap.to(cineVideo, { opacity: 1, duration: 0.5, ease: 'power1.out' });
    if (reveal) gsap.to(cineFadeEl, { opacity: 0, duration: 0.6, ease: 'power1.out' });
    showEditInfo();
  };
  const onErr = () => {
    if (token !== cinema.loadToken || !cinema.active) return;
    clearLoadHandlers();
    cinema.errors += 1;
    if (cinema.errors >= 6) {
      showToast('Lecture impossible : vérifiez les vidéos du dossier.');
      standUp();
      return;
    }
    cinema.index = (cinema.index + 1) % CINEMA_VIDEOS.length;
    gsap.set(cineVideo, { opacity: 0 });
    loadEdit(true);
  };
  cinema.h = { begin, onErr, timer: setTimeout(begin, 3000) };
  cineVideo.addEventListener('canplay', begin);
  cineVideo.addEventListener('loadeddata', begin);
  cineVideo.addEventListener('error', onErr);
}

function changeEdit(delta) {
  if (!cinema.active) return;
  const n = CINEMA_VIDEOS.length;
  cinema.index = ((cinema.index + delta) % n + n) % n;
  if (cinema.fadeTl) cinema.fadeTl.kill();
  if (cinema.infoTl) cinema.infoTl.kill();
  gsap.to(cineInfoEl, { opacity: 0, y: 6, duration: 0.25, ease: 'power2.in' });
  cinema.fadeTl = gsap.timeline()
    .to(cineFadeEl, { opacity: 1, duration: 0.28, ease: 'power1.in' })
    .call(() => { gsap.set(cineVideo, { opacity: 0 }); loadEdit(true); });
}

function sitDown(seatIndex) {
  if (!state.started || state.mode === 'cinema' || !museum || !museum.cinema) return;
  if (state.modalOpen) closeModal(true);
  if (activeFlight) gsap.killTweensOf(activeFlight);
  const token = ++flightToken;
  state.flying = false;
  hideTooltip();
  hideCaption();
  keys.clear();
  cinema.active = true;
  cinema.index = 0;
  cinema.errors = 0;
  cinema.sound = true;
  cineVideo.muted = false;
  syncMuteBtn();
  state.mode = 'cinema';
  document.body.classList.remove('is-walking');
  document.body.classList.add('is-cinema');
  cinemaEl.setAttribute('aria-hidden', 'false');

  // la salle s'éteint : les écrans muraux se mettent en pause, la musique se tait
  syncWallVideos();
  music.close();
  music.duck(true);
  gsap.killTweensOf([cineVideo, cineFadeEl, cineBackdropEl, cineInfoEl]);
  gsap.set(cineVideo, { opacity: 0 });
  gsap.set(cineFadeEl, { opacity: 0 });
  gsap.set(cineBackdropEl, { opacity: 0 });
  gsap.set(cineInfoEl, { opacity: 0 });

  const seat = museum.cinema.seats[seatIndex] || museum.cinema.seats[0];
  const fromPos = camera.position.clone();
  camera.getWorldDirection(cineTmp.dir);
  const fromLook = fromPos.clone().addScaledVector(cineTmp.dir, 10);
  const toPos = seat.pos.clone();
  const toLook = seat.look.clone();
  const fov0 = camera.fov;
  const dur = THREE.MathUtils.clamp(1.1 + fromPos.distanceTo(toPos) * 0.075, 1.4, 2.8);
  const fl = { t: 0 };
  activeFlight = fl;
  state.flying = true;
  gsap.to(fl, {
    t: 1, duration: dur, ease: 'power3.inOut',
    onUpdate: () => {
      if (token !== flightToken) return;
      const e = fl.t;
      camera.position.lerpVectors(fromPos, toPos, e);
      cineTmp.look.lerpVectors(fromLook, toLook, e);
      camera.lookAt(cineTmp.look);
      camera.fov = fov0 + (40 - fov0) * e;
      camera.updateProjectionMatrix();
    },
    onComplete: () => {
      if (token !== flightToken) return;
      state.flying = false;
      camera.position.copy(toPos);
      camera.lookAt(toLook);
      camera.fov = 40;
      camera.updateProjectionMatrix();
      // fondu au noir puis lancement de la séance
      gsap.to(cineBackdropEl, {
        opacity: 1, duration: 0.8, ease: 'power2.inOut', delay: 0.3,
        onComplete: () => { if (cinema.active) loadEdit(false); },
      });
    },
  });
}

function standUp() {
  if (state.mode !== 'cinema') return;
  cinema.active = false;
  cinema.loadToken++;
  clearLoadHandlers();
  if (cinema.fadeTl) cinema.fadeTl.kill();
  if (cinema.infoTl) cinema.infoTl.kill();
  gsap.killTweensOf([cineVideo, cineFadeEl, cineBackdropEl, cineInfoEl]);
  cineVideo.muted = true;
  syncMuteBtn();
  cineVideo.pause();
  setTimeout(() => {
    if (!cinema.active) { cineVideo.pause(); cineVideo.muted = true; }
  }, 300);
  gsap.to(cineVideo, { opacity: 0, duration: 0.6, ease: 'power2.inOut' });
  gsap.to(cineBackdropEl, { opacity: 0, duration: 0.9, ease: 'power2.inOut' });
  gsap.to(cineFadeEl, { opacity: 0, duration: 0.25 });
  gsap.to(cineInfoEl, { opacity: 0, y: 8, duration: 0.35, ease: 'power2.in' });
  state.mode = 'tour';
  document.body.classList.remove('is-cinema');
  cinemaEl.setAttribute('aria-hidden', 'true');

  // les écrans muraux se rallument, la musique reprend
  syncWallVideos();
  music.duck(false);

  // retour à la visite guidée de la salle
  const token = ++flightToken;
  const fromPos = camera.position.clone();
  camera.getWorldDirection(cineTmp.dir);
  const fromLook = fromPos.clone().addScaledVector(cineTmp.dir, 10);
  const toPos = new THREE.Vector3(...VIEWS[4].pos);
  const toLook = new THREE.Vector3(...VIEWS[4].look);
  tour.look.copy(fromLook);
  const fov0 = camera.fov;
  const fl = { t: 0 };
  activeFlight = fl;
  state.flying = true;
  gsap.to(fl, {
    t: 1, duration: 1.6, ease: 'power3.inOut', delay: 0.25,
    onUpdate: () => {
      if (token !== flightToken) return;
      const e = fl.t;
      camera.position.lerpVectors(fromPos, toPos, e);
      tour.look.lerpVectors(fromLook, toLook, e);
      camera.fov = fov0 + (50 - fov0) * e;
      camera.updateProjectionMatrix();
    },
    onComplete: () => {
      if (token !== flightToken) return;
      state.flying = false;
      state.room = 4;
      camera.fov = 50;
      camera.updateProjectionMatrix();
      updateChrome(4);
      showCaption(4, true);
    },
  });
}

/* ------------------------------------------------------------------ */
/*  Bibliothèque — lecteur de tomes                                    */
/* ------------------------------------------------------------------ */
const reader = { open: false, book: 0, page: 0, token: 0, fromWalk: false, tabs: [] };
let readerDrag = null;

function bookPageUrl(bi, p) {
  const b = BOOKS[bi];
  return `${b.dir}${String(p + 1).padStart(3, '0')}.webp`;
}

function savedBookPage(id) {
  try {
    const v = parseInt(localStorage.getItem(`op_book_${id}`) || '1', 10);
    return Number.isFinite(v) ? Math.max(0, v - 1) : 0;
  } catch (e) { return 0; }
}

function saveBookPage(id, p) {
  try { localStorage.setItem(`op_book_${id}`, String(p + 1)); } catch (e) { /* */ }
}

function updateReaderChrome() {
  const b = BOOKS[reader.book];
  readerTitleEl.textContent = `Tome ${b.id} — ${b.name}`;
  reader.tabs.forEach((btn, i) => {
    const on = i === reader.book;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-current', on ? 'true' : 'false');
  });
}

function showBookPage(p) {
  const b = BOOKS[reader.book];
  reader.page = Math.max(0, Math.min(b.pages - 1, p));
  const tok = ++reader.token;
  readerCountEl.textContent = `Page ${reader.page + 1} / ${b.pages}`;
  readerPrevBtn.disabled = reader.page <= 0;
  readerNextBtn.disabled = reader.page >= b.pages - 1;
  readerImg.classList.remove('is-ready');
  readerPageEl.classList.add('is-loading');
  const pre = new Image();
  pre.onload = () => {
    if (tok !== reader.token) return;
    readerImg.src = pre.src;
    readerImg.alt = `${b.name} — page ${reader.page + 1}`;
    readerPageEl.classList.remove('is-loading');
    readerImg.classList.add('is-ready');
  };
  pre.onerror = () => {
    if (tok !== reader.token) return;
    readerPageEl.classList.remove('is-loading');
    readerImg.classList.remove('is-ready');
  };
  pre.src = bookPageUrl(reader.book, reader.page);
  for (const q of [reader.page + 1, reader.page + 2, reader.page - 1]) {
    if (q >= 0 && q < b.pages) { const im = new Image(); im.src = bookPageUrl(reader.book, q); }
  }
  saveBookPage(b.id, reader.page);
}

function turnBookPage(delta) {
  if (!reader.open) return;
  const b = BOOKS[reader.book];
  const p = reader.page + delta;
  if (p < 0 || p >= b.pages) return;
  showBookPage(p);
}

function selectBook(bi, page = null) {
  reader.book = Math.max(0, Math.min(BOOKS.length - 1, bi));
  updateReaderChrome();
  showBookPage(page == null ? savedBookPage(BOOKS[reader.book].id) : page);
}

function openBook(bi, page = null) {
  if (!state.started || state.mode === 'cinema' || reader.open || state.flying) return;
  if (state.modalOpen) closeModal(true);
  reader.open = true;
  state.modalOpen = true;
  hideTooltip();
  reader.fromWalk = state.mode === 'walk';
  readerEl.classList.add('is-open');
  readerEl.setAttribute('aria-hidden', 'false');
  document.body.classList.add('is-reading');
  selectBook(bi ?? 0, page);
  $('#reader-close').focus({ preventScroll: true });
}

function closeBook() {
  if (!reader.open) return;
  reader.open = false;
  reader.token++;
  state.modalOpen = false;
  readerEl.classList.remove('is-open');
  readerEl.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('is-reading');
  if (reader.fromWalk) {
    reader.fromWalk = false;
    showToast('Cliquez sur la scène pour reprendre l’exploration.');
    return;
  }
  canvas.focus({ preventScroll: true });
}

BOOKS.forEach((b, i) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'reader-tome';
  btn.title = `Tome ${b.id} — ${b.name}`;
  btn.innerHTML = `<span class="rt-num">${b.id}</span><span class="rt-txt">Tome ${b.id}</span>`;
  btn.addEventListener('click', () => {
    if (reader.open && reader.book !== i) selectBook(i);
  });
  readerTomesEl.appendChild(btn);
  reader.tabs.push(btn);
});

readerPrevBtn.addEventListener('click', () => turnBookPage(-1));
readerNextBtn.addEventListener('click', () => turnBookPage(1));
$('#reader-close').addEventListener('click', () => closeBook());

readerStage.addEventListener('pointerdown', (e) => {
  if (!reader.open || e.target.closest('button')) return;
  readerDrag = { x: e.clientX, y: e.clientY };
});
readerStage.addEventListener('pointerup', (e) => {
  if (!readerDrag || !reader.open) { readerDrag = null; return; }
  const d = readerDrag;
  readerDrag = null;
  if (e.target.closest('button')) return;
  const dx = e.clientX - d.x, dy = e.clientY - d.y;
  if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.3) { turnBookPage(dx < 0 ? 1 : -1); return; }
  if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
    const r = readerStage.getBoundingClientRect();
    turnBookPage(e.clientX < r.left + r.width / 2 ? -1 : 1);
  }
});
readerStage.addEventListener('pointercancel', () => { readerDrag = null; });

/* ------------------------------------------------------------------ */
/*  Mondes : le musée et la plage du Sunny                             */
/* ------------------------------------------------------------------ */
/*
 * La plage est un module à part, chargé (import dynamique) à la première sortie :
 * le musée ne paie rien tant qu'on n'a pas franchi la porte. Les deux mondes
 * partagent le renderer, la caméra, les contrôles et la chaîne de post-traitement ;
 * seuls la scène rendue, l'exposition et le bloom changent.
 */
let beach = null;
let vault = null;
/* Alabasta (chapitre II) : même principe, son propre morceau de code chargé à la demande */
let alabasta = null;
let alabastaModule = null;
const prefetchAlabasta = () => (alabastaModule ||= import('./world/alabasta.js').catch((err) => { alabastaModule = null; throw err; }));
/* Skypiea (chapitre III) : idem */
let skypiea = null;
let skypieaModule = null;
const prefetchSkypiea = () => (skypieaModule ||= import('./world/skypiea.js').catch((err) => { skypieaModule = null; throw err; }));
let palace = null;
/** le monde extérieur courant (plage, Alabasta, palais, Skypiea, salle secrète), ou null dans le musée */
const ext = () => ({ beach, vault, alabasta, palace, skypiea }[state.world] ?? null);
/** vrai dans les mondes où le Sunny est amarré (plage, Alabasta, Skypiea) */
const shipWorld = (w = state.world) => w === 'beach' || w === 'alabasta' || w === 'skypiea';
/** le monde dont on peut monter sur le Sunny */
const sh = () => (state.world === 'alabasta' && alabasta ? alabasta : state.world === 'skypiea' && skypiea ? skypiea : beach);
/** vrai quand on est à bord du Sunny, quel que soit le monde */
const onShip = () => shipWorld() && !!sh()?.aboard;
/** les mondes où l'on peut hisser les voiles depuis le pont, et leur libellé */
const SAIL_DESTS = [['beach', 'La plage'], ['alabasta', 'Alabasta'], ['skypiea', 'Skypiea']];
/** à quai (Alabasta, Skypiea), on redescend par la passerelle ; libellés propres à chaque monde */
const dockWord = () => (state.world === 'skypiea' ? 'le ponton' : 'le quai');
/** légende du monde extérieur courant (hors pont du Sunny) */
function showWorldCaption(animate = true) {
  if (onShip()) showAboardCaption(animate);
  else if (state.world === 'alabasta') showAlabastaCaption(animate);
  else if (state.world === 'skypiea') showSkypieaCaption(animate);
  else if (state.world === 'palace') showPalaceCaption(animate);
  else if (state.world === 'vault') showVaultCaption(animate);
  else showBeachCaption(animate);
}
let traveling = false;
let worldCovered = false;   // l'eyecatch couvre tout l'écran : inutile de dessiner la 3D
let beachModule = null;
/** télécharge le code de la plage à l'avance (réseau seulement, aucun calcul) */
const prefetchBeach = () => (beachModule ||= import('./world/beach.js').catch((err) => { beachModule = null; throw err; }));
const eyecatch = createEyecatch($('#eyecatch'), CREW);
const MUSEUM_LOOK = { exposure: 1.06, bloom: { strength: 0.34, threshold: 0.86 }, far: 340 };

function applyWorld(to) {
  state.world = to;
  const w = ext();
  const look = w || MUSEUM_LOOK;
  renderPass.scene = w ? w.scene : scene;
  renderer.toneMappingExposure = look.exposure;
  bloomPass.strength = look.bloom.strength;
  bloomPass.threshold = look.bloom.threshold;
  camera.far = look.far;
  camera.updateProjectionMatrix();
  renderer.shadowMap.needsUpdate = true;
  if (w) w.invalidateShadows();
  document.body.classList.toggle('is-beach', !!w);
  syncWallVideos();
}

function showBeachCaption(animate = true) {
  $('#cap-num').textContent = 'Hors les murs';
  $('#cap-title').textContent = 'La plage du Sunny';
  $('#cap-sub').textContent = 'Le monde ouvert · Chapitre I';
  $('#cap-text').textContent = "Au sortir du musée, le sable chaud et la houle : le Thousand Sunny mouille dans la crique, son lion-soleil tourné vers le large. Ce rivage est le premier pas d'un monde à explorer : à bord, on peut hisser les voiles vers Alabasta ou vers Skypiea, l'île dans le ciel.";
  $('#cap-hint').textContent = IS_TOUCH ? 'La barque, au bord de l’eau, mène au Sunny.' : 'Touche E pour marcher sur la plage · la barque, au bord de l’eau, mène au Sunny.';
  $('#seat-btn').hidden = false;
  $('#seat-label').textContent = 'Embarquer sur le Sunny';
  captionEl.classList.add('is-outside');
  travelBtn.hidden = false;
  burstBtn.hidden = true;
  travelLabel.textContent = 'Rentrer au musée';
  revealCaption(animate);
}

function flyToBeachView(spot = null) {
  const token = ++flightToken;
  const fromPos = camera.position.clone();
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  const fromLook = fromPos.clone().addScaledVector(dir, 20);
  const world = ext();
  const target = spot || (worldStop && world.stops ? world.stops.find((s) => s.key === worldStop) : null) || world.view;
  const toPos = target.pos.clone();
  const toLook = target.look.clone();
  tour.look.copy(fromLook);
  const fov0 = camera.fov;
  const fl = { t: 0 };
  activeFlight = fl;
  state.flying = true;
  hideTooltip();
  gsap.to(fl, {
    t: 1, duration: THREE.MathUtils.clamp(1.2 + fromPos.distanceTo(toPos) * 0.03, 1.4, 3.2), ease: 'power2.inOut',
    onUpdate: () => {
      if (token !== flightToken) return;
      camera.position.lerpVectors(fromPos, toPos, fl.t);
      tour.look.lerpVectors(fromLook, toLook, fl.t);
      camera.fov = fov0 + (50 - fov0) * fl.t;
      camera.updateProjectionMatrix();
    },
    onComplete: () => {
      if (token !== flightToken) return;
      state.flying = false;
      showWorldCaption(true);
    },
  });
}

/** transition courte (porte) : un fondu au noir, même interface que l'eyecatch */
let fadeEl = null;
function fadeCover() {
  if (!fadeEl) {
    fadeEl = document.createElement('div');
    fadeEl.style.cssText = 'position:fixed;inset:0;background:#0b0806;opacity:0;pointer-events:none;z-index:84';
    document.body.appendChild(fadeEl);
  }
  gsap.killTweensOf(fadeEl);
  const covered = new Promise((r) => gsap.to(fadeEl, { opacity: 1, duration: 0.45, ease: 'power2.in', onComplete: r }));
  return {
    covered,
    settled: covered,
    reveal: () => new Promise((r) => gsap.to(fadeEl, { opacity: 0, duration: 0.6, ease: 'power2.out', onComplete: r })),
  };
}

async function travel(to) {
  if (traveling || !state.started || state.world === to || state.mode === 'cinema' || reader.open) return;
  traveling = true;
  if (state.modalOpen) closeModal(true);
  if (activeFlight) gsap.killTweensOf(activeFlight);
  flightToken++;
  state.flying = false;
  hideTooltip();
  hideCaption();
  walkVel.set(0, 0, 0);
  keys.clear();
  // eyecatch : un membre de l'équipage surgit avec son jingle pendant le changement de monde
  music.duck(true);
  const from = state.world;
  // franchir une porte (palais) : simple fondu ; changer d'île ou de monde : l'eyecatch
  const ec = (to === 'palace' || from === 'palace')
    ? fadeCover()
    : eyecatch.play({ beach: 'Cap sur la plage du Sunny', vault: 'La salle du trésor', alabasta: 'Cap sur Alabasta', skypiea: 'Cap sur Skypiea' }[to] ?? 'Retour au musée');
  if (to === 'alabasta') prefetchAlabasta().catch(() => {});
  if (to === 'skypiea') prefetchSkypiea().catch(() => {});
  if (to === 'beach') prefetchBeach().catch(() => {});
  await ec.covered;
  worldCovered = true;

  if (to === 'beach' && !beach) {
    try {
      const mod = await prefetchBeach();
      // construire seulement une fois l'affiche posée : le travail ne fige aucune animation en cours
      await ec.settled;
      beach = mod.createBeach(renderer);
      releaseCanvasSources(beach.scene);
      hunt.place('beach', beach.scene, (m) => beach.addInteractive(m), (s) => (s.spot ? { ...s, ...beach.huntSpots[s.spot] } : s));
    } catch (err) {
      console.error(err);
      showToast('La plage n’a pas pu se charger — réessayez dans un instant.');
      worldCovered = false;
      await ec.reveal();
      music.duck(false);
      traveling = false;
      if (state.mode === 'tour') showCaption(state.room, true);
      return;
    }
  }

  // Skypiea : chargé avant de quitter le pont, pour qu'un échec laisse l'équipage à bord
  if (to === 'skypiea' && !skypiea) {
    try {
      const mod = await prefetchSkypiea();
      await ec.settled;
      skypiea = mod.createSkypiea(renderer);
      releaseCanvasSources(skypiea.scene);
    } catch (err) {
      console.error(err);
      showToast('Skypiea n’a pas pu se charger — réessayez dans un instant.');
      worldCovered = false;
      await ec.reveal();
      music.duck(false);
      traveling = false;
      if (state.mode === 'tour') (onShip() ? showAboardCaption(true) : showWorldCaption(true));
      return;
    }
  }

  // on hisse les voiles depuis le pont : on arrive à bord, le Sunny a fait la traversée avec nous
  const sailing = onShip() && shipWorld(to);
  if (onShip()) {
    sh().setAboard(false);
    if (state.world === 'beach') beach.boat.t = 0;
    aboard.perch = false;
    shipStop = null;
  }

  if (to === 'alabasta' && !alabasta) {
    try {
      const mod = await prefetchAlabasta();
      await ec.settled;
      alabasta = mod.createAlabasta(renderer);
      releaseCanvasSources(alabasta.scene);
    } catch (err) {
      console.error(err);
      showToast('Alabasta n’a pas pu se charger — réessayez dans un instant.');
      worldCovered = false;
      await ec.reveal();
      music.duck(false);
      traveling = false;
      if (state.mode === 'tour' && state.world === 'beach') showBeachCaption(true);
      return;
    }
  }

  if (to === 'palace' && !palace) {
    const mod = await import('./world/palace.js');
    await ec.settled;
    palace = mod.createPalace(renderer);
    releaseCanvasSources(palace.scene);
  }

  if (to === 'vault' && !vault) {
    const mod = await import('./world/vault.js');
    await ec.settled;
    vault = mod.createVault(renderer);
    releaseCanvasSources(vault.scene);
  }

  applyWorld(to);
  worldStop = null;
  const walking = state.mode === 'walk';
  camera.fov = walking ? 56 : 50;
  camera.updateProjectionMatrix();
  const w = ext();
  if (w && sailing) {
    const deck = w.deck;
    w.setAboard(true);
    w.tick(0, performance.now() / 1000);
    aboard.lx = deck.spawn.x;
    aboard.lz = deck.spawn.z;
    if (walking) {
      deckEye(aboard.lx, aboard.lz, camera.position);
      bowLook(tour.look);
      camera.lookAt(tour.look);
    } else {
      shipPt(deck.view.pos, camera.position);
      shipPt(deck.view.look, tour.look);
      updateTourCamera();
    }
  } else if (w && from === 'palace') {
    // on ressort sur la terrasse, devant le portail
    const ex = w.palaceExit;
    if (walking) {
      walkGround = ex.pos.y;
      camera.position.set(ex.pos.x, walkGround + EYE, ex.pos.z);
      camera.lookAt(ex.look);
    } else {
      worldStop = 'palais';
      const st = w.stops.find((s) => s.key === 'palais');
      camera.position.copy(st.pos);
      tour.look.copy(st.look);
      updateTourCamera();
    }
  } else if (w) {
    if (walking) {
      walkGround = w.spawn.pos.y;
      camera.position.set(w.spawn.pos.x, walkGround + EYE, w.spawn.pos.z);
      camera.lookAt(w.spawn.look);
    } else {
      camera.position.copy(w.view.pos);
      tour.look.copy(w.view.look);
      updateTourCamera();
    }
  } else if (from === 'vault') {
    // retour par la porte secrète de la salle I
    walkGround = 0;
    camera.position.set(SECRET.x, EYE, SECRET.z - 3.2);
    const look = new THREE.Vector3(0, 2.0, SECRET.z - 14);
    if (walking) camera.lookAt(look);
    else { tour.look.copy(look); updateTourCamera(); }
    state.room = 0;
    updateChrome(0);
  } else {
    const doorZ = LAYOUT.hallZ(5) + EXIT.dz;
    walkGround = 0;
    camera.position.set(-7.0, EYE, doorZ);
    const look = new THREE.Vector3(4, 2.1, doorZ + 2.5);
    if (walking) camera.lookAt(look);
    else { tour.look.copy(look); updateTourCamera(); }
    state.room = 5;
    updateChrome(5);
  }
  // compiler les shaders du monde d'arrivée pendant que l'écran est couvert
  await ec.settled;
  await renderer.compileAsync(renderPass.scene, camera);
  composer.render();
  worldCovered = false;

  await ec.reveal();
  music.duck(false);
  traveling = false;
  if (state.mode === 'tour') {
    if (sailing) showAboardCaption(true);
    else if (to === 'beach') showBeachCaption(true);
    else if (to === 'vault') showVaultCaption(true);
    else if (to === 'alabasta') showAlabastaCaption(true);
    else if (to === 'palace') showPalaceCaption(true);
    else if (to === 'skypiea') showSkypieaCaption(true);
    else showCaption(from === 'vault' ? 0 : 5, true);
  }
}

/* visite guidée d'un monde extérieur : arrêts proposés par le monde (Alabasta) */
let worldStop = null;
let worldStopsEl = null;
function ensureWorldStops(w) {
  if (!worldStopsEl) {
    worldStopsEl = document.createElement('div');
    worldStopsEl.className = 'cap-stops cap-reveal';
    travelBtn.before(worldStopsEl);
  }
  if (worldStopsEl.dataset.world === state.world) return;
  worldStopsEl.dataset.world = state.world;
  worldStopsEl.replaceChildren();
  const add = (key, label) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cap-stop';
    b.dataset.stop = key;
    b.textContent = label;
    b.addEventListener('click', () => goToWorldStop(key));
    worldStopsEl.appendChild(b);
  };
  for (const st of w.stops) add(st.key, st.label);
  add('overview', 'Vue d’ensemble');
}
function syncWorldStops() {
  const w = ext();
  const on = !!(w && w.stops && state.mode === 'tour' && !onShip());
  if (on) ensureWorldStops(w);
  if (!worldStopsEl) return;
  worldStopsEl.hidden = !on;
  if (on) for (const b of worldStopsEl.children) b.hidden = b.dataset.stop === (worldStop || 'overview');
}
function goToWorldStop(key) {
  const w = ext();
  if (!w || state.flying || traveling) return;
  const st = key === 'overview' ? null : w.stops.find((s) => s.key === key);
  if (st?.enter) { travel(st.enter); return; }
  worldStop = st ? key : null;
  hideCaption();
  flyToBeachView(st);
}

function showAlabastaCaption(animate = true) {
  const st = worldStop && alabasta.stops.find((s) => s.key === worldStop);
  $('#cap-num').textContent = st ? 'Alabasta' : 'Hors les murs';
  $('#cap-title').textContent = st ? st.label : 'Alabasta';
  $('#cap-sub').textContent = st ? st.sub : 'Le royaume des sables · Chapitre II';
  $('#cap-text').textContent = st ? st.text : "Le Sunny a accosté au port d'Alubarna. Derrière le quai, la capitale monte en terrasses de terre crue jusqu'au palais royal, perché sur son plateau de grès ; la tour de l'horloge veille sur la grand-place, et les canards de course filent autour de l'oasis.";
  $('#cap-hint').textContent = IS_TOUCH ? 'Touchez le palais, la tour, Karoo ou la passerelle du Sunny.' : 'Touche E pour arpenter la ville · cliquez sur le palais, la tour de l’horloge, Karoo ou la passerelle du Sunny.';
  $('#seat-label').textContent = 'Monter à bord du Sunny';
  $('#seat-btn').hidden = false;
  burstBtn.hidden = true;
  captionEl.classList.add('is-outside');
  travelBtn.hidden = false;
  travelLabel.textContent = 'Reprendre la mer vers la plage';
  revealCaption(animate);
}

function showPalaceCaption(animate = true) {
  const st = worldStop && palace.stops.find((s) => s.key === worldStop);
  $('#cap-num').textContent = "Palais d'Alubarna";
  $('#cap-title').textContent = st ? st.label : 'La salle du trône';
  $('#cap-sub').textContent = st ? st.sub : 'Alabasta · le palais royal';
  $('#cap-text').textContent = st ? st.text : "Passé le portail, la fraîcheur : une nef de grès entre seize colonnes, le soleil du désert filtré par les moucharabiehs, et au bout du tapis rouge, le trône des Nefertari. Dans le bas-côté, sous un rai de lumière, un bloc de pierre noire attend qu'on sache le lire.";
  $('#cap-hint').textContent = IS_TOUCH ? 'Touchez le trône ou le Ponéglyphe.' : 'Touche E pour marcher dans la salle · cliquez sur le trône ou le Ponéglyphe.';
  $('#seat-btn').hidden = true;
  burstBtn.hidden = true;
  captionEl.classList.add('is-outside');
  travelBtn.hidden = false;
  travelLabel.textContent = 'Sortir sur la terrasse';
  revealCaption(animate);
}

function showSkypieaCaption(animate = true) {
  const st = worldStop && skypiea.stops.find((s) => s.key === worldStop);
  $('#cap-num').textContent = st ? 'Skypiea' : 'Hors les murs';
  $('#cap-title').textContent = st ? st.label : 'Skypiea';
  $('#cap-sub').textContent = st ? st.sub : 'L’île céleste · Chapitre III';
  $('#cap-text').textContent = st ? st.text : "À dix mille mètres, la mer est un nuage. Le Sunny s'est amarré au ponton d'Angel Beach ; au-delà de la plage, l'île de terre d'Upper Yard porte sa jungle géante, les ruines de Shandora et le Giant Jack, qui monte jusqu'à la Cloche d'or.";
  $('#cap-hint').textContent = IS_TOUCH ? 'Touchez la conque, les ruines, le Giant Jack, la cloche ou la passerelle du Sunny.' : 'Touche E pour marcher sur le nuage · cliquez sur la conque, Shandora, le Giant Jack, la Cloche d’or ou la passerelle.';
  $('#seat-label').textContent = 'Monter à bord du Sunny';
  $('#seat-btn').hidden = false;
  burstBtn.hidden = true;
  captionEl.classList.add('is-outside');
  travelBtn.hidden = false;
  travelLabel.textContent = 'Reprendre la mer vers la plage';
  revealCaption(animate);
}

function showVaultCaption(animate = true) {
  $('#cap-num').textContent = 'Salle secrète';
  $('#cap-title').textContent = 'Le One Piece';
  $('#cap-sub').textContent = 'Le trésor de Gol D. Roger';
  $('#cap-text').textContent = "Dix avis de recherche, dix compagnons : l'équipage est au complet. Sous la coupole, le coffre de Roger déborde de lumière. Personne ne sait ce qu'il contient vraiment — et c'est peut-être mieux ainsi.";
  $('#cap-hint').textContent = IS_TOUCH ? 'Touchez le coffre.' : 'Touche E pour marcher dans la salle · cliquez sur le coffre.';
  $('#seat-btn').hidden = true;
  burstBtn.hidden = true;
  captionEl.classList.add('is-outside');
  travelBtn.hidden = false;
  travelLabel.textContent = 'Retour au musée';
  revealCaption(animate);
}

{
  // destinations depuis le pont : un bouton par monde, celui où l'on est reste caché
  const dests = $('#sail-dests');
  for (const [key, label] of SAIL_DESTS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cap-stop';
    b.dataset.dest = key;
    b.textContent = label;
    b.addEventListener('click', () => travel(key));
    dests.appendChild(b);
  }
}
const burstBtn = $('#burst-btn');
burstBtn.addEventListener('click', () => coupDeBurst());
travelBtn.addEventListener('click', () => {
  if (onShip()) disembark();
  else if (state.world === 'alabasta' || state.world === 'skypiea') travel('beach');
  else if (state.world === 'palace') travel('alabasta');
  else travel(state.world === 'museum' ? 'beach' : 'museum');
});

/* ------------------------------------------------------------------ */
/*  À bord du Thousand Sunny : barque, échelle, pont, tête du lion     */
/* ------------------------------------------------------------------ */
/*
 * Les déplacements « cinématiques » (s'asseoir dans la barque, ramer, grimper)
 * passent par cineTo : la caméra rejoint une cible recalculée à chaque image,
 * car le navire et la barque bougent avec la houle. Espace ou Échap accélère
 * la séquence. Sur le pont, la position est tenue dans le repère du navire :
 * on marche sur la pelouse et l'on tangue avec lui.
 */
const aboard = { lx: 0, lz: 0, perch: false, vel: new THREE.Vector3(), bob: 0 };
const cineTweens = new Set();
let cineSkip = false;
const cv = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3() };
const shipInv = new THREE.Quaternion();

function trackTween(tw) {
  cineTweens.add(tw);
  if (cineSkip) tw.progress(1);
  return tw;
}

function cineTo({ pos, look, lookFrom = null, duration, ease = 'power2.inOut', follow = false }) {
  return new Promise((resolve) => {
    const fromPos = camera.position.clone();
    const fromLook = tour.look.clone();
    const p = { e: 0 };
    const tw = gsap.to(p, {
      e: 1, duration, ease,
      onUpdate: () => {
        if (follow) camera.position.copy(pos());
        else camera.position.lerpVectors(fromPos, pos(), p.e);
        // lookFrom : point de départ mobile (ex. droit devant la barque), sinon point figé
        tour.look.lerpVectors(lookFrom ? lookFrom() : fromLook, look(), p.e);
      },
      onComplete: () => { cineTweens.delete(tw); resolve(); },
    });
    trackTween(tw);
  });
}

function startCine() {
  if (state.cine || traveling || !shipWorld()) return false;
  if (state.modalOpen) closeModal(true);
  if (music.isOpen) music.close();
  if (activeFlight) gsap.killTweensOf(activeFlight);
  flightToken++;
  state.flying = false;
  traveling = true;
  state.cine = true;
  cineSkip = false;
  hideTooltip();
  hideCaption();
  keys.clear();
  walkVel.set(0, 0, 0);
  aboard.vel.set(0, 0, 0);
  const dir = cv.d;
  camera.getWorldDirection(dir);
  tour.look.copy(camera.position).addScaledVector(dir, 10);
  if (state.mode === 'walk' && controls.isLocked) showToast('Espace : passer la traversée', 2200);
  return true;
}

function endCine() {
  state.cine = false;
  traveling = false;
  cineSkip = false;
  cineTweens.clear();
  if (state.mode === 'walk') {
    if (!controls.isLocked) showToast('Cliquez sur la scène pour reprendre l’exploration.');
  } else {
    showWorldCaption(true);
  }
}

const shipPt = (arr, out) => sh().shipToWorld(out.set(arr[0], arr[1], arr[2]), out);
const deckEye = (lx, lz, out) => sh().shipToWorld(out.set(lx, sh().deck.height + EYE, lz), out);
const bowLook = (out) => shipPt([60, sh().deck.height + 1.2, 0], out);

async function board() {
  const w = sh();
  if (w.aboard || !startCine()) return;
  const deck = w.deck;
  if (w.gangway) {
    // à quai : on gravit la passerelle jusqu'au plat-bord
    const g = w.gangway;
    await cineTo({ pos: () => cv.a.copy(g.foot).setY(g.foot.y + EYE), look: () => cv.b.copy(g.top).setY(g.top.y + 1.2), duration: 1.6 });
    await cineTo({ pos: () => w.shipToWorld(deck.ladderTop(cv.a), cv.a), look: () => deckEye(deck.spawn.x + 3, deck.spawn.z + 1.5, cv.b), duration: 1.8 });
    return boardFinish(w);
  }
  // 1. on s'installe dans la barque
  await cineTo({ pos: () => beach.boatSeat(cv.a), look: () => beach.boatAhead(cv.b), duration: 1.7 });
  // 2. traversée à la rame jusqu'au flanc du Sunny
  beach.boat.rowing = true;
  const crossing = 9.5;
  const row = new Promise((resolve) => {
    const tw = gsap.to(beach.boat, { t: 1, duration: crossing, ease: 'sine.inOut', onComplete: () => { cineTweens.delete(tw); resolve(); } });
    trackTween(tw);
  });
  await Promise.all([row, cineTo({
    follow: true, pos: () => beach.boatSeat(cv.a), lookFrom: () => beach.boatAhead(cv.c),
    look: () => beach.shipToWorld(deck.ladderTop(cv.b), cv.b), duration: crossing, ease: 'sine.inOut',
  })]);
  beach.boat.rowing = false;
  // 3. l'échelle de corde, puis le pont
  await cineTo({ pos: () => beach.shipToWorld(deck.ladderFoot(cv.a), cv.a), look: () => beach.shipToWorld(deck.ladderTop(cv.b), cv.b), duration: 1.0 });
  await cineTo({ pos: () => beach.shipToWorld(deck.ladderTop(cv.a), cv.a), look: () => deckEye(deck.spawn.x + 3, deck.spawn.z + 1.5, cv.b), duration: 1.5 });
  return boardFinish(beach);
}

async function boardFinish(w) {
  const deck = w.deck;
  w.setAboard(true);
  shipStop = null;
  aboard.lx = deck.spawn.x;
  aboard.lz = deck.spawn.z;
  aboard.perch = false;
  await cineTo({ pos: () => deckEye(aboard.lx, aboard.lz, cv.a), look: () => bowLook(cv.b), duration: 1.0 });
  if (state.mode === 'tour') {
    await cineTo({ pos: () => shipPt(deck.view.pos, cv.a), look: () => shipPt(deck.view.look, cv.b), duration: 1.6 });
  }
  endCine();
}

async function disembark() {
  const w = sh();
  if (!w.aboard || !startCine()) return;
  const deck = w.deck;
  aboard.perch = false;
  await leaveRoomFirst();
  if (w.gangway) {
    const g = w.gangway;
    await cineTo({ pos: () => w.shipToWorld(deck.ladderTop(cv.a), cv.a), look: () => cv.b.copy(g.foot).setY(g.foot.y + 0.6), duration: 1.4 });
    w.setAboard(false);
    walkGround = w.groundHeight(g.foot.x, g.foot.z + 1.5);
    await cineTo({ pos: () => cv.a.set(g.foot.x, walkGround + EYE, g.foot.z + 1.5), look: () => cv.b.copy(g.look), duration: 1.8 });
    if (state.mode === 'tour') await cineTo({ pos: () => w.view.pos, look: () => w.view.look, duration: 2.0 });
    endCine();
    return;
  }
  await cineTo({ pos: () => beach.shipToWorld(deck.ladderTop(cv.a), cv.a), look: () => beach.boatSeat(cv.b), duration: 1.4 });
  await cineTo({ pos: () => beach.shipToWorld(deck.ladderFoot(cv.a), cv.a), look: () => beach.boatSeat(cv.b), duration: 1.0 });
  await cineTo({ pos: () => beach.boatSeat(cv.a), look: () => cv.b.copy(beach.landing).setY(2.2), duration: 1.0 });
  beach.setAboard(false);
  beach.boat.rowing = true;
  const crossing = 8.5;
  const row = new Promise((resolve) => {
    const tw = gsap.to(beach.boat, { t: 0, duration: crossing, ease: 'sine.inOut', onComplete: () => { cineTweens.delete(tw); resolve(); } });
    trackTween(tw);
  });
  await Promise.all([row, cineTo({
    follow: true, pos: () => beach.boatSeat(cv.a), lookFrom: () => beach.boatAhead(cv.c),
    look: () => cv.b.copy(beach.landing).setY(2.2), duration: crossing, ease: 'sine.inOut',
  })]);
  beach.boat.rowing = false;
  const land = beach.landing;
  walkGround = beach.groundHeight(land.x, land.z);
  await cineTo({
    pos: () => cv.a.set(land.x, walkGround + EYE, land.z),
    look: () => cv.b.set(land.x - 4, 2.4, land.z + 14),
    duration: 1.6,
  });
  if (state.mode === 'tour') {
    await cineTo({ pos: () => beach.view.pos, look: () => beach.view.look, duration: 2.0 });
  }
  endCine();
}

async function perchOn() {
  if (!sh().aboard || aboard.perch || !startCine()) return;
  const deck = sh().deck;
  await leaveRoomFirst();
  await cineTo({ pos: () => shipPt(deck.perch.pos, cv.a), look: () => shipPt(deck.perch.look, cv.b), duration: 2.0 });
  aboard.perch = true;
  endCine();
  if (state.mode === 'walk') showToast('Avancez (Z/W) pour redescendre du lion.', 2600);
}

async function perchOff() {
  if (!aboard.perch || !startCine()) return;
  const deck = sh().deck;
  aboard.perch = false;
  aboard.lx = deck.perchExit.x;
  aboard.lz = deck.perchExit.z;
  await cineTo({ pos: () => deckEye(aboard.lx, aboard.lz, cv.a), look: () => shipPt([-20, deck.height + 1.5, 0], cv.b), duration: 1.5 });
  endCine();
}

/* ------------------------------------------------------------------ */
/*  Chasse aux primes et salle secrète                                 */
/* ------------------------------------------------------------------ */
/** porte secrète : mur du fond de la salle I, derrière le visiteur qui entre */
const SECRET = { x: 4.3, z: LAYOUT.D / 2 - 0.02 };   // à droite du logo et du texte d'accueil
const huntChip = $('#hunt-chip');
const huntLabel = $('#hunt-label');
const hunt = createHunt(CREW, {
  onFound(member, n, total) {
    syncHuntChip();
    gsap.fromTo(huntChip, { scale: 1.18 }, { scale: 1, duration: 0.6, ease: 'back.out(3)' });
    if (n >= total) {
      showToast('Les dix avis de recherche sont réunis ! Une porte secrète s’est ouverte au fond de la salle I.', 6000);
      openSecretDoor(true);
    } else {
      showToast(`Avis de recherche retrouvé : ${member.name} — ${n} / ${total}`, 3200);
    }
  },
});
function syncHuntChip() {
  huntLabel.textContent = `Primes ${hunt.count} / ${hunt.total}`;
  huntChip.classList.toggle('is-done', hunt.complete);
}
syncHuntChip();
huntChip.addEventListener('click', () => {
  showToast(hunt.complete
    ? 'L’équipage est au complet : la porte secrète vous attend au fond de la salle I.'
    : `Dix avis de recherche sont cachés dans le musée et sur la plage. Trouvés : ${hunt.count} / ${hunt.total}.`, 4200);
});

let secretDoor = null;
function openSecretDoor(animate) {
  if (secretDoor || !museum) return;
  const g = new THREE.Group();
  const ow = 2.3, oh = 3.6;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(ow, oh), new THREE.MeshBasicMaterial({ color: 0xffd58a, toneMapped: false }));
  glow.position.y = oh / 2;
  g.add(glow);
  for (const sx of [-1, 1]) {
    const j = new THREE.Mesh(new THREE.BoxGeometry(0.3, oh + 0.1, 0.3), new THREE.MeshStandardMaterial({ color: 0xc9a25a, metalness: 1, roughness: 0.3 }));
    j.position.set(sx * (ow / 2 + 0.15), (oh + 0.1) / 2, 0.1);
    g.add(j);
  }
  const top = new THREE.Mesh(new THREE.BoxGeometry(ow + 0.9, 0.34, 0.36), new THREE.MeshStandardMaterial({ color: 0xc9a25a, metalness: 1, roughness: 0.3 }));
  top.position.set(0, oh + 0.17, 0.1);
  g.add(top);
  g.position.set(SECRET.x, 0, SECRET.z);
  g.rotation.y = Math.PI;
  scene.add(g);
  glow.userData.exhibit = { title: 'La salle secrète', sub: 'Le trésor de Gol D. Roger', kind: 'secret' };
  museum.interactives.push(glow);
  secretDoor = g;
  if (animate) gsap.from(g.scale, { y: 0.001, duration: 1.4, ease: 'power3.out' });
}

function openTreasure() {
  showToast('Le couvercle résiste… Roger l’a dit : le trésor, il faut aller le chercher soi-même.', 4600);
}

/* ------------------------------------------------------------------ */
/*  Coup de Burst : le Sunny bondit par-dessus les vagues              */
/* ------------------------------------------------------------------ */
/** Effets sonores synthétisés : grondement, détonation d'air, gerbe d'eau. */
const sfx = (() => {
  let ctx = null;
  const ac = () => (ctx ||= new (window.AudioContext || window.webkitAudioContext)());
  function noise(c, dur) {
    const b = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = b;
    return src;
  }
  function shaped(dur, { type = 'lowpass', f0, f1, q = 0.8, peak = 0.5, attack = 0.02 }) {
    const c = ac();
    if (c.state === 'suspended') c.resume();
    const t = c.currentTime;
    const n = noise(c, dur);
    const f = c.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.connect(f).connect(g).connect(c.destination);
    n.start(t);
  }
  return {
    charge: () => shaped(1.2, { f0: 60, f1: 420, peak: 0.35, attack: 1.0 }),
    boom: () => {
      shaped(1.6, { f0: 900, f1: 50, peak: 0.9, attack: 0.01 });
      shaped(2.6, { type: 'bandpass', f0: 2400, f1: 300, q: 1.4, peak: 0.25, attack: 0.05 });
    },
    splash: () => shaped(1.8, { type: 'bandpass', f0: 1800, f1: 220, q: 0.6, peak: 0.6, attack: 0.02 }),
  };
})();

async function coupDeBurst() {
  if (!beach?.aboard || !startCine()) return;
  const b = beach.burst;
  const chase = () => shipPt([-34, 11, 20], cv.a);
  const target = () => shipPt([6, 3.5, 0], cv.b);
  // la caméra quitte le pont pour un plan large, côté large
  await cineTo({ pos: chase, look: target, duration: 1.8 });
  // 1. le navire se tasse, l'air se comprime dans la poupe
  b.active = true;
  sfx.charge();
  const stern = -beach.shipLength / 2;
  beach.burstPuff(stern - 0.4, 3.4, 0, { color: 0xbfe6ff, size: 2.5, grow: 3, life: 1.2, additive: true });
  await new Promise((resolve) => trackTween(gsap.to(b, { h: -0.45, pitch: -0.05, duration: 1.1, ease: 'power2.in', onComplete: resolve })));
  // 2. détonation : le Sunny décolle, la caméra le suit en vol
  sfx.boom();
  for (let i = 0; i < 4; i++) beach.burstPuff(stern - 1 - i * 2.2, 3.2, (Math.random() - 0.5) * 2, { size: 5 + i, grow: 9, life: 1.6 + i * 0.2 });
  beach.burstPuff(stern - 0.6, 3.3, 0, { color: 0xfff2d0, size: 7, grow: 4, life: 0.5, additive: true });
  const FLIGHT = 3.4, DIST = 62, APEX = 24;
  const arc = { u: 0 };
  const flight = new Promise((resolve) => trackTween(gsap.to(arc, {
    u: 1, duration: FLIGHT, ease: 'none',
    onUpdate: () => {
      const u = arc.u;
      b.dist = DIST * (u * (1.25 - 0.25 * u));     // élan au départ, freinage à la fin
      b.h = APEX * 4 * u * (1 - u) - 0.45 * (1 - u);
      b.pitch = 0.2 * (1 - 2 * u);                  // nez levé, puis piqué vers la mer
    },
    onComplete: resolve,
  })));
  await Promise.all([flight, cineTo({ follow: true, pos: chase, look: target, duration: FLIGHT, ease: 'none' })]);
  // 3. amerrissage dans une gerbe d'écume
  sfx.splash();
  beach.splash();
  await new Promise((resolve) => trackTween(gsap.timeline({ onComplete: resolve })
    .to(b, { h: -0.9, pitch: 0.04, duration: 0.25, ease: 'power2.out' })
    .to(b, { h: 0, pitch: 0, duration: 1.6, ease: 'elastic.out(1, 0.45)' })));
  await cineTo({ follow: true, pos: chase, look: target, duration: 1.2 });
  // 4. coupure façon anime : retour au mouillage pendant l'eyecatch
  music.duck(true);
  const ec = eyecatch.play('Coup de Burst !');
  await ec.covered;
  b.dist = 0; b.h = 0; b.pitch = 0;
  b.active = false;
  renderer.shadowMap.needsUpdate = true;
  aboard.perch = false;
  const deck = beach.deck;
  shipPt(deck.view.pos, camera.position);
  shipPt(deck.view.look, tour.look);
  if (state.mode === 'walk') {
    aboard.lx = deck.spawn.x; aboard.lz = deck.spawn.z;
    deckEye(aboard.lx, aboard.lz, camera.position);
    bowLook(tour.look);
  }
  camera.lookAt(tour.look);
  await ec.reveal();
  music.duck(false);
  endCine();
}

async function tourAboard() {
  if (aboard.perch) { showAboardCaption(true); return; }
  if (!startCine()) return;
  const deck = sh().deck;
  shipStop = deck.roomAt ? deck.roomAt(aboard.lx, aboard.lz) : null;
  const spot = shipStop ? deck.rooms[shipStop].view : deck.view;
  await cineTo({ pos: () => shipPt(spot.pos, cv.a), look: () => shipPt(spot.look, cv.b), duration: 1.5 });
  endCine();
}

function showAboardCaption(animate = true) {
  ensureShipStops();
  if (shipStop && !aboard.perch) { showShipRoomCaption(animate); return; }
  $('#cap-num').textContent = 'À bord';
  $('#cap-title').textContent = 'Le Thousand Sunny';
  if (aboard.perch) {
    $('#cap-sub').textContent = 'Sur la tête du lion';
    $('#cap-text').textContent = "La place de Luffy, celle qu'il ne cède à personne : assis sur la crinière du lion-soleil, face au large. D'ici, la mer n'a pas de fin, et l'aventure commence toujours par l'horizon.";
    $('#cap-hint').textContent = IS_TOUCH ? '' : 'Touche E pour regarder autour de vous.';
    $('#seat-label').textContent = 'Descendre du lion';
  } else {
    $('#cap-sub').textContent = 'Le pont-pelouse';
    $('#cap-text').textContent = "Bâti par Franky avec le bois de l'Arbre Adam : une pelouse sur le pont, une balançoire, un nid-de-pie rond et, à la proue, le lion-soleil. Ici l'équipage pêche, se dispute, fait la fête — et repart toujours.";
    $('#cap-hint').textContent = IS_TOUCH ? 'Touchez la tête du lion.' : state.world === 'beach' ? 'Touche E pour marcher sur le pont · B pour le Coup de Burst · cliquez sur la tête du lion.' : 'Touche E pour marcher sur le pont · cliquez sur la tête du lion ou sur la passerelle.';
    $('#seat-label').textContent = 'S’asseoir sur le lion';
  }
  $('#seat-btn').hidden = false;
  captionEl.classList.add('is-outside');
  travelBtn.hidden = false;
  burstBtn.hidden = aboard.perch || state.world !== 'beach';   // à quai, le Sunny ne bondit pas au milieu de la ville
  travelLabel.textContent = state.world !== 'beach' ? `Redescendre sur ${dockWord()}` : 'Retour à la plage';
  revealCaption(animate);
}

function updateDeckWalk(dt) {
  if (traveling) return;
  const deck = sh().deck;
  if (aboard.perch) {
    shipPt(deck.perch.pos, camera.position);
    const k = keys;
    if (controls.isLocked && (k.has('KeyW') || k.has('ArrowUp') || k.has('KeyS') || k.has('ArrowDown'))) perchOff();
    return;
  }
  if (controls.isLocked) {
    const k = keys;
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const sd = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const running = k.has('ShiftLeft') || k.has('ShiftRight');
    camera.getWorldDirection(walkTmp.fwd);
    walkTmp.fwd.y = 0;
    if (walkTmp.fwd.lengthSq() < 1e-5) walkTmp.fwd.set(0, 0, -1);
    walkTmp.fwd.normalize();
    walkTmp.right.crossVectors(walkTmp.fwd, camera.up).normalize();
    walkTmp.wish.set(0, 0, 0).addScaledVector(walkTmp.fwd, f).addScaledVector(walkTmp.right, sd);
    // direction voulue (monde) → repère du navire
    shipInv.copy(sh().shipQuaternion()).invert();
    walkTmp.wish.applyQuaternion(shipInv);
    walkTmp.wish.y = 0;
    if (walkTmp.wish.lengthSq() > 0) walkTmp.wish.normalize();
    walkTmp.target.copy(walkTmp.wish).multiplyScalar(running ? 5.6 : 3.4);
    aboard.vel.lerp(walkTmp.target, 1 - Math.exp(-9 * dt));
    let nx = aboard.lx + aboard.vel.x * dt;
    let nz = aboard.lz + aboard.vel.z * dt;
    if (deck.blocked(nx, aboard.lz)) { nx = aboard.lx; aboard.vel.x *= 0.2; }
    if (deck.blocked(nx, nz)) { nz = aboard.lz; aboard.vel.z *= 0.2; }
    aboard.lx = nx;
    aboard.lz = nz;
    const moving = aboard.vel.length();
    bobT += dt * (running ? 11 : 8) * Math.min(1, moving / 3.4);
    aboard.bob = Math.sin(bobT) * 0.018 * Math.min(1, moving / 3.4);
  }
  sh().shipToWorld(cv.c.set(aboard.lx, deck.height + EYE + aboard.bob, aboard.lz), camera.position);
}

/** En visite guidée à bord, la caméra suit le navire (houle comprise). */
function followShipTour() {
  const deck = sh().deck;
  const spot = aboard.perch ? deck.perch : (shipStop ? deck.rooms[shipStop].view : deck.view);
  shipPt(spot.pos, camera.position);
  shipPt(spot.look, tour.look);
}

/* ------------------------------------------------------------------ */
/*  Pièces du Sunny : cuisine de Sanji, aquarium-salon                 */
/* ------------------------------------------------------------------ */
/*
 * Arrêts de la visite guidée à l'intérieur du château arrière. Le trajet
 * (deck.rooms[clé].path) passe par les portes ; à l'aller comme au retour,
 * la caméra pivote en douceur (interpolation de cap, pas de point de visée
 * qui traverserait la caméra).
 */
let shipStop = null;   // 'kitchen' | 'aquarium' | null (sur le pont)
let stopsEl = null;

function ensureShipStops() {
  if (stopsEl || !beach) return;
  stopsEl = document.createElement('div');
  stopsEl.id = 'ship-stops';
  stopsEl.className = 'cap-stops cap-reveal';
  stopsEl.hidden = true;
  const add = (key, label) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cap-stop';
    b.dataset.stop = key;
    b.textContent = label;
    b.addEventListener('click', () => (key === 'deck' ? leaveShipStop() : goToShipStop(key)));
    stopsEl.appendChild(b);
  };
  for (const [key, room] of Object.entries(sh().deck.rooms || {})) add(key, room.label);
  add('deck', 'Retour sur le pont');
  travelBtn.before(stopsEl);
}

function syncShipStops() {
  if (!stopsEl) return;
  const on = onShip() && !aboard.perch;
  stopsEl.hidden = !on;
  if (!on) return;
  for (const b of stopsEl.children) b.hidden = b.dataset.stop === (shipStop || 'deck');
}

/** Comme cineTo, mais le regard tourne par son cap (yaw/pitch) au lieu de glisser en ligne droite. */
function cineAim({ pos, look, duration, ease = 'power2.inOut' }) {
  return new Promise((resolve) => {
    const fromPos = camera.position.clone();
    const d0 = new THREE.Vector3().subVectors(tour.look, fromPos).normalize();
    const yaw0 = Math.atan2(d0.x, d0.z);
    const pit0 = Math.asin(THREE.MathUtils.clamp(d0.y, -1, 1));
    const to = new THREE.Vector3(), at = new THREE.Vector3(), dir = new THREE.Vector3();
    const p = { e: 0 };
    const tw = gsap.to(p, {
      e: 1, duration, ease,
      onUpdate: () => {
        to.copy(pos());
        at.copy(look());
        camera.position.lerpVectors(fromPos, to, p.e);
        dir.subVectors(at, to).normalize();
        let dy = Math.atan2(dir.x, dir.z) - yaw0;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        const yaw = yaw0 + dy * p.e;
        const pit = pit0 + (Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)) - pit0) * p.e;
        tour.look.set(
          camera.position.x + Math.sin(yaw) * Math.cos(pit) * 10,
          camera.position.y + Math.sin(pit) * 10,
          camera.position.z + Math.cos(yaw) * Math.cos(pit) * 10,
        );
      },
      onComplete: () => { cineTweens.delete(tw); resolve(); },
    });
    trackTween(tw);
  });
}

/** Ressort de la pièce courante par ses portes, regard vers la proue (caméra déjà en cinématique). */
async function shipPathOut(room) {
  const path = room.path;
  for (let i = path.length - 2; i >= 0; i--) {
    const pt = path[i];
    await cineAim({ pos: () => shipPt(pt.pos, cv.a), look: () => shipPt([20, pt.pos[1] - 0.2, pt.pos[2]], cv.b), duration: i === path.length - 2 ? 1.3 : 0.9 });
  }
}

async function leaveRoomFirst() {
  if (!shipStop) return;
  const room = sh().deck.rooms[shipStop];
  shipStop = null;
  await shipPathOut(room);
}

async function goToShipStop(key) {
  if (!sh() || !sh().aboard || shipStop === key || !sh().deck.rooms?.[key] || !startCine()) return;
  const deck = sh().deck;
  aboard.perch = false;
  await leaveRoomFirst();
  const room = deck.rooms[key];
  for (let i = 0; i < room.path.length; i++) {
    const pt = room.path[i];
    await cineAim({ pos: () => shipPt(pt.pos, cv.a), look: () => shipPt(pt.look, cv.b), duration: i === 0 ? 1.7 : 1.1 });
  }
  shipStop = key;
  aboard.lx = room.spawn.x;
  aboard.lz = room.spawn.z;
  endCine();
}

async function leaveShipStop() {
  if (!sh() || !sh().aboard || !shipStop || !startCine()) return;
  const deck = sh().deck;
  const out = deck.rooms[shipStop].path[0].pos;
  await leaveRoomFirst();
  aboard.lx = out[0];
  aboard.lz = out[2];
  await cineAim({ pos: () => shipPt(deck.view.pos, cv.a), look: () => shipPt(deck.view.look, cv.b), duration: 1.8 });
  endCine();
}

function showShipRoomCaption(animate = true) {
  const room = sh().deck.rooms[shipStop];
  $('#cap-num').textContent = 'À bord';
  $('#cap-title').textContent = 'Le Thousand Sunny';
  $('#cap-sub').textContent = room.caption.sub;
  $('#cap-text').textContent = room.caption.text;
  $('#cap-hint').textContent = IS_TOUCH ? '' : 'Touche E pour explorer la pièce.';
  $('#seat-btn').hidden = true;
  burstBtn.hidden = true;
  captionEl.classList.add('is-outside');
  travelBtn.hidden = false;
  travelLabel.textContent = state.world !== 'beach' ? `Redescendre sur ${dockWord()}` : 'Retour à la plage';
  revealCaption(animate);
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
/*  Playlist de bord (touche S, ou M pendant l'exploration)            */
/* ------------------------------------------------------------------ */
let playlistFromWalk = false;
const music = createMusic({
  panel: $('#playlist'),
  chip: $('#music-chip'),
  onOpenChange: (open) => {
    if (open) {
      hideTooltip();
      // en exploration, on libère la souris pour pouvoir cliquer dans la liste
      if (state.mode === 'walk' && controls.isLocked) {
        playlistFromWalk = true;
        resumeWalkOnClose = true;
        controls.unlock();
      }
      return;
    }
    if (playlistFromWalk) {
      playlistFromWalk = false;
      resumeWalkOnClose = false;
      if (state.mode === 'walk' && !controls.isLocked) showToast('Cliquez sur la scène pour reprendre l’exploration.');
    }
    if (!state.modalOpen) canvas.focus({ preventScroll: true });
  },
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

  // les 8 écrans muraux de la salle du cinéma se chargent à l'approche
  if (state.room === 4) startWallVideos();

  state.mode = 'tour';
  playIntro();
}

$('#enter-btn').addEventListener('click', enterMuseum);
exploreBtn.addEventListener('click', enterWalk);
$('#prev-btn').addEventListener('click', () => goToRoom(state.room - 1));
$('#next-btn').addEventListener('click', () => goToRoom(state.room + 1));

$('#modal-close').addEventListener('click', () => closeModal());
modalEl.addEventListener('pointerdown', (e) => { if (e.target === modalEl) closeModal(); });

$('#seat-btn').addEventListener('click', () => {
  if (!shipWorld()) { sitDown(0); return; }
  if (!sh().aboard) board();
  else if (aboard.perch) perchOff();
  else perchOn();
});
$('#cine-prev').addEventListener('click', () => changeEdit(-1));
$('#cine-next').addEventListener('click', () => changeEdit(1));
$('#cine-stand').addEventListener('click', () => standUp());
cineMuteBtn.addEventListener('click', () => {
  cinema.sound = !cinema.sound;
  cineVideo.muted = !cinema.sound;
  syncMuteBtn();
});
cineVideo.addEventListener('ended', () => {
  if (cinema.active) changeEdit(1);
});
cineVideo.volume = 0.9;
syncMuteBtn();

/* Global input */
window.addEventListener('pointermove', (e) => {
  if (state.mode === 'walk') return;
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
  mouse.px = e.clientX; mouse.py = e.clientY;
  mouse.active = e.target === canvas;
});

canvas.addEventListener('click', (e) => {
  if (!state.started || state.modalOpen || state.mode === 'cinema') return;
  if (state.mode === 'walk') { requestWalkLock(); return; }
  if (state.flying) return;
  const nx = (e.clientX / window.innerWidth) * 2 - 1;
  const ny = -(e.clientY / window.innerHeight) * 2 + 1;
  const obj = pickAt(nx, ny);
  if (!obj) return;
  const ex = obj.userData.exhibit;
  if (ex.kind === 'seat') sitDown(ex.seatIndex ?? 0);
  else if (ex.kind === 'book') openBook(ex.bookIndex ?? 0);
  else if (ex.kind === 'exit') travel('beach');
  else if (ex.kind === 'portal') travel(ext()?.portalTo || 'museum');
  else if (ex.kind === 'enter') travel(ex.to);
  else if (ex.kind === 'boat') (onShip() ? disembark() : board());
  else if (ex.kind === 'lion') perchOn();
  else if (ex.kind === 'sail') travel('beach');
  else if (ex.kind === 'bounty') hunt.collect(obj, camera, gsap);
  else if (ex.kind === 'secret') travel('vault');
  else if (ex.kind === 'treasure') openTreasure();
  else openModal(ex);
});

canvas.addEventListener('mousedown', (e) => {
  if (state.mode !== 'walk' || !controls.isLocked || state.modalOpen || e.button !== 0) return;
  const obj = pickAt(0, 0);
  if (!obj) return;
  const ex = obj.userData.exhibit;
  if (ex.kind === 'seat') {
    resumeWalkOnClose = false;
    sitDown(ex.seatIndex ?? 0);
    controls.unlock();
    return;
  }
  if (ex.kind === 'book') {
    resumeWalkOnClose = false;
    openBook(ex.bookIndex ?? 0);
    controls.unlock();
    return;
  }
  if (ex.kind === 'exit' || ex.kind === 'portal') {
    travel(ex.kind === 'exit' ? 'beach' : ext()?.portalTo || 'museum');
    return;
  }
  if (ex.kind === 'enter') { travel(ex.to); return; }
  if (ex.kind === 'boat') { if (onShip()) disembark(); else board(); return; }
  if (ex.kind === 'lion') { perchOn(); return; }
  if (ex.kind === 'sail') { travel('beach'); return; }
  if (ex.kind === 'bounty') { hunt.collect(obj, camera, gsap); return; }
  if (ex.kind === 'secret') { travel('vault'); return; }
  if (ex.kind === 'treasure') { openTreasure(); return; }
  resumeWalkOnClose = true;
  openModal(ex);
  controls.unlock();
});

/* code de triche, façon GTA : taper JOYBOY n'importe quand réunit les dix avis de recherche */
const CHEAT = 'JOYBOY';
let cheatBuf = '';
function readCheat(e) {
  if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
  cheatBuf = (cheatBuf + e.key.toUpperCase()).slice(-CHEAT.length);
  if (cheatBuf !== CHEAT || !state.started) return;
  cheatBuf = '';
  if (hunt.complete) { showToast('JOYBOY — l’équipage est déjà au complet.', 3000); return; }
  hunt.unlockAll();
  syncHuntChip();
  gsap.fromTo(huntChip, { scale: 1.3 }, { scale: 1, duration: 0.8, ease: 'back.out(3)' });
  openSecretDoor(true);
  showToast('Code JOYBOY activé : les dix avis de recherche sont à vous ! La porte secrète s’est ouverte au fond de la salle I.', 6000);
}

window.addEventListener('keydown', (e) => {
  readCheat(e);
  if (state.cine) {
    // pendant une traversée : Espace ou Échap accélère la séquence, le reste est ignoré
    if (e.code === 'Space' || e.code === 'Escape') {
      e.preventDefault();
      cineSkip = true;
      for (const tw of [...cineTweens]) tw.progress(1);
    }
    return;
  }
  // M se lit sur la lettre (e.key) : en AZERTY la touche M n'est pas à la position « KeyM » du QWERTY.
  // S, lui, se lit sur la position (e.code) comme les touches de déplacement ZQSD/WASD.
  const isM = e.key === 'm' || e.key === 'M';
  const musicKey = (e.code === 'KeyS' && state.mode !== 'walk') || isM;
  if (music.isOpen) {
    if (musicKey && !e.repeat) { e.preventDefault(); music.close(); return; }
    if (music.handleKey(e)) { e.preventDefault(); return; }
    if (e.code !== 'Tab') return;
  }
  if (musicKey && !e.repeat && state.started && !reader.open && !state.modalOpen && state.mode !== 'cinema') {
    e.preventDefault();
    music.open();
    return;
  }
  if (reader.open) {
    if (e.code === 'Escape') { e.preventDefault(); closeBook(); return; }
    if (e.code === 'ArrowRight' || e.code === 'Space' || e.code === 'PageDown') { e.preventDefault(); turnBookPage(1); return; }
    if (e.code === 'ArrowLeft' || e.code === 'PageUp') { e.preventDefault(); turnBookPage(-1); return; }
    if (e.code === 'Home') { e.preventDefault(); showBookPage(0); return; }
    if (e.code === 'End') { e.preventDefault(); showBookPage(BOOKS[reader.book].pages - 1); return; }
    if (/^Digit[1-9]$/.test(e.code)) {
      const n = Number(e.code.slice(5));
      if (n >= 1 && n <= BOOKS.length) { e.preventDefault(); selectBook(n - 1, 0); }
    }
    return;
  }
  if (e.code === 'Escape' && state.modalOpen) {
    const wasWalking = state.mode === 'walk' && resumeWalkOnClose;
    closeModal(false, false);
    if (wasWalking) showToast('Cliquez sur la scène pour reprendre l’exploration.');
    return;
  }
  if (state.mode === 'cinema') {
    if (e.code === 'Escape' || e.code === 'KeyE') { e.preventDefault(); standUp(); return; }
    if (e.code === 'ArrowRight') { e.preventDefault(); changeEdit(1); return; }
    if (e.code === 'ArrowLeft') { e.preventDefault(); changeEdit(-1); return; }
    return;
  }
  if ((e.key === 'b' || e.key === 'B') && !e.repeat && state.world === 'beach' && beach.aboard && !aboard.perch && !cheatBuf.endsWith('JOYB')) {
    e.preventDefault();
    coupDeBurst();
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

function applySize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(DPR);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(DPR);
  composer.setSize(w, h);
  bloomPass.resolution.set(w, h);
}
// les render targets sont réalloués à chaque setSize : on attend la fin du redimensionnement
let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(applySize, 140);
});

/*
 * Résolution adaptative : si la machine n'arrive plus à suivre (moyenne > 22 ms
 * par image sur ~2 s), on baisse légèrement la densité de pixels ; quand tout est
 * fluide pendant longtemps, on remonte vers la qualité maximale.
 */
const perf = { acc: 0, frames: 0, good: 0, cooldown: 3 };
function adaptResolution(rawDt) {
  if (document.hidden || worldCovered || rawDt > 0.25) return;  // onglet repris / saccade isolée : mesure non représentative
  perf.acc += rawDt;
  perf.frames += 1;
  if (perf.acc < 2) return;
  const avg = perf.acc / perf.frames;
  perf.acc = 0; perf.frames = 0;
  if (perf.cooldown > 0) { perf.cooldown -= 1; return; }
  let next = DPR;
  if (avg > 0.022 && DPR > DPR_MIN) { next = Math.max(DPR_MIN, DPR - 0.15); perf.good = 0; }
  else if (avg < 0.0135 && DPR < DPR_MAX) { perf.good += 1; if (perf.good >= 3) { next = Math.min(DPR_MAX, DPR + 0.1); perf.good = 0; } }
  else perf.good = 0;
  if (Math.abs(next - DPR) > 0.01) {
    DPR = next;
    applySize();
    perf.cooldown = 1;
  }
}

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

let wallCheckT = 0;
function frame() {
  requestAnimationFrame(frame);
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.05);
  const t = clock.elapsedTime;
  adaptResolution(rawDt);
  wallCheckT += dt;
  if (wallCheckT > 0.25) { wallCheckT = 0; syncWallVideos(); }

  // le monde bouge d'abord (houle du navire), la caméra s'y cale ensuite
  if (state.world === 'beach') { beach.tick(dt, t); music.setAmbience(beach.ambience); }
  else if (state.world === 'vault') vault.tick(dt, t);
  else if (state.world === 'alabasta') alabasta.tick(dt, t);
  else if (state.world === 'skypiea') skypiea.tick(dt, t);
  else if (museum) museum.tick(dt, t);
  if (state.world !== 'beach') music.setAmbience(null);

  if (state.cine) {
    camera.lookAt(tour.look);
  } else if (state.mode === 'tour') {
    if (onShip() && !state.flying) followShipTour();
    updateTourCamera();
  } else if (state.mode === 'walk') {
    updateWalk(dt);
  }
  if (cinema.active) {
    const d = cineVideo.duration;
    const p = d && Number.isFinite(d) ? Math.min(1, cineVideo.currentTime / d) : 0;
    cineFillEl.style.width = `${(p * 100).toFixed(2)}%`;
  }
  updateHover();
  finalPass.uniforms.uTime.value = t;
  if (!worldCovered) composer.render();
}

/* ------------------------------------------------------------------ */
/*  Boot                                                               */
/* ------------------------------------------------------------------ */
/*
 * Les textures procédurales (murs, plaques, cartels...) sont dessinées dans des
 * canvas 2D. Une fois envoyées au GPU, ces canvas ne servent plus : on les réduit
 * à 1 px pour rendre ~300 Mo de RAM au navigateur (crucial sur mobile).
 */
function releaseCanvasSources(root) {
  const textures = new Set();
  const MAP_KEYS = ['map', 'emissiveMap', 'alphaMap', 'roughnessMap', 'metalnessMap', 'bumpMap', 'normalMap', 'aoMap'];
  root.traverse((o) => {
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      for (const k of MAP_KEYS) {
        const tx = m[k];
        // keepCanvas : toile redessinée plus tard (image chargée en différé), à ne pas vider
        if (tx && tx.isCanvasTexture && tx.image instanceof HTMLCanvasElement && !tx.userData.keepCanvas) textures.add(tx);
      }
    }
  });
  const canvases = new Set();
  for (const tx of textures) {
    renderer.initTexture(tx);
    canvases.add(tx.image);
  }
  for (const c of canvases) { c.width = 1; c.height = 1; }
}

async function boot() {
  setProgress(5);
  const watchdog = setTimeout(() => {
    if (progressTarget >= 100 || document.body.classList.contains('is-ready')) return;
    bootError('Le chargement se prolonge… rechargez la page (Ctrl + Maj + R) si rien ne se passe.');
  }, 20000);

  heroVideo.addEventListener('canplay', () => heroVideo.classList.add('is-on'), { once: true });
  heroVideo.addEventListener('loadeddata', () => heroVideo.classList.add('is-on'), { once: true });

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
  // la vidéo d'accueil ne concurrence plus le téléchargement des œuvres
  heroVideo.preload = 'auto';
  heroVideo.load();
  const heroPlay = heroVideo.play();
  if (heroPlay && heroPlay.catch) heroPlay.catch(() => {});

  await fontsP;
  try { await document.fonts.ready; } catch (e) { /* */ }

  setProgress(74);
  await uiYield();

  museum = await buildMuseum(scene, renderer, images);
  hunt.place('museum', scene, (m) => museum.interactives.push(m));
  if (hunt.complete) openSecretDoor(false);
  renderer.shadowMap.needsUpdate = true;
  releaseCanvasSources(scene);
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

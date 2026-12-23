import gsap from 'gsap';

/*
 * Eyecatch « à la One Piece » : la coupure de l'anime où un membre de l'équipage
 * surgit sur fond de lignes de vitesse, avec un court jingle.
 * Ici : un avis de recherche (WANTED) qui s'abat sur un fond à la couleur du
 * personnage, puis s'efface en diagonale pour révéler le monde d'arrivée.
 *
 * Les jingles sont composés à la volée (Web Audio) : une fanfare originale par
 * personnage, dans l'esprit des génériques, sans reprendre de musique existante.
 */

/* Couleur de fond, motif mélodique (demi-tons depuis la tonique) et timbre */
const STYLE = {
  luffy: { bg: '#c8242b', bg2: '#7a0f14', root: 62, motif: [0, 4, 7, 12, 7, 12, 16], wave: 'sawtooth' },
  zoro: { bg: '#2f7d3a', bg2: '#123d1a', root: 57, motif: [0, 3, 7, 10, 12, 10, 15], wave: 'sawtooth' },
  nami: { bg: '#ef7d22', bg2: '#8a3a08', root: 64, motif: [0, 2, 4, 7, 9, 12, 14], wave: 'triangle' },
  usopp: { bg: '#d3a12b', bg2: '#6e4c0c', root: 60, motif: [0, 4, 5, 7, 4, 0, 12], wave: 'square' },
  sanji: { bg: '#2c5fae', bg2: '#0f2552', root: 63, motif: [0, 3, 5, 7, 10, 7, 15], wave: 'sawtooth' },
  chopper: { bg: '#e86a9a', bg2: '#7c2347', root: 67, motif: [0, 4, 7, 9, 12, 9, 16], wave: 'triangle' },
  robin: { bg: '#5b3a8c', bg2: '#24123f', root: 58, motif: [0, 3, 7, 8, 7, 3, 12], wave: 'triangle' },
  franky: { bg: '#1f9ccf', bg2: '#0b4561', root: 61, motif: [0, 5, 7, 12, 10, 12, 17], wave: 'square' },
  brook: { bg: '#2b2236', bg2: '#0c0912', root: 55, motif: [0, 3, 6, 9, 12, 9, 15], wave: 'sawtooth' },
  jinbe: { bg: '#1c4f7a', bg2: '#08223a', root: 53, motif: [0, 5, 7, 10, 12, 7, 17], wave: 'sawtooth' },
};
const DEFAULT_STYLE = STYLE.luffy;

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

/* ------------------------------------------------------------------ */
/*  Jingle                                                             */
/* ------------------------------------------------------------------ */
let actx = null;
let noiseBuf = null;
function audio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    actx = new AC();
    noiseBuf = actx.createBuffer(1, actx.sampleRate * 1.2, actx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}

function brass(ctx, out, freq, t, dur, wave, vol) {
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  o1.type = wave; o2.type = wave;
  o1.frequency.value = freq;
  o2.frequency.value = freq * 1.004;   // léger désaccord : son plus large
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.Q.value = 2;
  f.frequency.setValueAtTime(freq * 1.5, t);
  f.frequency.linearRampToValueAtTime(freq * 6, t + 0.05);
  f.frequency.exponentialRampToValueAtTime(freq * 2.5, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.025);
  g.gain.setValueAtTime(vol, t + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o1.connect(f); o2.connect(f); f.connect(g); g.connect(out);
  o1.start(t); o2.start(t); o1.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
}

function hit(ctx, out, t, { freq = 2000, q = 0.7, dur = 0.5, vol = 0.4, type = 'highpass' }) {
  const n = ctx.createBufferSource();
  n.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(f); f.connect(g); g.connect(out);
  n.start(t); n.stop(t + dur + 0.05);
}

function timpani(ctx, out, freq, t, vol = 0.7) {
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq * 1.6, t);
  o.frequency.exponentialRampToValueAtTime(freq, t + 0.08);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
  o.connect(g); g.connect(out);
  o.start(t); o.stop(t + 0.8);
}

/** Fanfare de ~2,6 s : coup de cymbale, motif ascendant, accord final tenu. */
function playJingle(style, volume = 0.32) {
  const ctx = audio();
  if (!ctx) return;
  const t0 = ctx.currentTime + 0.04;
  const out = ctx.createGain();
  out.gain.value = volume;
  const comp = ctx.createDynamicsCompressor();
  out.connect(comp).connect(ctx.destination);

  const root = style.root;
  hit(ctx, out, t0, { freq: 5000, dur: 1.1, vol: 0.35 });
  timpani(ctx, out, midi(root - 24), t0, 0.9);
  // motif : croches rapides
  const step = 0.11;
  style.motif.forEach((n, i) => {
    brass(ctx, out, midi(root + n), t0 + 0.12 + i * step, step * 1.6, style.wave, 0.22);
  });
  // accord final (tonique, tierce, quinte, octave) + cymbale + timbales
  const tEnd = t0 + 0.12 + style.motif.length * step + 0.05;
  const third = style.motif.includes(3) && !style.motif.includes(4) ? 3 : 4;
  for (const n of [0, third, 7, 12]) brass(ctx, out, midi(root + n), tEnd, 1.35, style.wave, 0.16);
  brass(ctx, out, midi(root - 12), tEnd, 1.35, 'sawtooth', 0.14);
  hit(ctx, out, tEnd, { freq: 4500, dur: 1.4, vol: 0.4 });
  timpani(ctx, out, midi(root - 24), tEnd, 1.0);
  timpani(ctx, out, midi(root - 17), tEnd + 0.16, 0.6);
}

/* ------------------------------------------------------------------ */
/*  Visuel                                                             */
/* ------------------------------------------------------------------ */
export function createEyecatch(root, crew) {
  const el = {
    root,
    bg: root.querySelector('.ec-bg'),
    lines: root.querySelector('.ec-lines'),
    band: root.querySelector('.ec-band'),
    poster: root.querySelector('.ec-poster'),
    photo: root.querySelector('.ec-photo'),
    name: root.querySelector('.ec-name'),
    prime: root.querySelector('.ec-prime'),
    logo: root.querySelector('.ec-logo'),
    caption: root.querySelector('.ec-caption'),
  };

  // grain du papier : peint une seule fois sur un petit canvas (un filtre SVG serait recalculé à chaque repeinte)
  {
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const g = c.getContext('2d');
    const img = g.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random();
      img.data[i] = 90; img.data[i + 1] = 61; img.data[i + 2] = 26;
      img.data[i + 3] = v * v * 70;
    }
    g.putImageData(img, 0, 0);
    root.style.setProperty('--ec-grain', `url(${c.toDataURL()})`);
  }

  // portraits préchargés et décodés pendant un temps mort : pas de décodage d'image en pleine animation
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500));
  idle(() => {
    for (const m of crew) {
      if (!m.img) continue;
      const im = new Image();
      im.src = m.img;
      im.decode?.().catch(() => {});
    }
  });
  let last = -1;

  function pick() {
    let i = Math.floor(Math.random() * crew.length);
    if (crew.length > 1 && i === last) i = (i + 1) % crew.length;
    last = i;
    return crew[i];
  }

  /**
   * Lance l'eyecatch. Renvoie :
   *  - covered : promesse résolue quand l'écran est entièrement couvert (on peut changer de monde)
   *  - reveal() : efface l'eyecatch (attend la durée minimale du jingle)
   */
  function play(captionText = '') {
    const who = pick();
    const style = STYLE[who.id] || DEFAULT_STYLE;
    root.style.setProperty('--ec-bg', style.bg);
    root.style.setProperty('--ec-bg2', style.bg2);
    el.photo.src = who.img;
    el.photo.alt = who.name;
    el.name.textContent = who.name.replace(' D. ', '·D·');   // comme sur les affiches : MONKEY·D·LUFFY
    el.prime.textContent = who.prime ? who.prime.replace(' ฿', '') : '';
    el.caption.textContent = captionText;

    gsap.killTweensOf([root, el.bg, el.lines, el.band, el.poster, el.logo, el.caption]);
    root.style.visibility = 'visible';
    gsap.set(root, { opacity: 1 });
    gsap.set(el.bg, { clipPath: 'polygon(0% 0%, 0% 0%, -30% 100%, -30% 100%)' });
    gsap.set(el.lines, { opacity: 0 });
    gsap.set(el.band, { xPercent: -120 });
    gsap.set(el.poster, { y: -window.innerHeight, rotate: -18, scale: 1.25 });
    gsap.set(el.logo, { scale: 0.4, opacity: 0 });
    gsap.set(el.caption, { opacity: 0, y: 12 });

    playJingle(style);
    const t0 = performance.now();

    // « settled » : toute l'entrée est jouée, l'écran ne bouge plus que par des animations CSS
    // (lignes, affiche) qui tournent sur le compositeur, même si le fil principal est occupé.
    let settle;
    const settled = new Promise((r) => { settle = r; });
    const tl = gsap.timeline();
    tl.to(el.bg, { clipPath: 'polygon(0% 0%, 130% 0%, 100% 100%, -30% 100%)', duration: 0.42, ease: 'power3.in' })
      .to(el.lines, { opacity: 1, duration: 0.25 }, '-=0.1')
      .to({}, { duration: 0.0001 }, '<')
      .to(el.band, { xPercent: 0, duration: 0.38, ease: 'power3.out' }, '<0.05')
      .to(el.poster, { y: 0, rotate: -4, scale: 1, duration: 0.55, ease: 'back.out(1.6)' }, '<0.08')
      .to(el.logo, { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(2.2)' }, '<0.25')
      .to(el.caption, { opacity: 1, y: 0, duration: 0.4, ease: 'power2.out' }, '<0.15')
      .call(() => settle());

    const covered = new Promise((resolve) => gsap.delayedCall(0.45, resolve));

    async function reveal() {
      // laisse le jingle aller jusqu'à son accord final
      const elapsed = (performance.now() - t0) / 1000;
      if (elapsed < 2.5) await new Promise((r) => gsap.delayedCall(2.5 - elapsed, r));
      await new Promise((resolve) => {
        gsap.timeline({ onComplete: resolve })
          .to(el.poster, { x: window.innerWidth * 0.6, rotate: 14, opacity: 0, duration: 0.45, ease: 'power3.in' })
          .to([el.band, el.logo, el.caption], { opacity: 0, duration: 0.3 }, '<0.1')
          .to(el.bg, { clipPath: 'polygon(130% 0%, 130% 0%, 100% 100%, 100% 100%)', duration: 0.55, ease: 'power3.inOut' }, '<0.1')
          .to(el.lines, { opacity: 0, duration: 0.4 }, '<');
      });
      tl.kill();
      root.style.visibility = 'hidden';
      gsap.set([el.poster], { x: 0, opacity: 1 });
      gsap.set([el.band, el.logo, el.caption], { opacity: 1 });
    }

    return { covered, settled, reveal, who };
  }

  return { play };
}

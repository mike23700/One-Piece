import gsap from 'gsap';
import { OST, OFFICIAL_ALBUMS } from './ostList.js';

/*
 * Lecteur de musique de bord : un seul <audio>, fondus entre les pistes,
 * panneau playlist pilotable à la souris et au clavier.
 * Le module ne connaît rien de la scène 3D : main.js l'ouvre, le ferme
 * et le met en sourdine (cinéma) via son API.
 */

const STORE_VOL = 'op_music_volume';
const STORE_TRACK = 'op_music_track';
const FADE_OUT = 0.45;
const FADE_IN = 0.9;

function readStore(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : v;
  } catch (e) { return fallback; }
}
function writeStore(key, value) {
  try { localStorage.setItem(key, String(value)); } catch (e) { /* stockage indisponible */ }
}
function pad2(n) { return String(n).padStart(2, '0'); }
function fmtTime(s) {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  const m = Math.floor(s / 60);
  return `${m}:${pad2(Math.floor(s % 60))}`;
}

export function createMusic({ panel, chip, onOpenChange }) {
  const audio = new Audio();
  audio.preload = 'none';

  const els = {
    list: panel.querySelector('[data-pl="list"]'),
    title: panel.querySelector('[data-pl="title"]'),
    sub: panel.querySelector('[data-pl="sub"]'),
    play: panel.querySelector('[data-pl="play"]'),
    prev: panel.querySelector('[data-pl="prev"]'),
    next: panel.querySelector('[data-pl="next"]'),
    close: panel.querySelector('[data-pl="close"]'),
    vol: panel.querySelector('[data-pl="vol"]'),
    fill: panel.querySelector('[data-pl="fill"]'),
    time: panel.querySelector('[data-pl="time"]'),
    seek: panel.querySelector('[data-pl="seek"]'),
    chipLabel: chip.querySelector('[data-pl="chip-label"]'),
  };

  const savedTrack = parseInt(readStore(STORE_TRACK, '0'), 10);
  const st = {
    open: false,
    index: Number.isFinite(savedTrack) ? Math.min(Math.max(savedTrack, 0), OST.length - 1) : 0,
    cursor: 0,
    playing: false,      // intention de l'utilisateur
    ducked: false,       // sourdine imposée (cinéma)
    volume: Math.min(1, Math.max(0, parseFloat(readStore(STORE_VOL, '0.6')) || 0.6)),
    gain: { v: 0 },      // enveloppe de fondu, multipliée par le volume
    errors: 0,
    rows: [],
  };
  st.cursor = st.index;

  const applyVolume = () => { audio.volume = Math.min(1, Math.max(0, st.gain.v * st.volume)); };

  function fadeTo(target, duration, onComplete) {
    gsap.killTweensOf(st.gain);
    gsap.to(st.gain, { v: target, duration, ease: 'sine.inOut', onUpdate: applyVolume, onComplete });
  }

  /* ---------------- rendu ---------------- */
  OST.forEach((t, i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pl-track';
    b.innerHTML = `<span class="pl-num">${pad2(i + 1)}</span>`
      + '<span class="pl-meta"><span class="pl-name"></span><span class="pl-mood"></span></span>'
      + '<span class="pl-eq" aria-hidden="true"><i></i><i></i><i></i></span>';
    b.querySelector('.pl-name').textContent = t.title;
    b.querySelector('.pl-mood').textContent = `${t.mood} · ${t.author}`;
    b.addEventListener('click', () => { st.cursor = i; play(i); });
    li.appendChild(b);
    els.list.appendChild(li);
    st.rows.push(b);
  });

  function render() {
    const t = OST[st.index];
    els.title.textContent = t.title;
    els.sub.textContent = `${t.author} · ${t.license}`;
    const on = st.playing && !st.ducked;
    els.play.classList.toggle('is-playing', on);
    els.play.setAttribute('aria-label', on ? 'Pause' : 'Lecture');
    st.rows.forEach((b, i) => {
      b.classList.toggle('is-current', i === st.index);
      b.classList.toggle('is-playing', i === st.index && on);
      b.classList.toggle('is-cursor', i === st.cursor);
      b.setAttribute('aria-current', i === st.index ? 'true' : 'false');
    });
    chip.classList.toggle('is-on', on);
    chip.setAttribute('aria-pressed', String(on));
    els.chipLabel.textContent = on ? t.title : 'Musique';
  }

  function renderProgress() {
    const d = audio.duration;
    const p = d && Number.isFinite(d) ? Math.min(1, audio.currentTime / d) : 0;
    els.fill.style.transform = `scaleX(${p.toFixed(4)})`;
    els.time.textContent = `${fmtTime(audio.currentTime)} / ${fmtTime(d)}`;
  }

  /* ---------------- lecture ---------------- */
  function startAudio() {
    pauseSpotify();
    const p = audio.play();
    if (p && p.catch) {
      p.catch(() => {
        // lecture refusée (politique d'autoplay) : on revient à l'état pause
        st.playing = false;
        render();
      });
    }
    fadeTo(1, FADE_IN);
  }

  function load(i) {
    st.index = ((i % OST.length) + OST.length) % OST.length;
    writeStore(STORE_TRACK, st.index);
    audio.src = OST[st.index].src;
    audio.preload = 'auto';
    renderProgress();
  }

  /* ambiance du monde (jour / coucher de soleil) : la playlist la suit, sauf si
     l'on vient de choisir un morceau soi-même */
  const MANUAL_HOLD = 120000;
  let manualAt = -Infinity;
  let ambience = null;
  const tracksFor = (a) => OST.map((t, i) => (t.ambience === a ? i : -1)).filter((i) => i >= 0);

  function play(i = st.index, auto = false) {
    if (!auto) manualAt = performance.now();
    st.playing = true;
    const switching = i !== st.index || !audio.src;
    if (switching && !audio.paused && st.gain.v > 0.01) {
      // fondu sortant puis enchaînement
      fadeTo(0, FADE_OUT, () => {
        load(i);
        if (!st.ducked) startAudio();
        render();
      });
    } else {
      if (switching) load(i);
      if (!st.ducked) startAudio();
    }
    render();
  }

  function pause() {
    st.playing = false;
    fadeTo(0, FADE_OUT, () => audio.pause());
    render();
  }

  const toggle = () => (st.playing ? pause() : play());
  const next = () => { st.cursor = (st.index + 1) % OST.length; play(st.cursor); };
  const prev = () => {
    if (audio.currentTime > 4) { audio.currentTime = 0; return; }
    st.cursor = (st.index - 1 + OST.length) % OST.length;
    play(st.cursor);
  };

  audio.addEventListener('ended', () => {
    if (!st.playing) return;
    const set = ambience ? tracksFor(ambience) : [];
    if (set.length) {
      const k = set.indexOf(st.index);
      play(set[(k + 1) % set.length], true);
    } else {
      st.cursor = (st.index + 1) % OST.length;
      play(st.cursor, true);
    }
  });
  audio.addEventListener('playing', () => { st.errors = 0; });
  audio.addEventListener('error', () => {
    if (!st.playing) return;
    st.errors += 1;
    if (st.errors >= OST.length) { pause(); return; }
    next();
  });
  audio.addEventListener('timeupdate', () => { if (st.open) renderProgress(); });
  audio.addEventListener('loadedmetadata', renderProgress);

  /* ---------------- panneau ---------------- */
  function setOpen(open) {
    if (st.open === open) return;
    st.open = open;
    panel.classList.toggle('is-open', open);
    panel.setAttribute('aria-hidden', String(!open));
    if (open) {
      st.cursor = st.index;
      render();
      renderProgress();
      (st.rows[st.cursor] || els.play).focus({ preventScroll: true });
    }
    onOpenChange?.(open);
  }

  els.play.addEventListener('click', toggle);
  els.next.addEventListener('click', next);
  els.prev.addEventListener('click', prev);
  els.close.addEventListener('click', () => setOpen(false));
  chip.addEventListener('click', () => setOpen(!st.open));

  els.vol.value = String(Math.round(st.volume * 100));
  els.vol.addEventListener('input', () => {
    st.volume = Number(els.vol.value) / 100;
    applyVolume();
    writeStore(STORE_VOL, st.volume.toFixed(2));
  });

  els.seek.addEventListener('click', (e) => {
    const d = audio.duration;
    if (!d || !Number.isFinite(d)) return;
    const r = els.seek.getBoundingClientRect();
    audio.currentTime = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * d;
    renderProgress();
  });

  /* ---------------- OST officielles (lecteur Spotify intégré) ---------------- */
  /*
   * Le lecteur n'est chargé qu'à la première ouverture de l'onglet. L'API iFrame
   * de Spotify signale lecture et pause : les deux lecteurs ne jouent jamais en même temps.
   */
  const spotify = { controller: null, loading: false, playing: false, album: 0, buttons: [] };
  const albumsEl = panel.querySelector('[data-pl="albums"]');
  const spotifyEl = panel.querySelector('[data-pl="spotify"]');
  const tabs = [...panel.querySelectorAll('[data-pl-tab]')];
  const views = [...panel.querySelectorAll('[data-pl-view]')];
  let tab = 'free';

  OFFICIAL_ALBUMS.forEach((a, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pl-album';
    b.innerHTML = '<span class="pl-album-t"></span><span class="pl-album-s"></span>';
    b.querySelector('.pl-album-t').textContent = a.title;
    b.querySelector('.pl-album-s').textContent = a.sub;
    b.addEventListener('click', () => selectAlbum(i));
    albumsEl.appendChild(b);
    spotify.buttons.push(b);
  });

  function selectAlbum(i) {
    spotify.album = i;
    spotify.buttons.forEach((b, k) => b.classList.toggle('is-current', k === i));
    if (spotify.controller) spotify.controller.loadUri(`spotify:album:${OFFICIAL_ALBUMS[i].id}`);
  }

  function loadSpotify() {
    if (spotify.controller || spotify.loading) return;
    spotify.loading = true;
    window.onSpotifyIframeApiReady = (IFrameAPI) => {
      IFrameAPI.createController(spotifyEl, {
        uri: `spotify:album:${OFFICIAL_ALBUMS[spotify.album].id}`, width: '100%', height: 352,
      }, (controller) => {
        spotify.controller = controller;
        controller.addListener('playback_update', (ev) => {
          const playing = !!ev.data && !ev.data.isPaused;
          if (playing && !spotify.playing && st.playing) pause();   // Spotify démarre : la musique de bord se tait
          spotify.playing = playing;
        });
      });
    };
    const sc = document.createElement('script');
    sc.src = 'https://open.spotify.com/embed/iframe-api/v1';
    sc.async = true;
    sc.onerror = () => {
      spotify.loading = false;
      spotifyEl.textContent = 'Le lecteur Spotify n’a pas pu se charger (connexion ou bloqueur de contenu).';
    };
    document.head.appendChild(sc);
  }

  function setTab(name) {
    tab = name;
    tabs.forEach((t) => {
      const on = t.dataset.plTab === name;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', String(on));
    });
    views.forEach((v) => { v.hidden = v.dataset.plView !== name; });
    // le volume du lecteur Spotify n'est pas pilotable depuis la page (iframe tierce, API sans volume)
    panel.classList.toggle('is-official', name === 'official');
    if (name === 'official') { selectAlbum(spotify.album); loadSpotify(); }
  }
  tabs.forEach((t) => t.addEventListener('click', () => setTab(t.dataset.plTab)));

  const pauseSpotify = () => { if (spotify.controller && spotify.playing) spotify.controller.pause(); };

  /** Clavier quand le panneau est ouvert. Renvoie true si la touche est consommée. */
  function handleKey(e) {
    if (!st.open) return false;
    if (tab === 'official' && e.code !== 'Escape') return false;
    switch (e.code) {
      case 'Escape': setOpen(false); return true;
      case 'ArrowDown':
        st.cursor = (st.cursor + 1) % OST.length; render(); st.rows[st.cursor].focus({ preventScroll: true }); return true;
      case 'ArrowUp':
        st.cursor = (st.cursor - 1 + OST.length) % OST.length; render(); st.rows[st.cursor].focus({ preventScroll: true }); return true;
      case 'Enter':
      case 'NumpadEnter':
        // un bouton focalisé gère déjà Entrée nativement
        if (document.activeElement && panel.contains(document.activeElement)) return false;
        play(st.cursor); return true;
      case 'Space':
        if (document.activeElement && document.activeElement.tagName === 'INPUT') return false;
        toggle(); return true;
      case 'ArrowRight': next(); return true;
      case 'ArrowLeft': prev(); return true;
      default: return false;
    }
  }

  /** Sourdine temporaire (séance de cinéma) : la musique reprend ensuite d'elle-même. */
  function duck(on) {
    if (st.ducked === on) return;
    st.ducked = on;
    if (on) pauseSpotify();
    if (on) fadeTo(0, FADE_OUT, () => audio.pause());
    else if (st.playing) startAudio();
    render();
  }

  render();

  return {
    get isOpen() { return st.open; },
    get isPlaying() { return st.playing && !st.ducked; },
    open: () => setOpen(true),
    close: () => setOpen(false),
    toggleOpen: () => setOpen(!st.open),
    handleKey,
    duck,
    /** 'day', 'sunset' ou null (musée) */
    setAmbience(a) {
      if (ambience === a) return;
      ambience = a;
      if (!a || !st.playing || performance.now() - manualAt < MANUAL_HOLD) return;
      const set = tracksFor(a);
      if (!set.length || set.includes(st.index)) return;
      play(set[Math.floor(Math.random() * set.length)], true);
    },
  };
}

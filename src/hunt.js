import * as THREE from 'three';
import { makeCanvas, canvasTexture } from './gfx.js';

/*
 * Chasse aux primes : dix avis de recherche, un par membre de l'équipage,
 * sont cachés dans le musée et sur la plage. Les retrouver tous ouvre la
 * salle secrète. Les trouvailles sont gardées d'une visite à l'autre.
 */

const STORE = 'op_hunt_found';

/** cachettes : où = 'museum' | 'beach' ; pos, normale du mur (sens où regarde l'affiche), hauteur du centre */
export const HIDING = {
  luffy:   { where: 'beach',  spot: 'portal' },                                       // au dos de la porte du musée
  zoro:    { where: 'museum', pos: [2.49, 1.55, -13.4], face: [-1, 0, 0] },          // tableau de la porte I → II
  nami:    { where: 'museum', pos: [-8.98, 0.85, -16.6], face: [1, 0, 0] },          // salle II, au ras du sol près de l'entrée
  usopp:   { where: 'museum', pos: [-2.49, 1.55, -67.0], face: [1, 0, 0] },          // tableau de la porte III → IV
  sanji:   { where: 'museum', pos: [7.6, 0.85, -40.6], face: [0, 0, -1] },            // salle III, coin du mur d'entrée
  chopper: { where: 'museum', pos: [-7.6, 0.8, -94.2], face: [0, 0, -1] },            // salle V, coin du mur d'entrée
  robin:   { where: 'museum', pos: [2.49, 1.55, -120.6], face: [-1, 0, 0] },         // tableau de la porte V → VI
  franky:  { where: 'museum', pos: [8.98, 0.85, -142.0], face: [-1, 0, 0] },         // salle VI, au fond à droite
  brook:   { where: 'beach',  spot: 'pier' },                                         // sur le dernier pieu du ponton
  jinbe:   { where: 'beach',  spot: 'drift' },                                        // contre le bois flotté
};

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** avis de recherche dessiné sur toile (même mise en page que l'eyecatch) */
function posterTexture(member) {
  const W = 300, H = 420;
  const c = makeCanvas(W, H);
  const x = c.getContext('2d');
  const tex = canvasTexture(c);
  tex.userData.keepCanvas = true;   // redessinée quand la photo arrive
  const draw = (img) => {
    const g = x.createRadialGradient(W / 2, H * 0.42, 20, W / 2, H * 0.45, W * 0.85);
    g.addColorStop(0, '#f3e3bd');
    g.addColorStop(0.68, '#e5cc97');
    g.addColorStop(1, '#c9a265');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
    // grain et taches
    for (let i = 0; i < 1600; i++) {
      x.fillStyle = `rgba(110,70,30,${Math.random() * 0.08})`;
      x.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5);
    }
    x.strokeStyle = 'rgba(90,60,25,0.12)';
    x.beginPath(); x.moveTo(W / 2, 0); x.lineTo(W / 2, H); x.moveTo(0, H * 0.55); x.lineTo(W, H * 0.55); x.stroke();
    x.fillStyle = '#3b2512';
    x.textAlign = 'center';
    x.save();
    x.scale(1, 1.22);
    x.font = '900 58px Cinzel, Georgia, serif';
    x.fillText('WANTED', W / 2, 58 / 1.22 + 8);
    x.restore();
    const fx = 30, fy = 82, fw = W - 60, fh = 186;
    x.fillStyle = '#2a1b10';
    x.fillRect(fx, fy, fw, fh);
    if (img) {
      const s = Math.max(fw / img.width, fh / img.height);
      const sw = fw / s, sh = fh / s;
      x.save();
      x.beginPath(); x.rect(fx, fy, fw, fh); x.clip();
      x.filter = 'sepia(0.3) saturate(0.9)';
      x.drawImage(img, (img.width - sw) / 2, Math.max(0, (img.height - sh) * 0.18), sw, sh, fx, fy, fw, fh);
      x.restore();
    }
    x.lineWidth = 3;
    x.strokeStyle = '#3b2512';
    x.strokeRect(fx, fy, fw, fh);
    x.save();
    x.scale(1, 1.15);
    x.font = '900 25px Cinzel, Georgia, serif';
    x.fillText('DEAD OR ALIVE', W / 2, 300 / 1.15);
    x.restore();
    const name = member.name.replace(' D. ', '·D·').toUpperCase();
    x.font = `900 ${name.length > 14 ? 19 : 23}px Cinzel, Georgia, serif`;
    x.fillText(name, W / 2, 334);
    x.font = '900 24px Cinzel, Georgia, serif';
    x.fillText(`฿ ${(member.prime || '').replace(' ฿', '')} -`, W / 2, 368);
    x.font = '700 11px Cinzel, Georgia, serif';
    x.textAlign = 'right';
    x.fillText('M A R I N E', W - 26, 400);
    tex.needsUpdate = true;
  };
  draw(null);
  Promise.all([loadImage(member.img), document.fonts?.ready]).then(([img]) => draw(img));
  return tex;
}

/**
 * @param crew liste de l'équipage (data.js)
 * @param onFound (membre, nombre trouvé, total) appelé à chaque nouvelle affiche
 */
export function createHunt(crew, { onFound } = {}) {
  let found;
  try { found = new Set(JSON.parse(localStorage.getItem(STORE) || '[]')); } catch { found = new Set(); }
  const members = crew.filter((m) => HIDING[m.id]);
  const total = members.length;
  const posters = new Map();   // id → mesh
  const geo = new THREE.PlaneGeometry(0.44, 0.616);

  function makePoster(m) {
    const mat = new THREE.MeshStandardMaterial({ map: posterTexture(m), roughness: 0.9, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.exhibit = { title: 'Avis de recherche', sub: m.name, kind: 'bounty', bountyId: m.id };
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    return mesh;
  }

  function orient(mesh, pos, face) {
    mesh.position.set(pos[0], pos[1], pos[2]);
    const n = new THREE.Vector3(face[0], face[1], face[2]).normalize();
    mesh.position.addScaledVector(n, 0.012);
    mesh.lookAt(mesh.position.clone().add(n));
    mesh.rotation.z += (Math.sin(pos[0] * 3.1 + pos[2]) * 0.06);   // posée un peu de travers
  }

  /** place les affiches du monde donné ; resolve(spec) complète les cachettes qui dépendent du décor */
  function place(where, scene, addInteractive, resolve = (s) => s) {
    for (const m of members) {
      const spec = resolve({ ...HIDING[m.id] });
      if (spec.where !== where || found.has(m.id) || !spec.pos) continue;
      const mesh = makePoster(m);
      orient(mesh, spec.pos, spec.face);
      scene.add(mesh);
      addInteractive(mesh);
      posters.set(m.id, mesh);
    }
  }

  /** ramasse l'affiche : elle s'envole vers la caméra et disparaît */
  function collect(mesh, camera, gsap) {
    const id = mesh.userData.exhibit.bountyId;
    if (found.has(id)) return;
    found.add(id);
    try { localStorage.setItem(STORE, JSON.stringify([...found])); } catch { /* stockage indisponible */ }
    mesh.userData.exhibit = null;
    const to = camera.position.clone().add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(0.9));
    gsap.timeline({ onComplete: () => { mesh.parent?.remove(mesh); mesh.material.map.dispose(); mesh.material.dispose(); } })
      .to(mesh.position, { x: to.x, y: to.y, z: to.z, duration: 0.6, ease: 'power2.in' }, 0)
      .to(mesh.rotation, { z: mesh.rotation.z + Math.PI * 2, duration: 0.6, ease: 'power1.in' }, 0)
      .to(mesh.scale, { x: 0.2, y: 0.2, z: 0.2, duration: 0.6, ease: 'power2.in' }, 0);
    posters.delete(id);
    const member = crew.find((m) => m.id === id);
    onFound?.(member, found.size, total);
  }

  /** code de triche : toutes les affiches d'un coup (celles déjà posées s'effacent) */
  function unlockAll() {
    for (const m of members) found.add(m.id);
    try { localStorage.setItem(STORE, JSON.stringify([...found])); } catch { /* stockage indisponible */ }
    for (const mesh of posters.values()) {
      mesh.userData.exhibit = null;
      mesh.parent?.remove(mesh);
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }
    posters.clear();
  }

  return {
    total,
    unlockAll,
    get count() { return found.size; },
    get complete() { return found.size >= total; },
    has: (id) => found.has(id),
    place,
    collect,
  };
}

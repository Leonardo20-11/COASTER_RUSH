// ============================================================
// Ostacoli: generazione procedurale sempre equa.
// Tipi: barriera bassa (salta), trave alta (abbassa),
// vagone chiuso (cambia corsia), buco (salta), side hazard (lean).
// ============================================================
import * as THREE from 'three';
import { LEAN_MAX } from './js__config.js?v=5';
import { makeGlowTexture } from './js__particles.js?v=5';


// ------------------------------------------------------------
// Texture procedurali (canvas) e utilità di merge
// ------------------------------------------------------------
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

function hazardTexture(c1, c2, repeatX) {
  return canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = c2; g.fillRect(0, 0, w, h);
    g.fillStyle = c1;
    for (let i = -2; i < 6; i++) {
      g.beginPath();
      g.moveTo(i * 32, h); g.lineTo(i * 32 + 16, h); g.lineTo(i * 32 + 16 + h, 0); g.lineTo(i * 32 + h, 0);
      g.closePath(); g.fill();
    }
  }, [repeatX, 1]);
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// cartello quadrato con pittogramma: kind = 'jump' | 'duck' | 'lane'
function signTexture(kind) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#17191b'; roundRect(g, 4, 4, w - 8, h - 8, 28); g.fill();
    g.fillStyle = '#ffcf1f'; roundRect(g, 16, 16, w - 32, h - 32, 20); g.fill();
    g.fillStyle = '#17191b'; g.strokeStyle = '#17191b';
    g.lineWidth = 16; g.lineCap = 'round'; g.lineJoin = 'round';
    const arrow = (cx, cy, dir, len) => {
      g.beginPath(); g.moveTo(cx, cy - dir * len); g.lineTo(cx, cy + dir * len); g.stroke();
      g.beginPath(); g.moveTo(cx - 34, cy + dir * (len - 34)); g.lineTo(cx, cy + dir * len); g.lineTo(cx + 34, cy + dir * (len - 34)); g.stroke();
    };
    if (kind === 'jump') arrow(128, 108, -1, 52);
    else if (kind === 'duck') arrow(128, 108, 1, 52);
    else {
      g.beginPath(); g.moveTo(64, 108); g.lineTo(192, 108); g.stroke();
      g.beginPath(); g.moveTo(98, 78); g.lineTo(64, 108); g.lineTo(98, 138); g.stroke();
      g.beginPath(); g.moveTo(158, 78); g.lineTo(192, 108); g.lineTo(158, 138); g.stroke();
    }
    g.font = 'bold 36px Arial, sans-serif'; g.textAlign = 'center';
    g.fillText(kind === 'jump' ? 'JUMP' : kind === 'duck' ? 'DUCK' : 'SWITCH', 128, 214);
  });
}

// striscione largo per il portale (trave alta)
function bannerTexture() {
  return canvasTex(512, 112, (g, w, h) => {
    g.fillStyle = '#17191b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffcf1f'; g.fillRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#17191b'; g.font = 'bold 58px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('\u25BC  DUCK  \u25BC', w / 2, h / 2 + 3);
  });
}

// unisce le mesh di un gruppo in una sola mesh per materiale (meno draw call)
function mergeGroup(group) {
  group.updateMatrixWorld(true);
  const buckets = new Map();
  const others = [];
  group.children.slice().forEach(function walk(o) {
    if (o.isMesh) {
      let geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      geo.applyMatrix4(o.matrixWorld);
      for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
      if (!buckets.has(o.material)) buckets.set(o.material, []);
      buckets.get(o.material).push(geo);
    } else if (o.isSprite) {
      others.push(o);
    } else if (o.children) {
      o.children.slice().forEach(walk);
    }
  });
  const out = new THREE.Group();
  for (const [mat, geos] of buckets) {
    let total = 0;
    for (const g of geos) total += g.attributes.position.count;
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2);
    let off = 0;
    for (const g of geos) {
      pos.set(g.attributes.position.array, off * 3);
      nor.set(g.attributes.normal.array, off * 3);
      if (g.attributes.uv) uv.set(g.attributes.uv.array, off * 2);
      off += g.attributes.position.count;
      g.dispose();
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    mg.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    mg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const mesh = new THREE.Mesh(mg, mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.shared = true;
    out.add(mesh);
  }
  for (const sp of others) { sp.userData.shared = true; sp.removeFromParent(); out.add(sp); }
  return out;
}

const VISIBLE_AHEAD = 960;   // > raggio dei chunk del binario: i buchi esistono prima che il binario venga costruito
const KILL_BEHIND = 60;

export class Obstacles {
  constructor(scene, track, mapCfg, particles) {
    this.scene = scene;
    this.track = track;
    this.map = mapCfg;
    this.particles = particles;
    this.rows = [];        // file di ostacoli {s, type, lanes, group}
    this.gaps = [];        // buchi {s0, s1}
    this.nextRowS = 45;    // prima fila dopo ~45m (spazio iniziale)
    this.speed = 16;
    this.glowTex = makeGlowTexture();
    this._mats = this._initMats();
    this._buildTemplates();
  }

  _initMats() {
    const m = this.map;
    const body = new THREE.Color(m.rocketAccent).offsetHSL(0, -0.12, -0.1);
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const lampGlow = (col) => new THREE.SpriteMaterial({ map: this.glowTex, color: col, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
    this.lampOrangeGlow = lampGlow(0xffa020);
    this.lampRedGlow = lampGlow(0xff2a20);
    return {
      hazardRW: std({ map: hazardTexture('#d7261e', '#f2f2ee', 4), roughness: 0.55, metalness: 0.05 }),
      hazardYB: std({ map: hazardTexture('#1a1c1e', '#f2b705', 6), roughness: 0.55, metalness: 0.05 }),
      steel: std({ color: 0x4a545a, roughness: 0.45, metalness: 0.65 }),
      steelLight: std({ color: 0x9aa4a8, roughness: 0.35, metalness: 0.7 }),
      wood: std({ color: 0x7a5a3a, roughness: 0.9, metalness: 0 }),
      body: std({ color: body, roughness: 0.5, metalness: 0.3 }),
      trim: std({ color: body.clone().multiplyScalar(0.45), roughness: 0.6, metalness: 0.3 }),
      stripe: std({ color: 0xeeeae0, roughness: 0.6, metalness: 0.1 }),
      roof: std({ color: 0x2c3238, roughness: 0.6, metalness: 0.4 }),
      copper: std({ color: 0xb87333, metalness: 0.9, roughness: 0.35 }),
      laser: new THREE.MeshBasicMaterial({
        color: new THREE.Color(3.2, 0.35, 0.18), transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }),
      glass: std({ color: 0x1a2a34, roughness: 0.08, metalness: 0.8, emissive: 0x1d3a4d, emissiveIntensity: 0.5 }),
      lampOrange: new THREE.MeshBasicMaterial({ color: 0xffb030 }),
      lampRed: new THREE.MeshBasicMaterial({ color: 0xff3326 }),
      banner: new THREE.MeshBasicMaterial({ map: bannerTexture() }),
      sign: new THREE.MeshBasicMaterial({ color: 0xffe14d }),
      wagonDark: std({ color: 0x333a40, roughness: 0.6, metalness: 0.6 }),
    };
  }

  // ---------- modelli (costruiti una volta, poi clonati) ----------
  _buildTemplates() {
    const M = this._mats;
    const T = {};
    const box = (g, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o;
    };
    const cyl = (g, mat, r, h, x, y, z, rx = 0, ry = 0, rz = 0, seg = 10) => {
      const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);
      o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o;
    };
    const lamp = (g, mat, glowMat, x, y, z, size = 1) => {
      const o = new THREE.Mesh(new THREE.SphereGeometry(0.12 * size, 10, 8), mat);
      o.position.set(x, y, z); g.add(o);
      const sp = new THREE.Sprite(glowMat);
      sp.scale.setScalar(0.95 * size); sp.position.set(x, y, z); g.add(sp);
    };

    // ---- barriera bassa (h=0.65): morsetto elettrificato su UN rail, si salta con 8 ----
    {
      const g = new THREE.Group();
      box(g, M.hazardRW, 1.0, 0.16, 0.36, 0, 0.52, 0);   // traversa a 0.52
      box(g, M.hazardRW, 1.0, 0.12, 0.38, 0, 0.4, 0);
      for (const sx of [-1, 1]) {
        const x = sx * 0.4;
        box(g, M.steel, 0.12, 0.62, 0.26, x, 0.31, 0);   // morsetti sul rail
        box(g, M.steel, 0.26, 0.1, 0.46, x, 0.05, 0);    // base imbullonata
        lamp(g, M.lampOrange, this.lampOrangeGlow, x, 0.68, 0, 0.7);
      }
      T.barrier = mergeGroup(g);
    }

    // ---- trave alta: montata su UN rail, si striscia sotto con 2 ----
    // franco inferiore a 1.25m dal rail: il pilota in piedi (2.1) la colpisce,
    // in duck (0.95) passa pulito
    {
      const g = new THREE.Group();
      const pw = 1.6;
      for (const sx of [-1, 1]) {
        const x = sx * (pw / 2 - 0.05);
        box(g, M.steel, 0.16, 1.85, 0.2, x, 0.92, 0);   // montanti alti 1.85
        box(g, M.hazardYB, 0.22, 0.4, 0.26, x, 0.2, 0);
        box(g, M.steel, 0.36, 0.1, 0.4, x, 0.05, 0);
      }
      box(g, M.hazardYB, pw, 0.4, 0.4, 0, 1.42, 0);      // trave: fondo a ~1.22
      box(g, M.roof, pw + 0.24, 0.42, 0.55, 0, 1.76, 0);
      const ban = new THREE.Mesh(new THREE.PlaneGeometry(pw - 0.2, 0.38), M.banner);
      ban.position.set(0, 1.42, -0.21); ban.rotation.y = Math.PI; g.add(ban);
      for (const sx of [-1, 1]) lamp(g, M.lampRed, this.lampRedGlow, sx * (pw / 2 - 0.25), 1.25, -0.12, 0.8);
      T.beam = mergeGroup(g);
    }

    // ---- muro laser: SOLO su rail multipli, blocca UN rail -> cambia rail con 4/6 ----
    {
      const g = new THREE.Group();
      // emettitore pesante imbullonato sul rail
      box(g, M.steel, 0.5, 0.5, 0.5, 0, 0.25, -0.55);
      box(g, M.steel, 0.6, 0.12, 0.6, 0, 0.06, -0.55);
      // pannello energetico verticale: sipario rosso pieno largo quanto il rail
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 2.3), M.laser);
      wall.position.set(0, 1.15, 0); g.add(wall);
      const wall2 = wall.clone(); wall2.rotation.y = Math.PI; g.add(wall2);
      // cornice superiore con spie
      box(g, M.body, 1.3, 0.18, 0.24, 0, 2.42, 0);
      for (const sx of [-0.5, 0, 0.5]) lamp(g, M.lampRed, this.lampRedGlow, sx, 2.42, -0.14, 0.7);
      T.laser = mergeGroup(g);
    }

    // ---- segnale di bordo del buco nel rail ----
    {
      const g = new THREE.Group();
      for (const sx of [-1, 1]) {
        box(g, M.steel, 0.12, 0.7, 0.12, sx * 0.42, 0.35, 0);
        box(g, M.hazardRW, 0.56, 0.16, 0.1, sx * 0.42, 0.72, 0);
      }
      T.gapMark = mergeGroup(g);
    }

    this._tpl = T;
  }

  // ---------- generazione ----------
  setSpeed(v) { this.speed = v; }

  _spacing() {
    // distanza di reazione minima: >= ~0.95s di volo + jitter, scala con la velocita'
    return THREE.MathUtils.clamp(
      this.speed * 0.95 + 20 + Math.random() * 14,
      38, 80
    );
  }

  ensure(playerS) {
    const target = playerS + VISIBLE_AHEAD;
    while (this.nextRowS < target) {
      this._genRow(this.nextRowS);
      this.nextRowS += this._spacing();
    }
    this._recycle(playerS);
  }

  _difficulty() { return Math.min(1, this.nextRowS / 2600); }

  _genRow(s) {
    const d = this._difficulty();
    const roll = Math.random();
    // buco nel rail: sempre saltabile, più probabile a velocità alta
    if (roll < 0.13 + d * 0.07 && s > 80) {
      this._genGap(s);
      return;
    }
    // pattern: UN ostacolo per riga, montato su UN rail (gli altri restano liberi)
    const rails = this.track.railsAt(s);
    const multi = rails.length > 1;
    // il muro laser esiste SOLO su rail multipli: costringe a saltare di rail
    let type;
    const r2 = Math.random();
    if (multi && r2 < 0.22) type = 'laser';
    else type = r2 < 0.60 ? 'barrier' : 'beam';
    // rail che ospita l'ostacolo: se ci sono rail paralleli, sceglie uno a caso
    const railOff = multi ? rails[(Math.random() * rails.length) | 0] : 0;
    this._buildRow(s, type, railOff);
    this.rows.push({ s, type, railOff, blades: [], group: this._lastGroup });
  }

  _buildRow(s, type, railOff = 0) {
    const f = this.track.sample(s, this.track._out);
    const g = new THREE.Group();
    const addAt = (mesh) => {
      mesh.position.copy(f.pos).addScaledVector(f.right, railOff);
      const m4 = new THREE.Matrix4().lookAt(
        new THREE.Vector3(), f.tan.clone().negate(), f.up);
      mesh.quaternion.setFromRotationMatrix(m4);
      g.add(mesh);
      return mesh;
    };

    addAt(this._tpl[type].clone());

    this.scene.add(g);
    this._lastGroup = g;
  }

  _genGap(s) {
    const len = 4.5 + Math.random() * 2.5;
    this.gaps.push({ s0: s, s1: s + len });
    // segnaletica: barretti ai bordi del buco
    for (const edge of [s - 1, s + len + 1]) {
      const f = this.track.sample(edge, this.track._out);
      const g = this._tpl.gapMark.clone();
      g.scale.setScalar(0.9);
      g.position.copy(f.pos);
      const m4 = new THREE.Matrix4().lookAt(new THREE.Vector3(), f.tan.clone().negate(), f.up);
      g.quaternion.setFromRotationMatrix(m4);
      this.scene.add(g);
      this.rows.push({ s: edge, type: 'gapEdge', side: 0, blades: [], group: g });
    }
  }

  isGap(s) {
    for (const g of this.gaps) if (s > g.s0 - 0.4 && s < g.s1 + 0.4) return true;
    return false;
  }

  // ---------- update ----------
  update(playerS) {
    // lame dei side hazard sempre in rotazione
    for (const r of this.rows) {
      if (r.blades) for (const b of r.blades) b.rotation.z += 0.28;
    }
    // lampeggianti sincronizzati
    const bl = 0.35 + 0.65 * (Math.sin(this.time * 7) > 0 ? 1 : 0.15);
    this.lampOrangeGlow.opacity = 0.85 * bl;
    this.lampRedGlow.opacity = 0.7 + 0.3 * Math.sin(this.time * 4);
  }

  get time() { return performance.now() / 1000; }

  // ---------- collisione ----------
  // player: {s, railOff (offset laterale corrente: 0/+-3 + hop),
  //          bottom (=jumpY+hop), top (=bottom+altezza, ridotta in duck)}
  // L'ostacolo uccide solo se il giocatore e' SULLO STESSO rail.
  _sameRail(player, row) { return Math.abs((player.railOff || 0) - (row.railOff || 0)) < 1.5; }

  _deadly(row, player) {
    if (!this._sameRail(player, row)) return false;
    const h = player.bottom;
    const top = player.top !== undefined ? player.top : h + 2;
    switch (row.type) {
      case 'barrier': // traversa bassa (h=0.65): salta (bottom > ~0.75)
        return h < 0.75 && top > 0.2;
      case 'beam':    // trave alta (fondo a 1.25): sopravvive solo in duck (top basso)
        return top > 1.15 && h < 2.5;
      case 'laser':   // muro pieno: SOLO cambiando rail (jump/duck non bastano)
        return h < 2.6;
      default:
        return false;
    }
  }

  checkCollision(player) {
    for (const row of this.rows) {
      const ds = row.s - player.s;
      if (ds < -3 || ds > 3) continue;
      if (row.type === 'gapEdge') continue;
      if (this._deadly(row, player)) return row;
    }
    // buchi nel rail: tutti i rail si interrompono insieme -> bisogna saltare
    for (const g of this.gaps) {
      if (player.s > g.s0 + 0.3 && player.s < g.s1 - 0.3 && player.bottom < 0.5) return { type: 'gap' };
    }
    return null;
  }

  // ---------- near-miss: rileva i passaggi stretti senza morire ----------
  // ritorna {s, type, dist} del pericolo piu' vicino entro ~5m
  nearMiss(player) {
    let best = null;
    for (const row of this.rows) {
      const ds = row.s - player.s;
      if (ds < -5 || ds > 5 || row.type === 'gapEdge') continue;
      if (!this._sameRail(player, row)) continue;
      const h = player.bottom, top = player.top !== undefined ? player.top : h + 2;
      const threat = (row.type === 'barrier' && h < 1.4 && top > 0.15)
        || (row.type === 'beam' && top > 1.0 && h < 2.7)
        || (row.type === 'laser' && h < 2.8);
      if (!threat) continue;
      const d = Math.abs(ds);
      if (!best || d < best.dist) best = { s: row.s, type: row.type, dist: d };
    }
    return best;
  }

  _recycle(playerS) {
    for (let i = this.rows.length - 1; i >= 0; i--) {
      const r = this.rows[i];
      if (r.s < playerS - KILL_BEHIND) {
        this.scene.remove(r.group);
        r.group.traverse(o => { if (!o.userData.shared) o.geometry?.dispose?.(); });
        this.rows.splice(i, 1);
      }
    }
    // buchi vecchi
    for (let i = this.gaps.length - 1; i >= 0; i--) {
      if (this.gaps[i].s1 < playerS - KILL_BEHIND) this.gaps.splice(i, 1);
    }
  }

  reset() {
    for (const r of this.rows) { this.scene.remove(r.group); r.group.traverse(o => { if (!o.userData.shared) o.geometry?.dispose?.(); }); }
    this.rows = [];
    this.gaps = [];
    this.nextRowS = 45;
  }
}

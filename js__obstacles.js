// ============================================================
// Ostacoli e monete: generazione procedurale sempre equa.
// Tipi: barriera bassa (salta), trave alta (abbassa),
// vagone chiuso (cambia corsia), buco (salta).
// ============================================================
import * as THREE from 'three';
import { LEAN_MAX, OBSTACLE } from './js__config.js?v=2';
import { makeGlowTexture } from './js__particles.js?v=2';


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
    g.fillText(kind === 'jump' ? 'JUMP' : kind === 'duck' ? 'DUCK' : 'MOVE', 128, 214);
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
const COIN_CAP = 420;

export class Obstacles {
  constructor(scene, track, mapCfg, particles) {
    this.scene = scene;
    this.track = track;
    this.map = mapCfg;
    this.particles = particles;
    this.rows = [];        // file di ostacoli {s, type, lanes, group}
    this.gaps = [];        // buchi {s0, s1}
    this.coins = [];       // {s, laneX, y, taken, index}
    this.nextRowS = 45;    // prima fila dopo ~45m (spazio iniziale)
    this.nextCoinS = 30;
    this.speed = 16;
    this.glowTex = makeGlowTexture();
    this._mats = this._initMats();
    this._buildCoinMesh();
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
      glass: std({ color: 0x1a2a34, roughness: 0.08, metalness: 0.8, emissive: 0x1d3a4d, emissiveIntensity: 0.5 }),
      lampOrange: new THREE.MeshBasicMaterial({ color: 0xffb030 }),
      lampRed: new THREE.MeshBasicMaterial({ color: 0xff3326 }),
      signJump: new THREE.MeshBasicMaterial({ map: signTexture('jump') }),
      signDuck: new THREE.MeshBasicMaterial({ map: signTexture('duck') }),
      signLane: new THREE.MeshBasicMaterial({ map: signTexture('lane') }),
      banner: new THREE.MeshBasicMaterial({ map: bannerTexture() }),
      sign: new THREE.MeshBasicMaterial({ color: 0xffe14d }),
      wagonDark: std({ color: 0x333a40, roughness: 0.6, metalness: 0.6 }),
      coin: new THREE.MeshStandardMaterial({
        color: m.coinColor, metalness: 0.9, roughness: 0.2,
        emissive: m.coinColor, emissiveIntensity: 0.3,
      }),
      coinGlow: new THREE.SpriteMaterial({ map: this.glowTex, color: m.coinColor, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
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

    // ---- barriera bassa: si salta ----
    // traversa stretta al centro del rail, con warning stripes e lampeggianti
    {
      const g = new THREE.Group();
      const w = 1.35;
      box(g, M.hazardRW, w, 0.34, 0.1, 0, 0.82, 0);
      box(g, M.hazardRW, w, 0.34, 0.1, 0, 0.44, 0);
      for (const sx of [-1, 1]) {
        const x = sx * (w / 2 - 0.08);
        box(g, M.steel, 0.1, 0.95, 0.1, x, 0.48, 0);
        box(g, M.steel, 0.12, 0.08, 0.5, x, 0.04, 0);
        lamp(g, M.lampOrange, this.lampOrangeGlow, x, 1.06, 0, 0.8);
      }
      // supporto centrale sotto il rail
      box(g, M.steel, 0.16, 0.4, 0.16, 0, -0.1, 0);
      T.barrier = mergeGroup(g);
    }

    // ---- portale alto: si striscia sotto (duck) ----
    {
      const g = new THREE.Group();
      const pw = 1.9;
      for (const sx of [-1, 1]) {
        const x = sx * (pw / 2 - 0.05);
        box(g, M.steel, 0.16, 2.7, 0.16, x, 1.35, 0);
        box(g, M.hazardYB, 0.22, 0.5, 0.22, x, 0.25, 0);
        box(g, M.steel, 0.4, 0.1, 0.4, x, 0.05, 0);
      }
      // traversa superiore: bordo pericoloso + pannello "DUCK"
      box(g, M.hazardYB, pw, 0.4, 0.34, 0, 1.85, 0);
      box(g, M.roof, pw + 0.3, 0.5, 0.5, 0, 2.25, 0);
      const ban = new THREE.Mesh(new THREE.PlaneGeometry(pw - 0.3, 0.42), M.banner);
      ban.position.set(0, 1.85, -0.18); ban.rotation.y = Math.PI; g.add(ban);
      for (const sx of [-1, 1]) lamp(g, M.lampRed, this.lampRedGlow, sx * (pw / 2 - 0.25), 1.45, -0.15, 0.8);
      T.beam = mergeGroup(g);
    }

    // ---- catasta di container: si salta (blocco basso) ----
    {
      const g = new THREE.Group();
      const crate = (w, h, d, x, y, z, mat) => box(g, mat, w, h, d, x, y, z);
      // due container accatastati, giallo/nero + rosso
      crate(1.15, 0.72, 1.5, 0, 0.36, 0, M.hazardYB);
      crate(0.95, 0.6, 1.3, 0.06, 1.02, -0.05, M.body);
      crate(0.8, 0.5, 1.1, -0.04, 1.57, 0.02, M.trim);
      // cinghie
      for (const sz of [-0.55, 0.55]) box(g, M.steel, 1.25, 1.75, 0.07, 0, 0.88, sz);
      // rotolo di cavo sopra
      cyl(g, M.wagonDark, 0.22, 1.3, 0, 1.95, 0, 0, 0, Math.PI / 2, 12);
      T.cargo = mergeGroup(g);
    }

    // ---- side hazard: braccio con lama sul fianco del rail ----
    // si schiva con il LEAN (o saltando). side = +1 destra, -1 sinistra.
    const makeSide = (side) => {
      const g = new THREE.Group();
      // pilastro laterale fuori dal rail
      box(g, M.steel, 0.14, 1.5, 0.14, side * 1.0, 0.7, 0);
      box(g, M.steel, 0.3, 0.12, 0.3, side * 1.0, -0.05, 0);
      // braccio orizzontale che sporge sul rail
      box(g, M.steel, 0.95, 0.12, 0.12, side * 0.55, 0.85, 0);
      // lama circolare (disco seghettato) che rote
      const blade = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.07, 20), M.steelLight);
      disc.rotation.x = Math.PI / 2;
      blade.add(disc);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 10), M.lampOrange);
      hub.rotation.x = Math.PI / 2;
      blade.add(hub);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.07), M.hazardRW);
        tooth.position.set(Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0);
        tooth.rotation.z = a;
        blade.add(tooth);
      }
      blade.position.set(side * 0.5, 0.82, 0);
      g.add(blade);
      const glowSp = new THREE.Sprite(this.lampOrangeGlow);
      glowSp.scale.setScalar(1.4); glowSp.position.set(side * 0.5, 0.82, 0);
      g.add(glowSp);
      g.userData.blade = blade;
      g.traverse(o => { o.userData.shared = true; });
      return g;
    };
    T.sideR = makeSide(1);
    T.sideL = makeSide(-1);

    // cartelli di avviso (da posizionare ai lati del rail)
    const signModel = (mat) => {
      const g = new THREE.Group();
      box(g, M.steel, 0.1, 3.0, 0.1, 0, 0.6, 0);
      box(g, M.roof, 1.5, 1.5, 0.08, 0, 1.9, 0);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), mat);
      face.position.set(0, 1.9, -0.045); face.rotation.y = Math.PI; g.add(face);
      g.traverse(o => { if (o.isMesh) o.userData.shared = true; });
      return g;
    };
    T.signjump = signModel(M.signJump);
    T.signduck = signModel(M.signDuck);
    T.signlean = signModel(M.signLane);
    this._tpl = T;
  }

  _buildCoinMesh() {
    // moneta: disco ruotato (asse X) — instanced per performance
    // moneta con bordo rialzato e centro incassato (profilo ruotato)
    const prof = [[0, 0.05], [0.33, 0.05], [0.37, 0.095], [0.5, 0.095], [0.5, -0.095], [0.37, -0.095], [0.33, -0.05], [0, -0.05]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const geo = new THREE.LatheGeometry(prof, 28);
    geo.rotateX(Math.PI / 2); // asse -> Z (la moneta guarda il giocatore)
    this.coinMesh = new THREE.InstancedMesh(geo, this._mats.coin, COIN_CAP);
    this.coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coinMesh.frustumCulled = false;
    this.coinMesh.count = 0;
    this.scene.add(this.coinMesh);
    this._dummy = new THREE.Object3D();
  }

  // ---------- generazione ----------
  setSpeed(v) { this.speed = v; }

  _spacing() {
    return THREE.MathUtils.clamp(
      OBSTACLE.minSpacing + this.speed * OBSTACLE.speedSpacingFactor * 0.4 + Math.random() * 14,
      OBSTACLE.minSpacing, OBSTACLE.maxSpacing
    );
  }

  ensure(playerS) {
    const target = playerS + VISIBLE_AHEAD;
    while (this.nextRowS < target) {
      this._genRow(this.nextRowS);
      this.nextRowS += this._spacing();
    }
    while (this.nextCoinS < target) {
      this._genCoins(this.nextCoinS);
      this.nextCoinS += 18 + Math.random() * 30;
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
    // pattern: ostacolo centrale (salta/abbassa) e/o side hazard (lean)
    const r2 = Math.random();
    let center = 'barrier';
    if (r2 < 0.30) center = 'barrier';
    else if (r2 < 0.52) center = 'beam';
    else if (r2 < 0.72) center = 'cargo';
    else center = null; // solo side hazard

    let side = 0;
    const sideChance = 0.35 + d * 0.4;
    if (Math.random() < sideChance || center === null) {
      side = Math.random() < 0.5 ? -1 : 1;
      if (center === null && Math.random() < 0.4) center = 'barrier'; // combo
    }
    if (center === null && side === 0) center = 'barrier';

    this._buildRow(s, center, side);
    this.rows.push({ s, type: center || 'side', side, blades: this._lastBlades, group: this._lastGroup });
  }

  _buildRow(s, centerType, side) {
    const f = this.track.sample(s, this.track._out);
    const g = new THREE.Group();
    this._lastBlades = [];
    const addAt = (mesh) => {
      mesh.position.copy(f.pos);
      const m4 = new THREE.Matrix4().lookAt(
        new THREE.Vector3(), f.tan.clone().negate(), f.up);
      mesh.quaternion.setFromRotationMatrix(m4);
      g.add(mesh);
      return mesh;
    };

    if (centerType) addAt(this._tpl[centerType].clone());
    if (side !== 0) {
      const sm = this._tpl[side > 0 ? 'sideR' : 'sideL'].clone();
      // il bulo laterale e' nel piano del rail: ruota di 90° per stare sul fianco
      addAt(sm);
      const blade = sm.children.find(c => c.isGroup);
      if (blade) this._lastBlades.push(blade);
    }
    // cartelli di avviso ai due lati, prima della fila (~28m = tempo di reazione)
    const warnS = s - 28;
    const fw = this.track.sample(warnS, this.track._out);
    const key = centerType === 'beam' ? 'signduck'
      : (side !== 0 && !centerType) ? 'signlean' : 'signjump';
    for (const sd of [-1, 1]) {
      const sign = this._tpl[key].clone();
      sign.position.copy(fw.pos).addScaledVector(fw.right, sd * 2.6).addScaledVector(fw.up, -0.2);
      const m4 = new THREE.Matrix4().lookAt(new THREE.Vector3(), fw.tan.clone().negate(), fw.up);
      sign.quaternion.setFromRotationMatrix(m4);
      g.add(sign);
    }

    this.scene.add(g);
    this._lastGroup = g;
  }

  _genGap(s) {
    const len = 4.5 + Math.random() * 2.5;
    this.gaps.push({ s0: s, s1: s + len });
    // segnaletica: barretti ai bordi del buco
    for (const edge of [s - 1, s + len + 1]) {
      const f = this.track.sample(edge, this.track._out);
      const g = this._tpl.barrier.clone();
      g.scale.setScalar(0.8);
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

  // ---------- monete ----------
  _genCoins(s) {
    // non generare monete troppo vicino a ostacoli "cargo" senza salti
    const roll = Math.random();
    if (roll < OBSTACLE.coinArcChance) {
      // arco sopra un buco o barriera vicina
      const gap = this.gaps.find(g => g.s0 > s - 5 && g.s0 < s + 15);
      const arcS = gap ? (gap.s0 + gap.s1) / 2 : s;
      const n = 6;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        this._addCoin(arcS - 4 + t * 8, 0, 1.0 + Math.sin(t * Math.PI) * 1.6);
      }
      return;
    }
    // linea al centro del rail o linea "lean" su un fianco
    const leanRoll = Math.random();
    let lx = 0, y;
    if (leanRoll < 0.45) { lx = (Math.random() < 0.5 ? -1 : 1) * (0.28 + Math.random() * 0.15); }
    y = Math.random() < 0.3 ? 1.15 : 0.4;
    const n = 4 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) this._addCoin(s + i * 2.6, lx, y);
  }

  _addCoin(s, leanX, y) {
    if (this.coins.length >= COIN_CAP) return;
    const f = this.track.sample(s, this.track._out);
    const p = f.pos.clone()
      .addScaledVector(f.right, leanX)
      .addScaledVector(f.up, y);
    this.coins.push({ s, x: p.x, y: p.y, z: p.z, leanX, taken: false });
  }

  // ---------- update ----------
  update(playerS, playerPos, playerVel) {
    // lame dei side hazard sempre in rotazione
    for (const r of this.rows) {
      if (r.blades) for (const b of r.blades) b.rotation.z += 0.28;
    }
    // lampeggianti sincronizzati
    const bl = 0.35 + 0.65 * (Math.sin(this.time * 7) > 0 ? 1 : 0.15);
    this.lampOrangeGlow.opacity = 0.85 * bl;
    this.lampRedGlow.opacity = 0.7 + 0.3 * Math.sin(this.time * 4);
    // aggiorna istanze monete (solo quelle vicine ruotano)
    let count = 0;
    const d = this._dummy;
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const axisY = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < this.coins.length; i++) {
      const c = this.coins[i];
      if (c.taken || c.s < playerS - 30 || c.s > playerS + VISIBLE_AHEAD) {
        if (c.taken || c.s < playerS - 30) c.taken = true;
        continue;
      }
      if (count >= COIN_CAP) break;
      // rotazione scintilla attorno all'asse verticale
      const spin = this.time * 3 + i;
      d.position.set(c.x, c.y + Math.sin(spin) * 0.08, c.z);
      d.quaternion.setFromAxisAngle(axisY, spin);
      d.scale.setScalar(1);
      d.updateMatrix();
      this.coinMesh.setMatrixAt(count, d.matrix);
      count++;
    }
    this.coinMesh.count = count;
    this.coinMesh.instanceMatrix.needsUpdate = true;
    this.coins = this.coins.filter(c => !c.taken || c.s > playerS - 200);
  }

  get time() { return performance.now() / 1000; }

  // ---------- raccolta ----------
  // ritorna quante monete raccolte in questo frame
  collect(playerS, playerX, playerY, playerZ, radius = 1.7) {
    let got = 0;
    for (const c of this.coins) {
      if (c.taken) continue;
      if (Math.abs(c.s - playerS) > 2.2) continue;
      const dx = c.x - playerX, dy = c.y - playerY, dz = c.z - playerZ;
      if (dx * dx + dy * dy + dz * dz < radius * radius) {
        c.taken = true;
        got++;
        this.particles.burst(new THREE.Vector3(c.x, c.y, c.z), 8, this.map.coinColor, 4, 0.9, 0.5, 4);
      }
    }
    return got;
  }

  // ---------- collisione ----------
  // player: {s, leanX (offset laterale sul rail), bottom (jumpY), top}
  checkCollision(player) {
    for (const row of this.rows) {
      const ds = row.s - player.s;
      if (ds < -3 || ds > 3) continue;
      if (row.type === 'gapEdge') continue;
      const t = row.type;
      // ostacoli centrali: occupano tutto il rail
      if (t === 'barrier' && player.bottom < 1.1 && player.top > 0.15) return row;
      if (t === 'cargo' && player.bottom < 1.95 && player.top > 0.15) return row;
      if (t === 'beam' && player.top > 1.5 && player.bottom < 2.7) return row;
      // side hazard: la lama e' sul fianco — si muore solo se ci si sporge DENTRO.
      // In centro o sporgendosi dall'altro lato (o saltando) si passa sempre.
      if (row.side !== 0 && player.leanX * row.side > 0.02
          && player.bottom < 1.45 && player.top > 0.2) return row;
    }
    // buchi nel rail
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
      const t = row.type;
      let threat = false;
      if (t === 'barrier' && player.bottom < 1.55 && player.top > 0.15) threat = true;
      else if (t === 'cargo' && player.bottom < 2.4 && player.top > 0.15) threat = true;
      else if (t === 'beam' && player.top > 1.0 && player.bottom < 2.7) threat = true;
      else if (row.side !== 0 && player.leanX * row.side > 0.3
               && player.bottom < 1.7 && player.top > 0.1) threat = true;
      if (!threat) continue;
      const d = Math.abs(ds);
      if (!best || d < best.dist) best = { s: row.s, type: t, dist: d };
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
    this.coins = [];
    this.nextRowS = 45;
    this.nextCoinS = 30;
    this.coinMesh.count = 0;
  }
}

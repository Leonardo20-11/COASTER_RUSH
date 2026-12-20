// ============================================================
// Ostacoli e monete: generazione procedurale sempre equa.
// Tipi: barriera bassa (salta), trave alta (abbassa),
// vagone chiuso (cambia corsia), buco (salta).
// ============================================================
import * as THREE from 'three';
import { LANE_WIDTH, OBSTACLE } from './js__config.js';
import { makeGlowTexture } from './js__particles.js';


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
    g.fillText(kind === 'jump' ? 'SALTA' : kind === 'duck' ? 'ABBASSATI' : 'SPOSTATI', 128, 214);
  });
}

// striscione largo per il portale (trave alta)
function bannerTexture() {
  return canvasTex(512, 112, (g, w, h) => {
    g.fillStyle = '#17191b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffcf1f'; g.fillRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#17191b'; g.font = 'bold 58px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('\u25BC  ABBASSATI  \u25BC', w / 2, h / 2 + 3);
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
    const W = LANE_WIDTH * 0.9;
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

    // barriera bassa: due assi a strisce su cavalletti con lampeggiante
    const barrierModel = (width, withLamps) => {
      const g = new THREE.Group();
      box(g, M.hazardRW, width, 0.34, 0.1, 0, 0.96, 0);
      box(g, M.hazardRW, width, 0.34, 0.1, 0, 0.52, 0);
      for (const sx of [-1, 1]) {
        const x = sx * (width / 2 - 0.1);
        box(g, M.steel, 0.12, 1.2, 0.12, x, 0.6, 0);
        box(g, M.steel, 0.14, 0.1, 1.1, x, 0.05, 0);
        box(g, M.steel, 0.07, 0.07, 0.95, x, 0.45, 0.28, -0.75, 0, 0);
        box(g, M.steel, 0.07, 0.07, 0.95, x, 0.45, -0.28, 0.75, 0, 0);
        if (withLamps) lamp(g, M.lampOrange, this.lampOrangeGlow, x, 1.32, 0);
      }
      // sacchi di zavorra
      for (const sx of [-1, 1]) {
        const sb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), M.wood);
        sb.scale.set(1.5, 0.6, 1); sb.position.set(sx * (width / 2 - 0.1), 0.14, 0.45); g.add(sb);
      }
      return g;
    };
    T.barrier = mergeGroup(barrierModel(W, true));
    T.gap = mergeGroup(barrierModel(LANE_WIDTH * 3 + 1.2, true));

    // portale alto: si passa abbassandosi
    {
      const g = new THREE.Group();
      const pw = W + 0.5;
      for (const sx of [-1, 1]) {
        box(g, M.steel, 0.28, 3.0, 0.28, sx * (pw / 2 - 0.05), 1.5, 0);
        box(g, M.hazardYB, 0.34, 0.9, 0.34, sx * (pw / 2 - 0.05), 0.45, 0);
        box(g, M.steel, 0.5, 0.12, 0.5, sx * (pw / 2 - 0.05), 0.06, 0);
        box(g, M.steel, 0.1, 0.1, 1.0, sx * (pw / 2 - 0.05), 1.9, 0.0);
      }
      box(g, M.hazardYB, pw, 0.56, 0.46, 0, 1.9, 0);
      box(g, M.roof, pw, 0.72, 0.22, 0, 2.55, 0);
      const ban = new THREE.Mesh(new THREE.PlaneGeometry(pw - 0.2, 0.62), M.banner);
      ban.position.set(0, 2.55, -0.121); ban.rotation.y = Math.PI; g.add(ban);
      for (const sx of [-1, 1]) lamp(g, M.lampRed, this.lampRedGlow, sx * (pw / 2 - 0.3), 1.58, -0.2);
      T.beam = mergeGroup(g);
    }

    // vagone merci
    {
      const g = new THREE.Group();
      const L = 3.0;
      box(g, M.steel, 1.9, 0.22, L + 0.3, 0, 0.46, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        cyl(g, M.wagonDark, 0.32, 0.16, sx * 0.93, 0.32, sz * 1.0, 0, 0, Math.PI / 2, 14);
        cyl(g, M.steelLight, 0.12, 0.2, sx * 0.93, 0.32, sz * 1.0, 0, 0, Math.PI / 2, 8);
      }
      box(g, M.body, 2.0, 1.55, L, 0, 1.35, 0);
      box(g, M.trim, 2.06, 0.2, L + 0.04, 0, 0.72, 0);
      box(g, M.stripe, 2.05, 0.1, L + 0.03, 0, 1.55, 0);
      for (let i = 0; i < 5; i++) box(g, M.trim, 2.06, 1.2, 0.07, 0, 1.28, -L / 2 + 0.3 + i * (L - 0.6) / 4);
      box(g, M.roof, 2.24, 0.16, L + 0.24, 0, 2.2, 0);
      box(g, M.roof, 1.5, 0.14, L - 0.2, 0, 2.34, 0);
      box(g, M.steel, 0.75, 0.3, 0.75, 0, 2.58, 0.2);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        box(g, M.glass, 0.05, 0.5, 0.85, sx * 1.02, 1.85, sz * 0.8);
        box(g, M.steelLight, 0.07, 0.07, 0.95, sx * 1.02, 2.13, sz * 0.8);
      }
      // retro (verso il giocatore): scaletta e fanali
      for (const sx of [-1, 1]) {
        box(g, M.steelLight, 0.06, 1.7, 0.06, sx * 0.32, 1.35, -L / 2 - 0.07);
        lamp(g, M.lampRed, this.lampRedGlow, sx * 0.8, 1.0, -L / 2 - 0.04, 0.9);
        cyl(g, M.steel, 0.1, 0.35, sx * 0.62, 0.62, -L / 2 - 0.2, Math.PI / 2, 0, 0, 8);
        cyl(g, M.steel, 0.1, 0.35, sx * 0.62, 0.62, L / 2 + 0.2, Math.PI / 2, 0, 0, 8);
      }
      for (let i = 0; i < 5; i++) box(g, M.steelLight, 0.7, 0.05, 0.06, 0, 0.75 + i * 0.34, -L / 2 - 0.07);
      lamp(g, M.lampRed, this.lampRedGlow, 0, 2.78, -0.4, 1.1);
      T.wagon = mergeGroup(g);
    }

    // cartelli di avviso (da posizionare ai lati del binario)
    const signModel = (mat) => {
      const g = new THREE.Group();
      box(g, M.steel, 0.14, 3.6, 0.14, 0, 0.7, 0);
      box(g, M.roof, 1.9, 1.9, 0.1, 0, 2.2, 0);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), mat);
      face.position.set(0, 2.2, -0.056); face.rotation.y = Math.PI; g.add(face);
      return mergeGroup(g);
    };
    T.signjump = signModel(M.signJump);
    T.signduck = signModel(M.signDuck);
    T.signlane = signModel(M.signLane);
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
    // buco: sempre saltabile, più probabile a velocità alta
    if (roll < 0.14 + d * 0.08 && s > 80) {
      this._genGap(s);
      return;
    }
    // scegli tipo e corsie occupate
    let type;
    const r2 = Math.random();
    if (r2 < 0.38) type = 'barrier';
    else if (r2 < 0.68) type = 'wagon';
    else type = 'beam';

    // numero di corsie occupate cresce con la difficoltà (mai 3 per wagon)
    let nLanes = 1;
    if (Math.random() < 0.3 + d * 0.45) nLanes = 2;
    if (type === 'wagon' && nLanes === 2 && Math.random() < 0.4) nLanes = 3;
    if (type === 'wagon' && nLanes === 3 && Math.random() < 0.5) nLanes = 2;

    // scegli corsie casuali
    const laneSet = new Set();
    while (laneSet.size < Math.min(nLanes, 3)) laneSet.add(Math.floor(Math.random() * 3) - 1);
    const lanes = [...laneSet];

    // a difficoltà alta: a volte mescola tipi per corsia (barriera+trave)
    const mixed = d > 0.45 && Math.random() < 0.3;
    this._buildRow(s, type, lanes, mixed);
    this.rows.push({ s, type, lanes, mixed, laneTypes: this._lastLaneTypes, group: this._lastGroup });
  }

  _buildRow(s, type, lanes, mixed) {
    const f = this.track.sample(s, this.track._out);
    const g = new THREE.Group();
    const mats = this._mats;
    const mk = (laneIdx, builder) => {
      const sub = builder();
      sub.position.copy(f.pos)
        .addScaledVector(f.right, laneIdx * LANE_WIDTH)
        .addScaledVector(f.up, 0);
      // orienta lungo la tangente
      const m4 = new THREE.Matrix4().lookAt(
        new THREE.Vector3(), f.tan.clone().negate(), f.up);
      sub.quaternion.setFromRotationMatrix(m4);
      g.add(sub);
    };

    if (!mixed) {
      this._lastLaneTypes = {};
      for (const l of lanes) { mk(l, () => this._obstacleMesh(type)); this._lastLaneTypes[l] = type; }
    } else {
      // misto: alterna barrier/beam per corsia
      this._lastLaneTypes = {};
      lanes.forEach((l, i) => {
        const t = i % 2 === 0 ? 'barrier' : 'beam';
        mk(l, () => this._obstacleMesh(t));
        this._lastLaneTypes[l] = t;
      });
    }
    // cartelli di avviso ai due lati, prima della fila
    const warnS = s - 16;
    const fw = this.track.sample(warnS, this.track._out);
    const key = type === 'beam' ? 'signduck' : type === 'wagon' ? 'signlane' : 'signjump';
    for (const side of [-1, 1]) {
      const sign = this._tpl[key].clone();
      sign.position.copy(fw.pos).addScaledVector(fw.right, side * 5.4).addScaledVector(fw.up, -0.5);
      const m4 = new THREE.Matrix4().lookAt(new THREE.Vector3(), fw.tan.clone().negate(), fw.up);
      sign.quaternion.setFromRotationMatrix(m4);
      g.add(sign);
    }

    this.scene.add(g);
    this._lastGroup = g;
  }

  _obstacleMesh(type) {
    return this._tpl[type].clone();
  }

  _genGap(s) {
    const len = 5 + Math.random() * 2.5;
    this.gaps.push({ s0: s, s1: s + len });
    // segnaletica: barretti ai bordi del buco
    for (const edge of [s - 1, s + len + 1]) {
      const f = this.track.sample(edge, this.track._out);
      const g = this._tpl.gap.clone();
      g.position.copy(f.pos);
      const m4 = new THREE.Matrix4().lookAt(new THREE.Vector3(), f.tan.clone().negate(), f.up);
      g.quaternion.setFromRotationMatrix(m4);
      this.scene.add(g);
      this.rows.push({ s: edge, type: 'gapEdge', lanes: [-1, 0, 1], group: g });
    }
  }

  isGap(s) {
    for (const g of this.gaps) if (s > g.s0 - 0.4 && s < g.s1 + 0.4) return true;
    return false;
  }

  // ---------- monete ----------
  _genCoins(s) {
    // non generare monete troppo vicino a ostacoli "wagon" senza salti
    const roll = Math.random();
    if (roll < OBSTACLE.coinArcChance) {
      // arco sopra un buco o barriera vicina
      const gap = this.gaps.find(g => g.s0 > s - 5 && g.s0 < s + 15);
      const arcS = gap ? (gap.s0 + gap.s1) / 2 : s;
      const n = 6;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        this._addCoin(arcS - 4 + t * 8, 0, 1.0 + Math.sin(t * Math.PI) * 1.8);
      }
      return;
    }
    // linea in una corsia casuale
    const lane = Math.floor(Math.random() * 3) - 1;
    const n = 4 + Math.floor(Math.random() * 4);
    const y = Math.random() < 0.3 ? 1.2 : 0.55; // a mezz'aria o a filo binario
    for (let i = 0; i < n; i++) this._addCoin(s + i * 2.8, lane, y);
  }

  _addCoin(s, laneIdx, y) {
    if (this.coins.length >= COIN_CAP) return;
    const f = this.track.sample(s, this.track._out);
    const p = f.pos.clone()
      .addScaledVector(f.right, laneIdx * LANE_WIDTH)
      .addScaledVector(f.up, y);
    this.coins.push({ s, x: p.x, y: p.y, z: p.z, laneIdx, yOff: y, taken: false });
  }

  // ---------- update ----------
  update(playerS, playerPos, playerVel) {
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
  // player: {s, laneX (offset laterale), bottom (jumpY), top, halfW}
  checkCollision(player) {
    for (const row of this.rows) {
      const ds = row.s - player.s;
      if (ds < -3 || ds > 3) continue;
      if (row.type === 'gapEdge') continue;
      for (const l of row.lanes) {
        const laneCx = l * LANE_WIDTH;
        if (Math.abs(player.laneX - laneCx) > 1.55) continue;
        // fascia verticale (nei mixed usa il tipo reale della corsia)
        const t = row.mixed && row.laneTypes ? row.laneTypes[l] : row.type;
        if (t === 'barrier' && player.bottom < 1.15 && player.top > 0.2) return row;
        if (t === 'beam' && player.top > 1.55 && player.bottom < 2.9) return row;
        if (t === 'wagon' && player.top > 0.4 && player.bottom < 2.75) return row;
      }
    }
    // buchi
    for (const g of this.gaps) {
      if (player.s > g.s0 + 0.3 && player.s < g.s1 - 0.3 && player.bottom < 0.5) return { type: 'gap' };
    }
    return null;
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

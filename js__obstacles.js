// ============================================================
// Ostacoli e monete: generazione procedurale sempre equa.
// Tipi: barriera bassa (salta), trave alta (abbassa),
// vagone chiuso (cambia corsia), buco (salta).
// ============================================================
import * as THREE from 'three';
import { LANE_WIDTH, OBSTACLE } from './js__config.js';
import { makeGlowTexture } from './js__particles.js';

const VISIBLE_AHEAD = 850;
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
    this._buildCoinMesh();
    this._mats = this._initMats();
  }

  _initMats() {
    const m = this.map;
    return {
      barrier: new THREE.MeshStandardMaterial({ color: 0xff3838, roughness: 0.5, metalness: 0.3, emissive: 0xff2020, emissiveIntensity: 0.5 }),
      barrierStripe: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      beam: new THREE.MeshStandardMaterial({ color: 0xffaa00, roughness: 0.5, metalness: 0.4, emissive: 0xff8800, emissiveIntensity: 0.4 }),
      wagon: new THREE.MeshStandardMaterial({ color: m.rocketAccent, roughness: 0.45, metalness: 0.5, emissive: m.rocketAccent, emissiveIntensity: 0.25 }),
      wagonDark: new THREE.MeshStandardMaterial({ color: 0x333344, roughness: 0.6, metalness: 0.6 }),
      sign: new THREE.MeshBasicMaterial({ color: 0xffe14d }),
      coin: new THREE.MeshStandardMaterial({
        color: m.coinColor, metalness: 0.9, roughness: 0.2,
        emissive: m.coinColor, emissiveIntensity: 0.7,
      }),
      coinGlow: new THREE.SpriteMaterial({ map: this.glowTex, color: m.coinColor, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
  }

  _buildCoinMesh() {
    // moneta: disco ruotato (asse X) — instanced per performance
    const geo = new THREE.CylinderGeometry(0.5, 0.5, 0.14, 14);
    geo.rotateX(Math.PI / 2); // asse -> Z (la moneta guarda il giocatore)
    this.coinMesh = new THREE.InstancedMesh(geo, this._initMats().coin, COIN_CAP);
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
    // cartello avviso prima della fila
    const warnS = s - 14;
    const fw = this.track.sample(warnS, this.track._out);
    const sign = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.4, 0.15), mats.sign);
    board.position.y = 2.6;
    sign.add(board);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.6, 6), mats.wagonDark);
    post.position.y = 1.3;
    sign.add(post);
    // simbolo: dipende dal tipo
    const symCol = type === 'beam' ? 0xff3838 : type === 'wagon' ? 0x222244 : 0x22aa44;
    const sym = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial({ color: symCol }));
    sym.position.set(0, 2.6, 0.12);
    sign.add(sym);
    sign.position.copy(fw.pos);
    const m4 = new THREE.Matrix4().lookAt(new THREE.Vector3(), fw.tan.clone().negate(), fw.up);
    sign.quaternion.setFromRotationMatrix(m4);
    g.add(sign);

    this.scene.add(g);
    this._lastGroup = g;
  }

  _obstacleMesh(type) {
    const mats = this._mats;
    const g = new THREE.Group();
    if (type === 'barrier') {
      // barriera bassa: bracciolo a strisce giallo/nero
      const arm = new THREE.Mesh(new THREE.BoxGeometry(LANE_WIDTH * 0.85, 0.5, 0.3), mats.barrier);
      arm.position.y = 0.85;
      g.add(arm);
      for (let i = 0; i < 4; i++) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.52, 0.32), mats.barrierStripe);
        st.position.set(-LANE_WIDTH * 0.32 + i * 0.42, 0.85, 0);
        g.add(st);
      }
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.1, 6), mats.wagonDark);
        post.position.set(sx * LANE_WIDTH * 0.42, 0.55, 0);
        g.add(post);
      }
    } else if (type === 'beam') {
      // trave alta: barra orizzontale con supporti (passa abbassandoti)
      const bar = new THREE.Mesh(new THREE.BoxGeometry(LANE_WIDTH * 0.9, 0.55, 0.4), mats.beam);
      bar.position.y = 2.35;
      g.add(bar);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(LANE_WIDTH * 0.9, 0.18, 0.42), mats.barrierStripe);
      stripe.position.y = 2.35;
      g.add(stripe);
      for (const sx of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.6, 6), mats.wagonDark);
        post.position.set(sx * LANE_WIDTH * 0.45, 1.3, 0);
        g.add(post);
      }
    } else if (type === 'wagon') {
      // vagone chiuso: carrello + box (alto, devi cambiare corsia)
      const car = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.5, 1.8), mats.wagon);
      car.position.y = 1.35;
      g.add(car);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.25, 2.0), mats.wagonDark);
      roof.position.y = 2.15;
      g.add(roof);
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 0.1), new THREE.MeshBasicMaterial({ color: 0x9adfff }));
      win.position.set(0, 1.6, 0.92);
      g.add(win);
      for (const sx of [-1, 1]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 8), mats.wagonDark);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(sx * 0.7, 0.3, 0.6);
        g.add(wheel);
        const wheel2 = wheel.clone(); wheel2.position.z = -0.6; g.add(wheel2);
      }
    }
    return g;
  }

  _genGap(s) {
    const len = 5 + Math.random() * 2.5;
    this.gaps.push({ s0: s, s1: s + len });
    // segnaletica: barretti ai bordi del buco
    for (const edge of [s - 1, s + len + 1]) {
      const f = this.track.sample(edge, this.track._out);
      const g = new THREE.Group();
      const bar = new THREE.Mesh(new THREE.BoxGeometry(LANE_WIDTH * 2 + 1, 0.35, 0.3), this._mats.beam);
      bar.position.y = 1.0;
      g.add(bar);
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
        r.group.traverse(o => { o.geometry?.dispose?.(); });
        this.rows.splice(i, 1);
      }
    }
    // buchi vecchi
    for (let i = this.gaps.length - 1; i >= 0; i--) {
      if (this.gaps[i].s1 < playerS - KILL_BEHIND) this.gaps.splice(i, 1);
    }
  }

  reset() {
    for (const r of this.rows) { this.scene.remove(r.group); r.group.traverse(o => o.geometry?.dispose?.()); }
    this.rows = [];
    this.gaps = [];
    this.coins = [];
    this.nextRowS = 45;
    this.nextCoinS = 30;
    this.coinMesh.count = 0;
  }
}

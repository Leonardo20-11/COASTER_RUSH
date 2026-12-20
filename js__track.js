// ============================================================
// Tracciato: percorso 3D infinito generato proceduralmente.
// Il binario segue curve (varying heading) e saliscendi (pendenza).
// I chunk geometrici vengono riciclati: ~800m sempre pronti.
// ============================================================
import * as THREE from 'three';
import { LANE_WIDTH, TRACK_HALF_WIDTH } from './js__config.js';

const CHUNK_LEN = 100;          // lunghezza di un chunk (m)
const STEP = 2;                 // campionamento trasversale (m)
const RAIL_OFF = TRACK_HALF_WIDTH - 0.35;  // offset rotaie dal centro
const RAIL_W = 0.32, RAIL_H = 0.24;
const VISIBLE_AHEAD = 8;        // chunk visibili davanti
const RECYCLE_BEHIND = 2;       // chunk da eliminare dietro

// profilo di una traversa: 4 punti (lati) per una scatola
// rails: rettangolo piccolo | ties: rettangolo largo | glow: striscia
function profileBox(lc, w, v0, h) {
  const hl = w / 2;
  return [
    [-hl + lc, v0], [hl + lc, v0], [hl + lc, v0 + h], [-hl + lc, v0 + h],
  ];
}


// ------------------------------------------------------------
// Costruttore di geometria "flat shaded" con colori per vertice.
// Le facce vengono orientate automaticamente verso l'esterno.
// ------------------------------------------------------------
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3(), _c = new THREE.Vector3();
class GeoBuilder {
  constructor() { this.pos = []; this.nor = []; this.col = []; }

  _tri(p0, p1, p2, ref, color) {
    _a.subVectors(p1, p0); _b.subVectors(p2, p0); _n.crossVectors(_a, _b);
    if (_n.lengthSq() < 1e-12) return;
    _n.normalize();
    _c.copy(p0).add(p1).add(p2).multiplyScalar(1 / 3).sub(ref);
    let q1 = p1, q2 = p2;
    if (_n.dot(_c) < 0) { q1 = p2; q2 = p1; _n.negate(); }
    for (const p of [p0, q1, q2]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(_n.x, _n.y, _n.z);
      this.col.push(color.r, color.g, color.b);
    }
  }

  // prisma tra due sezioni (array di Vector3 con lo stesso numero di punti)
  extrude(A, B, color, caps = true) {
    const ref = new THREE.Vector3();
    for (const p of A) ref.add(p);
    for (const p of B) ref.add(p);
    ref.multiplyScalar(1 / (A.length + B.length));
    const n = A.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this._tri(A[i], A[j], B[j], ref, color);
      this._tri(A[i], B[j], B[i], ref, color);
    }
    if (caps) {
      for (let i = 1; i < n - 1; i++) {
        this._tri(A[0], A[i], A[i + 1], ref, color);
        this._tri(B[0], B[i], B[i + 1], ref, color);
      }
    }
  }

  // trave tra due punti del mondo con sezione poly (coordinate nel piano ortogonale)
  beam(p0, p1, poly, color) {
    const dir = new THREE.Vector3().subVectors(p1, p0).normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(dir);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0).cross(dir);
    side.normalize();
    const up = new THREE.Vector3().crossVectors(dir, side).normalize();
    const mk = (P) => poly.map(([x, y]) => P.clone().addScaledVector(side, x).addScaledVector(up, y));
    this.extrude(mk(p0), mk(p1), color);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

export class Track {
  constructor(scene, mapCfg, isGapFn) {
    this.scene = scene;
    this.map = mapCfg;
    this.isGapFn = isGapFn || (() => false);
    this.segs = [];
    this.chunks = [];
    this.nextChunkS = 0;
    this._out = {
      pos: new THREE.Vector3(),
      tan: new THREE.Vector3(),
      right: new THREE.Vector3(),
      up: new THREE.Vector3(),
      bank: 0,
    };
    this._v = new THREE.Vector3();
    this._initMaterials();
  }

  _initMaterials() {
    const m = this.map;
    const themed = m.theme !== 'alpine';
    this.matWood = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.0 });
    this.matMetal = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.36, metalness: 0.7,
      emissive: themed ? m.railColor : 0x000000, emissiveIntensity: themed ? 0.35 : 0,
    });
  }

  // ---------- generazione dei segmenti del percorso ----------
  _genSegment(s0, heading0, y0, difficulty) {
    const len = 36 + Math.random() * 34;
    // curvatura: random, con tendenza a raddrizzare se ci si allontana troppo
    let omega = (Math.random() * 2 - 1) * (0.004 + difficulty * 0.009);
    // pendenza: dolci saliscendi, limitata
    let slope = (Math.random() * 2 - 1) * 0.055;
    // calcola fine per eventuale correzione laterale
    const probe = this._probeEnd(s0, len, heading0, omega, slope, y0);
    if (Math.abs(probe.x) > 22) {
      const pull = THREE.MathUtils.clamp(-probe.x * 0.004, -0.02, 0.02);
      omega = THREE.MathUtils.clamp(omega + pull, -0.02, 0.02);
    }
    if (Math.abs(probe.y) > 14) slope *= -0.4;
    return { s0, len, h0: heading0, omega, slope, y0 };
  }

  _probeEnd(s0, len, h0, omega, slope, y0) {
    const h1 = h0 + omega * len;
    const ex = Math.abs(omega) > 1e-5
      ? (Math.cos(h0) - Math.cos(h1)) / omega
      : Math.sin(h0) * len;
    const ez = Math.abs(omega) > 1e-5
      ? (Math.sin(h1) - Math.sin(h0)) / omega
      : Math.cos(h0) * len;
    const end = this.segs.length ? this.segs[this.segs.length - 1] : null;
    const sx = end ? end.x1 : 0, sz = end ? end.z1 : 0;
    return { x: sx + ex, y: y0 + slope * len, z: sz + ez };
  }

  ensure(s) {
    // genera segmenti fino a s + margine
    const target = s + 1500;
    while (true) {
      const last = this.segs[this.segs.length - 1];
      const sEnd = last ? last.s0 + last.len : 0;
      if (sEnd >= target) break;
      const difficulty = Math.min(1, s / 2500);
      const seg = this._genSegment(sEnd, last ? last.h1 : 0, last ? last.y1 : 0, difficulty);
      // posizione iniziale assoluta del segmento
      seg.x0 = last ? last.x1 : 0;
      seg.z0 = last ? last.z1 : 0;
      seg.y0 = last ? last.y1 : 0;
      // calcola estremi
      seg.h1 = seg.h0 + seg.omega * seg.len;
      seg.x1 = seg.x0 + (Math.abs(seg.omega) > 1e-5 ? (Math.cos(seg.h0) - Math.cos(seg.h1)) / seg.omega : Math.sin(seg.h0) * seg.len);
      seg.z1 = seg.z0 + (Math.abs(seg.omega) > 1e-5 ? (Math.sin(seg.h1) - Math.sin(seg.h0)) / seg.omega : Math.cos(seg.h0) * seg.len);
      seg.y1 = seg.y0 + seg.slope * seg.len;
      this.segs.push(seg);
    }
  }

  // ---------- campionamento posizione a distanza s ----------
  sample(s, out) {
    this.ensure(s);
    // binary search
    let lo = 0, hi = this.segs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.segs[mid].s0 <= s) lo = mid; else hi = mid - 1;
    }
    const seg = this.segs[lo];
    const u = THREE.MathUtils.clamp(s - seg.s0, 0, seg.len);
    const h = seg.h0 + seg.omega * u;
    // posizione locale nel segmento
    let dx, dz;
    if (Math.abs(seg.omega) > 1e-5) {
      dx = (Math.cos(seg.h0) - Math.cos(h)) / seg.omega;
      dz = (Math.sin(h) - Math.sin(seg.h0)) / seg.omega;
    } else {
      dx = Math.sin(seg.h0) * u;
      dz = Math.cos(seg.h0) * u;
    }
    out.pos.set(seg.x0 + dx, seg.y0 + seg.slope * u, seg.z0 + dz);
    // tangente
    out.tan.set(Math.sin(h), seg.slope, Math.cos(h)).normalize();
    // base frame
    out.up.set(0, 1, 0);
    out.right.crossVectors(out.up, out.tan).normalize(); // destra = up x tan
    // banchina: rotazione laterale proporzionale alla curvatura
    const speedFactor = 1; // il gioco scala con la velocità
    out.bank = THREE.MathUtils.clamp(Math.atan(seg.omega * 900 * speedFactor), -0.5, 0.5);
    return out;
  }

  // ---------- costruzione chunk geometrici ----------
  buildChunk(s0) {
    const wood = new GeoBuilder();
    const metal = new GeoBuilder();
    const m = this.map;
    const tmp = {};
    const stationAt = (s) => {
      const f = this.sample(s, this._out);
      return { p: f.pos.clone(), r: f.right.clone(), u: f.up.clone(), t: f.tan.clone() };
    };
    const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
    const woodBase = new THREE.Color(m.tieColor);
    if (m.theme === 'alpine') woodBase.setHex(0x8d6c47);
    const steel = new THREE.Color(m.theme === 'alpine' ? 0xb4bcc0 : m.railColor);
    const hand = new THREE.Color(m.theme === 'alpine' ? 0xc9532f : m.railGlow);
    const dark = new THREE.Color(0x373d42);
    const strut = new THREE.Color(0x5a666c);

    // ---- elementi continui (sezioni condivise tra stazioni vicine) ----
    const n = Math.floor(CHUNK_LEN / STEP);
    const st = [];
    for (let i = 0; i <= n; i++) st.push(stationAt(s0 + i * STEP));
    const sect = (S, poly) => poly.map(([x, y]) => S.p.clone().addScaledVector(S.r, x).addScaledVector(S.u, y));
    const circle = (cx, cy, r, k = 8) => {
      const pts = [];
      for (let i = 0; i < k; i++) { const a = (i / k) * Math.PI * 2 + Math.PI / k; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
      return pts;
    };
    const rect = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

    const RAIL_X = TRACK_HALF_WIDTH - 0.25;      // rotaie di corsa
    const HAND_X = TRACK_HALF_WIDTH + 0.22;      // corrimano
    const profiles = [
      // [poly, builder, colore]
      [circle(-RAIL_X, 0.14, 0.13), metal, steel],
      [circle(RAIL_X, 0.14, 0.13), metal, steel],
      [circle(-HAND_X, 1.0, 0.065, 6), metal, hand],
      [circle(HAND_X, 1.0, 0.065, 6), metal, hand],
      [circle(-HAND_X, 0.5, 0.045, 6), metal, hand],
      [circle(HAND_X, 0.5, 0.045, 6), metal, hand],
      [rect(-3.0, -2.6, -0.62, -0.16), wood, dark],
      [rect(-0.2, 0.2, -0.62, -0.16), wood, dark],
      [rect(2.6, 3.0, -0.62, -0.16), wood, dark],
      [rect(-0.8, 0.8, -1.05, -0.62), wood, strut],
    ];
    for (let i = 0; i < st.length - 1; i++) {
      const sMid = s0 + (i + 0.5) * STEP;
      if (this.isGapFn(sMid)) continue;
      for (const [poly, gb, col] of profiles) {
        gb.extrude(sect(st[i], poly), sect(st[i + 1], poly), col);
      }
    }

    // ---- assi del piano (con fessure) + dettagli ----
    const PL = 0.9, PW = 0.76;
    const deckPoly = rect(-TRACK_HALF_WIDTH - 0.3, TRACK_HALF_WIDTH + 0.3, -0.17, -0.02);
    const postPoly = [[-0.05, -0.05], [0.05, -0.05], [0.05, 0.05], [-0.05, 0.05]];
    const count = Math.floor(CHUNK_LEN / PL);
    for (let k = 0; k < count; k++) {
      const sA = s0 + k * PL;
      if (this.isGapFn(sA + PW / 2)) continue;
      const a = stationAt(sA), b = stationAt(sA + PW);
      const h = hash(sA);
      const c = woodBase.clone().multiplyScalar(0.82 + h * 0.36);
      c.offsetHSL((hash(sA + 9) - 0.5) * 0.015, 0, 0);
      wood.extrude(sect(a, deckPoly), sect(b, deckPoly), c);
      // montanti del corrimano ogni 3 assi
      if (k % 3 === 0) {
        const mid = stationAt(sA + PW / 2);
        for (const sx of [-1, 1]) {
          const p0 = mid.p.clone().addScaledVector(mid.r, sx * HAND_X).addScaledVector(mid.u, -0.1);
          const p1 = mid.p.clone().addScaledVector(mid.r, sx * HAND_X).addScaledVector(mid.u, 1.0);
          metal.beam(p0, p1, postPoly, hand);
          // staffa verso la rotaia di corsa
          const p2 = mid.p.clone().addScaledVector(mid.r, sx * RAIL_X).addScaledVector(mid.u, 0.0);
          const p3 = mid.p.clone().addScaledVector(mid.r, sx * RAIL_X).addScaledVector(mid.u, -0.2);
          metal.beam(p2, p3, postPoly, steel);
        }
      }
      // tratteggio corsie
      if (k % 3 === 1) {
        const dash = rect(-0.045, 0.045, -0.025, 0.004);
        const a2 = stationAt(sA), b2 = stationAt(sA + 1.5);
        for (const lx of [-LANE_WIDTH / 2, LANE_WIDTH / 2]) {
          const pa = sect(a2, dash.map(([x, y]) => [x + lx, y]));
          const pb = sect(b2, dash.map(([x, y]) => [x + lx, y]));
          wood.extrude(pa, pb, new THREE.Color(0xe8dfc8).multiplyScalar(0.8), true);
        }
      }
    }

    // ---- tralicci di sostegno ----
    const SUP = 12.5, DEPTH = 52, SPLAY = 8;
    const legPoly = [[-0.17, -0.17], [0.17, -0.17], [0.17, 0.17], [-0.17, 0.17]];
    const braceH = [[-0.08, -0.08], [0.08, -0.08], [0.08, 0.08], [-0.08, 0.08]];
    const capPoly = rect(-0.28, 0.28, -0.2, 0.2);
    for (let j = 0; j < Math.floor(CHUNK_LEN / SUP); j++) {
      const sS = s0 + j * SUP + 3;
      if (this.isGapFn(sS)) continue;
      const S = stationAt(sS);
      const top = (sx) => S.p.clone().addScaledVector(S.r, sx * 3.0).addScaledVector(S.u, -1.1);
      const bottom = (sx) => { const p = top(sx).addScaledVector(S.r, sx * SPLAY); p.y -= DEPTH; return p; };
      const at = (sx, d) => top(sx).lerp(bottom(sx), d / DEPTH);
      for (const sx of [-1, 1]) metal.beam(top(sx), bottom(sx), legPoly, strut);
      // trave di coronamento
      metal.beam(S.p.clone().addScaledVector(S.r, -4.3).addScaledVector(S.u, -1.2),
                 S.p.clone().addScaledVector(S.r, 4.3).addScaledVector(S.u, -1.2), capPoly, dark);
      const levels = [0, 7, 15, 25, 37, 50];
      for (let L = 1; L < levels.length; L++) {
        const d0 = levels[L - 1], d1 = levels[L];
        metal.beam(at(-1, d1), at(1, d1), braceH, strut);
        metal.beam(at(-1, d0), at(1, d1), braceH, strut);
        metal.beam(at(1, d0), at(-1, d1), braceH, strut);
      }
    }

    const group = new THREE.Group();
    const wMesh = new THREE.Mesh(wood.build(), this.matWood);
    wMesh.castShadow = true; wMesh.receiveShadow = true;
    const mMesh = new THREE.Mesh(metal.build(), this.matMetal);
    mMesh.castShadow = true; mMesh.receiveShadow = true;
    wMesh.frustumCulled = false; mMesh.frustumCulled = false;
    group.add(wMesh, mMesh);

    group.userData.s0 = s0;
    this.scene.add(group);
    this.chunks.push(group);
    this.nextChunkS += CHUNK_LEN;
    return group;
  }

  update(playerS) {
    // costruisci chunk davanti
    while (this.nextChunkS < playerS + VISIBLE_AHEAD * CHUNK_LEN) {
      this.buildChunk(this.nextChunkS);
    }
    // ricicla dietro
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i];
      if (c.userData.s0 + CHUNK_LEN < playerS - RECYCLE_BEHIND * CHUNK_LEN) {
        this.scene.remove(c);
        c.traverse(o => { if (o.geometry) o.geometry.dispose(); });
        this.chunks.splice(i, 1);
      }
    }
  }

  // posizione del centro corsia laterale: laneIndex -1..1
  laneOffset(laneIndex) { return laneIndex * LANE_WIDTH; }
}

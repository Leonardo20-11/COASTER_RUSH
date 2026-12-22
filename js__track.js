// ============================================================
// Tracciato: percorso 3D infinito generato proceduralmente.
// Il binario segue curve (varying heading) e saliscendi (pendenza).
// I chunk geometrici vengono riciclati: ~800m sempre pronti.
// ============================================================
import * as THREE from 'three';
import { steelMaps } from './js__textures.js?v=6';

const CHUNK_LEN = 100;          // lunghezza di un chunk (m)
const STEP = 2;                 // campionamento trasversale (m)
const RAIL_W = 0.26;            // larghezza del singolo rail da grind (m)
const RAIL_H = 0.12;            // altezza della sezione del rail (m)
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
  constructor() { this.pos = []; this.nor = []; this.col = []; this.uv = []; }

  _tri(p0, p1, p2, ref, color, uv0, uv1, uv2) {
    _a.subVectors(p1, p0); _b.subVectors(p2, p0); _n.crossVectors(_a, _b);
    if (_n.lengthSq() < 1e-12) return;
    _n.normalize();
    _c.copy(p0).add(p1).add(p2).multiplyScalar(1 / 3).sub(ref);
    let q1 = p1, q2 = p2, w1 = uv1, w2 = uv2;
    if (_n.dot(_c) < 0) { q1 = p2; q2 = p1; w1 = uv2; w2 = uv1; _n.negate(); }
    const P = [p0, q1, q2], U = [uv0, w1, w2];
    for (let i = 0; i < 3; i++) {
      const p = P[i];
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(_n.x, _n.y, _n.z);
      this.col.push(color.r, color.g, color.b);
      this.uv.push(U[i][0], U[i][1]);
    }
  }

  // prisma tra due sezioni (array di Vector3 con lo stesso numero di punti)
  // u0/u1: coordinata "tile" lungo l'estrusione (1 tile = 4m di binario)
  extrude(A, B, color, caps = true, u0 = 0, u1 = 1) {
    const ref = new THREE.Vector3();
    for (const p of A) ref.add(p);
    for (const p of B) ref.add(p);
    ref.multiplyScalar(1 / (A.length + B.length));
    const n = A.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const vi = (i / n) * 2.0, vj = (j / n) * 2.0;
      this._tri(A[i], A[j], B[j], ref, color, [u0, vi], [u0, vj], [u1, vj]);
      this._tri(A[i], B[j], B[i], ref, color, [u0, vi], [u1, vj], [u1, vi]);
    }
    if (caps) {
      for (let i = 1; i < n - 1; i++) {
        this._tri(A[0], A[i], A[i + 1], ref, color, [0, 0], [1, 0], [0.5, 1]);
        this._tri(B[0], B[i], B[i + 1], ref, color, [0, 0], [0.5, 1], [1, 0]);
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
    this.extrude(mk(p0), mk(p1), color, true, 0, p0.distanceTo(p1) / 4);
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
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
    this.foamSpots = [];   // posizioni dei pilastri per la schiuma dell'oceano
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
    this._buildRailPlan();
    // materiali per i segnalini di inizio/fine rail (rossi = fine, verdi = guida)
    this._tipRed = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    this._tipGreen = new THREE.MeshBasicMaterial({ color: 0x35ff9a });
    this._tipDark = new THREE.MeshStandardMaterial({ color: 0x2b343a, roughness: 0.5, metalness: 0.8 });
  }

  // ---------- piano dei rail: segmenti singolo / multiplo / rail che termina ----------
  // offsets: -3 = fianco destro (schermo), 0 = centro, +3 = fianco sinistro.
  // (il profilo x e' mappato su frame.right = sinistra-schermo)
  _buildRailPlan() {
    // PRNG deterministico: stesso percorso a ogni partita
    let seed = 987654321;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
    this.railBlocks = [];
    let s = 40; // primo segmento dopo l'area di partenza
    const END = 6000;
    while (s < END) {
      const roll = rnd();
      if (roll < 0.42) {
        // ---- rail singolo ----
        const len = 120 + rnd() * 60;
        this.railBlocks.push({ s0: s, s1: s + len, offs: [0] });
        s += len;
      } else if (roll < 0.78) {
        // ---- tre rail paralleli (l'hazard si schiva saltando di rail) ----
        const len = 110 + rnd() * 50;
        this.railBlocks.push({ s0: s, s1: s + len, offs: [-3, 0, 3] });
        s += len;
      } else {
        // ---- rail che termina: triplo poi il centro finisce, restano i lati ----
        const len1 = 55 + rnd() * 25, len2 = 55 + rnd() * 25;
        this.railBlocks.push({ s0: s, s1: s + len1, offs: [-3, 0, 3] });
        this.railBlocks.push({ s0: s + len1, s1: s + len1 + len2, offs: [-3, 3] });
        s += len1 + len2;
      }
    }
  }

  // rail attivi a una data s: array di offset [-3,0,3]
  railsAt(s) {
    for (const b of this.railBlocks) {
      if (s >= b.s0 && s < b.s1) return b.offs;
    }
    return [0];
  }

  // segnalino di testa/tronco coda per un rail che inizia o finisce
  _railTip(S, off, ended) {
    const g = new THREE.Group();
    const mat = ended ? this._tipRed : this._tipGreen;
    // tappi luminosi ai bordi del rail
    for (const sx of [-0.14, 0.14]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), mat);
      lamp.position.set(sx, -0.02, 0);
      g.add(lamp);
    }
    // coprisbarra scura all'estremita'
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.3), this._tipDark);
    cap.position.set(0, -0.06, 0);
    g.add(cap);
    // orienta come il rail
    const m4 = new THREE.Matrix4().lookAt(new THREE.Vector3(), S.t.clone().negate(), S.u);
    g.quaternion.setFromRotationMatrix(m4);
    g.position.copy(S.p).addScaledVector(S.r, off);
    return g;
  }

  _initMaterials() {
    const steel = steelMaps(512);
    this.matMetal = new THREE.MeshStandardMaterial({
      vertexColors: true, map: steel.map,
      normalMap: steel.normalMap, roughnessMap: steel.roughnessMap,
      metalness: 0.92, roughness: 0.45,
      envMapIntensity: 1.35,
    });
    // strisce energetiche: materiale base non illuminato = sempre luminoso
    this.matGlow = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false,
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
    const metal = new GeoBuilder();
    const glow = new GeoBuilder();
    const m = this.map;
    const stationAt = (s) => {
      const f = this.sample(s, this._out);
      return { p: f.pos.clone(), r: f.right.clone(), u: f.up.clone(), t: f.tan.clone() };
    };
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

    // ---- trave tubolari magnetiche: ottagono spesso, banchina y=0 ----
    // Supporta rail multipli paralleli (offset +-3m) e rail che terminano.
    const R_TUBE = 0.22, CY = -0.20;
    const railBody = [];
    for (let k = 0; k < 8; k++) {
      const a = (67.5 - k * 45) * Math.PI / 180; // spireghe orarie: spiana in alto
      railBody.push([Math.cos(a) * R_TUBE, CY + Math.sin(a) * R_TUBE]);
    }
    const glowStrip = rect(-0.05, 0.05, -0.012, 0.006);
    const underGlow = rect(-0.03, 0.03, -0.44, -0.425);
    // condotti plasma incassati sulle facce laterali del tubo
    const plasmaL = rect(-0.212, -0.202, -0.27, -0.155);
    const plasmaR = rect(0.202, 0.212, -0.27, -0.155);
    const railDark = new THREE.Color(0x2b343a);
    const railGlow = new THREE.Color(m.railColor);

    // offset dei rail attivi in questo chunk (da railBlocks)
    const offs = new Set();
    for (const b of this.railBlocks) {
      if (b.s1 > s0 && b.s0 < s0 + CHUNK_LEN) for (const o of b.offs) offs.add(o);
    }
    const railActiveAt = (s, o) => this.railsAt(s).includes(o);
    const shift = (poly, o) => poly.map(p => [p[0] + o, p[1]]);

    for (const off of [...offs].sort((a, b) => a - b)) {
      const body = shift(railBody, off);
      const gStrip = shift(glowStrip, off);
      const uGlow = shift(underGlow, off);
      const pL = shift(plasmaL, off);
      const pR = shift(plasmaR, off);
      // Il rail si interrompe sui buchi E sulle code di segmento: si salta/si cambia rail.
      for (let i = 0; i < st.length - 1; i++) {
        const sMid = s0 + (i + 0.5) * STEP;
        if (this.isGapFn(sMid) || !railActiveAt(sMid, off)) continue;
        const a = st[i], b = st[i + 1];
        const u0 = (s0 + i * STEP) / 4, u1 = u0 + STEP / 4; // 1 tile UV = 4m
        metal.extrude(sect(a, body), sect(b, body), railDark, false, u0, u1);
        glow.extrude(sect(a, gStrip), sect(b, gStrip), railGlow, false, u0, u1);
        glow.extrude(sect(a, uGlow), sect(b, uGlow), railGlow, false, u0, u1);
        glow.extrude(sect(a, pL), sect(b, pL), railGlow, false, u0, u1);
        glow.extrude(sect(a, pR), sect(b, pR), railGlow, false, u0, u1);
      }
      // tiranti diagonali per i rail laterali (fin verso il rail centrale)
      if (off !== 0) {
        const fin = [[off - 0.07, -0.12], [off + 0.07, -0.12],
                     [off * 0.5 - 0.06, -1.5], [off * 0.5 + 0.06, -1.5]];
        for (let j = 0; j < Math.floor(CHUNK_LEN / 17); j++) {
          const ss = s0 + j * 17 + 6;
          if (this.isGapFn(ss) || !railActiveAt(ss, off)) continue;
          const a = stationAt(ss), b = stationAt(ss + 0.5);
          metal.extrude(sect(a, fin), sect(b, fin), strut, false, ss / 4, (ss + 0.5) / 4);
        }
      }
      // giunti di saldatura ogni 6m: collare ingrandito di ~14% attorno al tubo
      const collar = railBody.map(p => [p[0] * 1.14, CY + (p[1] - CY) * 1.14]);
      for (let j = 0; j < Math.floor(CHUNK_LEN / 6); j++) {
        const ss = s0 + j * 6 + 3;
        if (this.isGapFn(ss) || !railActiveAt(ss, off)) continue;
        const a = stationAt(ss), b = stationAt(ss + 0.24);
        metal.extrude(sect(a, shift(collar, off)), sect(b, shift(collar, off)), strut, false, ss / 4, (ss + 0.24) / 4);
      }
    }

    // Fascette di aggancio sotto il rail centrale (ogni ~2.4m).
    const CLAMP = rect(-0.34, 0.34, -0.56, -0.47);
    const clampMat = new THREE.Color(m.theme === 'alpine' || m.theme === 'isles' ? 0x4c5a52 : m.tieColor);
    for (let k = 0; k < Math.floor(CHUNK_LEN / 2.4); k++) {
      const ss = s0 + k * 2.4 + 0.6;
      if (this.isGapFn(ss)) continue;
      const a = stationAt(ss), b = stationAt(ss + 0.5);
      metal.extrude(sect(a, CLAMP), sect(b, CLAMP), clampMat, false, ss / 4, (ss + 0.5) / 4);
    }

    // ---- pilastri di supporto: traliccio singolo al centro del rail ----
    const SUP = 17, DEPTH = 48; // >40m: i pali toccano il fondale sotto l'oceano
    const colPoly = [[-0.3, -0.3], [0.3, -0.3], [0.3, 0.3], [-0.3, 0.3]];
    const bracePoly = [[-0.1, -0.1], [0.1, -0.1], [0.1, 0.1], [-0.1, 0.1]];
    const armPoly = rect(-1.15, 1.15, -0.14, 0.14);
    for (let j = 0; j < Math.floor(CHUNK_LEN / SUP); j++) {
      const ss = s0 + j * SUP + 3;
      if (this.isGapFn(ss)) continue;
      const S = stationAt(ss);
      // spot di schiuma per l'oceano (pilastro che incontra l'acqua)
      this.foamSpots.push({ s: ss, x: S.p.x, z: S.p.z, r: 1.8, w: 0.9 });
      const top = S.p.clone().addScaledVector(S.u, -0.5);
      const bottom = top.clone(); bottom.y -= DEPTH;
      // traversa sotto il rail
      metal.beam(top.clone().addScaledVector(S.u, -0.18), top.clone().addScaledVector(S.u, -0.5), armPoly, strut);
      // colonna centrale rastremata verso il basso
      const mid = top.clone().lerp(bottom, 0.55);
      metal.beam(top, mid, colPoly, strut);
      metal.beam(mid, bottom, [[-0.2, -0.2], [0.2, -0.2], [0.2, 0.2], [-0.2, 0.2]], strut);
      // diagonali di irrigidimento
      const bl = bottom.clone().addScaledVector(S.r, -1.6);
      const br = bottom.clone().addScaledVector(S.r, 1.6);
      metal.beam(top.clone().addScaledVector(S.r, -0.4), bl, bracePoly, strut);
      metal.beam(top.clone().addScaledVector(S.r, 0.4), br, bracePoly, strut);
      metal.beam(bl, br, bracePoly, dark);
      // morsetto luminoso che stringe il rail
      const clampA = S.p.clone().addScaledVector(S.u, -0.14);
      const clampB = S.p.clone().addScaledVector(S.u, -0.62);
      metal.beam(clampA, clampB, colPoly, hand);
    }

    const group = new THREE.Group();
    // segnalini di inizio/fine rail ai confini di segmento (rosso=fine, verde=guida)
    const bounds = new Set();
    for (const b of this.railBlocks) {
      if (b.s1 <= s0 || b.s0 >= s0 + CHUNK_LEN) continue;
      if (b.s0 > s0 + 0.01 && b.s0 < s0 + CHUNK_LEN) bounds.add(b.s0);
      if (b.s1 > s0 + 0.01 && b.s1 < s0 + CHUNK_LEN) bounds.add(b.s1);
    }
    for (const sb of bounds) {
      const before = this.railsAt(sb - 0.05), after = this.railsAt(sb + 0.05);
      const S = stationAt(sb);
      for (const o of before) if (!after.includes(o)) group.add(this._railTip(S, o, true));
      for (const o of after) if (!before.includes(o)) group.add(this._railTip(S, o, false));
    }
    if (metal.pos.length) {
      const mMesh = new THREE.Mesh(metal.build(), this.matMetal);
      mMesh.castShadow = true; mMesh.receiveShadow = true;
      mMesh.frustumCulled = false;
      group.add(mMesh);
    }
    if (glow.pos.length) {
      const gMesh = new THREE.Mesh(glow.build(), this.matGlow);
      gMesh.frustumCulled = false;
      group.add(gMesh);
    }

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
    // potato gli spot di schiuma vecchi
    if (this.foamSpots.length > 400) {
      this.foamSpots = this.foamSpots.filter(p => p.s > playerS - 200);
    }
  }

  // offset laterale del lean: leanIndex -1..1 -> -LEAN_MAX..+LEAN_MAX
  laneOffset(leanIndex) { return leanIndex * 0.55; }
}

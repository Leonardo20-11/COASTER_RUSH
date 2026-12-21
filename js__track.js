// ============================================================
// Tracciato: percorso 3D infinito generato proceduralmente.
// Il binario segue curve (varying heading) e saliscendi (pendenza).
// I chunk geometrici vengono riciclati: ~800m sempre pronti.
// ============================================================
import * as THREE from 'three';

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
    this.matMetal = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.32, metalness: 0.82,
      envMapIntensity: 1.1,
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

    // ---- un unico rail metallico stretto, sospeso a mezz'aria ----
    // Sezione esagonale: piano di grind piatto in cima (y=0), corpo in acciaio sotto.
    const hw = RAIL_W / 2;
    const railBody = [
      [-hw, 0], [hw, 0], [hw, -0.035], [hw * 0.72, -RAIL_H], [-hw * 0.72, -RAIL_H], [-hw, -0.035],
    ];
    const glowStrip = rect(-0.05, 0.05, 0, 0.022);
    const underGlow = rect(-0.03, 0.03, -0.045, -0.028);
    const railSteel = new THREE.Color(m.theme === 'neon' || m.theme === 'space' ? m.railColor : 0x9fb2b8);
    const railDark = new THREE.Color(0x2b343a);
    const railGlow = new THREE.Color(m.railColor);
    const railInner = new THREE.Color(m.railGlow || m.railColor).multiplyScalar(0.8);
    // Il rail si interrompe sui buchi: il giocatore deve saltare.
    for (let i = 0; i < st.length - 1; i++) {
      const sMid = s0 + (i + 0.5) * STEP;
      if (this.isGapFn(sMid)) continue;
      const a = st[i], b = st[i + 1];
      metal.extrude(sect(a, railBody), sect(b, railBody), railDark, false);
      // anima esterna in acciaio lucido (due fasce laterali sottili)
      metal.extrude(sect(a, [[-hw, -0.035], [-hw * 0.86, -0.035], [-hw * 0.86, -RAIL_H + 0.02], [-hw, -0.035]]),
        sect(b, [[-hw, -0.035], [-hw * 0.86, -0.035], [-hw * 0.86, -RAIL_H + 0.02], [-hw, -0.035]]), railSteel, false);
      metal.extrude(sect(a, [[hw * 0.86, -0.035], [hw, -0.035], [hw, -RAIL_H + 0.02], [hw * 0.86, -RAIL_H + 0.02]]),
        sect(b, [[hw * 0.86, -0.035], [hw, -0.035], [hw, -RAIL_H + 0.02], [hw * 0.86, -RAIL_H + 0.02]]), railSteel, false);
      metal.extrude(sect(a, [[-hw * 0.86, -RAIL_H + 0.02], [hw * 0.86, -RAIL_H + 0.02], [hw * 0.86, -RAIL_H], [-hw * 0.86, -RAIL_H]]),
        sect(b, [[-hw * 0.86, -RAIL_H + 0.02], [hw * 0.86, -RAIL_H + 0.02], [hw * 0.86, -RAIL_H], [-hw * 0.86, -RAIL_H]]), railInner, false);
      // striscia luminosa centrale sulla superficie di grind
      glow.extrude(sect(a, glowStrip), sect(b, glowStrip), railGlow, false);
      // alone luminoso sotto il rail (rilegatura magnetica)
      glow.extrude(sect(a, underGlow), sect(b, underGlow), railGlow, false);
    }

    // Fascette di aggancio strette sotto il rail (ogni ~2.4m).
    const CLAMP = rect(-0.34, 0.34, -0.30, -0.13);
    const clampMat = new THREE.Color(m.theme === 'alpine' || m.theme === 'isles' ? 0x4c5a52 : m.tieColor);
    for (let k = 0; k < Math.floor(CHUNK_LEN / 2.4); k++) {
      const ss = s0 + k * 2.4 + 0.6;
      if (this.isGapFn(ss)) continue;
      const a = stationAt(ss), b = stationAt(ss + 0.5);
      metal.extrude(sect(a, CLAMP), sect(b, CLAMP), clampMat, false);
    }

    // ---- pilastri di supporto: traliccio singolo al centro del rail ----
    const SUP = 17, DEPTH = 42;
    const colPoly = [[-0.3, -0.3], [0.3, -0.3], [0.3, 0.3], [-0.3, 0.3]];
    const bracePoly = [[-0.1, -0.1], [0.1, -0.1], [0.1, 0.1], [-0.1, 0.1]];
    const armPoly = rect(-1.15, 1.15, -0.14, 0.14);
    for (let j = 0; j < Math.floor(CHUNK_LEN / SUP); j++) {
      const ss = s0 + j * SUP + 3;
      if (this.isGapFn(ss)) continue;
      const S = stationAt(ss);
      const top = S.p.clone().addScaledVector(S.u, -0.14);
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
  }

  // offset laterale del lean: leanIndex -1..1 -> -LEAN_MAX..+LEAN_MAX
  laneOffset(leanIndex) { return leanIndex * 0.55; }
}

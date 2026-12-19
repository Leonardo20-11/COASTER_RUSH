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
    this.matRail = new THREE.MeshStandardMaterial({
      color: 0x9aa3a5, metalness: 0.72, roughness: 0.34,
      emissive: 0x080b0c, emissiveIntensity: 0.025,
    });
    this.matTie = new THREE.MeshStandardMaterial({ color: 0x554b3d, metalness: 0.02, roughness: 0.98 });
    this.matGlow = new THREE.MeshStandardMaterial({ color: 0x454b49, roughness: 0.82, metalness: 0.08 });
    this.matGlowSide = new THREE.MeshStandardMaterial({ color: 0x626b6c, roughness: 0.72, metalness: 0.16 });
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
    const stations = [];
    const n = Math.floor(CHUNK_LEN / STEP);
    for (let i = 0; i <= n; i++) {
      const s = s0 + i * STEP;
      const f = this.sample(s, this._out);
      stations.push({
        p: f.pos.clone(),
        r: f.right.clone(),
        u: f.up.clone(),
        t: f.tan.clone(),
      });
    }

    const group = new THREE.Group();
    // geos: rails (chiuse), ties, glow strip
    const railGeo = new THREE.BufferGeometry();
    const tieGeo = new THREE.BufferGeometry();
    const glowGeo = new THREE.BufferGeometry();
    const rPos = [], rIdx = [], tPos = [], tIdx = [], gPos = [], gIdx = [];

    let rV = 0, tV = 0, gV = 0;

    const railProf = profileBox(0, RAIL_W, -RAIL_H, RAIL_H); // usato per entrambi i lati con offset
    const tieProf = profileBox(0, TRACK_HALF_WIDTH * 2 + 0.6, -0.32, 0.16);
    const glowProf = profileBox(0, 0.3, -0.06, 0.1);

    // emette le 4 facce di un profilo (4 vertici) lungo ogni intervallo tra stazioni
    const addStrips = (posArr, idxArr, profFn) => {
      for (let i = 0; i < stations.length - 1; i++) {
        const sMid = s0 + (i + 0.5) * STEP;
        if (this.isGapFn(sMid)) continue; // buco: niente geometria
        const a = stations[i], b = stations[i + 1];
        for (const side of [-1, 1]) {
          const profA = profFn(side);
          const profB = profFn(side);
          const start = posArr.length / 3;
          // prima i 4 vertici della stazione A, poi i 4 della stazione B
          for (let k = 0; k < 4; k++) {
            posArr.push(
              a.p.x + a.r.x * profA[k][0] + a.u.x * profA[k][1],
              a.p.y + a.r.y * profA[k][0] + a.u.y * profA[k][1],
              a.p.z + a.r.z * profA[k][0] + a.u.z * profA[k][1]
            );
          }
          for (let k = 0; k < 4; k++) {
            posArr.push(
              b.p.x + b.r.x * profB[k][0] + b.u.x * profB[k][1],
              b.p.y + b.r.y * profB[k][0] + b.u.y * profB[k][1],
              b.p.z + b.r.z * profB[k][0] + b.u.z * profB[k][1]
            );
          }
          const A = start, B = start + 4;
          for (const [f0, f1] of [[0, 1], [1, 2], [2, 3], [3, 0]]) {
            idxArr.push(A + f0, B + f0, B + f1, A + f0, B + f1, A + f1);
          }
        }
      }
    };

    addStrips(rPos, rIdx,
      (side) => railProf.map(pt => [pt[0] + side * RAIL_OFF, pt[1]]));
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
    railGeo.setIndex(rIdx);
    railGeo.computeVertexNormals();
    const railMesh = new THREE.Mesh(railGeo, this.matRail);
    railMesh.receiveShadow = false;
    group.add(railMesh);

    // traversine: solo ogni 4m
    const tieStations = [];
    for (let i = 0; i <= n; i += 2) {
      const s = s0 + i * STEP;
      const f = this.sample(s, this._out);
      tieStations.push({ p: f.pos.clone(), r: f.right.clone(), u: f.up.clone(), t: f.tan.clone() });
    }
    for (let i = 0; i < tieStations.length - 1; i++) {
      const a = tieStations[i], b = tieStations[i + 1];
      const sMid = s0 + (i * 2 + 1) * STEP;
      if (this.isGapFn(sMid)) continue;
      const start = tPos.length / 3;
      for (const st of [a, b]) {
        for (let k = 0; k < 4; k++) {
          tPos.push(
            st.p.x + st.r.x * tieProf[k][0] + st.u.x * tieProf[k][1],
            st.p.y + st.r.y * tieProf[k][0] + st.u.y * tieProf[k][1],
            st.p.z + st.r.z * tieProf[k][0] + st.u.z * tieProf[k][1]
          );
        }
      }
      const A = start, B = start + 4;
      for (const [f0, f1] of [[0,1],[1,2],[2,3],[3,0]]) {
        tIdx.push(A + f0, B + f0, B + f1, A + f0, B + f1, A + f1);
      }
    }
    tieGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPos, 3));
    tieGeo.setIndex(tIdx);
    tieGeo.computeVertexNormals();
    group.add(new THREE.Mesh(tieGeo, this.matTie));

    // striscia luminosa centrale (un solo lato, centro)
    for (let i = 0; i < stations.length - 1; i++) {
      const sMid = s0 + (i + 0.5) * STEP;
      if (this.isGapFn(sMid)) continue;
      const a = stations[i], b = stations[i + 1];
      const start = gPos.length / 3;
      for (const st of [a, b]) {
        for (let k = 0; k < 4; k++) {
          gPos.push(
            st.p.x + st.r.x * glowProf[k][0] + st.u.x * glowProf[k][1],
            st.p.y + st.r.y * glowProf[k][0] + st.u.y * glowProf[k][1],
            st.p.z + st.r.z * glowProf[k][0] + st.u.z * glowProf[k][1]
          );
        }
      }
      const A = start, B = start + 4;
      for (const [f0, f1] of [[0,1],[1,2],[2,3],[3,0]]) {
        gIdx.push(A + f0, B + f0, B + f1, A + f0, B + f1, A + f1);
      }
    }
    glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPos, 3));
    glowGeo.setIndex(gIdx);
    group.add(new THREE.Mesh(glowGeo, this.matGlow));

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

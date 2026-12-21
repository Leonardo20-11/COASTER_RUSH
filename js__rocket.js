// ============================================================
// Personaggio giocabile: eroe sci-fi da rail-grind.
// Stivali magnetici, jetpack con ugelli luminescenti, occhiali da
// aviatore, bandana-segmenti e antennina: tutto con secondaria
// animata a molla (wind, curve, salti).
// (la classe si chiama ancora Rocket per compatibilita' col codice)
// ============================================================
import * as THREE from 'three';
import { makeGlowTexture } from './js__particles.js?v=2';

// texture di tessuto procedurale (trama/cotone)
function fabricTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 2) {
    for (let x = 0; x < 64; x += 2) {
      const v = 118 + Math.random() * 30 + ((x + y) % 4 === 0 ? 22 : 0);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, y, 2, 2);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

// metallo spazzolato: striature verticali nella roughness
function brushedTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#909090'; g.fillRect(0, 0, 64, 64);
  for (let x = 0; x < 64; x++) {
    const v = 120 + Math.random() * 60;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(x, 0, 1, 64);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// molla smorzata per la secondaria
class Spring {
  constructor(k = 90, d = 11) { this.x = 0; this.v = 0; this.k = k; this.d = d; }
  step(target, dt) {
    const a = (target - this.x) * this.k - this.v * this.d;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

export class Rocket {
  constructor(scene, mapCfg, particles) {
    this.scene = scene;
    this.map = mapCfg;
    this.particles = particles;
    this.group = new THREE.Group();
    this.body = new THREE.Group();   // si inclina/abbassa/gira
    this.group.add(this.body);
    scene.add(this.group);

    this.glowTex = makeGlowTexture();
    this.trailTimer = 0;
    this._springs = {};
    this._build();
  }

  _spr(name, k, d) {
    if (!this._springs[name]) this._springs[name] = new Spring(k, d);
    return this._springs[name];
  }

  _build() {
    const m = this.map;
    const fabTex = fabricTexture();
    const brushTex = brushedTexture();

    // ---- materiali ----
    const fabric = (color, rough = 0.9) => new THREE.MeshStandardMaterial({
      color, roughness: rough, metalness: 0.02, map: fabTex,
    });
    const metal = (color, rough = 0.34) => new THREE.MeshStandardMaterial({
      color, metalness: 0.95, roughness: rough, map: brushTex,
      envMapIntensity: 1.2,
    });
    const darkMetal = metal(0x39424b, 0.48);
    const accentMetal = metal(new THREE.Color(m.rocketAccent).multiplyScalar(0.85).getHex(), 0.4);
    const shirtMat = fabric(m.rocketBody, 0.82);
    const pantsMat = fabric(0x232d36, 0.95);
    const suitTrim = metal(0x9fb0ba, 0.42);
    const gloveMat = fabric(0x1b2229, 0.7);
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xeab98c, roughness: 0.75 });
    const helmetMat = new THREE.MeshStandardMaterial({
      color: m.rocketAccent, metalness: 0.55, roughness: 0.3, map: brushTex,
      emissive: m.rocketAccent, emissiveIntensity: 0.12, envMapIntensity: 1.1,
    });
    const visorMat = new THREE.MeshPhysicalMaterial({
      color: 0x14384a, metalness: 0.4, roughness: 0.08,
      clearcoat: 1, clearcoatRoughness: 0.06,
      emissive: 0x0d2f42, emissiveIntensity: 0.6,
    });
    const lensMat = new THREE.MeshPhysicalMaterial({
      color: 0x9fdcff, metalness: 0.2, roughness: 0.05,
      transparent: true, opacity: 0.55, clearcoat: 1,
      emissive: 0x2fa8d8, emissiveIntensity: 0.9,
    });
    // stivali da grind: tomaia corazzata + suola magnetica
    const bootMat = metal(0x4a545e, 0.36);
    const bootAccent = metal(new THREE.Color(m.rocketAccent).multiplyScalar(0.7).getHex(), 0.4);
    const soleMat = new THREE.MeshStandardMaterial({
      color: 0x0c2830, roughness: 0.25, metalness: 0.6,
      emissive: m.railColor, emissiveIntensity: 2.6,
    });
    const ventMat = new THREE.MeshStandardMaterial({
      color: 0x101820, roughness: 0.4, metalness: 0.5,
      emissive: m.railColor, emissiveIntensity: 1.8,
    });
    const thrusterMat = new THREE.MeshStandardMaterial({
      color: 0x223038, roughness: 0.3, metalness: 0.8,
      emissive: m.railColor, emissiveIntensity: 0,
    });
    const flameMat = new THREE.MeshBasicMaterial({
      color: m.rocketAccent, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });

    const mesh = (geo, mat, x, y, z, parent, cast = true) => {
      const o = new THREE.Mesh(geo, mat);
      o.position.set(x, y, z);
      if (cast) o.castShadow = true;
      parent.add(o);
      return o;
    };

    // ================= GAMBE + STIVALI DA GRIND =================
    this.legL = new THREE.Group(); this.legR = new THREE.Group();
    for (const [leg, sx] of [[this.legL, -0.24], [this.legR, 0.24]]) {
      leg.position.set(sx, 1.02, 0);
      // coscia (tessuto)
      const thigh = mesh(new THREE.CapsuleGeometry(0.16, 0.5, 5, 12), pantsMat, 0, -0.42, 0, leg);
      // ginocchio corazzato
      mesh(new THREE.SphereGeometry(0.17, 14, 10), suitTrim, 0, -0.72, 0.03, leg);
      // stinco corazzato (metallo)
      mesh(new THREE.BoxGeometry(0.2, 0.42, 0.26), bootMat, 0, -0.92, 0.02, leg);
      // caviglia
      mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.16, 10), darkMetal, 0, -1.12, 0, leg);
      // ---- stivale ----
      const boot = new THREE.Group();
      boot.position.set(0, -1.18, 0);
      // tomaia
      mesh(new THREE.BoxGeometry(0.3, 0.2, 0.52), bootMat, 0, 0.02, 0.05, boot);
      // puntale rinforzato
      mesh(new THREE.BoxGeometry(0.28, 0.14, 0.2), bootAccent, 0, -0.02, 0.3, boot);
      // tallone
      mesh(new THREE.BoxGeometry(0.28, 0.12, 0.14), darkMetal, 0, 0.0, -0.22, boot);
      // cinturino
      mesh(new THREE.BoxGeometry(0.32, 0.05, 0.54), darkMetal, 0, 0.13, 0.05, boot);
      // suola magnetica luminosa
      const sole = mesh(new THREE.BoxGeometry(0.3, 0.05, 0.5), soleMat, 0, -0.1, 0.05, boot, false);
      // gemma laterale glow
      mesh(new THREE.BoxGeometry(0.03, 0.1, 0.2), ventMat, sx > 0 ? 0.16 : -0.16, -0.02, 0.05, boot, false);
      leg.add(boot);
      this.body.add(leg);
    }

    // ================= BUSTO =================
    const torso = mesh(new THREE.CapsuleGeometry(0.36, 0.44, 7, 18), shirtMat, 0, 1.58, 0, this.body);
    // pettorina
    mesh(new THREE.BoxGeometry(0.5, 0.36, 0.08), suitTrim, 0, 1.72, 0.35, this.body);
    // fibbie/zaino frontale
    mesh(new THREE.BoxGeometry(0.34, 0.22, 0.06), darkMetal, 0, 1.5, 0.36, this.body);
    // cintura attrezzatura
    mesh(new THREE.BoxGeometry(0.56, 0.14, 0.4), darkMetal, 0, 1.18, 0, this.body);
    for (const sx of [-0.3, 0.3]) mesh(new THREE.BoxGeometry(0.1, 0.16, 0.42), suitTrim, sx, 1.18, 0, this.body);
    // tracolle (spaghetti) sul petto
    for (const sx of [-0.14, 0.14]) mesh(new THREE.BoxGeometry(0.06, 0.5, 0.03), darkMetal, sx, 1.62, 0.38, this.body);

    // ================= JETPACK (zaino oversize) =================
    this.jetpack = new THREE.Group();
    this.jetpack.position.set(0, 1.72, -0.44);
    // corpo principale
    const packBody = mesh(new THREE.BoxGeometry(0.62, 0.72, 0.32), darkMetal, 0, 0, 0, this.jetpack);
    packBody.scale.set(1, 1, 0.9);
    // serbatoio superiore
    const tank = mesh(new THREE.CapsuleGeometry(0.14, 0.3, 5, 12), metal(0x6a7c86, 0.4), 0, 0.48, -0.04, this.jetpack);
    tank.rotation.x = 0.2;
    // pannello frontale
    mesh(new THREE.BoxGeometry(0.5, 0.5, 0.06), suitTrim, 0, -0.02, 0.17, this.jetpack);
    // feritoie di ventilazione luminescenti
    for (let i = 0; i < 3; i++) {
      mesh(new THREE.BoxGeometry(0.4 - i * 0.08, 0.05, 0.03), ventMat, 0, -0.28 + i * 0.09, 0.19, this.jetpack, false);
    }
    // impugnatura
    mesh(new THREE.BoxGeometry(0.34, 0.06, 0.08), darkMetal, 0, 0.42, 0.06, this.jetpack);
    // ugelli (2) con fiamma interna
    this.thrusters = [];
    this.flames = [];
    for (const sx of [-0.2, 0.2]) {
      const noz = mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.2, 12), thrusterMat, sx, -0.44, 0, this.jetpack);
      noz.rotation.x = Math.PI;
      const flame = mesh(new THREE.ConeGeometry(0.09, 0.34, 10), flameMat, sx, -0.66, 0, this.jetpack, false);
      flame.rotation.x = Math.PI;
      this.thrusters.push(noz);
      this.flames.push(flame);
    }
    // tracolle laterali (molle: ruotano con il vento)
    this.strapL = new THREE.Group(); this.strapR = new THREE.Group();
    this.strapL.position.set(-0.3, 0.34, 0.12); this.strapR.position.set(0.3, 0.34, 0.12);
    for (const [st, sx] of [[this.strapL, -1], [this.strapR, 1]]) {
      const s = mesh(new THREE.BoxGeometry(0.07, 0.62, 0.04), darkMetal, sx * 0.12, -0.3, 0.06, st);
      s.rotation.z = sx * 0.12;
      const buckle = mesh(new THREE.BoxGeometry(0.12, 0.1, 0.05), suitTrim, sx * 0.16, -0.02, 0.06, st);
      this.jetpack.add(st);
    }
    this.body.add(this.jetpack);

    // ================= BRACCIA =================
    this.armL = new THREE.Group(); this.armR = new THREE.Group();
    for (const [arm, sx] of [[this.armL, -0.56], [this.armR, 0.56]]) {
      arm.position.set(sx, 1.92, 0);
      mesh(new THREE.SphereGeometry(0.14, 12, 10), suitTrim, 0, -0.02, 0, arm);       // spalla
      mesh(new THREE.CapsuleGeometry(0.115, 0.32, 5, 12), shirtMat, 0, -0.26, 0, arm); // braccio
      mesh(new THREE.SphereGeometry(0.1, 10, 8), suitTrim, 0, -0.5, 0, arm);          // gomito
      mesh(new THREE.CapsuleGeometry(0.1, 0.3, 5, 10), suitTrim, 0, -0.72, 0, arm);
      // polsino
      mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.12, 10), darkMetal, 0, -0.88, 0, arm);
      const glove = mesh(new THREE.SphereGeometry(0.15, 14, 10), gloveMat, 0, -1.02, 0.03, arm);
      glove.scale.set(1, 0.85, 1.15);
      this.body.add(arm);
    }

    // ================= TESTA: casco + occhiali da aviatore =================
    const headG = new THREE.Group();
    headG.position.y = 2.42;
    // collo
    mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.18, 10), skinMat, 0, -0.28, 0, headG);
    // cranio
    mesh(new THREE.SphereGeometry(0.32, 28, 20), skinMat, 0, 0.08, 0, headG);
    // casco
    const helm = mesh(new THREE.SphereGeometry(0.38, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.55), helmetMat, 0, 0.12, -0.02, headG);
    // cresta del casco
    mesh(new THREE.BoxGeometry(0.06, 0.16, 0.4), bootAccent, 0, 0.42, -0.05, headG);
    // mento/gola
    mesh(new THREE.BoxGeometry(0.3, 0.1, 0.2), darkMetal, 0, -0.18, 0.18, headG);
    // ---- occhiali da aviatore ----
    const goggle = new THREE.Group();
    goggle.position.set(0, 0.1, 0.24);
    // fascia
    const strap = mesh(new THREE.TorusGeometry(0.3, 0.035, 8, 20), darkMetal, 0, 0, 0, goggle);
    strap.rotation.x = Math.PI / 2 - 0.15;
    // due lenti
    for (const sx of [-0.13, 0.13]) {
      const lens = mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 18), lensMat, sx, 0, 0.02, goggle, false);
      lens.rotation.x = Math.PI / 2;
      // bordo
      const rim = mesh(new THREE.TorusGeometry(0.115, 0.02, 6, 18), darkMetal, sx, 0, 0.03, goggle);
    }
    // ponte
    mesh(new THREE.BoxGeometry(0.12, 0.04, 0.04), darkMetal, 0, 0, 0.04, goggle);
    headG.add(goggle);
    // ---- antennina con gemma (molla) ----
    this.antenna = new THREE.Group();
    this.antenna.position.set(0.24, 0.4, -0.1);
    mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.4, 6), darkMetal, 0, 0.2, 0, this.antenna);
    const tip = mesh(new THREE.SphereGeometry(0.05, 10, 8), ventMat, 0, 0.42, 0, this.antenna, false);
    this.antennaTip = tip;
    headG.add(this.antenna);
    this.body.add(headG);
    this.head = headG;

    // ================= SCIARPA A SEGMENTI (secondaria) =================
    this.scarf = new THREE.Group();
    this.scarf.position.set(0, 2.08, -0.34);
    this.scarfSegs = [];
    let parent = this.scarf;
    for (let i = 0; i < 3; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, i === 0 ? 0 : -0.02, i === 0 ? 0 : -0.34);
      mesh(new THREE.BoxGeometry(0.15 - i * 0.02, 0.05, 0.38), accentMetal, 0, 0, -0.19, seg);
      parent.add(seg);
      this.scarfSegs.push(seg);
      parent = seg;
    }
    this.body.add(this.scarf);

    // luce di accompagnamento
    this.light = new THREE.PointLight(m.trailColor, 0.9, 14, 1.8);
    this.light.position.set(0, 2.0, 0.6);
    this.body.add(this.light);

    // ombra finta: blob scuro sotto (aiuta a leggere l'altezza)
    const blobTex = this._blobTexture();
    this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 2.2),
      new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: 0.35, depthWrite: false })
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.scene.add(this.blob);
  }

  _blobTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.5)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  // ---------- animazione ----------
  // frame: {pos, tan, right, up, bank} dal track.sample
  // opts: {laneX, laneVel, jumpY, vy, duck, speedNorm, t}
  update(frame, opts, dt) {
    const g = this.group;
    const safeDt = Math.min(dt, 0.05);
    const k = 1 - Math.exp(-16 * safeDt);

    // Position is evaluated in the rail's own moving frame.
    const zAxis = frame.tan.clone().normalize();
    const xAxis = new THREE.Vector3().crossVectors(frame.up, zAxis).normalize();
    const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
    g.position.copy(frame.pos)
      .addScaledVector(xAxis, opts.laneX || 0)
      .addScaledVector(yAxis, opts.jumpY || 0);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));

    // roll per curva (rail bank)
    g.rotateZ(frame.bank * 0.5);

    const airborne = opts.jumpY > 0.1;
    const sn = opts.speedNorm;
    const t = opts.t;

    // ---- orientamento corpo ----
    // rollio laterale nel lean + contro-roll con la curva
    const targetRoll = THREE.MathUtils.clamp(-opts.laneVel * 0.5, -0.65, 0.65) + frame.bank * 0.35;
    this.body.rotation.z += (targetRoll - this.body.rotation.z) * (1 - Math.exp(-10 * safeDt));
    // beccheggio: trollo in avanti, flatten in duck, tuck in aria
    const targetPitch = opts.duck ? 0.62
      : (airborne ? THREE.MathUtils.clamp(-opts.vy * 0.03, -0.4, 0.35) : 0.24);
    this.body.rotation.x += (THREE.MathUtils.clamp(targetPitch, -0.4, 0.65) - this.body.rotation.x) * (1 - Math.exp(-8 * safeDt));
    // CACCIA!: salto = giro di 360° sul asse verticale del corpo.
    // vy va da +JV a -JV: progress 0..1 -> angolo 0..2PI, completato al landing.
    if (airborne) {
      const JV = 11.5;
      const prog = THREE.MathUtils.clamp(0.5 - (opts.vy || 0) / (2 * JV), 0, 1);
      this.body.rotation.y = prog * Math.PI * 2;
    } else {
      this.body.rotation.y *= 1 - Math.min(1, safeDt * 14);
      if (Math.abs(this.body.rotation.y) < 0.01) this.body.rotation.y = 0;
    }
    // spostamento del baricentro (peso) contro il lean
    const targetShiftX = THREE.MathUtils.clamp(-opts.laneVel * 0.06, -0.12, 0.12);
    this.body.position.x += (targetShiftX - this.body.position.x) * k;
    // bobbing verticale
    const ph = t * (9 + sn * 7);
    const bobTarget = airborne ? 0 : Math.abs(Math.sin(ph)) * 0.07;
    this.body.position.y += (bobTarget - this.body.position.y) * k;
    // squash: grip normale / aero-crouch in duck
    const targetSquash = opts.duck ? 0.52 : (airborne ? 1.0 : 0.92);
    this.body.scale.y += (targetSquash - this.body.scale.y) * (1 - Math.exp(-12 * safeDt));

    // ---- gambe: piega dinamica (piu' piegate in curva e in aria) ----
    const turnBend = Math.abs(opts.laneVel) * 0.22;
    const airTuck = airborne ? 0.35 : 0;
    this.legL.rotation.x += ((airborne ? -1.35 : -0.9 + Math.sin(ph) * 0.05) - turnBend - airTuck - this.legL.rotation.x) * k;
    this.legR.rotation.x += ((airborne ? -1.15 : -0.72 - Math.sin(ph) * 0.05) - turnBend * 0.7 - airTuck - this.legR.rotation.x) * k;
    // dondolio gambe in aria (ghost ride)
    if (airborne) {
      this.legL.rotation.x += Math.sin(t * 18) * 0.12 * safeDt * 60 * 0.016;
    }

    // ---- braccia: bilanciere animato ----
    const armWave = Math.sin(t * (7 + sn * 5)) * (0.1 + sn * 0.12);
    const balance = THREE.MathUtils.clamp(opts.laneVel * 0.09, -0.45, 0.45);
    if (opts.duck) {
      // braccia all'indietro in assetto aerodinamico
      this.armL.rotation.x += ((0.85) - this.armL.rotation.x) * k;
      this.armR.rotation.x += ((0.85) - this.armR.rotation.x) * k;
      this.armL.rotation.z += ((-0.5 - balance * 0.5) - this.armL.rotation.z) * k;
      this.armR.rotation.z += ((0.5 - balance * 0.5) - this.armR.rotation.z) * k;
    } else {
      this.armL.rotation.x += ((airborne ? -2.4 : -0.3 + armWave) - this.armL.rotation.x) * k;
      this.armR.rotation.x += ((airborne ? -2.4 : -0.3 - armWave) - this.armR.rotation.x) * k;
      this.armL.rotation.z += ((airborne ? -0.55 : -1.3 - balance) - this.armL.rotation.z) * k;
      this.armR.rotation.z += ((airborne ? 0.55 : 1.3 - balance) - this.armR.rotation.z) * k;
    }

    // ================= SECONDARIA A MOLLA =================
    // vento: più veloce = più aria; salto = colpo di vento
    const wind = 0.25 + sn * 1.1 + (airborne ? 0.8 : 0) + Math.abs(opts.laneVel) * 0.12;
    // ogni segmento in catena con ritardo crescente (range clamped: niente frullati)
    const CL = THREE.MathUtils.clamp;
    this.scarfSegs.forEach((seg, i) => {
      const s = this._spr('scarf' + i, 80 - i * 14, 12 - i);
      const target = CL(-(0.3 + wind * 0.38) * (0.6 + i * 0.4) - opts.laneVel * 0.06 * (i + 1), -1.15, 0.35);
      seg.rotation.x = s.step(target, safeDt);
      seg.rotation.z = this._spr('scarfZ' + i, 70, 12).step(CL(opts.laneVel * 0.08 * (i + 1), -0.5, 0.5), safeDt);
    });
    // tracolle del jetpack: oscillano con la curva e il vento
    this.strapL.rotation.x = this._spr('strapL', 60, 9).step(CL(-opts.laneVel * 0.22 - wind * 0.08, -0.5, 0.5), safeDt);
    this.strapL.rotation.z = this._spr('strapLz', 60, 9).step(CL(-0.12 - sn * 0.15, -0.45, 0.45), safeDt);
    this.strapR.rotation.x = this._spr('strapR', 60, 9).step(CL(opts.laneVel * 0.22 - wind * 0.08, -0.5, 0.5), safeDt);
    this.strapR.rotation.z = this._spr('strapRz', 60, 9).step(CL(0.12 + sn * 0.15, -0.45, 0.45), safeDt);
    // antennina: lag elastico
    this.antenna.rotation.x = this._spr('ant', 90, 9).step(CL(-wind * 0.28 - opts.laneVel * 0.12, -0.55, 0.55), safeDt);
    this.antenna.rotation.z = this._spr('antz', 90, 9).step(CL(-opts.laneVel * 0.25, -0.5, 0.5), safeDt);
    const tipPulse = 1 + sn * 0.5 + (airborne ? 0.7 : 0) + Math.sin(t * 9) * 0.15;
    this.antennaTip.scale.setScalar(tipPulse);

    // ---- ugelli jetpack: si accendono in aria / ad alta velocita' ----
    const thrust = airborne ? 1 : sn * 0.45;
    for (const f of this.flames) {
      const fs = 0.5 + thrust * (1.4 + Math.random() * 0.5);
      f.scale.set(fs * 0.8, fs, fs * 0.8);
      f.visible = thrust > 0.12;
    }
    if (this.thrusters.length) this.thrusters[0].material.emissiveIntensity = thrust * 1.6;
    this.light.intensity = 0.6 + sn * 0.9 + (airborne ? 0.5 : 0);

    // ---- scie particellari ----
    this.trailTimer -= safeDt;
    if (this.trailTimer <= 0) {
      this.trailTimer = 0.016;
      const back = frame.tan.clone().multiplyScalar(-0.9);
      const jitter = 0.25;
      const emit = (ox, oy, oz, color, size, life) => {
        this.particles.spawn(
          g.position.x + back.x + frame.right.x * ox + frame.up.x * oy,
          g.position.y + 0.2 + back.y + frame.up.y * oy,
          g.position.z + back.z + frame.right.z * ox + frame.up.z * oz,
          -frame.tan.x * 6 + (Math.random() - 0.5) * jitter,
          -frame.tan.y * 6 + (Math.random() - 0.5) * jitter + 1,
          -frame.tan.z * 6 + (Math.random() - 0.5) * jitter,
          color, size, life, 0, 2
        );
      };
      // Scintille magnetiche sotto gli scarponi da grind.
      if (!airborne) {
        for (const sx of [-0.26, 0.26]) {
          this.particles.spawn(
            g.position.x + frame.right.x * sx,
            g.position.y + 0.06,
            g.position.z + frame.right.z * sx,
            -frame.tan.x * (4 + sn * 7) + frame.right.x * sx * 1.6 + (Math.random() - 0.5) * 2,
            -frame.tan.y * (4 + sn * 7) + 1.5 + Math.random() * 2,
            -frame.tan.z * (4 + sn * 7) + frame.right.z * sx * 1.6 + (Math.random() - 0.5) * 2,
            Math.random() < 0.5 ? 0x7df9ff : 0xffc46b,
            0.32 + Math.random() * 0.3, 0.22 + Math.random() * 0.2, 9, 2
          );
        }
        emit(0, 0.1, 0, 0xffffff, 0.35 + sn * 0.2, 0.2);
      } else {
        // scarico ugelli in volo
        for (const sx of [-0.2, 0.2]) {
          this.particles.spawn(
            g.position.x + frame.right.x * sx - frame.tan.x * 0.5,
            g.position.y - 0.5 + frame.up.y * -0.5,
            g.position.z + frame.right.z * sx - frame.tan.z * 0.5,
            -frame.tan.x * 9 + (Math.random() - 0.5) * 2,
            -frame.tan.y * 9 + (Math.random() - 0.5) * 2 - 2,
            -frame.tan.z * 9 + (Math.random() - 0.5) * 2,
            Math.random() < 0.5 ? this.map.rocketAccent : 0xffe9a8,
            0.5 + sn * 0.3, 0.3 + Math.random() * 0.15, 2, 3
          );
        }
      }
      if (sn > 0.4 && Math.random() < 0.4) {
        emit((Math.random() - 0.5) * 0.8, 1.2 + Math.random(), 0,
          this.map.neonColors[Math.floor(Math.random() * 4)], 0.5, 0.4);
      }
    }

    // blob ombra: proiettato sul rail sotto
    const groundY = frame.pos.y - 0.06;
    this.blob.position.set(g.position.x, groundY, g.position.z);
    const h = Math.max(0.4, opts.jumpY);
    this.blob.material.opacity = Math.max(0.05, 0.38 - opts.jumpY * 0.11);
    this.blob.scale.setScalar(1 + h * 0.28);
    this.blob.rotation.z = -Math.atan2(frame.tan.x, frame.tan.z) + Math.PI / 2;
    this.blob.rotation.order = 'YXZ';
    this.blob.rotation.y = Math.atan2(frame.tan.x, frame.tan.z);
  }

  // esplosione all'impatto
  explode(particles) {
    const p = this.group.position;
    particles.burst(p, 60, this.map.trailColor, 14, 2.2, 0.9, 8);
    particles.burst(p, 40, 0xffffff, 10, 1.6, 0.7, 6);
    particles.burst(p, 30, this.map.trailColor2, 12, 1.8, 1.0, 7);
  }
}

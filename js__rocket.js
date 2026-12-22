// ============================================================
// Personaggio giocabile: eroe sci-fi da rail-grind.
// Stivali magnetici, jetpack con ugelli luminescenti, occhiali da
// aviatore, bandana-segmenti e antennina: tutto con secondaria
// animata a molla (wind, curve, salti).
// (la classe si chiama ancora Rocket per compatibilita' col codice)
// ============================================================
import * as THREE from 'three';
import { makeGlowTexture } from './js__particles.js?v=5';
import { GLTFLoader } from './vendor__three_addons/loaders/GLTFLoader.js?v=1';
import { clone as cloneSkinned } from './vendor__three_addons/utils/SkeletonUtils.js?v=1';

// Soldier.glb si carica una volta e viene riusato (clone scheletrico) a ogni run
let _soldierGltf = null;
let _soldierLoading = null;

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

    // pilota GLB (Soldier): gruppo separato, il modello procedurale resta di riserva
    this.soldier = new THREE.Group();
    this.group.add(this.soldier);
    this.soldier.visible = false;
    this.soldierReady = false;
    this._mixer = null;
    this._actRun = null;
    this._actIdle = null;
    this._initSoldier();
  }

  _initSoldier() {
    if (_soldierGltf) { this._attachSoldier(_soldierGltf); return; }
    if (_soldierLoading) return; // un'altra istanza e' gia' in caricamento
    try {
      // failsafe: se Soldier.glb non arriva in 4s (rete lenta/404), si gioca
      // comunque col modello procedurale — niente caricamento infinito
      _soldierLoading = new GLTFLoader().load('Soldier.glb', (g) => {
        clearTimeout(this._soldierTO);
        _soldierGltf = g;
        _soldierLoading = null;
        this._attachSoldier(g);
      }, undefined, () => {
        clearTimeout(this._soldierTO);
        _soldierLoading = null;
      });
      this._soldierTO = setTimeout(() => {
        if (_soldierLoading) { _soldierLoading = null; }
      }, 4000);
    } catch (e) { _soldierLoading = null; }
  }

  _attachSoldier(g) {
    if (this.soldierReady) return;
    const rig = cloneSkinned(g.scene);
    this.soldier.add(rig);
    // misure SchINATE reali: Box3.setFromObject non vede lo skinning,
    // quindi si usa SkinnedMesh.computeBoundingBox (bone transforms)
    rig.updateMatrixWorld(true);
    rig.traverse(o => {
      if (o.isSkinnedMesh) { o.skeleton.update(); o.computeBoundingBox(); }
      else if (o.isMesh && o.geometry) o.geometry.computeBoundingBox();
    });
    const invRig = rig.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    const m4 = new THREE.Matrix4();
    rig.traverse(o => {
      if (!(o.isMesh || o.isSkinnedMesh)) return;
      const bb = o.isSkinnedMesh ? o.boundingBox : o.geometry.boundingBox;
      if (bb && !bb.isEmpty()) {
        m4.multiplyMatrices(invRig, o.matrixWorld);
        box.union(bb.clone().applyMatrix4(m4));
      }
    });
    // scala esatta: altezza umana 2.2 unita', stivali flush a y=0
    const size = box.getSize(new THREE.Vector3());
    const h = Math.max(0.01, size.y);
    const sc = 2.2 / h;
    rig.scale.setScalar(sc);
    const c = box.getCenter(new THREE.Vector3());
    rig.position.set(-c.x * sc, -box.min.y * sc, -c.z * sc);
    // il modello guarda +Z: ruota di 180° per fronteggiare il rail (avanti = -Z)
    rig.rotation.y = Math.PI;
    rig.traverse(o => {
      if (o.isMesh || o.isSkinnedMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    this._mixer = new THREE.AnimationMixer(rig);
    const clips = g.animations || [];
    const pick = (re) => clips.find(c => re.test(c.name));
    // Idle + Run al 35%: movimento umano naturale (respiro, oscillazione spalle)
    const runClip = pick(/run|sprint/i) || pick(/walk/i);
    const idleClip = pick(/idle/i) || clips[0];
    this._actRun = runClip ? this._mixer.clipAction(runClip) : null;
    this._actIdle = idleClip ? this._mixer.clipAction(idleClip) : null;
    if (this._actRun) { this._actRun.timeScale = 0.35; this._actRun.play(); this._actRun.weight = 0; }
    if (this._actIdle) { this._actIdle.play(); this._actIdle.weight = 1; }
    // le luci galleggiano sul gruppo esterno cosi' sopravvivono al modello
    this.group.add(this.light); this.light.position.set(0, 2.0, 0.6);
    this.group.add(this.grindLight); this.grindLight.position.set(0, 0.18, 0);
    this.body.visible = false;
    this.soldier.visible = true;
    this.soldierReady = true;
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
    const metal = (color, rough = 0.34) => new THREE.MeshPhysicalMaterial({
      color, metalness: 0.95, roughness: rough, map: brushTex,
      envMapIntensity: 1.2, clearcoat: 0.35, clearcoatRoughness: 0.3,
    });
    const darkMetal = metal(0x39424b, 0.48);
    const accentMetal = metal(new THREE.Color(m.rocketAccent).multiplyScalar(0.85).getHex(), 0.4);
    const shirtMat = fabric(m.rocketBody, 0.82);
    const pantsMat = fabric(0x232d36, 0.95);
    const suitTrim = metal(0x9fb0ba, 0.42);
    const gloveMat = fabric(0x1b2229, 0.7);
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xeab98c, roughness: 0.75 });
    const helmetMat = new THREE.MeshPhysicalMaterial({
      color: m.rocketAccent, metalness: 0.55, roughness: 0.3, map: brushTex,
      emissive: m.rocketAccent, emissiveIntensity: 0.12, envMapIntensity: 1.1,
      clearcoat: 0.8, clearcoatRoughness: 0.15,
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
    // PointLight magnetica sotto gli scarponi: luccica mentre si struscia il rail
    this.grindLight = new THREE.PointLight(0x7df9ff, 0, 8, 2.0);
    this.grindLight.position.set(0, 0.18, 0);
    this.body.add(this.grindLight);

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
    if (!this.soldierReady && _soldierGltf) this._attachSoldier(_soldierGltf);

    // ---- rail multipli: il pilota e' SEMPRE in piedi sopra il rail ----
    // lateral = offset laterale continuo (0/+-3, interpolato nel side-hop)
    const lateral = opts.lateral !== undefined ? opts.lateral : (opts.laneX || 0);
    const hopY = opts.hopY || 0;
    const SURF = 0.02; // CY(-0.20) + R_TUBE(0.22): superficie di grind sopra il piano
    const zAxis = frame.tan.clone().normalize();
    const yAxis = frame.up.clone().normalize(); // "up" del pilota = verticale del rail
    const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
    this._radial = yAxis;
    g.position.copy(frame.pos)
      .addScaledVector(frame.right, lateral)
      .addScaledVector(yAxis, SURF + (opts.jumpY || 0) + hopY);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));

    // roll per curva (rail bank)
    g.rotateZ(frame.bank * 0.5);

    const airborne = opts.jumpY > 0.1;
    const sn = opts.speedNorm;
    const t = opts.t;

    // ---- orientamento corpo (fisica pulita, niente rotazioni robotiche) ----
    // rollio laterale: max +-0.18 rad durante il side-hop + contro-roll con la curva
    const targetRoll = THREE.MathUtils.clamp(-opts.laneVel * 0.05, -0.18, 0.18) + frame.bank * 0.3;
    this.body.rotation.z += (targetRoll - this.body.rotation.z) * (1 - Math.exp(-10 * safeDt));
    // beccheggio: trollo naturale, pitch 0.28 in duck, tilt 0.15 in salto
    const targetPitch = opts.duck ? 0.28
      : (airborne ? 0.15 : 0.18);
    this.body.rotation.x += (THREE.MathUtils.clamp(targetPitch, -0.3, 0.4) - this.body.rotation.x) * (1 - Math.exp(-8 * safeDt));
    // niente piu' giro vitale a 360°: l'atterraggio e' un ritorno morbido
    this.body.rotation.y *= 1 - Math.min(1, safeDt * 10);
    if (Math.abs(this.body.rotation.y) < 0.01) this.body.rotation.y = 0;
    // spostamento del baricentro (peso) contro il lean
    const targetShiftX = THREE.MathUtils.clamp(-opts.laneVel * 0.06, -0.12, 0.12);
    this.body.position.x += (targetShiftX - this.body.position.x) * k;
    // bobbing verticale
    const ph = t * (9 + sn * 7);
    const bobTarget = airborne ? 0 : Math.abs(Math.sin(ph)) * 0.07;
    this.body.position.y += (bobTarget - this.body.position.y) * k;
    // squash: grip normale / crouch da snowboarder in duck (1.0 -> 0.58)
    const targetSquash = opts.duck ? 0.58 : (airborne ? 1.0 : 0.92);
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
    // luccichìo della luce di grind: solo a contatto col rail
    if (!airborne) {
      this.grindLight.intensity = 2.2 + sn * 2.4 + Math.random() * 1.6;
    } else {
      this.grindLight.intensity = Math.max(0, this.grindLight.intensity - safeDt * 14);
    }

    // ---- scie particellari ----
    this.trailTimer -= safeDt;
    if (this.trailTimer <= 0) {
      this.trailTimer = 0.016;
      const back = frame.tan.clone().multiplyScalar(-0.9);
      const jitter = 0.25;
      const emit = (ox, oy, oz, color, size, life) => {
        this.particles.spawn(
          g.position.x + back.x + frame.right.x * ox + this._radial.x * oy,
          g.position.y + 0.15 + back.y + this._radial.y * oy,
          g.position.z + back.z + frame.right.z * ox + this._radial.z * oy,
          -frame.tan.x * 6 + (Math.random() - 0.5) * jitter,
          -frame.tan.y * 6 + (Math.random() - 0.5) * jitter + 1,
          -frame.tan.z * 6 + (Math.random() - 0.5) * jitter,
          color, size, life, 0, 2
        );
      };
      // Scintille magnetiche sotto gli scarponi da grind: fontana densa
      // (~360/s), gravita', velocita' ereditata, colore bianco->giallo->rosso
      if (!airborne) {
        const SPARK_COLS = [0xfff8dc, 0xffe9a8, 0xffc46b, 0xff8a2a, 0xff4a1a];
        for (const sx of [-0.26, 0.26]) {
          for (let k = 0; k < 3; k++) {
            const roll = Math.random();
            const col = SPARK_COLS[roll < 0.3 ? 0 : roll < 0.55 ? 1 : roll < 0.78 ? 2 : roll < 0.93 ? 3 : 4];
            // punto di contatto stivolo/rail: appena dentro la superficie, lato boot
            const sp = 1.5 + Math.random() * 3.2;
            this.particles.spawn(
              g.position.x + frame.right.x * sx + this._radial.x * -0.05,
              g.position.y + this._radial.y * -0.05,
              g.position.z + frame.right.z * sx + this._radial.z * -0.05,
              -frame.tan.x * (4 + sn * 8) + frame.right.x * sx * (1.5 + Math.random()) + this._radial.x * sp + (Math.random() - 0.5) * 3,
              -frame.tan.y * (4 + sn * 8) + this._radial.y * sp + (Math.random() - 0.5) * 3,
              -frame.tan.z * (4 + sn * 8) + frame.right.z * sx * (1.5 + Math.random()) + this._radial.z * sp + (Math.random() - 0.5) * 3,
              col,
              0.05 + Math.random() * 0.07, 0.3 + Math.random() * 0.45, 12 + Math.random() * 6, 1.6
            );
          }
        }
        emit(0, 0.1, 0, 0xffffff, 0.35 + sn * 0.2, 0.2);
      } else {
        // scarico ugelli in volo
        for (const sx of [-0.2, 0.2]) {
          this.particles.spawn(
            g.position.x + frame.right.x * sx - frame.tan.x * 0.5,
            g.position.y - this._radial.y * 0.5 - frame.tan.y * 0.5,
            g.position.z + frame.right.z * sx - frame.tan.z * 0.5,
            -frame.tan.x * 9 + (Math.random() - 0.5) * 2,
            -frame.tan.y * 9 + (Math.random() - 0.5) * 2 - this._radial.y * 2,
            -frame.tan.z * 9 + (Math.random() - 0.5) * 2,
            Math.random() < 0.5 ? this.map.rocketAccent : 0xffe9a8,
            0.3 + sn * 0.18, 0.3 + Math.random() * 0.15, 2, 3
          );
        }
      }
      if (sn > 0.4 && Math.random() < 0.4) {
        emit((Math.random() - 0.5) * 0.8, 1.2 + Math.random(), 0,
          this.map.neonColors[Math.floor(Math.random() * 4)], 0.28, 0.4);
      }
    }

    // ---- pilota GLB: mixer scheletrico + secondarie ereditate dal corpo ----
    if (this.soldierReady && this._mixer) {
      this._mixer.update(safeDt);
      // blend idle/run: la camminata al 35% dà vita naturale (respiro, peso)
      const runW = airborne ? 0.12 : Math.min(0.55, 0.18 + sn * 0.5);
      if (this._actRun) this._actRun.weight += (runW - this._actRun.weight) * k;
      if (this._actIdle) this._actIdle.weight += ((1 - runW) - this._actIdle.weight) * k;
      this.soldier.position.copy(this.body.position);
      this.soldier.rotation.z = this.body.rotation.z;
      this.soldier.rotation.x = this.body.rotation.x * 0.6;
      // crouch da surf: schiacciamento verticale durante il duck
      this.soldier.scale.y += (this.body.scale.y - this.soldier.scale.y) * k;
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
    particles.burst(p, 60, this.map.trailColor, 14, 0.5, 0.9, 8);
    particles.burst(p, 40, 0xffffff, 10, 0.4, 0.7, 6);
    particles.burst(p, 30, this.map.trailColor2, 12, 0.45, 1.0, 7);
  }
}

// ============================================================
// Razzo giocabile: modello low-poly, cabina vetro, pinne,
// propulsori con fiamma animata e scia di particelle.
// ============================================================
import * as THREE from 'three';
import { makeGlowTexture } from './js__particles.js';

export class Rocket {
  constructor(scene, mapCfg, particles) {
    this.scene = scene;
    this.map = mapCfg;
    this.particles = particles;
    this.group = new THREE.Group();
    this.body = new THREE.Group();   // si inclina/abbassa
    this.group.add(this.body);
    scene.add(this.group);

    this.glowTex = makeGlowTexture();
    this.trailTimer = 0;
    this.flameSprites = [];
    this._build();
  }

  _build() {
    const m = this.map;
    const bodyMat = new THREE.MeshStandardMaterial({
      color: m.rocketBody, metalness: 0.65, roughness: 0.3,
      emissive: m.rocketBody, emissiveIntensity: 0.12,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: m.rocketAccent, metalness: 0.5, roughness: 0.4,
      emissive: m.rocketAccent, emissiveIntensity: 0.35,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: m.rocketGlass, metalness: 0.1, roughness: 0.05,
      transparent: true, opacity: 0.85, clearcoat: 1, clearcoatRoughness: 0.1,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x222233, metalness: 0.7, roughness: 0.5 });

    // corpo principale (cilindro + ogiva)
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 2.2, 12), bodyMat);
    body.position.y = 1.35;
    this.body.add(body);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 12), accentMat);
    nose.position.y = 2.95;
    this.body.add(nose);

    // cabina in vetro
    const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 10), glassMat);
    cockpit.position.set(0, 2.15, 0.18);
    cockpit.scale.set(0.85, 0.75, 1.15);
    this.body.add(cockpit);

    // cintura accentata
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.63, 0.63, 0.3, 12), accentMat);
    belt.position.y = 1.0;
    this.body.add(belt);

    // pinne (3)
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.0, 4), accentMat);
      fin.scale.z = 0.35;
      fin.position.set(Math.cos(a) * 0.75, 0.55, Math.sin(a) * 0.75);
      fin.rotation.z = -Math.cos(a) * 0.7;
      fin.rotation.x = Math.sin(a) * 0.7;
      this.body.add(fin);
    }

    // motori laterali (2 booster)
    for (const sx of [-1, 1]) {
      const booster = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 1.1, 8), darkMat);
      booster.position.set(sx * 0.72, 0.75, 0);
      this.body.add(booster);
      const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 0.3, 8), accentMat);
      noz.position.set(sx * 0.72, 0.15, 0);
      this.body.add(noz);
    }

    // ugello centrale
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 0.4, 10), darkMat);
    nozzle.position.y = 0.15;
    this.body.add(nozzle);

    // luci striscia laterali (emissive)
    const stripMat = new THREE.MeshBasicMaterial({ color: m.rocketAccent });
    for (const sx of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.4, 0.1), stripMat);
      strip.position.set(sx * 0.6, 1.4, 0);
      this.body.add(strip);
    }

    // fiamma centrale: cono additive + sprite glow
    const flameMat = new THREE.MeshBasicMaterial({
      color: m.trailColor, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.flame = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.6, 10), flameMat);
    this.flame.rotation.x = Math.PI; // punta in giù
    this.flame.position.y = -0.75;
    this.body.add(this.flame);

    const flameGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.glowTex, color: m.trailColor, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    flameGlow.scale.setScalar(1.6);
    flameGlow.position.y = -0.7;
    this.body.add(flameGlow);
    this.flameGlow = flameGlow;

    // booster flames
    for (const sx of [-1, 1]) {
      const bf = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glowTex, color: m.trailColor2, transparent: true, opacity: 0.7,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      bf.scale.setScalar(0.9);
      bf.position.set(sx * 0.72, -0.25, 0);
      this.body.add(bf);
      this.flameSprites.push(bf);
    }

    // luce point del razzo
    this.light = new THREE.PointLight(m.trailColor, 2.2, 18, 1.8);
    this.light.position.y = 1.2;
    this.body.add(this.light);

    // ombra finta: blob scuro sotto (aiuta a leggere l'altezza)
    const blobTex = this._blobTexture();
    this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 2.4),
      new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: 0.4, depthWrite: false })
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.scene.add(this.blob);
  }

  _blobTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  // ---------- animazione ----------
  // frame: {pos, tan, right, bank} dal track.sample
  // opts: {laneX, jumpY, duck, speedNorm, t}
  update(frame, opts, dt) {
    const g = this.group;
    g.position.copy(frame.pos);
    g.position.y += opts.jumpY;

    // orientamento: tangent + bank
    const m = new THREE.Matrix4().lookAt(
      new THREE.Vector3(0, 0, 0),
      frame.tan.clone().negate(), // il razzo "guarda" lungo +tangent: lookAt punta -Z verso target
      frame.up
    );
    // lookAt standard: -Z verso target. Vogliamo +Y su. Costruiamo base direttamente:
    const zAxis = frame.tan.clone();           // avanti
    const xAxis = frame.right.clone().negate();// right del frame è up x tan; destra razzo = -right? manteniamo coerenza
    const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
    const basis = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
    g.quaternion.setFromRotationMatrix(basis);

    // roll per curva
    g.rotateZ(frame.bank * 0.9);

    // rollio laterale in cambio corsia + beccheggio in salto
    const targetRoll = -opts.laneVel * 0.35;
    this.body.rotation.z += (targetRoll - this.body.rotation.z) * Math.min(1, dt * 10);
    const targetPitch = opts.duck ? 0.28 : (opts.jumpY > 0.1 ? -opts.vy * 0.02 : 0);
    this.body.rotation.x += (THREE.MathUtils.clamp(targetPitch, -0.3, 0.4) - this.body.rotation.x) * Math.min(1, dt * 8);
    // abbassamento: scala Y del body
    const targetSquash = opts.duck ? 0.62 : 1.0;
    this.body.scale.y += (targetSquash - this.body.scale.y) * Math.min(1, dt * 12);

    // fiamma: intensità con velocità + rumore
    const flick = 0.8 + Math.sin(opts.t * 40) * 0.15 + Math.random() * 0.15;
    const fl = 0.7 + opts.speedNorm * 1.3;
    this.flame.scale.set(flick * fl, (1.1 + opts.speedNorm * 1.6) * flick, flick * fl);
    this.flameGlow.scale.setScalar((1.1 + opts.speedNorm * 1.4) * flick);
    this.flameGlow.material.opacity = 0.6 + opts.speedNorm * 0.35;
    for (const bf of this.flameSprites) bf.scale.setScalar((0.7 + opts.speedNorm * 0.9) * flick);
    this.light.intensity = 1.5 + opts.speedNorm * 2.5 + Math.random() * 0.4;

    // scia particellare dai propulsori
    this.trailTimer -= dt;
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
      emit(0, 0, 0, this.map.trailColor, 1.1 + opts.speedNorm, 0.45 + opts.speedNorm * 0.2);
      emit(0.72, 0.75, 0, this.map.trailColor2, 0.8, 0.35);
      emit(-0.72, 0.75, 0, this.map.trailColor2, 0.8, 0.35);
      if (opts.speedNorm > 0.55 && Math.random() < 0.5) {
        emit((Math.random() - 0.5) * 0.8, 1.2 + Math.random(), (Math.random() - 0.5) * 0.8,
          this.map.neonColors[Math.floor(Math.random() * 4)], 0.7, 0.5);
      }
    }

    // blob ombra: proiettato sul binario sotto
    const groundY = frame.pos.y - 0.32;
    this.blob.position.set(g.position.x, groundY, g.position.z);
    const h = Math.max(0.4, opts.jumpY);
    this.blob.material.opacity = Math.max(0.05, 0.4 - opts.jumpY * 0.12);
    this.blob.scale.setScalar(1 + h * 0.3);
    // orienta blob lungo il binario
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

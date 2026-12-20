// ============================================================
// Personaggio giocabile: runner low-poly con casco, zaino e sciarpa.
// (la classe si chiama ancora Rocket per compatibilita' col resto del codice)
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
    const shirtMat = new THREE.MeshStandardMaterial({ color: m.rocketBody, roughness: 0.65, metalness: 0.05 });
    const accentMat = new THREE.MeshStandardMaterial({
      color: m.rocketAccent, roughness: 0.5, metalness: 0.1,
      emissive: m.rocketAccent, emissiveIntensity: 0.18,
    });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x2b3550, roughness: 0.8 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf0b98d, roughness: 0.85 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0x1d1d24, roughness: 0.7 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x4a2c1a, roughness: 0.9 });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x15151c });

    const box = (w, h, d, mat, x, y, z, parent) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };

    // gambe (pivot all'anca, cosi' si possono far oscillare)
    this.legL = new THREE.Group(); this.legR = new THREE.Group();
    for (const [leg, sx] of [[this.legL, -0.22], [this.legR, 0.22]]) {
      leg.position.set(sx, 1.15, 0);
      box(0.32, 1.0, 0.34, pantsMat, 0, -0.5, 0, leg);
      box(0.34, 0.22, 0.5, shoeMat, 0, -1.0, 0.08, leg);
      this.body.add(leg);
    }

    // busto + zaino
    box(0.86, 1.0, 0.48, shirtMat, 0, 1.65, 0, this.body);
    box(0.88, 0.16, 0.5, accentMat, 0, 1.2, 0, this.body);       // cintura
    box(0.62, 0.8, 0.28, accentMat, 0, 1.7, -0.36, this.body);   // zaino

    // braccia (pivot alla spalla)
    this.armL = new THREE.Group(); this.armR = new THREE.Group();
    for (const [arm, sx] of [[this.armL, -0.58], [this.armR, 0.58]]) {
      arm.position.set(sx, 2.0, 0);
      box(0.24, 0.5, 0.26, shirtMat, 0, -0.25, 0, arm);
      box(0.22, 0.45, 0.24, skinMat, 0, -0.72, 0, arm);
      this.body.add(arm);
    }

    // testa, capelli, casco, occhi
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 12), skinMat);
    head.position.y = 2.5; head.castShadow = true;
    this.body.add(head);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
    hair.position.set(0, 2.52, -0.03);
    this.body.add(hair);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.4, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), accentMat);
    helmet.position.set(0, 2.58, -0.02);
    this.body.add(helmet);
    for (const sx of [-0.12, 0.12]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), eyeMat);
      eye.position.set(sx, 2.5, 0.31);
      this.body.add(eye);
    }

    // sciarpa che sventola (si anima in update)
    this.scarf = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.9), accentMat);
    this.scarf.position.set(0, 2.14, -0.6);
    this.body.add(this.scarf);

    // luce di accompagnamento
    this.light = new THREE.PointLight(m.trailColor, 0.9, 14, 1.8);
    this.light.position.set(0, 2.2, 0.8);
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

    // orientamento: +Z avanti lungo il binario, +Y verso l'alto del binario
    const zAxis = frame.tan.clone().normalize();
    const xAxis = new THREE.Vector3().crossVectors(frame.up, zAxis).normalize();
    const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));

    // roll per curva
    g.rotateZ(frame.bank * 0.45);

    // rollio laterale in cambio corsia + beccheggio in salto
    const targetRoll = -opts.laneVel * 0.35;
    this.body.rotation.z += (targetRoll - this.body.rotation.z) * Math.min(1, dt * 10);
    const targetPitch = opts.duck ? 0.28 : (opts.jumpY > 0.1 ? -opts.vy * 0.02 : 0);
    this.body.rotation.x += (THREE.MathUtils.clamp(targetPitch, -0.3, 0.4) - this.body.rotation.x) * Math.min(1, dt * 8);
    // abbassamento: scala Y del body
    const targetSquash = opts.duck ? 0.62 : 1.0;
    this.body.scale.y += (targetSquash - this.body.scale.y) * Math.min(1, dt * 12);

    // corsa: gambe e braccia in opposizione; in salto pose raccolta
    const airborne = opts.jumpY > 0.1;
    const ph = opts.t * (9 + opts.speedNorm * 7);
    const sw = airborne ? 0 : Math.sin(ph) * 0.9;
    const k = Math.min(1, dt * 18);
    const tuck = airborne ? 0.7 : 0;
    this.legL.rotation.x += ((airborne ? -0.9 : sw) - this.legL.rotation.x) * k;
    this.legR.rotation.x += ((airborne ? 0.3 : -sw) - this.legR.rotation.x) * k;
    this.armL.rotation.x += ((airborne ? -2.6 : -sw * 0.9) - this.armL.rotation.x) * k;
    this.armR.rotation.x += ((airborne ? -2.6 : sw * 0.9) - this.armR.rotation.x) * k;
    this.armL.rotation.z += ((airborne ? -0.6 : -0.08) - this.armL.rotation.z) * k;
    this.armR.rotation.z += ((airborne ? 0.6 : 0.08) - this.armR.rotation.z) * k;
    this.scarf.rotation.x = -0.25 - opts.speedNorm * 0.35 + Math.sin(opts.t * 22) * 0.12 + tuck * 0.1;
    this.scarf.scale.z = 0.8 + opts.speedNorm * 0.9;
    this.body.position.y = airborne ? 0 : Math.abs(Math.sin(ph)) * 0.08;
    this.light.intensity = 0.7 + opts.speedNorm * 0.8;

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
      if (!airborne) {
        emit(0.2, 0, 0, 0xffffff, 0.55 + opts.speedNorm * 0.3, 0.3);
      }
      if (opts.speedNorm > 0.4 && Math.random() < 0.4) {
        emit((Math.random() - 0.5) * 0.8, 1.2 + Math.random(), 0,
          this.map.neonColors[Math.floor(Math.random() * 4)], 0.5, 0.4);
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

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
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x26323a, roughness: 0.82 });
    const suitTrim = new THREE.MeshStandardMaterial({ color: 0x9ba9a6, metalness: 0.35, roughness: 0.42 });
    const visorMat = new THREE.MeshPhysicalMaterial({ color: 0x183744, metalness: 0.72, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.08 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x20272a, roughness: 0.72 });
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
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.55, 5, 12), pantsMat);
      thigh.position.set(0, -0.48, 0); thigh.castShadow = true; leg.add(thigh);
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), suitTrim);
      knee.position.set(0, -0.78, 0.04); leg.add(knee);
      box(0.34, 0.22, 0.5, shoeMat, 0, -1.0, 0.08, leg);
      this.body.add(leg);
    }

    // Magnetic rail board: the rider now grinds directly above the coaster rail.
    const boardMat = new THREE.MeshStandardMaterial({ color: 0x142a35, metalness: 0.82, roughness: 0.22, emissive: 0x00bfe8, emissiveIntensity: 0.65 });
    const boardEdgeMat = new THREE.MeshStandardMaterial({ color: 0x45e8ff, metalness: 0.55, roughness: 0.2, emissive: 0x00bfe8, emissiveIntensity: 1.35 });
    this.railBoard = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.12, 1.55), boardMat);
    deck.position.set(0, 0.12, 0.02); deck.castShadow = true; this.railBoard.add(deck);
    for (const sx of [-0.34, 0.34]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.035, 1.38), boardEdgeMat);
      strip.position.set(sx, 0.19, 0.02); this.railBoard.add(strip);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.12, 12), boardEdgeMat);
      wheel.rotation.z = Math.PI / 2; wheel.position.set(sx, 0.02, 0.42); this.railBoard.add(wheel);
      const wheel2 = wheel.clone(); wheel2.position.z = -0.42; this.railBoard.add(wheel2);
    }
    this.group.add(this.railBoard);

    // busto + zaino
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.37, 0.48, 7, 18), shirtMat);
    torso.position.set(0, 1.66, 0); torso.castShadow = true; this.body.add(torso);
    const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.34, 0.075), suitTrim);
    chestPlate.position.set(0, 1.78, 0.37); chestPlate.castShadow = true; this.body.add(chestPlate);
    box(0.88, 0.16, 0.5, accentMat, 0, 1.2, 0, this.body);       // cintura
    box(0.62, 0.8, 0.28, accentMat, 0, 1.7, -0.36, this.body);   // zaino

    // braccia (pivot alla spalla)
    this.armL = new THREE.Group(); this.armR = new THREE.Group();
    for (const [arm, sx] of [[this.armL, -0.58], [this.armR, 0.58]]) {
      arm.position.set(sx, 2.0, 0);
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.36, 5, 12), shirtMat);
      upper.position.y = -0.25; upper.castShadow = true; arm.add(upper);
      const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.34, 5, 12), suitTrim);
      forearm.position.y = -0.67; forearm.castShadow = true; arm.add(forearm);
      const glove = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), gloveMat);
      glove.position.set(0, -0.91, 0.02); arm.add(glove);
      this.body.add(arm);
    }

    // testa, capelli, casco, occhi
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 32, 24), skinMat);
    head.position.y = 2.5; head.castShadow = true;
    this.body.add(head);
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.36, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
    hair.position.set(0, 2.52, -0.03);
    this.body.add(hair);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.4, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.5), accentMat);
    helmet.position.set(0, 2.58, -0.02);
    this.body.add(helmet);
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.285, 28, 18, -Math.PI * 0.42, Math.PI * 0.84, 0.24, 0.56), visorMat);
    visor.position.set(0, 2.51, 0.205); visor.castShadow = true; this.body.add(visor);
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
    // Position is evaluated in the rail's own moving frame. This prevents
    // sideways movement and jumps from drifting away on banked/curved sections.
    const zAxis = frame.tan.clone().normalize();
    const xAxis = new THREE.Vector3().crossVectors(frame.up, zAxis).normalize();
    const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
    g.position.copy(frame.pos)
      .addScaledVector(xAxis, opts.laneX || 0)
      .addScaledVector(yAxis, opts.jumpY || 0);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));

    // roll per curva
    g.rotateZ(frame.bank * 0.45);

    // rollio laterale in cambio corsia + beccheggio in salto
    const targetRoll = -opts.laneVel * 0.35;
    this.body.rotation.z += (targetRoll - this.body.rotation.z) * (1 - Math.exp(-10 * Math.min(dt, 0.05)));
    const targetPitch = opts.duck ? 0.42 : (opts.jumpY > 0.1 ? -opts.vy * 0.02 : 0.12);
    this.body.rotation.x += (THREE.MathUtils.clamp(targetPitch, -0.3, 0.4) - this.body.rotation.x) * (1 - Math.exp(-8 * Math.min(dt, 0.05)));
    // abbassamento: scala Y del body
    const targetSquash = opts.duck ? 0.58 : 0.92;
    this.body.scale.y += (targetSquash - this.body.scale.y) * (1 - Math.exp(-12 * Math.min(dt, 0.05)));

    // Rail-grind stance: bent knees and arms out for balance, like a coaster rider.
    const airborne = opts.jumpY > 0.1;
    const ph = opts.t * (9 + opts.speedNorm * 7);
    const k = 1 - Math.exp(-18 * Math.min(dt, 0.05));
    const balance = THREE.MathUtils.clamp(opts.laneVel * 0.055, -0.32, 0.32);
    this.legL.rotation.x += ((airborne ? -1.05 : -0.62 + Math.sin(ph) * 0.07) - this.legL.rotation.x) * k;
    this.legR.rotation.x += ((airborne ? -0.82 : -0.48 - Math.sin(ph) * 0.07) - this.legR.rotation.x) * k;
    this.armL.rotation.x += ((airborne ? -2.35 : -0.18) - this.armL.rotation.x) * k;
    this.armR.rotation.x += ((airborne ? -2.35 : -0.18) - this.armR.rotation.x) * k;
    this.armL.rotation.z += ((airborne ? -0.55 : -1.08 - balance) - this.armL.rotation.z) * k;
    this.armR.rotation.z += ((airborne ? 0.55 : 1.08 - balance) - this.armR.rotation.z) * k;
    this.railBoard.rotation.z += ((-balance * 0.45) - this.railBoard.rotation.z) * k;
    this.scarf.rotation.x = -0.25 - opts.speedNorm * 0.35 + Math.sin(opts.t * 22) * 0.12 + (opts.duck ? 0.1 : 0);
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

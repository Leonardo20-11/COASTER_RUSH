// ============================================================
// Sistema particellare ad alte prestazioni:
// - pool unico di Points con shader (posizione, colore, taglia, vita)
// - speed lines (LineSegments) per l'effetto velocità
// - fuochi d'artificio, scintille, coriandoli
// ============================================================
import * as THREE from 'three';

const MAX_PARTICLES = 2500;

export class ParticleSystem {
  constructor(scene) {
    this.scene = scene;

    // attributi
    this.pos = new Float32Array(MAX_PARTICLES * 3);
    this.col = new Float32Array(MAX_PARTICLES * 3);
    this.size = new Float32Array(MAX_PARTICLES);
    this.alpha = new Float32Array(MAX_PARTICLES);
    this.vel = new Float32Array(MAX_PARTICLES * 3);
    this.life = new Float32Array(MAX_PARTICLES);   // vita residua
    this.maxLife = new Float32Array(MAX_PARTICLES);
    this.grav = new Float32Array(MAX_PARTICLES);
    this.drag = new Float32Array(MAX_PARTICLES);
    this.head = 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
        varying vec3 vColor; varying float vAlpha;
        void main(){
          vColor = aColor; vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = aSize * (240.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vColor; varying float vAlpha;
        void main(){
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          float m = smoothstep(0.5, 0.05, d);
          gl_FragColor = vec4(vColor, vAlpha * m);
        }`,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);

    this._c = new THREE.Color();

    // ----- speed lines -----
    this.SPEED_LINES = 60;
    const lg = new THREE.BufferGeometry();
    this.linePos = new Float32Array(this.SPEED_LINES * 6);
    lg.setAttribute('position', new THREE.BufferAttribute(this.linePos, 3).setUsage(THREE.DynamicDrawUsage));
    const lm = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.lines = new THREE.LineSegments(lg, lm);
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
    this.lineData = [];
    for (let i = 0; i < this.SPEED_LINES; i++) this.lineData.push({ x: 0, y: 0, z: 0, len: 0, life: 0 });
  }

  spawn(x, y, z, vx, vy, vz, color, size, life, gravity = 0, drag = 0) {
    const i = this.head; this.head = (this.head + 1) % MAX_PARTICLES;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this._c.set(color);
    this.col[i * 3] = this._c.r; this.col[i * 3 + 1] = this._c.g; this.col[i * 3 + 2] = this._c.b;
    this.size[i] = size; this.alpha[i] = 1;
    this.life[i] = life; this.maxLife[i] = life;
    this.grav[i] = gravity; this.drag[i] = drag;
  }

  burst(p, count, color, speed, size, life, gravity = 6, up = 0) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random();
      const sp = speed * (0.4 + Math.random() * 0.9);
      this.spawn(
        p.x, p.y, p.z,
        Math.cos(a) * sp * r, (Math.random() * 0.9 + up) * sp * 0.7, Math.sin(a) * sp * r,
        color, size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.7), gravity, 1.5
      );
    }
  }

  // fuoco d'artificio a mezz'aria
  firework(x, y, z, color) {
    const n = 46;
    for (let i = 0; i < n; i++) {
      // distribuzione sferica
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const sp = 9 + Math.random() * 7;
      this.spawn(x, y, z,
        s * Math.cos(th) * sp, u * sp, s * Math.sin(th) * sp,
        color, 1.4 + Math.random(), 1.1 + Math.random() * 0.6, 5, 1.2);
    }
    // flash centrale
    this.spawn(x, y, z, 0, 0, 0, 0xffffff, 14, 0.25, 0, 0);
  }

  update(dt) {
    const n = MAX_PARTICLES;
    for (let i = 0; i < n; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      this.life[i] -= dt;
      const i3 = i * 3;
      const dr = 1 - this.drag[i] * dt;
      this.vel[i3] *= dr; this.vel[i3 + 2] *= dr;
      this.vel[i3 + 1] = this.vel[i3 + 1] * dr - this.grav[i] * dt;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      this.alpha[i] = k;
      this.size[i] *= (0.985 + 0.015 * k);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
  }

  // ---- speed lines: streak che volano verso la camera ----
  setSpeedLines(active, camera, speedNorm, accentColor = 0xffffff) {
    if (!active) { this.lines.visible = false; this.lines.material.opacity = 0; return; }
    this.lines.visible = true;
    this.lines.material.opacity = Math.min(0.55, speedNorm * 0.6);
    this.lines.material.color.set(accentColor);
    const arr = this.linePos;
    const camPos = camera.position;
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    for (let i = 0; i < this.SPEED_LINES; i++) {
      const d = this.lineData[i];
      d.life -= 0.016;
      if (d.life <= 0) {
        // spawn davanti alla camera, ai bordi del campo visivo
        const dist = 20 + Math.random() * 30;
        const sx = (Math.random() * 2 - 1) * 14;
        const sy = (Math.random() * 2 - 1) * 9;
        d.x = camPos.x + fwd.x * dist + right.x * sx + up.x * sy;
        d.y = camPos.y + fwd.y * dist + right.y * sx + up.y * sy;
        d.z = camPos.z + fwd.z * dist + right.z * sx + up.z * sy;
        d.len = 4 + Math.random() * 8 + speedNorm * 8;
        d.life = 0.4 + Math.random() * 0.3;
      }
      const o = i * 6;
      // la scia si estende all'indietro rispetto alla direzione di volo
      arr[o] = d.x; arr[o + 1] = d.y; arr[o + 2] = d.z;
      arr[o + 3] = d.x - fwd.x * d.len;
      arr[o + 4] = d.y - fwd.y * d.len;
      arr[o + 5] = d.z - fwd.z * d.len;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
}

export function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  return t;
}

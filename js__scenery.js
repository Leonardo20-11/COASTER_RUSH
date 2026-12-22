// ============================================================
// Scenografia: cielo, luci, terreno, decorazioni del luna park.
// Ogni tema ha i suoi elementi animati, riciclati lungo il percorso.
// ============================================================
import * as THREE from 'three';
import { makeGlowTexture } from './js__particles.js?v=5';
import { buildSky } from './js__skyenv.js?v=4';
import { steelMaps, rockMaps, grassMaps, barkMaps } from './js__textures.js?v=6';
import { SimplexNoise } from './vendor__three_addons/math/SimplexNoise.js?v=4';

const VISIBLE_AHEAD = 750;
const KILL_BEHIND = 80;

export class Scenery {
  constructor(scene, track, mapCfg, particles, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.track = track;
    this.map = mapCfg;
    this.particles = particles;
    this.theme = mapCfg.theme;
    this.isCoastal = mapCfg.theme !== 'space';   // arcipelago + oceano per tutti i temi "diurni"
    this.items = [];
    this.nextDecorS = 30;
    this.fireworkTimer = 9999;
    this.time = 0;
    this.glowTex = makeGlowTexture();
    this._mats = {};
    this._buildLightsAndSky();
    this._buildGround();
    this._buildClouds();
    this._buildIslands();
    this._buildMist();
    this._buildAlpineBackdrop();
    this._buildAmbientPoints();
  }

  _mat(color, opts = {}) {
    const key = color + JSON.stringify(opts);
    if (!this._mats[key]) {
      this._mats[key] = new THREE.MeshStandardMaterial({
        color, metalness: opts.metal ?? 0.3, roughness: opts.rough ?? 0.55,
        emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emissiveIntensity ?? 1,
      });
    }
    return this._mats[key];
  }
  _basic(color, opts = {}) {
    const key = 'b' + color + JSON.stringify(opts);
    if (!this._mats[key]) {
      this._mats[key] = new THREE.MeshBasicMaterial({
        color, transparent: opts.opacity !== undefined, opacity: opts.opacity ?? 1,
        blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: opts.depthWrite !== false,
      });
    }
    return this._mats[key];
  }

  // ---------------- cielo, luci, sole ----------------
  _buildLightsAndSky() {
    const m = this.map;
    scene_fog: {
      this.scene.fog = new THREE.FogExp2(m.fogColor ?? 0xb7c5c0, m.fogDensity ?? 0.0018);
    }
    // luci: esposizione calibrata — niente bianchi bruciati
    this.hemi = new THREE.HemisphereLight(m.hemiSky ?? 0x87ceeb, m.hemiGround ?? 0x3d352e,
      Math.min(m.hemiInt ?? 0.6, 0.6));
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(m.sunColor ?? 0xffebd2,
      Math.min(m.sunInt ?? 1.85, 1.85));
    this.sun.position.set(...m.sunPos);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048); // 4096 costa ~10fps: 2048 mantine i 60fps
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 500;
    this.sun.shadow.camera.left = -90;
    this.sun.shadow.camera.right = 90;
    this.sun.shadow.camera.top = 90;
    this.sun.shadow.camera.bottom = -90;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    this._sunOffset = new THREE.Vector3(...m.sunPos).normalize().multiplyScalar(160);
    this.scene.add(this.sun.target);
    this.scene.add(this.sun);
    // controluce posteriore per il rim-light dell'eroe
    this.rim = new THREE.DirectionalLight(0xcfe4ff, 0.9);
    this.rim.position.set(-this._sunOffset.x, this._sunOffset.y * 0.6, -this._sunOffset.z);
    this.scene.add(this.rim);
    this.scene.add(this.rim.target);
    this.amb = new THREE.AmbientLight(0xffffff, 0.12);
    this.scene.add(this.amb);

    // cupola atmosferica procedurale + environment map PMREM
    this.skySys = buildSky(this.scene, m, this.renderer);
    if (this.skySys.envRT) this.scene.environment = this.skySys.envRT.texture;
    this.scene.background = null;

    // aurora boreale per il tema ghiaccio
    if (this.theme === 'ice') {
      this.auroras = [];
      for (let i = 0; i < 3; i++) {
        const mat = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
          uniforms: { t: { value: 0 }, hue: { value: i } },
          vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
          fragmentShader: `
            uniform float t; uniform float hue; varying vec2 vUv;
            void main(){
              float band = sin(vUv.x*9.0 + t*0.7 + hue*2.0)*0.5+0.5;
              float band2 = sin(vUv.x*23.0 - t*1.1 + hue)*0.5+0.5;
              float a = smoothstep(0.0,0.35,vUv.y)*smoothstep(1.0,0.55,vUv.y);
              vec3 c = mix(vec3(0.2,1.0,0.6), vec3(0.4,0.6,1.0), band2);
              c = mix(c, vec3(0.8,0.4,1.0), band*0.4);
              gl_FragColor = vec4(c, a*(0.25+0.35*band));
            }`,
        });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(500, 160), mat);
        mesh.position.set((i - 1) * 120, 130 + i * 40, -420 - i * 60);
        this.scene.add(mesh);
        this.auroras.push(mesh);
      }
    }
  }

  // ---------------- terreno / oceano ----------------
  _buildGround() {
    // --- ARCIPELAGO / OCEANO ---
    // Per i temi diurni il "terreno" e' un oceano animato con riflessi del sole.
    if (this.isCoastal) {
      this._buildOcean();
      return;
    }

    // ---- terreno lontano (solo tema spazio: pianeta scuro) ----
    const geo = new THREE.CircleGeometry(1100, 64);
    // Texture procedurale multi-scala: erba, terra e variazioni cromatiche naturali.
    const size = 512;
    const pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const broad = Math.sin(x * 0.035 + Math.sin(y * 0.021) * 2.2) * 7
          + Math.cos(y * 0.029 + Math.sin(x * 0.018) * 2.5) * 8;
        const fine = (Math.random() - 0.5) * 20;
        const patch = Math.sin((x + y) * 0.11) * Math.cos((x - y) * 0.075) * 5;
        if (this.theme === 'ice') {
          pixels[i] = 190 + broad * 0.45 + fine * 0.35;
          pixels[i + 1] = 207 + broad * 0.5 + fine * 0.4;
          pixels[i + 2] = 213 + broad * 0.55 + fine * 0.45;
        } else {
          pixels[i] = 67 + broad * 0.7 + fine * 0.65 + patch;
          pixels[i + 1] = 91 + broad + fine + patch * 1.4;
          pixels[i + 2] = 57 + broad * 0.55 + fine * 0.5;
        }
        pixels[i + 3] = 255;
      }
    }
    const groundTexture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
    groundTexture.wrapS = groundTexture.wrapT = THREE.RepeatWrapping;
    groundTexture.repeat.set(18, 18);
    groundTexture.magFilter = THREE.LinearFilter;
    groundTexture.minFilter = THREE.LinearMipmapLinearFilter;
    groundTexture.generateMipmaps = true;
    groundTexture.colorSpace = THREE.SRGBColorSpace;
    groundTexture.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, map: groundTexture, roughness: 1, metalness: 0,
    });
    this.ground = new THREE.Mesh(geo, mat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -30;
    this.scene.add(this.ground);

    // nuvole / collina luminose per il carnevale: anello di luci al suolo
    if (this.theme === 'carnival' || this.theme === 'neon') {
      const N = 40;
      const pos = new Float32Array(N * 3);
      const col = new Float32Array(N * 3);
      const c = new THREE.Color();
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const r = 120 + Math.random() * 160;
        pos[i * 3] = Math.cos(a) * r;
        pos[i * 3 + 1] = -29.5;
        pos[i * 3 + 2] = Math.sin(a) * r;
        c.set(this.map.neonColors[i % this.map.neonColors.length]);
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const m = new THREE.PointsMaterial({ size: 6, vertexColors: true, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
      this.groundLights = new THREE.Points(g, m);
      this.scene.add(this.groundLights);
    }
  }

  // ---------------- oceano: shader GLSL (Gerstner-ish + fresnel + sole + schiuma) ----------------
  _buildOcean() {
    const FOAM_N = 64;
    this._foamVecs = Array.from({ length: FOAM_N }, () => new THREE.Vector4());
    this._foamSpots = [];   // {x,z,r,str} in coordinate mondo
    const uniforms = {
      uTime: { value: 0 },
      uSunDir: { value: this.skySys ? this.skySys.sunDir.clone() : new THREE.Vector3(0.5, 0.6, -0.6).normalize() },
      uDeep: { value: new THREE.Color(0x021b33) },
      uSky: { value: new THREE.Color(this.map.skyMid ?? this.map.skyBottom) },
      uSunColor: { value: new THREE.Color(this.map.sunColor ?? 0xfff0cf) },
      uFoam: { value: this._foamVecs },
    };
    const geo = new THREE.PlaneGeometry(2600, 2600, 110, 110);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms, fog: false,
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorld; varying vec3 vN;
        void main(){
          vec3 pos = position;
          // calcolo esplicito delle onde (ripetuto per chiarezza)
          vec2 p = pos.xz;
          float t = uTime;
          vec2 d1 = normalize(vec2(0.8,0.6)); vec2 d2 = normalize(vec2(-0.5,0.85));
          vec2 d3 = normalize(vec2(0.2,-0.95)); vec2 d4 = normalize(vec2(-0.9,-0.3));
          float h = 0.0;
          float dx = 0.0, dz = 0.0;
          {
            float k=0.055, a=0.30, sp=1.0; float ph=dot(d1,p)*k+t*sp;
            h += a*sin(ph); dx += a*k*d1.x*cos(ph); dz += a*k*d1.y*cos(ph);
          }
          {
            float k=0.09, a=0.20, sp=1.4; float ph=dot(d2,p)*k+t*sp;
            h += a*sin(ph); dx += a*k*d2.x*cos(ph); dz += a*k*d2.y*cos(ph);
          }
          {
            float k=0.16, a=0.13, sp=1.9; float ph=dot(d3,p)*k+t*sp;
            h += a*sin(ph); dx += a*k*d3.x*cos(ph); dz += a*k*d3.y*cos(ph);
          }
          {
            float k=0.28, a=0.08, sp=2.6; float ph=dot(d4,p)*k+t*sp;
            h += a*sin(ph); dx += a*k*d4.x*cos(ph); dz += a*k*d4.y*cos(ph);
          }
          pos.y += h;
          vec4 wp = modelMatrix * vec4(pos, 1.0);
          vWorld = wp.xyz;
          vN = normalize(vec3(-dx, 1.0, -dz));
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `
        uniform vec3 uDeep, uSky, uSunColor, uSunDir;
        uniform float uTime;
        uniform vec4 uFoam[${FOAM_N}];
        varying vec3 vWorld; varying vec3 vN;
        void main(){
          vec3 V = normalize(cameraPosition - vWorld);
          vec3 N = normalize(vN);
          // dettaglio di normali increspato
          float e = 0.6;
          float nx = sin(vWorld.x*1.9 + uTime*1.4)*0.5 + sin(vWorld.z*2.3 - uTime*1.1)*0.5;
          float nz = sin(vWorld.z*1.7 - uTime*1.2)*0.5 + sin(vWorld.x*2.1 + uTime*0.9)*0.5;
          N = normalize(N + vec3(nx*0.06, 0.0, nz*0.06));
          float fres = pow(1.0 - max(dot(V, N), 0.0), 5.0);
          vec3 col = mix(uDeep, uSky, clamp(fres*0.9 + 0.05, 0.0, 1.0));
          // riflesso speculare del sole + alone
          vec3 R = reflect(-V, N);
          float sd = max(dot(R, uSunDir), 0.0);
          float spec = pow(sd, 700.0);
          float sheen = pow(sd, 42.0);
          col += uSunColor * (spec * 3.5 + sheen * 0.16);
          // scintillio: sparkle rumoroso sui picchi d'onda
          float sp = fract(sin(dot(floor(vWorld.xz*3.0), vec2(12.9898,78.233)))*43758.5453);
          float glint = step(0.985, sp) * spec * 8.0;
          col += uSunColor * glint;
          // schiuma attorno a pilastri e coste
          float foam = 0.0;
          for (int i = 0; i < ${FOAM_N}; i++) {
            vec4 s = uFoam[i];
            if (s.w <= 0.001) continue;
            float d = distance(vWorld.xz, s.xy);
            float ring = exp(-pow((d - s.z) / 2.6, 2.0));
            float anim = 0.55 + 0.45 * sin(d * 2.2 - uTime * 3.2 + s.z * 0.7);
            foam += ring * anim * s.w;
          }
          foam = clamp(foam, 0.0, 1.0);
          // schiuma diffusa lontano dalla riva
          col = mix(col, vec3(0.90, 0.95, 0.97), foam * 0.85);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.ocean = new THREE.Mesh(geo, mat);
    this.ocean.position.y = -40;
    this.ocean.frustumCulled = false;
    this.scene.add(this.ocean);
  }

  // aggiorna gli spot di schiuma (pilastri del rail + isole)
  _updateFoam(playerS) {
    if (!this._foamVecs) return;
    const spots = [];
    // pilastri del binario
    if (this.track.foamSpots) {
      for (const p of this.track.foamSpots) {
        if (Math.abs(p.s - playerS) < 700) spots.push(p);
      }
    }
    // isole: offset locali -> mondo
    if (this.islands && this._islandOffsets) {
      const base = this.islands.position;
      for (const o of this._islandOffsets) {
        spots.push({ x: base.x + o.dx, z: base.z + o.dz, r: o.r, w: 0.8 });
      }
    }
    // riempie le prime N slot, azzera il resto
    const n = Math.min(spots.length, this._foamVecs.length);
    for (let i = 0; i < n; i++) {
      const s = spots[i], v = this._foamVecs[i];
      v.set(s.x, s.z, s.r * 0.9, Math.min(1, s.w ?? 0.9));
    }
    for (let i = n; i < this._foamVecs.length; i++) this._foamVecs[i].set(0, 0, 0, 0);
  }

  // ---------------- nuvole volumetriche (cluster di sprite) ----------------
  _buildClouds() {
    this.clouds = [];
    const N = this.theme === 'space' ? 5 : 18;
    for (let i = 0; i < N; i++) {
      const cl = new THREE.Group();
      const puffs = 3 + Math.floor(Math.random() * 3);
      for (let j = 0; j < puffs; j++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({
          map: this.glowTex,
          color: this.theme === 'ice' ? 0xf4faff : this.theme === 'neon' ? 0x8fa8c8 : 0xffffff,
          transparent: true,
          opacity: 0.32 + Math.random() * 0.3,
          depthWrite: false, fog: false,
        }));
        const sc = 34 + Math.random() * 55;
        sp.scale.set(sc * (1.3 + Math.random() * 0.5), sc * 0.52, 1);
        sp.position.set((Math.random() - 0.5) * 90, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 40);
        cl.add(sp);
      }
      const a = Math.random() * Math.PI * 2;
      const r = 120 + Math.random() * 480;
      this.clouds.push({
        g: cl, phase: Math.random() * Math.PI * 2,
        ox: Math.cos(a) * r, oz: Math.sin(a) * r,
        oy: 55 + Math.random() * 70, spin: 0.004 + Math.random() * 0.006,
      });
      this.scene.add(cl);
    }
  }

  // ---------------- rocce fotorealistiche: geomoetrie rumore-ridge condivise ----------------
  // Icosahedron detail-3 (~1280 facce) deformato da rumore ridged multifrattale:
  // creste aguzze, fessure e spigoli erosi — niente piu' sfaccettature flat.
  _rockVariants() {
    if (this._rv) return this._rv;
    const noise = new SimplexNoise({ random: Math.random });
    this._rv = [];
    for (let v = 0; v < 4; v++) {
      const geo = new THREE.IcosahedronGeometry(1, 3);
      const pos = geo.attributes.position;
      const seed = v * 13.7 + 3.1;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        // multifrattale: larga deformazione + dettaglio fine + termine "ridge"
        const broad = noise.noise3d(x * 1.3 + seed, y * 1.3, z * 1.3);
        const fine = noise.noise3d(x * 3.4 - seed * 0.7, y * 3.4, z * 3.4);
        const ridge = 1 - Math.abs(noise.noise3d(x * 2.2 + seed * 2, y * 2.2, z * 2.2));
        const d = 1 + (broad * 0.30 + fine * 0.14 + ridge * 0.22);
        pos.setXYZ(i, x * d, y * d * 0.8, z * d);
      }
      geo.computeVertexNormals(); // smooth shading: zero faccette piatte
      this._rv.push(geo);
    }
    return this._rv;
  }

  _rockMats() {
    if (!this._rm) {
      const rm = rockMaps(512);
      const mk = (tint) => new THREE.MeshStandardMaterial({
        map: rm.map, normalMap: rm.normalMap, roughnessMap: rm.roughnessMap,
        color: tint, roughness: 1.0, metalness: 0.03, envMapIntensity: 0.5,
      });
      this._rm = [mk(0x8f9784), mk(0x7e7a6e)];
    }
    return this._rm;
  }

  // ---------------- isole lontane: terreno noise-displaced con vertex colors ----------------
  _islandGeometry(seed, radius, height) {
    const noise = new SimplexNoise({ random: Math.random });
    const geo = new THREE.CylinderGeometry(radius, radius * 0.55, height, 56, 14, false);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cSand = new THREE.Color(0xd9c491), cRock = new THREE.Color(0x5f6b60),
          cGrass = new THREE.Color(this.theme === 'ice' ? 0x9fc4d4 : 0x4d8a52),
          cBasalt = new THREE.Color(0x2e3438);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const h = (y + height / 2) / height; // 0 base -> 1 cima
      const n = noise.noise3d(x * 0.045 + seed, y * 0.05, z * 0.045) * 0.5
              + noise.noise3d(x * 0.12, y * 0.1 + seed, z * 0.12) * 0.22;
      const ridge = 1 + n * (0.35 + h * 0.5);
      x *= ridge; z *= ridge;
      y += n * height * 0.22 * (1 - h * 0.4);
      // tornitura della cima
      if (h > 0.75) { const k = 1 - (h - 0.75) * 2.2; x *= k; z *= k; }
      pos.setXYZ(i, x, y, z);
      // colore per quota/pendenza: sabbia bassa, roccia a strati, erba/muschio in alto
      const yn = (y + height / 2) / height;
      if (yn < 0.16) c.copy(cSand);
      else if (yn < 0.34) c.copy(cRock).lerp(cBasalt, noise.noise3d(x * 0.2, y * 0.2, z * 0.2) * 0.5 + 0.5);
      else c.copy(cGrass).lerp(cRock, THREE.MathUtils.clamp((yn - 0.34) * 2.2, 0, 0.65));
      const shade = 0.85 + 0.3 * (noise.noise3d(x * 0.3, y * 0.3, z * 0.3) * 0.5 + 0.5);
      colors[i * 3] = c.r * shade; colors[i * 3 + 1] = c.g * shade; colors[i * 3 + 2] = c.b * shade;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  _buildIslands() {
    if (!this.isCoastal) { this.islands = null; return; }
    this.islands = new THREE.Group();
    // roccia PBR: albedo + normal + roughness procedurali, moltiplicati dai vertex colors
    const rock = rockMaps(512);
    const mat = new THREE.MeshPhysicalMaterial({
      vertexColors: true, map: rock.map, normalMap: rock.normalMap,
      roughnessMap: rock.roughnessMap, roughness: 1.0, metalness: 0.02,
      envMapIntensity: 0.55, clearcoat: 0.12, clearcoatRoughness: 0.55,
    });
    const N = 14;
    this._islandOffsets = [];
    const geos = [0, 1, 2].map(s => this._islandGeometry(100 + s * 17, 30, 26 + s * 7));
    for (let i = 0; i < N; i++) {
      const geo = geos[i % 3];
      const isl = new THREE.Mesh(geo, mat);
      const sc = 0.8 + Math.random() * 1.7;
      isl.scale.set(sc * (0.9 + Math.random() * 0.3), sc * (0.8 + Math.random() * 0.5), sc);
      isl.rotation.y = Math.random() * Math.PI * 2;
      const a = (i / N) * Math.PI * 2 + Math.random() * 0.4;
      const r = 430 + Math.random() * 260;
      // -44..-38: la base della gabbia resta sempre sotto il pelo dell'oceano
      // (livello locale -40), la cima affiora
      isl.position.set(Math.cos(a) * r, -44 + Math.random() * 6, Math.sin(a) * r);
      this.islands.add(isl);
      // ricorda offset locale per lo schiumaggio
      this._islandOffsets.push({ dx: Math.cos(a) * r, dz: Math.sin(a) * r, r: 30 * sc, w: 0.75 });
    }
    this.scene.add(this.islands);
  }

  // ---------------- foschia bassa sull'oceano ----------------
  _buildMist() {
    if (!this.isCoastal) { this.mists = null; return; }
    this.mists = [];
    for (let i = 0; i < 10; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glowTex, color: 0xdff2fa, transparent: true,
        opacity: 0.10 + Math.random() * 0.08, depthWrite: false, fog: false,
      }));
      const sc = 120 + Math.random() * 160;
      sp.scale.set(sc, sc * 0.28, 1);
      const a = Math.random() * Math.PI * 2;
      const r = 60 + Math.random() * 380;
      this.mists.push({
        sp, ox: Math.cos(a) * r, oz: Math.sin(a) * r, phase: Math.random() * Math.PI * 2,
        oy: -36 + Math.random() * 10, spin: (Math.random() - 0.5) * 0.004,
      });
      this.scene.add(sp);
    }
  }

  // ---------------- paesaggio alpino realistico ----------------
  _buildAlpineBackdrop() {
    this.mountainRing = new THREE.Group();
    const mtnRock = rockMaps(512);
    const rockMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, vertexColors: true, map: mtnRock.map,
      normalMap: mtnRock.normalMap, roughnessMap: mtnRock.roughnessMap,
      roughness: 1.0, metalness: 0.02, envMapIntensity: 0.4,
      clearcoat: 0.1, clearcoatRoughness: 0.6,
    });
    // Catene montuose con profili irregolari e fasce di neve integrate nella mesh.
    const peakNoise = new SimplexNoise({ random: Math.random });
    const makePeak = (radius, height, width, seed) => {
      const geo = new THREE.ConeGeometry(width, height, 11, 5);
      const pos = geo.attributes.position;
      const colors = [];
      // palette per tema: verde costiero per arcipelaghi, neve per ghiaccio, grigio per spazio
      const coastal = this.isCoastal && this.theme !== 'ice';
      const cRockA = coastal ? new THREE.Color(0x4d6a4c) : new THREE.Color(this.theme === 'ice' ? 0x7d97a4 : 0x515e5c);
      const cRockB = coastal ? new THREE.Color(0x86a184) : new THREE.Color(this.theme === 'ice' ? 0xb9cdd4 : 0x89918a);
      const cSnow = coastal ? new THREE.Color(0xe9e2c4) : new THREE.Color(this.theme === 'ice' ? 0xf4fafd : 0xe4e9e7);
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const h = (y + height * 0.5) / height;
        const angle = Math.atan2(z, x);
        const jag = 1 + 0.12 * Math.sin(angle * 3 + seed) + 0.07 * Math.cos(angle * 7 - seed * 0.7);
        x *= jag; z *= jag;
        if (h < 0.9) {
          // rilievo multifrattale: creste e vallate credibili
          const nn = peakNoise.noise3d(angle * 2.6 + seed, h * 5.0 - seed * 0.4, 0);
          const nn2 = peakNoise.noise3d(angle * 6.0 - seed, h * 11.0 + seed, 0);
          const disp = (nn * 0.65 + nn2 * 0.35) * (1 - h) * width * 0.55;
          const ca = Math.cos(angle), sa = Math.sin(angle);
          x += ca * disp + Math.sin(seed + i * 1.71) * 1.5;
          z += sa * disp + Math.cos(seed * 2 + i * 1.31) * 1.5;
          y += nn * height * 0.05 * (1 - h);
        }
        pos.setXYZ(i, x, y, z);
        const shade = 0.78 + 0.2 * (0.5 + 0.5 * Math.sin(angle * 2.7 + seed));
        let color = cRockA.clone().lerp(cRockB, Math.max(0, Math.min(1, h * 0.55 + shade * 0.25)));
        if (h > 0.70 + 0.045 * Math.sin(angle * 4 + seed)) color.lerp(cSnow, Math.min(1, (h - 0.68) * 5.2));
        colors.push(color.r, color.g, color.b);
      }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      return geo;
    };
    // Tre fasce danno profondità: dorsali lontane, cime principali e colline intermedie.
    for (let ring = 0; ring < 3; ring++) {
      const count = ring === 0 ? 34 : 24;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + ring * 0.08;
        const radius = (ring === 0 ? 560 : ring === 1 ? 390 : 255) + Math.random() * (ring === 0 ? 170 : 100);
        const height = ring === 0 ? 125 + Math.random() * 130 : ring === 1 ? 105 + Math.random() * 160 : 55 + Math.random() * 75;
        const width = ring === 0 ? 95 + Math.random() * 65 : ring === 1 ? 65 + Math.random() * 75 : 55 + Math.random() * 55;
        const peak = new THREE.Mesh(makePeak(radius, height, width, i * 1.7 + ring * 9), rockMat);
        // la base deve affondare SOTTO l'oceano (che segue il rail a railY-40):
        // -55 + 0.4h garantisce bottom < -56 per ogni altezza, sempre sommerso
        peak.position.set(Math.cos(a) * radius, -55 + height * 0.40, Math.sin(a) * radius);
        peak.rotation.y = Math.random() * Math.PI;
        peak.scale.set(1, 0.85 + Math.random() * 0.45, 0.7 + Math.random() * 0.45);
        peak.castShadow = false;
        peak.receiveShadow = true;
        this.mountainRing.add(peak);
      }
    }
    this.scene.add(this.mountainRing);

    const bark = barkMaps(256);
    const grass = grassMaps(512);
    this.treeMaterials = {
      trunk: new THREE.MeshStandardMaterial({
        color: 0xb99b78, map: bark.map, roughness: 0.95, metalness: 0,
      }),
      pine1: new THREE.MeshStandardMaterial({
        color: 0x9fc4a8, map: grass.map, roughness: 0.9, metalness: 0,
      }),
      pine2: new THREE.MeshStandardMaterial({
        color: 0x7fae8e, map: grass.map, roughness: 0.9, metalness: 0,
      }),
      pine3: new THREE.MeshStandardMaterial({
        color: 0xb7d4ae, map: grass.map, roughness: 0.9, metalness: 0,
      }),
      rock: new THREE.MeshStandardMaterial({
        color: 0xa8b0a4, map: mtnRock.map, normalMap: mtnRock.normalMap,
        roughnessMap: mtnRock.roughnessMap, roughness: 1, metalness: 0.02,
      }),
    };
    this.treeGeometries = {
      trunk: new THREE.CylinderGeometry(0.16, 0.34, 5.5, 7),
      low: new THREE.ConeGeometry(2.8, 6.4, 8),
      mid: new THREE.ConeGeometry(2.25, 6.0, 8),
      top: new THREE.ConeGeometry(1.55, 5.5, 8),
      rock: this._rockVariants()[2],
    };
  }

  _decorAlpine(s, lateral, pick) {
    const group = new THREE.Group();
    if (pick <= 2) {
      const scale = 0.78 + Math.random() * 0.78;
      const height = 13 + Math.random() * 10;
      const trunk = new THREE.Mesh(this.treeGeometries.trunk, this.treeMaterials.trunk);
      trunk.position.y = 2.7;
      trunk.scale.setScalar(scale);
      trunk.userData.shared = true;
      trunk.castShadow = true;
      group.add(trunk);
      const tiers = [
        [this.treeGeometries.low, height * 0.31, this.treeMaterials.pine1],
        [this.treeGeometries.mid, height * 0.49, this.treeMaterials.pine2],
        [this.treeGeometries.top, height * 0.68, this.treeMaterials.pine1],
      ];
      for (let j = 0; j < tiers.length; j++) {
        const [geo, y, mat] = tiers[j];
        const foliage = new THREE.Mesh(geo, mat);
        foliage.position.set((Math.random() - 0.5) * 0.45, y, (Math.random() - 0.5) * 0.35);
        foliage.scale.set(scale * (0.88 + Math.random() * 0.22), scale * (0.95 + Math.random() * 0.22), scale * (0.88 + Math.random() * 0.22));
        foliage.rotation.y = Math.random() * 0.5;
        foliage.userData.shared = true;
        foliage.castShadow = true;
        foliage.receiveShadow = true;
        group.add(foliage);
      }
      // Piccoli rami laterali spezzano la sagoma troppo geometrica.
      for (let j = 0; j < 3; j++) {
        const branch = new THREE.Mesh(this.treeGeometries.top, this.treeMaterials.pine3);
        const a = j * Math.PI * 2 / 3 + Math.random();
        branch.position.set(Math.cos(a) * 1.0 * scale, height * (0.35 + j * 0.1), Math.sin(a) * 1.0 * scale);
        branch.scale.set(0.42 * scale, 0.58 * scale, 0.42 * scale);
        branch.rotation.z = Math.cos(a) * -0.18;
        branch.userData.shared = true;
        branch.castShadow = true;
        group.add(branch);
      }
      group.scale.setScalar(0.9 + Math.random() * 0.45);
    } else {
      const rock = new THREE.Mesh(this.treeGeometries.rock, this.treeMaterials.rock);
      rock.scale.set((1.3 + Math.random()) * 2.2, (0.7 + Math.random() * 0.8) * 2.2, (1 + Math.random()) * 2.2);
      rock.rotation.set(Math.random(), Math.random() * 3, Math.random());
      rock.position.y = 1.5;
      rock.castShadow = true;
      rock.receiveShadow = true;
      rock.userData.shared = true;
      group.add(rock);
    }
    const f = this.track.sample(s, this.track._out);
    group.position.copy(f.pos).addScaledVector(f.right, lateral);
    group.position.y = f.pos.y - 25;
    group.rotation.y = Math.random() * Math.PI * 2;
    this.scene.add(group);
    this.items.push({ s, group, update: null });
  }

  // ---------------- particelle ambientali (neve, stelle cadenti, polvere) ----------------
  _buildAmbientPoints() {
    if (this.theme === 'ice') {
      const N = 500;
      const pos = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 80;
        pos[i * 3 + 1] = Math.random() * 40;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 80;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.snow = new THREE.Points(g, new THREE.PointsMaterial({
        color: 0xffffff, size: 0.35, transparent: true, opacity: 0.85, depthWrite: false,
      }));
      this.snow.frustumCulled = false;
      this.scene.add(this.snow);
    }
    if (this.theme === 'space') {
      // nebulosa: grandi sprite sfumati colorati
      this.nebulas = [];
      const cols = [0xff5ad0, 0x41f0ff, 0xb07dff, 0x2effa8];
      for (let i = 0; i < 6; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({
          map: this.glowTex, color: cols[i % 4], transparent: true, opacity: 0.16,
          blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
        }));
        s.scale.setScalar(300 + Math.random() * 300);
        s.position.set((Math.random() - 0.5) * 800, 80 + Math.random() * 200, -300 - Math.random() * 500);
        this.scene.add(s);
        this.nebulas.push(s);
      }
    }
  }

  // ---------------- decorazioni per tema ----------------
  _placeAt(s, lateral, builder) {
    const f = this.track.sample(s, this.track._out);
    const g = builder(f, lateral);
    if (!g) return;
    g.position.copy(f.pos).addScaledVector(f.right, lateral);
    // ancoraggio: il terreno del tema spazio e' a f.pos.y - 30 -> interra la base
    g.position.y = f.pos.y - 30.3;
    g.rotation.y = Math.random() * Math.PI * 2;
    this.scene.add(g);
    this.items.push({ s, group: g, update: g.userData.update || null });
  }

  _spawnDecor(s) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const lat = side * (13 + Math.random() * 36);
    if (this.isCoastal) {
      // arcipelago: scogliere, pale eoliche, ponti di legno, palme
      this._decorIsles(s, lat, Math.floor(Math.random() * 5));
      if (Math.random() < 0.6) {
        this._decorIsles(s + 4 + Math.random() * 8, -side * (15 + Math.random() * 34), Math.floor(Math.random() * 5));
      }
      return;
    }
    if (this.theme === 'neon') this._decorNeon(s, lat, Math.floor(Math.random() * 5));
    else if (this.theme === 'ice') this._decorIce(s, lat, Math.floor(Math.random() * 5));
    else if (this.theme === 'space') this._decorSpace(s, lat, Math.floor(Math.random() * 5));
    else this._decorAlpine(s, lat, Math.floor(Math.random() * 5));
    if (Math.random() < 0.72) {
      const otherSide = -side * (15 + Math.random() * 38);
      if (this.theme === 'neon') this._decorNeon(s + 3 + Math.random() * 7, otherSide, Math.floor(Math.random() * 5));
      else if (this.theme === 'ice') this._decorIce(s + 3 + Math.random() * 7, otherSide, Math.floor(Math.random() * 5));
      else if (this.theme === 'space') this._decorSpace(s + 3 + Math.random() * 7, otherSide, Math.floor(Math.random() * 5));
      else this._decorAlpine(s + 3 + Math.random() * 7, otherSide, Math.floor(Math.random() * 5));
    }
  }

  // ---------------- decorazioni costiere (arcipelago) ----------------
  // posizionate rispetto al livello dell'oceano (f.pos.y - 40) o del rail
  _decorIsles(s, lat, pick) {
    const f = this.track.sample(s, this.track._out);
    const seaY = f.pos.y - 40;
    const railY = f.pos.y;
    const put = (g, y, yaw, lateral = lat) => {
      g.position.copy(f.pos).addScaledVector(f.right, lateral);
      g.position.y = y;
      g.rotation.y = yaw !== undefined ? yaw : Math.random() * Math.PI * 2;
      this.scene.add(g);
      this.items.push({ s, group: g, update: g.userData.update || null });
    };
    const m = this.map;
    const metal = this._mat(this.theme === 'neon' ? 0x8a93b8 : 0x9aa8a4, { metal: 0.75, rough: 0.4 });
    const darkMetal = this._mat(0x3c474d, { metal: 0.7, rough: 0.5 });
    const rockA = this._mat(this.theme === 'ice' ? 0x6a8296 : 0x6f7a68, { rough: 1, metal: 0 });
    const rockB = this._mat(this.theme === 'ice' ? 0x8fa9b8 : 0x8b957f, { rough: 1, metal: 0 });
    const grass = this._mat(this.theme === 'ice' ? 0xdfeef5 : 0x4e8a4a, { rough: 1, metal: 0 });
    const sand = this._mat(0xe0cfa0, { rough: 1, metal: 0 });
    const wood = this._mat(0x8a6a42, { rough: 0.95, metal: 0 });
    const woodDark = this._mat(0x5f4527, { rough: 0.95, metal: 0 });
    const trunk = this._mat(0x7a5a36, { rough: 1, metal: 0 });
    const leaf = this._mat(this.theme === 'ice' ? 0x7fb8c9 : 0x2f7a3d, { rough: 1, metal: 0 });

    if (pick === 0) {
      // turbina eolica: pilone INFRADANATO nel fondale, navicella + rotore
      const t = new THREE.Group();
      const H = 22 + Math.random() * 8;
      const poleH = H + 12;                    // eccede il pelo dell'acqua
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.9, poleH, 8), metal);
      pole.position.y = poleH / 2 - 12;        // base a -12 sotto il pelo d'acqua
      pole.castShadow = true; t.add(pole);
      // plinto di cemento sul fondale + fusto pieno fino al pelo dell'acqua:
      // la turbina nasce dal fondale, MAI da un disco galleggiante
      const footing = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.8, 4.5, 8), darkMetal);
      footing.position.y = -10.5; t.add(footing);
      // colletto di calcestruzzo all'altezza del pelo d'acqua (linea di galleggiamento)
      const caisson = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.5, 5.0, 10), this._mat(0x8b8d86, { rough: 0.9, metal: 0.05 }));
      caisson.position.y = -2.5; t.add(caisson);
      const nac = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 2.2), metal);
      nac.position.set(0, H, 0.6); t.add(nac);
      const rotor = new THREE.Group();
      rotor.position.set(0, H, -0.6);
      for (let i = 0; i < 3; i++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.5, 0.14), this._mat(0xe8ecef, { rough: 0.5, metal: 0.3 }));
        b.position.y = 3.4;
        const holder = new THREE.Group();
        holder.rotation.z = (i / 3) * Math.PI * 2;
        holder.add(b);
        rotor.add(holder);
      }
      const hub = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), darkMetal);
      rotor.add(hub);
      t.add(rotor);
      t.userData.update = (tt) => { rotor.rotation.z = tt * 1.1; };
      put(t, seaY, Math.random() * Math.PI * 2);
    } else if (pick === 1) {
      // spira rocciosa: rocce reali smooth-shaded con PBR, ancorate al fondale
      const c = new THREE.Group();
      const rv = this._rockVariants();
      const rm = this._rockMats();
      // base rocciosa sul fondale: ampia e profonda, niente rocce sospese
      const base = new THREE.Mesh(rv[(pick * 7 + 1) % 4], rm[1]);
      base.position.y = -8; base.scale.set(13 + Math.random() * 5, 7.5, 10 + Math.random() * 4);
      base.rotation.set(Math.random(), Math.random() * 3, Math.random());
      c.add(base);
      const n = 4 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const r = new THREE.Mesh(rv[i % 4], rm[i % 2]);
        const y = i * (6 + Math.random() * 2.5) - 4;
        const rs = 3.5 + Math.random() * 4;
        r.position.set((Math.random() - 0.5) * 5, y, (Math.random() - 0.5) * 5);
        r.scale.set(rs * (0.8 + Math.random() * 0.4), rs * (1.3 + Math.random() * 0.8), rs * (0.8 + Math.random() * 0.4));
        r.rotation.set(Math.random(), Math.random() * 3, Math.random());
        r.castShadow = true; r.receiveShadow = true;
        c.add(r);
      }
      put(c, seaY, Math.random() * Math.PI * 2);
    } else if (pick === 2) {
      // ponte di legno che scorre parallelo al rail
      const b = new THREE.Group();
      const len = 11 + Math.random() * 5;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.18, len), wood);
      deck.position.y = 0; deck.castShadow = true; deck.receiveShadow = true; b.add(deck);
      // assi
      for (let i = 0; i < 7; i++) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.06, 0.5), woodDark);
        plank.position.set(0, 0.12, -len / 2 + 1 + i * (len - 2) / 6);
        b.add(plank);
      }
      // parapetti
      for (const sx of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, len), woodDark);
        rail.position.set(sx * 1.15, 1.0, 0); b.add(rail);
        for (let i = 0; i < 4; i++) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), woodDark);
          post.position.set(sx * 1.15, 0.5, -len / 2 + 1 + i * (len - 2) / 3);
          b.add(post);
        }
      }
      // pali in cemento fino al fondale: il ponte non resta sospeso
      const seaDepth = (railY - 2.6) - seaY; // ~37m fino al pelo dell'acqua
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, seaDepth + 8, 7), darkMetal);
        leg.position.set(sx * 0.9, -seaDepth / 2 - 4, sz * len * 0.32);
        b.add(leg);
      }
      const bridgeLat = Math.sign(lat || 1) * (4.2 + Math.random() * 2.2);
      put(b, railY - 2.6, Math.atan2(f.tan.x, f.tan.z), bridgeLat);
    } else if (pick === 3) {
      // isoletta con palma: roccia sommersa sotto la sabbia, non un disco piatto
      const p = new THREE.Group();
      const skirt = new THREE.Mesh(new THREE.ConeGeometry(3.6, 4.5, 8), rockA);
      skirt.position.y = -1.4; skirt.rotation.x = Math.PI; p.add(skirt);
      const isle = new THREE.Mesh(new THREE.SphereGeometry(3.4, 10, 7), sand);
      isle.scale.set(1.4, 0.42, 1.4); isle.position.y = 0.15; p.add(isle);
      const trunkM = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.3, 5.5, 6), trunk);
      trunkM.position.set(0, 3, 0); trunkM.rotation.z = 0.12; trunkM.castShadow = true; p.add(trunkM);
      for (let i = 0; i < 5; i++) {
        const fr = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.8, 4), leaf);
        const a = (i / 5) * Math.PI * 2;
        fr.position.set(Math.cos(a) * 1.3, 5.6, Math.sin(a) * 1.3);
        fr.rotation.set(Math.sin(a) * 1.2, 0, -Math.cos(a) * 1.2 + Math.PI);
        fr.scale.z = 0.35;
        p.add(fr);
      }
      const nut = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), this._mat(0x6a4a22, { rough: 1 }));
      nut.position.y = 5.3; p.add(nut);
      put(p, seaY + 0.5, Math.random() * Math.PI * 2);
    } else {
      // banchina di carico: casse e barili vicino al rail
      const d = new THREE.Group();
      const n = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const crate = new THREE.Mesh(
          new THREE.BoxGeometry(0.9 + Math.random() * 0.5, 0.9 + Math.random() * 0.4, 0.9),
          i % 2 ? wood : woodDark);
        crate.position.set((Math.random() - 0.5) * 1.4, 0.5, (Math.random() - 0.5) * 1.4);
        crate.rotation.y = Math.random();
        crate.castShadow = true; d.add(crate);
      }
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 1.0, 10), woodDark);
      barrel.position.set(1.2, 0.5, 0.6); d.add(barrel);
      // piattaforma galleggante ancorata al fondale: la banchina e' sul mare
      const platform = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.3, 3.6), woodDark);
      platform.position.y = -0.25; d.add(platform);
      for (const px of [-1.8, 1.8]) for (const pz of [-1.5, 1.5]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 10, 6), woodDark);
        post.position.set(px, -5, pz); d.add(post);
      }
      const dockLat = Math.sign(lat || 1) * (3.4 + Math.random() * 1.6);
      put(d, seaY + 0.4, Math.random() * Math.PI * 2, dockLat);
    }
  }

  // --- carnevale ---
  _decorCarnival(s, lat, pick) {
    const nc = this.map.neonColors;
    if (pick === 0) {
      // ruota panoramica
      const wheel = new THREE.Group();
      const rim = new THREE.Mesh(new THREE.TorusGeometry(9, 0.5, 8, 24), this._mat(nc[0], { emissive: nc[0], emissiveIntensity: 0.7 }));
      wheel.add(rim);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 18, 5), this._mat(0xdddddd, { metal: 0.8, rough: 0.3 }));
        spoke.rotation.z = a;
        wheel.add(spoke);
        const gond = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), this._mat(nc[i % 4], { emissive: nc[i % 4], emissiveIntensity: 0.5 }));
        gond.position.set(Math.cos(a) * 9, Math.sin(a) * 9, 0);
        wheel.add(gond);
      }
      const legMat = this._mat(0x554466, { metal: 0.6 });
      for (const sx of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 12, 6), legMat);
        leg.position.set(sx * 4, -6, 0); leg.rotation.z = sx * 0.5;
        wheel.add(leg);
      }
      wheel.userData.update = (t) => { wheel.rotation.z = t * 0.25; };
      this._placeAt(s, lat * 1.6, () => wheel);
    } else if (pick === 1) {
      // giostra
      const car = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 4, 1.4, 10), this._mat(0x8844aa, { emissive: 0x441166, emissiveIntensity: 0.4 }));
      base.position.y = 0.7;
      car.add(base);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.4, 2.6, 10), this._mat(nc[1], { emissive: nc[1], emissiveIntensity: 0.5 }));
      roof.position.y = 4.6;
      car.add(roof);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 5, 6), this._mat(0xffd32a, { emissive: 0xffd32a, emissiveIntensity: 0.8 }));
      pole.position.y = 3.4; car.add(pole);
      const horses = new THREE.Group();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const h = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.6, 5), this._mat(nc[(i + 2) % 4], { emissive: nc[(i + 2) % 4], emissiveIntensity: 0.6 }));
        h.position.set(Math.cos(a) * 2.4, 2.4, Math.sin(a) * 2.4);
        horses.add(h);
      }
      car.add(horses);
      car.userData.update = (t) => { horses.rotation.y = t * 1.4; roof.rotation.y = t * 0.3; };
      this._placeAt(s, lat, () => car);
    } else if (pick === 2) {
      // tendone colorato
      const tent = new THREE.Group();
      const cone = new THREE.Mesh(new THREE.ConeGeometry(4, 6, 8), this._mat(nc[2 % 4], { emissive: nc[2 % 4], emissiveIntensity: 0.35 }));
      cone.position.y = 3;
      tent.add(cone);
      const flag = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), this._basic(0xffffff));
      flag.position.y = 6.4;
      tent.add(flag);
      tent.userData.update = (t) => { flag.position.y = 6.4 + Math.sin(t * 3) * 0.3; };
      this._placeAt(s, lat, () => tent);
    } else if (pick === 3) {
      // palo luce con sfera luminosa
      const pole = new THREE.Group();
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 12, 6), this._mat(0x333344, { metal: 0.7 }));
      p.position.y = 6;
      pole.add(p);
      const bulb = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: nc[Math.floor(Math.random() * 4)], transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      bulb.scale.setScalar(4);
      bulb.position.y = 12.4;
      pole.add(bulb);
      pole.userData.update = (t) => { bulb.material.opacity = 0.7 + Math.sin(t * 4 + s) * 0.3; };
      this._placeAt(s, lat, () => pole);
    } else {
      // arco luminoso
      const arch = new THREE.Group();
      const torus = new THREE.Mesh(new THREE.TorusGeometry(7, 0.35, 8, 20, Math.PI), this._mat(nc[3 % 4], { emissive: nc[3 % 4], emissiveIntensity: 0.9 }));
      torus.position.y = 0;
      arch.add(torus);
      for (let i = 0; i < 5; i++) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), this._basic(nc[i % 4]));
        const a = (i / 4) * Math.PI;
        b.position.set(Math.cos(a) * 7, Math.sin(a) * 7, 0);
        arch.add(b);
      }
      this._placeAt(s, lat * 0.8, () => arch);
    }
  }

  // --- neon notturno ---
  _decorNeon(s, lat, pick) {
    const nc = this.map.neonColors;
    if (pick === 0) {
      // edificio con finestre al neon
      const b = new THREE.Group();
      const w = 8 + Math.random() * 8, h = 14 + Math.random() * 22;
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.7), this._mat(0x140a2e, { rough: 0.9 }));
      body.position.y = h / 2 - 24 * 0; // posizionato da _placeAt
      body.position.y = h / 2;
      b.add(body);
      // finestre emissive
      const winGeo = new THREE.PlaneGeometry(0.8, 1);
      const winMat = this._basic(nc[0]);
      for (let i = 0; i < 14; i++) {
        const win = new THREE.Mesh(winGeo, Math.random() < 0.5 ? winMat : this._basic(nc[1]));
        win.position.set((Math.random() - 0.5) * (w - 1.5), 2 + Math.random() * (h - 4), w * 0.36);
        b.add(win);
      }
      // bordo neon superiore
      const edge = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.4, w * 0.74), this._mat(nc[1], { emissive: nc[1], emissiveIntensity: 1.4 }));
      edge.position.y = h;
      b.add(edge);
      this._placeAt(s, lat * 1.4, () => b);
    } else if (pick === 1) {
      // porta neon (torus)
      const gate = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(8, 0.4, 8, 24), this._mat(nc[2 % 4], { emissive: nc[2 % 4], emissiveIntensity: 1.2 }));
      gate.add(ring);
      const inner = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.15, 6, 24), this._basic(nc[0], { opacity: 0.7, additive: true }));
      gate.add(inner);
      gate.userData.update = (t) => { inner.rotation.z = t * 0.8; };
      this._placeAt(s, lat * 0.7, () => gate);
    } else if (pick === 2) {
      // pilastro neon
      const pil = new THREE.Group();
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 16, 6), this._mat(0x1a1030, { metal: 0.7 }));
      p.position.y = 8 - 16; // _placeAt porta a ground; aggiustiamo sotto
      p.position.y = 0;
      pil.add(p);
      const strip = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 15, 6), this._mat(nc[3 % 4], { emissive: nc[3 % 4], emissiveIntensity: 1.6 }));
      strip.position.y = 0;
      pil.add(strip);
      pil.userData.update = (t) => { strip.material.emissiveIntensity = 1.2 + Math.sin(t * 5 + s) * 0.6; };
      this._placeAt(s, lat, () => pil);
    } else if (pick === 3) {
      // piramide neon
      const pyr = new THREE.Group();
      const cone = new THREE.Mesh(new THREE.ConeGeometry(6, 14, 4), this._mat(0x1a0b3a, { metal: 0.5, rough: 0.4 }));
      cone.position.y = 7 - 24;
      cone.position.y = 0;
      pyr.add(cone);
      const tip = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: nc[0], transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      tip.scale.setScalar(6); tip.position.y = 7;
      pyr.add(tip);
      pyr.userData.update = (t) => { tip.material.opacity = 0.6 + Math.sin(t * 6 + s * 2) * 0.4; };
      this._placeAt(s, lat * 1.5, () => pyr);
    } else {
      // fontana di luci: sfera scintillante
      const orb = new THREE.Group();
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(2.4, 0), this._mat(nc[1], { emissive: nc[1], emissiveIntensity: 2 }));
      core.position.y = 6;
      orb.add(core);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: nc[1], transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.scale.setScalar(14); glow.position.y = 6;
      orb.add(glow);
      orb.userData.update = (t) => { core.rotation.y = t; core.rotation.x = t * 0.7; glow.material.opacity = 0.4 + Math.sin(t * 3) * 0.15; };
      this._placeAt(s, lat, () => orb);
    }
  }

  // --- ghiaccio ---
  _decorIce(s, lat, pick) {
    const nc = this.map.neonColors;
    if (pick === 0) {
      // cristallo gigante
      const cr = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({
        color: 0xbfeaff, metalness: 0.1, roughness: 0.15,
        transparent: true, opacity: 0.75, emissive: 0x66ccff, emissiveIntensity: 0.4,
      });
      for (let i = 0; i < 4; i++) {
        const c = new THREE.Mesh(new THREE.OctahedronGeometry(1.4 + Math.random(), 0), mat);
        c.scale.y = 2.4 + Math.random() * 2;
        c.position.set((Math.random() - 0.5) * 3, c.scale.y * 0.9, (Math.random() - 0.5) * 3);
        c.rotation.y = Math.random() * 3;
        cr.add(c);
      }
      cr.userData.update = (t) => { cr.rotation.y = Math.sin(t * 0.4) * 0.2; };
      this._placeAt(s, lat, () => cr);
    } else if (pick === 1) {
      // pino innevato
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 2, 6), this._mat(0x6a4a2a));
      trunk.position.y = 1;
      tree.add(trunk);
      for (let i = 0; i < 3; i++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6 - i * 0.7, 2.6, 8), this._mat(0x2a7a5a, { rough: 0.9 }));
        cone.position.y = 2.6 + i * 1.7;
        tree.add(cone);
        const snow = new THREE.Mesh(new THREE.ConeGeometry(1.1 - i * 0.3, 0.8, 8), this._basic(0xffffff, { opacity: 0.85 }));
        snow.position.y = 3.4 + i * 1.7;
        tree.add(snow);
      }
      this._placeAt(s, lat, () => tree);
    } else if (pick === 2) {
      // igloo
      const ig = new THREE.Group();
      const dome = new THREE.Mesh(new THREE.SphereGeometry(3, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), this._mat(0xeaf6ff, { rough: 0.9 }));
      ig.add(dome);
      const door = new THREE.Mesh(new THREE.CircleGeometry(0.9, 10), this._mat(0x1a3a5a));
      door.position.set(0, 0.9, 2.95);
      ig.add(door);
      const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xffb060, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      lamp.scale.setScalar(2.5); lamp.position.set(0, 1.6, 3);
      ig.add(lamp);
      this._placeAt(s, lat * 1.3, () => ig);
    } else if (pick === 3) {
      // lanterna di ghiaccio
      const lan = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 7, 5), this._mat(0x3a6a8a, { metal: 0.7 }));
      pole.position.y = 3.5;
      lan.add(pole);
      const lampM = new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 0), this._mat(nc[0], { emissive: nc[0], emissiveIntensity: 2 }));
      lampM.position.y = 7.2;
      lan.add(lampM);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: nc[0], transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.scale.setScalar(5); glow.position.y = 7.2;
      lan.add(glow);
      lan.userData.update = (t) => { lampM.rotation.y = t * 2; glow.material.opacity = 0.5 + Math.sin(t * 4 + s) * 0.2; };
      this._placeAt(s, lat, () => lan);
    } else {
      // slitta decorativa
      const sleigh = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.8, 1.4), this._mat(nc[1], { emissive: nc[1], emissiveIntensity: 0.3 }));
      body.position.y = 0.8;
      sleigh.add(body);
      const runner = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.12, 6, 12, Math.PI), this._mat(0x8a6a3a, { metal: 0.8 }));
      runner.position.set(-0.8, 0.7, 0); runner.rotation.z = Math.PI / 2; runner.rotation.y = Math.PI / 2;
      sleigh.add(runner);
      const runner2 = runner.clone(); runner2.position.x = 0.8; sleigh.add(runner2);
      this._placeAt(s, lat * 1.2, () => sleigh);
    }
  }

  // --- spazio ---
  _decorSpace(s, lat, pick) {
    const nc = this.map.neonColors;
    if (pick === 0) {
      // pianeta con anelli
      const pl = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(4, 16, 12), new THREE.MeshStandardMaterial({
        color: nc[0], roughness: 0.7, emissive: nc[0], emissiveIntensity: 0.25,
      }));
      pl.add(body);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(7, 0.5, 8, 32), this._mat(nc[1], { emissive: nc[1], emissiveIntensity: 0.8 }));
      ring.rotation.x = Math.PI / 2.6;
      pl.add(ring);
      pl.userData.update = (t) => { pl.rotation.y = t * 0.2; ring.rotation.z = t * 0.4; };
      this._placeAt(s, lat * 1.7, () => pl);
    } else if (pick === 1) {
      // asteroide fluttuante
      const ast = new THREE.Group();
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(2.5 + Math.random() * 2, 0), this._mat(0x4a3a6a, { rough: 0.95 }));
      ast.add(rock);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: nc[3 % 4], transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.scale.setScalar(10);
      ast.add(glow);
      ast.userData.update = (t) => {
        ast.position.y += Math.sin(t * 1.5 + s) * 0.02;
        rock.rotation.x = t * 0.3; rock.rotation.y = t * 0.2;
      };
      this._placeAt(s, lat, () => ast);
    } else if (pick === 2) {
      // anello luminoso verticale (portale)
      const portal = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(9, 0.5, 8, 28), this._mat(nc[2 % 4], { emissive: nc[2 % 4], emissiveIntensity: 1.3 }));
      portal.add(ring);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(8.4, 24), new THREE.MeshBasicMaterial({
        color: nc[2 % 4], transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }));
      portal.add(disc);
      portal.userData.update = (t) => { disc.rotation.z = t * 0.5; };
      this._placeAt(s, lat * 0.8, () => portal);
    } else if (pick === 3) {
      // satellite / antenna
      const sat = new THREE.Group();
      const dish = new THREE.Mesh(new THREE.SphereGeometry(2, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2.5), this._mat(0xb0b0d0, { metal: 0.8, rough: 0.3 }));
      dish.rotation.x = Math.PI;
      sat.add(dish);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 5, 5), this._mat(0x777799, { metal: 0.8 }));
      mast.position.y = -3;
      sat.add(mast);
      const tip = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: nc[0], transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      tip.scale.setScalar(3); tip.position.y = 1.5;
      sat.add(tip);
      sat.userData.update = (t) => { tip.material.opacity = 0.5 + Math.sin(t * 5 + s * 3) * 0.5; };
      this._placeAt(s, lat * 1.3, () => sat);
    } else {
      // cristallo di energia
      const cr = new THREE.Group();
      const oct = new THREE.Mesh(new THREE.OctahedronGeometry(2.2, 0), this._mat(nc[3 % 4], { emissive: nc[3 % 4], emissiveIntensity: 1.4 }));
      oct.scale.y = 1.8;
      oct.position.y = 4;
      cr.add(oct);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: nc[3 % 4], transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.scale.setScalar(12); glow.position.y = 4;
      cr.add(glow);
      cr.userData.update = (t) => { oct.rotation.y = t * 1.2; oct.position.y = 4 + Math.sin(t * 2 + s) * 0.5; };
      this._placeAt(s, lat, () => cr);
    }
  }

  // arco di partenza: cancello industriale in acciaio (non piu' legno)
  buildStartArch(s) {
    const g = new THREE.Group();
    const wood = this._mat(0x4c565e, { metal: 0.85, rough: 0.38 });   // acciaio lamiera
    const steel = this._mat(0x2e353b, { metal: 0.9, rough: 0.3 });    // acciaio scuro
    const nc = this.map.neonColors;
    const half = 5.6, H = 8.2;
    const add = (geo, mat, x, y, z, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.rotation.z = rz;
      m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
    };
    for (const sx of [-1, 1]) {
      // pilastro a cassone: due anime + flange
      add(new THREE.BoxGeometry(0.55, H, 0.55), wood, sx * half, H / 2 - 1, 0.28);
      add(new THREE.BoxGeometry(0.55, H, 0.55), wood, sx * half, H / 2 - 1, -0.28);
      add(new THREE.BoxGeometry(0.16, H, 0.9), steel, sx * half, H / 2 - 1, 0);
      add(new THREE.BoxGeometry(1.3, 0.5, 1.3), steel, sx * half, -0.75, 0);
      // tirante diagonale di rinforzo
      add(new THREE.BoxGeometry(0.3, 3.4, 0.3), steel, sx * (half - 1.3), H - 3.4, 0, 0, sx * 0.7);
      // platea di fondazione in calcestruzzo
      add(new THREE.BoxGeometry(1.9, 0.7, 1.9), this._mat(0x6a6d66, { rough: 0.95, metal: 0.02 }), sx * half, -0.6, 0);
    }
    // trave superiore a traliccio: due correnti + diagonali
    add(new THREE.BoxGeometry(half * 2 + 1.8, 0.7, 0.5), wood, 0, H - 0.35, 0.34);
    add(new THREE.BoxGeometry(half * 2 + 1.8, 0.7, 0.5), wood, 0, H - 0.35, -0.34);
    for (let i = 0; i < 7; i++) {
      const dx = -half + 1 + i * (half * 2 - 2) / 6;
      add(new THREE.BoxGeometry(0.22, 1.15, 0.22), steel, dx, H - 0.35, 0, 0, (i % 2 ? 0.6 : -0.6));
    }
    // strip neon sottotrave
    const strip = new THREE.Mesh(new THREE.BoxGeometry(half * 2 - 0.6, 0.14, 0.1),
      new THREE.MeshBasicMaterial({ color: nc[0] }));
    strip.position.set(0, H - 1.05, -0.42); g.add(strip);
    // faretti industriali: 3 testine + alone volumetrico
    for (const fx of [-half * 0.55, 0, half * 0.55]) {
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.5, 8), steel);
      head.position.set(fx, H - 1.3, -0.55); g.add(head);
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0xfff2c8 }));
      lens.position.set(fx, H - 1.62, -0.55); g.add(lens);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.glowTex, color: 0xffe9b0, transparent: true, opacity: 0.55,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      glow.scale.setScalar(2.6); glow.position.set(fx, H - 1.62, -0.55); g.add(glow);
    }
    // striscione metallico
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256;
    const x = cv.getContext('2d');
    x.fillStyle = '#232a30'; x.fillRect(0, 0, 1024, 256);
    // lamiera scandisciata
    for (let i = 0; i < 24; i++) {
      x.fillStyle = i % 2 ? '#2b333a' : '#1f262c';
      x.fillRect(i * 43, 0, 43, 256);
    }
    x.strokeStyle = '#ffcf1f'; x.lineWidth = 18; x.strokeRect(14, 14, 996, 228);
    x.fillStyle = '#ffcf1f'; x.font = 'bold 108px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('COASTER RUSH', 512, 122);
    x.font = 'bold 42px Arial, sans-serif'; x.fillStyle = '#9adfff';
    x.fillText('RAIL GRIND EXPRESS', 512, 210);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(half * 2 - 0.4, (half * 2 - 0.4) / 4), new THREE.MeshBasicMaterial({ map: tex }));
    banner.position.set(0, H - 2.4, -0.52); banner.rotation.y = Math.PI; g.add(banner);
    // bandierine al neon
    const cols = [nc[0], nc[1], nc[2], nc[3]];
    for (let i = 0; i < 12; i++) {
      const fx = -half + (i + 0.5) * (half * 2 / 12);
      const flag = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.7, 3), new THREE.MeshBasicMaterial({ color: cols[i % 4] }));
      flag.position.set(fx, H - 1.5, -0.6); flag.rotation.z = Math.PI; g.add(flag);
    }
    const f = this.track.sample(s, this.track._out);
    g.position.copy(f.pos);
    g.rotation.y = Math.atan2(f.tan.x, f.tan.z);
    this.scene.add(g);
    this.gate = g;
    this.items.push({ s, group: g, update: null });
  }

  update(playerS, dt, camera) {
    this.time += dt;
    // spawn decorazioni
    while (this.nextDecorS < playerS + VISIBLE_AHEAD) {
      this._spawnDecor(this.nextDecorS);
      this.nextDecorS += 18 + Math.random() * 13;
    }
    // rimozione
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (it.s < playerS - KILL_BEHIND) {
        this.scene.remove(it.group);
        it.group.traverse(o => { if (o.geometry && !o.userData.shared) o.geometry.dispose?.(); });
        this.items.splice(i, 1);
      } else if (it.update) {
        it.update(this.time, dt);
      }
    }
    // terreno/oceano segue il giocatore (quota relativa al binario)
    const f = this.track.sample(playerS, this.track._out);
    if (this.ground) {
      this.ground.position.x = f.pos.x;
      this.ground.position.z = f.pos.z;
      this.ground.position.y = f.pos.y - 30;
    }
    // oceano: segue il giocatore, onde + schiuma animate
    if (this.ocean) {
      this.ocean.position.x = f.pos.x;
      this.ocean.position.z = f.pos.z;
      this.ocean.position.y = f.pos.y - 40;
      this.ocean.material.uniforms.uTime.value = this.time;
      this._updateFoam(playerS);
    }
    // isole lontane seguono il giocatore
    if (this.islands) {
      this.islands.position.set(f.pos.x, f.pos.y, f.pos.z);
    }
    // nuvole: orbita lenta attorno al giocatore
    if (this.clouds) {
      for (const c of this.clouds) {
        const a = this.time * c.spin + c.phase;
        const ca = Math.cos(a), sa = Math.sin(a);
        c.g.position.set(
          f.pos.x + c.ox * ca - c.oz * sa,
          f.pos.y + c.oy,
          f.pos.z + c.ox * sa + c.oz * ca
        );
      }
    }
    // foschia bassa
    if (this.mists) {
      for (const m of this.mists) {
        const a = this.time * m.spin + m.phase || 0;
        m.sp.position.set(
          f.pos.x + m.ox * Math.cos(a) - m.oz * Math.sin(a),
          f.pos.y + m.oy + Math.sin(this.time * 0.3 + m.ox) * 1.5,
          f.pos.z + m.ox * Math.sin(a) + m.oz * Math.cos(a)
        );
        m.sp.material.opacity = 0.08 + 0.06 * Math.sin(this.time * 0.4 + m.oz);
      }
    }
    // il sole (e la sua ombra) seguono il giocatore, ombre nitide vicino a lui
    this.sun.target.position.copy(f.pos).addScaledVector(f.tan, 25);
    this.sun.position.copy(this.sun.target.position).add(this._sunOffset);
    this.sun.target.updateMatrixWorld();
    // rim-light controluce: dietro-sopra il giocatore, controluce sul protagonsita
    this.rim.target.position.copy(f.pos).addScaledVector(f.tan, 12);
    this.rim.position.copy(this.rim.target.position).addScaledVector(this._sunOffset, -0.55).addScaledVector(f.up, 30);
    this.rim.target.updateMatrixWorld();
    if (this.mountainRing) this.mountainRing.position.set(f.pos.x, f.pos.y, f.pos.z);
    if (this.groundLights) {
      this.groundLights.position.set(f.pos.x, f.pos.y - 29.5, f.pos.z);
    }
    // cielo atmosferico segue il giocatore
    if (this.skySys) this.skySys.update(this.time, f.pos);
    // neve
    if (this.snow) {
      this.snow.position.set(f.pos.x, f.pos.y - 5, f.pos.z);
      const p = this.snow.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) - dt * 2.2;
        if (y < -5) y = 35;
        p.setY(i, y);
        p.setX(i, p.getX(i) + Math.sin(this.time + i) * dt * 0.5);
      }
      p.needsUpdate = true;
    }
    // aurora
    if (this.auroras) {
      for (const a of this.auroras) {
        a.material.uniforms.t.value = this.time;
        a.position.x = f.pos.x + Math.sin(this.time * 0.1) * 60;
        a.position.z = f.pos.z - 420;
      }
    }
    // nebulose
    if (this.nebulas) {
      for (let i = 0; i < this.nebulas.length; i++) {
        const n = this.nebulas[i];
        n.position.x = f.pos.x + Math.sin(this.time * 0.05 + i * 2) * 120;
        n.position.z = f.pos.z - 300 - i * 80;
      }
    }
    // Niente fuochi artificiali: l’atmosfera resta naturale e cinematografica.
    // Particelle ambientali quasi impercettibili, come pulviscolo in controluce.
    if (Math.random() < dt * 2.2) {
      const fp = this.track.sample(playerS + 10 + Math.random() * 90, this.track._out);
      const side = Math.random() < 0.5 ? -1 : 1;
      this.particles.spawn(
        fp.pos.x + fp.right.x * side * (8 + Math.random() * 24),
        fp.pos.y + 1 + Math.random() * 6,
        fp.pos.z + fp.right.z * side * (5 + Math.random() * 20),
        0, 0.4, 0,
        this.map.particleColor, 0.32, 1.6, -0.2, 0.4
      );
    }
    // flash di un razzo decoro che attraversa il cielo (raramente)
    if (Math.random() < dt * 0.15) {
      // piccola scia di particelle in alto
      const p = this.track.sample(playerS + 100, this.track._out);
      for (let i = 0; i < 20; i++) {
        this.particles.spawn(
          p.pos.x + (Math.random() - 0.5) * 60, p.pos.y + 30 + Math.random() * 10, p.pos.z - Math.random() * 10,
          0, -2 - Math.random() * 3, -20 - Math.random() * 20,
          this.map.neonColors[Math.floor(Math.random() * 4)], 0.45, 0.8, 0, 0
        );
      }
    }
  }

  dispose() {
    this.scene.traverse(() => {});
  }
}

// ============================================================
// Game: orchestratore principale.
// Stati: attract (home 3D), playing, dying, gameover, paused.
// ============================================================
import * as THREE from 'three';

import { MAPS, getMap, LEAN_MAX, START_SPEED, MAX_SPEED, SPEED_RAMP,
         GRAVITY, JUMP_VELOCITY, SCORE_PER_METER, COIN_SCORE } from './js__config.js?v=2';
import { Track } from './js__track.js?v=2';
import { Scenery } from './js__scenery.js?v=2';
import { Rocket } from './js__rocket.js?v=2';
import { Obstacles } from './js__obstacles.js?v=2';
import { ParticleSystem } from './js__particles.js?v=2';
import * as audio from './js__audio.js?v=2';
import * as sfx from './js__audio.js?v=2';
import * as sdk from './js__sdk.js?v=2';
import * as save from './js__save.js?v=2';

const AD_INTERVAL = 75;         // secondi tra midgame ad
const AD_FIRST = 45;

export class Game {
  constructor(container, input, ui) {
    this.container = container;
    this.input = input;
    this.ui = ui;
    this.state = 'boot';
    this.mapIdx = 0;
    this.world = null;
    this.clock = new THREE.Clock();
    this._tmpV = new THREE.Vector3();
    this._tmpV2 = new THREE.Vector3();
    this.adTimer = 0;
    this.adsShown = 0;
    this.boostT = 0;
    this._lastNearS = -999;
    this._wasAirborne = false;
    this._bindInput();
    this._onResize = this._onResize.bind(this);
    window.addEventListener('resize', this._onResize);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pause();
    });
  }

  _bindInput() {
    this.input.onAction = (a) => this._action(a);
  }

  _action(a) {
    if (this.state === 'playing') {
      if (a === 'left') this._lane(-1);
      else if (a === 'right') this._lane(1);
      else if (a === 'jump') this._jump();
      else if (a === 'duck') { /* gestito da duckHeld */ }
      else if (a === 'pause') this.pause();
      else if (a === 'mute') this.ui.cb?.onMuteToggle?.();
    } else if (this.state === 'paused') {
      if (a === 'pause') this.resume();
    } else if ((this.state === 'attract' || this.state === 'maps' || this.state === 'gameover') &&
               (a === 'jump' || a === 'left' || a === 'right' || a === 'duck')) {
      // QUALSIASI freccia / spazio / invio dai menu: avvia subito la corsa
      this.startRun();
    }
  }

  // ---------------- inizializzazione ----------------
  async init() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = true;
    
    this.renderer.setSize(this.container.clientWidth, this.container.clientHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1800);
    this.camera.position.set(0, 4, -8);

    this._onResize();
    this.mapIdx = save.getSave().lastMap;
    this.buildWorld(this.mapIdx);
    this.state = 'attract';
    this.attractS = 0;
  }

  // costruisce una scena completa per la mappa (condivisa da home e gameplay)
  buildWorld(idx) {
    this.mapIdx = idx;
    const map = getMap(idx);
    // dispose mondo precedente
    if (this.world) {
      this.world.scene.traverse(o => {
        o.geometry?.dispose?.();
        if (o.material) {
          (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose?.());
        }
      });
    }
    const scene = new THREE.Scene();
    // gap function: obstacles non ancora creato -> usa closure
    let obstaclesRef = null;
    const track = new Track(scene, map, (s) => obstaclesRef ? obstaclesRef.isGap(s) : false);
    const particles = new ParticleSystem(scene);
    const scenery = new Scenery(scene, track, map, particles);
    const rocket = new Rocket(scene, map, particles);
    const obstacles = new Obstacles(scene, track, map, particles);
    obstaclesRef = obstacles;
    scenery.buildStartArch(34);
    this._buildEnvironment(scene, map);

    this.world = { scene, track, scenery, rocket, obstacles, particles, map };

    // stato di corsa
    this.playerS = 0;
    this.speed = START_SPEED;
    this.laneIdx = 0;
    this.laneX = 0;
    this.laneVel = 0;
    this.jumpY = 0;
    this.vy = 0;
    this.duck = false;
    this.score = 0;
    this.coinsRun = 0;
    this.shake = 0;
    this.timeScale = 1;
    this.dieT = 0;
    this._frame = track.sample(0, track._out);
  }

  // mappa ambiente dal cielo della mappa: riflessi realistici sui metalli
  _buildEnvironment(scene, map) {
    if (this._envRT) { this._envRT.dispose(); this._envRT = null; }
    const env = new THREE.Scene();
    const geo = new THREE.SphereGeometry(50, 32, 20);
    const pos = geo.attributes.position, cols = [];
    const top = new THREE.Color(map.skyTop), mid = new THREE.Color(map.skyMid);
    const bot = new THREE.Color(map.skyBottom), gnd = new THREE.Color(map.groundColor).multiplyScalar(1.4);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 50;
      if (y > 0.35) c.copy(mid).lerp(top, (y - 0.35) / 0.65);
      else if (y > 0) c.copy(bot).lerp(mid, y / 0.35);
      else c.copy(bot).lerp(gnd, Math.min(1, -y * 3));
      cols.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    env.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const sun = new THREE.Mesh(new THREE.SphereGeometry(5, 12, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(map.sunColor).multiplyScalar(14) }));
    sun.position.set(...map.sunPos).normalize().multiplyScalar(40);
    env.add(sun);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this._envRT = pm.fromScene(env, 0.03);
    scene.environment = this._envRT.texture;
    pm.dispose();
    geo.dispose();
  }

  // impulso di "game juice": FOV kick + shake + speed lines
  _juice(v) {
    this.boostT = Math.min(1.4, (this.boostT || 0) + v);
  }

  // ---------------- controlli ----------------
  _lane(dir) {
    const ni = THREE.MathUtils.clamp(this.laneIdx + dir, -1, 1);
    if (ni !== this.laneIdx) {
      this.laneIdx = ni;
      sfx.sfx.lane();
      // scia laterale
      this.world.particles.burst(
        this.world.rocket.group.position, 6, this.world.map.neonColors[1], 3, 0.8, 0.4, 3);
    }
  }

  _jump() {
    if (this.jumpY <= 0.01) {
      this.vy = JUMP_VELOCITY;
      this.jumpY = 0.01;
      sfx.sfx.jump();
      // polvere ai piedi
      const p = this.world.rocket.group.position;
      this.world.particles.burst(p, 10, 0xffffff, 4, 0.9, 0.4, 5);
    }
  }

  startRun() {
    const s = save.getSave();
    this.buildWorld(s.lastMap); // ricostruisce fresco (no istanze rimaste)
    this.state = 'playing';
    // Nasconde home/mappe/game over: altrimenti il gioco parte dietro al menu.
    this.ui.show('game');
    this.ui.showHUD();
    this.ui.hudBest(save.getBest(this.mapIdx));
    this.ui.hudScore(0); this.ui.hudCoins(0);
    this.adTimer = 0; this.adsShown = 0;
    this.boostT = 0; this._lastNearS = -999; this._wasAirborne = false;
    this._bm1 = false; this._bm2 = false;
    audio.startMusic(this.world.map);
    sdk.gameplayStart();
    // posiziona subito
    this._updatePlayer(0.016);
  }

  toHome() {
    this.state = 'attract';
    this.ui.hideHUD();
    this.ui.hidePause();
    this.ui.show('home');
    this.ui.refreshHome();
    audio.stopMusic();
    audio.setHum(0, 0);
    sdk.gameplayStop();
    this.attractS = 0;
    // riporta il razzo in posizione di attrazione
    this.buildWorld(save.getSave().lastMap);
    this.state = 'attract';
  }

  toMaps() {
    this.state = 'maps';
    this.ui.hideHUD();
    this.ui.hidePause();
    this.ui.show('maps');
    this.ui.rebuildMapCards();
    audio.stopMusic();
    audio.setHum(0, 0);
    sdk.gameplayStop();
  }

  playMap(idx) {
    save.setLastMap(idx);
    this.startRun();
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.ui.showPause();
    audio.stopMusic();
    audio.setHum(0, 0);
    sdk.gameplayStop();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.ui.hidePause();
    audio.startMusic(this.world.map);
    sdk.gameplayStart();
  }

  // ---------------- game over ----------------
  _die(cause) {
    if (this.state !== 'playing') return;
    this.state = 'dying';
    this.dieT = 0;
    this.timeScale = 0.25;
    this.shake = 1.2;
    sfx.sfx.crash();
    audio.stopMusic();
    audio.setHum(0, 0);
    const w = this.world;
    w.rocket.explode(w.particles);
    this._dieCause = cause;
  }

  _finishGameOver() {
    const dist = Math.floor(this.playerS * SCORE_PER_METER);
    const score = dist + this.coinsRun * COIN_SCORE;
    const idx = this.mapIdx;
    const prevBest = save.getBest(idx);
    const isRecord = score > prevBest && score > 0;
    if (isRecord) save.setBest(idx, score);
    save.addCoins(this.coinsRun);
    save.setLastMap(idx);
    this.state = 'gameover';
    this.ui.hideHUD();
    this.ui.gameOver({
      score, best: Math.max(prevBest, score), isRecord,
      coins: this.coinsRun, mapIdx: idx,
      canDouble: sdk.isAvailable(),
    });
    sdk.gameplayStop();
    // resta in attract dietro il game over
  }

  async doubleCoins() {
    const ok = await sdk.showAd('rewarded');
    if (ok) {
      const bonus = this.coinsRun;
      save.addCoins(bonus);
      this.ui.toast(`+${bonus} coins! Thanks for watching`);
      sfx.sfx.coin();
    } else {
      this.ui.toast('Ad was not completed');
    }
  }

  async midgameAd() {
    if (!sdk.isAvailable() || this.state !== 'playing') return;
    this.pause();
    await sdk.showAd('midgame');
    if (this.state === 'paused') this.resume();
  }

  // ---------------- loop ----------------
  _onResize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  update() {
    const rawDt = Math.min(this.clock.getDelta(), 0.05);
    const dt = rawDt * this.timeScale;
    const w = this.world;
    if (!w) return;

    if (this.state === 'attract' || this.state === 'maps' || this.state === 'gameover') {
      // scorrimento lento cinematografico per home/mappe
      this.attractS += dt * 3;
      this._updatePlayer(Math.min(dt, 0.05), true);
      w.scenery.update(this.attractS, rawDt, this.camera);
      w.particles.update(rawDt);
      w.obstacles.ensure(this.attractS);   // prima gli ostacoli (buchi), poi la geometria del binario
      w.track.update(this.attractS);
      this._updateCamera(rawDt, true);
    } else if (this.state === 'playing') {
      this._updatePlaying(rawDt, dt);
    } else if (this.state === 'dying') {
      this.dieT += rawDt;
      // il razzo sparato in alto ruota
      if (w.rocket.group.visible) {
        w.rocket.group.visible = true;
        w.rocket.group.position.y += rawDt * 8 * this.timeScale;
        w.rocket.group.rotation.z += rawDt * 9;
        w.rocket.group.rotation.x += rawDt * 5;
      }
      w.particles.update(rawDt);
      w.scenery.update(this.playerS, rawDt, this.camera);
      this._updateCamera(rawDt, false);
      this.timeScale = Math.min(1, this.timeScale + rawDt * 1.2);
      if (this.dieT > 1.1) {
        this.state = 'gameoverPending';
        this._finishGameOver();
      }
    } else if (this.state === 'paused') {
      // niente update mondo
    }

    // il portale di partenza si vede solo in partita (nella home copre il titolo)
    if (w.scenery.gate) w.scenery.gate.visible = (this.state === 'playing' || this.state === 'dying');

    // render
    this.renderer.render(this.world.scene, this.camera);
  }

  _updatePlaying(rawDt, dt) {
    const w = this.world;
    // velocità
    this.speed = Math.min(MAX_SPEED, this.speed + SPEED_RAMP * dt);
    this.playerS += this.speed * dt;
    this.score = this.playerS * SCORE_PER_METER;

    // lean laterale sul rail: interpolazione fluida
    const targetX = this.laneIdx * LEAN_MAX;
    const prevX = this.laneX;
    // Exponential damping is stable at both high and low frame rates.
    const laneAlpha = 1 - Math.exp(-12 * Math.min(dt, 0.05));
    this.laneX += (targetX - this.laneX) * laneAlpha;
    this.laneVel = THREE.MathUtils.clamp(
      (this.laneX - prevX) / Math.max(dt, 1 / 240), -8, 8
    );

    // salto
    if (this.jumpY > 0 || this.vy > 0) {
      this.jumpY += this.vy * dt;
      this.vy -= GRAVITY * dt;
      if (this.jumpY <= 0) { this.jumpY = 0; this.vy = 0; }
    }
    // atterraggio: transizione aria -> rail = clank + juice
    const airborne = this.jumpY > 0.1;
    if (this._wasAirborne && !airborne) {
      sfx.sfx.clank();
      this._juice(0.55);
      this.shake = Math.min(1.2, this.shake + 0.3);
      const fp = w.track.sample(this.playerS, w.track._out);
      const feet = this._tmpV2.copy(fp.pos)
        .addScaledVector(fp.right, this.laneX)
        .addScaledVector(fp.up, 0.1);
      w.particles.burst(feet, 14, 0x9fe8ff, 5, 0.8, 0.35, 6);
      w.particles.burst(feet, 8, 0xffc46b, 4, 0.6, 0.3, 8);
    }
    this._wasAirborne = airborne;
    // duck
    this.duck = this.input.duckHeld && this.jumpY <= 0.01;
    if (this.duck && !this._wasDuck) sfx.sfx.duck();
    this._wasDuck = this.duck;

    // frame del binario
    const frame = w.track.sample(this.playerS, w.track._out);
    const height = this.duck ? 0.95 : 2.1;

    // aggiorna mondo
    w.obstacles.setSpeed(this.speed);
    w.obstacles.ensure(this.playerS);
    w.track.update(this.playerS);
    w.scenery.update(this.playerS, rawDt, this.camera);
    w.particles.update(rawDt);

    // posizioni monete/ostacoli
    const rocketPos = this._tmpV.copy(frame.pos)
      .addScaledVector(frame.right, this.laneX)
      .addScaledVector(frame.up, this.jumpY + 1.0);
    w.obstacles.update(this.playerS, rocketPos, this.speed);

    // raccolta monete
    const got = w.obstacles.collect(this.playerS, rocketPos.x, rocketPos.y, rocketPos.z);
    if (got > 0) {
      this.coinsRun += got;
      sfx.sfx.coin();
      this.ui.hudCoins(this.coinsRun);
    }

    // collisione
    const hit = w.obstacles.checkCollision({
      s: this.playerS,
      leanX: this.laneX,
      bottom: this.jumpY,
      top: this.jumpY + height,
    });
    if (hit) { this._die(hit.type); return; }

    // near-miss: passaggio stretto su un pericolo = zap + piccolo shake
    const nm = w.obstacles.nearMiss({
      s: this.playerS, leanX: this.laneX,
      bottom: this.jumpY, top: this.jumpY + height,
    });
    if (nm && nm.s !== this._lastNearS) {
      this._lastNearS = nm.s;
      sfx.sfx.zap();
      this._juice(0.3);
      this.shake = Math.min(1.2, this.shake + 0.16);
    }

    // razzo
    w.rocket.update(frame, {
      laneX: this.laneX, laneVel: this.laneVel,
      jumpY: this.jumpY, vy: this.vy, duck: this.duck,
      speedNorm: (this.speed - START_SPEED) / (MAX_SPEED - START_SPEED),
      t: performance.now() / 1000,
    }, rawDt);

    // HUD
    this.ui.hudScore(this.score);

    // audio: raschiata metallica del grind (taglia in aria)
    const sn = (this.speed - START_SPEED) / (MAX_SPEED - START_SPEED);
    audio.setGrind(airborne ? 0 : 1, sn);

    // ruggito turbina ai traguardi di velocita'
    if (sn > 0.55 && !this._bm1) { this._bm1 = true; sfx.sfx.boost(); this._juice(0.45); }
    else if (sn < 0.42) this._bm1 = false;
    if (sn > 0.85 && !this._bm2) { this._bm2 = true; sfx.sfx.boost(); this._juice(0.7); }
    else if (sn < 0.7) this._bm2 = false;

    // speed lines (più intense durante i boost)
    w.particles.setSpeedLines(sn > 0.45 || this.boostT > 0.35, this.camera, Math.max(sn, this.boostT * 0.8), new THREE.Color(w.map.trailColor).getHex());

    // camera
    this._updateCamera(rawDt, false);

    // annuncio midgame periodico
    this.adTimer += rawDt;
    const nextAd = this.adsShown === 0 ? AD_FIRST : AD_INTERVAL;
    if (this.adTimer > nextAd && sdk.isAvailable()) {
      this.adTimer = 0;
      this.adsShown++;
      this.midgameAd();
    }
  }

  _updatePlayer(dt, attract = false) {
    const w = this.world;
    const s = attract ? this.attractS : this.playerS;
    const frame = w.track.sample(s, w.track._out);
    const opts = {
      laneX: attract ? Math.sin(performance.now() / 3000) * LEAN_MAX * 0.7 : this.laneX,
      laneVel: 0,
      jumpY: attract ? Math.abs(Math.sin(performance.now() / 1400)) * 0.8 : this.jumpY,
      vy: 0, duck: false,
      speedNorm: attract ? 0.35 : (this.speed - START_SPEED) / (MAX_SPEED - START_SPEED),
      t: performance.now() / 1000,
    };
    if (!w.rocket.group.visible) w.rocket.group.visible = true;
    w.rocket.update(frame, opts, dt);
    if (!attract) this._frame = frame;
  }

  _updateCamera(rawDt, attract) {
    const w = this.world;
    const s = attract ? this.attractS : this.playerS;
    const frame = w.track.sample(s, w.track._out);
    const speedNorm = attract ? 0.3 : (this.speed - START_SPEED) / (MAX_SPEED - START_SPEED);
    this.boostT = Math.max(0, (this.boostT || 0) - rawDt * 1.7);

    // scossa: impulso eventi + vibrazione di velocita' + boost
    this.shake = Math.max(0, this.shake - rawDt * 2.2);
    const sh = this.shake * this.shake
      + speedNorm * speedNorm * 0.05
      + this.boostT * this.boostT * 0.1;
    const sx = (Math.random() - 0.5) * sh * 0.9;
    const sy = (Math.random() - 0.5) * sh * 0.9;

    const back = 6.6 + speedNorm * 1.4;
    const up = 2.7 + speedNorm * 0.5;
    const lookAhead = 10 + speedNorm * 6;

    this._tmpV.copy(frame.pos)
      .addScaledVector(frame.tan, -back)
      .addScaledVector(frame.up, up)
      .addScaledVector(frame.right, (attract ? 0 : this.laneX) * 0.55);

    // attract: orbita lenta
    if (attract) {
      const t = performance.now() / 10000;
      const cx = Math.cos(t) * 3, cy = Math.sin(t * 0.7) * 1.5;
      this._tmpV.addScaledVector(frame.right, cx).addScaledVector(frame.up, cy);
    }

    this.camera.position.copy(this._tmpV);
    this.camera.position.x += sx; this.camera.position.y += sy;

    // lookAt: davanti al razzo
    this._tmpV2.copy(frame.pos)
      .addScaledVector(frame.tan, lookAhead)
      .addScaledVector(frame.up, 1.4)
      .addScaledVector(frame.right, (attract ? 0 : this.laneX) * 0.9);
    this.camera.up.set(0, 1, 0);
    // roll camera con la curva
    this.camera.up.applyAxisAngle(frame.tan, -frame.bank * 0.22);
    this.camera.lookAt(this._tmpV2);

    // FOV dinamico: si allarga con la velocita' e con i boost
    const targetFov = 64 + speedNorm * 20 + (this.boostT || 0) * 9 + sh * 6;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, rawDt * 5);
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
  }
}

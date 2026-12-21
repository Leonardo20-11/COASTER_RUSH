// ============================================================
// COASTER RUSH - configurazione centrale
// Tracks, unlock costs, and gameplay settings
// ============================================================

export const LANES = [-1, 0, 1];                 // 3 corsie
export const LANE_WIDTH = 1.15;                  // lateral positions across one wide grind rail (m)
export const TRACK_HALF_WIDTH = 3.6;             // mezza larghezza rotaia

export const START_SPEED = 16;                   // m/s
export const MAX_SPEED = 58;
export const SPEED_RAMP = 0.55;                  // m/s al secondo
export const GRAVITY = 30;
export const JUMP_VELOCITY = 11.5;
export const JUMP_APEX = (JUMP_VELOCITY * JUMP_VELOCITY) / (2 * GRAVITY); // ~2.2 m

export const SCORE_PER_METER = 1;
export const COIN_SCORE = 10;

// ------------------------------------------------------------
// TRACKS - one free + three unlockable with coins
// ------------------------------------------------------------
export const MAPS = [
  {
    id: 'classic',
    name: 'Alpine Pass',
    tagline: 'Forests, cliffs and snow-capped peaks',
    cost: 0,
    theme: 'alpine',
    // cielo / atmosfera naturale
    skyTop: 0x47718e, skyBottom: 0xe5c4a0, skyMid: 0x9bb9c8,
    fogColor: 0xb7c5c0, fogDensity: 0.00135,
    hemiSky: 0xc5d8e2, hemiGround: 0x59614d, hemiInt: 1.0,
    sunColor: 0xffe0b5, sunInt: 1.75, sunPos: [60, 85, -120],
    groundColor: 0x53634b,
    // binari / razzo
    railColor: 0x19c9ed, railGlow: 0x087b9b, tieColor: 0x344c55,
    rocketBody: 0xff4757, rocketAccent: 0xffd32a, rocketGlass: 0x9adfff,
    trailColor: 0xe7c28c, trailColor2: 0xd9e4e6,
    coinColor: 0xffd700,
    particleColor: 0xd8d6c6,
    neonColors: [0xffe0b5, 0x9bb9c8, 0xe4e9e7, 0x7d9b78],
    // musica
    music: { bpm: 112, root: 57, scale: 'minor', wave: 'square', leadWave: 'triangle', hat: true },
    unlockAnim: 'festa',
  },
  {
    id: 'neon',
    name: 'Neon Night',
    tagline: 'Electric violet, pink and blue',
    cost: 100,
    theme: 'neon',
    skyTop: 0x172b42, skyBottom: 0x9b897f, skyMid: 0x526d7c,
    fogColor: 0x82939a, fogDensity: 0.0019,
    hemiSky: 0x9fb8ca, hemiGround: 0x29352f, hemiInt: 0.85,
    sunColor: 0xffc99a, sunInt: 1.1, sunPos: [-40, 70, -100],
    groundColor: 0x0d0620,
    railColor: 0x00e5ff, railGlow: 0xff2ea6, tieColor: 0x1a1030,
    rocketBody: 0xb14dff, rocketAccent: 0x00e5ff, rocketGlass: 0xd0a6ff,
    trailColor: 0xff2ea6, trailColor2: 0x00e5ff,
    coinColor: 0xfff200,
    particleColor: 0xc77dff,
    neonColors: [0xff2ea6, 0x00e5ff, 0x9d4dff, 0x2effa8],
    music: { bpm: 124, root: 55, scale: 'minor', wave: 'sawtooth', leadWave: 'square', hat: true },
    unlockAnim: 'neon',
  },
  {
    id: 'ice',
    name: 'Frozen Summit',
    tagline: 'Ice crystals, northern lights and snow',
    cost: 300,
    theme: 'ice',
    skyTop: 0x527b99, skyBottom: 0xd7e2e7, skyMid: 0xa8c1d0,
    fogColor: 0xc5d5dc, fogDensity: 0.0022,
    hemiSky: 0xd8e8f1, hemiGround: 0x687a80, hemiInt: 1.1,
    sunColor: 0xf4f5ef, sunInt: 1.6, sunPos: [30, 90, -80],
    groundColor: 0xdff4ff,
    railColor: 0x7fd4ff, railGlow: 0x9dffb0, tieColor: 0x3a6a8a,
    rocketBody: 0xeaf6ff, rocketAccent: 0x2ec4ff, rocketGlass: 0xaef0ff,
    trailColor: 0x7df9ff, trailColor2: 0x9dffb0,
    coinColor: 0xffe27a,
    particleColor: 0xbfefff,
    neonColors: [0x7df9ff, 0x9dffb0, 0xd0a6ff, 0xfff200],
    music: { bpm: 100, root: 60, scale: 'major', wave: 'triangle', leadWave: 'sine', hat: false },
    unlockAnim: 'ice',
  },
  {
    id: 'space',
    name: 'Cosmic Park',
    tagline: 'Planets, stars and distant nebulae',
    cost: 600,
    theme: 'space',
    skyTop: 0x101d31, skyBottom: 0x536778, skyMid: 0x293f55,
    fogColor: 0x536778, fogDensity: 0.0017,
    hemiSky: 0x7189a2, hemiGround: 0x1b2529, hemiInt: 0.8,
    sunColor: 0xb9c8d6, sunInt: 0.8, sunPos: [-50, 70, -90],
    groundColor: 0x0a0620,
    railColor: 0xb07dff, railGlow: 0x41f0ff, tieColor: 0x241a4a,
    rocketBody: 0xe8eaff, rocketAccent: 0xff5ad0, rocketGlass: 0xffd0f0,
    trailColor: 0x9d5aff, trailColor2: 0x41f0ff,
    coinColor: 0xffd700,
    particleColor: 0xff7ad9,
    neonColors: [0xff5ad0, 0x41f0ff, 0xb07dff, 0x7dffb0],
    music: { bpm: 118, root: 52, scale: 'minor', wave: 'sawtooth', leadWave: 'square', hat: true },
    unlockAnim: 'space',
  },
];

export function getMap(id) {
  return MAPS.find(m => m.id === id) || MAPS[0];
}

// ------------------------------------------------------------
// Parametri ostacoli (scalati con la velocità per restare equi)
// ------------------------------------------------------------
export const OBSTACLE = {
  minSpacing: 26,          // distanza minima tra file di ostacoli (m)
  speedSpacingFactor: 0.9, // spacing extra in base alla velocità
  maxSpacing: 60,
  coinLineChance: 0.55,    // probabilità linea di monete tra ostacoli
  coinArcChance: 0.3,      // arco di monete sopra buchi/ostacoli
};

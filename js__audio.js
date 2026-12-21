// ============================================================
// Audio generato via WebAudio: musica a loop, SFX, ronfio razzo
// Nessun file audio -> peso zero, royalty-free al 100%
// ============================================================

let ctx = null;
let master = null, musicGain = null, sfxGain = null;
let humOsc = null, humOsc2 = null, humFilter = null;
let musicTimer = null, nextNoteTime = 0, step = 0;
let currentTheme = null;
let muted = false, musicOn = true;
let coinCombo = 0, coinComboTimer = null;
// ambient + grind
let ambGain = null, grindGain = null, grindFilter = null, grindOsc = null;
let noiseBuf = null;

function makeNoiseBuffer(seconds = 2) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

export function initAudio() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
  musicGain = ctx.createGain(); musicGain.gain.value = 0.5; musicGain.connect(master);
  sfxGain = ctx.createGain(); sfxGain.gain.value = 0.8; sfxGain.connect(master);
  ambGain = ctx.createGain(); ambGain.gain.value = 0.9; ambGain.connect(master);
  noiseBuf = makeNoiseBuffer(2.5);
  startAmbient();
  startGrindLoop();
}

// ------------------------------------------------------------
// AMBIENTE: onde oceaniche + vento (loop di rumore filtrato)
// ------------------------------------------------------------
function startAmbient() {
  // --- vento: noise -> bandpass, gain pulsato da LFO lento ---
  const wind = ctx.createBufferSource(); wind.buffer = noiseBuf; wind.loop = true;
  const windF = ctx.createBiquadFilter(); windF.type = 'bandpass'; windF.frequency.value = 480; windF.Q.value = 0.4;
  const windG = ctx.createGain(); windG.gain.value = 0.05;
  const windLfo = ctx.createOscillator(); windLfo.frequency.value = 0.13;
  const windLfoG = ctx.createGain(); windLfoG.gain.value = 0.028;
  windLfo.connect(windLfoG); windLfoG.connect(windG.gain);
  wind.connect(windF); windF.connect(windG); windG.connect(ambGain);
  wind.start(); windLfo.start();
  // --- onde: noise -> lowpass, swell periodico ---
  const wave = ctx.createBufferSource(); wave.buffer = noiseBuf; wave.loop = true; wave.playbackRate.value = 0.6;
  const waveF = ctx.createBiquadFilter(); waveF.type = 'lowpass'; waveF.frequency.value = 320;
  const waveG = ctx.createGain(); waveG.gain.value = 0.0;
  const waveLfo = ctx.createOscillator(); waveLfo.frequency.value = 0.09;
  const waveLfoG = ctx.createGain(); waveLfoG.gain.value = 0.09;
  waveLfo.connect(waveLfoG); waveLfoG.connect(waveG.gain);
  wave.connect(waveF); waveF.connect(waveG); waveG.connect(ambGain);
  wave.start(); waveLfo.start();
  // swell casuali ogni 4-9s
  const swell = () => {
    if (!ctx) return;
    const t = ctx.currentTime;
    waveG.gain.cancelScheduledValues(t);
    waveG.gain.setTargetAtTime(0.14 + Math.random() * 0.08, t, 0.8);
    waveG.gain.setTargetAtTime(0.02, t + 1.6 + Math.random(), 1.2);
    setTimeout(swell, 3500 + Math.random() * 5000);
  };
  swell();
}

// ------------------------------------------------------------
// GRIND LOOP: raschiata metallica continua, segue velocita'
// ------------------------------------------------------------
function startGrindLoop() {
  // rumore metallico: noise -> bandpass stretto
  const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true; n.playbackRate.value = 1.7;
  grindFilter = ctx.createBiquadFilter(); grindFilter.type = 'bandpass';
  grindFilter.frequency.value = 1400; grindFilter.Q.value = 2.4;
  grindGain = ctx.createGain(); grindGain.gain.value = 0.0;
  n.connect(grindFilter); grindFilter.connect(grindGain); grindGain.connect(sfxGain);
  n.start();
  // ronfio della rotaia: triangolo basso con vibrato
  grindOsc = ctx.createOscillator(); grindOsc.type = 'triangle'; grindOsc.frequency.value = 130;
  const g2 = ctx.createGain(); g2.gain.value = 0.35;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 28;
  const lfoG = ctx.createGain(); lfoG.gain.value = 14;
  lfo.connect(lfoG); lfoG.connect(grindOsc.frequency);
  grindOsc.connect(g2); g2.connect(grindGain);
  grindOsc.start(); lfo.start();
}

// level: 0 = in aria / fermo, 1 = grind pieno. speedNorm 0..1
export function setGrind(level, speedNorm = 0) {
  if (!ctx || !grindGain) return;
  const t = ctx.currentTime;
  const target = muted ? 0 : Math.min(1, level) * (0.10 + speedNorm * 0.14);
  grindGain.gain.setTargetAtTime(target, t, level > 0 ? 0.05 : 0.03);
  grindFilter.frequency.setTargetAtTime(900 + speedNorm * 2800, t, 0.1);
  grindOsc.frequency.setTargetAtTime(110 + speedNorm * 160, t, 0.1);
}
// compat: il vecchio hum dei razzi ora e' il grind
export function setHum(level, speedNorm) { setGrind(level * 1.4, speedNorm); }

export function resumeAudio() { if (ctx && ctx.state === 'suspended') ctx.resume(); }
export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.9;
}
export function setMusicOn(on) {
  musicOn = on;
  if (musicGain) musicGain.gain.value = on ? 0.5 : 0;
}
export function isMuted() { return muted; }

// ------------------------------------------------------------
// (vecchio hum razzi rimosso: al suo posto il grind loop)
// ------------------------------------------------------------

// ------------------------------------------------------------
// MUSICA - sequencer a step, pattern diverso per tema
// Scala: note come semitoni dal root (midi)
// ------------------------------------------------------------
const SCALES = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
};

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

// pattern di 16 step: [-1 = pausa, n = grado della scala]
const BASS_PATTERNS = [
  [0, -1, 0, -1, 3, -1, 0, -1, 4, -1, 3, -1, 0, -1, 2, -1],
  [0, 0, -1, 0, -1, 3, -1, 0, 5, -1, 4, -1, 3, -1, 2, -1],
  [0, -1, -1, 0, 3, -1, -1, 4, -1, 0, -1, 3, 5, -1, 4, -1],
];
const LEAD_PATTERNS = [
  [4, -1, 6, -1, 4, -1, 2, -1, 4, -1, 6, -1, 7, -1, 4, -1],
  [-1, -1, 6, -1, -1, 4, -1, 2, -1, -1, 6, -1, 9, -1, 7, -1],
  [7, -1, -1, 6, -1, -1, 4, -1, 2, -1, 4, -1, 6, -1, -1, -1],
];

export function startMusic(theme) {
  if (!ctx) return;
  stopMusic();
  currentTheme = theme;
  step = 0;
  const bpm = theme.music.bpm;
  nextNoteTime = ctx.currentTime + 0.05;
  musicTimer = setInterval(scheduleMusic, 25);
}

export function stopMusic() {
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
}

export function stopAllAudio() {
  stopMusic();
  if (grindGain) grindGain.gain.value = 0;
}

function scheduleMusic() {
  if (!ctx || muted || !musicOn) { nextNoteTime = Math.max(nextNoteTime, ctx.currentTime + 0.05); return; }
  const th = currentTheme.music;
  const stepDur = 60 / th.bpm / 4; // sedicesimi
  while (nextNoteTime < ctx.currentTime + 0.12) {
    scheduleStep(step, nextNoteTime, stepDur, th);
    nextNoteTime += stepDur;
    step = (step + 1) % 16;
  }
}

function scheduleStep(s, t, dur, th) {
  const scale = SCALES[th.scale] || SCALES.minor;
  const octave = th.root;
  const bassIdx = s % BASS_PATTERNS.length;
  const b = BASS_PATTERNS[bassIdx][s];
  if (b >= 0) {
    const midi = octave + scale[b % 7] - 12;
    tone(mtof(midi), t, dur * 0.9, 'triangle', 0.22, musicGain);
  }
  const leadIdx = (s * 7 + 3) % LEAD_PATTERNS.length;
  const l = LEAD_PATTERNS[leadIdx][s];
  if (l >= 0 && s % 2 === 0) {
    const midi = octave + 12 + scale[l % 7];
    tone(mtof(midi), t, dur * 1.6, th.leadWave, 0.10, musicGain);
    // eco
    tone(mtof(midi), t + dur * 0.5, dur * 1.2, th.leadWave, 0.05, musicGain);
  }
  // hi-hat
  if (th.hat && s % 2 === 1) noise(t, 0.03, 6000, 0.05, musicGain);
  // cassa sui tempi forti
  if (s % 4 === 0) { tone(120, t, 0.12, 'sine', 0.5, musicGain); noise(t, 0.05, 900, 0.15, musicGain); }
}

function tone(freq, t, dur, type, vol, dest) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(dest);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(t, dur, freq, vol, dest) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t);
}

// ------------------------------------------------------------
// SFX
// ------------------------------------------------------------
function blip(f0, f1, dur, type, vol) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(sfxGain);
  o.start(t); o.stop(t + dur + 0.02);
}

// impulso di rumore con sweep di frequenza (whoosh/idraulico)
function whooshNoise(dur, f0, f1, vol, type = 'bandpass') {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = 1.2;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(sfxGain);
  src.start(t);
}

export const sfx = {
  click()   { blip(700, 900, 0.08, 'square', 0.15); },
  hover()   { blip(500, 620, 0.05, 'sine', 0.06); },
  // salto: whoosh idraulico (noise sweep + tom)
  jump()    {
    whooshNoise(0.32, 500, 3400, 0.22);
    blip(240, 620, 0.2, 'sawtooth', 0.1);
  },
  // atterraggio: CLANK metallico (noise HP + risonanza)
  clank() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    // transienti metallici
    for (const [f, v] of [[1240, 0.16], [2110, 0.1], [340, 0.2]]) {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(v, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      o.connect(g); g.connect(sfxGain);
      o.start(t); o.stop(t + 0.3);
    }
    whooshNoise(0.12, 3000, 900, 0.18, 'highpass');
  },
  // lean: servo laterale
  lane()    { blip(380, 540, 0.09, 'triangle', 0.16); blip(760, 980, 0.06, 'sine', 0.08); },
  // duck: pistone idraulico
  duck()    {
    whooshNoise(0.22, 900, 220, 0.16, 'lowpass');
    blip(520, 190, 0.2, 'sawtooth', 0.1);
  },
  // zap: scintilla vicino a un pericolo
  zap() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    blip(1900, 220, 0.16, 'sawtooth', 0.12);
    whooshNoise(0.1, 5000, 2000, 0.1, 'highpass');
  },
  // boost: ruggito di turbina
  boost() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(52, t);
    o.frequency.exponentialRampToValueAtTime(170, t + 0.45);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.3, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    o.connect(f); f.connect(g); g.connect(sfxGain);
    o.start(t); o.stop(t + 0.75);
    whooshNoise(0.6, 300, 2400, 0.2);
    tone(65, t, 0.5, 'sine', 0.4, sfxGain);
  },
  coin()    {
    coinCombo = Math.min(coinCombo + 1, 12);
    const base = 660 * Math.pow(1.059, coinCombo % 8);
    blip(base, base * 1.5, 0.12, 'sine', 0.22);
    clearTimeout(coinComboTimer);
    coinComboTimer = setTimeout(() => { coinCombo = 0; }, 1200);
  },
  crash() {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    noise(t, 0.5, 400, 0.6, sfxGain);
    tone(90, t, 0.5, 'sawtooth', 0.4, sfxGain);
    tone(55, t + 0.05, 0.6, 'sine', 0.5, sfxGain);
  },
  record() {
    if (!ctx || muted) return;
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => {
      const t = ctx.currentTime + i * 0.11;
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g); g.connect(sfxGain);
      o.start(t); o.stop(t + 0.35);
    });
  },
  unlock() {
    if (!ctx || muted) return;
    const notes = [392, 523, 659, 784, 1047];
    notes.forEach((f, i) => {
      const t = ctx.currentTime + i * 0.09;
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.15, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      o.connect(g); g.connect(sfxGain);
      o.start(t); o.stop(t + 0.45);
    });
  },
  countTick(final) { blip(final ? 880 : 440, final ? 880 : 440, final ? 0.3 : 0.12, 'square', 0.2); },
  whoosh() { whooshNoise(0.3, 400, 2800, 0.14); },
};

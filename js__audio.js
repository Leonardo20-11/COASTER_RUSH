// ============================================================
// Audio generato via WebAudio: musica a loop, SFX, ronfio razzo
// Nessun file audio -> peso zero, royalty-free al 100%
// ============================================================

let ctx = null;
let master = null, musicGain = null, sfxGain = null, humGain = null;
let humOsc = null, humOsc2 = null, humFilter = null;
let musicTimer = null, nextNoteTime = 0, step = 0;
let currentTheme = null;
let muted = false, musicOn = true;
let coinCombo = 0, coinComboTimer = null;

export function initAudio() {
  if (ctx) return;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
  musicGain = ctx.createGain(); musicGain.gain.value = 0.5; musicGain.connect(master);
  sfxGain = ctx.createGain(); sfxGain.gain.value = 0.8; sfxGain.connect(master);
  humGain = ctx.createGain(); humGain.gain.value = 0.0; humGain.connect(sfxGain);
  startHum();
}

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
// Ronfio dei propulsori (loop continuo, pitch segue la velocità)
// ------------------------------------------------------------
function startHum() {
  humOsc = ctx.createOscillator(); humOsc.type = 'sawtooth'; humOsc.frequency.value = 55;
  humOsc2 = ctx.createOscillator(); humOsc2.type = 'square'; humOsc2.frequency.value = 110.5;
  humFilter = ctx.createBiquadFilter(); humFilter.type = 'lowpass'; humFilter.frequency.value = 300; humFilter.Q.value = 2;
  const g2 = ctx.createGain(); g2.gain.value = 0.4;
  humOsc.connect(humFilter); humOsc2.connect(g2); g2.connect(humFilter);
  humFilter.connect(humGain);
  humOsc.start(); humOsc2.start();
}

export function setHum(level, speedNorm) { // level 0..1
  if (!ctx) return;
  const t = ctx.currentTime;
  humGain.gain.setTargetAtTime(muted ? 0 : level * 0.16, t, 0.08);
  humOsc.frequency.setTargetAtTime(50 + speedNorm * 60, t, 0.1);
  humOsc2.frequency.setTargetAtTime(100 + speedNorm * 120, t, 0.1);
  humFilter.frequency.setTargetAtTime(250 + speedNorm * 900, t, 0.1);
}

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
  if (humGain) humGain.gain.value = 0;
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

export const sfx = {
  click()   { blip(700, 900, 0.08, 'square', 0.15); },
  hover()   { blip(500, 620, 0.05, 'sine', 0.06); },
  jump()    { blip(300, 700, 0.22, 'square', 0.2); noise(ctx?.currentTime || 0, 0.15, 1200, 0.08, sfxGain); },
  lane()    { blip(400, 550, 0.09, 'triangle', 0.18); },
  duck()    { blip(500, 250, 0.18, 'sawtooth', 0.12); },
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
  whoosh() { if (ctx && !muted) noise(ctx.currentTime, 0.3, 2000, 0.12, sfxGain); },
};

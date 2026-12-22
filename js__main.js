// ============================================================
// COASTER RUSH - bootstrap
// Caricamento, SDK, salvataggi, game loop
// ============================================================
import * as sdk from './js__sdk.js?v=4';
import * as save from './js__save.js?v=5';
import * as audio from './js__audio.js?v=5';
import { Input } from './js__input.js?v=5';
import { UI } from './js__ui.js?v=7';
import { Game } from './js__game.js?v=26';

const $ = (id) => document.getElementById(id);

// failsafe: se il boot si blocca (asset lenti, SDK hang, errore modulo),
// la schermata di caricamento non resta MAI appesa per sempre
const LOAD_FAILSAFE_MS = 15000;
setTimeout(() => {
  const l = $('screen-loading');
  if (l && l.classList.contains('active') && !l.classList.contains('done')) {
    if (window.__game) {
      // gioco inizializzato ma UI bloccata: forza home
      try { l.classList.add('done'); window.__game.ui?.show?.('home'); } catch (e) {}
    } else {
      // moduli non caricati (es. fetch fallito): mostra errore utils
      l.classList.add('done');
      const st = $('load-status');
      if (st) st.textContent = 'LOAD FAILED - CHECK CONNECTION & RELOAD';
    }
  }
}, LOAD_FAILSAFE_MS);

async function boot() {
  try {
    await _bootInner();
  } catch (err) {
    console.error('[boot] fatal:', err);
    const l = $('screen-loading');
    if (l) l.classList.add('done');
    const st = $('load-status');
    if (st) st.textContent = 'LOAD FAILED - CHECK CONNECTION & RELOAD';
  }
}

async function _bootInner() {
  sdk.loadingStart();

  // barre di progresso finta durante il caricamento
  const bar = $('load-bar-fill');
  const status = $('load-status');
  let p = 0;
  const tick = setInterval(() => {
    p = Math.min(92, p + Math.random() * 14);
    bar.style.width = p + '%';
  }, 120);

  // carica in parallelo: salvataggi + SDK
  const [saveData] = await Promise.all([
    save.loadSave(),
    sdk.init(),
  ]);

  // audio si sblocca al primo gesto (regola autoplay browser)
  const unlockAudio = () => {
    audio.initAudio();
    audio.resumeAudio();
    audio.setMuted(saveData.muted);
    audio.setMusicOn(saveData.musicOn);
    window.removeEventListener('pointerdown', unlockAudio);
    window.removeEventListener('keydown', unlockAudio);
  };
  window.addEventListener('pointerdown', unlockAudio);
  window.addEventListener('keydown', unlockAudio);

  // input + ui + game
  const input = new Input();
  const container = $('game-container');

  const ui = new UI({
    onPlay: (mapIdx) => game.playMap(mapIdx ?? save.getSave().lastMap),
    onMaps: () => game.toMaps(),
    onHome: () => game.toHome(),
    onRetry: () => game.startRun(),
    onResume: () => game.resume(),
    onMuteToggle: () => {
      const m = !save.getSave().muted;
      save.setMuted(m);
      audio.setMuted(m);
      ui.refreshMuteIcon();
      if (!m) sfxSafe('click');
    },
  });
  ui.init(input);

  const game = new Game(container, input, ui);
  window.__game = game; // debug/test
  // collega ui.cb per mute da tastiera
  ui.cb.onMuteToggle = () => {
    const m = !save.getSave().muted;
    save.setMuted(m);
    audio.setMuted(m);
    ui.refreshMuteIcon();
    sfxSafe('click');
  };

  await game.init();

  // pulsanti touch
  // pulsanti a schermo: sempre disponibili (touch e mouse), visibili solo in partita
  if (input.isTouch) document.body.classList.add('is-touch');
  input.bindTouchButton($('tb-left'), 'left');
  input.bindTouchButton($('tb-right'), 'right');
  input.bindTouchButton($('tb-jump'), 'jump');
  input.bindTouchButton($('tb-duck'), 'duck');
  input.bindSwipe(container);

  // mute button dentro HUD
  const muteGame = $('btn-mute-game');
  if (muteGame) muteGame.addEventListener('click', ui.cb.onMuteToggle);

  // fine caricamento
  clearInterval(tick);
  bar.style.width = '100%';
  status.textContent = 'READY!';
  setTimeout(() => {
    $('screen-loading').classList.add('done');
    ui.show('home');
    ui.refreshHome();
    sdk.loadingStop();
  }, 350);

  // game loop
  function loop() {
    requestAnimationFrame(loop);
    game.update();
  }
  loop();
}

function sfxSafe(name) {
  try { audio.sfx[name]?.(); } catch (e) {}
}

// avvia quando il DOM è pronto
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
// sicuro contro promesse rifiutate non gestite
window.addEventListener('unhandledrejection', (e) => {
  console.warn('[unhandledrejection]', e.reason);
});

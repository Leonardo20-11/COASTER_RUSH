// ============================================================
// COASTER RUSH - bootstrap
// Caricamento, SDK, salvataggi, game loop
// ============================================================
import * as sdk from './js__sdk.js?v=3';
import * as save from './js__save.js?v=3';
import * as audio from './js__audio.js?v=3';
import { Input } from './js__input.js?v=3';
import { UI } from './js__ui.js?v=4';
import { Game } from './js__game.js?v=5';

const $ = (id) => document.getElementById(id);

async function boot() {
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
    onUnlock: (i, card) => {
      if (save.unlockMap(i)) {
        ui.playUnlockAnim(card);
        ui.toast('Track unlocked!');
        audio.sfx.unlock();
      } else {
        ui.toast('Not enough coins');
      }
    },
    onDoubleCoins: () => game.doubleCoins(),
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

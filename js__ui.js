// ============================================================
// UI: schermate DOM, HUD, selezione mappe, animazioni.
// Tutto il layout è in index.html + style.css; qui solo logica.
// ============================================================
import { MAPS } from './js__config.js?v=2';
import { sfx } from './js__audio.js?v=2';
import * as save from './js__save.js?v=2';

const $ = (id) => document.getElementById(id);

export class UI {
  constructor(callbacks) {
    this.cb = callbacks;
    this.screens = {};
    this.current = null;
    this._countAnim = null;
  }

  init(input) {
    // registra schermo
    document.querySelectorAll('.screen').forEach(el => {
      this.screens[el.id.replace('screen-', '')] = el;
    });

    // --- home ---
    $('btn-play').addEventListener('click', () => { sfx.click(); this.cb.onPlay(save.getSave().lastMap); });
    $('btn-maps').addEventListener('click', () => { sfx.click(); this.cb.onMaps(); });
    $('btn-mute').addEventListener('click', () => this.cb.onMuteToggle());

    // --- maps ---
    $('btn-maps-back').addEventListener('click', () => { sfx.click(); this.show('home'); });
    this.buildMapCards(input);

    // --- game over ---
    $('btn-retry').addEventListener('click', () => { sfx.click(); this.cb.onRetry(); });
    $('btn-go-maps').addEventListener('click', () => { sfx.click(); this.cb.onMaps(); });
    $('btn-go-home').addEventListener('click', () => { sfx.click(); this.cb.onHome(); });
    const dbl = $('btn-double');
    if (dbl) dbl.addEventListener('click', () => { sfx.click(); this.cb.onDoubleCoins(); });

    // --- pause ---
    $('btn-resume').addEventListener('click', () => { sfx.click(); this.cb.onResume(); });
    $('btn-pause-home').addEventListener('click', () => { sfx.click(); this.cb.onHome(); });

    // hover sounds
    document.querySelectorAll('button').forEach(b => {
      b.addEventListener('mouseenter', () => sfx.hover());
    });

    // most-ra mute in gameover se presente
    this.refreshMuteIcon();
  }

  // ---------- navigazione ----------
  show(name) {
    if (this.current === name) return;
    for (const k in this.screens) {
      this.screens[k].classList.toggle('active', k === name);
    }
    this.current = name;
    if (name !== 'hud') $('hud').classList.remove('active');
  }

  showHUD() { $('hud').classList.add('active'); }
  hideHUD() { $('hud').classList.remove('active'); }

  // ---------- home ----------
  refreshHome() {
    const s = save.getSave();
    const best = Math.max(...s.best);
    $('home-best').textContent = best > 0 ? best.toLocaleString('en-US') : '—';
    $('home-coins').textContent = s.coins.toLocaleString('en-US');
    $('home-map-name').textContent = MAPS[s.lastMap].name;
  }

  // ---------- selezione mappe ----------
  buildMapCards(input) {
    const grid = $('map-grid');
    grid.innerHTML = '';
    MAPS.forEach((map, i) => {
      const s = save.getSave();
      const unlocked = s.unlocked[i];
      const affordable = s.coins >= map.cost;
      const best = s.best[i];

      const card = document.createElement('div');
      card.className = 'map-card' + (unlocked ? '' : ' locked');
      card.style.setProperty('--sky1', '#' + map.skyTop.toString(16).padStart(6, '0'));
      card.style.setProperty('--sky2', '#' + map.skyBottom.toString(16).padStart(6, '0'));
      card.style.setProperty('--rail', '#' + map.railColor.toString(16).padStart(6, '0'));
      card.style.setProperty('--accent', '#' + map.rocketAccent.toString(16).padStart(6, '0'));

      card.innerHTML = `
        <div class="map-preview">
          <div class="map-sky"></div>
          <div class="map-track"></div>
          <div class="map-coin"></div>
          <div class="map-coin c2"></div>
          <div class="map-rocket">${ROCKET_SVG}</div>
          ${unlocked ? '' : `<div class="map-lock">${LOCK_SVG}</div>`}
        </div>
        <div class="map-info">
          <div class="map-name">${map.name}</div>
          <div class="map-tag">${map.tagline}</div>
          <div class="map-meta">
            <span class="map-record">${best > 0 ? '★ ' + best.toLocaleString('en-US') : 'No best score'}</span>
          </div>
          <button class="map-btn ${unlocked ? 'play' : affordable ? 'unlock' : 'locked'}">
            ${unlocked ? 'PLAY' : affordable ? `UNLOCK · ${map.cost} ◉` : `${map.cost} ◉`}
          </button>
        </div>`;

      const btn = card.querySelector('.map-btn');
      const tryPlay = () => {
        if (save.isUnlocked(i)) { sfx.click(); this.cb.onPlay(i); return true; }
        if (save.canAfford(map.cost)) { this.cb.onUnlock(i, card); return true; }
        sfx.click(); this.toast('Not enough coins!');
        return false;
      };
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const wasLocked = card.classList.contains('locked');
        if (wasLocked) { tryPlay(); }
        else if (save.isUnlocked(i)) { sfx.click(); this.cb.onPlay(i); }
      });
      card.addEventListener('click', () => {
        if (save.isUnlocked(i)) { sfx.click(); this.cb.onPlay(i); }
      });
      grid.appendChild(card);
    });
  }

  rebuildMapCards() { this.buildMapCards(); }

  // animazione sblocco
  playUnlockAnim(card) {
    card.classList.add('unlocking');
    sfx.unlock();
    // coriandoli DOM
    const colors = ['#ff4fa3', '#00e5ff', '#ffd32a', '#7dff5a', '#b14dff'];
    for (let i = 0; i < 24; i++) {
      const p = document.createElement('div');
      p.className = 'confetti';
      p.style.left = '50%';
      p.style.top = '40%';
      p.style.background = colors[i % colors.length];
      p.style.animationDelay = (i * 0.03) + 's';
      card.appendChild(p);
      setTimeout(() => p.remove(), 1400);
    }
    setTimeout(() => {
      card.classList.remove('unlocking', 'locked');
      card.querySelector('.map-lock')?.remove();
      const btn = card.querySelector('.map-btn');
      btn.className = 'map-btn play';
      btn.textContent = 'PLAY';
    }, 1100);
  }

  // ---------- HUD ----------
  hudScore(v) { $('hud-score').textContent = Math.floor(v).toLocaleString('en-US'); }
  hudCoins(v) { $('hud-coins').textContent = '+' + v; }
  hudBest(v) { $('hud-best').textContent = 'Best ' + v.toLocaleString('en-US'); }

  // ---------- game over ----------
  gameOver({ score, best, isRecord, coins, mapIdx, canDouble }) {
    this.show('gameover');
    const map = MAPS[mapIdx];
    $('go-map-name').textContent = map.name;
    $('go-score').textContent = '0';
    $('go-best').textContent = best.toLocaleString('en-US');
    $('go-coins').textContent = '+' + coins;
    $('record-banner').classList.toggle('show', isRecord);
    const dbl = $('btn-double');
    if (dbl) {
      dbl.style.display = canDouble ? '' : 'none';
      dbl.innerHTML = `DOUBLE COINS <span class="dbl-ads">· watch an ad</span>`;
    }
    // count-up punteggio
    this._countAnim = animateCount($('go-score'), score, 900);
    if (isRecord) {
      setTimeout(() => { sfx.record(); $('record-banner').classList.add('pop'); }, 500);
    }
  }

  hideGameOverScore() { /* niente */ }

  // ---------- pausa ----------
  showPause() { $('pause-overlay').classList.add('active'); }
  hidePause() { $('pause-overlay').classList.remove('active'); }

  // ---------- toast ----------
  toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.remove('show'), 1800);
  }

  refreshMuteIcon() {
    const m = save.getSave().muted;
    $('btn-mute').innerHTML = m ? ICON_VOL_OFF : ICON_VOL_ON;
    const mm = $('btn-mute-game');
    if (mm) mm.innerHTML = m ? ICON_VOL_OFF : ICON_VOL_ON;
  }
}

// ---------- animazione contatore ----------
function animateCount(el, target, dur) {
  const t0 = performance.now();
  let raf;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    const ease = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.floor(target * ease).toLocaleString('en-US');
    if (k < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

// ---------- icone SVG inline ----------
const ROCKET_SVG = `<svg viewBox="0 0 64 64" width="46" height="46"><path d="M8 52h48" stroke="#9fb2b8" stroke-width="4" stroke-linecap="round"/><path d="M14 46h36" stroke="#00e5ff" stroke-width="2" stroke-linecap="round" opacity="0.8"/><circle cx="30" cy="34" r="7" fill="#f0b98d"/><path d="M24 32a7 7 0 0 1 12 0z" fill="#ffd32a"/><path d="M22 44l-8 6M38 44l8 6" stroke="#ff4757" stroke-width="5" stroke-linecap="round"/><path d="M26 44l-3 8M34 44l3 8" stroke="#26323a" stroke-width="6" stroke-linecap="round"/><path d="M27 52l-2 4M33 52l2 4" stroke="#00e5ff" stroke-width="3" stroke-linecap="round"/></svg>`;
const LOCK_SVG = `<svg viewBox="0 0 24 24" width="30" height="30" fill="#fff"><path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 1 1 6 0v3H9z"/></svg>`;
const ICON_VOL_ON = `<svg viewBox="0 0 24 24" width="22" height="22" fill="#fff"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>`;
const ICON_VOL_OFF = `<svg viewBox="0 0 24 24" width="22" height="22" fill="#fff"><path d="M3 9v6h4l5 5V4L7 9H3zm13.6 3l2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4-2.7-2.7z"/></svg>`;

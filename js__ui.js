// ============================================================
// UI: schermate DOM, HUD, selezione mappe, animazioni.
// Tutto il layout è in index.html + style.css; qui solo logica.
// ============================================================
import { MAPS } from './js__config.js?v=5';
import { sfx } from './js__audio.js?v=5';
import * as save from './js__save.js?v=5';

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

    // --- legenda comandi (modal glassmorphism) ---
    const legend = $('modal-legend');
    const openLegend = () => { sfx.click(); legend.classList.add('open'); };
    const closeLegend = () => legend.classList.remove('open');
    $('btn-legend').addEventListener('click', openLegend);
    $('btn-legend-close').addEventListener('click', closeLegend);
    legend.addEventListener('click', (e) => { if (e.target === legend) closeLegend(); });
    window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && legend.classList.contains('open')) closeLegend(); });

    // --- maps ---
    $('btn-maps-back').addEventListener('click', () => { sfx.click(); this.show('home'); });
    this.buildMapCards(input);

    // --- game over ---
    $('btn-retry').addEventListener('click', () => { sfx.click(); this.cb.onRetry(); });
    $('btn-go-maps').addEventListener('click', () => { sfx.click(); this.cb.onMaps(); });
    $('btn-go-home').addEventListener('click', () => { sfx.click(); this.cb.onHome(); });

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
    $('home-best').textContent = best > 0 ? best.toLocaleString('en-US') + 'm' : '—';
    $('home-map-name').textContent = MAPS[s.lastMap].name;
  }

  // ---------- selezione mappe ----------
  buildMapCards(input) {
    const grid = $('map-grid');
    grid.innerHTML = '';
    MAPS.forEach((map, i) => {
      const s = save.getSave();
      const best = s.best[i];

      const card = document.createElement('div');
      card.className = 'map-card';
      card.style.setProperty('--sky1', '#' + map.skyTop.toString(16).padStart(6, '0'));
      card.style.setProperty('--sky2', '#' + map.skyBottom.toString(16).padStart(6, '0'));
      card.style.setProperty('--rail', '#' + map.railColor.toString(16).padStart(6, '0'));
      card.style.setProperty('--accent', '#' + map.rocketAccent.toString(16).padStart(6, '0'));

      card.innerHTML = `
        <div class="map-preview">
          <div class="map-sky"></div>
          <div class="map-track"></div>
          <div class="map-rocket">${ROCKET_SVG}</div>
        </div>
        <div class="map-info">
          <div class="map-name">${map.name}</div>
          <div class="map-tag">${map.tagline}</div>
          <div class="map-meta">
            <span class="map-record">${best > 0 ? '★ ' + best.toLocaleString('en-US') + 'm' : 'No best score'}</span>
          </div>
          <button class="map-btn play">PLAY</button>
        </div>`;

      const play = () => { sfx.click(); this.cb.onPlay(i); };
      card.querySelector('.map-btn').addEventListener('click', (e) => {
        e.stopPropagation(); play();
      });
      card.addEventListener('click', play);
      grid.appendChild(card);
    });
  }

  rebuildMapCards() { this.buildMapCards(); }

  // ---------- HUD ----------
  hudDist(v) { $('hud-dist').textContent = Math.floor(v).toLocaleString('en-US') + 'm'; }
  hudSpeed(ms) { $('hud-speed').textContent = Math.round(ms * 3.6) + ' km/h'; }
  hudBest(v) { $('hud-best').textContent = 'BEST: ' + Math.floor(v).toLocaleString('en-US') + 'm'; }

  // ---------- game over ----------
  gameOver({ dist, best, isRecord, mapIdx }) {
    this.show('gameover');
    const map = MAPS[mapIdx];
    $('go-map-name').textContent = map.name;
    $('go-score').textContent = '0m';
    $('go-best').textContent = Math.floor(best).toLocaleString('en-US') + 'm';
    $('record-banner').classList.toggle('show', isRecord);
    // count-up distanza
    this._countAnim = animateCount($('go-score'), dist, 900, true);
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
function animateCount(el, target, dur, suffixM = false) {
  const t0 = performance.now();
  let raf;
  const step = (t) => {
    const k = Math.min(1, (t - t0) / dur);
    const ease = 1 - Math.pow(1 - k, 3);
    el.textContent = Math.floor(target * ease).toLocaleString('en-US') + (suffixM ? 'm' : '');
    if (k < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

// ---------- icone SVG inline ----------
const ROCKET_SVG = `<svg viewBox="0 0 64 64" width="46" height="46"><path d="M8 52h48" stroke="#9fb2b8" stroke-width="4" stroke-linecap="round"/><path d="M14 46h36" stroke="#00e5ff" stroke-width="2" stroke-linecap="round" opacity="0.8"/><circle cx="30" cy="34" r="7" fill="#f0b98d"/><path d="M24 32a7 7 0 0 1 12 0z" fill="#ffd32a"/><path d="M22 44l-8 6M38 44l8 6" stroke="#ff4757" stroke-width="5" stroke-linecap="round"/><path d="M26 44l-3 8M34 44l3 8" stroke="#26323a" stroke-width="6" stroke-linecap="round"/><path d="M27 52l-2 4M33 52l2 4" stroke="#00e5ff" stroke-width="3" stroke-linecap="round"/></svg>`;
const ICON_VOL_ON = `<svg viewBox="0 0 24 24" width="22" height="22" fill="#fff"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>`;
const ICON_VOL_OFF = `<svg viewBox="0 0 24 24" width="22" height="22" fill="#fff"><path d="M3 9v6h4l5 5V4L7 9H3zm13.6 3l2.7-2.7-1.4-1.4-2.7 2.7-2.7-2.7-1.4 1.4 2.7 2.7-2.7 2.7 1.4 1.4 2.7-2.7 2.7 2.7 1.4-1.4-2.7-2.7z"/></svg>`;

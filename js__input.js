// ============================================================
// Input: tastiera (frecce/WASD/spazio) + touch (pulsanti + swipe)
// ============================================================

export class Input {
  constructor() {
    this.onAction = null;      // cb(action) azioni discrete: 'left','right','jump'
    this.duckHeld = false;     // stato mantenuto
    this.paused = false;
    this._queue = [];
    this.isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    this._bindKeyboard();
  }

  _bindKeyboard() {
    const map = {
      ArrowLeft: 'left', KeyA: 'left',
      ArrowRight: 'right', KeyD: 'right',
      ArrowUp: 'jump', Space: 'jump', KeyW: 'jump', Enter: 'jump', NumpadEnter: 'jump',
    };
    window.addEventListener('keydown', (e) => {
      if (e.repeat) { if (map[e.code] === 'jump') e.preventDefault(); return; }
      const a = map[e.code];
      if (a) { e.preventDefault(); this._emit(a); }
      if (e.code === 'ArrowDown' || e.code === 'KeyS') { this.duckHeld = true; this._emit('duck'); }
      if (e.code === 'KeyP' || e.code === 'Escape') this._emit('pause');
      if (e.code === 'KeyM') this._emit('mute');
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'ArrowDown' || e.code === 'KeyS') this.duckHeld = false;
    });
  }

  // collegamento dei pulsanti touch (chiamato da ui.js)
  bindTouchButton(el, action) {
    const start = (e) => {
      e.preventDefault();
      el.classList.add('pressed');
      if (action === 'duck') this.duckHeld = true;
      this._emit(action);
    };
    const end = (e) => {
      e.preventDefault();
      el.classList.remove('pressed');
      if (action === 'duck') this.duckHeld = false;
    };
    el.addEventListener('pointerdown', start);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', end);
  }

  // swipe sul canvas di gioco
  bindSwipe(el) {
    let x0 = 0, y0 = 0, t0 = 0;
    el.addEventListener('pointerdown', (e) => {
      x0 = e.clientX; y0 = e.clientY; t0 = performance.now();
    });
    el.addEventListener('pointerup', (e) => {
      const dx = e.clientX - x0, dy = e.clientY - y0;
      const dt = performance.now() - t0;
      if (dt > 500) return;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
        this._emit(dx > 0 ? 'right' : 'left');
      } else if (dy < -40) {
        this._emit('jump');
      } else if (dy > 40) {
        this.duckHeld = true;
        this._emit('duck');
        setTimeout(() => { this.duckHeld = false; }, 450);
      }
    });
  }

  _emit(action) {
    if (this.onAction) this.onAction(action);
    else this._queue.push(action);
  }

  flush() {
    const q = this._queue;
    this._queue = [];
    return q;
  }
}

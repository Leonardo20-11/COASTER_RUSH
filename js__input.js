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
    // e.code = tasto fisico (funziona con NumLock ON/OFF); e.key = fallback
    const map = {
      // LEAN / DODGE SINISTRA
      ArrowLeft: 'left', KeyA: 'left',
      Numpad4: 'left', Numpad7: 'left', Numpad1: 'left',
      // LEAN / DODGE DESTRA
      ArrowRight: 'right', KeyD: 'right',
      Numpad6: 'right', Numpad9: 'right', Numpad3: 'right',
      // SALTO
      ArrowUp: 'jump', Space: 'jump', KeyW: 'jump',
      Enter: 'jump', NumpadEnter: 'jump', Numpad8: 'jump',
    };
    // fallback su e.key per tastiere che riportano codici non standard
    const keyMap = {
      ArrowLeft: 'left', a: 'left', A: 'left',
      ArrowRight: 'right', d: 'right', D: 'right',
      ArrowUp: 'jump', ' ': 'jump', w: 'jump', W: 'jump',
      Enter: 'jump', '8': 'jump',
      '4': 'left', '6': 'right',
      '7': 'left', '1': 'left', '9': 'right', '3': 'right',
    };
    const isDuckCode = (c) => c === 'ArrowDown' || c === 'KeyS' || c === 'Numpad2';
    const isDuckKey = (k) => k === 'ArrowDown' || k === 's' || k === 'S' || k === '2';
    window.addEventListener('keydown', (e) => {
      let a = map[e.code];
      if (!a && e.key && keyMap[e.key] !== undefined) a = keyMap[e.key];
      if (e.repeat) { if (a === 'jump') e.preventDefault(); return; }
      if (a === 'duck' || isDuckCode(e.code) || isDuckKey(e.key)) {
        e.preventDefault();
        this.duckHeld = true;
        this._emit('duck');
        return;
      }
      if (a) { e.preventDefault(); this._emit(a); }
      if (e.code === 'KeyP' || e.code === 'Escape') this._emit('pause');
      if (e.code === 'KeyM') this._emit('mute');
    });
    window.addEventListener('keyup', (e) => {
      if (isDuckCode(e.code) || isDuckKey(e.key)) this.duckHeld = false;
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

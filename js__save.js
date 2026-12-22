// ============================================================
// Salvataggi persistenti: sblocchi, record, mute
// Modalita' puramente basata sul record: nessuna moneta.
// Usa CrazyGames Data API se disponibile, altrimenti localStorage
// ============================================================
import * as sdk from './js__sdk.js?v=4';

const KEY = 'coaster_rush_save_v1';

function defaults() {
  return {
    unlocked: [true, true, true, true],
    best: [0, 0, 0, 0],             // record per mappa (indice = mappa)
    muted: false,
    musicOn: true,
    lastMap: 0,
  };
}

let data = null;

export async function loadSave() {
  // 1) prova CrazyGames data API
  try {
    if (sdk.isAvailable() && sdk.dataReady) {
      const raw = await sdk.dataGet(KEY);
      if (raw) { data = { ...defaults(), ...JSON.parse(raw) }; return data; }
    }
  } catch (e) { /* fallback */ }
  // 2) localStorage
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { data = { ...defaults(), ...JSON.parse(raw) }; return data; }
  } catch (e) { /* ignore */ }
  data = defaults();
  return data;
}

function persist() {
  const json = JSON.stringify(data);
  try { localStorage.setItem(KEY, json); } catch (e) {}
  try { sdk.dataSet(KEY, json); } catch (e) {}
}

export function getSave() { return data || defaults(); }
export function isUnlocked(i) { return true; } // modalita' record: tutte le track aperte
export function getBest(i) { return getSave().best[i]; }
export function setBest(i, v) { const s = getSave(); if (v > s.best[i]) { s.best[i] = v; persist(); } }

export function setMuted(m) { const s = getSave(); s.muted = m; persist(); }
export function setMusicOn(m) { const s = getSave(); s.musicOn = m; persist(); }
export function setLastMap(i) { getSave().lastMap = i; persist(); }

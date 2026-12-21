// ============================================================
// Salvataggi persistenti: monete, sblocchi, record, mute
// Usa CrazyGames Data API se disponibile, altrimenti localStorage
// ============================================================
import { MAPS } from './js__config.js?v=2';
import * as sdk from './js__sdk.js?v=2';

const KEY = 'coaster_rush_save_v1';

function defaults() {
  return {
    coins: 0,                       // monete totali in banca
    unlocked: [true, false, false, false],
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
export function isUnlocked(i) { return getSave().unlocked[i]; }
export function getBest(i) { return getSave().best[i]; }
export function setBest(i, v) { const s = getSave(); if (v > s.best[i]) { s.best[i] = v; persist(); } }
export function addCoins(n) { const s = getSave(); s.coins += n; persist(); return s.coins; }
export function canAfford(cost) { return getSave().coins >= cost; }

export function unlockMap(i) {
  const s = getSave();
  const cost = MAPS[i].cost;
  if (s.unlocked[i] || s.coins < cost) return false;
  s.coins -= cost;
  s.unlocked[i] = true;
  persist();
  return true;
}

export function setMuted(m) { const s = getSave(); s.muted = m; persist(); }
export function setMusicOn(m) { const s = getSave(); s.musicOn = m; persist(); }
export function setLastMap(i) { getSave().lastMap = i; persist(); }

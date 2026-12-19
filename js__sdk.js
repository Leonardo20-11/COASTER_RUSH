// ============================================================
// Integrazione CrazyGames HTML5 SDK v3
// Con fallback locale se l'SDK non è disponibile (sviluppo)
// Docs: https://docs.crazygames.com
// ============================================================

const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
let sdkPromise = null;
let sdkObj = null;
export let dataReady = false;

export function isAvailable() { return !!sdkObj; }

// Carica l'SDK in background; NON blocca mai l'avvio del gioco.
// Le funzioni sdk.* sono no-op sicure finche' l'SDK non e' pronto.
export function init() {
  if (sdkPromise) return sdkPromise;
  sdkPromise = (async () => {
    // se gia' presente nell'ambiente, inizializzalo
    if (window.CrazyGames && window.CrazyGames.SDK) {
      try { await Promise.race([window.CrazyGames.SDK.init?.(), timeout(2500)]); sdkObj = window.CrazyGames.SDK; }
      catch (e) { sdkObj = window.CrazyGames.SDK; }
      safeSetDataReady();
      return;
    }
    await new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = SDK_URL;
      s.async = true;
      let settled = false;
      const done = () => { if (!settled) { settled = true; resolve(); } };
      s.onload = () => {
        const cg = window.CrazyGames && window.CrazyGames.SDK;
        sdkObj = cg || null;
        if (cg && typeof cg.init === 'function') {
          Promise.race([Promise.resolve().then(() => cg.init()).catch(() => {}), timeout(2500)])
            .then(safeSetDataReady);
        } else safeSetDataReady();
        done();
      };
      s.onerror = done;
      document.head.appendChild(s);
      setTimeout(done, 5000);
    });
    safeSetDataReady();
  })();
  return sdkPromise;
}

function timeout(ms) { return new Promise(r => setTimeout(r, ms)); }
function safeSetDataReady() {
  try { dataReady = !!(sdkObj && sdkObj.data); } catch (e) { dataReady = false; }
}

// --- Game lifecycle ---
export function loadingStart() { try { sdkObj?.game?.loadingStart?.(); } catch (e) {} }
export function loadingStop()  { try { sdkObj?.game?.loadingStop?.(); } catch (e) {} }
export function gameplayStart() { try { sdkObj?.game?.gameplayStart?.(); } catch (e) {} }
export function gameplayStop()  { try { sdkObj?.game?.gameplayStop?.(); } catch (e) {} }
export function happyTime()     { try { sdkObj?.game?.happytime?.(); } catch (e) {} }

// --- Annunci ---
// showAd(type): 'midgame' | 'rewarded'. Ritorna Promise<boolean> (true = completato)
export function showAd(type) {
  return new Promise((resolve) => {
    if (!sdkObj || !sdkObj.ad) { resolve(false); return; }
    let done = false;
    const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
    try {
      sdkObj.ad.requestAd(type, {
        adStarted: () => {},
        adFinished: () => finish(true),
        adError: () => finish(false),
      });
    } catch (e) { finish(false); }
    // sicurezza: non lasciare la promessa appesa
    setTimeout(() => finish(false), 30000);
  });
}

// --- Persistenza dati (condivisa tra dispositivi se l'utente è loggato) ---
export async function dataGet(key) {
  try { return sdkObj?.data?.getItem ? await sdkObj.data.getItem(key) : null; }
  catch (e) { return null; }
}
export function dataSet(key, value) {
  try { sdkObj?.data?.setItem?.(key, value); } catch (e) {}
}

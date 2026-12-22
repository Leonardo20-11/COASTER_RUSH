// ============================================================
// Texture PBR procedurali (canvas): niente URL esterni.
// Ogni set produce albedo + normal map + roughness map.
// Le normal map sono derivate da heightfield via Sobel.
// ============================================================
import * as THREE from 'three';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function toTex(c, { srgb = true, repeat = null } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}

// heightfield (grigio) -> tangent-space normal map
function heightToNormal(heightCanvas, strength = 2.0) {
  const w = heightCanvas.width, h = heightCanvas.height;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const [c, g] = canvas(w, h);
  const out = g.createImageData(w, h);
  const d = out.data;
  const hv = (x, y) => {
    x = (x + w) % w; y = (y + h) % h;
    return src[(y * w + x) * 4] / 255;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (hv(x + 1, y) - hv(x - 1, y)) * strength;
      const dy = (hv(x, y + 1) - hv(x, y - 1)) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * w + x) * 4;
      d[i] = (-dx * inv * 0.5 + 0.5) * 255;
      d[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
      d[i + 2] = inv * 255;
      d[i + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return toTex(c, { srgb: false });
}

// noise value deterministico 1D/2D economico
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return hash2(xi, yi) * (1 - u) * (1 - v) + hash2(xi + 1, yi) * u * (1 - v)
       + hash2(xi, yi + 1) * (1 - u) * v + hash2(xi + 1, yi + 1) * u * v;
}
function fbm(x, y, oct = 4) {
  let a = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { a += amp * vnoise(x * f, y * f); amp *= 0.5; f *= 2.1; }
  return a;
}

// ------------------------------------------------------------
// ACCIAIO SPAZZOLATO per il rail:vene longitudinali, graffi,
// giunti di saldatura, bulloni. height -> normal map.
// ------------------------------------------------------------
function _steelMaps(size = 1024) {
  const [ca, ga] = canvas(size, size);
  const [ch, gh] = canvas(size, size);
  const img = ga.createImageData(size, size);
  const himg = gh.createImageData(size, size);
  const SEAM = size; // un giunto di saldatura per tile (1 tile = 4m di binario)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // venature orizzontali sottili (spazzolatura)
      const streak = fbm(x * 0.02, y * 0.9, 3) * 0.6 + fbm(x * 0.11, y * 2.4, 2) * 0.4;
      // graffi casuali: linee molto sottili lungo x
      const scratch = Math.abs(Math.sin(x * 0.9 + fbm(x * 0.03, y * 0.05, 2) * 20)) > 0.985 ? 0.25 : 0;
      // giunto di saldatura verticale ogni SEAM px
      const seamD = Math.min(x % SEAM, SEAM - (x % SEAM));
      const seam = seamD < 2 ? 0.55 : seamD < 5 ? 0.18 : 0;
      // bulloni: due file orizzontali
      const by = (y % (SEAM / 2)) ;
      const boltRow = by < 7 || by > SEAM / 2 - 7;
      const bx = x % (SEAM / 2);
      const bolt = boltRow && (bx < 7 || bx > SEAM / 2 - 7) ? 0.4 : 0;
      const v = 150 + (streak - 0.5) * 46 - scratch * 60 - seam * 70 - bolt * 55;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(30, Math.min(235, v));
      img.data[i + 3] = 255;
      // height: venature + seam + bulloni in rilievo
      const hv = 128 + (streak - 0.5) * 40 + seam * 90 - bolt * 60 + scratch * 30;
      himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = Math.max(0, Math.min(255, hv));
      himg.data[i + 3] = 255;
    }
  }
  ga.putImageData(img, 0, 0);
  gh.putImageData(himg, 0, 0);
  // roughness: acciaio lucido con venature più ruvide + seam opaca
  const [cr, gr] = canvas(size, size);
  const rimg = gr.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const seamD = Math.min(x % SEAM, SEAM - (x % SEAM));
    const seam = seamD < 5 ? 0.35 : 0;
    const v = 60 + fbm(x * 0.05, y * 0.4, 3) * 55 + seam * 120;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = Math.min(255, v);
    rimg.data[i + 3] = 255;
  }
  gr.putImageData(rimg, 0, 0);
  return {
    map: toTex(ca),
    normalMap: heightToNormal(ch, 1.6),
    roughnessMap: toTex(cr, { srgb: false }),
  };
}

// ------------------------------------------------------------
// ROCCIA / SCARPATA: strati sedimentari orizzontali, crepe,
// muffa nella parte bassa. Usata su isole e scogliere.
// ------------------------------------------------------------
function _rockMaps(size = 1024) {
  const [ca, ga] = canvas(size, size);
  const [ch, gh] = canvas(size, size);
  const img = ga.createImageData(size, size);
  const himg = gh.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // strati orizzontali: bande di colore diverse
      const band = Math.sin(y * 0.11 + fbm(x * 0.02, y * 0.02, 3) * 6) * 0.5 + 0.5;
      const strata = Math.floor((y + fbm(x * 0.015, y * 0.015, 3) * 18) / 26) % 3;
      const base = [0.34, 0.36, 0.33][strata];
      const tint = [0.05, 0.02, 0.07][strata];
      const grain = fbm(x * 0.09, y * 0.09, 4) - 0.5;
      const crack = Math.abs(fbm(x * 0.05, y * 0.05, 3) - 0.5) < 0.015 ? -0.22 : 0;
      // vegetazione: verde che cresce nelle zone "piatte" (rumore medio)
      const veg = THREE.MathUtils.clamp((fbm(x * 0.03 + 9, y * 0.03, 3) - 0.45) * 4, 0, 1) * (y < size * 0.6 ? 0.8 : 0.25);
      let r = base + tint + grain * 0.35 + crack;
      let g = base * 1.08 + grain * 0.3 + crack;
      let b = base * 0.9 + grain * 0.28 + crack;
      // mescola muschio/erba
      r = r * (1 - veg) + 0.16 * veg;
      g = g * (1 - veg) + 0.34 * veg;
      b = b * (1 - veg) + 0.13 * veg;
      img.data[i] = Math.min(255, r * 255); img.data[i + 1] = Math.min(255, g * 255);
      img.data[i + 2] = Math.min(255, b * 255); img.data[i + 3] = 255;
      const hv = 128 + (band - 0.5) * 36 + grain * 60 + crack * 160 + veg * 20;
      himg.data[i] = himg.data[i + 1] = himg.data[i + 2] = Math.max(0, Math.min(255, hv));
      himg.data[i + 3] = 255;
    }
  }
  ga.putImageData(img, 0, 0); gh.putImageData(himg, 0, 0);
  // roughness: roccia umida in basso (scuro), asciutta in alto
  const [cr, gr] = canvas(size, size);
  const rimg = gr.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const wet = y > size * 0.55 ? 0.35 : 0;
    const v = 190 + fbm(x * 0.06, y * 0.06, 3) * 50 - wet * 90;
    rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = Math.max(40, Math.min(255, v));
    rimg.data[i + 3] = 255;
  }
  gr.putImageData(rimg, 0, 0);
  return { map: toTex(ca), normalMap: heightToNormal(ch, 2.2), roughnessMap: toTex(cr, { srgb: false }) };
}

// ------------------------------------------------------------
// ERBA / MUSCHIO: ciuffi erbosi per le superfici piatte.
// ------------------------------------------------------------
function _grassMaps(size = 1024) {
  const [ca, ga] = canvas(size, size);
  const img = ga.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const blade = Math.abs(Math.sin(x * 0.7 + fbm(x * 0.04, y * 0.04, 3) * 12));
    const n = fbm(x * 0.08, y * 0.08, 4);
    const v = 0.5 + (n - 0.5) * 0.7 + (blade > 0.8 ? 0.18 : 0);
    img.data[i] = 30 + v * 90;       // R
    img.data[i + 1] = 90 + v * 130;  // G
    img.data[i + 2] = 30 + v * 55;   // B
    img.data[i + 3] = 255;
  }
  ga.putImageData(img, 0, 0);
  return { map: toTex(ca) };
}

// ------------------------------------------------------------
// CORTECCIA: scanalature verticali scure per i tronchi.
// ------------------------------------------------------------
function _barkMaps(size = 512) {
  const [ca, ga] = canvas(size, size);
  const img = ga.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const furrow = Math.abs(Math.sin(x * 0.35 + fbm(x * 0.02, y * 0.01, 3) * 8));
    const n = fbm(x * 0.1, y * 0.02, 3);
    const v = 0.55 + n * 0.5 - (furrow > 0.75 ? 0.35 : 0);
    img.data[i] = 62 * v + 30; img.data[i + 1] = 44 * v + 22; img.data[i + 2] = 26 * v + 14;
    img.data[i + 3] = 255;
  }
  ga.putImageData(img, 0, 0);
  return { map: toTex(ca) };
}

// ------------------------------------------------------------
// TESSUTO: trama a trama per la tuta dell'eroe (normal map).
// ------------------------------------------------------------
function _fabricNormal(size = 256) {
  const [c, g] = canvas(size, size);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const weave = (Math.sin(x * Math.PI) * Math.cos(y * Math.PI)) * 0.5 + 0.5;
    const fine = fbm(x * 0.3, y * 0.3, 2) * 0.3;
    const v = 0.5 + (weave - 0.5) * 0.5 + fine;
    img.data[i] = v * 255; img.data[i + 1] = v * 255; img.data[i + 2] = 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return toTex(c, { srgb: false });
}

// ------------------------------------------------------------
// Cache: le texture procedurali sono costose (~1M px ciascuna).
// Vengono generate UNA volta e riusate da tutti i temi/mondi.
// ------------------------------------------------------------
const _texCache = new Map();
function memoTex(key, size, make) {
  const k = key + ':' + size;
  if (!_texCache.has(k)) _texCache.set(k, make(size));
  return _texCache.get(k);
}
export function steelMaps(size = 512)   { return memoTex('steel', size, _steelMaps); }
export function rockMaps(size = 512)    { return memoTex('rock', size, _rockMaps); }
export function grassMaps(size = 512)   { return memoTex('grass', size, _grassMaps); }
export function barkMaps(size = 256)    { return memoTex('bark', size, _barkMaps); }
export function fabricNormal(size = 256){ return memoTex('fabric', size, _fabricNormal); }

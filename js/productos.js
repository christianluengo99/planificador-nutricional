// Productos de supermercado: consulta a Open Food Facts y lectura de códigos de barras con la cámara.
// Open Food Facts es una base abierta (licencia ODbL) que rellenan voluntarios. Solo se envía el texto o código buscado.
(() => {
  const API = 'https://world.openfoodfacts.org';
  const CAMPOS = 'code,product_name,product_name_es,brands,quantity,nutriments';

  async function pedir(url) {
    const corte = new AbortController(), t = setTimeout(() => corte.abort(), 30000);
    try {
      let r;
      for (let i = 0; i < 4; i++) { // su servidor rechaza alguna petición suelta (5xx): se reintenta
        if (i) await new Promise(ok => setTimeout(ok, 1000 * i));
        r = await fetch(url, { signal: corte.signal, credentials: 'omit' });
        if (r.status < 500) break;
      }
      if (r.status === 404) return null;
      if (r.status === 429) throw new Error('Demasiadas búsquedas seguidas. Espera un minuto y vuelve a probar.');
      if (!r.ok) throw new Error('Open Food Facts no responde ahora. Prueba dentro de un rato.');
      return await r.json();
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('Open Food Facts tarda demasiado. Vuelve a probar.');
      if (e instanceof TypeError || e instanceof SyntaxError) throw new Error('No se ha podido consultar Open Food Facts. Comprueba la conexión a internet.');
      throw e;
    } finally { clearTimeout(t); }
  }

  function aProducto(p) {
    const n = p.nutriments || {};
    const val = k => { const x = parseFloat(n[k + '_100g']); return Number.isFinite(x) && x >= 0 ? Math.round(x * 10) / 10 : null; };
    let kcal = val('energy-kcal');
    if (kcal == null) { const kj = val('energy-kj') ?? val('energy'); if (kj != null) kcal = kj / 4.184; }
    if (kcal != null) kcal = Math.round(kcal);
    const marca = String(p.brands || '').split(',')[0].trim();
    const base = String(p.product_name_es || p.product_name || '').trim() || 'Producto sin nombre';
    const o = { codigo: String(p.code || ''), marca, cantidad: String(p.quantity || '').trim(), kcal, prot: val('proteins'), hc: val('carbohydrates'), grasa: val('fat'), fibra: val('fiber') };
    o.nombre = marca && !base.toLowerCase().includes(marca.toLowerCase()) ? `${base} (${marca})` : base;
    o.falta = ['kcal', 'prot', 'hc', 'grasa'].some(k => o[k] == null);
    // las kcal tienen que cuadrar con los macros; si no, casi siempre es un dato mal copiado de la etiqueta
    const calc = 4 * (o.prot || 0) + 4 * (o.hc || 0) + 9 * (o.grasa || 0) + 2 * (o.fibra || 0);
    o.dudoso = !o.falta && (Math.abs(calc - kcal) > Math.max(25, kcal * 0.2) || o.prot + o.hc + o.grasa > 105);
    return o;
  }

  async function porCodigo(codigo) {
    const d = await pedir(`${API}/api/v2/product/${encodeURIComponent(codigo)}.json?fields=${CAMPOS}`);
    return d && d.status === 1 && d.product ? aProducto({ code: codigo, ...d.product }) : null;
  }
  async function porNombre(texto) {
    const q = new URLSearchParams({ search_terms: texto, search_simple: 1, action: 'process', json: 1, page_size: 24, countries_tags_en: 'spain', sort_by: 'unique_scans_n', fields: CAMPOS });
    const d = await pedir(`${API}/cgi/search.pl?${q}`);
    // primero los que traen los datos completos
    return (d?.products || []).map(aProducto).sort((a, b) => (a.falta || a.dudoso) - (b.falta || b.dudoso));
  }

  // ---------- Códigos EAN-13 / EAN-8 / UPC-A ----------
  const controlOk = c => /^\d+$/.test(c) && [...c].reverse().reduce((s, x, i) => s + x * (i % 2 ? 3 : 1), 0) % 10 === 0;
  const esCodigo = t => /^(\d{8}|\d{12,13})$/.test(t) && controlOk(t);

  // Anchos (en módulos) de cada cifra. El juego G es el L al revés; el R mide lo mismo que el L.
  const L = ['3211', '2221', '2122', '1411', '1132', '1231', '1114', '1312', '1213', '3112'].map(s => [...s].map(Number));
  const G = L.map(a => [...a].reverse());
  const PARIDAD = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

  function cifra(t, i, conG) {
    const total = t[i] + t[i + 1] + t[i + 2] + t[i + 3];
    let mejor = null, err = 1.5; // error máximo admitido, en módulos
    for (const [juego, tabla] of conG ? [['L', L], ['G', G]] : [['L', L]]) tabla.forEach((p, n) => {
      const e = p.reduce((s, m, k) => s + Math.abs(t[i + k] / total * 7 - m), 0);
      if (e < err) { err = e; mejor = { n, juego }; }
    });
    return mejor;
  }
  function desdeTramos(t, i, porLado) { // t[i] = primera barra
    const fin = i + 11 + porLado * 8;
    if (fin > t.length) return null;
    let total = 0; for (let k = i; k < fin; k++) total += t[k];
    const mod = total / (11 + porLado * 14);
    const guardas = [i, i + 1, i + 2, ...[0, 1, 2, 3, 4].map(k => i + 3 + porLado * 4 + k), fin - 3, fin - 2, fin - 1];
    if (guardas.some(k => t[k] < mod * .4 || t[k] > mod * 1.8)) return null;
    let s = '', par = '';
    for (let k = 0; k < porLado; k++) { const c = cifra(t, i + 3 + k * 4, porLado === 6); if (!c) return null; s += c.n; par += c.juego; }
    for (let k = 0; k < porLado; k++) { const c = cifra(t, i + 8 + porLado * 4 + k * 4, false); if (!c) return null; s += c.n; }
    if (porLado === 6) { const p = PARIDAD.indexOf(par); if (p < 0) return null; s = p + s; }
    return controlOk(s) ? s : null;
  }
  function leerLinea(gris) {
    const n = gris.length, r = Math.max(8, n >> 5), suma = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) suma[i + 1] = suma[i] + gris[i];
    // umbral local, para que las sombras no molesten
    const t = []; let ant = null;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - r), b = Math.min(n, i + r + 1), negro = gris[i] < (suma[b] - suma[a]) / (b - a) - 4;
      if (negro === ant) t[t.length - 1]++; else { t.push(1); if (ant === null && negro) t.unshift(0); ant = negro; }
    }
    for (const tr of [t, t.length % 2 ? [...t].reverse() : [0, ...[...t].reverse()]]) // también boca abajo
      for (let i = 1; i < tr.length; i += 2) { const c = desdeTramos(tr, i, 6) || (tr[i - 1] > tr[i] * 4 && desdeTramos(tr, i, 4)); if (c) return c; }
    return null;
  }
  function leerImagen({ data, width: w, height: h }) {
    const votos = {};
    for (let k = 1; k < 24; k++) {
      const y = Math.floor(h * k / 24), g = new Float32Array(w);
      for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; g[x] = data[i] * .3 + data[i + 1] * .59 + data[i + 2] * .11; }
      const c = leerLinea(g);
      if (c && (votos[c] = (votos[c] || 0) + 1) >= 2) return c; // dos líneas iguales: lectura fiable
    }
    return null;
  }

  // Lee de la cámara hasta encontrar un código. Se apaga sola cuando el vídeo desaparece de la página.
  async function escanear(video, alLeer) {
    const flujo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
    const parar = () => flujo.getTracks().forEach(t => t.stop());
    if (!video.isConnected) { parar(); return; }
    video.srcObject = flujo;
    try { await video.play(); } catch (e) { parar(); if (!video.isConnected) return; throw e; }
    let nativo = null;
    try { if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('ean_13')) nativo = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] }); } catch (e) { /* se usa el lector propio */ }
    const lienzo = document.createElement('canvas'), ctx = lienzo.getContext('2d', { willReadFrequently: true });
    let ultimo = null;
    const paso = async () => {
      if (!video.isConnected) { parar(); return; }
      let c = null;
      try {
        if (nativo) c = (await nativo.detect(video)).map(x => x.rawValue).find(esCodigo) || null;
        if (!c && video.videoWidth) {
          lienzo.width = video.videoWidth; lienzo.height = video.videoHeight;
          ctx.drawImage(video, 0, 0); c = leerImagen(ctx.getImageData(0, 0, lienzo.width, lienzo.height));
        }
      } catch (e) { /* fotograma sin datos: se prueba con el siguiente */ }
      if (!video.isConnected) { parar(); return; }
      if (c && c === ultimo) { parar(); alLeer(c); return; } // el mismo código en dos lecturas seguidas
      if (c) ultimo = c;
      setTimeout(paso, 120);
    };
    paso();
  }

  window.Productos = { porCodigo, porNombre, escanear, esCodigo, leerImagen, aProducto };
})();

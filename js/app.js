/* Planificador Nutricional — app de una sola página, sin dependencias.
   Los datos se guardan en el navegador (localStorage). Haz copias de seguridad desde "Ajustes y copias". */
'use strict';

// ============ Datos y persistencia ============
const CLAVE = 'planificador-nutricional-v1';
const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
const COMIDAS_DEF = ['Desayuno', 'Media mañana', 'Comida', 'Merienda', 'Cena'];
const ACTIVIDAD = {
  sedentario: ['Sedentario (poco o nada de ejercicio)', 1.2],
  ligera: ['Ligera (1-3 días/semana)', 1.375],
  moderada: ['Moderada (3-5 días/semana)', 1.55],
  alta: ['Alta (6-7 días/semana)', 1.725],
  muy_alta: ['Muy alta (2 sesiones/día, trabajo físico)', 1.9],
};
const OBJETIVOS = ['Pérdida de grasa', 'Ganancia muscular', 'Mantenimiento', 'Salud / patología', 'Rendimiento deportivo', 'Embarazo / lactancia', 'Otro'];

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const ahora = () => new Date().toISOString();
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const CATEG_RECETA = ['Desayuno', 'Comida', 'Cena', 'Snack', 'Guarnición', 'Postre', 'Otro'];

function recetasIniciales(alimentos) {
  const porNombre = new Map(alimentos.map(a => [String(a.nombre).toLowerCase(), a.id]));
  return (window.RECETAS_BASE || []).map(([nombre, categoria, raciones, ings, preparacion]) => ({
    id: uid(), nombre, categoria, raciones, preparacion, notas: '',
    ingredientes: ings.map(([n, gramos]) => ({ alimentoId: porNombre.get(n.toLowerCase()), gramos })).filter(i => i.alimentoId),
  }));
}

// Versión de los valores oficiales de js/alimentos-base.js
const BASE_OFICIAL = 1;
const FUENTE_PROPIA = 'Corregido a mano';
// Pasa a valores oficiales los alimentos de la base antigua que nadie ha corregido; los corregidos se respetan.
function actualizarBaseOficial(d) {
  const nuevos = new Map((window.ALIMENTOS_BASE || []).map(a => [a[0], a])), antiguos = window.ALIMENTOS_VALORES_ANTIGUOS || {};
  d.alimentos.forEach(a => {
    const v = nuevos.get(a.nombre), o = Object.hasOwn(antiguos, a.nombre) && antiguos[a.nombre];
    if (a.fuente || !v || !o) return;
    if (['kcal', 'prot', 'hc', 'grasa', 'fibra'].every((k, i) => Number(a[k]) === o[i])) {
      [, , a.kcal, a.prot, a.hc, a.grasa, a.fibra, a.fuente] = v;
    } else a.fuente = FUENTE_PROPIA;
  });
  d.baseOficial = BASE_OFICIAL;
}

function datosIniciales() {
  const alimentos = (window.ALIMENTOS_BASE || []).map(([nombre, categoria, kcal, prot, hc, grasa, fibra, fuente]) =>
    ({ id: uid(), nombre, categoria, kcal, prot, hc, grasa, fibra, fuente }));
  return {
    version: 1,
    baseOficial: BASE_OFICIAL,
    profesional: { nombre: '', titulo: 'Dietista-Nutricionista', colegiado: '', telefono: '', email: '', web: '', pie: '' },
    alimentos,
    recetas: recetasIniciales(alimentos),
    clientes: [],
    planes: [],
    ultimaCopia: null,
    avisoRenovacion: 15,
    deficitPerdida: 500,
  };
}

function normalizarDatos(d) {
  const base = datosIniciales();
  d.profesional = Object.assign(base.profesional, d.profesional || {});
  d.alimentos = Array.isArray(d.alimentos) ? d.alimentos : base.alimentos;
  d.recetas = Array.isArray(d.recetas) ? d.recetas : recetasIniciales(d.alimentos); // datos antiguos: añadir recetas base
  d.recetas.forEach(r => { r.ingredientes = Array.isArray(r.ingredientes) ? r.ingredientes : []; });
  d.clientes = Array.isArray(d.clientes) ? d.clientes : [];
  d.planes = Array.isArray(d.planes) ? d.planes : [];
  d.clientes.forEach(c => { c.mediciones = Array.isArray(c.mediciones) ? c.mediciones : []; c.renovaciones = Array.isArray(c.renovaciones) ? c.renovaciones : []; });
  if (!Number.isFinite(d.avisoRenovacion)) d.avisoRenovacion = 15;
  if (!Number.isFinite(d.deficitPerdida)) d.deficitPerdida = 500;
  d.planes.forEach(p => Object.values(p.celdas || {}).forEach(x => (x.items || []).forEach(it => { // copia propia de la receta en cada plan
    // (aquí aún no existe num(): se calcula a mano)
    if (it.recetaId && !Array.isArray(it.ingredientes)) { const r = d.recetas.find(r => r.id === it.recetaId); if (r) { it.ingredientes = JSON.parse(JSON.stringify(r.ingredientes)); it.racionesBase = parseFloat(String(r.raciones).replace(',', '.')) || 1; } }
  })));
  d.planes.forEach(p => { p.celdas = p.celdas || {}; p.comidas = p.comidas || COMIDAS_DEF.map(n => ({ id: uid(), nombre: n })); p.objetivo = p.objetivo || { kcal: 2000, prot: 20, hc: 50, grasa: 30 }; });
  if (d.baseOficial !== BASE_OFICIAL) actualizarBaseOficial(d);
  d.version = 1;
  return d;
}

function cargar() {
  try {
    const raw = localStorage.getItem(CLAVE);
    if (raw) return normalizarDatos(JSON.parse(raw));
  } catch (e) { console.error(e); alert('No se pudieron leer los datos guardados: ' + e.message); }
  return datosIniciales();
}

let db = cargar();
function guardar(marcar = true) { // marcar: es un cambio real (fecha + guardado automático en archivo)
  if (marcar) db.guardadoEn = ahora();
  if (marcar) { programarAuto(); programarCopia(); } // también si el navegador está lleno: la copia en archivo sigue al día
  try { localStorage.setItem(CLAVE, JSON.stringify(db)); return true; }
  catch (e) {
    const lleno = e.name === 'QuotaExceededError' || /quota/i.test(e.message);
    toast(lleno ? 'No hay espacio para guardar: quita alguna foto de receta.' : 'Error al guardar: ' + e.message, 'error');
    return false;
  }
}
guardar(false);

// ============ Utilidades ============
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const numONull = v => (v === '' || v == null) ? null : num(v);
const fmt = (n, dec = 0) => (Number.isFinite(n) ? n : 0).toLocaleString('es-ES', { maximumFractionDigits: dec, minimumFractionDigits: 0 });
const fFecha = iso => iso ? new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('es-ES') : '';
const iniciales = c => ((c.nombre || '?')[0] + ((c.apellidos || '')[0] || '')).toUpperCase();
const nombreCompleto = c => `${c.nombre || ''} ${c.apellidos || ''}`.trim();

function toast(msg, tipo = '') {
  const t = document.createElement('div');
  t.className = 'toast ' + tipo;
  t.textContent = msg;
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

// ============ Diálogo de confirmación / aviso (sustituye a confirm/alert del navegador) ============
// Devuelve una promesa: true si se acepta, false si se cancela.
function dialogo({ titulo, mensaje = '', lista = [], txtSi = 'Eliminar', peligro = true, soloAviso = false }) {
  return new Promise(resolver => {
    const capa = document.createElement('div');
    capa.className = 'fondo-modal capa-dialogo';
    capa.innerHTML = `<div class="modal estrecho dialogo" role="alertdialog" aria-modal="true">
      <header><h2>${peligro && !soloAviso ? '⚠️ ' : soloAviso ? 'ℹ️ ' : ''}${esc(titulo)}</h2></header>
      <div class="cuerpo">
        ${mensaje ? `<p style="margin-top:0;white-space:pre-line">${esc(mensaje)}</p>` : ''}
        ${lista.length ? `<ul>${lista.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      </div>
      <footer>
        ${soloAviso ? '' : '<button type="button" class="btn" data-r="no">Cancelar</button>'}
        <button type="button" class="btn ${peligro && !soloAviso ? 'peligro-lleno' : 'primario'}" data-r="si">${esc(soloAviso ? 'Entendido' : txtSi)}</button>
      </footer></div>`;
    const cerrar = valor => { document.removeEventListener('keydown', teclas, true); capa.remove(); resolver(valor); };
    const teclas = ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); cerrar(soloAviso); }
      else if (ev.key === 'Enter' && document.activeElement?.dataset?.r) { ev.preventDefault(); ev.stopImmediatePropagation(); cerrar(document.activeElement.dataset.r === 'si'); }
    };
    capa.addEventListener('click', ev => {
      ev.stopPropagation();
      const b = ev.target.closest('[data-r]');
      if (b) cerrar(b.dataset.r === 'si'); else if (ev.target === capa) cerrar(soloAviso);
    });
    document.addEventListener('keydown', teclas, true);
    document.body.appendChild(capa);
    // el foco empieza en «Cancelar» para que un Enter accidental no borre nada
    capa.querySelector(soloAviso ? '[data-r=si]' : '[data-r=no]').focus();
  });
}
const confirmar = (titulo, mensaje, opciones = {}) => dialogo({ titulo, mensaje, ...opciones });
const aviso = (titulo, mensaje, lista = []) => dialogo({ titulo, mensaje, lista, soloAviso: true });

function edad(fecha) {
  if (!fecha) return null;
  const n = new Date(fecha + 'T12:00:00'), h = new Date();
  let e = h.getFullYear() - n.getFullYear();
  if (h.getMonth() < n.getMonth() || (h.getMonth() === n.getMonth() && h.getDate() < n.getDate())) e--;
  return e;
}
const medicionesOrdenadas = c => [...(c.mediciones || [])].sort((a, b) => a.fecha.localeCompare(b.fecha));
const ultimaMedPeso = c => { const m = medicionesOrdenadas(c).filter(m => m.peso); return m.length ? m[m.length - 1] : null; };
const ultimoPeso = c => ultimaMedPeso(c)?.peso ?? null;
function imc(c) { const p = ultimoPeso(c); return p && c.altura ? p / Math.pow(c.altura / 100, 2) : null; }
function categoriaImc(v) {
  if (v == null) return '';
  if (v < 18.5) return 'Bajo peso'; if (v < 25) return 'Normopeso'; if (v < 30) return 'Sobrepeso';
  if (v < 35) return 'Obesidad I'; if (v < 40) return 'Obesidad II'; return 'Obesidad III';
}
// Mifflin-St Jeor
function tmb(c) {
  const p = ultimoPeso(c), e = edad(c.fechaNacimiento);
  if (!p || !c.altura || e == null || !c.sexo) return null;
  return 10 * p + 6.25 * c.altura - 5 * e + (c.sexo === 'H' ? 5 : -161);
}
function get(c) { const t = tmb(c); return t ? t * (ACTIVIDAD[c.actividad]?.[1] || 1.2) : null; }
// Kcal recomendadas: gasto total menos el déficit si el objetivo es perder grasa
const OBJ_PERDIDA = 'Pérdida de grasa';
const deficitPorDefecto = () => Number.isFinite(db.deficitPerdida) ? db.deficitPerdida : 500;
const deficit = c => c.objetivo !== OBJ_PERDIDA ? 0 : (c.deficit != null && c.deficit !== '' ? num(c.deficit) : deficitPorDefecto());
function kcalObjetivo(c) { const g = get(c); return g ? Math.max(0, g - deficit(c)) : null; }
const kcalRedondas = c => { const k = kcalObjetivo(c); return k ? Math.round(k / 50) * 50 : null; };

// ============ Servicio contratado y renovaciones ============
const SERVICIOS = { mensual: ['Mensual', 1], bimestral: ['Bimestral', 2], trimestral: ['Trimestral', 3], semestral: ['Semestral', 6], anual: ['Anual', 12] };
const isoFecha = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function sumarMeses(iso, n) { // 31 ene + 1 mes = 28/29 feb
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(y, m - 1 + n, 1);
  const ultimo = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  return isoFecha(new Date(t.getFullYear(), t.getMonth(), Math.min(d, ultimo)));
}
const diasEntre = (a, b) => { const u = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((u(b) - u(a)) / 864e5); };
const diasAviso = () => Number.isFinite(db.avisoRenovacion) ? db.avisoRenovacion : 15;
// Estado del servicio actual: activo | pronto (dentro del aviso) | vencido | baja
function servicio(c) {
  const s = SERVICIOS[c.servicio];
  if (!s || !c.servicioInicio) return null;
  const fin = sumarMeses(c.servicioInicio, s[1]);
  const dias = diasEntre(hoy(), fin);
  const estado = c.servicioBaja ? 'baja' : dias < 0 ? 'vencido' : dias <= diasAviso() ? 'pronto' : 'activo';
  return { nombre: s[0], inicio: c.servicioInicio, fin, dias, estado };
}
function textoVence(s) {
  if (s.estado === 'baja') return `No renovó (finalizó el ${fFecha(s.fin)})`;
  const d = s.dias;
  if (d === 0) return 'Renueva hoy';
  if (d === 1) return 'Renueva mañana';
  if (d > 1) return `Renueva en ${d} días`;
  return d === -1 ? 'Venció ayer' : `Venció hace ${-d} días`;
}
const opcionesServicio = (actual, vacio = 'Sin servicio') => `<select name="servicio">${vacio ? `<option value="">${vacio}</option>` : ''}${Object.entries(SERVICIOS).map(([k, [n, m]]) => `<option value="${k}" ${actual === k ? 'selected' : ''}>${n} (${m} ${m === 1 ? 'mes' : 'meses'})</option>`).join('')}</select>`;
const claseServicio = s => ({ vencido: 'aviso', pronto: 'pronto', baja: 'gris' }[s.estado] || '');
const pendientesRenovar = () => db.clientes.map(c => ({ c, s: servicio(c) }))
  .filter(x => x.s && (x.s.estado === 'pronto' || x.s.estado === 'vencido'))
  .sort((a, b) => a.s.dias - b.s.dias);

// ============ Cálculos nutricionales ============
const alimentoPorId = id => db.alimentos.find(a => a.id === id);
const VACIO = () => ({ kcal: 0, prot: 0, hc: 0, grasa: 0, fibra: 0 });
const recetaPorId = id => db.recetas.find(r => r.id === id);
// Macros de UNA ración de la receta
function macrosReceta(r) {
  const t = sumar(r.ingredientes.map(macrosItem));
  const n = num(r.raciones) || 1;
  for (const k in t) t[k] /= n;
  return t;
}
const fmtRac = n => `${fmt(num(n), 2)} ${num(n) === 1 ? 'ración' : 'raciones'}`;
// Receta dentro de un plan: { recetaId, raciones, ingredientes (copia propia), racionesBase (raciones a las que corresponden esos gramos) }
function copiaIngredientes(r) { return { ingredientes: JSON.parse(JSON.stringify(r.ingredientes)), racionesBase: num(r.raciones) || 1 }; }
const factorItem = it => num(it.raciones) / (num(it.racionesBase) || 1);
function ingredientesItem(it) { // gramos reales que toma el cliente
  if (!Array.isArray(it.ingredientes)) { const r = recetaPorId(it.recetaId); if (!r) return []; Object.assign(it, copiaIngredientes(r)); }
  const f = factorItem(it);
  return it.ingredientes.map(ing => ({ alimentoId: ing.alimentoId, gramos: num(ing.gramos) * f }));
}
function itemModificado(it) { // ¿difiere de la receta original?
  const r = recetaPorId(it.recetaId);
  if (!r || !Array.isArray(it.ingredientes)) return false;
  if (r.ingredientes.length !== it.ingredientes.length) return true;
  const fr = 1 / (num(r.raciones) || 1), fi = 1 / (num(it.racionesBase) || 1);
  return r.ingredientes.some((ing, j) => ing.alimentoId !== it.ingredientes[j].alimentoId || Math.abs(num(ing.gramos) * fr - num(it.ingredientes[j].gramos) * fi) > .05);
}
function macrosItem(it) {
  if (it.recetaId) return sumar(ingredientesItem(it).map(macrosItem));
  const a = alimentoPorId(it.alimentoId);
  const r = VACIO();
  if (!a) return r;
  const f = num(it.gramos) / 100;
  for (const k in r) r[k] = num(a[k]) * f;
  return r;
}
function sumar(lista) {
  const r = VACIO();
  lista.forEach(m => { for (const k in r) r[k] += m[k]; });
  return r;
}
const celda = (plan, dia, comidaId) => plan.celdas[`${dia}|${comidaId}`] || { items: [], nota: '' };
function celdaEditable(plan, dia, comidaId) {
  const k = `${dia}|${comidaId}`;
  if (!plan.celdas[k]) plan.celdas[k] = { items: [], nota: '' };
  return plan.celdas[k];
}
const macrosCelda = (plan, d, cId) => sumar(celda(plan, d, cId).items.map(macrosItem));
const macrosDia = (plan, d) => sumar(plan.comidas.map(c => macrosCelda(plan, d, c.id)));
const diaTieneContenido = (plan, d) => plan.comidas.some(c => { const x = celda(plan, d, c.id); return x.items.length || (x.nota || '').trim(); });
function objetivosGramos(o) {
  return { kcal: num(o.kcal), prot: num(o.kcal) * num(o.prot) / 100 / 4, hc: num(o.kcal) * num(o.hc) / 100 / 4, grasa: num(o.kcal) * num(o.grasa) / 100 / 9 };
}

// ============ Estado de interfaz y enrutado ============
const ui = { busquedaClientes: '', busquedaAlimentos: '', categoria: '', busquedaRecetas: '', categoriaReceta: '', busquedaDietas: '', objetivoDieta: '', kcalDieta: '', soloFavoritas: false, dia: 0, buscador: null, selBuscador: 0, imp: { formato: 'tabla', cantidades: true, macros: false, recetas: true, fotos: true } };
let modal = null; // { tipo, ... }

function ruta() { return (location.hash || '#/clientes').slice(2).split('/'); }

const app = document.getElementById('app');
function render() {
  const activo = document.activeElement;
  const clave = activo?.dataset?.key;
  let sel = null;
  try { sel = [activo.selectionStart, activo.selectionEnd]; } catch (e) { /* inputs sin selección */ }

  const [seccion, id, extra] = ruta();
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('activo',
    a.dataset.nav === seccion || (a.dataset.nav === 'clientes' && ['cliente', 'plan'].includes(seccion)) || (a.dataset.nav === 'recetas' && seccion === 'receta') || (a.dataset.nav === 'dietas' && seccion === 'dietas')));

  let html;
  if (seccion === 'cliente' && id) html = vistaCliente(id);
  else if (seccion === 'plan' && id && extra === 'imprimir') html = vistaImprimir(id);
  else if (seccion === 'plan' && id) html = vistaPlan(id);
  else if (seccion === 'alimentos') html = vistaAlimentos();
  else if (seccion === 'dietas') html = vistaDietas(id);
  else if (seccion === 'recetas') html = vistaRecetas();
  else if (seccion === 'receta' && id) html = vistaReceta(id);
  else if (seccion === 'ajustes') html = vistaAjustes();
  else html = vistaClientes();
  app.innerHTML = html;
  renderModal();
  renderAvisoCopia();
  renderAvisoRenovaciones(seccion);

  if (clave) {
    const n = document.querySelector(`[data-key="${CSS.escape(clave)}"]`);
    if (n) { n.focus(); try { if (sel && sel[0] != null) n.setSelectionRange(sel[0], sel[1]); } catch (e) { /* */ } }
  }
}

function renderAvisoCopia() {
  const el = document.getElementById('aviso-copia');
  if (copias.estado !== 'activo' && auto.handle && (auto.estado === 'pausa' || auto.estado === 'error')) { // con la carpeta activa, el archivo antiguo sobra
    el.innerHTML = `💾 ${auto.estado === 'error' ? esc(auto.error) : 'El guardado en archivo está en pausa: los cambios no se están guardando fuera del navegador.'} <button class="btn peq" data-action="autoReactivar">▶️ Reactivar</button> <a href="#/ajustes">Ver ajustes</a>`;
    return;
  }
  if (copias.handle && copias.estado !== 'activo') {
    el.innerHTML = `🗓️ ${copias.estado === 'error' ? esc(copias.error) : 'Las copias de seguridad están en pausa.'} <button class="btn peq" data-action="autoReactivar">▶️ Reactivar</button> <a href="#/ajustes">Ver ajustes</a>`;
    return;
  }
  const dias = db.ultimaCopia ? (Date.now() - new Date(db.ultimaCopia)) / 864e5 : Infinity;
  el.innerHTML = auto.estado !== 'activo' && copias.estado !== 'activo' && db.clientes.length && dias > 7
    ? `⚠️ ${db.ultimaCopia ? `Han pasado ${Math.floor(dias)} días desde la última copia de seguridad.` : 'Aún no has hecho ninguna copia de seguridad.'} Los datos solo están en este navegador. <a href="#/ajustes">Activar las copias automáticas</a>`
    : '';
}

// Recordatorio de renovaciones: globo en «Clientes» y franja arriba (salvo en la lista, que ya tiene su panel)
function renderAvisoRenovaciones(seccion) {
  const pend = pendientesRenovar();
  const g = document.querySelector('[data-nav="clientes"] .globo-nav');
  g.textContent = pend.length || '';
  g.title = pend.length ? 'Renovaciones pendientes' : '';
  const el = document.getElementById('aviso-renov');
  const enLista = !seccion || seccion === 'clientes';
  if (!pend.length || enLista) { el.innerHTML = ''; return; }
  const nombres = pend.slice(0, 3).map(({ c, s }) => `<a href="#/cliente/${c.id}">${esc(nombreCompleto(c))}</a> (${textoVence(s).toLowerCase()})`).join(', ');
  el.innerHTML = `🔔 ${pend.length === 1 ? 'Tienes 1 renovación pendiente' : `Tienes ${pend.length} renovaciones pendientes`}: ${nombres}${pend.length > 3 ? ` y ${pend.length - 3} más` : ''}. <a href="#/clientes">Ver todas</a>`;
}

window.addEventListener('hashchange', () => { ui.buscador = null; modal = null; window.scrollTo(0, 0); render(); });

// ============ Vista: Clientes ============
function vistaClientes() {
  const q = norm(ui.busquedaClientes);
  const lista = db.clientes
    .filter(c => !q || norm(nombreCompleto(c) + ' ' + (c.email || '') + ' ' + (c.telefono || '')).includes(q))
    .sort((a, b) => nombreCompleto(a).localeCompare(nombreCompleto(b), 'es'));
  return `
    <div class="barra">
      <h1>Clientes <span class="suave peq">(${db.clientes.length})</span></h1>
      <div class="acciones">
        <input type="search" placeholder="Buscar cliente…" style="width:240px" data-input="buscarClientes" data-key="buscarClientes" value="${esc(ui.busquedaClientes)}">
        <button class="btn primario" data-action="nuevoCliente">+ Nuevo cliente</button>
      </div>
    </div>
    ${!db.clientes.length ? `
      <div class="tarjeta vacio"><span class="emoji">👋</span>
        <p>Todavía no hay clientes. Empieza creando el primero.</p>
        <button class="btn primario" data-action="nuevoCliente">+ Nuevo cliente</button></div>`
    : !lista.length ? `<div class="tarjeta vacio">No hay clientes que coincidan con «${esc(ui.busquedaClientes)}».</div>`
    : `${panelRenovaciones()}<div class="lista-clientes">${lista.map(tarjetaCliente).join('')}</div>`}`;
}

function panelRenovaciones() {
  const pend = pendientesRenovar();
  if (!pend.length) return '';
  return `<div class="tarjeta renovaciones">
    <h2>🔔 Renovaciones pendientes <span class="suave peq">(próximos ${diasAviso()} días y vencidas)</span></h2>
    <table><tbody>${pend.map(({ c, s }) => `<tr>
      <td><a href="#/cliente/${c.id}"><b>${esc(nombreCompleto(c))}</b></a></td>
      <td class="suave">${s.nombre}</td>
      <td>${fFecha(s.fin)}</td>
      <td><span class="etiqueta ${claseServicio(s)}">${textoVence(s)}</span></td>
      <td class="num" style="white-space:nowrap">
        <button class="btn peq primario" data-action="renovar" data-id="${c.id}">🔄 Renovar</button>
        <button class="btn peq" data-action="bajaServicio" data-id="${c.id}">No renueva</button>
      </td></tr>`).join('')}</tbody></table>
  </div>`;
}

function tarjetaServicio(c) {
  const s = servicio(c);
  const hist = [...(c.renovaciones || [])].reverse();
  return `<div class="tarjeta">
    <div class="barra" style="margin-bottom:.6rem"><h2 style="margin:0">Servicio contratado</h2>
      <div class="acciones">
        ${s ? `<button class="btn primario" data-action="renovar" data-id="${c.id}">🔄 Renovar</button>
        ${s.estado !== 'baja' ? `<button class="btn" data-action="bajaServicio" data-id="${c.id}">No renueva</button>` : ''}`
        : `<button class="btn" data-action="renovar" data-id="${c.id}">+ Asignar servicio</button>`}
      </div></div>
    ${s ? `<div class="kpis">
      <div class="kpi"><div class="l">Servicio</div><div class="v">${s.nombre}</div><div class="peq suave">desde el ${fFecha(s.inicio)}</div></div>
      <div class="kpi ${claseServicio(s)}"><div class="l">${s.estado === 'baja' ? 'Finalizó' : 'Renovación'}</div><div class="v">${fFecha(s.fin)}</div><div class="peq">${textoVence(s)}</div></div>
    </div>` : `<p class="suave" style="margin:0">Sin servicio registrado. Asígnale uno (trimestral, semestral, anual…) para recibir un aviso cuando le toque renovar.</p>`}
    ${hist.length ? `<details class="historial"><summary class="peq">Historial (${hist.length} ${hist.length === 1 ? 'periodo anterior' : 'periodos anteriores'})</summary>
      <table><tbody>${hist.map(h => `<tr><td>${SERVICIOS[h.servicio]?.[0] || ''}</td><td>${fFecha(h.desde)} – ${fFecha(h.hasta)}</td><td class="suave peq">${h.baja ? 'no renovó' : ''}</td></tr>`).join('')}</tbody></table></details>` : ''}
  </div>`;
}

function tarjetaCliente(c) {
  const e = edad(c.fechaNacimiento), p = ultimoPeso(c);
  const nPlanes = db.planes.filter(pl => pl.clienteId === c.id).length;
  const s = servicio(c);
  return `<a class="tarjeta cliente-card" href="#/cliente/${c.id}">
    <div class="fila">
      <span class="avatar">${esc(iniciales(c))}</span>
      <div>
        <div class="nombre">${esc(nombreCompleto(c))}</div>
        <div class="suave peq">${[e != null ? e + ' años' : '', p ? fmt(p, 1) + ' kg' : '', nPlanes + (nPlanes === 1 ? ' plan' : ' planes')].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
    <div style="margin-top:.6rem;display:flex;gap:.3rem;flex-wrap:wrap">
      ${s ? `<span class="etiqueta ${claseServicio(s) || 'neutra'}" title="${s.nombre} · ${s.estado === 'baja' ? 'finalizó' : 'renueva'} el ${fFecha(s.fin)}">${s.estado === 'activo' ? `${s.nombre} · hasta ${fFecha(s.fin)}` : s.estado === 'baja' ? 'No renovó' : `🔔 ${textoVence(s)}`}</span>` : ''}
      ${c.objetivo ? `<span class="etiqueta">${esc(c.objetivo)}</span>` : ''}
      ${c.alergias ? `<span class="etiqueta aviso">⚠ Alergias</span>` : ''}
    </div>
  </a>`;
}

// ============ Vista: Ficha de cliente ============
function vistaCliente(id) {
  const c = db.clientes.find(x => x.id === id);
  if (!c) return noEncontrado('Cliente no encontrado');
  const e = edad(c.fechaNacimiento), p = ultimoPeso(c), vImc = imc(c), vTmb = tmb(c), vGet = get(c);
  const planes = db.planes.filter(pl => pl.clienteId === id).sort((a, b) => (b.actualizado || '').localeCompare(a.actualizado || ''));
  const meds = medicionesOrdenadas(c);
  const dato = (t, v) => v ? `<dt>${t}</dt><dd>${esc(v)}</dd>` : '';
  return `
    <div class="miga"><a href="#/clientes">Clientes</a> › ${esc(nombreCompleto(c))}</div>
    <div class="barra">
      <div class="fila"><span class="avatar">${esc(iniciales(c))}</span><h1 style="margin:0">${esc(nombreCompleto(c))}</h1></div>
      <div class="acciones">
        <button class="btn" data-action="editarCliente" data-id="${c.id}">✏️ Editar ficha</button>
        <button class="btn peligro" data-action="borrarCliente" data-id="${c.id}">Eliminar</button>
      </div>
    </div>
    <div class="dos-col">
      <div class="tarjeta">
        <h2>Ficha</h2>
        <dl class="datos">
          ${dato('Edad', e != null ? `${e} años (${fFecha(c.fechaNacimiento)})` : '')}
          ${dato('Sexo', c.sexo === 'H' ? 'Hombre' : c.sexo === 'M' ? 'Mujer' : '')}
          ${dato('Altura', c.altura ? c.altura + ' cm' : '')}
          ${dato('Actividad física', ACTIVIDAD[c.actividad]?.[0])}
          ${dato('Objetivo', c.objetivo)}
          ${dato('Teléfono', c.telefono)}
          ${dato('Email', c.email)}
          ${c.alergias ? `<dt>Alergias / intolerancias</dt><dd style="color:var(--rojo);font-weight:600">${esc(c.alergias)}</dd>` : ''}
          ${dato('Patologías', c.patologias)}
          ${dato('Medicación / suplementos', c.medicacion)}
          ${dato('Preferencias y aversiones', c.preferencias)}
          ${dato('Notas', c.notas)}
          ${dato('Cliente desde', fFecha(c.creado))}
        </dl>
      </div>
      <div>
        <div class="tarjeta">
          <div class="kpis">
            <div class="kpi"><div class="l">Peso actual</div><div class="v">${p ? fmt(p, 1) + ' kg' : '—'}</div>${p ? `<div class="peq suave">medido el ${fFecha(ultimaMedPeso(c).fecha)}</div>` : ''}</div>
            <div class="kpi"><div class="l">IMC</div><div class="v">${vImc ? fmt(vImc, 1) : '—'}</div><div class="peq suave">${categoriaImc(vImc)}</div></div>
            <div class="kpi"><div class="l">Metab. basal</div><div class="v">${vTmb ? fmt(vTmb) : '—'}</div><div class="peq suave">kcal/día</div></div>
            <div class="kpi"><div class="l">Gasto total est.</div><div class="v">${vGet ? fmt(vGet) : '—'}</div><div class="peq suave">kcal/día (mantenimiento)</div></div>
            ${vGet && deficit(c) ? `<div class="kpi destacado"><div class="l">Kcal para perder grasa</div><div class="v">${fmt(kcalObjetivo(c))}</div><div class="peq">gasto − ${fmt(deficit(c))} kcal de déficit</div></div>` : ''}
          </div>
          ${vGet && deficit(c) && kcalObjetivo(c) < vTmb ? `<p class="peq" style="margin:.6rem 0 0;color:#9a5d00">⚠ Las kcal objetivo quedan por debajo de su metabolismo basal (${fmt(vTmb)} kcal).</p>` : ''}
          ${!vTmb ? `<p class="suave peq" style="margin:.6rem 0 0">Para calcular el metabolismo basal (Mifflin-St Jeor) hacen falta fecha de nacimiento, sexo, altura y al menos un peso.</p>` : ''}
        </div>

        ${tarjetaServicio(c)}

        <div class="tarjeta">
          <div class="barra" style="margin-bottom:.6rem"><h2 style="margin:0">Planes nutricionales</h2>
            <div class="acciones"><a class="btn" href="#/dietas/${c.id}">📋 Desde una dieta guardada</a><button class="btn primario" data-action="nuevoPlan" data-id="${c.id}">+ Nuevo plan</button></div></div>
          ${planes.length ? `<table><thead><tr><th>Nombre</th><th>Inicio</th><th class="num">Objetivo</th><th></th></tr></thead><tbody>
            ${planes.map(pl => `<tr class="clic" data-action="ir" data-href="#/plan/${pl.id}">
              <td><b>${esc(pl.nombre)}</b></td><td>${fFecha(pl.fechaInicio)}</td><td class="num">${fmt(num(pl.objetivo.kcal))} kcal</td>
              <td class="num" style="white-space:nowrap">
                <a class="btn peq" href="#/plan/${pl.id}/imprimir" data-stop>🖨️ PDF</a>
                <button class="btn peq" data-action="duplicarPlan" data-id="${pl.id}">Duplicar</button>
                <button class="btn icono" title="Eliminar plan" data-action="borrarPlan" data-id="${pl.id}">🗑</button>
              </td></tr>`).join('')}
          </tbody></table>` : `<p class="suave">Aún no hay planes para este cliente.</p>`}
        </div>

        <div class="tarjeta">
          <div class="barra" style="margin-bottom:.6rem"><h2 style="margin:0">Evolución y mediciones</h2>
            <button class="btn" data-action="nuevaMedicion" data-id="${c.id}">+ Añadir medición</button></div>
          ${meds.filter(m => m.peso).length >= 2 ? `<div class="grafico">${graficoPeso(meds.filter(m => m.peso))}</div>` : ''}
          ${meds.length ? `<table><thead><tr><th>Fecha</th><th class="num">Peso</th><th class="num">% Grasa</th><th class="num">Músculo</th><th class="num">Cintura</th><th class="num">Cadera</th><th>Notas</th><th></th></tr></thead><tbody>
            ${[...meds].reverse().map(m => `<tr>
              <td>${fFecha(m.fecha)}</td><td class="num">${m.peso ? fmt(m.peso, 1) + ' kg' : ''}</td>
              <td class="num">${m.grasa != null ? fmt(m.grasa, 1) + ' %' : ''}</td><td class="num">${m.musculo != null ? fmt(m.musculo, 1) + ' kg' : ''}</td>
              <td class="num">${m.cintura != null ? fmt(m.cintura, 1) + ' cm' : ''}</td><td class="num">${m.cadera != null ? fmt(m.cadera, 1) + ' cm' : ''}</td>
              <td class="peq">${esc(m.notas)}</td>
              <td class="num" style="white-space:nowrap"><button class="btn icono" title="Editar" data-action="editarMedicion" data-id="${c.id}" data-med="${m.id}">✏️</button><button class="btn icono" title="Eliminar" data-action="borrarMedicion" data-id="${c.id}" data-med="${m.id}">🗑</button></td>
            </tr>`).join('')}</tbody></table>` : `<p class="suave">Sin mediciones todavía.</p>`}
        </div>
      </div>
    </div>`;
}

function graficoPeso(meds) {
  const W = 640, H = 190, P = { l: 42, r: 14, t: 14, b: 28 };
  const ts = meds.map(m => new Date(m.fecha + 'T12:00:00').getTime());
  const ps = meds.map(m => m.peso);
  let min = Math.min(...ps), max = Math.max(...ps);
  if (max - min < 2) { min -= 1; max += 1; }
  const t0 = ts[0], t1 = ts[ts.length - 1] === t0 ? t0 + 1 : ts[ts.length - 1];
  const x = t => P.l + (t - t0) / (t1 - t0) * (W - P.l - P.r);
  const y = v => P.t + (max - v) / (max - min) * (H - P.t - P.b);
  const pts = ts.map((t, i) => [x(t), y(ps[i])]);
  const ticks = [min, (min + max) / 2, max];
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución del peso">
    ${ticks.map(v => `<line x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}" stroke="#d9ebe9"/><text x="${P.l - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#557370">${fmt(v, 1)}</text>`).join('')}
    <polyline fill="none" stroke="#0e7f78" stroke-width="2.5" points="${pts.map(p => p.join(',')).join(' ')}"/>
    ${pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="#0e7f78"><title>${fFecha(meds[i].fecha)}: ${fmt(ps[i], 1)} kg</title></circle>`).join('')}
    <text x="${P.l}" y="${H - 8}" font-size="11" fill="#557370">${fFecha(meds[0].fecha)}</text>
    <text x="${W - P.r}" y="${H - 8}" font-size="11" fill="#557370" text-anchor="end">${fFecha(meds[meds.length - 1].fecha)}</text>
  </svg>`;
}

// ============ Vista: Editor de plan ============
const LIMITE_ALTO = 1.1; // a partir del 110 % del objetivo la barra sale en rojo
const NOMBRES_MACRO = { kcal: 'kcal', prot: 'proteínas', hc: 'hidratos', grasa: 'grasas' };
const listaTexto = l => l.length > 1 ? l.slice(0, -1).join(', ') + (/^hi/.test(l.at(-1)) ? ' e ' : ' y ') + l.at(-1) : l[0] || '';
const macrosPasados = (m, og) => Object.keys(NOMBRES_MACRO).filter(k => og[k] > 0 && m[k] / og[k] > LIMITE_ALTO);

// Propone qué cantidades bajar para que ninguna barra quede en rojo. No cambia nada del plan.
// Busca pocos cambios y que quiten lo que sobra sin dejar cortos los demás macros.
function proponerReajuste(plan, d) {
  const og = objetivosGramos(plan.objetivo), total = macrosDia(plan, d), pasados = macrosPasados(total, og);
  if (!pasados.length) return null;
  const claves = Object.keys(NOMBRES_MACRO).filter(k => og[k] > 0);
  const lista = [];
  plan.comidas.forEach(com => celda(plan, d, com.id).items.forEach((it, i) => {
    const cant = num(it.recetaId ? it.raciones : it.gramos), m = macrosItem(it);
    if (!(cant > 0) || !(m.kcal > 0)) return;
    lista.push({ clave: `${com.id}|${i}`, cant, nueva: cant, paso: it.recetaId ? .25 : cant <= 30 ? 1 : 5, v: Object.fromEntries(claves.map(k => [k, m[k] / og[k]])) });
  }));
  const suma = Object.fromEntries(claves.map(k => [k, total[k] / og[k]])), inicio = { ...suma };
  const con = (x, n) => Object.fromEntries(claves.map(k => [k, suma[k] + x.v[k] * (n - x.nueva) / x.cant]));
  const coste = (t, x, n) => claves.reduce((c, k) => c + (pasados.includes(k) ? Math.max(0, t[k] - 1) ** 2 : 0) + .4 * Math.max(0, Math.min(1, inicio[k]) - t[k]) ** 2, 0)
    + (n < x.cant ? .001 + .01 * (1 - n / x.cant) ** 2 : 0);
  const maximo = t => Math.max(...pasados.map(k => t[k]));
  for (const minimo of [.4, 0]) { // primero sin bajar nada de más de un 60 %; si no basta, se puede llegar a quitar
    for (let vuelta = 0; vuelta < 60 && maximo(suma) > 1.03; vuelta++) {
      let mejor = null, gana = 1e-4;
      for (const x of lista) {
        const ahoraMismo = coste(suma, x, x.nueva);
        for (let n = Math.floor((x.cant - 1e-9) / x.paso) * x.paso; n >= x.cant * minimo - 1e-9; n -= x.paso) {
          const g = ahoraMismo - coste(con(x, n), x, n);
          if (g > gana) { gana = g; mejor = { x, n }; }
        }
      }
      if (!mejor) break;
      Object.assign(suma, con(mejor.x, mejor.n)); mejor.x.nueva = mejor.n;
    }
    if (maximo(suma) <= LIMITE_ALTO) break;
  }
  // deshacer los cambios que al final no hacen falta
  lista.filter(x => x.nueva < x.cant).sort((a, b) => (a.cant - a.nueva) / a.cant - (b.cant - b.nueva) / b.cant).forEach(x => {
    const t = con(x, x.cant);
    if (maximo(t) <= 1.05) { Object.assign(suma, t); x.nueva = x.cant; }
  });
  return {
    pasados, cambios: new Map(lista.filter(x => x.nueva < x.cant).map(x => [x.clave, x.nueva])),
    final: Object.fromEntries(claves.map(k => [k, suma[k] * og[k]])),
    cortos: claves.filter(k => k !== 'kcal' && suma[k] < .9), siguen: pasados.filter(k => suma[k] > LIMITE_ALTO),
  };
}

// Franja bajo las barras: aparece solo si alguna está en rojo
function franjaReajuste(plan, d, r) {
  const pasados = macrosPasados(macrosDia(plan, d), objetivosGramos(plan.objetivo));
  if (!pasados.length) return '';
  const nombres = l => listaTexto(l.map(k => NOMBRES_MACRO[k]));
  return `<div class="franja-reajuste">
    <div><b>Este día se pasa en ${nombres(pasados)}.</b>${r ? ` ${r.cambios.size ? `Baja lo sombreado en rojo; pulsa la cantidad sugerida para aplicarla. Quedaría en ${Object.entries(r.final).map(([k, v]) => k === 'kcal' ? `${fmt(v)} kcal` : `${fmt(v)} g de ${NOMBRES_MACRO[k]}`).join(' · ')}.` : ''}
      ${r.siguen.length ? `<br>Solo bajando cantidades no se corrige del todo (${nombres(r.siguen)}): revisa también el objetivo del plan.` : ''}
      ${r.cortos.length ? `<br>Faltarían ${nombres(r.cortos)}: compénsalo con algún alimento que aporte sobre todo eso.` : ''}` : ''}</div>
    <button class="btn peq ${r ? '' : 'primario'}" data-action="reajustar">${r ? 'Quitar sombreado' : '⚖️ Reajustar'}</button>
  </div>`;
}

function barraProg(valor, objetivo) {
  const pct = objetivo ? valor / objetivo * 100 : 0;
  const cls = pct < 90 ? 'bajo' : pct > LIMITE_ALTO * 100 ? 'alto' : '';
  return `<div class="barra-prog"><div class="${cls}" style="width:${Math.min(pct, 100)}%"></div></div>`;
}

function vistaPlan(id) {
  const plan = db.planes.find(p => p.id === id);
  if (!plan) return noEncontrado('Plan no encontrado');
  const c = db.clientes.find(x => x.id === plan.clienteId) || { nombre: '' };
  const o = plan.objetivo, og = objetivosGramos(o);
  const sumaPct = num(o.prot) + num(o.hc) + num(o.grasa);
  const vGet = get(c), vObj = kcalObjetivo(c);
  const botonesGuardar = '<button class="btn" data-action="guardarPlan">💾 Guardar</button><button class="btn primario" data-action="finalizarPlan">✅ Guardar y finalizar</button>';

  const pestanas = DIAS.map((d, i) => {
    const m = macrosDia(plan, i);
    return `<button class="pestana ${ui.dia === i ? 'activa' : ''}" data-action="dia" data-dia="${i}">${d}<span class="mini">${m.kcal ? fmt(m.kcal) + ' kcal' : '—'}</span></button>`;
  }).join('') + `<button class="pestana ${ui.dia === 'resumen' ? 'activa' : ''}" data-action="dia" data-dia="resumen">📊 Resumen<span class="mini">semanal</span></button>`;

  return `
    <div class="miga">${c.id ? `<a href="#/clientes">Clientes</a> › <a href="#/cliente/${c.id}">${esc(nombreCompleto(c))}</a>` : `<a href="#/dietas">Dietas</a> › ${esc(plan.clienteOrigen || 'Sin cliente')}`} › Plan</div>
    <div class="barra">
      <h1 style="margin:0">${esc(plan.nombre)}</h1>
      <div class="acciones">
        <button class="btn" data-action="gestionarComidas">🍽 Comidas del día</button>
        <a class="btn" href="#/plan/${plan.id}/imprimir">🖨️ Imprimir / PDF</a>
        ${botonesGuardar}
      </div>
    </div>
    ${c.alergias ? `<div class="tarjeta" style="border-color:#f3b8b0;background:#fff6f5;padding:.7rem 1rem;margin-bottom:1rem"><b style="color:var(--rojo)">⚠ Alergias / intolerancias:</b> ${esc(c.alergias)}</div>` : ''}
    <div class="tarjeta">
      <div class="objetivos">
        <label>Nombre del plan<input data-input="planCampo" data-campo="nombre" data-key="p-nombre" value="${esc(plan.nombre)}"></label>
        <label>Fecha inicio<input type="date" data-input="planCampo" data-campo="fechaInicio" value="${esc(plan.fechaInicio)}"></label>
        <label>Objetivo kcal<input type="text" inputmode="numeric" data-input="planObjetivo" data-campo="kcal" data-key="o-kcal" value="${esc(o.kcal)}"></label>
        <label><span class="c-p">% Proteínas</span> · ${fmt(og.prot)} g<input type="text" inputmode="numeric" data-input="planObjetivo" data-campo="prot" data-key="o-prot" value="${esc(o.prot)}"></label>
        <label><span class="c-hc">% Hidratos</span> · ${fmt(og.hc)} g<input type="text" inputmode="numeric" data-input="planObjetivo" data-campo="hc" data-key="o-hc" value="${esc(o.hc)}"></label>
        <label><span class="c-g">% Grasas</span> · ${fmt(og.grasa)} g<input type="text" inputmode="numeric" data-input="planObjetivo" data-campo="grasa" data-key="o-grasa" value="${esc(o.grasa)}"></label>
      </div>
      <p class="peq suave" style="margin:.6rem 0 0">
        ${sumaPct !== 100 ? `<span style="color:var(--rojo);font-weight:600">Los porcentajes suman ${fmt(sumaPct)} % (deberían sumar 100 %). </span>` : ''}
        ${vGet ? `Gasto energético estimado del cliente: <b>${fmt(vGet)} kcal</b>${deficit(c) ? ` · para perder grasa (−${fmt(deficit(c))}): <b>${fmt(vObj)} kcal</b>` : ''} · <a href="#" data-action="usarGet">usar ${fmt(kcalRedondas(c))} kcal como objetivo</a>` : ''}
        ${num(o.kcal) && ultimoPeso(c) ? ` · Proteína: ${fmt(og.prot / ultimoPeso(c), 1)} g/kg` : ''}
      </p>
    </div>
    <div class="pestanas">${pestanas}</div>
    ${ui.dia === 'resumen' ? vistaResumen(plan) : vistaDia(plan, ui.dia)}
    <div class="tarjeta" style="margin-top:1rem">
      <h2>Recomendaciones generales</h2>
      <p class="suave peq" style="margin-top:0">Aparecen al final del PDF (hidratación, cocinado, horarios, alternativas…).</p>
      <textarea rows="5" data-input="planCampo" data-campo="recomendaciones" placeholder="Ej.: Beber 1,5–2 L de agua al día. Cocinar a la plancha, horno o vapor…">${esc(plan.recomendaciones)}</textarea>
    </div>
    <div class="barra" style="margin-top:1rem">
      <span class="suave peq">Los cambios también se guardan solos mientras escribes.</span>
      <div class="acciones">${botonesGuardar}</div>
    </div>`;
}

function vistaDia(plan, d) {
  const og = objetivosGramos(plan.objetivo);
  const m = macrosDia(plan, d);
  const reajuste = ui.reajustar === `${plan.id}|${d}` ? proponerReajuste(plan, d) : null;
  const total = (nombre, cls, v, obj, ud) => `<div class="total"><div class="cab"><span class="${cls}">${nombre}</span><span><b>${fmt(v)}</b> / ${fmt(obj)} ${ud}</span></div>${barraProg(v, obj)}</div>`;
  return `
    <div class="totales">
      ${total('Energía', '', m.kcal, og.kcal, 'kcal')}
      ${total('Proteínas', 'c-p', m.prot, og.prot, 'g')}
      ${total('Hidratos', 'c-hc', m.hc, og.hc, 'g')}
      ${total('Grasas', 'c-g', m.grasa, og.grasa, 'g')}
    </div>
    ${franjaReajuste(plan, d, reajuste)}
    <div class="barra" style="margin-bottom:.8rem">
      <h2 style="margin:0">${DIAS[d]}</h2>
      <div class="acciones">
        <button class="btn peq" data-action="copiarDia">📋 Copiar este día a…</button>
        <button class="btn peq peligro" data-action="vaciarDia">Vaciar día</button>
      </div>
    </div>
    <div class="comidas">
      ${plan.comidas.map(com => vistaComida(plan, d, com, reajuste)).join('')}
    </div>`;
}

function vistaComida(plan, d, com, reajuste) {
  const x = celda(plan, d, com.id);
  const m = sumar(x.items.map(macrosItem));
  return `<div class="tarjeta comida">
    <h3>${esc(com.nombre)} <span class="peq suave">${fmt(m.kcal)} kcal · <span class="c-p">P ${fmt(m.prot)}</span> · <span class="c-hc">HC ${fmt(m.hc)}</span> · <span class="c-g">G ${fmt(m.grasa)}</span></span></h3>
    ${x.items.length ? `<table class="items"><thead><tr><th>Alimento / receta</th><th class="num col-g">Cantidad</th><th class="num">kcal</th><th class="num c-p">P</th><th class="num c-hc">HC</th><th class="num c-g">G</th><th></th></tr></thead><tbody>
      ${x.items.map((it, i) => filaItem(it, i, com.id, reajuste)).join('')}</tbody></table>` : ''}
    ${buscadorHtml(com.id, true)}
    <textarea class="nota-comida" rows="1" placeholder="Nota u opciones (p. ej. «Infusión sin azúcar» o «Alternativa: …»)" data-input="nota" data-comida="${com.id}">${esc(x.nota)}</textarea>
  </div>`;
}

// Fila de un elemento del plan (alimento o receta)
function filaItem(it, i, comidaId, reajuste) {
  const mi = macrosItem(it);
  const nueva = reajuste?.cambios.get(`${comidaId}|${i}`), exceso = k => nueva != null && reajuste.pasados.includes(k) ? ' exceso' : '';
  const input = (valor, ud) => `<input class="gramos" type="text" inputmode="decimal" data-input="gramos" data-comida="${comidaId}" data-i="${i}" data-key="g-${comidaId}-${i}" value="${esc(valor)}"> ${ud}`;
  let nombre, cantidad, extra = '', sub = '';
  if (it.recetaId) {
    const r = recetaPorId(it.recetaId);
    const abierta = ui.recetaAbierta === `${comidaId}|${i}`, mod = itemModificado(it);
    nombre = r ? `<div class="fila" style="align-items:flex-start">${r.foto ? miniatura(r) : ''}<div>📖 <a href="#/receta/${r.id}" title="Ver la receta original">${esc(r.nombre)}</a>${mod ? ' <span class="etiqueta pronto" title="En este plan las cantidades son distintas a las de la receta original">ajustada</span>' : ''}<div class="peq suave">${esc(ingredientesTexto(it))}</div></div></div>` : '<span style="color:var(--rojo)">(receta eliminada)</span>';
    cantidad = input(it.raciones, 'rac.');
    if (r) extra = `<button class="btn icono ${abierta ? 'activo' : ''}" title="Ajustar ingredientes solo en este plan" data-action="abrirRecetaPlan" data-comida="${comidaId}" data-i="${i}">✏️</button><button class="btn icono" title="Desglosar en ingredientes sueltos" data-action="desglosarReceta" data-comida="${comidaId}" data-i="${i}">⤵</button>`;
    if (r && abierta) {
      const ings = ingredientesItem(it);
      sub = `<tr class="sub-ing cab"><td colspan="7"><b>Ingredientes para ${fmtRac(it.raciones)}</b> <span class="peq suave">· los cambios solo afectan a este plan; la receta original y las dietas de otros clientes no cambian</span>
        ${mod ? `<button class="btn peq" style="margin-left:.5rem" data-action="restaurarRecetaPlan" data-comida="${comidaId}" data-i="${i}">↺ Volver a la receta original</button>` : ''}</td></tr>`
      + ings.map((ing, j) => { const a = alimentoPorId(ing.alimentoId), mm = macrosItem(ing); return `<tr class="sub-ing">
        <td>${a ? esc(a.nombre) : '<span style="color:var(--rojo)">(alimento eliminado)</span>'}</td>
        <td class="num"><input class="gramos" type="text" inputmode="decimal" data-input="ingPlan" data-comida="${comidaId}" data-i="${i}" data-j="${j}" data-key="ip-${comidaId}-${i}-${j}" value="${esc(ui.txtIng && ui.txtIng.k === `${comidaId}-${i}-${j}` && Math.abs(num(ui.txtIng.v) - ing.gramos) < .01 ? ui.txtIng.v : fmt(ing.gramos, 1))}"> g</td>
        <td class="num">${fmt(mm.kcal)}</td><td class="num">${fmt(mm.prot, 1)}</td><td class="num">${fmt(mm.hc, 1)}</td><td class="num">${fmt(mm.grasa, 1)}</td>
        <td class="num"><button class="btn icono" title="Quitar este ingrediente (solo en este plan)" data-action="quitarIngPlan" data-comida="${comidaId}" data-i="${i}" data-j="${j}">✕</button></td></tr>`; }).join('');
    }
  } else {
    const a = alimentoPorId(it.alimentoId);
    nombre = a ? esc(a.nombre) : '<span style="color:var(--rojo)">(alimento eliminado)</span>';
    cantidad = input(it.gramos, 'g');
  }
  if (nueva != null) cantidad += `<br><button class="btn peq sugerida" data-action="aplicarReajuste" data-comida="${comidaId}" data-i="${i}" data-valor="${nueva}" title="${nueva ? 'Poner esta cantidad' : 'Quitarlo de esta comida'}">${nueva ? `↓ ${fmt(nueva, 2)} ${it.recetaId ? 'rac.' : 'g'}` : '✕ Quitar'}</button>`;
  return `<tr${nueva != null ? ' class="reajuste"' : ''}>
    <td>${nombre}</td><td class="num">${cantidad}</td>
    <td class="num${exceso('kcal')}">${fmt(mi.kcal)}</td><td class="num${exceso('prot')}">${fmt(mi.prot, 1)}</td><td class="num${exceso('hc')}">${fmt(mi.hc, 1)}</td><td class="num${exceso('grasa')}">${fmt(mi.grasa, 1)}</td>
    <td class="num" style="white-space:nowrap">${extra}<button class="btn icono" title="Quitar" data-action="quitarItem" data-comida="${comidaId}" data-i="${i}">✕</button></td>
  </tr>${sub}`;
}

// Ingredientes de una receta escalados a N raciones, en texto
function ingredientesTexto(it) {
  return ingredientesItem(it).map(ing => { const a = alimentoPorId(ing.alimentoId); return a ? `${fmt(ing.gramos)} g ${a.nombre.toLowerCase()}` : ''; }).filter(Boolean).join(', ');
}

// Buscador con desplegable. clave = id de comida del plan, o 'receta' en el editor de recetas
function buscadorHtml(clave, conRecetas) {
  const buscando = ui.buscador && ui.buscador.comidaId === clave;
  let resultados = '';
  if (buscando && ui.buscador.texto.trim()) {
    const t = ui.buscador.texto;
    const recs = conRecetas ? buscarRecetas(t).slice(0, 5) : [];
    const alis = buscarAlimentos(t).slice(0, conRecetas ? 10 : 12);
    let i = 0;
    const sel = () => (i++ === ui.selBuscador ? 'sel' : '');
    const filas = [
      ...recs.map(r => { const m = macrosReceta(r); return `<div class="resultado ${sel()}" data-sel data-action="anadirReceta" data-comida="${clave}" data-receta="${r.id}">
        <span>📖 <b>${esc(r.nombre)}</b> <span class="etiqueta">${esc(r.categoria)}</span></span><span class="peq">${fmt(m.kcal)} kcal · P ${fmt(m.prot)} · HC ${fmt(m.hc)} · G ${fmt(m.grasa)} /ración</span></div>`; }),
      ...alis.map(a => `<div class="resultado ${sel()}" data-sel data-action="${clave === 'receta' ? 'anadirIngrediente' : 'anadirItem'}" data-comida="${clave}" data-alimento="${a.id}">
        <span>${esc(a.nombre)}</span><span class="peq">${fmt(a.kcal)} kcal · P ${fmt(a.prot, 1)} · HC ${fmt(a.hc, 1)} · G ${fmt(a.grasa, 1)} /100 g</span></div>`),
    ];
    resultados = `<div class="resultados">${filas.length ? filas.join('') : `<div class="resultado suave" data-action="nuevoAlimentoDesde" data-texto="${esc(t)}">Sin resultados · <b>+ crear alimento «${esc(t)}»</b></div>`}
      <div class="resultado suave" data-action="buscarProducto" data-comida="${clave}" data-texto="${esc(t)}">🛒 <b style="flex:1">Buscar «${esc(t)}» en productos de supermercado</b></div></div>`;
  }
  return `<div class="buscador">
    <input type="search" placeholder="${conRecetas ? '🔍 Añadir alimento o receta (escribe para buscar)…' : '🔍 Añadir ingrediente (escribe para buscar)…'}" autocomplete="off" data-input="buscarAlimento" data-comida="${clave}" data-key="b-${clave}" value="${buscando ? esc(ui.buscador.texto) : ''}">
    <button type="button" class="btn" data-action="buscarProducto" data-comida="${clave}" title="Buscar un producto de supermercado o escanear su código de barras">🛒 Producto</button>
    ${resultados}
  </div>`;
}

function buscarRecetas(texto) {
  const palabras = norm(texto).split(/\s+/).filter(Boolean);
  return db.recetas
    .map(r => ({ r, n: norm(r.nombre) }))
    .filter(({ n }) => palabras.every(p => n.includes(p)))
    .sort((x, y) => (y.n.startsWith(palabras[0]) - x.n.startsWith(palabras[0])) || x.n.localeCompare(y.n))
    .map(x => x.r);
}
function vistaResumen(plan) {
  const og = objetivosGramos(plan.objetivo);
  const filas = DIAS.map((d, i) => ({ d, m: macrosDia(plan, i), lleno: diaTieneContenido(plan, i) }));
  const llenos = filas.filter(f => f.m.kcal > 0);
  const media = llenos.length ? sumar(llenos.map(f => f.m)) : VACIO();
  if (llenos.length) for (const k in media) media[k] /= llenos.length;
  const pctE = (g, f) => media.kcal ? fmt(g * f / media.kcal * 100) + ' %' : '—';
  return `<div class="tarjeta">
    <table><thead><tr><th>Día</th><th class="num">kcal</th><th class="num c-p">Proteínas (g)</th><th class="num c-hc">Hidratos (g)</th><th class="num c-g">Grasas (g)</th><th class="num">Fibra (g)</th><th class="num">% objetivo kcal</th></tr></thead>
    <tbody>${filas.map((f, i) => `<tr class="clic" data-action="dia" data-dia="${i}"><td><b>${f.d}</b></td><td class="num">${fmt(f.m.kcal)}</td><td class="num">${fmt(f.m.prot)}</td><td class="num">${fmt(f.m.hc)}</td><td class="num">${fmt(f.m.grasa)}</td><td class="num">${fmt(f.m.fibra)}</td><td class="num">${og.kcal ? fmt(f.m.kcal / og.kcal * 100) + ' %' : '—'}</td></tr>`).join('')}
      <tr style="background:var(--verde-claro)"><td><b>Media${llenos.length < 7 ? ` (${llenos.length} días con datos)` : ''}</b></td><td class="num"><b>${fmt(media.kcal)}</b></td><td class="num"><b>${fmt(media.prot)}</b> <span class="peq suave">${pctE(media.prot, 4)}</span></td><td class="num"><b>${fmt(media.hc)}</b> <span class="peq suave">${pctE(media.hc, 4)}</span></td><td class="num"><b>${fmt(media.grasa)}</b> <span class="peq suave">${pctE(media.grasa, 9)}</span></td><td class="num"><b>${fmt(media.fibra)}</b></td><td class="num"><b>${og.kcal ? fmt(media.kcal / og.kcal * 100) + ' %' : '—'}</b></td></tr>
      <tr><td class="suave">Objetivo</td><td class="num suave">${fmt(og.kcal)}</td><td class="num suave">${fmt(og.prot)}</td><td class="num suave">${fmt(og.hc)}</td><td class="num suave">${fmt(og.grasa)}</td><td class="num suave">≥ 25</td><td></td></tr>
    </tbody></table></div>`;
}

function buscarAlimentos(texto) {
  const palabras = norm(texto).split(/\s+/).filter(Boolean);
  return db.alimentos
    .map(a => ({ a, n: norm(a.nombre) }))
    .filter(({ n }) => palabras.every(p => n.includes(p)))
    .map(o => ({ ...o, p: o.n.startsWith(palabras[0]) ? 0 : (' ' + o.n).includes(' ' + palabras[0]) ? 1 : 2 }))
    .sort((x, y) => x.p - y.p || x.n.length - y.n.length || x.n.localeCompare(y.n))
    .map(x => x.a);
}

// ============ Vista: Impresión / PDF ============
function vistaImprimir(id) {
  const plan = db.planes.find(p => p.id === id);
  if (!plan) return noEncontrado('Plan no encontrado');
  const c = db.clientes.find(x => x.id === plan.clienteId) || { nombre: '' };
  const pr = db.profesional, o = ui.imp;
  let dias = DIAS.map((d, i) => i).filter(i => diaTieneContenido(plan, i));
  if (!dias.length) dias = [0];
  const comidas = plan.comidas.filter(com => dias.some(d => { const x = celda(plan, d, com.id); return x.items.length || (x.nota || '').trim(); }));
  const recetasUsadas = new Map();
  const lineaItem = it => {
    if (it.recetaId) {
      const r = recetaPorId(it.recetaId);
      if (!r) return '';
      if (dias.some(d => plan.comidas.some(com => celda(plan, d, com.id).items.includes(it)))) { const k = r.id + (itemModificado(it) ? JSON.stringify(ingredientesItem(it).map(g => [g.alimentoId, Math.round(g.gramos / (num(it.raciones) || 1))])) : ''); if (!recetasUsadas.has(k)) recetasUsadas.set(k, { r, it, mod: itemModificado(it) }); }
      return `<li class="${o.fotos && r.foto ? 'con-foto' : ''}">${o.fotos && r.foto ? `<img class="mini-imp" src="${r.foto}" alt="">` : ''}${o.cantidades ? `<b>${fmtRac(it.raciones)}</b> ` : ''}${esc(r.nombre)}${o.cantidades ? `<div class="ing-imp">${esc(ingredientesTexto(it))}</div>` : ''}</li>`;
    }
    const a = alimentoPorId(it.alimentoId);
    return a ? `<li>${o.cantidades ? `<b>${fmt(num(it.gramos))} g</b> ` : ''}${esc(a.nombre)}</li>` : '';
  };
  const contenido = (d, com) => { const x = celda(plan, d, com.id); return `${x.items.length ? `<ul>${x.items.map(lineaItem).join('')}</ul>` : ''}${(x.nota || '').trim() ? `<div class="nota-imp">${esc(x.nota)}</div>` : ''}`; };
  const og = objetivosGramos(plan.objetivo);
  const titDia = d => DIAS[d];

  const cuerpo = o.formato === 'tabla' ? `
    <table class="tabla-semana"><thead><tr><th style="width:90px"></th>${dias.map(d => `<th>${titDia(d)}</th>`).join('')}</tr></thead>
      <tbody>${comidas.map(com => `<tr><th>${esc(com.nombre)}</th>${dias.map(d => `<td>${contenido(d, com)}</td>`).join('')}</tr>`).join('')}
      ${o.macros ? `<tr class="tot"><th>Total día</th>${dias.map(d => { const m = macrosDia(plan, d); return `<td><b>${fmt(m.kcal)} kcal</b><br>P ${fmt(m.prot)} g · HC ${fmt(m.hc)} g · G ${fmt(m.grasa)} g</td>`; }).join('')}</tr>` : ''}
      </tbody></table>`
    : dias.map(d => {
      const m = macrosDia(plan, d);
      return `<div class="hoja-dia"><h2><span>${titDia(d)}</span>${o.macros ? `<span>${fmt(m.kcal)} kcal · P ${fmt(m.prot)} g · HC ${fmt(m.hc)} g · G ${fmt(m.grasa)} g</span>` : ''}</h2>
        ${comidas.map(com => `<div class="com"><b>${esc(com.nombre)}</b><div>${contenido(d, com) || '<span class="suave">—</span>'}</div></div>`).join('')}</div>`;
    }).join('');

  return `
    <style>@page { size: A4 ${o.formato === 'tabla' ? 'landscape' : 'portrait'}; margin: 10mm; }</style>
    <div class="hoja-barra no-print">
      <a class="btn" href="#/plan/${plan.id}">← Volver al plan</a>
      <button class="btn primario" data-action="imprimir">🖨️ Imprimir / Guardar como PDF</button>
      <select style="width:auto" data-input="impOpcion" data-campo="formato">
        <option value="tabla" ${o.formato === 'tabla' ? 'selected' : ''}>Tabla semanal (horizontal)</option>
        <option value="dias" ${o.formato === 'dias' ? 'selected' : ''}>Día por día (vertical)</option>
      </select>
      <label class="check"><input type="checkbox" data-input="impOpcion" data-campo="cantidades" ${o.cantidades ? 'checked' : ''}> Mostrar cantidades</label>
      <label class="check"><input type="checkbox" data-input="impOpcion" data-campo="macros" ${o.macros ? 'checked' : ''}> Mostrar kcal y macros</label>
      <label class="check"><input type="checkbox" data-input="impOpcion" data-campo="recetas" ${o.recetas ? 'checked' : ''}> Incluir recetas (ingredientes y preparación)</label>
      <label class="check"><input type="checkbox" data-input="impOpcion" data-campo="fotos" ${o.fotos ? 'checked' : ''}> Mostrar fotos de recetas</label>
      <span class="suave peq">Consejo: en el diálogo de impresión elige «Guardar como PDF».</span>
    </div>
    <div class="hoja ${o.formato === 'tabla' ? '' : 'vertical'}">
      <div class="hoja-cab">
        <div><h1>${esc(plan.nombre)}</h1>
          <div class="hoja-info" style="margin:4px 0 0">
            <span><b>Cliente:</b> ${esc(nombreCompleto(c))}</span>
            ${plan.fechaInicio ? `<span><b>Inicio:</b> ${fFecha(plan.fechaInicio)}</span>` : ''}
            ${o.macros ? `<span><b>Objetivo:</b> ${fmt(og.kcal)} kcal · P ${fmt(og.prot)} g · HC ${fmt(og.hc)} g · G ${fmt(og.grasa)} g</span>` : ''}
          </div>
        </div>
        ${pr.nombre ? `<div class="prof"><b>${esc(pr.nombre)}</b><br>${esc(pr.titulo)}${pr.colegiado ? ` · Nº col. ${esc(pr.colegiado)}` : ''}<br>${[pr.telefono, pr.email, pr.web].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
      </div>
      ${cuerpo}
      ${o.recetas && recetasUsadas.size ? `<div class="hoja-recetas"><h2>Recetas</h2>${[...recetasUsadas.values()].map(({ r, it, mod }) => { const f = (num(r.raciones) || 1) / (num(it.racionesBase) || 1); return `<div class="hoja-receta ${o.fotos && r.foto ? 'con-foto' : ''}">${o.fotos && r.foto ? `<img class="foto-imp" src="${r.foto}" alt="">` : ''}<div><h3>${esc(r.nombre)} <span class="suave">(${fmtRac(r.raciones)}${mod ? ', adaptada' : ''})</span></h3><ul>${(mod ? it.ingredientes.map(g => ({ alimentoId: g.alimentoId, gramos: num(g.gramos) * f })) : r.ingredientes).map(ing => { const a = alimentoPorId(ing.alimentoId); return a ? `<li>${fmt(num(ing.gramos))} g ${esc(a.nombre)}</li>` : ''; }).join('')}</ul>${(r.preparacion || '').trim() ? `<div class="prep">${esc(r.preparacion)}</div>` : ''}</div></div>`; }).join('')}</div>` : ''}
      ${(plan.recomendaciones || '').trim() ? `<div class="hoja-reco"><b>Recomendaciones</b><br>${esc(plan.recomendaciones)}</div>` : ''}
      ${pr.pie ? `<div class="hoja-pie">${esc(pr.pie)}</div>` : ''}
    </div>`;
}

// ============ Vista: Recetas ============
// ============ Vista: Biblioteca de dietas (todas las dietas, para usarlas como plantilla) ============
function kcalMediaPlan(plan) { // media de los días que tienen algo
  const dias = DIAS.map((_, i) => i).filter(i => diaTieneContenido(plan, i));
  return dias.length ? dias.reduce((s, i) => s + macrosDia(plan, i).kcal, 0) / dias.length : 0;
}
function vistaDietas(paraId) {
  const para = paraId ? db.clientes.find(c => c.id === paraId) : null;
  const q = norm(ui.busquedaDietas);
  const kcal = num(ui.kcalDieta);
  const filas = db.planes.map(p => ({ p, c: db.clientes.find(x => x.id === p.clienteId) }))
    .filter(({ p, c }) => !q || norm([p.nombre, c ? nombreCompleto(c) : '', c?.objetivo, p.recomendaciones].join(' ')).includes(q))
    .filter(({ p, c }) => !ui.objetivoDieta || (c ? c.objetivo : p.objetivoOrigen) === ui.objetivoDieta)
    .filter(({ p }) => !kcal || Math.abs(num(p.objetivo.kcal) - kcal) <= kcal * .15)
    .filter(({ p }) => !ui.soloFavoritas || p.favorita)
    .sort((a, b) => (!!b.p.favorita - !!a.p.favorita) || (kcal ? Math.abs(num(a.p.objetivo.kcal) - kcal) - Math.abs(num(b.p.objetivo.kcal) - kcal) : (b.p.actualizado || '').localeCompare(a.p.actualizado || '')));
  const gPara = para ? kcalObjetivo(para) : null;
  return `
    <div class="barra">
      <h1>Dietas <span class="suave peq">(${db.planes.length})</span></h1>
      <div class="acciones">
        <input type="search" placeholder="Buscar dieta, cliente…" style="width:220px" data-input="buscarDietas" data-key="buscarDietas" value="${esc(ui.busquedaDietas)}">
        <select style="width:auto" data-input="objetivoDieta"><option value="">Todos los objetivos</option>${OBJETIVOS.map(o => `<option ${o === ui.objetivoDieta ? 'selected' : ''}>${o}</option>`).join('')}</select>
        <input type="text" inputmode="numeric" placeholder="kcal aprox." title="Muestra las dietas con un objetivo de ±15 % de estas kcal" style="width:110px" data-input="kcalDieta" data-key="kcalDieta" value="${esc(ui.kcalDieta)}">
        <label class="check"><input type="checkbox" data-input="soloFavoritas" ${ui.soloFavoritas ? 'checked' : ''}> Solo ⭐</label>
      </div>
    </div>
    ${para ? `<div class="tarjeta eligiendo">
      Eligiendo una dieta para <b>${esc(nombreCompleto(para))}</b>${para.objetivo ? ` · ${esc(para.objetivo)}` : ''}${gPara ? ` · ${deficit(para) ? 'kcal para perder grasa' : 'gasto estimado'} <b>${fmt(gPara)} kcal</b>` : ''}${para.alergias ? ` · <span style="color:var(--rojo);font-weight:600">⚠ ${esc(para.alergias)}</span>` : ''}
      <a class="btn peq" href="#/cliente/${para.id}" style="margin-left:auto">Cancelar</a>
    </div>` : ''}
    <div class="tarjeta" style="padding:.4rem .8rem">
      <p class="suave peq" style="margin:.5rem 0">Aquí se guardan todas las dietas que creas a tus clientes. Usa una como plantilla para otro cliente: se copia (la original no cambia) y, si quieres, se ajustan las cantidades a sus kcal. Marca con ⭐ las que más reutilices.</p>
      ${filas.length ? `<table><thead><tr><th style="width:36px"></th><th>Dieta</th><th>Creada para</th><th class="num">Objetivo</th><th class="num">Media real</th><th>Reparto P / HC / G</th><th class="num">Días</th><th></th></tr></thead>
      <tbody>${filas.map(({ p, c }) => {
        const nDias = DIAS.filter((_, i) => diaTieneContenido(p, i)).length;
        return `<tr class="clic" data-action="ir" data-href="#/plan/${p.id}">
        <td><button class="btn icono estrella ${p.favorita ? 'activa' : ''}" title="${p.favorita ? 'Quitar de favoritas' : 'Marcar como favorita'}" data-action="favoritaDieta" data-id="${p.id}">${p.favorita ? '⭐' : '☆'}</button></td>
        <td><b>${esc(p.nombre)}</b><div class="peq suave">${p.actualizado ? 'modificada el ' + fFecha(p.actualizado) : ''}</div></td>
        <td>${c ? `${esc(nombreCompleto(c))}${c.objetivo ? ` <span class="etiqueta">${esc(c.objetivo)}</span>` : ''}${c.alergias ? ' <span class="etiqueta aviso" title="' + esc(c.alergias) + '">⚠ Alergias</span>' : ''}` : `<span class="suave">${esc(p.clienteOrigen || 'Sin cliente')}</span>`}</td>
        <td class="num"><b>${fmt(num(p.objetivo.kcal))}</b> kcal</td>
        <td class="num">${nDias ? fmt(kcalMediaPlan(p)) + ' kcal' : '—'}</td>
        <td class="peq"><span class="c-p">${fmt(num(p.objetivo.prot))} %</span> / <span class="c-hc">${fmt(num(p.objetivo.hc))} %</span> / <span class="c-g">${fmt(num(p.objetivo.grasa))} %</span></td>
        <td class="num">${nDias}/7</td>
        <td class="num" style="white-space:nowrap">
          <button class="btn peq primario" data-action="usarDieta" data-id="${p.id}" data-para="${para ? para.id : ''}">📋 Usar${para ? '' : ' para…'}</button>
          <button class="btn icono" title="Eliminar dieta" data-action="borrarPlan" data-id="${p.id}">🗑</button>
        </td></tr>`; }).join('')}
      </tbody></table>` : `<div class="vacio">${db.planes.length ? 'No hay dietas que coincidan con los filtros.' : 'Todavía no hay dietas. Se guardan aquí solas al crear un plan desde la ficha de un cliente.'}</div>`}
    </div>`;
}

// Copia un plan escalando las cantidades a unas nuevas kcal
function escalarPlan(plan, kcalNueva) {
  const kcalVieja = num(plan.objetivo.kcal);
  if (!kcalNueva || !kcalVieja || kcalNueva === kcalVieja) return;
  const f = kcalNueva / kcalVieja;
  Object.values(plan.celdas).forEach(x => x.items.forEach(it => {
    if (it.recetaId) it.raciones = Math.max(.25, Math.round(num(it.raciones) * f * 4) / 4);
    else { const g = num(it.gramos) * f; it.gramos = g >= 20 ? Math.round(g / 5) * 5 : Math.max(1, Math.round(g)); }
  }));
  plan.objetivo.kcal = kcalNueva;
}

function vistaRecetas() {
  let lista = ui.busquedaRecetas.trim() ? buscarRecetas(ui.busquedaRecetas) : [...db.recetas].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  if (ui.categoriaReceta) lista = lista.filter(r => r.categoria === ui.categoriaReceta);
  const cats = [...new Set([...CATEG_RECETA, ...db.recetas.map(r => r.categoria).filter(Boolean)])];
  return `
    <div class="barra">
      <h1>Recetas <span class="suave peq">(${db.recetas.length})</span></h1>
      <div class="acciones">
        <input type="search" placeholder="Buscar receta…" style="width:220px" data-input="buscarRecetasLista" data-key="buscarRecetasLista" value="${esc(ui.busquedaRecetas)}">
        <select style="width:auto" data-input="categoriaReceta"><option value="">Todas las categorías</option>${cats.map(c => `<option ${c === ui.categoriaReceta ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <button class="btn primario" data-action="nuevaReceta">+ Nueva receta</button>
      </div>
    </div>
    <div class="tarjeta" style="padding:.4rem .8rem">
      <p class="suave peq" style="margin:.5rem 0">Valores por ración. Pulsa una receta para ver o modificar sus ingredientes y preparación. En los planes, búscalas igual que un alimento (aparecen con 📖).</p>
      <table><thead><tr><th style="width:64px"></th><th>Receta</th><th>Categoría</th><th class="num">Raciones</th><th class="num">kcal/ración</th><th class="num c-p">Prot.</th><th class="num c-hc">Hidr.</th><th class="num c-g">Grasas</th><th></th></tr></thead>
      <tbody>${lista.map(r => { const m = macrosReceta(r); return `<tr class="clic" data-action="ir" data-href="#/receta/${r.id}">
        <td>${miniatura(r)}</td><td><b>${esc(r.nombre)}</b></td><td><span class="etiqueta">${esc(r.categoria)}</span></td><td class="num">${fmt(num(r.raciones), 2)}</td>
        <td class="num">${fmt(m.kcal)}</td><td class="num">${fmt(m.prot, 1)}</td><td class="num">${fmt(m.hc, 1)}</td><td class="num">${fmt(m.grasa, 1)}</td>
        <td class="num" style="white-space:nowrap"><button class="btn peq" data-action="duplicarReceta" data-id="${r.id}">Duplicar</button><button class="btn icono" title="Eliminar" data-action="borrarReceta" data-id="${r.id}">🗑</button></td></tr>`; }).join('')}
      </tbody></table>
      ${!lista.length ? '<div class="vacio">No hay recetas que coincidan.</div>' : ''}
    </div>`;
}

function vistaReceta(id) {
  const r = recetaPorId(id);
  if (!r) return noEncontrado('Receta no encontrada');
  const total = sumar(r.ingredientes.map(macrosItem)), m = macrosReceta(r);
  const pct = (g, f) => m.kcal ? fmt(g * f / m.kcal * 100) + ' %' : '—';
  const cats = [...new Set([...CATEG_RECETA, r.categoria].filter(Boolean))];
  return `
    <div class="miga"><a href="#/recetas">Recetas</a> › ${esc(r.nombre)}</div>
    <div class="barra">
      <h1 style="margin:0">📖 ${esc(r.nombre)}</h1>
      <div class="acciones">
        <button class="btn" data-action="duplicarReceta" data-id="${r.id}">Duplicar</button>
        <button class="btn peligro" data-action="borrarReceta" data-id="${r.id}">Eliminar</button>
      </div>
    </div>
    <div class="receta-cab">
      <div class="tarjeta foto-receta" data-zona-foto>
        ${r.foto ? `<img src="${r.foto}" alt="Foto de ${esc(r.nombre)}">` : '<div class="foto-vacia"><span>🍽️</span>Sin foto</div>'}
        <div class="foto-acciones">
          <button class="btn peq" data-action="promptFoto">✨ Crear con IA</button>
          <button class="btn peq" data-action="subirFoto">📷 ${r.foto ? 'Cambiar' : 'Subir'} foto</button>
          ${r.foto ? '<button class="btn peq peligro" data-action="quitarFoto">Quitar</button>' : ''}
        </div>
        <p class="peq suave" style="margin:.4rem 0 0">También puedes arrastrar una imagen aquí o pegarla con Ctrl+V.</p>
        <input type="file" id="fichero-foto" accept="image/*" hidden>
      </div>
      <div class="tarjeta">
        <div class="rejilla" style="grid-template-columns:2fr 1fr">
          <label class="ancho">Nombre<input data-input="recetaCampo" data-campo="nombre" data-key="r-nombre" value="${esc(r.nombre)}"></label>
          <label>Categoría<select data-input="recetaCampo" data-campo="categoria">${cats.map(c => `<option ${c === r.categoria ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
          <label>Nº de raciones que salen<input type="text" inputmode="decimal" data-input="recetaCampo" data-campo="raciones" data-key="r-raciones" value="${esc(r.raciones)}"></label>
        </div>
      </div>
    </div>
    <div class="tarjeta">
      <div class="kpis">
        <div class="kpi"><div class="l">Energía / ración</div><div class="v">${fmt(m.kcal)}</div><div class="peq suave">kcal</div></div>
        <div class="kpi"><div class="l">Proteínas / ración</div><div class="v c-p">${fmt(m.prot, 1)} g</div><div class="peq suave">${pct(m.prot, 4)}</div></div>
        <div class="kpi"><div class="l">Hidratos / ración</div><div class="v c-hc">${fmt(m.hc, 1)} g</div><div class="peq suave">${pct(m.hc, 4)}</div></div>
        <div class="kpi"><div class="l">Grasas / ración</div><div class="v c-g">${fmt(m.grasa, 1)} g</div><div class="peq suave">${pct(m.grasa, 9)}</div></div>
        <div class="kpi"><div class="l">Fibra / ración</div><div class="v">${fmt(m.fibra, 1)} g</div></div>
      </div>
    </div>
    <div class="tarjeta comida">
      <h3>Ingredientes <span class="peq suave">para ${fmtRac(r.raciones)} · total ${fmt(total.kcal)} kcal</span></h3>
      <p class="peq suave" style="margin:0 0 .5rem">Esta es la receta original. Los cambios aquí solo se aplican a las dietas en las que la añadas a partir de ahora; las dietas ya hechas no cambian. Para ajustarla a un cliente, hazlo desde su plan con ✏️.</p>
      ${r.ingredientes.length ? `<table class="items"><thead><tr><th>Ingrediente</th><th class="num col-g">Cantidad</th><th class="num">kcal</th><th class="num c-p">P</th><th class="num c-hc">HC</th><th class="num c-g">G</th><th></th></tr></thead><tbody>
        ${r.ingredientes.map((ing, i) => { const a = alimentoPorId(ing.alimentoId), mi = macrosItem(ing); return `<tr>
          <td>${a ? esc(a.nombre) : '<span style="color:var(--rojo)">(alimento eliminado)</span>'}</td>
          <td class="num"><input class="gramos" type="text" inputmode="decimal" data-input="ingGramos" data-i="${i}" data-key="ig-${i}" value="${esc(ing.gramos)}"> g</td>
          <td class="num">${fmt(mi.kcal)}</td><td class="num">${fmt(mi.prot, 1)}</td><td class="num">${fmt(mi.hc, 1)}</td><td class="num">${fmt(mi.grasa, 1)}</td>
          <td class="num"><button class="btn icono" title="Quitar" data-action="quitarIngrediente" data-i="${i}">✕</button></td></tr>`; }).join('')}
      </tbody></table>` : '<p class="suave">Añade los ingredientes con el buscador.</p>'}
      ${buscadorHtml('receta', false)}
    </div>
    <div class="tarjeta">
      <h2>Preparación</h2>
      <textarea rows="6" data-input="recetaCampo" data-campo="preparacion" placeholder="Pasos de elaboración…">${esc(r.preparacion)}</textarea>
      <h2 style="margin-top:1rem">Notas</h2>
      <textarea rows="2" data-input="recetaCampo" data-campo="notas" placeholder="Variantes, sustituciones, conservación… (no salen en el PDF)">${esc(r.notas)}</textarea>
    </div>`;
}

// Añade un alimento a la receta o comida desde la que se ha creado o buscado
function ponerAlimento(destino, id) {
  if (destino === 'receta' && recetaActual()) recetaActual().ingredientes.push({ alimentoId: id, gramos: 100 });
  else if (destino && planActual()) {
    const plan = planActual();
    celdaEditable(plan, ui.dia, destino).items.push({ alimentoId: id, gramos: 100 });
    tocarPlan(plan);
  } else return false;
  ui.buscador = null;
  return true;
}

// Repinta la ventana de productos sin perder el destino; ignora respuestas de una ventana ya cerrada
function pintarProducto(cambios) { Object.assign(modal, { estado: '', error: '' }, cambios, { _id: uid() }); renderModal(); }
async function consultarProducto(texto) {
  texto = texto.trim();
  if (!texto) return;
  const m = modal, junto = texto.replace(/[\s-]/g, ''), esNumero = /^\d{6,}$/.test(junto);
  if (esNumero && !Productos.esCodigo(junto)) { pintarProducto({ texto, lista: null, camara: false, error: 'Ese número no es un código de barras válido. Revisa las cifras.' }); return; }
  const mio = esNumero && db.alimentos.find(a => a.codigo && a.codigo.replace(/^0+/, '') === junto.replace(/^0+/, ''));
  if (mio) { // ya se añadió otro día: no repetirlo
    const destino = m.paraComida;
    cerrarModal();
    if (ponerAlimento(destino, mio.id)) { guardar(); render(); toast(`Añadido: ${mio.nombre}`); }
    else { render(); abrirModal('alimento', { id: mio.id }); toast('Ya tenías este producto en tu lista'); }
    return;
  }
  const turno = m.turno = (m.turno || 0) + 1;
  pintarProducto({ texto, lista: null, camara: false, estado: 'Buscando…' });
  let res;
  try { const p = esNumero ? [await Productos.porCodigo(junto)].filter(Boolean) : await Productos.porNombre(texto); res = { lista: p }; }
  catch (e) { res = { error: e.message }; }
  if (modal === m && m.turno === turno) pintarProducto(res);
}

// ============ Vista: Alimentos ============
const fuenteTexto = a => a.fuente || (window.ALIMENTOS_VALORES_ANTIGUOS && Object.hasOwn(window.ALIMENTOS_VALORES_ANTIGUOS, a.nombre) ? '⚠️ Aproximado, sin fuente oficial: comprueba la etiqueta' : 'Añadido a mano');
function vistaAlimentos() {
  const cats = [...new Set(db.alimentos.map(a => a.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  let lista = ui.busquedaAlimentos.trim() ? buscarAlimentos(ui.busquedaAlimentos) : [...db.alimentos].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  if (ui.categoria) lista = lista.filter(a => a.categoria === ui.categoria);
  return `
    <div class="barra">
      <h1>Alimentos <span class="suave peq">(${db.alimentos.length})</span></h1>
      <div class="acciones">
        <input type="search" placeholder="Buscar alimento…" style="width:220px" data-input="buscarAlimentosLista" data-key="buscarAlimentosLista" value="${esc(ui.busquedaAlimentos)}">
        <select style="width:auto" data-input="categoria"><option value="">Todas las categorías</option>${cats.map(c => `<option ${c === ui.categoria ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <button class="btn" data-action="buscarProducto">🛒 Producto de supermercado</button>
        <button class="btn primario" data-action="nuevoAlimento">+ Nuevo alimento</button>
      </div>
    </div>
    <div class="tarjeta" style="padding:.4rem .8rem">
      <p class="suave peq" style="margin:.5rem 0">Valores por 100 g; los hidratos no incluyen la fibra, como en las etiquetas. Debajo de cada alimento está su fuente. Puedes corregir cualquier valor.<br>
        Fuentes: <a href="https://doi.org/10.5281/zenodo.17550133" target="_blank" rel="noopener">CIQUAL 2025</a> (ANSES, Francia, CC BY 4.0) · <a href="https://fdc.nal.usda.gov" target="_blank" rel="noopener">USDA FoodData Central</a> (EE. UU.) · productos de <a href="https://es.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a> (ODbL).</p>
      <table><thead><tr><th>Alimento</th><th>Categoría</th><th class="num">kcal</th><th class="num c-p">Prot.</th><th class="num c-hc">Hidr.</th><th class="num c-g">Grasas</th><th class="num">Fibra</th><th></th></tr></thead>
      <tbody>${lista.map(a => `<tr class="clic" data-action="editarAlimento" data-id="${a.id}">
        <td><b>${esc(a.nombre)}</b><br><span class="suave peq">${esc(fuenteTexto(a))}</span></td><td class="suave">${esc(a.categoria)}</td>
        <td class="num">${fmt(num(a.kcal))}</td><td class="num">${fmt(num(a.prot), 1)}</td><td class="num">${fmt(num(a.hc), 1)}</td><td class="num">${fmt(num(a.grasa), 1)}</td><td class="num">${fmt(num(a.fibra), 1)}</td>
        <td class="num"><button class="btn icono" title="Eliminar" data-action="borrarAlimento" data-id="${a.id}">🗑</button></td></tr>`).join('')}
      </tbody></table>
      ${!lista.length ? '<div class="vacio">No hay alimentos que coincidan.</div>' : ''}
    </div>`;
}

// ============ Vista: Ajustes y copias ============
function vistaAjustes() {
  const p = db.profesional;
  const campo = (k, t, ph = '') => `<label>${t}<input name="${k}" value="${esc(p[k])}" placeholder="${esc(ph)}"></label>`;
  return `
    <h1>Ajustes y copias de seguridad</h1>
    ${tarjetaProteccion()}
    <div class="tarjeta">
      <h2>🎯 Kcal para perder grasa</h2>
      <label style="max-width:320px">Déficit por defecto (kcal/día)
        <input type="number" min="0" max="2000" step="50" data-input="deficitPerdida" data-key="deficitPerdida" value="${deficitPorDefecto()}"></label>
      <p class="suave peq" style="margin-bottom:0">Si el objetivo del cliente es «Pérdida de grasa», las kcal recomendadas son su gasto total estimado menos este déficit. Se puede poner otro déficit en la ficha de cada cliente.</p>
    </div>
    <div class="tarjeta">
      <h2>🔔 Recordatorios de renovación</h2>
      <label style="max-width:320px">Avisar con estos días de antelación
        <input type="number" min="0" max="120" step="1" data-input="avisoRenovacion" data-key="avisoRenovacion" value="${diasAviso()}"></label>
      <p class="suave peq" style="margin-bottom:0">Los clientes que renuevan en ese plazo (o ya vencidos) aparecen arriba en «Clientes» y con un aviso en el resto de la app.</p>
    </div>
    <div class="tarjeta">
      <h2>👩‍⚕️ Datos profesionales</h2>
      <p class="suave peq" style="margin-top:0">Aparecen en la cabecera de los planes impresos / PDF.</p>
      <form data-submit="guardarProfesional">
        <div class="rejilla">
          ${campo('nombre', 'Nombre y apellidos')}
          ${campo('titulo', 'Título', 'Dietista-Nutricionista')}
          ${campo('colegiado', 'Nº de colegiada')}
          ${campo('telefono', 'Teléfono')}
          ${campo('email', 'Email')}
          ${campo('web', 'Web / Instagram')}
          <label class="ancho">Pie de página del PDF<input name="pie" value="${esc(p.pie)}" placeholder="Ej.: Este plan es personal e intransferible."></label>
        </div>
        <div style="margin-top:1rem"><button class="btn primario">Guardar datos</button></div>
      </form>
    </div>`;
}

function noEncontrado(msg) { return `<div class="tarjeta vacio"><span class="emoji">🤷</span><p>${esc(msg)}</p><a class="btn" href="#/clientes">Volver a clientes</a></div>`; }

// ============ Modales ============
function renderModal() {
  const raiz = document.getElementById('modal-raiz');
  if (!modal) { raiz.innerHTML = ''; raiz.dataset.abierto = ''; return; }
  if (raiz.dataset.abierto === modal._id) return; // no repintar un formulario abierto
  raiz.dataset.abierto = modal._id;
  raiz.innerHTML = `<div class="fondo-modal" data-action="cerrarModalFondo">${MODALES[modal.tipo](modal)}</div>`;
  const primero = raiz.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea');
  if (primero) primero.focus();
}
function abrirModal(tipo, datos = {}) { modal = { tipo, ...datos, _id: uid() }; renderModal(); }
function cerrarModal() { modal = null; const r = document.getElementById('modal-raiz'); r.innerHTML = ''; r.dataset.abierto = ''; }
const marco = (titulo, cuerpo, submit, txtBoton = 'Guardar', estrecho = false) => `
  <form class="modal ${estrecho ? 'estrecho' : ''}" data-submit="${submit}">
    <header><h2>${titulo}</h2><button type="button" class="btn icono" data-action="cerrarModal">✕</button></header>
    <div class="cuerpo">${cuerpo}</div>
    <footer><button type="button" class="btn" data-action="cerrarModal">Cancelar</button><button class="btn primario">${txtBoton}</button></footer>
  </form>`;

const MODALES = {
  copiasDia({ lista }) {
    const kb = n => n > 1048576 ? fmt(n / 1048576, 1) + ' MB' : fmt(n / 1024) + ' KB';
    return `<div class="modal estrecho">
      <header><h2>🕑 Copias guardadas</h2><button type="button" class="btn icono" data-action="cerrarModal">✕</button></header>
      <div class="cuerpo">
        <p class="suave" style="margin-top:0">Hay una por cada día de trabajo, más las que guardes con el botón. Antes de restaurar verás cuántos clientes y planes contiene.</p>
        ${lista.length ? `<table><tbody>${lista.map((c, i) => `<tr><td><b>${esc(c.titulo)}</b><br><span class="suave peq">${c.tipo === 'a mano' ? 'Guardada con el botón a las ' : c.previa ? 'Antes de restaurar otra, a las ' : 'Automática, último cambio a las '}${c.hora} · ${kb(c.bytes)}</span></td>
          <td class="num"><button type="button" class="btn peq" data-action="copiasRestaurar" data-i="${i}">Restaurar…</button></td></tr>`).join('')}</tbody></table>`
          : '<div class="vacio">Todavía no hay copias. La primera se hace con el primer cambio, cuando haya algún cliente o plan.</div>'}
      </div></div>`;
  },
  cliente({ id }) {
    const c = db.clientes.find(x => x.id === id) || {};
    const t = (k, l, extra = '') => `<label>${l}<input name="${k}" value="${esc(c[k])}" ${extra}></label>`;
    const area = (k, l, ph = '') => `<label class="ancho">${l}<textarea name="${k}" rows="2" placeholder="${esc(ph)}">${esc(c[k])}</textarea></label>`;
    return marco(id ? 'Editar ficha' : 'Nuevo cliente', `
      <div class="rejilla">
        ${t('nombre', 'Nombre *', 'required')}
        ${t('apellidos', 'Apellidos')}
        <label>Fecha de nacimiento<input type="date" name="fechaNacimiento" value="${esc(c.fechaNacimiento)}"></label>
        <label>Sexo<select name="sexo"><option value="">—</option><option value="M" ${c.sexo === 'M' ? 'selected' : ''}>Mujer</option><option value="H" ${c.sexo === 'H' ? 'selected' : ''}>Hombre</option></select></label>
        ${t('altura', 'Altura (cm)', 'type="text" inputmode="decimal"')}
        <label>Peso actual (kg)<input name="pesoActual" inputmode="decimal" value="${id && ultimoPeso(c) != null ? esc(ultimoPeso(c)) : ''}"></label>
        <label>Actividad física<select name="actividad">${Object.entries(ACTIVIDAD).map(([k, [n]]) => `<option value="${k}" ${c.actividad === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label>Objetivo<select name="objetivo"><option value="">—</option>${OBJETIVOS.map(o => `<option ${c.objetivo === o ? 'selected' : ''}>${o}</option>`).join('')}</select></label>
        <label>Déficit para perder grasa (kcal)<input name="deficit" inputmode="numeric" value="${esc(c.deficit ?? '')}" placeholder="${deficitPorDefecto()} (por defecto)" title="Solo se aplica si el objetivo es «Pérdida de grasa». Vacío = valor por defecto de Ajustes"></label>
        <label>Servicio contratado${opcionesServicio(c.servicio)}</label>
        <label>Inicio del servicio<input type="date" name="servicioInicio" value="${esc(c.servicioInicio)}" title="Si lo dejas vacío se usa la fecha de hoy"></label>
        ${t('telefono', 'Teléfono', 'type="tel"')}
        ${t('email', 'Email', 'type="email"')}
        ${area('alergias', 'Alergias / intolerancias', 'Ej.: lactosa, frutos secos…')}
        ${area('patologias', 'Patologías', 'Ej.: hipotiroidismo, diabetes tipo 2…')}
        ${area('medicacion', 'Medicación / suplementos')}
        ${area('preferencias', 'Preferencias y aversiones', 'Ej.: vegetariana, no le gusta el pescado…')}
        ${area('notas', 'Notas')}
      </div>`, 'guardarCliente');
  },
  renovar({ id }) {
    const c = db.clientes.find(x => x.id === id);
    const s = servicio(c);
    const desde = s ? s.fin : hoy();
    return marco(s ? `Renovar servicio · ${esc(nombreCompleto(c))}` : `Servicio contratado · ${esc(nombreCompleto(c))}`, `
      <div class="rejilla">
        <label>Servicio${opcionesServicio(c.servicio || 'trimestral', '')}</label>
        <label>Empieza el<input type="date" name="desde" value="${desde}" required></label>
      </div>
      ${s ? `<p class="suave peq" style="margin-bottom:0">Por defecto el nuevo periodo empieza cuando acaba el actual (${fFecha(s.fin)}). Si renovó más tarde y prefieres contar desde hoy, cambia la fecha. El periodo anterior queda en el historial.</p>` : ''}`,
      'guardarRenovacion', s ? '🔄 Renovar' : 'Guardar', true);
  },
  medicion({ clienteId, medId }) {
    const c = db.clientes.find(x => x.id === clienteId);
    const m = (c.mediciones || []).find(x => x.id === medId) || { fecha: hoy() };
    const n = (k, l) => `<label>${l}<input name="${k}" inputmode="decimal" value="${m[k] ?? ''}"></label>`;
    return marco(medId ? 'Editar medición' : 'Nueva medición', `
      <div class="rejilla">
        <label>Fecha *<input type="date" name="fecha" required value="${esc(m.fecha)}"></label>
        ${n('peso', 'Peso (kg)')}${n('grasa', '% Grasa corporal')}${n('musculo', 'Masa muscular (kg)')}${n('cintura', 'Cintura (cm)')}${n('cadera', 'Cadera (cm)')}
        <label class="ancho">Notas<textarea name="notas" rows="2">${esc(m.notas)}</textarea></label>
      </div>`, 'guardarMedicion', 'Guardar', true);
  },
  producto({ texto = '', estado = '', error = '', lista = null, camara = false }) {
    const n = (x, d = 1) => x == null ? '?' : fmt(x, d);
    return `<form class="modal" data-submit="buscarProducto">
      <header><h2>🛒 Producto de supermercado</h2><button type="button" class="btn icono" data-action="cerrarModal">✕</button></header>
      <div class="cuerpo">
        <div class="busca-prod">
          <input name="q" aria-label="Nombre, marca o código de barras" placeholder="Nombre y marca, o número del código de barras" autocomplete="off" value="${esc(texto)}">
          <button class="btn primario">Buscar</button>
          <button type="button" class="btn" data-action="escanearProducto">${camara ? '⏹ Parar cámara' : '📷 Escanear'}</button>
        </div>
        ${camara ? '<div class="camara"><video muted playsinline></video><div class="guia"></div></div><p class="suave peq">Acerca el código a la cámara, horizontal y con buena luz. Si se ve borroso, aléjalo un poco. Si no lo lee, escribe el número que hay debajo de las barras.</p>' : ''}
        ${estado ? `<p class="suave" role="status">${esc(estado)}</p>` : ''}
        ${error ? `<p style="color:var(--rojo)" role="alert">${esc(error)}</p>` : ''}
        ${lista ? (lista.length ? `<div class="lista-prod">${lista.map((p, i) => `<button type="button" class="prod" data-action="elegirProducto" data-i="${i}">
            <span><b>${esc(p.nombre)}</b>${p.cantidad ? ` <span class="suave">${esc(p.cantidad)}</span>` : ''}${p.falta ? ' <span class="etiqueta aviso">Faltan datos</span>' : p.dudoso ? ' <span class="etiqueta pronto">Revisar: no cuadra</span>' : ''}</span>
            <span class="peq suave">${n(p.kcal, 0)} kcal · P ${n(p.prot)} · HC ${n(p.hc)} · G ${n(p.grasa)} /100 g</span></button>`).join('')}</div>`
          : '<div class="vacio">No se ha encontrado. Prueba con menos palabras (por ejemplo «yogur griego hacendado») o crea el alimento con los datos de la etiqueta.<br><br><button type="button" class="btn" data-action="productoAMano">+ Crear a mano</button></div>') : ''}
        <p class="suave peq" style="margin-bottom:0">Datos de <a href="https://es.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a>, una base abierta que rellenan voluntarios: compáralos con la etiqueta antes de guardar.</p>
      </div></form>`;
  },
  alimento({ id, texto, previo }) {
    const a = db.alimentos.find(x => x.id === id) || previo || { nombre: texto || '' };
    const cats = [...new Set(db.alimentos.map(x => x.categoria).filter(Boolean))].sort();
    const n = (k, l) => `<label>${l}<input name="${k}" inputmode="decimal" value="${a[k] ?? ''}" ${k === 'kcal' ? 'required' : ''}></label>`;
    return marco(id ? 'Editar alimento' : 'Nuevo alimento', `
      <div class="rejilla">
        <label class="ancho">Nombre *<input name="nombre" required value="${esc(a.nombre)}"></label>
        <label class="ancho">Categoría<input name="categoria" list="lista-cats" value="${esc(a.categoria)}"><datalist id="lista-cats">${cats.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
        ${n('kcal', 'kcal / 100 g *')}${n('prot', 'Proteínas (g)')}${n('hc', 'Hidratos (g)')}${n('grasa', 'Grasas (g)')}${n('fibra', 'Fibra (g)')}
      </div>
      ${previo ? `<p class="${previo.falta || previo.dudoso ? '' : 'suave '}peq" ${previo.falta || previo.dudoso ? 'style="color:var(--rojo)"' : ''}>${previo.falta ? '⚠️ A este producto le faltan datos: complétalos con la etiqueta.' : previo.dudoso ? '⚠️ Las kcal no cuadran con los macros: revísalo con la etiqueta.' : 'Compara los valores con la etiqueta antes de guardar.'}</p>` : ''}
      <p class="suave peq">Valores por 100 g de alimento (100 ml en bebidas).${id ? `<br>Fuente: ${esc(fuenteTexto(a))}` : ''}</p>`, 'guardarAlimento', 'Guardar', true);
  },
  copiarDia() {
    return marco(`Copiar ${DIAS[ui.dia]} a…`, `
      ${DIAS.map((d, i) => i === ui.dia ? '' : `<label class="check"><input type="checkbox" name="dias" value="${i}"> ${d}</label>`).join('')}
      <p class="suave peq">Se reemplazará el contenido de los días seleccionados.</p>
      <button type="button" class="btn peq" data-action="marcarTodos">Marcar todos</button>`, 'copiarDia', 'Copiar', true);
  },
  comidas() {
    const plan = planActual();
    return marco('Comidas del día', `
      <p class="suave peq" style="margin-top:0">Renombra, añade o quita comidas. Se aplican a todos los días de este plan.</p>
      <div id="lista-comidas" style="display:grid;gap:.5rem">
        ${plan.comidas.map(c => `<div class="fila"><input name="comida" data-id="${c.id}" value="${esc(c.nombre)}"><button type="button" class="btn icono" data-action="quitarFilaComida">🗑</button></div>`).join('')}
      </div>
      <button type="button" class="btn peq" style="margin-top:.6rem" data-action="anadirFilaComida">+ Añadir comida</button>`, 'guardarComidas', 'Guardar', true);
  },
  promptFoto() {
    const r = recetaActual();
    return marco('✨ Crear la foto con IA', `
      <ol style="margin-top:0;padding-left:1.2rem">
        <li>Copia este texto (puedes retocarlo):</li>
      </ol>
      <textarea id="texto-prompt" rows="6">${esc(promptReceta(r))}</textarea>
      <div style="margin:.5rem 0 1rem"><button type="button" class="btn primario peq" data-action="copiarPrompt">📋 Copiar texto</button></div>
      <ol start="2" style="padding-left:1.2rem;margin:0">
        <li>Pégalo en una IA que cree imágenes (gratis con cuenta):
          <a href="https://chatgpt.com" target="_blank" rel="noopener">ChatGPT</a> ·
          <a href="https://gemini.google.com" target="_blank" rel="noopener">Gemini</a> ·
          <a href="https://copilot.microsoft.com" target="_blank" rel="noopener">Copilot</a></li>
        <li>Descarga la imagen (o haz clic derecho › Copiar imagen).</li>
        <li>Vuelve aquí y pulsa <b>📷 Subir foto</b>, o pégala con <b>Ctrl+V</b>.</li>
      </ol>`, 'cerrarSinMas', 'Listo', true);
  },
  usarDieta({ id, para }) {
    const p = db.planes.find(x => x.id === id);
    const cli = db.clientes.find(c => c.id === para) || db.clientes.find(c => c.id !== p.clienteId) || db.clientes[0];
    const g = kcalRedondas(cli);
    return marco('📋 Usar esta dieta como plantilla', `
      <p class="suave peq" style="margin-top:0">Se crea una copia de «${esc(p.nombre)}» (${fmt(num(p.objetivo.kcal))} kcal). La dieta original no cambia.</p>
      <label>Para el cliente<select name="clienteId" data-input="usarDietaCliente">
        ${[...db.clientes].sort((a, b) => nombreCompleto(a).localeCompare(nombreCompleto(b), 'es')).map(c => `<option value="${c.id}" ${c.id === cli.id ? 'selected' : ''}>${esc(nombreCompleto(c))}${kcalObjetivo(c) ? ` · ${fmt(kcalObjetivo(c))} kcal` : ''}</option>`).join('')}
      </select></label>
      <label style="margin-top:.8rem">Nombre de la nueva dieta<input name="nombre" required value="${esc(p.nombre)}"></label>
      <label style="margin-top:.8rem">Objetivo kcal para este cliente<input name="kcal" inputmode="numeric" required value="${g || num(p.objetivo.kcal)}"></label>
      <p class="suave peq" style="margin-bottom:0">Si las kcal son distintas a las de la plantilla, todas las cantidades se ajustan en proporción (gramos redondeados a 5 g y raciones a ¼). Después puedes retocar lo que quieras.</p>`,
      'usarDieta', 'Crear dieta', true);
  },
  duplicarPlan({ id }) {
    const p = db.planes.find(x => x.id === id);
    return marco('Duplicar plan', `
      <label>Nombre del nuevo plan<input name="nombre" required value="${esc(p.nombre)} (copia)"></label>
      <label style="margin-top:.8rem">Para el cliente<select name="clienteId">
        ${[...db.clientes].sort((a, b) => nombreCompleto(a).localeCompare(nombreCompleto(b), 'es')).map(c => `<option value="${c.id}" ${c.id === p.clienteId ? 'selected' : ''}>${esc(nombreCompleto(c))}</option>`).join('')}
      </select></label>
      <p class="suave peq">Útil para reutilizar un plan como plantilla con otro cliente.</p>`, 'duplicarPlan', 'Duplicar', true);
  },
};

const recetaActual = () => { const [s, id] = ruta(); return s === 'receta' ? recetaPorId(id) : null; };
const planActual = () => { const [s, id] = ruta(); return s === 'plan' ? db.planes.find(p => p.id === id) : null; };

// ============ Acciones (clics) ============
const ACCIONES = {
  ir: el => { location.hash = el.dataset.href; },
  cerrarModal: () => cerrarModal(),
  cerrarModalFondo: (el, ev) => { if (ev.target === el) cerrarModal(); },

  nuevoCliente: () => abrirModal('cliente'),
  editarCliente: el => abrirModal('cliente', { id: el.dataset.id }),
  renovar: el => abrirModal('renovar', { id: el.dataset.id }),
  bajaServicio: async el => {
    const c = db.clientes.find(x => x.id === el.dataset.id);
    const s = servicio(c);
    if (!s || !await confirmar(`¿${nombreCompleto(c)} no renueva?`, `Su servicio ${s.nombre.toLowerCase()} termina el ${fFecha(s.fin)}. Dejarán de salir recordatorios de renovación para este cliente (no se borra nada). Si más adelante vuelve, pulsa «Renovar».`, { txtSi: 'No renueva', peligro: false })) return;
    c.servicioBaja = hoy();
    guardar(); render(); toast('Marcado como «no renueva»');
  },
  borrarCliente: async el => {
    const c = db.clientes.find(x => x.id === el.dataset.id);
    const n = db.planes.filter(p => p.clienteId === c.id).length;
    if (!await confirmar(`¿Eliminar a ${nombreCompleto(c)}?`, `Se borrará su ficha y sus mediciones. Esta acción no se puede deshacer.${n ? `\n\n${n === 1 ? 'Su dieta se conserva en «Dietas» (sin datos del cliente) para usarla como plantilla. Si no la quieres, bórrala desde allí.' : `Sus ${n} dietas se conservan en «Dietas» (sin datos del cliente) para usarlas como plantilla. Si no las quieres, bórralas desde allí.`}` : ''}`, { txtSi: 'Eliminar cliente' })) return;
    db.clientes = db.clientes.filter(x => x.id !== c.id);
    db.planes.filter(p => p.clienteId === c.id).forEach(p => { p.clienteId = null; p.objetivoOrigen = c.objetivo || ''; p.clienteOrigen = c.objetivo ? `Cliente eliminado · ${c.objetivo}` : 'Cliente eliminado'; });
    guardar(); toast('Cliente eliminado'); location.hash = '#/clientes';
  },
  nuevaMedicion: el => abrirModal('medicion', { clienteId: el.dataset.id }),
  editarMedicion: el => abrirModal('medicion', { clienteId: el.dataset.id, medId: el.dataset.med }),
  borrarMedicion: async el => {
    const c = db.clientes.find(x => x.id === el.dataset.id);
    const m = c.mediciones.find(x => x.id === el.dataset.med);
    if (!await confirmar('¿Eliminar esta medición?', `Medición del ${fFecha(m.fecha)}${m.peso ? ` (${fmt(m.peso, 1)} kg)` : ''}.`)) return;
    c.mediciones = c.mediciones.filter(m => m.id !== el.dataset.med);
    guardar(); render();
  },

  nuevoPlan: el => {
    const c = db.clientes.find(x => x.id === el.dataset.id);
    const g = kcalRedondas(c);
    const plan = {
      id: uid(), clienteId: c.id, nombre: `Plan ${new Date().toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}`,
      fechaInicio: hoy(), objetivo: { kcal: g || 2000, prot: 20, hc: 50, grasa: 30 },
      comidas: COMIDAS_DEF.map(n => ({ id: uid(), nombre: n })), celdas: {}, recomendaciones: '', creado: ahora(), actualizado: ahora(),
    };
    db.planes.push(plan); guardar(); ui.dia = 0;
    location.hash = `#/plan/${plan.id}`;
  },
  duplicarPlan: (el, ev) => { ev.stopPropagation(); abrirModal('duplicarPlan', { id: el.dataset.id }); },
  usarDieta: (el, ev) => {
    ev.stopPropagation();
    if (!db.clientes.length) { aviso('No hay clientes', 'Crea primero el cliente al que quieres asignar esta dieta.'); return; }
    abrirModal('usarDieta', { id: el.dataset.id, para: el.dataset.para });
  },
  favoritaDieta: (el, ev) => {
    ev.stopPropagation();
    const p = db.planes.find(x => x.id === el.dataset.id); p.favorita = !p.favorita; guardar(); render();
  },
  borrarPlan: async (el, ev) => {
    ev.stopPropagation();
    const p = db.planes.find(x => x.id === el.dataset.id);
    if (!await confirmar(`¿Eliminar el plan «${p.nombre}»?`, 'Se borrarán todas sus comidas. Esta acción no se puede deshacer.', { txtSi: 'Eliminar plan' })) return;
    db.planes = db.planes.filter(x => x.id !== p.id); guardar(); render(); toast('Plan eliminado');
  },
  dia: el => { ui.recetaAbierta = null; ui.dia = el.dataset.dia === 'resumen' ? 'resumen' : +el.dataset.dia; ui.buscador = null; render(); },
  usarGet: (el, ev) => {
    ev.preventDefault();
    const plan = planActual(), c = db.clientes.find(x => x.id === plan.clienteId);
    plan.objetivo.kcal = kcalRedondas(c); tocarPlan(plan); render();
  },
  anadirItem: el => {
    const plan = planActual();
    const x = celdaEditable(plan, ui.dia, el.dataset.comida);
    x.items.push({ alimentoId: el.dataset.alimento, gramos: 100 });
    tocarPlan(plan);
    ui.buscador = null;
    render();
    const inp = document.querySelector(`[data-key="g-${el.dataset.comida}-${x.items.length - 1}"]`);
    if (inp) { inp.focus(); inp.select(); }
  },
  anadirReceta: el => {
    const plan = planActual();
    const x = celdaEditable(plan, ui.dia, el.dataset.comida);
    x.items.push({ recetaId: el.dataset.receta, raciones: 1, ...copiaIngredientes(recetaPorId(el.dataset.receta)) });
    tocarPlan(plan); ui.buscador = null; render();
    const inp = document.querySelector(`[data-key="g-${el.dataset.comida}-${x.items.length - 1}"]`);
    if (inp) { inp.focus(); inp.select(); }
  },
  abrirRecetaPlan: el => { ui.txtIng = null; const k = `${el.dataset.comida}|${el.dataset.i}`; ui.recetaAbierta = ui.recetaAbierta === k ? null : k; render(); },
  quitarIngPlan: el => {
    const plan = planActual(), it = celdaEditable(plan, ui.dia, el.dataset.comida).items[+el.dataset.i];
    ingredientesItem(it); it.ingredientes.splice(+el.dataset.j, 1); tocarPlan(plan); render();
  },
  restaurarRecetaPlan: async el => {
    const plan = planActual(), it = celdaEditable(plan, ui.dia, el.dataset.comida).items[+el.dataset.i], r = recetaPorId(it.recetaId);
    if (!await confirmar('¿Volver a la receta original?', `Se perderán los ajustes de «${r.nombre}» en este plan y se usarán las cantidades de la receta (manteniendo ${fmtRac(it.raciones)}).`, { txtSi: 'Volver a la original', peligro: false })) return;
    Object.assign(it, copiaIngredientes(r)); tocarPlan(plan); render();
  },
  desglosarReceta: async el => {
    const plan = planActual();
    const items = celdaEditable(plan, ui.dia, el.dataset.comida).items;
    const it = items[+el.dataset.i], r = recetaPorId(it.recetaId);
    if (!await confirmar(`¿Desglosar «${r.nombre}»?`, 'La receta se sustituirá por sus ingredientes sueltos en este plan, para que puedas ajustar las cantidades solo aquí. La receta original no cambia.', { txtSi: 'Desglosar', peligro: false })) return;
    items.splice(+el.dataset.i, 1, ...ingredientesItem(it).map(ing => ({ alimentoId: ing.alimentoId, gramos: Math.round(ing.gramos) })));
    tocarPlan(plan); render();
  },
  nuevaReceta: () => {
    const r = { id: uid(), nombre: 'Nueva receta', categoria: 'Comida', raciones: 1, ingredientes: [], preparacion: '', notas: '' };
    db.recetas.push(r); guardar();
    location.hash = `#/receta/${r.id}`;
    setTimeout(() => { const n = document.querySelector('[data-key="r-nombre"]'); if (n) { n.focus(); n.select(); } }, 50);
  },
  duplicarReceta: (el, ev) => {
    ev.stopPropagation();
    const copia = JSON.parse(JSON.stringify(recetaPorId(el.dataset.id)));
    copia.id = uid(); copia.nombre += ' (copia)';
    db.recetas.push(copia); guardar(); toast('Receta duplicada');
    location.hash = `#/receta/${copia.id}`;
  },
  borrarReceta: async (el, ev) => {
    ev.stopPropagation();
    const r = recetaPorId(el.dataset.id);
    const usos = db.planes.filter(p => Object.values(p.celdas).some(x => x.items.some(it => it.recetaId === r.id)));
    if (usos.length) { await aviso(`No se puede eliminar «${r.nombre}»`, 'Se usa en estos planes. Quítala de ellos primero (o desglósala en ingredientes con ⤵):', usos.map(p => p.nombre)); return; }
    if (!await confirmar(`¿Eliminar la receta «${r.nombre}»?`, 'Esta acción no se puede deshacer.', { txtSi: 'Eliminar receta' })) return;
    db.recetas = db.recetas.filter(x => x.id !== r.id); guardar(); toast('Receta eliminada');
    if (ruta()[0] === 'receta') location.hash = '#/recetas'; else render();
  },
  anadirIngrediente: el => {
    const r = recetaActual();
    r.ingredientes.push({ alimentoId: el.dataset.alimento, gramos: 100 });
    guardar(); ui.buscador = null; render();
    const inp = document.querySelector(`[data-key="ig-${r.ingredientes.length - 1}"]`);
    if (inp) { inp.focus(); inp.select(); }
  },
  quitarIngrediente: el => { const r = recetaActual(); r.ingredientes.splice(+el.dataset.i, 1); guardar(); render(); },
  subirFoto: () => document.getElementById('fichero-foto').click(),
  quitarFoto: async () => {
    if (!await confirmar('¿Quitar la foto de esta receta?', 'Podrás subir otra cuando quieras.', { txtSi: 'Quitar foto' })) return;
    const r = recetaActual(); delete r.foto; guardar(); render();
  },
  promptFoto: () => abrirModal('promptFoto'),
  copiarPrompt: async () => {
    const t = document.getElementById('texto-prompt');
    try { await navigator.clipboard.writeText(t.value); } catch (e) { t.select(); document.execCommand('copy'); }
    toast('Prompt copiado. Pégalo en la IA que prefieras.');
  },
  nuevoAlimentoDesde: el => abrirModal('alimento', { texto: el.dataset.texto, paraComida: ui.buscador?.comidaId }),
  quitarItem: el => {
    const plan = planActual();
    celdaEditable(plan, ui.dia, el.dataset.comida).items.splice(+el.dataset.i, 1); ui.recetaAbierta = null;
    tocarPlan(plan); render();
  },
  copiarDia: () => abrirModal('copiarDia'),
  marcarTodos: () => document.querySelectorAll('#modal-raiz input[name=dias]').forEach(i => { i.checked = true; }),
  vaciarDia: async () => {
    if (!await confirmar(`¿Vaciar el ${DIAS[ui.dia].toLowerCase()}?`, 'Se quitarán todos los alimentos, recetas y notas de ese día.', { txtSi: 'Vaciar día' })) return;
    const plan = planActual();
    plan.comidas.forEach(c => delete plan.celdas[`${ui.dia}|${c.id}`]);
    tocarPlan(plan); render();
  },
  gestionarComidas: () => abrirModal('comidas'),
  anadirFilaComida: () => {
    const div = document.createElement('div'); div.className = 'fila';
    div.innerHTML = `<input name="comida" data-id="" placeholder="Nombre (p. ej. Pre-entreno)"><button type="button" class="btn icono" data-action="quitarFilaComida">🗑</button>`;
    document.getElementById('lista-comidas').appendChild(div); div.querySelector('input').focus();
  },
  quitarFilaComida: el => el.closest('.fila').remove(),
  imprimir: () => window.print(),

  // cada cambio ya se guarda solo: esto lo confirma y escribe las copias sin esperar
  guardarPlan: () => {
    if (!planActual() || !guardar()) return false; // guardar() ya avisa si falla
    if (auto.timer) escribirAuto();
    if (copias.timer) escribirCopia();
    toast('Plan guardado');
    return true;
  },
  finalizarPlan: () => {
    const p = planActual();
    if (!ACCIONES.guardarPlan()) return;
    ui.reajustar = null; ui.buscador = null;
    location.hash = db.clientes.some(c => c.id === p.clienteId) ? `#/cliente/${p.clienteId}` : '#/dietas';
  },
  reajustar: () => { const k = `${planActual().id}|${ui.dia}`; ui.reajustar = ui.reajustar === k ? null : k; render(); },
  aplicarReajuste: el => {
    const p = planActual(), items = celdaEditable(p, ui.dia, el.dataset.comida).items, it = items[+el.dataset.i], v = +el.dataset.valor;
    if (!it) return;
    if (v) it[it.recetaId ? 'raciones' : 'gramos'] = v; else { items.splice(+el.dataset.i, 1); ui.recetaAbierta = null; }
    tocarPlan(p); render();
    if (!macrosPasados(macrosDia(p, ui.dia), objetivosGramos(p.objetivo)).length) toast('Listo: este día ya no se pasa de ningún macro');
  },
  nuevoAlimento: () => abrirModal('alimento'),
  buscarProducto: el => {
    const texto = el.dataset.texto || '';
    abrirModal('producto', { texto, paraComida: el.dataset.comida });
    if (texto) consultarProducto(texto);
  },
  elegirProducto: el => { const p = modal.lista[+el.dataset.i]; abrirModal('alimento', { previo: { ...p, categoria: 'Supermercado' }, paraComida: modal.paraComida }); },
  productoAMano: () => abrirModal('alimento', { texto: /^\d+$/.test(modal.texto) ? '' : modal.texto, paraComida: modal.paraComida }),
  escanearProducto: async () => {
    const m = modal;
    if (m.camara) { pintarProducto({ camara: false }); return; }
    if (!navigator.mediaDevices?.getUserMedia) { pintarProducto({ error: 'Este navegador no permite usar la cámara. Escribe el número del código.' }); return; }
    pintarProducto({ camara: true, lista: null });
    const video = document.querySelector('#modal-raiz .camara video');
    try { await Productos.escanear(video, codigo => { if (modal === m && m.camara) consultarProducto(codigo); }); }
    catch (e) {
      if (modal !== m || !m.camara) return;
      pintarProducto({ camara: false, error: e.name === 'NotAllowedError' ? 'No hay permiso para usar la cámara. Actívalo en el icono junto a la dirección (en el Mac, también en Ajustes del Sistema > Privacidad y seguridad > Cámara > Google Chrome) o escribe el número del código.'
        : e.name === 'NotFoundError' ? 'No se ha encontrado ninguna cámara. Escribe el número del código.' : 'No se ha podido usar la cámara. Puede que la esté usando otra app. Escribe el número del código.' });
    }
  },
  editarAlimento: el => abrirModal('alimento', { id: el.dataset.id }),
  borrarAlimento: async (el, ev) => {
    ev.stopPropagation();
    const a = alimentoPorId(el.dataset.id);
    const usos = db.planes.filter(p => Object.values(p.celdas).some(x => x.items.some(it => it.alimentoId === a.id || (it.ingredientes || []).some(g => g.alimentoId === a.id))));
    const enRecetas = db.recetas.filter(r => r.ingredientes.some(i => i.alimentoId === a.id));
    if (enRecetas.length) { await aviso(`No se puede eliminar «${a.nombre}»`, 'Es ingrediente de estas recetas. Quítalo de ellas primero:', enRecetas.map(r => r.nombre)); return; }
    if (usos.length) { await aviso(`No se puede eliminar «${a.nombre}»`, 'Se usa en estos planes. Quítalo de ellos primero o edita sus valores:', usos.map(p => p.nombre)); return; }
    if (!await confirmar(`¿Eliminar «${a.nombre}»?`, 'Se borrará de la base de alimentos. Esta acción no se puede deshacer.', { txtSi: 'Eliminar alimento' })) return;
    db.alimentos = db.alimentos.filter(x => x.id !== a.id); guardar(); render();
  },

  exportar: () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `copia-planificador-nutricional-${hoy()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    db.ultimaCopia = ahora(); guardar(); render(); toast('Copia de seguridad descargada');
  },
  importar: () => document.getElementById('fichero-importar').click(),

  autoReactivar: async () => {
    // primero los dos permisos (el navegador solo los pide justo después de un clic) y luego conectar
    const permiso = async o => {
      if (!o.handle || o.estado === 'activo') return false;
      try { return await o.handle.requestPermission({ mode: 'readwrite' }) === 'granted'; } catch (e) { return false; }
    };
    const okArchivo = await permiso(auto), okCopias = await permiso(copias);
    if ((auto.handle && auto.estado !== 'activo' && !okArchivo) || (copias.handle && copias.estado !== 'activo' && !okCopias)) toast('Falta el permiso del navegador. Pulsa «Reactivar» otra vez.', 'error');
    if (okArchivo && await conectarAuto()) toast('Guardado automático activado');
    if (okCopias && await conectarCopias()) toast('Copias de seguridad activadas');
  },
  copiasElegir: async () => {
    let h;
    try { h = await window.showDirectoryPicker({ id: 'copias-planificador', mode: 'readwrite' }); } catch (e) { return; } // cancelado
    copias.handle = h;
    try { await idbGuardar(h, 'carpeta'); } catch (e) { toast('No se pudo recordar la carpeta para la próxima vez', 'error'); }
    if (await conectarCopias()) toast(`Copias de seguridad activadas en «${h.name}»`);
  },
  copiaAhora: async () => {
    if (!copias.soportado) { ACCIONES.exportar(); return; }
    if (!copias.handle) await ACCIONES.copiasElegir();
    else if (copias.estado !== 'activo') await ACCIONES.autoReactivar();
    if (copias.estado !== 'activo') return;
    if (await escribirCopia(' a mano ' + horaCompacta(), true)) { render(); toast(`Copia guardada en «${copias.handle.name}» (${db.clientes.length} clientes, ${db.planes.length} planes)`); }
  },
  copiasVer: async () => {
    try { abrirModal('copiasDia', { lista: await listarCopias() }); }
    catch (e) { falloCopias(e); }
  },
  copiasRestaurar: async el => {
    const c = modal?.lista[+el.dataset.i];
    if (!c) return;
    try { const f = await c.handle.getFile(); cerrarModal(); importarFichero(f); }
    catch (e) { toast('No se pudo leer esa copia: ' + e.message, 'error'); }
  },
  copiasQuitar: async () => {
    if (!await confirmar('¿Dejar de hacer copias automáticas?', `Las copias que ya hay en «${copias.handle.name}» no se borran.`, { txtSi: 'Dejar de hacer copias' })) return;
    clearTimeout(copias.timer);
    Object.assign(copias, { handle: null, estado: 'sin', error: '', ultimo: null, timer: null });
    try { await idbBorrar('carpeta'); } catch (e) { /* */ }
    render();
  },
  autoQuitar: async () => {
    if (!await confirmar('¿Dejar de guardar en el archivo?', `«${auto.handle.name}» no se borra: solo dejará de actualizarse.`, { txtSi: 'Dejar de guardar' })) return;
    clearTimeout(auto.timer);
    Object.assign(auto, { handle: null, estado: 'sin', error: '', ultimo: null, timer: null });
    try { await idbBorrar(); } catch (e) { /* */ }
    render();
  },
};

function tocarPlan(plan) { plan.actualizado = ahora(); guardar(); }

// ============ Entradas (input/change) ============
const ENTRADAS = {
  buscarClientes: el => { ui.busquedaClientes = el.value; render(); },
  buscarDietas: el => { ui.busquedaDietas = el.value; render(); },
  objetivoDieta: el => { ui.objetivoDieta = el.value; render(); },
  kcalDieta: el => { ui.kcalDieta = el.value.replace(/[^0-9]/g, ''); render(); },
  soloFavoritas: el => { ui.soloFavoritas = el.checked; render(); },
  usarDietaCliente: el => { // al cambiar de cliente, proponer sus kcal
    const c = db.clientes.find(x => x.id === el.value), g = c && kcalRedondas(c);
    const k = el.form.querySelector('[name=kcal]');
    k.value = g || num(db.planes.find(p => p.id === modal.id).objetivo.kcal);
  },
  buscarAlimentosLista: el => { ui.busquedaAlimentos = el.value; render(); },
  categoria: el => { ui.categoria = el.value; render(); },
  planCampo: el => { const p = planActual(); p[el.dataset.campo] = el.value; tocarPlan(p); if (el.dataset.campo === 'nombre') document.querySelector('h1').textContent = el.value; },
  planObjetivo: el => { const p = planActual(); p.objetivo[el.dataset.campo] = el.value; tocarPlan(p); render(); },
  buscarAlimento: el => { ui.buscador = { comidaId: el.dataset.comida, texto: el.value }; ui.selBuscador = 0; render(); },
  gramos: el => { const p = planActual(); const it = celdaEditable(p, ui.dia, el.dataset.comida).items[+el.dataset.i]; it[it.recetaId ? 'raciones' : 'gramos'] = el.value; tocarPlan(p); render(); },
  buscarRecetasLista: el => { ui.busquedaRecetas = el.value; render(); },
  categoriaReceta: el => { ui.categoriaReceta = el.value; render(); },
  recetaCampo: el => {
    const r = recetaActual(), campo = el.dataset.campo;
    r[campo] = el.value; guardar();
    if (campo === 'nombre') { const h = document.querySelector('main h1'); if (h) h.textContent = '📖 ' + el.value; }
    if (campo === 'raciones') render();
  },
  ingGramos: el => { const r = recetaActual(); r.ingredientes[+el.dataset.i].gramos = el.value; guardar(); render(); },
  ingPlan: el => {
    const p = planActual(), it = celdaEditable(p, ui.dia, el.dataset.comida).items[+el.dataset.i], j = +el.dataset.j;
    ingredientesItem(it);
    const f = factorItem(it);
    if (f > 0 && f !== 1) { it.ingredientes.forEach(ing => { ing.gramos = Math.round(num(ing.gramos) * f * 10) / 10; }); it.racionesBase = num(it.raciones); } // pasar a gramos reales
    if (!(f > 0)) return;
    it.ingredientes[j].gramos = num(el.value);
    ui.txtIng = { k: `${el.dataset.comida}-${el.dataset.i}-${j}`, v: el.value }; // conservar lo que se escribe (p. ej. «12,»)
    tocarPlan(p); render();
  },
  nota: el => { const p = planActual(); celdaEditable(p, ui.dia, el.dataset.comida).nota = el.value; tocarPlan(p); },
  deficitPerdida: el => {
    const n = parseInt(el.value, 10);
    if (!Number.isFinite(n) || n < 0) return;
    db.deficitPerdida = Math.min(n, 2000); guardar();
  },
  avisoRenovacion: el => {
    const n = parseInt(el.value, 10);
    if (!Number.isFinite(n) || n < 0) return;
    db.avisoRenovacion = Math.min(n, 120); guardar(); renderAvisoRenovaciones(ruta()[0]);
  },
  impOpcion: el => { ui.imp[el.dataset.campo] = el.type === 'checkbox' ? el.checked : el.value; render(); },
};

// ============ Formularios ============
const FORMULARIOS = {
  cerrarSinMas: () => cerrarModal(),
  guardarCliente: fd => {
    const datos = Object.fromEntries(fd);
    datos.altura = numONull(datos.altura);
    datos.deficit = numONull(datos.deficit);
    const peso = numONull(datos.pesoActual); delete datos.pesoActual;
    datos.servicioInicio = datos.servicio ? (datos.servicioInicio || hoy()) : '';
    if (modal.id) {
      const c = db.clientes.find(x => x.id === modal.id);
      Object.assign(c, datos);
      if (peso && peso !== ultimoPeso(c)) { // nuevo peso: se registra como medición de hoy
        const deHoy = c.mediciones.find(m => m.fecha === hoy());
        if (deHoy) deHoy.peso = peso; else c.mediciones.push({ id: uid(), fecha: hoy(), peso });
      }
      toast('Ficha actualizada');
    } else {
      const c = { id: uid(), creado: ahora(), mediciones: [], renovaciones: [], ...datos };
      if (peso) c.mediciones.push({ id: uid(), fecha: hoy(), peso });
      db.clientes.push(c);
      guardar(); cerrarModal(); location.hash = `#/cliente/${c.id}`; toast('Cliente creado');
      return;
    }
    guardar(); cerrarModal(); render();
  },
  guardarRenovacion: fd => {
    const d = Object.fromEntries(fd);
    const c = db.clientes.find(x => x.id === modal.id);
    const ant = servicio(c);
    if (ant) (c.renovaciones ||= []).push({ id: uid(), servicio: c.servicio, desde: ant.inicio, hasta: ant.fin, baja: c.servicioBaja || null });
    c.servicio = d.servicio; c.servicioInicio = d.desde || hoy(); delete c.servicioBaja;
    guardar(); cerrarModal(); render();
    toast(`${ant ? 'Servicio renovado' : 'Servicio guardado'} hasta el ${fFecha(servicio(c).fin)}`);
  },
  guardarMedicion: fd => {
    const d = Object.fromEntries(fd);
    const c = db.clientes.find(x => x.id === modal.clienteId);
    const m = { id: modal.medId || uid(), fecha: d.fecha, notas: d.notas };
    ['peso', 'grasa', 'musculo', 'cintura', 'cadera'].forEach(k => { m[k] = numONull(d[k]); });
    if (modal.medId) c.mediciones = c.mediciones.map(x => x.id === m.id ? m : x); else c.mediciones.push(m);
    guardar(); cerrarModal(); render();
  },
  buscarProducto: fd => consultarProducto(fd.get('q')),
  guardarAlimento: fd => {
    const d = Object.fromEntries(fd);
    const a = { nombre: d.nombre.trim(), categoria: d.categoria.trim() };
    ['kcal', 'prot', 'hc', 'grasa', 'fibra'].forEach(k => { a[k] = num(d[k]); });
    if (modal.id) {
      const v = alimentoPorId(modal.id);
      if (['kcal', 'prot', 'hc', 'grasa', 'fibra'].some(k => num(v[k]) !== a[k])) a.fuente = FUENTE_PROPIA;
      Object.assign(v, a);
    } else {
      a.id = uid();
      const p = modal.previo;
      if (p) {
        a.codigo = p.codigo;
        const igual = ['kcal', 'prot', 'hc', 'grasa', 'fibra'].every(k => num(p[k]) === a[k]);
        a.fuente = `Open Food Facts · ${p.codigo}${igual ? '' : ' (corregido a mano)'}`;
      }
      db.alimentos.push(a);
      ponerAlimento(modal.paraComida, a.id);
    }
    guardar(); cerrarModal(); render(); toast('Alimento guardado');
  },
  copiarDia: fd => {
    const plan = planActual();
    const destinos = fd.getAll('dias').map(Number);
    if (!destinos.length) { toast('Selecciona al menos un día', 'error'); return; }
    destinos.forEach(d => plan.comidas.forEach(c => {
      const origen = plan.celdas[`${ui.dia}|${c.id}`];
      if (origen) plan.celdas[`${d}|${c.id}`] = JSON.parse(JSON.stringify(origen));
      else delete plan.celdas[`${d}|${c.id}`];
    }));
    tocarPlan(plan); cerrarModal(); render(); toast(`Copiado a ${destinos.length} día(s)`);
  },
  guardarComidas: async (fd, form) => {
    const plan = planActual();
    const nuevas = [...form.querySelectorAll('input[name=comida]')]
      .filter(i => i.value.trim())
      .map(i => ({ id: i.dataset.id || uid(), nombre: i.value.trim() }));
    if (!nuevas.length) { toast('Debe haber al menos una comida', 'error'); return; }
    const quitadas = plan.comidas.filter(c => !nuevas.some(n => n.id === c.id));
    const conContenido = quitadas.filter(c => DIAS.some((_, d) => celda(plan, d, c.id).items.length));
    if (conContenido.length && !await confirmar('¿Quitar comidas con contenido?', 'Se borrarán los alimentos de estas comidas en todos los días del plan:', { lista: conContenido.map(c => c.nombre), txtSi: 'Quitar y guardar' })) return;
    quitadas.forEach(c => DIAS.forEach((_, d) => delete plan.celdas[`${d}|${c.id}`]));
    plan.comidas = nuevas; tocarPlan(plan); cerrarModal(); render();
  },
  duplicarPlan: fd => {
    const orig = db.planes.find(x => x.id === modal.id);
    const copia = JSON.parse(JSON.stringify(orig));
    Object.assign(copia, { id: uid(), nombre: fd.get('nombre'), clienteId: fd.get('clienteId'), fechaInicio: hoy(), creado: ahora(), actualizado: ahora() });
    db.planes.push(copia); guardar(); cerrarModal(); ui.dia = 0;
    location.hash = `#/plan/${copia.id}`; toast('Plan duplicado');
  },
  usarDieta: fd => {
    const orig = db.planes.find(x => x.id === modal.id);
    const copia = JSON.parse(JSON.stringify(orig));
    Object.assign(copia, { id: uid(), nombre: fd.get('nombre'), clienteId: fd.get('clienteId'), fechaInicio: hoy(), creado: ahora(), actualizado: ahora(), favorita: false });
    delete copia.clienteOrigen; delete copia.objetivoOrigen;
    const kAntes = num(orig.objetivo.kcal), kNueva = Math.round(num(fd.get('kcal')));
    escalarPlan(copia, kNueva);
    db.planes.push(copia); guardar(); cerrarModal(); ui.dia = 0;
    location.hash = `#/plan/${copia.id}`;
    toast(kNueva && kNueva !== kAntes ? `Dieta creada y ajustada de ${fmt(kAntes)} a ${fmt(kNueva)} kcal` : 'Dieta creada desde la plantilla');
  },
  guardarProfesional: fd => { Object.assign(db.profesional, Object.fromEntries(fd)); guardar(); toast('Datos guardados'); },
};

// ============ Delegación de eventos ============
document.addEventListener('click', ev => {
  if (ev.target.closest('[data-stop]')) { ev.stopPropagation(); return; }
  const el = ev.target.closest('[data-action]');
  if (el && ACCIONES[el.dataset.action]) ACCIONES[el.dataset.action](el, ev);
  // cerrar el desplegable del buscador al hacer clic fuera
  if (ui.buscador && !ev.target.closest('.buscador') && ['plan', 'receta'].includes(ruta()[0])) { ui.buscador = null; render(); }
});
document.addEventListener('input', ev => {
  const el = ev.target.closest('[data-input]');
  if (el && el.type !== 'checkbox' && el.tagName !== 'SELECT' && ENTRADAS[el.dataset.input]) ENTRADAS[el.dataset.input](el, ev);
});
document.addEventListener('change', ev => {
  const el = ev.target.closest('[data-input]');
  if (el && (el.type === 'checkbox' || el.tagName === 'SELECT' || el.type === 'date') && ENTRADAS[el.dataset.input]) ENTRADAS[el.dataset.input](el, ev);
  if (ev.target.id === 'fichero-importar') importarFichero(ev.target.files[0]);
  if (ev.target.id === 'fichero-foto' && ev.target.files[0]) asignarFoto(ev.target.files[0]);
});
document.addEventListener('submit', ev => {
  const f = ev.target.closest('form[data-submit]');
  if (!f) return;
  ev.preventDefault();
  FORMULARIOS[f.dataset.submit](new FormData(f), f);
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && modal) { cerrarModal(); return; }
  const el = ev.target;
  if (el.dataset?.input === 'buscarAlimento' && ui.buscador) {
    const n = document.querySelectorAll('.resultados [data-sel]').length;
    if (ev.key === 'ArrowDown') { ev.preventDefault(); ui.selBuscador = Math.min(ui.selBuscador + 1, n - 1); render(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); ui.selBuscador = Math.max(ui.selBuscador - 1, 0); render(); }
    else if (ev.key === 'Enter') { ev.preventDefault(); const r = document.querySelector('.resultados .resultado.sel') || document.querySelector('.resultados .resultado'); if (r) r.click(); }
    else if (ev.key === 'Escape') { ui.buscador = null; render(); }
  }
  if (el.dataset?.input === 'ingGramos' && ev.key === 'Enter') { const b = document.querySelector('[data-key="b-receta"]'); if (b) b.focus(); }
  if (el.dataset?.input === 'gramos' && ev.key === 'Enter') { // Enter en cantidad → volver al buscador de esa comida
    const b = document.querySelector(`[data-key="b-${el.dataset.comida}"]`); if (b) b.focus();
  }
});

// ============ Fotos de recetas ============
function promptReceta(r) {
  const principales = [...r.ingredientes]
    .sort((a, b) => num(b.gramos) - num(a.gramos))
    .map(i => alimentoPorId(i.alimentoId)?.nombre.replace(/\s*\(.*?\)/g, '').toLowerCase())
    .filter(n => n && !/aceite|sal\b|ajo/.test(n))
    .slice(0, 6);
  return `Fotografía gastronómica realista de "${r.nombre}", un plato casero y saludable de cocina española${principales.length ? `, preparado con ${principales.join(', ')}` : ''}. Una ración servida en un plato blanco sobre una mesa de madera clara, luz natural suave, vista ligeramente cenital, colores apetecibles, estilo revista de nutrición. Sin texto, sin logotipos ni marcas de agua. Formato horizontal 4:3.`;
}

// Recorta a 4:3, reduce a 560x420 y comprime en JPEG para que ocupe poco (≈30-60 KB)
function procesarImagen(file) {
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const W = 560, H = 420, ratio = W / H;
      let sw = img.naturalWidth, sh = img.naturalHeight, sx = 0, sy = 0;
      if (sw / sh > ratio) { sx = (sw - sh * ratio) / 2; sw = sh * ratio; } else { sy = (sh - sw / ratio) / 2; sh = sw / ratio; }
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', 0.75));
    };
    img.onerror = () => { URL.revokeObjectURL(url); mal(new Error('No se pudo leer la imagen.')); };
    img.src = url;
  });
}

async function asignarFoto(file) {
  const r = recetaActual();
  if (!r) return;
  if (!file.type.startsWith('image/')) { toast('Eso no es una imagen', 'error'); return; }
  try {
    const anterior = r.foto;
    r.foto = await procesarImagen(file);
    if (!guardar()) { r.foto = anterior; guardar(); render(); return; }
    cerrarModal(); render(); toast('Foto guardada');
  } catch (e) { toast(e.message, 'error'); }
}

const miniatura = r => r.foto ? `<img class="miniatura" src="${r.foto}" alt="">` : '<span class="miniatura vacia">🍽️</span>';

function barraEspacio() {
  const usado = (localStorage.getItem(CLAVE) || '').length * 2 / 1048576; // UTF-16 → MB aprox.
  const limite = 5, pct = Math.min(usado / limite * 100, 100);
  const nFotos = db.recetas.filter(r => r.foto).length;
  return `<div style="margin:.4rem 0 1rem;max-width:480px">
    <div class="peq suave">Espacio usado en el navegador: <b>${fmt(usado, 1)} MB</b> de ~${limite} MB (${nFotos} fotos de recetas)</div>
    <div class="barra-prog"><div class="${pct > 85 ? 'alto' : ''}" style="width:${pct}%"></div></div>
  </div>`;
}

document.addEventListener('paste', ev => {
  if (ruta()[0] !== 'receta') return;
  const f = [...(ev.clipboardData?.files || [])].find(x => x.type.startsWith('image/'));
  if (f) { ev.preventDefault(); asignarFoto(f); }
});
document.addEventListener('dragover', ev => { if (ev.target.closest?.('[data-zona-foto]')) { ev.preventDefault(); ev.target.closest('[data-zona-foto]').classList.add('soltar'); } });
document.addEventListener('dragleave', ev => { ev.target.closest?.('[data-zona-foto]')?.classList.remove('soltar'); });
document.addEventListener('drop', ev => {
  const z = ev.target.closest?.('[data-zona-foto]');
  if (!z) return;
  ev.preventDefault(); z.classList.remove('soltar');
  const f = [...ev.dataTransfer.files].find(x => x.type.startsWith('image/'));
  if (f) asignarFoto(f);
});

function importarFichero(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = async () => {
    try {
      const d = JSON.parse(r.result);
      if (!d || !Array.isArray(d.clientes) || !Array.isArray(d.alimentos)) throw new Error('El fichero no parece una copia de esta app.');
      if (!await confirmar('¿Restaurar esta copia de seguridad?', `La copia contiene ${d.clientes.length} clientes, ${(d.planes || []).length} planes, ${(d.recetas || []).length} recetas y ${d.alimentos.length} alimentos.\n\nSe REEMPLAZARÁN todos los datos actuales de la app.`, { txtSi: 'Restaurar copia' })) { document.getElementById('fichero-importar').value = ''; return; }
      await copiaAntesDeRestaurar();
      db = normalizarDatos(d); guardar(); toast('Datos restaurados'); location.hash = '#/clientes'; render();
    } catch (e) { toast('No se pudo importar: ' + e.message, 'error'); }
  };
  r.readAsText(file);
}

// ============ Guardado automático en un archivo del ordenador ============
// Sistema anterior a la carpeta de copias: ya no se ofrece, pero sigue funcionando para quien lo tenga activado.
// Chrome y Edge dejan escribir en un archivo elegido por el usuario (File System Access API).
// El acceso al archivo se recuerda en IndexedDB para las siguientes visitas.
const auto = { soportado: 'showSaveFilePicker' in window, handle: null, estado: 'sin', error: '', ultimo: null, timer: null };

function idb(modo, fn) {
  return new Promise((ok, mal) => {
    const req = indexedDB.open('planificador-archivo', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('h');
    req.onerror = () => mal(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction('h', modo), r = fn(tx.objectStore('h'));
      tx.oncomplete = () => { req.result.close(); ok(r.result); };
      tx.onerror = () => mal(tx.error);
    };
  });
}
const idbLeer = (clave = 'archivo') => idb('readonly', s => s.get(clave));
const idbGuardar = (h, clave = 'archivo') => idb('readwrite', s => s.put(h, clave));
const idbBorrar = (clave = 'archivo') => idb('readwrite', s => s.delete(clave));

async function iniciarAuto() {
  if (!auto.soportado) return;
  try { auto.handle = await idbLeer(); } catch (e) { return; }
  if (!auto.handle) return;
  auto.estado = 'pausa';
  try { if (await auto.handle.queryPermission({ mode: 'readwrite' }) === 'granted') await conectarAuto(); } catch (e) { /* */ }
  render();
}

// Antes de escribir, mira qué tiene el archivo: nunca se machacan datos buenos con unos vacíos o más antiguos.
async function conectarAuto() {
  let d = null;
  try { const txt = await (await auto.handle.getFile()).text(); if (txt.trim()) d = JSON.parse(txt); }
  catch (e) {
    auto.estado = 'error';
    auto.error = e instanceof SyntaxError ? `«${auto.handle.name}» no es un archivo de datos de la app.` : `No se encuentra el archivo «${auto.handle.name}» (¿se ha movido o borrado?).`;
    render(); return false;
  }
  if (d && (!Array.isArray(d.clientes) || !Array.isArray(d.alimentos))) {
    auto.estado = 'error'; auto.error = `«${auto.handle.name}» no es un archivo de datos de la app.`; render(); return false;
  }
  if (d && ((d.guardadoEn || '') > (db.guardadoEn || '') || (d.clientes.length && !db.clientes.length))) {
    const cuando = d.guardadoEn ? new Date(d.guardadoEn).toLocaleString('es-ES') : 'fecha desconocida';
    const si = await confirmar('El archivo tiene otros datos',
      `«${auto.handle.name}» tiene ${d.clientes.length} clientes y ${(d.planes || []).length} planes (guardado: ${cuando}).\nEn la app ahora hay ${db.clientes.length} clientes y ${db.planes.length} planes.\n\n¿Cargar los datos del archivo? Se reemplazarán los de la app.`,
      { txtSi: 'Cargar datos del archivo' });
    if (!si) {
      auto.estado = 'error';
      auto.error = `No se ha guardado nada en «${auto.handle.name}» para no borrar sus datos.`;
      render(); return false;
    }
    db = normalizarDatos(d); guardar(false); toast('Datos cargados desde el archivo');
  }
  auto.estado = 'activo'; auto.error = '';
  await escribirAuto();
  render();
  return true;
}

function programarAuto() {
  if (auto.estado !== 'activo') return;
  clearTimeout(auto.timer);
  auto.timer = setTimeout(escribirAuto, 500);
}

async function escribirAuto() {
  clearTimeout(auto.timer); auto.timer = null;
  if (auto.estado !== 'activo') return;
  try {
    const w = await auto.handle.createWritable();
    await w.write(JSON.stringify(db));
    await w.close();
    auto.ultimo = ahora();
  } catch (e) {
    const permiso = e.name === 'NotAllowedError' || e.name === 'SecurityError';
    auto.estado = permiso ? 'pausa' : 'error';
    auto.error = permiso ? '' : `No se pudo guardar en «${auto.handle.name}»: ${e.message}`;
    render();
  }
}

// ============ Copias por día en una carpeta ============
// Un archivo por día de trabajo (se conservan los últimos): permite volver atrás si se borra algo por error,
// cosa que el archivo único no permite porque también se actualiza.
const copias = { soportado: 'showDirectoryPicker' in window, handle: null, estado: 'sin', error: '', ultimo: null, timer: null };
const MAX_COPIAS = 30;
const RE_COPIA = /^planificador-(\d{4}-\d{2}-\d{2})(?: (antes de restaurar|a mano) \d{6})?\.json$/;
const horaCompacta = () => new Date().toTimeString().slice(0, 8).replace(/:/g, '');

async function iniciarCopias() {
  if (!copias.soportado) return;
  try { copias.handle = await idbLeer('carpeta'); } catch (e) { return; }
  if (!copias.handle) return;
  copias.estado = 'pausa';
  try { if (await copias.handle.queryPermission({ mode: 'readwrite' }) === 'granted') await conectarCopias(); } catch (e) { /* */ }
  render();
}

async function conectarCopias() {
  copias.estado = 'activo'; copias.error = '';
  try {
    const lista = await listarCopias(), ultima = lista.find(c => !c.previa);
    // si la carpeta tiene datos más nuevos, o la app está vacía, ofrecer cargarlos antes de escribir nada
    if (ultima) {
      let d = null;
      try { d = JSON.parse(await (await ultima.handle.getFile()).text()); } catch (e) { if (!(e instanceof SyntaxError)) throw e; }
      if (d && Array.isArray(d.clientes) && Array.isArray(d.alimentos) && ((d.guardadoEn || '') > (db.guardadoEn || '') && (d.clientes.length || d.planes?.length) || (d.clientes.length && !db.clientes.length))) {
        const si = await confirmar('La carpeta tiene otros datos',
          `La última copia (${ultima.titulo}, ${ultima.hora}) tiene ${d.clientes.length} clientes y ${(d.planes || []).length} planes.\nEn la app ahora hay ${db.clientes.length} clientes y ${db.planes.length} planes.\n\n¿Cargar los datos de la copia? Se reemplazarán los de la app.`,
          { txtSi: 'Cargar la copia' });
        if (!si) {
          copias.estado = 'error'; copias.error = `No se está guardando en «${copias.handle.name}» para no pisar los datos que ya tiene.`;
          render(); return false;
        }
        db = normalizarDatos(d); guardar(false); toast('Datos cargados desde la copia');
      }
    }
    if (!lista.some(c => c.dia === hoy() && !c.tipo)) await escribirCopia();
  } catch (e) { falloCopias(e); }
  render();
  return copias.estado === 'activo';
}

function falloCopias(e) {
  const permiso = e.name === 'NotAllowedError' || e.name === 'SecurityError';
  copias.estado = permiso ? 'pausa' : 'error';
  copias.error = permiso ? '' : e.name === 'NotFoundError' ? `No se encuentra la carpeta de copias «${copias.handle.name}» (¿se ha movido o borrado?).` : `No se pudo guardar la copia del día: ${e.message}`;
  render();
}

function programarCopia() {
  if (copias.estado !== 'activo') return;
  clearTimeout(copias.timer);
  copias.timer = setTimeout(() => escribirCopia(), 2000);
}

// Con la app vacía no se copia nada: una pérdida de datos nunca debe ocupar el sitio de una copia buena.
async function escribirCopia(sufijo = '', forzar = false) {
  if (!sufijo) { clearTimeout(copias.timer); copias.timer = null; }
  if (copias.estado !== 'activo' || (!forzar && !db.clientes.length && !db.planes.length)) return false;
  try {
    const h = await copias.handle.getFileHandle(`planificador-${hoy()}${sufijo}.json`, { create: true });
    const w = await h.createWritable();
    await w.write(JSON.stringify(db));
    await w.close();
    copias.ultimo = ahora();
    const lista = await listarCopias(), de = t => lista.filter(c => c.tipo === t);
    for (const c of [...de('').slice(MAX_COPIAS), ...de('a mano').slice(20), ...de('antes de restaurar').slice(10)]) await copias.handle.removeEntry(c.handle.name);
    return true;
  } catch (e) { falloCopias(e); return false; }
}
// con la hora, para que restaurar varias veces el mismo día no pise el estado original
const copiaAntesDeRestaurar = () => escribirCopia(' antes de restaurar ' + horaCompacta());

async function listarCopias() { // de la más reciente a la más antigua
  const lista = [];
  for await (const h of copias.handle.values()) {
    const m = h.kind === 'file' && h.name.match(RE_COPIA);
    if (!m) continue;
    const f = await h.getFile();
    if (!f.size) continue;
    lista.push({
      handle: h, dia: m[1], tipo: m[2] || '', previa: m[2] === 'antes de restaurar', cambio: f.lastModified, bytes: f.size, hora: new Date(f.lastModified).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }),
      titulo: new Date(m[1] + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    });
  }
  return lista.sort((a, b) => b.dia.localeCompare(a.dia) || b.cambio - a.cambio);
}

// Único apartado de copias en Ajustes
function tarjetaProteccion() {
  const activo = copias.estado === 'activo', parado = copias.handle ? !activo : auto.handle && auto.estado !== 'activo';
  const [cls, txt] = parado ? ['aviso', 'Revisar'] : activo ? ['', 'Protegidos'] : auto.estado === 'activo' ? ['pronto', 'Protección parcial'] : ['aviso', 'Sin proteger'];
  const explica = parado ? 'Las copias están paradas: los cambios de ahora solo están en este navegador. Pulsa «Reactivar» y elige «Permitir en todas las visitas».'
    : activo ? `Todo se guarda solo en la carpeta <b>${esc(copias.handle.name)}</b>, con una copia por cada día de trabajo (las ${MAX_COPIAS} últimas).${copias.ultimo ? ` Última copia: hoy a las ${new Date(copias.ultimo).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}.` : ''}`
    : !copias.soportado ? 'Este navegador no permite las copias automáticas. Abre la app con <b>Google Chrome</b> o <b>Microsoft Edge</b>, o descarga una copia de vez en cuando.'
    : `${auto.estado === 'activo' ? `Los cambios se guardan en el archivo <b>${esc(auto.handle.name)}</b>, pero no hay copias de días anteriores.` : 'Los datos solo están en este navegador y se perderían si se borra.'} Elige una carpeta una sola vez y todo se guardará solo. Mejor una carpeta nueva dentro de <b>Google Drive</b>.`;
  return `<div class="tarjeta">
    <h2>🛡️ Copias de seguridad <span class="etiqueta ${cls}">${txt}</span></h2>
    <p>${explica}</p>
    ${[copias.error, !activo && auto.error].filter(Boolean).map(e => `<p style="color:var(--rojo)">⚠️ ${esc(e)}</p>`).join('')}
    <div class="acciones" style="display:flex;gap:.5rem;flex-wrap:wrap">
      ${parado ? '<button class="btn primario" data-action="autoReactivar">▶️ Reactivar</button>' : ''}
      ${!copias.handle && copias.soportado ? '<button class="btn primario" data-action="copiasElegir">📁 Elegir carpeta…</button>' : ''}
      ${activo || !copias.soportado ? '<button class="btn primario" data-action="copiaAhora">💾 Guardar copia ahora</button>' : ''}
      ${activo ? '<button class="btn" data-action="copiasVer">🕑 Ver y restaurar copias…</button>' : ''}
    </div>
    <details class="mas-copias"><summary>Más opciones</summary>
      <div class="acciones" style="display:flex;gap:.5rem;flex-wrap:wrap">
        <button class="btn" data-action="exportar">⬇️ Descargar una copia</button>
        <button class="btn" data-action="importar">⬆️ Restaurar desde un archivo…</button>
        <input type="file" id="fichero-importar" accept=".json,application/json" hidden>
        ${copias.handle ? '<button class="btn" data-action="copiasElegir">📁 Cambiar de carpeta…</button><button class="btn" data-action="copiasQuitar">Dejar de hacer copias</button>' : ''}
      </div>
      ${auto.handle ? `<p class="suave">${auto.estado === 'activo' ? 'También se guarda' : 'Antes se guardaba'} en el archivo <b>${esc(auto.handle.name)}</b> (sistema anterior).${activo ? ' Con la carpeta ya no hace falta.' : ''} <button class="btn peq" data-action="autoQuitar">Dejar de usar el archivo</button></p>` : ''}
      <p class="suave">${db.clientes.length} clientes · ${db.planes.length} planes · ${db.alimentos.length} alimentos</p>
      ${barraEspacio()}
    </details>
  </div>`;
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  if (auto.timer) escribirAuto();
  if (copias.timer) escribirCopia();
});

render();
iniciarAuto().then(iniciarCopias); // en orden: si se cargan los datos del archivo, la copia del día ya los incluye

// App instalable: solo funciona servida por http(s) (no al abrir index.html con doble clic)
if (location.protocol.startsWith('http')) {
  const m = document.createElement('link'); m.rel = 'manifest'; m.href = 'manifest.webmanifest';
  document.head.appendChild(m);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('Service worker:', e));
}

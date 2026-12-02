/* ============================================================
   Bolsillo · views/dashboard.js  (vista HOY, funcional)
   Lee db → corre calcularEstado → pinta el semáforo del mes.
   El anillo se llena según el RITMO (no el bruto): gastar 90% el
   día 28 va bien; 80% el día 10 es alerta. Marca de "avance" para
   ver si vas por delante o por detrás del calendario.
   Anima solo el llenado (stroke-dashoffset) y ancho de barras;
   honra prefers-reduced-motion. Sin config → estado vacío + CTA.
   ============================================================ */

import { getAll, getConfig } from '../db.js';
import { calcularEstado, resumenNegocios, historialAhorro, gastoCategoriasComparado } from '../budget.js';
import { mesesConDatos, etiquetaMes, finDeMes, mesVecino, mesPorDefecto } from '../meses.js';
import { formatCOP } from '../money.js';
import { fijosDelMes } from '../fijos-mes.js';
import { topesPorCategoria } from '../topes.js';
import { metricaHoy, gastoUltimosDias } from '../hoy-calculos.js';
import { hoyISO } from '../fechas.js';
import { categoriaPorId } from '../categories.js';
import { abrirSueldo } from './sueldo-sheet.js';
import { segHTML, colocarThumb, marcarActiva } from '../segmented.js';

const R = 42;
const CIRC = 2 * Math.PI * R; // circunferencia del aro
const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const ICON_WALLET =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5A2.5 2.5 0 0 1 5.5 6H18a2 2 0 0 1 2 2v1"/><path d="M3 8.5V17a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-2"/><path d="M21 11h-4a2 2 0 0 0 0 4h4a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1Z"/></svg>';
const ICON_DOWN =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="m6 13 6 6 6-6"/></svg>';
const ICON_UP =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="m6 11 6-6 6 6"/></svg>';
const ICON_PIN =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21v-4l7-7"/><path d="m14 4 6 6-4 1-3 3-3-3 3-3 1-4Z"/></svg>';

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, (m) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]
  ));
}

/* $ + espacio fino + cifra: así se lee en toda la vista ("$ 2.095.000"). */
function cop(n) {
  return formatCOP(n).replace('$', '$\u2009');
}

function pct(frac) {
  if (frac == null || !Number.isFinite(frac)) return '—';
  return Math.round(frac * 100) + '%';
}

/** Atenúa el símbolo $ para la jerarquía tipo fintech: el "$" va pequeño, en
 *  tinta-2 y arriba (.cifra__cur), con un espacio fino antes de la cifra, que
 *  manda. El signo (− U+2212) va ANTES del $ y no se atenúa. "—" pasa igual. */
function conDivisa(str) {
  const s = String(str == null ? '' : str);
  const m = s.match(/^([−+-]?)\s*\$(.*)$/);
  if (m) {
    const signo = m[1] ? `<span class="cifra__sig">${m[1] === '-' ? '−' : m[1]}</span>` : '';
    return `${signo}<span class="cifra__cur">$</span>\u2009${esc(m[2])}`;
  }
  return esc(s);
}

/* ---- Saludo + card de balance + tabs ---- */
/* Iconos de las pestañas. Misma receta que el resto de la app: 24x24, trazo de
   1.6 y currentColor, para que se enciendan con el texto de su opción.
   Resumen = las losas del panel; Análisis = las barras de la comparativa. */
const ICON_TAB_PANEL =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>';
const ICON_TAB_BARRAS =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20.5h17"/><path d="M7 20.5v-5.5"/><path d="M12 20.5V9"/><path d="M17 20.5v-8"/></svg>';

const TABS = [
  ['dashboard', 'Resumen', ICON_TAB_PANEL],
  ['analytics', 'Análisis', ICON_TAB_BARRAS],
];

const ICON_ARROW_UR =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>';
const ICON_CHEV_IZQ =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>';
const ICON_CHEV_DER =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg>';
const ICON_SEARCH =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>';

/* Sobre la aurora el delta va neutro (tinta): el signo ya dice si entró o salió
   plata, y el verde/rojo del semáforo no se lee sobre el lila. */
function deltaClaseHoy(m) {
  if (!m || (!m.gasto && !m.ingreso)) return 'bcard__delta--flat';
  return m.neto >= 0 ? 'bcard__delta--up' : 'bcard__delta--down';
}
function deltaInnerHoy(m) {
  if (!m || !m.n) return 'Sin movimientos hoy';
  const signo = m.neto >= 0 ? '+' : '−';
  const cuenta = `${m.n} movimiento${m.n !== 1 ? 's' : ''}`;
  const monto = formatCOP(Math.abs(m.neto)).replace('$', '$\u2009');
  return `<b class="num">${signo}${esc(monto)}</b> hoy en ${cuenta}`;
}

/** Iniciales para el avatar: "Ana Pérez" → "AP". Vacío → ''. */
function iniciales(nombre) {
  const partes = String(nombre || '').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '';
  const a = partes[0][0] || '';
  const b = partes.length > 1 ? partes[partes.length - 1][0] : '';
  return (a + b).toUpperCase();
}
let tabActivo = 'dashboard';

/* Último saldo pintado en "Tu dinero". Vive a nivel de módulo (no en el DOM)
   para sobrevivir al re-render de la vista al guardar un movimiento: así podemos
   animar el rodillo DESDE el valor anterior HASTA el nuevo (tipo cuentakilómetros
   de casino) en vez de saltar seco. null = aún no hay saldo (sin sueldo). */
let saldoMostrado = null;

/* Rueda el número de "Tu dinero" de `desde` a `hasta` (~0.8s, ease-out), pintando
   cada frame formateado. Anima SOLO texto + un transform/tint sutil vía clase (se
   honra prefers-reduced-motion en el llamador). El tinte marca la dirección
   (rojo baja / verde sube) y se desvanece al soltar la clase. */
function animarSaldo(el, desde, hasta, dur = 820) {
  const baja = hasta < desde;
  el.classList.add('is-rolling', baja ? 'is-rolling--down' : 'is-rolling--up');
  let t0 = null;
  const paso = (now) => {
    if (t0 == null) t0 = now;
    const t = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - t, 3);           // ease-out cúbico
    const val = Math.round(desde + (hasta - desde) * e);
    el.innerHTML = conDivisa(formatCOP(val));
    if (t < 1) { requestAnimationFrame(paso); return; }
    el.innerHTML = conDivisa(formatCOP(hasta));  // asegura el valor exacto final
    el.classList.remove('is-rolling', 'is-rolling--down', 'is-rolling--up');
  };
  requestAnimationFrame(paso);
}

const ICON_BELL =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8.5a6 6 0 0 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 14.5 18 8.5"></path><path d="M13.7 20a2 2 0 0 1-3.4 0"></path></svg>';
/* El orbe del asesor es el símbolo de la marca (anillo + centro), no el
   gradiente firma: el multicolor queda solo para la esfera del FAB. Los colores
   salen de CSS (.orbe__aro / .orbe__centro) → cero hex y cero estilo inline. */
const ICON_ORB =
  '<svg class="orbe" viewBox="212 212 600 600" aria-hidden="true"><g transform="rotate(-28 512 512)" fill="none" stroke-width="96" stroke-linecap="round" class="orbe__aro"><path d="M295.9 417.3A230 230 0 0 1 728.1 417.3"/><path d="M728.1 606.7A230 230 0 0 1 295.9 606.7"/></g><circle class="orbe__centro" cx="512" cy="512" r="62"/></svg>';

/* "Hola, Ana." en peso 500 y "Así va tu octubre" debajo en 300. Sin nombre
   configurado queda "Hola.": una coma sin nada detrás se lee como un bug. Lo
   usan el render inicial y el repintado en caliente cuando llega el nombre del
   onboarding, así que el formato vive en un solo sitio. */
function saludoHTML(nombre, hoy = new Date()) {
  const nom = String(nombre || '').trim();
  const mes = hoy.toLocaleDateString('es-CO', { month: 'long' });
  return `<b class="hoy-greet__hola">${esc(nom ? `Hola, ${nom}.` : 'Hola.')}</b>`
    + `<span class="hoy-greet__mes">Así va tu ${esc(mes)}</span>`;
}

function greetHTML(nombre) {
  return `
    <header class="hoy-greet">
      <div class="hoy-greet__txt">
        <p class="hoy-greet__name" id="hoy-name">${saludoHTML(nombre)}</p>
      </div>
      <div class="hoy-greet__actions">
        <button type="button" class="icon-btn hoy-greet__orb" id="hoy-asesor" aria-label="Tu conciencia financiera">
          ${ICON_ORB}
        </button>
        <button type="button" class="icon-btn icon-btn--notif" id="hoy-search" aria-label="Buscar movimientos">
          ${ICON_SEARCH}
        </button>
        <button type="button" class="icon-btn icon-btn--notif hoy-greet__bell" id="hoy-bell" aria-label="Notificaciones">
          ${ICON_BELL}<span class="notif-badge" hidden>0</span>
        </button>
      </div>
    </header>`;
}

/* Regla del mes: un trazo por día. Los pasados quedan marcados, hoy es el alto
   y el chip negro «hoy, N» cuelga bajo él. Los retrasos de la animación (--i) y
   la posición del chip (--hoy-x) los escribe mount() por CSSOM: la CSP prohíbe
   style="…" en el HTML generado. */
function avanceHTML(hoy) {
  const dias = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate();
  const dia = hoy.getDate();
  let trazos = '';
  for (let d = 1; d <= dias; d++) {
    trazos += `<i class="avance__t${d < dia ? ' avance__t--ya' : d === dia ? ' avance__t--hoy' : ''}"></i>`;
  }
  const mesCorto = hoy.toLocaleDateString('es-CO', { month: 'short' }).replace('.', '');
  const borde = dia <= 6 ? ' avance--ini' : dia >= dias - 4 ? ' avance--fin' : '';
  return `
      <div class="avance${borde}" role="img" aria-label="Día ${dia} de ${dias}" data-dia="${dia}" data-dias="${dias}">
        <div class="avance__trazos" aria-hidden="true">${trazos}</div>
        <div class="avance__ejes" aria-hidden="true"><span class="avance__ini">1 ${esc(mesCorto)}</span><span class="chip-valor avance__hoy">hoy, ${dia}</span><span class="avance__fin">${dias}</span></div>
      </div>`;
}

function balanceCardHTML(saldo, hoy = new Date()) {
  // Semilla del render: si ya conocemos el saldo (re-render tras un movimiento),
  // lo pintamos de una para que NO haya parpadeo a "—" y el rodillo arranque
  // desde el número visible. Se muestra cualquier valor finito (incluido 0 o
  // negativo: "sin dinero disponible" / "te pasaste" son estados reales).
  const bal = (saldo != null && Number.isFinite(saldo)) ? conDivisa(formatCOP(saldo)) : '—';
  return `
    <section class="bcard" data-anim>
      <div class="bcard__top">
        <span class="lbl">Tu dinero</span>
        <span class="bcard__arrow" aria-hidden="true">${ICON_ARROW_UR}</span>
      </div>
      <p class="bcard__amt cifra cifra--hero" id="hoy-balance">${bal}</p>
      <p class="bcard__delta bcard__delta--flat" id="hoy-daydelta">Sin movimientos hoy</p>${avanceHTML(hoy)}
    </section>`;
}

/* Tabs sutiles dentro del sheet, con indicador deslizante (se anima al cambiar).
   El componente vive en js/segmented.js y lo comparte con la cartera.
   Aquí el DOM del control SOBREVIVE al cambio de pestaña (mostrarPanel solo
   repinta el cuerpo), así que la pastilla desliza sola: no hace falta el
   parámetro `desde` que sí necesita la cartera, que re-renderiza entera. */
const TAB_ATTR = 'data-hoy-tab';

function tabsHTML() {
  return segHTML(TABS, tabActivo, {
    attr: TAB_ATTR,
    label: 'Secciones de Hoy',
    clase: 'seg--dock',
  });
}

function colocarPastilla(root, animar) {
  colocarThumb(root, { animar, attr: TAB_ATTR });
}

/* Lista de gastos fijos (pestaña Recurrentes). */
function recurrentesHTML(recs) {
  const lista = Array.isArray(recs) ? recs.slice().sort((a, b) => (a.diaDelMes || 0) - (b.diaDelMes || 0)) : [];
  if (!lista.length) {
    return '<div class="hoy-empty">Aún no tienes gastos fijos. Créalos en Perfil → Gastos fijos.</div>';
  }
  const filas = lista.map((r) => {
    const val = r.esVariable
      ? (Number.isInteger(r.montoEstimado) && r.montoEstimado > 0
        ? `<span class="rec-item__val num">~${esc(formatCOP(r.montoEstimado))}</span>`
        : '<span class="rec-item__val rec-item__val--var">variable</span>')
      : `<span class="rec-item__val num">${esc(formatCOP(r.monto))}</span>`;
    const dia = Number.isInteger(r.diaDelMes) ? `día ${r.diaDelMes}` : '';
    return `
      <div class="rec-item">
        <span class="rec-item__bd">
          <span class="rec-item__name">${esc(r.nombre || 'Fijo')}</span>
          ${dia ? `<span class="rec-item__meta">${dia}</span>` : ''}
        </span>
        ${val}
      </div>`;
  }).join('');
  return `<div class="card rec-list">${filas}</div>`;
}

/* ---- estado vacío (sin sueldo configurado) ---- */
function sinConfigHTML() {
  return `
    <section class="card gauge-card" aria-labelledby="gauge-hint">
      <div class="gauge" role="img" aria-label="Balance del mes sin configurar">
        <svg class="gauge__svg" viewBox="0 0 100 100" aria-hidden="true">
          <circle class="gauge__track" cx="50" cy="50" r="42"></circle>
          <circle class="gauge__arc" cx="50" cy="50" r="42"></circle>
        </svg>
        <div class="gauge__center">
          <span class="gauge__hint" id="gauge-hint">Balance del mes</span>
          <span class="gauge__value gauge__value--muted num">—</span>
          <span class="gauge__caption">Configura tu sueldo para empezar</span>
        </div>
      </div>
      <div class="legend" aria-hidden="true">
        <span class="legend__item"><span class="legend__dot legend__dot--verde"></span>Vas bien</span>
        <span class="legend__item"><span class="legend__dot legend__dot--ambar"></span>Cuidado</span>
        <span class="legend__item"><span class="legend__dot legend__dot--rojo"></span>Alerta</span>
      </div>
      <button class="btn btn--primary btn--block" id="cta-sueldo" type="button">
        ${ICON_WALLET} Configurar mi sueldo
      </button>
    </section>`;
}

/* ---- anillo + estado (configurado) ---- */
/* "42" + "%" atenuado al 45 % (mismo gesto que el $ de las cifras). */
function pctGauge(frac) {
  if (frac == null || !Number.isFinite(frac)) return '—';
  return `${Math.round(frac * 100)}<span class="gauge__unit">%</span>`;
}

function gaugeCardHTML(e) {
  const projClase = e.color === 'verde' ? '' : ` gauge-proj--${e.color}`;
  return `
    <section class="card gauge-card" data-anim>
      <div class="gauge gauge--${e.color}" role="img"
        aria-label="Llevas ${pct(e.porcentajeIngreso)} de ${e.modoTecho ? 'tu techo' : 'tu sueldo'} gastado. Estado: ${esc(e.etiqueta)}.">
        <svg class="gauge__svg" viewBox="0 0 100 100" aria-hidden="true">
          <circle class="gauge__track" cx="50" cy="50" r="42"></circle>
          <circle class="gauge__arc gauge__arc--fill" cx="50" cy="50" r="42"></circle>
          <circle class="gauge__tick" cx="50" cy="8" r="3.2"></circle>
        </svg>
        <div class="gauge__center">
          <span class="gauge__hint">${e.modoTecho ? 'Del techo' : 'Del sueldo'}</span>
          <span class="gauge__value gauge__value--pct num">${pctGauge(e.porcentajeIngreso)}</span>
          <span class="gauge__caption">${esc(e.mensaje)}</span>
        </div>
      </div>

      <span class="pill pill--${e.color} gauge-state"><span class="pill__dot"></span>${esc(e.etiqueta)}</span>

      ${e.modoTecho && !e.mostrarProyeccion ? '' : `<p class="gauge-proj${projClase}">
        Vas a cerrar el mes en <strong class="num">${formatCOP(e.proyeccionTotal)}</strong>${e.modoTecho ? ` · techo <span class="num">${formatCOP(e.techoMensual)}</span>` : ''}
      </p>`}
    </section>`;
}

/* Barras de los últimos 10 días de gasto variable, para la losa negra. La
   altura (--h) la escribe aplicarMinibarras() por CSSOM. */
function minibarrasHTML(dias) {
  if (!Array.isArray(dias) || !dias.length) return '';
  const max = Math.max(...dias, 1);
  const barras = dias.map((v, i) => `<i${i === dias.length - 1 ? ' class="on"' : ''} data-v="${Math.round((v / max) * 100)}"></i>`).join('');
  return `<div class="mini-barras" aria-hidden="true">${barras}</div>`;
}

function statRowHTML(e, dias10) {
  const disp = e.disponibleRestante;
  const dispClase = disp != null && disp < 0 ? ' stat__value--neg' : '';
  return `
    <div class="stat-row">
      <div class="stat losa-lila">
        <div class="stat__top"><span class="lbl">Disponible</span><span class="stat__ic" aria-hidden="true">${ICON_DOWN}</span></div>
        <span class="stat__value cifra cifra--tile${dispClase} num">${conDivisa(formatCOP(disp))}</span>
        <span class="stat__sub num">${disp != null && disp < 0 ? 'Te pasaste este mes' : `${cop(e.disponiblePorDia)} por día`}</span>
      </div>
      <div class="stat losa-negra" data-anim>
        <div class="stat__top"><span class="lbl">Gastado</span><span class="stat__ic" aria-hidden="true">${ICON_UP}</span></div>
        ${minibarrasHTML(dias10)}
        <span class="stat__value cifra cifra--tile num">${conDivisa(formatCOP(e.modoTecho ? e.gastadoQueCuenta : e.variableGastado))}</span>
        <span class="stat__sub">${e.modoTecho ? 'cuenta para tu techo' : 'variable este mes'}</span>
      </div>
    </div>`;
}

/* Modo techo: techo, proyección al cierre y cuánto se puede gastar por día. */
function techoCardHTML(e) {
  if (!e.modoTecho) return '';
  const pasa = e.proyeccionVsTecho > 0;
  const proy = !e.mostrarProyeccion ? ''
    : pasa
    ? `Vas a cerrar el mes <strong class="num">${cop(e.proyeccionVsTecho)}</strong> por encima del techo`
    : `Vas a cerrar el mes <strong class="num">${cop(-e.proyeccionVsTecho)}</strong> por debajo del techo`;
  const dia = e.disponibleRestante > 0
    ? `Puedes gastar <strong class="num">${cop(e.disponiblePorDia)}</strong> por día lo que queda del mes`
    : 'Ya llegaste al techo de este mes';
  const aviso = e.presupuestosSuperanTecho
    ? `<p class="techo-card__aviso">Tus topes por categoría suman <span class="num">${cop(e.sumaPresupuestos)}</span>, más que tu techo.</p>` : '';
  return `
    <div class="card techo-card">
      <div class="fijos-card techo-card__row">
        <div>
          <span class="fijos-card__label">Techo del mes</span>
          <span class="fijos-card__hint">Gastado: <span class="num">${cop(e.gastadoQueCuenta)}</span></span>
        </div>
        <span class="fijos-card__val num">${cop(e.techoMensual)}</span>
      </div>
      ${proy ? `<p class="techo-card__line${pasa ? ' techo-card__line--alerta' : ''}">${proy}</p>` : ''}
      <p class="techo-card__line">${dia}</p>
      ${aviso}
    </div>`;
}

const ESTADO_FIJO_TXT = Object.freeze({ pendiente: 'Pendiente', pagado: 'Pagado', automatico: 'Cobrado automático' });

function filaFijoHTML(f) {
  const monto = Number.isInteger(f.monto)
    ? `${f.estimado ? '≈ ' : ''}${cop(f.monto)}` : 'Por definir';
  const etiquetas = [`día ${f.dia}`];
  if (f.puntual) etiquetas.push('solo este mes');
  if (f.estado === 'pendiente' && f.automatico) etiquetas.push('se cobra solo');
  if (!f.cuenta) etiquetas.push(f.motivo);
  const estado = f.cuenta
    ? `<span class="fmes__estado fmes__estado--${f.estado}">${ESTADO_FIJO_TXT[f.estado]}</span>` : '';
  return `
    <li class="fmes__row">
      <div class="fmes__main">
        <span class="fmes__name">${esc(f.nombre)}</span>
        <span class="fmes__meta">${esc(etiquetas.join(' · '))}</span>
      </div>
      <div class="fmes__side">
        <span class="fmes__amt num">${monto}</span>
        ${estado}
      </div>
    </li>`;
}

/* Modo techo: los compromisos del mes, visibles desde el día 1. Los que no son
   personales se listan aparte ("no cuentan") para que el usuario los vea. */
function fijosMesHTML(e, fm) {
  if (!e.modoTecho || !fm || !fm.activo) return '';
  if (!fm.cuentan.length && !fm.noCuentan.length) return fijosCardHTML(e);
  const otros = Math.max(0, e.fijosDelMes - fm.comprometido);
  const filas = fm.cuentan.map(filaFijoHTML).join('');
  const aparte = fm.noCuentan.length ? `
      <p class="fmes__sub">No cuentan para tu techo</p>
      <ul class="fmes__list fmes__list--aparte">${fm.noCuentan.map(filaFijoHTML).join('')}</ul>` : '';
  const extra = otros > 0
    ? `<p class="fmes__otros">Más <span class="num">${cop(otros)}</span> de fijos que registraste a mano</p>` : '';
  const pagados = fm.cuentan.filter((f) => f.estado !== 'pendiente').length;
  const pendientes = fm.cuentan.length - pagados;
  const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
  return `
    <details class="card fmes">
      <summary class="fmes__head">
        <span class="fmes__resumen">
          <span class="fijos-card__label">Fijos del mes</span>
          <span class="fijos-card__hint">${plural(pagados, 'pagado', 'pagados')} · ${plural(pendientes, 'pendiente', 'pendientes')}</span>
        </span>
        <span class="fijos-card__val num">${cop(e.fijosDelMes)}</span>
        <span class="fmes__chev" aria-hidden="true"></span>
      </summary>
      <div class="fmes__body">
        ${filas ? `<ul class="fmes__list">${filas}</ul>` : ''}
        ${extra}${aparte}
      </div>
    </details>`;
}

/* Modo techo: "Mis topes del mes". Cada barra se llena con lo GASTADO reportado
   sobre el tope; el fijo por pagar es solo una nota (no mueve la barra). */
function topesHTML(e, tp) {
  if (!e.modoTecho || !tp || !tp.activo || !tp.topes.length) return '';
  const pasadoTotal = tp.gastadoTotal > tp.techo;
  const wTotal = Math.max(0, Math.min(100, Math.round((tp.gastadoTotal / tp.techo) * 100)));
  const colorTotal = pasadoTotal ? 'rojo' : (tp.gastadoTotal / tp.techo >= 0.85 ? 'ambar' : 'verde');
  const quedanTotal = pasadoTotal
    ? `<strong class="topes__quedan topes__quedan--rojo">Te pasaste <span class="num">${cop(tp.gastadoTotal - tp.techo)}</span></strong>`
    : `<strong class="topes__quedan">Quedan <span class="num">${cop(tp.techo - tp.gastadoTotal)}</span></strong>`;
  const aviso = tp.superaTecho
    ? `<p class="topes__aviso">Tus topes suman <span class="num">${cop(tp.repartido)}</span>, <strong class="num">${cop(-tp.sinRepartir)}</strong> más que tu techo.</p>` : '';
  const filas = tp.topes.map((t) => {
    const cat = categoriaPorId(t.categoriaId);
    const w = Math.max(0, Math.min(100, Math.round(t.usado * 100)));
    const grande = t.teQuedan < 0
      ? `Te pasaste <span class="num">${cop(t.excedido)}</span>`
      : `Quedan <span class="num">${cop(t.teQuedan)}</span>`;
    const reservado = t.reservado > 0
      ? `<span class="tope__nota">Fijo por pagar <span class="num">${cop(t.reservado)}</span></span>` : '';
    const q = t.quincena;
    let lineaQ = '';
    if (q && q.activa) {
      if (!q.enPrimera) lineaQ = '<span class="tope__quincena">2ª quincena</span>';
      else if (q.adelanto > 0) lineaQ = `<span class="tope__quincena tope__quincena--ambar">Te adelantaste <span class="num">${cop(q.adelanto)}</span> de la 2ª quincena</span>`;
      else lineaQ = `<span class="tope__quincena">1ª quincena: te quedan <span class="num">${cop(q.quedanPrimera)}</span></span>`;
    }
    const mitad = q && q.activa ? '<span class="tope__mitad" aria-hidden="true"></span>' : '';
    return `
      <li class="tope ${cat.cls}">
        <div class="tope__top">
          <span class="catbar__ic">${cat.icon}</span>
          <span class="tope__name">${esc(cat.label)}</span>
          <strong class="tope__quedan tope__quedan--${t.color}">${grande}</strong>
        </div>
        <span class="tope__track${mitad ? ' tope__track--quincena' : ''}"><span class="tope__fill tope__fill--${t.color}" data-w="${w}"></span>${mitad}</span>
        <span class="tope__gastado">Gastado <span class="num">${cop(t.gastado)}</span> de <span class="num">${cop(t.tope)}</span></span>
        ${lineaQ}
        ${reservado}
      </li>`;
  }).join('');
  let sin = '';
  if (tp.sinTope && tp.sinTope.length) {
    const vis = tp.sinTope.slice(0, 3).map((x) => `${esc(categoriaPorId(x.categoriaId).label)} <span class="num">${cop(x.gastado)}</span>`);
    const mas = tp.sinTope.length - 3;
    sin = `<p class="topes__sin">Sin tope: ${vis.join(', ')}${mas > 0 ? ` y ${mas} más` : ''}</p>`;
  }
  return `
    <div class="card topes">
      <span class="fijos-card__label">Mis topes del mes</span>
      <div class="topes__total">
        <p class="topes__sub">Gastado <strong class="num">${cop(tp.gastadoTotal)}</strong> de <span class="num">${cop(tp.techo)}</span></p>
        <span class="tope__track tope__track--grueso"><span class="tope__fill tope__fill--${colorTotal}" data-w="${wTotal}"></span></span>
        ${quedanTotal}
      </div>
      ${aviso}
      <ul class="topes__list">${filas}</ul>
      ${sin}
    </div>`;
}

function fijosCardHTML(e) {
  if (e.modoTecho) {
    return `
    <div class="card fijos-card">
      <div>
        <span class="fijos-card__label">Fijos que cuentan</span>
        <span class="fijos-card__hint">Sin créditos ni cuotas</span>
      </div>
      <span class="fijos-card__val num">${cop(e.fijosDelMes)}</span>
    </div>`;
  }
  const hint = e.fijosCreditos > 0
    ? `Incluye <span class="num">${cop(e.fijosCreditos)}</span> de créditos`
    : 'No entran al ritmo variable';
  return `
    <div class="card fijos-card">
      <div>
        <span class="fijos-card__label">Fijos del mes</span>
        <span class="fijos-card__hint">${hint}</span>
      </div>
      <span class="fijos-card__val num">${cop(e.fijosDelMes)}</span>
    </div>`;
}

/* ---- "Tus negocios": ¿cubren sus créditos o los tapa el sueldo? ---- */
function negociosHTML(negocios) {
  if (!negocios.length) return '';
  const filas = negocios.map((n) => {
    const recibido = `<span class="negocio__in num">${formatCOP(n.recibido, { signo: true })}</span>`;
    const esperado = n.esperado != null
      ? `<span class="negocio__esp">esperado <span class="num">${formatCOP(n.esperado)}</span></span>` : '';

    let cobertura = '';
    if (n.cuota != null) {
      const p = Math.max(0, Math.min(100, Math.round((n.cobertura || 0) * 100)));
      cobertura = `
        <div class="negocio__cov">
          <div class="negocio__cov-head">
            <span class="negocio__cred">${esc(n.creditoLabel)}</span>
            <span class="pill pill--${n.color} negocio__pct"><span class="pill__dot"></span>${p}%</span>
          </div>
          <span class="negocio__track"><span class="negocio__fill negocio__fill--${n.color}" data-w="${p}"></span></span>
          <span class="negocio__cov-sub"><span class="num">${formatCOP(n.recibido)}</span> de <span class="num">${formatCOP(n.cuota)}</span> de cuota</span>
        </div>`;
    } else {
      cobertura = '<span class="negocio__nocred">Sin crédito vinculado</span>';
    }

    return `
      <div class="card negocio">
        <div class="negocio__top">
          <span class="negocio__name">${esc(n.nombre)}</span>
          ${recibido}
        </div>
        ${esperado}
        ${cobertura}
      </div>`;
  }).join('');

  return `
    <div class="negocios">
      <div class="section-head"><span class="section-head__title">Tus negocios</span></div>
      <div class="negocio-list">${filas}</div>
    </div>`;
}

function categoriasHTML(e) {
  if (!e.porCategoria.length) return '';
  const top = e.porCategoria.slice(0, 5);
  const maxTotal = top[0].total || 1;
  const filas = top.map((c) => {
    const cat = categoriaPorId(c.categoriaId);
    const w = Math.max(4, Math.round((c.total / maxTotal) * 100));
    // c.pct = parte de esta categoría dentro del gasto VARIABLE del mes.
    return `
      <div class="catbar ${cat.cls}">
        <span class="catbar__ic">${cat.icon}</span>
        <div class="catbar__body">
          <span class="catbar__label">${esc(cat.label)}</span>
          <span class="catbar__track"><span class="catbar__fill" data-w="${w}"></span></span>
        </div>
        <span class="catbar__fig">
          <span class="catbar__amt num">${formatCOP(c.total)}</span>
          <span class="catbar__pct num">${pct(c.pct)}</span>
        </span>
      </div>`;
  }).join('');
  // Proyección del gasto VARIABLE a fin de mes (complementa la total del anillo).
  const proj = e.proyeccionVariable > 0
    ? `<p class="cat-break__proj">A este ritmo cerrarás el mes con <strong class="num">${formatCOP(e.proyeccionVariable)}</strong> en gastos variables</p>`
    : '';
  return `
    <div class="cat-break">
      <div class="section-head"><span class="section-head__title">En qué se va</span></div>
      ${proj}
      <div class="catbar-list">${filas}</div>
      ${hormigaHTML(e)}
    </div>`;
}

function hormigaHTML(e) {
  if (!e.totalHormiga || !e.hormigaCount) return '';
  const n = e.hormigaCount;
  const compras = `${n} compra${n !== 1 ? 's' : ''} pequeña${n !== 1 ? 's' : ''}`;
  const share = e.variableGastado > 0 ? e.totalHormiga / e.variableGastado : null;
  // Insight: cuántas compras "hormiga", su proyección al cierre y qué parte del variable.
  const partes = [];
  if (e.proyeccionHormiga > 0) partes.push(`a este ritmo <strong class="num">${formatCOP(e.proyeccionHormiga)}</strong> al mes`);
  if (share != null) partes.push(`${pct(share)} de tu variable`);
  const sub = partes.length ? `<span class="hormiga-note__sub">${partes.join(' · ')}</span>` : '';
  return `
    <div class="hormiga-note">
      <span class="hormiga-note__ic">${categoriaPorId('hormiga').icon}</span>
      <span class="hormiga-note__bd">
        <span class="hormiga-note__txt">Gasto hormiga · ${compras}</span>
        ${sub}
      </span>
      <span class="hormiga-note__val num">${formatCOP(e.totalHormiga)}</span>
    </div>`;
}

/* Monto compacto para las etiquetas del barchart ($2,3M / $450k / −$300k). */
function fmtCompacto(n) {
  const a = Math.abs(Math.round(n));
  const s = n < 0 ? '−' : '';
  if (a >= 1_000_000) { const v = a / 1_000_000; return `${s}$${v >= 10 ? Math.round(v) : v.toFixed(1).replace('.', ',')}M`; }
  if (a >= 1_000) return `${s}$${Math.round(a / 1_000)}k`;
  return `${s}$${a}`;
}

/* Barchart de FLUJO NETO REAL mes a mes (diverge desde cero: arriba = te sobró,
   abajo = te faltó). Usa `neto` = ingresos − gastos − CUOTAS de crédito, así el
   número no infla el ahorro escondiendo la deuda. El mes actual en acento. SVG
   (los atributos de geometría no son inline-style → OK con el CSP). */
function flujoCardHTML(hist) {
  const datos = (hist || []).filter((d) => d.tieneDatos);
  if (datos.length < 2) return '';

  // padTop/padBot dejan aire para las etiquetas de valor (arriba de barras
  // positivas, abajo de negativas) sin que se corten en el viewBox.
  const W = 340, H = 158, padX = 8, padTop = 20, padBot = 20;
  const chartH = H - padTop - padBot;
  const maxPos = Math.max(0, ...datos.map((d) => d.neto));
  const maxNeg = Math.max(0, ...datos.map((d) => -d.neto));
  const range = (maxPos + maxNeg) || 1;
  const yZero = padTop + (maxPos / range) * chartH;
  const n = datos.length;
  const slot = (W - 2 * padX) / n;
  const barW = 3; // línea fina (SISTEMA-UI §4: barras de 1,5–3 px)

  const bars = datos.map((d, i) => {
    const cx = padX + slot * i + slot / 2;
    const x = cx - barW / 2;
    const h = Math.max(2, (Math.abs(d.neto) / range) * chartH);
    const y = d.neto >= 0 ? yZero - h : yZero;
    // rojo cuando el mes cierra en negativo (te faltó); acento si es el mes actual.
    const neg = d.neto < 0 ? ' ahorro__bar--neg' : '';
    const barCls = 'ahorro__bar' + neg + (d.esActual ? ' ahorro__bar--now' : '');
    const valCls = 'ahorro__val' + (d.esActual ? ' ahorro__val--now' : '');
    const vy = d.neto >= 0 ? y - 5 : y + h + 12;
    return `<rect class="${barCls}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5"></rect>`
      + `<text class="${valCls}" x="${cx.toFixed(1)}" y="${vy.toFixed(1)}" text-anchor="middle">${esc(fmtCompacto(d.neto))}</text>`;
  }).join('');
  const promMeses = datos.reduce((s, d) => s + d.neto, 0) / datos.length;
  const yProm = yZero - (promMeses / range) * chartH;
  const promLinea = `<line class="ahorro__prom" x1="${padX}" y1="${yProm.toFixed(1)}" x2="${W - padX}" y2="${yProm.toFixed(1)}"></line>`;
  const zero = `<line class="ahorro__zeroline" x1="${padX}" y1="${yZero.toFixed(1)}" x2="${W - padX}" y2="${yZero.toFixed(1)}"></line>`;
  const labels = datos.map((d) =>
    `<span class="ahorro__lbl${d.esActual ? ' is-now' : ''}">${esc(d.label)}</span>`).join('');

  const actual = datos[datos.length - 1];
  const prom = Math.round(datos.reduce((s, d) => s + d.neto, 0) / datos.length);
  const insight = `Este mes te ${actual.neto >= 0 ? 'sobran' : 'faltan'} <strong>${esc(fmtCompacto(actual.neto))}</strong> · promedio ${esc(fmtCompacto(prom))}`;
  const nota = actual.cuotasCredito > 0
    ? `<p class="ahorro__sub">Ya descuenta <span class="num">${esc(fmtCompacto(actual.cuotasCredito))}</span> de cuotas de crédito al mes.</p>`
    : '';

  return `
    <div class="ahorro">
      <div class="section-head"><span class="section-head__title">Tu flujo real mes a mes</span></div>
      <p class="ahorro__insight">${insight}</p>
      ${nota}
      <svg class="ahorro__svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Flujo neto real por mes">
        ${zero}${promLinea}${bars}
      </svg>
      <div class="ahorro__labels">${labels}</div>
    </div>`;
}

/* "En qué se va, mes a mes": top categorías de ESTE mes con barra + delta vs el
   mes pasado. OJO: en GASTO, subir es MALO → ↑ en rojo, ↓ en verde. */
/* Mes que se está mirando en Analytics y los meses disponibles. Viven a nivel
   de módulo —no en config— porque son estado de NAVEGACIÓN: al volver a entrar
   se quiere el mes más reciente, no el último que se estuvo curioseando. */
let mesVisto = null;
let mesesDisp = [];
/* Los movimientos ya leídos, para recalcular al cambiar de mes sin ir a la base:
   la comparativa es un recuento sobre datos que ya están en memoria. */
let movsCache = [];

/* Cabecera con flechas. Se dibuja aunque solo haya un mes: es lo que anuncia
   que se puede mirar atrás. Las flechas se apagan en los extremos en vez de
   esconderse, para que el control no cambie de tamaño al navegar. */
function navMesesHTML() {
  const hayPrev = !!mesVecino(mesesDisp, mesVisto, -1);
  const haySig = !!mesVecino(mesesDisp, mesVisto, +1);
  return `
    <div class="mesnav">
      <button type="button" class="mesnav__b" data-mes="-1" ${hayPrev ? '' : 'disabled'} aria-label="Mes anterior">${ICON_CHEV_IZQ}</button>
      <span class="mesnav__label">${esc(etiquetaMes(mesVisto))}</span>
      <button type="button" class="mesnav__b" data-mes="1" ${haySig ? '' : 'disabled'} aria-label="Mes siguiente">${ICON_CHEV_DER}</button>
    </div>`;
}

function categoriasMesHTML(cc) {
  if (!cc || !Array.isArray(cc.filas) || !cc.filas.length) {
    // Con el navegador puesto, un mes sin datos ya no es un hueco mudo: hay que
    // decir que ESE mes está vacío, o parece que la app se rompió.
    return `<div class="catmes">
      <div class="section-head"><span class="section-head__title">En qué se va, mes a mes</span></div>
      ${navMesesHTML()}
      <p class="catmes__sub">No hay gastos registrados en este mes.</p>
    </div>`;
  }
  const max = Math.max(...cc.filas.map((f) => f.actual), 1);
  const filas = cc.filas.map((f) => {
    const cat = categoriaPorId(f.categoriaId);
    const w = Math.max(4, Math.round((f.actual / max) * 100));
    let chip = '';
    if (cc.hayPasado) {
      if (f.deltaPct === null) chip = '<span class="catmes__delta catmes__delta--new">nuevo</span>';
      else if (Math.abs(f.deltaPct) < 0.005) chip = '<span class="catmes__delta catmes__delta--flat">igual</span>';
      else {
        const up = f.deltaPct > 0;
        chip = `<span class="catmes__delta catmes__delta--${up ? 'up' : 'down'}">${up ? '↑' : '↓'}${Math.round(Math.abs(f.deltaPct) * 100)}%</span>`;
      }
    }
    return `
      <div class="catmes-row ${cat.cls}">
        <span class="catmes__ic">${cat.icon}</span>
        <div class="catmes__body">
          <div class="catmes__head">
            <span class="catmes__label">${esc(cat.label)}</span>
            <span class="catmes__amt num">${esc(formatCOP(f.actual))}</span>
          </div>
          <span class="catmes__track"><span class="catmes__fill" data-w="${w}"></span></span>
        </div>
        ${chip}
      </div>`;
  }).join('');
  return `
    <div class="catmes">
      <div class="section-head"><span class="section-head__title">En qué se va, mes a mes</span></div>
      ${navMesesHTML()}
      <p class="catmes__sub">${cc.hayPasado ? 'La flecha compara con el mes anterior' : 'Sin mes anterior con el que comparar'}</p>
      <div class="catmes-list">${filas}</div>
    </div>`;
}

/* Contenido de cada pestaña del Hoy. */
function panelHTML(tab, e, negocios, historial, recs, catComp, dias10, fijosMes, topes) {
  if (tab === 'analytics') return gaugeCardHTML(e) + flujoCardHTML(historial) + categoriasMesHTML(catComp);
  // dashboard: disponible/gastado + (techo: topes, fijos colapsados, negocios | resto: fijos, negocios, en qué se va)
  return statRowHTML(e, dias10) + techoCardHTML(e) + (e.modoTecho ? topesHTML(e, topes) + fijosMesHTML(e, fijosMes) + negociosHTML(negocios) : fijosCardHTML(e) + negociosHTML(negocios) + categoriasHTML(e));
}

/* ---- animaciones (solo transform/opacity/stroke-dashoffset/width) ---- */
function animarAnillo(body, e) {
  const arc = body.querySelector('.gauge__arc--fill');
  if (arc) {
    let fill;
    if (e.fijosSuperanIngreso) fill = 1;
    else if (e.ritmo == null) fill = 0;
    else fill = Math.max(0, Math.min(1, e.ritmo)); // clamp visual a 1
    const target = String(CIRC * (1 - fill));
    arc.style.strokeDasharray = String(CIRC);
    if (prefersReduced) {
      arc.style.strokeDashoffset = target;
    } else {
      arc.style.strokeDashoffset = String(CIRC); // arranca vacío
      void arc.getBoundingClientRect();           // fuerza reflow
      requestAnimationFrame(() => { arc.style.strokeDashoffset = target; });
    }
  }

  // marca de avance: dónde "deberías ir" según el día del mes.
  const tick = body.querySelector('.gauge__tick');
  if (tick && Number.isFinite(e.avance)) {
    const ang = e.avance * 2 * Math.PI; // 0 = arriba (svg rotado -90)
    tick.setAttribute('cx', String(50 + R * Math.cos(ang)));
    tick.setAttribute('cy', String(50 + R * Math.sin(ang)));
  }
}

function aplicarBarras(body) {
  body.querySelectorAll('.catbar__fill, .negocio__fill, .catmes__fill, .tope__fill').forEach((fill) => {
    const w = fill.dataset.w || '0';
    if (prefersReduced) { fill.style.width = w + '%'; return; }
    requestAnimationFrame(() => { fill.style.width = w + '%'; });
  });
}

/* ---- líneas finas animadas ----
   Todo lo ambiente (trazos del mes, minibarras, aurora, punta del anillo) es
   transform/opacity. Aquí solo se escriben, por CSSOM, los valores calculados
   (retraso por índice --i, posición del chip --hoy-x, altura --h) y se pausa
   lo que no se ve: un IntersectionObserver marca .is-fuera y el CSS pone
   animation-play-state: paused. Con reduced-motion el CSS lo apaga entero. */
let vigia = null;

function vigilarAnimaciones(root) {
  if (vigia) vigia.disconnect();
  if (typeof IntersectionObserver === 'undefined') return;
  vigia = new IntersectionObserver((entradas) => {
    for (const en of entradas) en.target.classList.toggle('is-fuera', !en.isIntersecting);
  });
  root.querySelectorAll('[data-anim]').forEach((el) => vigia.observe(el));
}

/* Retraso en cascada por índice: la entrada (900 ms) y la ola de respiración. */
function indexar(nodos) {
  nodos.forEach((el, i) => el.style.setProperty('--i', String(i)));
}

function armarAvance(root) {
  const av = root.querySelector('.avance');
  if (!av) return;
  indexar(av.querySelectorAll('.avance__t'));
  const dia = Number(av.dataset.dia);
  const dias = Number(av.dataset.dias);
  const x = dias > 1 ? (dia - 1) / (dias - 1) : 0;
  const ejes = av.querySelector('.avance__ejes');
  if (ejes) ejes.style.setProperty('--hoy-x', String(x));
}

function aplicarMinibarras(body) {
  const barras = body.querySelectorAll('.mini-barras i');
  indexar(barras);
  barras.forEach((b) => b.style.setProperty('--h', `${Math.max(4, Math.round(Number(b.dataset.v || 0) * 0.34))}px`));
}

/* ---- carga + pintado (async, tolerante a cambios de ruta) ---- */

/* Pinta el contenido de la pestaña activa en el sheet (sin recargar datos). */
function mostrarPanel(root, tab, datos, animar) {
  tabActivo = tab;
  marcarActiva(root, tab, TAB_ATTR);
  colocarPastilla(root, animar);
  const body = root.querySelector('#hoy-body');
  if (!body) return;
  if (!datos.estado.configurado) {
    body.innerHTML = sinConfigHTML();
    const cta = body.querySelector('#cta-sueldo');
    if (cta) cta.addEventListener('click', () => abrirSueldo({ onSaved: () => pintar(root) }));
    vigilarAnimaciones(root);
    return;
  }
  body.innerHTML = panelHTML(tab, datos.estado, datos.negocios, datos.historial, datos.recs, datos.catComp, datos.dias10, datos.fijosMes, datos.topes);
  if (tab === 'analytics') {
    animarAnillo(body, datos.estado);
    indexar(body.querySelectorAll('.ahorro__bar'));
    /* Cambiar de mes solo recalcula la comparativa y repinta ESTA tarjeta: el
       resto del panel (el anillo, el flujo) habla del mes en curso y no debe
       moverse porque estés mirando atrás. Tampoco se vuelve a la base — los
       movimientos ya están en memoria. */
    body.querySelectorAll('[data-mes]').forEach((b) => {
      b.addEventListener('click', () => {
        const destino = mesVecino(mesesDisp, mesVisto, Number(b.dataset.mes));
        if (!destino) return;
        mesVisto = destino;
        datos.catComp = gastoCategoriasComparado({
          movimientos: movsCache, hoy: finDeMes(mesVisto), top: 6,
        });
        mostrarPanel(root, tab, datos, false);
      });
    });
  }
  aplicarBarras(body);
  aplicarMinibarras(body);
  vigilarAnimaciones(root);
  const sc = root.closest('.view') || root;
  // Al cambiar de MES no se vuelve arriba: se está comparando, y saltar al tope
  // obliga a bajar otra vez para ver la misma tarjeta.
  if (sc && animar !== false) sc.scrollTop = 0;
}

/* Card "Mis productos" → puerta a la CARTERA (#/productos). El stat lo rellena
   pintar() con el conteo de productos y el total diferido del último corte. */
function productosCardHTML() {
  return `
    <button class="hoy-productos" id="hoy-productos" type="button" aria-label="Ver mis productos">
      <span class="hoy-productos__content">
        <!-- "Mi cartera", no "Mis productos": la card lleva al conjunto, y ahí
             dentro "Mis productos" es solo uno de los tres segmentos. -->
        <span class="hoy-productos__title">Mi cartera</span>
        <span class="hoy-productos__go">Ver mis tarjetas
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h13M13 6l6 6-6 6"/></svg>
        </span>
      </span>
      <span class="hoy-productos__peek" aria-hidden="true">
        <span class="wcard wcard--1"></span>
        <span class="wcard wcard--2"></span>
        <span class="wcard wcard--3"></span>
      </span>
    </button>`;
}

async function pintar(root) {
  const body = root.querySelector('#hoy-body');
  if (!body) return;

  let estado;
  let negocios = [];
  let historial = [];
  let recs = [];
  let salario = 0;
  let nombre = '';
  let metricaDia = null;
  let catComp = null;
  let dias10 = [];
  let fijosMes = null;
  let topes = null;
  try {
    const [ingresos, movimientos, recurrentes, creditos, config] = await Promise.all([
      getAll('ingresos'), getAll('movimientos'), getAll('recurrentes'), getAll('creditos'), getConfig(),
    ]);
    const empleo = ingresos.find((i) => i && i.fuente === 'empleo');
    const fuentes = ingresos.filter((i) => i && i.fuente !== 'empleo');
    const hoy = new Date();
    salario = empleo ? empleo.monto : 0;
    nombre = (config && config.nombre) ? config.nombre : '';
    estado = calcularEstado({ ingresoEmpleo: salario, movimientos, recurrentes, creditos, hoy, config });
    negocios = resumenNegocios({ fuentes, movimientos, creditos, hoy });
    historial = historialAhorro({ movimientos, ingresoEmpleo: salario, creditos, hoy, meses: 6 });
    /* El navegador de meses arranca en el más reciente CON datos: si abres la
       app en septiembre y solo registraste hasta agosto, lo útil es ver agosto y
       no un mes en blanco. Los movimientos se guardan para poder recalcular al
       cambiar de mes sin volver a leer la base. */
    movsCache = movimientos;
    mesesDisp = mesesConDatos({ movimientos });
    if (!mesVisto || !mesesDisp.includes(mesVisto)) mesVisto = mesPorDefecto({ movimientos, hoy });
    catComp = gastoCategoriasComparado({ movimientos, hoy: finDeMes(mesVisto) || hoy, top: 6 });
    recs = recurrentes || [];
    metricaDia = metricaHoy(movimientos, hoy, config);
    dias10 = gastoUltimosDias(movimientos, hoy, 10, config);
    fijosMes = fijosDelMes({ recurrentes, movimientos, hoy, config });
    topes = topesPorCategoria({ recurrentes, movimientos, hoy, config });
  } catch (err) {
    console.warn('[Bolsillo] no se pudo calcular el estado de Hoy:', err);
    body.innerHTML = '<p class="hoy-error">No se pudieron cargar tus datos. Reintenta.</p>';
    return;
  }

  if (!root.isConnected) return; // el usuario ya cambió de vista

  // "Tu dinero" = saldoDisponible: la plata que ENTRÓ este mes (sueldo + ingresos)
  // menos TODO lo que llevas gastado. Arranca en el total (el sueldo completo) y
  // baja con cada gasto, sube con cada ingreso — por eso rueda. No pre-descuenta
  // los fijos presupuestados: el descuento se ve suceder sobre el monto total.
  const balEl = root.querySelector('#hoy-balance');
  if (balEl) {
    const saldoActual = (estado && estado.configurado && Number.isFinite(estado.saldoDisponible))
      ? estado.saldoDisponible : null;
    if (saldoActual == null) {
      balEl.innerHTML = '—';
    } else if (saldoMostrado != null && saldoMostrado !== saldoActual && !prefersReduced) {
      animarSaldo(balEl, saldoMostrado, saldoActual); // rueda desde el valor previo
    } else {
      balEl.innerHTML = conDivisa(formatCOP(saldoActual)); // primer pintado o sin motion
    }
    saldoMostrado = saldoActual;
  }

  // Métrica del día bajo el balance (neto de hoy: verde entra / rojo se gasta).
  const deltaEl = root.querySelector('#hoy-daydelta');
  if (deltaEl) {
    deltaEl.className = 'bcard__delta ' + deltaClaseHoy(metricaDia);
    deltaEl.innerHTML = deltaInnerHoy(metricaDia);
  }

  // Personalización: nombre real (del onboarding) en saludo + iniciales del avatar.
  const nameEl = root.querySelector('#hoy-name');
  if (nameEl) nameEl.innerHTML = saludoHTML(nombre);

  const datos = { estado, negocios, historial, recs, catComp, dias10, fijosMes, topes };
  root.querySelectorAll('[data-hoy-tab]').forEach((b) => {
    b.addEventListener('click', () => mostrarPanel(root, b.dataset.hoyTab, datos, true));
  });
  mostrarPanel(root, tabActivo, datos, false);
}

export default {
  label: 'Hoy',

  /* Sin tituloHeader: al colapsarse, Hoy no pone texto en el header sino la
     marca (.hdr-marca en index.html). El saludo se queda donde nace, en el
     hero — repetirlo arriba era decirle dos veces lo mismo a la misma persona,
     y el chrome de la app es el sitio de la app, no el suyo. */

  render() {
    return `
      ${greetHTML('')}
      ${balanceCardHTML(saldoMostrado)}
      ${productosCardHTML()}
      ${tabsHTML()}
      <div class="hoy-body" id="hoy-body"><div class="hoy-skeleton" aria-hidden="true"></div></div>`;
  },

  mount(root) {
    const bell = root.querySelector('#hoy-bell');
    if (bell) bell.addEventListener('click', () => document.dispatchEvent(new CustomEvent('bolsillo:notif')));
    const search = root.querySelector('#hoy-search');
    if (search) search.addEventListener('click', () => {
      try { sessionStorage.setItem('bolsillo:openSearch', '1'); } catch { /* noop */ }
      location.hash = '#/movimientos';
    });
    const orb = root.querySelector('#hoy-asesor');
    if (orb) orb.addEventListener('click', () => { location.hash = '#/asesor'; });
    const prod = root.querySelector('#hoy-productos');
    if (prod) prod.addEventListener('click', () => { location.hash = '#/productos'; });
    armarAvance(root);
    pintar(root); // async, no bloquea el primer render
  },
};

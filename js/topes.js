/* ============================================================
   olbo · topes.js — "Topes por categoría" (modo techo)
   Reparte el techo mensual en topes por categoría (config.presupuestos) y dice,
   por categoría, cuánto queda: tope − gastado (solo gasto REPORTADO). PURO: sin db ni DOM,
   "hoy" inyectable. Sin techo devuelve `activo:false` y nada cambia.

   · gastado   = gastos del mes que cuentan para el techo (personal, sin créditos),
                 fijos ya registrados y automáticos incluidos.
   · reservado = recurrentes del mes aún sin registrar, con la MISMA regla de
                 reserva del techo (exactos por su monto, variables por su
                 estimado; al registrarse pasan a "gastado", nunca ambos).
                 Es solo INFORMATIVO ("fijo por pagar"): no entra en teQuedan,
                 usado ni color — la barra de un tope refleja lo gastado.
   · orden     = por tope descendente (las categorías grandes arriba).
   · quincena  = opcional (config.quincenas[id] === true): días 1–15 la meta es
                 la mitad del tope; pasarse = "adelantar" la 2ª quincena (ámbar).
   ============================================================ */

import {
  leerTecho, cuentaParaTecho, recurrenteCuentaParaTecho, porcionEnMes, diasEnMes, colorPresupuesto,
} from './budget.js';
import { aplicaEnMes, montoReferencia } from './recurring.js';
import { movimientoEmparejado } from './reconciliacion.js';
import { hoyISO } from './fechas.js';

function aISO(hoy) {
  if (typeof hoy === 'string') return hoy.slice(0, 10);
  return hoyISO(hoy instanceof Date ? hoy : new Date());
}

const esTope = (v) => Number.isInteger(v) && v > 0;

/** Topes válidos de config: { categoriaId: monto } (enteros > 0). */
export function leerTopes(config) {
  const out = {};
  const p = (config && config.presupuestos) || {};
  for (const [id, v] of Object.entries(p)) if (esTope(v)) out[id] = v;
  return out;
}

/** Categorías con el tope dividido en 2 quincenas: { categoriaId: true }. */
export function leerQuincenas(config) {
  const out = {};
  const q = (config && config.quincenas) || {};
  for (const [id, v] of Object.entries(q)) if (v === true) out[id] = true;
  return out;
}

/** Último día de la 1ª quincena (inclusive). */
export const DIA_FIN_PRIMERA_QUINCENA = 15;

/**
 * Estado de la quincena de un tope. PURA.
 * Días 1–15: la mitad del tope es la meta; pasarse de ella es "adelantar" la 2ª.
 * Desde el 16 el tope se comporta normal (enPrimera:false, sin aviso extra).
 */
export function estadoQuincena(tope, gastado, dia) {
  const mitad = Math.round(tope / 2);
  const enPrimera = dia <= DIA_FIN_PRIMERA_QUINCENA;
  return {
    activa: true,
    mitad,
    enPrimera,
    quedanPrimera: enPrimera ? mitad - gastado : null,
    adelanto: enPrimera ? Math.max(0, gastado - mitad) : 0,
  };
}

/** Suma de topes y lo que falta (o sobra, si es negativo) por repartir del techo. */
export function repartoTecho(config) {
  const techo = leerTecho(config);
  const repartido = Object.values(leerTopes(config)).reduce((s, v) => s + v, 0);
  return { techo, repartido, sinRepartir: techo == null ? null : techo - repartido };
}

/**
 * @param {{movimientos?:object[], recurrentes?:object[], hoy?:Date|string, config?:object, excluirId?:string}} args
 *   `excluirId`: un movimiento que se está editando (no se cuenta dos veces).
 * @returns {{activo:boolean, techo:number|null, repartido:number, sinRepartir:number,
 *            superaTecho:boolean, diasRestantes:number, topes:object[]}}
 */
export function topesPorCategoria({ movimientos = [], recurrentes = [], hoy = new Date(), config, excluirId } = {}) {
  const techo = leerTecho(config);
  if (techo == null) {
    return { activo: false, techo: null, repartido: 0, sinRepartir: 0, superaTecho: false, diasRestantes: 0, topes: [], gastadoTotal: 0, sinTope: [] };
  }
  const topes = leerTopes(config);
  const quincenas = leerQuincenas(config);
  const hoyStr = aISO(hoy);
  const prefijo = hoyStr.slice(0, 7);
  const anio = Number(hoyStr.slice(0, 4));
  const mesN = Number(hoyStr.slice(5, 7));
  const dia = Number(hoyStr.slice(8, 10));
  const diasRestantes = Math.max(1, diasEnMes(hoyStr) - dia + 1); // hoy cuenta
  const movs = (Array.isArray(movimientos) ? movimientos : []).filter((m) => m && m.id !== excluirId);

  const gastado = {};
  const reservado = {};
  const recIds = new Set();
  for (const m of movs) {
    if (!m.fecha || m.fecha.slice(0, 7) !== prefijo) continue;
    if (m.esFijo === true && m.recurrenteId) recIds.add(m.recurrenteId);
  }
  for (const m of movs) {
    if (!cuentaParaTecho(m)) continue;
    const monto = m.esFijo === true
      ? (m.fecha && m.fecha.slice(0, 7) === prefijo ? m.monto : 0)
      : porcionEnMes(m, anio, mesN);
    if (!(monto > 0)) continue;
    gastado[m.categoria] = (gastado[m.categoria] || 0) + monto;
  }
  for (const rec of (Array.isArray(recurrentes) ? recurrentes : [])) {
    if (!aplicaEnMes(rec, prefijo)) continue;
    if (recIds.has(rec.id)) continue;
    if (!recurrenteCuentaParaTecho(rec)) continue;
    if (rec.automatico === true && movimientoEmparejado({ rec, movimientos: movs, prefijo })) continue;
    const monto = montoReferencia(rec, prefijo);
    if (!Number.isInteger(monto) || monto <= 0) continue;
    reservado[rec.categoria] = (reservado[rec.categoria] || 0) + monto;
  }

  const lista = Object.entries(topes).map(([categoriaId, tope]) => {
    const g = Math.round(gastado[categoriaId] || 0);
    const r = Math.round(reservado[categoriaId] || 0);
    const teQuedan = tope - g;
    let color = colorPresupuesto(g, tope);
    let quincena = null;
    if (quincenas[categoriaId]) {
      quincena = estadoQuincena(tope, g, dia);
      // 1ª quincena pasada de la mitad → al menos ámbar (rojo si ya pasó el tope entero)
      if (quincena.adelanto > 0 && color === 'verde') color = 'ambar';
    }
    return {
      categoriaId, tope, gastado: g, reservado: r, teQuedan,
      excedido: Math.max(0, g - tope),
      porDia: Math.max(0, Math.round(teQuedan / diasRestantes)),
      usado: g / tope,
      color,
      quincena,
    };
  });
  // mayor tope primero; empate → id estable
  lista.sort((a, b) => b.tope - a.tope || (a.categoriaId < b.categoriaId ? -1 : a.categoriaId > b.categoriaId ? 1 : 0));

  const gastadoTotal = Object.values(gastado).reduce((a, v) => a + Math.round(v), 0);
  // gasto del mes en categorías SIN tope (mayor primero)
  const sinTope = Object.entries(gastado)
    .filter(([id, v]) => !(id in topes) && Math.round(v) > 0)
    .map(([categoriaId, v]) => ({ categoriaId, gastado: Math.round(v) }))
    .sort((a, b) => b.gastado - a.gastado || (a.categoriaId < b.categoriaId ? -1 : 1));

  const { repartido, sinRepartir } = repartoTecho(config);
  return { activo: true, techo, repartido, sinRepartir, superaTecho: sinRepartir < 0, diasRestantes, topes: lista, gastadoTotal, sinTope };
}

/** El tope de una categoría con su "te quedan", o null si no tiene tope / no hay techo. */
export function topeDeCategoria(args, categoriaId) {
  const r = topesPorCategoria(args);
  return r.activo ? (r.topes.find((t) => t.categoriaId === categoriaId) || null) : null;
}

/**
 * Texto en vivo del tope al registrar un gasto. PURA.
 * @param {object} t   fila de topesPorCategoria (con teQuedan, color, quincena)
 * @param {number} m   monto que se está escribiendo (0 si nada)
 * @param {string} label nombre de la categoría
 * @param {(n:number)=>string} fmt formateador (formatCOP)
 * @returns {{texto:string, cls:string}}
 */
export function textoTopeVivo(t, m, label, fmt) {
  const sobra = t.teQuedan - m;
  if (m > 0 && sobra < 0) {
    return { texto: `Con este gasto te pasas por ${fmt(-sobra)} en ${label}`, cls: ' topes-viva--rojo' };
  }
  if (t.teQuedan < 0) {
    return { texto: `Ya te pasaste por ${fmt(-t.teQuedan)} en ${label} este mes`, cls: ' topes-viva--rojo' };
  }
  const q = t.quincena;
  if (q && q.activa && q.enPrimera) {
    const quedanQ = q.quedanPrimera - m;
    if (quedanQ < 0) {
      const texto = m > 0
        ? `Con este gasto te adelantas ${fmt(-quedanQ)} de la 2ª quincena en ${label}`
        : `Ya te adelantaste ${fmt(-quedanQ)} de la 2ª quincena en ${label}`;
      return { texto, cls: ' topes-viva--ambar' };
    }
    const cls = t.color === 'verde' ? '' : ` topes-viva--${t.color}`;
    return { texto: `Te quedan ${fmt(quedanQ)} para la 1ª quincena en ${label}`, cls };
  }
  const cls = t.color === 'verde' ? '' : ` topes-viva--${t.color}`;
  if (m > 0) return { texto: `Después de este gasto te quedan ${fmt(sobra)} en ${label}`, cls };
  return { texto: `Te quedan ${fmt(t.teQuedan)} en ${label} este mes`, cls };
}

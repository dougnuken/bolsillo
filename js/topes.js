/* ============================================================
   olbo · topes.js — "Topes por categoría" (modo techo)
   Reparte el techo mensual en topes por categoría (config.presupuestos) y dice,
   por categoría, cuánto queda: tope − gastado − reservado. PURO: sin db ni DOM,
   "hoy" inyectable. Sin techo devuelve `activo:false` y nada cambia.

   · gastado   = gastos del mes que cuentan para el techo (personal, sin créditos),
                 fijos ya registrados y automáticos incluidos.
   · reservado = recurrentes del mes aún sin registrar, con la MISMA regla de
                 reserva del techo (exactos por su monto, variables por su
                 estimado; al registrarse pasan a "gastado", nunca ambos).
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
    return { activo: false, techo: null, repartido: 0, sinRepartir: 0, superaTecho: false, diasRestantes: 0, topes: [] };
  }
  const topes = leerTopes(config);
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
    const teQuedan = tope - g - r;
    return {
      categoriaId, tope, gastado: g, reservado: r, teQuedan,
      excedido: Math.max(0, -teQuedan),
      porDia: Math.max(0, Math.round(teQuedan / diasRestantes)),
      usado: (g + r) / tope,
      color: colorPresupuesto(g + r, tope),
    };
  });
  // menor margen relativo primero (el más apretado arriba); empate → mayor tope
  lista.sort((a, b) => (a.teQuedan / a.tope) - (b.teQuedan / b.tope) || b.tope - a.tope);

  const { repartido, sinRepartir } = repartoTecho(config);
  return { activo: true, techo, repartido, sinRepartir, superaTecho: sinRepartir < 0, diasRestantes, topes: lista };
}

/** El tope de una categoría con su "te quedan", o null si no tiene tope / no hay techo. */
export function topeDeCategoria(args, categoriaId) {
  const r = topesPorCategoria(args);
  return r.activo ? (r.topes.find((t) => t.categoriaId === categoriaId) || null) : null;
}

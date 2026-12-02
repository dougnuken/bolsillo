/* ============================================================
   olbo · hoy-calculos.js — cifras sueltas de la vista Hoy (PURAS)
   Antes vivían dentro de dashboard.js; salen para poder probarlas. Con techo
   mensual solo cuenta lo que cuenta para el techo (personal, sin créditos),
   igual que el "Disponible". Sin techo, resultado idéntico al de siempre.
   ============================================================ */

import { hoyISO } from './fechas.js';
import { cuentaParaTecho, leerTecho } from './budget.js';

/**
 * Neto de HOY. Sin techo: ingresos − gastos del día. Con techo: solo los gastos
 * que cuentan (los ingresos y lo no personal no entran), así la línea "hoy en N
 * movimientos" coincide con lo que descuenta del techo.
 */
export function metricaHoy(movimientos, hoy, config) {
  const hISO = hoyISO(hoy);
  const techo = leerTecho(config) != null;
  let gasto = 0, ingreso = 0, n = 0;
  for (const m of (movimientos || [])) {
    if (!m || m.fecha !== hISO) continue;
    if (techo) {
      if (cuentaParaTecho(m)) { gasto += m.monto || 0; n++; }
    } else if (m.tipo === 'ingreso') { ingreso += m.monto || 0; n++; }
    else if (m.tipo === 'gasto') { gasto += m.monto || 0; n++; }
  }
  return { gasto, ingreso, neto: ingreso - gasto, n };
}

/**
 * Gasto de cada uno de los últimos `n` días (el de hoy al final) para las
 * minibarras. Sin techo: gasto variable. Con techo: lo que cuenta para el techo
 * (fijos incluidos), consistente con la cifra "Gastado" de la losa.
 */
export function gastoUltimosDias(movimientos, hoy, n, config) {
  const techo = leerTecho(config) != null;
  const dias = [];
  for (let k = n - 1; k >= 0; k--) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - k);
    dias.push(hoyISO(d));
  }
  const total = new Map(dias.map((f) => [f, 0]));
  for (const m of (movimientos || [])) {
    if (!m || !total.has(m.fecha)) continue;
    const cuenta = techo ? cuentaParaTecho(m) : (m.tipo === 'gasto' && m.esFijo === false);
    if (cuenta) total.set(m.fecha, total.get(m.fecha) + (m.monto || 0));
  }
  const valores = dias.map((f) => total.get(f));
  return valores.some((v) => v > 0) ? valores : [];
}

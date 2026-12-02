/* ============================================================
   olbo · fijos-mes.js — "Fijos del mes" (modo techo)
   Lista de compromisos del mes calculada desde los recurrentes: qué es, cuánto,
   en qué estado va (pendiente · pagado · cobrado automático) y el total
   comprometido vs pagado. PURA: sin db ni DOM, "hoy" inyectable.

   Solo tiene sentido con techo mensual; sin techo devuelve `activo:false` y la
   vista no pinta nada (todo sigue como siempre).
   ============================================================ */

import { aplicaEnMes, montoReferencia, fechaEnMes } from './recurring.js';
import { movimientoEmparejado } from './reconciliacion.js';
import { leerTecho, recurrenteCuentaParaTecho } from './budget.js';
import { AMBITO_ETIQUETAS } from './model.js';
import { hoyISO } from './fechas.js';

export const ESTADOS_FIJO = Object.freeze(['pendiente', 'pagado', 'automatico']);

function aISO(hoy) {
  if (typeof hoy === 'string') return hoy.slice(0, 10);
  return hoyISO(hoy instanceof Date ? hoy : new Date());
}

/**
 * Compromisos del mes en curso.
 *
 * @param {{recurrentes?:object[], movimientos?:object[], hoy?:Date|string, config?:object}} args
 * @returns {{activo:boolean, mes:string, cuentan:object[], noCuentan:object[],
 *            comprometido:number, pagado:number, pendiente:number}}
 */
export function fijosDelMes({ recurrentes = [], movimientos = [], hoy = new Date(), config } = {}) {
  const vacio = { activo: false, mes: '', cuentan: [], noCuentan: [], comprometido: 0, pagado: 0, pendiente: 0 };
  if (leerTecho(config) == null) return vacio;

  const hoyStr = aISO(hoy);
  const prefijo = hoyStr.slice(0, 7);
  const anio = Number(hoyStr.slice(0, 4));
  const mes = Number(hoyStr.slice(5, 7));
  const movs = Array.isArray(movimientos) ? movimientos : [];

  const items = [];
  for (const rec of Array.isArray(recurrentes) ? recurrentes : []) {
    if (!aplicaEnMes(rec, prefijo)) continue;
    const fecha = fechaEnMes({ diaDelMes: rec.diaDelMes }, anio, mes);
    const auto = rec.automatico === true;

    // Un fijo normal solo se da por pagado si el movimiento está vinculado; uno
    // automático también si hay un cargo parecido sin vincular (extracto, a mano).
    let emp = movimientoEmparejado({ rec, movimientos: movs, prefijo });
    if (emp && !emp.vinculado && !auto) emp = null;

    let estado = 'pendiente';
    if (emp) estado = emp.mov.automatico === true ? 'automatico' : 'pagado';
    else if (auto && fecha <= hoyStr) estado = 'automatico';

    const referencia = montoReferencia(rec, prefijo);
    const exc = rec.excepciones && rec.excepciones[prefijo];
    const excMonto = !!(exc && Number.isInteger(exc.monto) && exc.monto > 0);
    const monto = emp && Number.isInteger(emp.mov.monto) ? emp.mov.monto : referencia;
    const cuenta = recurrenteCuentaParaTecho(rec);
    const ambito = rec.ambito || 'personal';

    items.push(Object.freeze({
      id: rec.id,
      nombre: rec.nombre || '',
      dia: rec.diaDelMes,
      fecha,
      monto,
      estimado: !emp && rec.esVariable === true && !excMonto,
      esVariable: rec.esVariable === true,
      automatico: auto,
      puntual: typeof rec.soloMes === 'string' && !!rec.soloMes,
      estado,
      cuenta,
      ambito,
      motivo: cuenta ? '' : (ambito !== 'personal' ? (AMBITO_ETIQUETAS[ambito] || ambito) : 'Crédito'),
    }));
  }

  items.sort((a, b) => (a.dia - b.dia) || a.nombre.localeCompare(b.nombre));
  const cuentan = items.filter((i) => i.cuenta);
  const noCuentan = items.filter((i) => !i.cuenta);
  const suma = (lista) => lista.reduce((s, i) => s + (Number.isInteger(i.monto) ? i.monto : 0), 0);
  const comprometido = suma(cuentan);
  const pagado = suma(cuentan.filter((i) => i.estado !== 'pendiente'));
  return { activo: true, mes: prefijo, cuentan, noCuentan, comprometido, pagado, pendiente: comprometido - pagado };
}

/* ============================================================
   Bolsillo · recurring.js
   Materialización de gastos fijos (recurrentes) → movimientos.
   FUNCIÓN PURA e IDEMPOTENTE: no toca db ni DOM (testeable en Node).
   El enganche runtime (leer db, bulkPut) vive en app.js.
   ============================================================ */

import { crearMovimiento } from './model.js';
import { hoyISO } from './fechas.js';
import { movimientoEmparejado } from './reconciliacion.js';

const pad2 = (n) => String(n).padStart(2, '0');

/** Último día del mes (mes es 1-based). Ej: (2026,2) → 28. */
function ultimoDiaDelMes(anio, mes) {
  return new Date(anio, mes, 0).getDate();
}

/** Fecha ISO YYYY-MM-DD del recurrente en ese mes, con clamp de día. */
export function fechaEnMes(rec, anio, mes) {
  const dia = Math.min(rec.diaDelMes, ultimoDiaDelMes(anio, mes));
  return `${anio}-${pad2(mes)}-${pad2(dia)}`;
}

/** Prefijo YYYY-MM del mes objetivo. */
function prefijoMes(anio, mes) {
  return `${anio}-${pad2(mes)}`;
}

/** ¿Ya existe un movimiento de este recurrente para este mes? (idempotencia) */
function yaMaterializado(movimientos, recId, prefijo) {
  return movimientos.some(
    (m) => m && m.recurrenteId === recId && typeof m.fecha === 'string' && m.fecha.startsWith(prefijo),
  );
}

/**
 * ¿Este recurrente aplica en el mes `prefijo` ('YYYY-MM')? Activo, no saltado y,
 * si es un compromiso de solo un mes, que sea ese. PURA.
 */
export function aplicaEnMes(rec, prefijo) {
  if (!rec || rec.activo !== true) return false;
  if (typeof rec.soloMes === 'string' && rec.soloMes && rec.soloMes !== prefijo) return false;
  const exc = rec.excepciones && rec.excepciones[prefijo];
  return !(exc && exc.saltar === true);
}

/**
 * Monto de REFERENCIA del fijo en el mes: la excepción del mes si hay; si no,
 * el monto (exacto) o el estimado (variable). null si no hay ninguno. PURA.
 */
export function montoReferencia(rec, prefijo) {
  if (!rec) return null;
  const exc = rec.excepciones && rec.excepciones[prefijo];
  if (exc && Number.isInteger(exc.monto) && exc.monto > 0) return exc.monto;
  const base = rec.esVariable === true ? rec.montoEstimado : rec.monto;
  return Number.isInteger(base) && base > 0 ? base : null;
}

/**
 * SOLICITUD de un fijo de VALOR VARIABLE: no es un movimiento (no tiene monto),
 * es una petición para que la UI le pregunte a el usuario "¿cuánto fue este mes?".
 * Lleva todo lo necesario para construir el movimiento cuando teclee el valor
 * real, más `montoEstimado` como sugerencia. Se distingue por `pediMonto:true`.
 */
function solicitudVariable(rec, fecha) {
  return Object.freeze({
    pediMonto: true,
    recurrenteId: rec.id,
    comercio: rec.nombre || '',
    categoria: rec.categoria || '',
    cuenta: rec.cuenta,
    fecha,
    tipo: 'gasto',
    esFijo: true,
    fuente: 'recurrente',
    montoEstimado: Number.isInteger(rec.montoEstimado) ? rec.montoEstimado : null,
    ambito: rec.ambito || 'personal',
  });
}

/**
 * Calcula los NUEVOS movimientos a crear para (anio, mes).
 * Idempotente: nunca duplica lo ya materializado.
 *
 * Reglas:
 *  - Solo recurrentes activo:true.
 *  - Solo si la fecha del recurrente en el mes YA llegó (fecha <= hoy).
 *  - diaDelMes > días del mes → se usa el último día (clamp).
 *  - excepciones["YYYY-MM"] = {saltar:true} → no se materializa.
 *  - excepciones["YYYY-MM"] = {monto:X}    → se usa X en vez del base.
 *  - esVariable:true → NUNCA se inventa monto: SIEMPRE va a `porConfirmar` como
 *    solicitud (pediMonto:true), aunque su modo fuera 'auto'. Su valor no se
 *    conoce hasta que el usuario lo teclee.
 *  - modo 'auto' → lista `auto` (crear directo).
 *  - modo 'confirmar' → lista `porConfirmar` (la UI decide).
 *
 * @param {object[]} recurrentes
 * @param {object[]} movimientosExistentes
 * @param {number} anio
 * @param {number} mes  1-based (1=enero)
 * @param {Date} [now]  inyectable para pruebas deterministas
 * @param {object} [config]  para derivar esHormiga (los fijos nunca lo son)
 *  - MODO TECHO (config.techoMensual) + rec.automatico:true (débito automático):
 *    al llegar su día se genera el movimiento del mes con el monto de referencia,
 *    marcado `automatico:true`, SOLO si no hay ya uno emparejado ese mes. Si el
 *    emparejado existe pero sin vincular, va a `vinculos` para enlazarlo.
 *  - rec.soloMes ('YYYY-MM'): compromiso puntual, solo se materializa ese mes.
 *
 * @returns {{auto: object[], porConfirmar: object[], vinculos: {movId:string, recurrenteId:string}[]}}
 */
export function materializarMes(recurrentes, movimientosExistentes, anio, mes, now = new Date(), config) {
  const auto = [];
  const porConfirmar = [];
  const vinculos = [];
  if (!Array.isArray(recurrentes) || !Array.isArray(movimientosExistentes)) {
    return { auto, porConfirmar, vinculos };
  }
  const modoTecho = !!(config && Number.isInteger(config.techoMensual) && config.techoMensual > 0);

  const prefijo = prefijoMes(anio, mes);
  // Fecha LOCAL de hoy (no UTC): coherente con anio/mes que vienen de now local.
  // De noche, toISOString() marcaría el día siguiente y un fijo podría "llegar"
  // (o dejar de llegar) un día antes de tiempo.
  const hoyStr = hoyISO(now);

  for (const rec of recurrentes) {
    if (!rec || rec.activo !== true) continue;

    // Compromiso puntual de otro mes: no aplica aquí.
    if (typeof rec.soloMes === 'string' && rec.soloMes && rec.soloMes !== prefijo) continue;

    const clave = prefijo; // llave de excepción "YYYY-MM"
    const excepcion = rec.excepciones && rec.excepciones[clave];
    if (excepcion && excepcion.saltar === true) continue;

    const fecha = fechaEnMes(rec, anio, mes);
    // Aún no llega la fecha del recurrente en este mes → no materializar.
    if (fecha > hoyStr) continue;

    // Ya existe → idempotencia (aplica igual a exactos y variables).
    if (yaMaterializado(movimientosExistentes, rec.id, prefijo)) continue;

    // Cobro automático (solo con techo): el banco lo cobra solo, el usuario no lo
    // registra. Si ya hay un cargo emparejado ese mes, no se duplica.
    if (modoTecho && rec.automatico === true) {
      const emp = movimientoEmparejado({ rec, movimientos: movimientosExistentes, prefijo });
      if (emp) {
        if (!emp.vinculado) vinculos.push({ movId: emp.mov.id, recurrenteId: rec.id });
        continue;
      }
      const ref = montoReferencia(rec, prefijo);
      if (ref != null) {
        auto.push(crearMovimiento(
          {
            fecha, monto: ref, tipo: 'gasto', categoria: rec.categoria || '', comercio: rec.nombre || '',
            cuenta: rec.cuenta, fuente: 'recurrente', esFijo: true, recurrenteId: rec.id,
            ambito: rec.ambito, automatico: true,
          },
          { now, config },
        ));
        continue;
      }
      // sin monto de referencia no se inventa nada: cae al flujo normal (pregunta)
    }

    // Valor variable: no se conoce el monto → siempre se pregunta (nunca auto).
    if (rec.esVariable === true) {
      porConfirmar.push(solicitudVariable(rec, fecha));
      continue;
    }

    const monto = excepcion && Number.isInteger(excepcion.monto) ? excepcion.monto : rec.monto;

    const mov = crearMovimiento(
      {
        fecha,
        monto,
        tipo: 'gasto',
        categoria: rec.categoria || '',
        comercio: rec.nombre || '',
        cuenta: rec.cuenta,
        fuente: 'recurrente',
        esFijo: true, // un gasto fijo nunca es hormiga
        recurrenteId: rec.id,
        ambito: rec.ambito,
      },
      { now, config },
    );

    (rec.modo === 'auto' ? auto : porConfirmar).push(mov);
  }

  return { auto, porConfirmar, vinculos };
}

/** Borrar a mano un cobro automático = "saltar este mes" en su recurrente.
 *  Devuelve el recurrente actualizado (copia) o null si no aplica. Puro. */
export function saltoPorBorrado(rec, mov) {
  if (!rec || !mov || mov.automatico !== true || mov.recurrenteId !== rec.id) return null;
  const clave = typeof mov.fecha === 'string' ? mov.fecha.slice(0, 7) : '';
  if (!/^\d{4}-\d{2}$/.test(clave)) return null;
  const excepciones = { ...(rec.excepciones || {}) };
  excepciones[clave] = { ...(excepciones[clave] || {}), saltar: true };
  return { ...rec, excepciones };
}

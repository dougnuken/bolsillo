/* ============================================================
   olbo · test/fijos-del-mes.test.js
   "Fijos del mes" en modo techo: variables que reservan su estimado, cobro
   automático sin duplicar, compromiso de un solo mes, ámbito en recurrentes,
   gráfica respetando el ámbito y compatibilidad sin techo. Cifras ficticias.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularEstado } from '../js/budget.js';
import { materializarMes, saltoPorBorrado } from '../js/recurring.js';
import { fijosDelMes } from '../js/fijos-mes.js';
import { metricaHoy, gastoUltimosDias } from '../js/hoy-calculos.js';
import { crearMovimiento, crearRecurrente } from '../js/model.js';
import { serializar } from '../js/backup.js';

const HOY = '2026-06-10';
const AHORA = new Date(2026, 5, 10, 12, 0, 0);
const config = { techoMensual: 3_000_000 };
const rec = (over = {}) => crearRecurrente({
  nombre: 'Arriendo', monto: 1_000_000, diaDelMes: 5, categoria: 'vivienda', cuenta: 'Efectivo', ...over,
});
const mov = (fecha, monto, over = {}) => crearMovimiento({ fecha, monto, tipo: 'gasto', cuenta: 'Efectivo', ...over });

/* ---- 3. variables reservan con techo ---- */

test('con techo, un variable reserva su estimado hasta que se registra el real', () => {
  const luz = rec({ nombre: 'Servicio de luz', esVariable: true, monto: null, montoEstimado: 200_000, diaDelMes: 20 });
  const sin = calcularEstado({ ingresoEmpleo: 0, recurrentes: [luz], hoy: HOY, config });
  assert.equal(sin.fijosDelMes, 200_000);
  assert.equal(sin.baseVariable, 2_800_000);

  const real = mov('2026-06-08', 230_000, { esFijo: true, recurrenteId: luz.id, categoria: 'servicios' });
  const con = calcularEstado({ ingresoEmpleo: 0, recurrentes: [luz], movimientos: [real], hoy: HOY, config });
  assert.equal(con.fijosDelMes, 230_000, 'cuenta el real, no real + estimado');
});

test('un variable sin estimado no reserva nada', () => {
  const agua = rec({ esVariable: true, monto: null, montoEstimado: null });
  const e = calcularEstado({ ingresoEmpleo: 0, recurrentes: [agua], hoy: HOY, config });
  assert.equal(e.fijosDelMes, 0);
});

test('sin techo, un variable sigue sin reservar (idéntico a hoy)', () => {
  const luz = rec({ esVariable: true, monto: null, montoEstimado: 200_000 });
  const e = calcularEstado({ ingresoEmpleo: 4_000_000, recurrentes: [luz], hoy: HOY, config: {} });
  assert.equal(e.fijosDelMes, 0);
});

/* ---- 4. cobro automático ---- */

test('automático: cuenta desde el día 1, antes de su día de cobro', () => {
  const seguro = rec({ nombre: 'Seguro', monto: 150_000, diaDelMes: 25, automatico: true });
  const e = calcularEstado({ ingresoEmpleo: 0, recurrentes: [seguro], hoy: '2026-06-01', config });
  assert.equal(e.fijosDelMes, 150_000);
  const lista = fijosDelMes({ recurrentes: [seguro], hoy: '2026-06-01', config });
  assert.equal(lista.cuentan[0].estado, 'pendiente');
  assert.equal(lista.comprometido, 150_000);
  assert.equal(lista.pagado, 0);
});

test('automático: pasado su día genera el movimiento una sola vez', () => {
  const plan = rec({ nombre: 'Plan celular', monto: 80_000, diaDelMes: 3, automatico: true });
  const r1 = materializarMes([plan], [], 2026, 6, AHORA, config);
  assert.equal(r1.auto.length, 1);
  assert.equal(r1.auto[0].monto, 80_000);
  assert.equal(r1.auto[0].automatico, true);
  assert.equal(r1.auto[0].esFijo, true);
  assert.equal(r1.auto[0].recurrenteId, plan.id);
  assert.equal(r1.auto[0].fecha, '2026-06-03');

  const r2 = materializarMes([plan], r1.auto, 2026, 6, AHORA, config);
  assert.equal(r2.auto.length, 0, 'segunda corrida no duplica');

  const lista = fijosDelMes({ recurrentes: [plan], movimientos: r1.auto, hoy: HOY, config });
  assert.equal(lista.cuentan[0].estado, 'automatico');
});

test('automático: usa la excepción del mes y, si es variable, el estimado', () => {
  const a = rec({ nombre: 'Plan celular', monto: 80_000, diaDelMes: 3, automatico: true, excepciones: { '2026-06': { monto: 90_000 } } });
  const b = rec({ nombre: 'Gimnasio', esVariable: true, monto: null, montoEstimado: 60_000, diaDelMes: 4, automatico: true });
  const r = materializarMes([a, b], [], 2026, 6, AHORA, config);
  assert.deepEqual(r.auto.map((m) => m.monto).sort(), [60_000, 90_000]);
  assert.equal(r.porConfirmar.length, 0);
});

test('automático: no duplica si ya hay un cargo emparejado (y lo enlaza)', () => {
  const plan = rec({ nombre: 'Plan celular', monto: 80_000, diaDelMes: 3, automatico: true, categoria: 'servicios' });
  const importado = mov('2026-06-03', 80_000, { comercio: 'Plan celular', categoria: 'servicios' });
  const r = materializarMes([plan], [importado], 2026, 6, AHORA, config);
  assert.equal(r.auto.length, 0);
  assert.deepEqual(r.vinculos, [{ movId: importado.id, recurrenteId: plan.id }]);

  // y el techo lo cuenta una sola vez (el cargo existente, no además la reserva)
  const e = calcularEstado({ ingresoEmpleo: 0, recurrentes: [plan], movimientos: [importado], hoy: HOY, config });
  assert.equal(e.fijosDelMes + e.variableGastado, 80_000);
});

test('automático solo se genera con techo activo', () => {
  const plan = rec({ monto: 80_000, diaDelMes: 3, automatico: true, modo: 'confirmar' });
  const r = materializarMes([plan], [], 2026, 6, AHORA, {});
  assert.equal(r.auto.length, 0);
  assert.equal(r.porConfirmar.length, 1);
  assert.equal(r.porConfirmar[0].automatico, undefined);
});

/* ---- 5. compromiso de solo este mes ---- */

test('un compromiso puntual aplica solo en su mes', () => {
  const matricula = rec({ nombre: 'Matrícula', monto: 500_000, diaDelMes: 15, soloMes: '2026-06' });
  assert.equal(matricula.soloMes, '2026-06');
  const junio = calcularEstado({ ingresoEmpleo: 0, recurrentes: [matricula], hoy: HOY, config });
  assert.equal(junio.fijosDelMes, 500_000);
  const julio = calcularEstado({ ingresoEmpleo: 0, recurrentes: [matricula], hoy: '2026-07-10', config });
  assert.equal(julio.fijosDelMes, 0);

  assert.equal(fijosDelMes({ recurrentes: [matricula], hoy: HOY, config }).cuentan.length, 1);
  assert.equal(fijosDelMes({ recurrentes: [matricula], hoy: '2026-07-10', config }).cuentan.length, 0);

  const t = new Date(2026, 5, 20);
  assert.equal(materializarMes([matricula], [], 2026, 6, t, config).porConfirmar.length, 1);
  assert.equal(materializarMes([matricula], [], 2026, 7, new Date(2026, 6, 20), config).porConfirmar.length, 0);
});

test('el puntual aparece marcado en la tarjeta', () => {
  const matricula = rec({ nombre: 'Matrícula', monto: 500_000, soloMes: '2026-06' });
  assert.equal(fijosDelMes({ recurrentes: [matricula], hoy: HOY, config }).cuentan[0].puntual, true);
});

/* ---- 6. ámbito en recurrentes ---- */

test('ámbito del recurrente: solo personal cuenta; el resto se lista aparte', () => {
  const personal = rec({ nombre: 'Arriendo', monto: 1_000_000 });
  const negocio = rec({ nombre: 'Bodega', monto: 400_000, ambito: 'negocio' });
  assert.equal(personal.ambito, 'personal');
  const e = calcularEstado({ ingresoEmpleo: 0, recurrentes: [personal, negocio], hoy: HOY, config });
  assert.equal(e.fijosDelMes, 1_000_000);

  const l = fijosDelMes({ recurrentes: [personal, negocio], hoy: HOY, config });
  assert.equal(l.cuentan.length, 1);
  assert.equal(l.noCuentan.length, 1);
  assert.equal(l.noCuentan[0].nombre, 'Bodega');
  assert.equal(l.comprometido, 1_000_000);
});

test('el movimiento materializado hereda el ámbito del recurrente', () => {
  const negocio = rec({ nombre: 'Bodega', monto: 400_000, ambito: 'negocio', modo: 'auto' });
  const r = materializarMes([negocio], [], 2026, 6, AHORA, config);
  assert.equal(r.auto[0].ambito, 'negocio');
  const e = calcularEstado({ ingresoEmpleo: 0, recurrentes: [negocio], movimientos: r.auto, hoy: HOY, config });
  assert.equal(e.fijosDelMes, 0);
});

test('ámbito inválido en un recurrente cae a personal', () => {
  assert.equal(rec({ ambito: 'raro' }).ambito, 'personal');
});

/* ---- estados de la tarjeta ---- */

test('un fijo pagado muestra el monto real y suma a pagado', () => {
  const arriendo = rec({ monto: 1_000_000 });
  const luz = rec({ nombre: 'Servicio de luz', esVariable: true, monto: null, montoEstimado: 200_000, diaDelMes: 20 });
  const pagoLuz = mov('2026-06-08', 230_000, { esFijo: true, recurrenteId: luz.id });
  const l = fijosDelMes({ recurrentes: [arriendo, luz], movimientos: [pagoLuz], hoy: HOY, config });
  const itemLuz = l.cuentan.find((i) => i.nombre === 'Servicio de luz');
  assert.equal(itemLuz.estado, 'pagado');
  assert.equal(itemLuz.monto, 230_000);
  assert.equal(itemLuz.estimado, false);
  assert.equal(l.comprometido, 1_230_000);
  assert.equal(l.pagado, 230_000);
  assert.equal(l.pendiente, 1_000_000);
});

test('sin techo la tarjeta no está activa', () => {
  assert.equal(fijosDelMes({ recurrentes: [rec()], hoy: HOY, config: {} }).activo, false);
});

/* ---- 1. gráfica respetando ámbito ---- */

test('con techo, la gráfica de 10 días y la línea de hoy solo suman lo que cuenta', () => {
  const movs = [
    mov(HOY, 50_000, { esFijo: false }),
    mov(HOY, 70_000, { esFijo: false, ambito: 'negocio' }),
    mov(HOY, 90_000, { esFijo: false, categoria: 'creditos' }),
    crearMovimiento({ fecha: HOY, monto: 1_000_000, tipo: 'ingreso', cuenta: 'Efectivo' }),
  ];
  const dias = gastoUltimosDias(movs, AHORA, 10, config);
  assert.equal(dias[dias.length - 1], 50_000);
  const m = metricaHoy(movs, AHORA, config);
  assert.equal(m.gasto, 50_000);
  assert.equal(m.n, 1);
  assert.equal(m.ingreso, 0);
});

test('sin techo, la gráfica y la línea de hoy son las de siempre', () => {
  const movs = [
    mov(HOY, 50_000, { esFijo: false }),
    mov(HOY, 70_000, { esFijo: false, ambito: 'negocio' }),
    mov(HOY, 90_000, { esFijo: true }),
    crearMovimiento({ fecha: HOY, monto: 1_000_000, tipo: 'ingreso', cuenta: 'Efectivo' }),
  ];
  const dias = gastoUltimosDias(movs, AHORA, 10, {});
  assert.equal(dias[dias.length - 1], 120_000, 'variables de cualquier ámbito, sin fijos');
  const m = metricaHoy(movs, AHORA, {});
  assert.equal(m.n, 4);
  assert.equal(m.neto, 1_000_000 - 210_000);
});

/* ---- 8. compatibilidad y respaldo ---- */

test('un recurrente viejo sin campos nuevos se comporta como antes y es personal', () => {
  const viejo = { id: 'r1', nombre: 'Arriendo', esVariable: false, monto: 1_000_000, montoEstimado: null,
    diaDelMes: 5, categoria: 'vivienda', cuenta: 'Efectivo', modo: 'confirmar', activo: true, excepciones: {} };
  const e = calcularEstado({ ingresoEmpleo: 0, recurrentes: [viejo], hoy: HOY, config });
  assert.equal(e.fijosDelMes, 1_000_000);
  const r = materializarMes([viejo], [], 2026, 6, AHORA, config);
  assert.equal(r.porConfirmar.length, 1);
  assert.equal(r.porConfirmar[0].ambito, 'personal');
});

test('el respaldo conserva ámbito, automático y soloMes del recurrente', () => {
  const r = rec({ ambito: 'terceros', automatico: true, soloMes: '2026-06' });
  const b = serializar({ recurrentes: [r], movimientos: [mov(HOY, 1_000, { automatico: true })] });
  const vuelta = JSON.parse(JSON.stringify(b)).datos.recurrentes[0];
  assert.equal(vuelta.ambito, 'terceros');
  assert.equal(vuelta.automatico, true);
  assert.equal(vuelta.soloMes, '2026-06');
  assert.equal(JSON.parse(JSON.stringify(b)).datos.movimientos[0].automatico, true);
});

test('borrar un cobro automático lo salta ese mes y no reaparece', () => {
  const rec = { id: 'r1', activo: true, automatico: true, monto: 50000, dia: 1, nombre: 'Servicio', categoria: 'servicios' };
  const mov = { id: 'm1', fecha: '2026-03-01', monto: 50000, automatico: true, recurrenteId: 'r1' };
  const act = saltoPorBorrado(rec, mov);
  assert.equal(act.excepciones['2026-03'].saltar, true);
  assert.equal(rec.excepciones, undefined);
  assert.equal(saltoPorBorrado(rec, { ...mov, automatico: false }), null);
  assert.equal(saltoPorBorrado(rec, { ...mov, recurrenteId: 'otro' }), null);
  const r = materializarMes([act], [], 2026, 3, new Date('2026-03-10T12:00:00'), { techoMensual: 1000000 });
  assert.equal(r.auto.length, 0);
});

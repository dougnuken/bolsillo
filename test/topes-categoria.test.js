/* ============================================================
   olbo · test/topes-categoria.test.js
   Topes por categoría con techo mensual: gastado, reservado (informativo), te quedan = tope − gastado,
   exceso, repartido/sin repartir y compatibilidad sin techo. Cifras ficticias.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import { topesPorCategoria, topeDeCategoria, repartoTecho, textoTopeVivo } from '../js/topes.js';
import { materializarMes } from '../js/recurring.js';
import { crearMovimiento, crearRecurrente } from '../js/model.js';

const HOY = '2026-06-10';
const config = { techoMensual: 5_000_000, presupuestos: { supermercado: 1_400_000, ocio: 300_000 } };
const mov = (fecha, monto, over = {}) => crearMovimiento({ fecha, monto, tipo: 'gasto', cuenta: 'Efectivo', categoria: 'supermercado', ...over });
const rec = (over = {}) => crearRecurrente({
  nombre: 'Mercado fijo', monto: 200_000, diaDelMes: 20, categoria: 'supermercado', cuenta: 'Efectivo', ...over,
});
const t = (args, id = 'supermercado') => topesPorCategoria({ hoy: HOY, config, ...args }).topes.find((x) => x.categoriaId === id);

test('supermercado: tope 1.400.000, gasto 800.000, te quedan 600.000', () => {
  const r = t({ movimientos: [mov('2026-06-09', 800_000)] });
  assert.equal(r.gastado, 800_000);
  assert.equal(r.reservado, 0);
  assert.equal(r.teQuedan, 600_000);
  assert.equal(r.excedido, 0);
  assert.equal(r.porDia, Math.round(600_000 / 21)); // 21 días: hoy cuenta
});

test('un fijo pendiente se informa como reservado pero NO resta de te quedan', () => {
  const r = t({ movimientos: [mov('2026-06-09', 800_000)], recurrentes: [rec()] });
  assert.equal(r.reservado, 200_000);
  assert.equal(r.teQuedan, 600_000);
  assert.equal(r.usado, 800_000 / 1_400_000);
});

test('categoría con fijo pendiente y sin gasto: barra vacía y te quedan = tope', () => {
  const r = t({ recurrentes: [rec({ monto: 1_000_000 })] });
  assert.equal(r.reservado, 1_000_000);
  assert.equal(r.gastado, 0);
  assert.equal(r.usado, 0);
  assert.equal(r.teQuedan, 1_400_000);
  assert.equal(r.color, 'verde');
});

test('gasto mayor al tope: excedido = gastado - tope', () => {
  const r = t({ movimientos: [mov('2026-06-09', 1_650_000)] });
  assert.equal(r.excedido, 250_000);
  assert.equal(r.teQuedan, -250_000);
  assert.equal(r.color, 'rojo');
  assert.equal(r.porDia, 0);
});

test('un fijo variable reserva su estimado', () => {
  const v = rec({ esVariable: true, monto: null, montoEstimado: 150_000 });
  assert.equal(t({ recurrentes: [v] }).reservado, 150_000);
});

test('al registrarse el fijo deja de estar reservado y pasa a gastado (sin doble conteo)', () => {
  const r0 = rec();
  const movs = [mov('2026-06-09', 800_000)];
  const real = mov('2026-06-08', 200_000, { esFijo: true, recurrenteId: r0.id });
  const r = t({ movimientos: [...movs, real], recurrentes: [r0] });
  assert.equal(r.reservado, 0);
  assert.equal(r.gastado, 1_000_000);
  assert.equal(r.teQuedan, 400_000);
});

test('materializado por el sistema tampoco se cuenta doble', () => {
  const r0 = rec({ diaDelMes: 5 });
  const { nuevos } = (() => {
    const out = materializarMes([r0], [], 2026, 6, new Date(2026, 5, 10), config);
    return { nuevos: Array.isArray(out) ? out : (out.movimientos || out.nuevos || []) };
  })();
  const r = t({ movimientos: nuevos, recurrentes: [r0] });
  assert.equal(r.gastado + r.reservado, 200_000);
});

test('lo no personal, los créditos y otros meses no cuentan', () => {
  const r = t({
    movimientos: [
      mov('2026-06-09', 100_000, { ambito: 'negocio' }),
      mov('2026-06-09', 100_000, { creditoId: 'c1' }),
      mov('2026-05-20', 100_000),
      mov('2026-06-09', 100_000, { tipo: 'ingreso' }),
    ],
    recurrentes: [rec({ ambito: 'negocio' })],
  });
  assert.equal(r.gastado, 0);
  assert.equal(r.reservado, 0);
  assert.equal(r.teQuedan, 1_400_000);
});

test('exceso: te quedan negativo, excedido positivo, porDia 0 y rojo', () => {
  const r = t({ movimientos: [mov('2026-06-09', 1_500_000)] });
  assert.equal(r.teQuedan, -100_000);
  assert.equal(r.excedido, 100_000);
  assert.equal(r.porDia, 0);
  assert.equal(r.color, 'rojo');
});

test('escala de color: verde, ámbar >85%, rojo >100%', () => {
  assert.equal(t({ movimientos: [mov('2026-06-09', 700_000)] }).color, 'verde');
  assert.equal(t({ movimientos: [mov('2026-06-09', 1_300_000)] }).color, 'ambar');
});

test('repartido y sin repartir; negativo si los topes pasan el techo', () => {
  const r = topesPorCategoria({ hoy: HOY, config });
  assert.equal(r.repartido, 1_700_000);
  assert.equal(r.sinRepartir, 3_300_000);
  assert.equal(r.superaTecho, false);
  const pasa = repartoTecho({ techoMensual: 1_000_000, presupuestos: { a: 700_000, b: 500_000 } });
  assert.equal(pasa.sinRepartir, -200_000);
});

test('orden: por tope descendente, empate por id', () => {
  const r = topesPorCategoria({ hoy: HOY, config, movimientos: [mov('2026-06-09', 280_000, { categoria: 'ocio' }), mov('2026-06-09', 100_000)] });
  assert.deepEqual(r.topes.map((x) => x.categoriaId), ['supermercado', 'ocio']);
  const e = topesPorCategoria({ hoy: HOY, config: { techoMensual: 5_000_000, presupuestos: { b: 100, a: 100, c: 200 } } });
  assert.deepEqual(e.topes.map((x) => x.categoriaId), ['c', 'a', 'b']);
});

test('editar un movimiento no lo cuenta dos veces (excluirId)', () => {
  const m = mov('2026-06-09', 800_000);
  assert.equal(t({ movimientos: [m], excluirId: m.id }).gastado, 0);
});

test('sin techo: inactivo y sin cifras', () => {
  const r = topesPorCategoria({ hoy: HOY, config: { presupuestos: config.presupuestos }, movimientos: [mov('2026-06-09', 800_000)] });
  assert.equal(r.activo, false);
  assert.deepEqual(r.topes, []);
  assert.equal(topeDeCategoria({ hoy: HOY, config: {} }, 'supermercado'), null);
});

test('categoría sin tope: topeDeCategoria devuelve null', () => {
  assert.equal(topeDeCategoria({ hoy: HOY, config }, 'ropa'), null);
});

test('gastadoTotal y sinTope: gasto en categorías sin tope, mayor primero', () => {
  const r = topesPorCategoria({ hoy: HOY, config, movimientos: [
    mov('2026-06-09', 100_000), mov('2026-06-09', 50_000, { categoria: 'ocio' }),
    mov('2026-06-09', 30_000, { categoria: 'salud' }), mov('2026-06-09', 70_000, { categoria: 'hogar' }),
  ] });
  assert.equal(r.gastadoTotal, 250_000);
  assert.deepEqual(r.sinTope, [{ categoriaId: 'hogar', gastado: 70_000 }, { categoriaId: 'salud', gastado: 30_000 }]);
});

/* ---- quincenas (config.quincenas) ---- */
const cfgQ = { techoMensual: 5_000_000, presupuestos: { supermercado: 2_000_000, ocio: 300_000 }, quincenas: { supermercado: true } };
const tq = (hoy, movimientos, id = 'supermercado') => topesPorCategoria({ hoy, config: cfgQ, movimientos }).topes.find((x) => x.categoriaId === id);

test('quincena día 10, gastado menor a la mitad: te quedan de la 1ª, sin adelanto', () => {
  const r = tq('2026-06-10', [mov('2026-06-05', 600_000)]);
  assert.deepEqual(r.quincena, { activa: true, mitad: 1_000_000, enPrimera: true, quedanPrimera: 400_000, adelanto: 0 });
  assert.equal(r.color, 'verde');
  assert.equal(r.teQuedan, 1_400_000);
});

test('quincena día 10, gastado mayor a la mitad: ámbar y adelanto', () => {
  const r = tq('2026-06-10', [mov('2026-06-05', 1_150_000)]);
  assert.equal(r.quincena.adelanto, 150_000);
  assert.equal(r.quincena.quedanPrimera, -150_000);
  assert.equal(r.color, 'ambar');
});

test('quincena día 10, pasado del tope entero: sigue rojo', () => {
  assert.equal(tq('2026-06-10', [mov('2026-06-05', 2_100_000)]).color, 'rojo');
});

test('quincena día 20: se comporta normal (sin aviso de adelanto)', () => {
  const r = tq('2026-06-20', [mov('2026-06-05', 1_150_000)]);
  assert.equal(r.quincena.enPrimera, false);
  assert.equal(r.quincena.adelanto, 0);
  assert.equal(r.quincena.quedanPrimera, null);
  assert.equal(r.color, 'verde');
});

test('categoría sin quincena: sin cambios (quincena null, color normal)', () => {
  const r = tq('2026-06-10', [mov('2026-06-05', 200_000, { categoria: 'ocio' })], 'ocio');
  assert.equal(r.quincena, null);
  assert.equal(r.color, 'verde');
  assert.equal(r.teQuedan, 100_000);
});

test('textoTopeVivo: 1ª quincena dice cuánto queda para la quincena y avisa el adelanto', () => {
  const fmt = (n) => '$' + n;
  const r = tq('2026-06-10', [mov('2026-06-05', 600_000)]);
  assert.equal(textoTopeVivo(r, 0, 'Súper', fmt).texto, 'Te quedan $400000 para la 1ª quincena en Súper');
  assert.equal(textoTopeVivo(r, 100_000, 'Súper', fmt).texto, 'Te quedan $300000 para la 1ª quincena en Súper');
  const a = textoTopeVivo(r, 500_000, 'Súper', fmt);
  assert.equal(a.texto, 'Con este gasto te adelantas $100000 de la 2ª quincena en Súper');
  assert.equal(a.cls, ' topes-viva--ambar');
  const ya = tq('2026-06-10', [mov('2026-06-05', 1_150_000)]);
  assert.equal(textoTopeVivo(ya, 0, 'Súper', fmt).texto, 'Ya te adelantaste $150000 de la 2ª quincena en Súper');
  const d20 = tq('2026-06-20', [mov('2026-06-05', 600_000)]);
  assert.equal(textoTopeVivo(d20, 0, 'Súper', fmt).texto, 'Te quedan $1400000 en Súper este mes');
  assert.equal(textoTopeVivo(r, 1_500_000, 'Súper', fmt).cls, ' topes-viva--rojo');
});

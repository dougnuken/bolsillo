/* ============================================================
   olbo · test/techo-mensual.test.js
   Modo techo mensual: base = techo − fijos que cuentan (sin créditos),
   solo lo `personal` cuenta, proyección y disponible por día, y que SIN
   techo el resultado sea idéntico al de siempre. Cifras ficticias.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularEstado, cuentaParaTecho } from '../js/budget.js';
import { crearMovimiento, crearRecurrente, crearCredito, crearConfig, AMBITOS } from '../js/model.js';
import { serializar, fusionarConfig } from '../js/backup.js';

const gasto = (fecha, monto, over = {}) => crearMovimiento({ fecha, monto, tipo: 'gasto', cuenta: 'Efectivo', ...over });
const fijo = (fecha, monto, over = {}) => gasto(fecha, monto, { esFijo: true, ...over });
const HOY = '2026-06-10'; // junio: 30 días, avance = 1/3, restantes = 21
const config = { techoMensual: 3_000_000 };

test('baseVariable con techo = techo − fijos que cuentan, sin créditos', () => {
  const movimientos = [
    fijo('2026-06-02', 1_000_000, { categoria: 'vivienda' }),
    fijo('2026-06-03', 400_000, { categoria: 'creditos', creditoId: 'c1' }),
    crearMovimiento({ fecha: '2026-06-04', monto: 300_000, tipo: 'pago_credito', cuenta: 'Efectivo', creditoId: 'c1' }),
  ];
  const creditos = [crearCredito({ id: 'c1', entidad: 'Banco Demo', producto: 'Libre', cuotaMensual: 400_000 })];
  const e = calcularEstado({ ingresoEmpleo: 0, movimientos, creditos, hoy: HOY, config });
  assert.equal(e.modoTecho, true);
  assert.equal(e.configurado, true);
  assert.equal(e.fijosDelMes, 1_000_000);
  assert.equal(e.baseVariable, 2_000_000);
  assert.equal(e.fijosCreditos, 0);
});

test('las cuotas abstractas de créditos activos no entran con techo', () => {
  const creditos = [crearCredito({ entidad: 'Banco Demo', producto: 'Libre', cuotaMensual: 850_000 })];
  const e = calcularEstado({ ingresoEmpleo: 0, creditos, hoy: HOY, config });
  assert.equal(e.fijosDelMes, 0);
  assert.equal(e.baseVariable, 3_000_000);
});

test('recurrentes exactos pendientes cuentan, los de categoría créditos no', () => {
  const recurrentes = [
    crearRecurrente({ nombre: 'Arriendo', monto: 1_200_000, diaDelMes: 5, categoria: 'vivienda', cuenta: 'Efectivo' }),
    crearRecurrente({ nombre: 'Cuota', monto: 500_000, diaDelMes: 5, categoria: 'creditos', cuenta: 'Efectivo' }),
  ];
  const e = calcularEstado({ ingresoEmpleo: 0, recurrentes, hoy: HOY, config });
  assert.equal(e.fijosDelMes, 1_200_000);
});

test('solo el ámbito personal cuenta; sin ámbito = personal', () => {
  const movimientos = [
    gasto('2026-06-05', 100_000),                          // sin ámbito → personal
    gasto('2026-06-05', 100_000, { ambito: 'personal' }),
    ...AMBITOS.filter((a) => a !== 'personal').map((a) => gasto('2026-06-05', 50_000, { ambito: a })),
    fijo('2026-06-05', 70_000, { ambito: 'negocio' }),
  ];
  const e = calcularEstado({ ingresoEmpleo: 0, movimientos, hoy: HOY, config });
  assert.equal(e.variableGastado, 200_000);
  assert.equal(e.fijosDelMes, 0);
  assert.equal(e.gastadoQueCuenta, 200_000);
  // y un movimiento viejo (sin el campo) también cuenta
  const viejo = { ...gasto('2026-06-05', 10_000) };
  delete viejo.ambito;
  assert.equal(cuentaParaTecho(viejo), true);
  assert.equal(cuentaParaTecho(gasto('2026-06-05', 10_000, { ambito: 'excluido' })), false);
  assert.equal(cuentaParaTecho(gasto('2026-06-05', 10_000, { creditoId: 'x' })), false);
});

test('el gasto por categoría con techo excluye lo no-personal', () => {
  const movimientos = [
    gasto('2026-06-05', 100_000, { categoria: 'mercado' }),
    gasto('2026-06-05', 900_000, { categoria: 'mercado', ambito: 'terceros' }),
  ];
  const e = calcularEstado({ ingresoEmpleo: 0, movimientos, hoy: HOY, config: { ...config, presupuestos: { mercado: 200_000 } } });
  const fila = e.porCategoria.find((f) => f.categoriaId === 'mercado');
  assert.equal(fila.total, 100_000);
  assert.equal(fila.color, 'verde');
});

test('proyección, disponible y disponible por día', () => {
  const movimientos = [
    fijo('2026-06-02', 1_000_000),
    gasto('2026-06-05', 500_000),
  ];
  const e = calcularEstado({ ingresoEmpleo: 0, movimientos, hoy: HOY, config });
  assert.equal(e.gastadoQueCuenta, 1_500_000);
  assert.equal(e.disponibleRestante, 1_500_000);
  assert.equal(e.saldoDisponible, 1_500_000);
  assert.equal(e.proyeccionTotal, 1_000_000 + 1_500_000);   // variable 500k / (1/3)
  assert.equal(e.proyeccionVsTecho, -500_000);
  assert.equal(e.disponiblePorDia, Math.round(1_500_000 / 21));
});

test('umbrales del semáforo con techo: verde, ámbar, rojo', () => {
  // base 3.000.000 sin fijos; día 10 de 30 → ritmo 1/3 es la línea
  const c = (v) => calcularEstado({ ingresoEmpleo: 0, movimientos: [gasto('2026-06-05', v)], hoy: HOY, config }).color;
  assert.equal(c(900_000), 'verde');    // razón 0.9
  assert.equal(c(1_200_000), 'ambar');  // razón 1.2
  assert.equal(c(1_500_000), 'rojo');   // razón 1.5 > 1.25
  assert.equal(c(3_000_000), 'rojo');   // ritmo ≥ 1
});

test('si los fijos igualan o superan el techo: rojo sin dividir por cero y nunca negativo por día', () => {
  const movimientos = [fijo('2026-06-02', 3_500_000)];
  const e = calcularEstado({ ingresoEmpleo: 0, movimientos, hoy: HOY, config });
  assert.equal(e.color, 'rojo');
  assert.equal(e.ritmo, null);
  assert.equal(e.fijosSuperanIngreso, true);
  assert.equal(e.disponiblePorDia, 0);
});

test('aviso cuando la suma de presupuestos por categoría supera el techo', () => {
  const cfg = { ...config, presupuestos: { mercado: 2_000_000, transporte: 1_500_000 } };
  const e = calcularEstado({ ingresoEmpleo: 0, hoy: HOY, config: cfg });
  assert.equal(e.sumaPresupuestos, 3_500_000);
  assert.equal(e.presupuestosSuperanTecho, true);
  const ok = calcularEstado({ ingresoEmpleo: 0, hoy: HOY, config: { ...config, presupuestos: { mercado: 1_000_000 } } });
  assert.equal(ok.presupuestosSuperanTecho, false);
});

test('SIN techo el resultado es idéntico al de siempre (aunque haya ámbitos)', () => {
  const movimientos = [
    gasto('2026-06-05', 400_000),
    gasto('2026-06-06', 100_000, { ambito: 'terceros' }),
    fijo('2026-06-02', 1_000_000),
  ];
  const args = { ingresoEmpleo: 4_000_000, movimientos, hoy: HOY };
  const sin = calcularEstado({ ...args, config: {} });
  const nulo = calcularEstado({ ...args, config: { techoMensual: null } });
  assert.deepEqual(nulo, sin);
  assert.equal(sin.modoTecho, undefined);
  assert.equal(sin.baseVariable, 3_000_000);
  assert.equal(sin.variableGastado, 500_000); // el modo normal no filtra por ámbito
});

test('crearMovimiento: ámbito por defecto personal, inválido cae a personal', () => {
  assert.equal(gasto('2026-06-05', 1000).ambito, 'personal');
  assert.equal(gasto('2026-06-05', 1000, { ambito: 'negocio' }).ambito, 'negocio');
  assert.equal(gasto('2026-06-05', 1000, { ambito: 'raro' }).ambito, 'personal');
});

test('config: techoMensual nace en null (sin valor por defecto) y solo acepta enteros > 0', () => {
  assert.equal(crearConfig({}).techoMensual, null);
  assert.equal(crearConfig({ techoMensual: 2_000_000 }).techoMensual, 2_000_000);
  assert.equal(crearConfig({ techoMensual: -5 }).techoMensual, null);
  assert.equal(crearConfig({ techoMensual: 1.5 }).techoMensual, null);
});

test('respaldo: el ámbito y el techo viajan en el export/import', () => {
  const m = gasto('2026-06-05', 1000, { ambito: 'reembolsable' });
  const b = serializar({ movimientos: [m], config: crearConfig({ techoMensual: 2_000_000 }) });
  assert.equal(b.datos.movimientos[0].ambito, 'reembolsable');
  const fusion = fusionarConfig({ id: 'config' }, b.datos.config);
  assert.equal(fusion.techoMensual, 2_000_000);
});

test('gastado/disponible = solo gasto reportado: un fijo pendiente NO suma', () => {
  const rec = crearRecurrente({ nombre: 'Pensión', monto: 1_000_000, diaDelMes: 28, categoria: 'colegio', cuenta: 'Efectivo' });
  const e = calcularEstado({ ingresoEmpleo: 0, movimientos: [gasto('2026-06-05', 200_000)], recurrentes: [rec], hoy: HOY, config });
  assert.equal(e.fijosDelMes, 1_000_000);              // comprometido (semáforo)
  assert.equal(e.gastadoQueCuenta, 200_000);           // reportado
  assert.equal(e.gastadoComprometido, 1_200_000);
  assert.equal(e.disponibleRestante, 2_800_000);
  assert.equal(e.saldoDisponible, 2_800_000);
  assert.equal(e.disponiblePorDia, Math.round(2_800_000 / 21));
});

test('un fijo ya registrado sí cuenta como gastado', () => {
  const e = calcularEstado({ ingresoEmpleo: 0, movimientos: [fijo('2026-06-02', 1_000_000), gasto('2026-06-05', 200_000)], hoy: HOY, config });
  assert.equal(e.gastadoQueCuenta, 1_200_000);
});

test('proyección al cierre: oculta los días 1–7, visible desde el 8', () => {
  const mov = [gasto('2026-06-01', 100_000)];
  assert.equal(calcularEstado({ ingresoEmpleo: 0, movimientos: mov, hoy: '2026-06-02', config }).mostrarProyeccion, false);
  assert.equal(calcularEstado({ ingresoEmpleo: 0, movimientos: mov, hoy: '2026-06-07', config }).mostrarProyeccion, false);
  assert.equal(calcularEstado({ ingresoEmpleo: 0, movimientos: mov, hoy: '2026-06-08', config }).mostrarProyeccion, true);
  assert.equal(calcularEstado({ ingresoEmpleo: 0, movimientos: mov, hoy: '2026-06-10', config }).mostrarProyeccion, true);
});

/* ============================================================
   olbo · views/cfg-techo.js
   Techo mensual de gasto (opcional) → config.techoMensual.
   Para quien no tiene sueldo: el semáforo mide el gasto de sostenimiento
   contra este tope. Vacío = el semáforo sigue usando el sueldo.
   El valor lo escribe el usuario y vive solo en su dispositivo.
   ============================================================ */

import { getConfig, saveConfig } from '../db.js';
import { parseCOP, formatCOP } from '../money.js';
import { toast } from '../toast.js';
import { esc } from '../html.js';
import { hojaNav, cabecera, bindCabecera, notaCfg } from './cfg-sheet.js';

/**
 * Abre la hoja del techo mensual.
 * @param {{onSaved?: () => void}} [opts]
 */
export async function abrirTecho({ onSaved } = {}) {
  let config = null;
  try {
    config = await getConfig();
  } catch (err) {
    console.warn('[olbo] no se pudo leer el techo mensual:', err);
    toast('No se pudo abrir la configuración');
    return;
  }

  const actual = Number.isInteger(config.techoMensual) && config.techoMensual > 0 ? config.techoMensual : null;

  return hojaNav((api) => {
    const html = `
      ${cabecera('Techo mensual', { sub: 'Cuánto puedes gastar al mes en tu día a día.' })}

      <label class="field">
        <span class="field__label">Techo del mes</span>
        <input class="field__input" id="techo-monto" type="text" data-monto inputmode="numeric" autocomplete="off"
          placeholder="Sin techo" value="${esc(actual ? formatCOP(actual).replace('$', '') : '')}" />
        <span class="sueldo-hint">Con techo, Hoy te dice cuánto llevas, cuánto te queda y cuánto puedes gastar por día. Déjalo vacío para volver a medir contra tu sueldo.</span>
      </label>

      ${notaCfg('Cuentan los gastos <strong>personales</strong> (fijos y variables). <strong>No cuentan</strong> las cuotas ni los pagos de créditos, ni lo que marques como negocio, de otra persona, reembolsable o no contar.')}

      <button type="button" class="btn btn--primary btn--block btn--save" data-act="guardar">Guardar techo</button>`;

    api.pintar(html, (panel) => {
      bindCabecera(panel, { cerrar: () => api.cerrar() });

      panel.querySelector('[data-act="guardar"]').addEventListener('click', async () => {
        const input = panel.querySelector('#techo-monto');
        const bruto = (input.value || '').trim();
        let techoMensual = null;
        if (bruto !== '') {
          techoMensual = parseCOP(bruto);
          if (!Number.isInteger(techoMensual) || techoMensual <= 0) {
            toast('Escribe un monto válido para el techo');
            input.focus();
            return;
          }
        }
        try {
          await saveConfig({ techoMensual });
          toast(techoMensual ? 'Techo guardado' : 'Techo apagado');
          if (typeof onSaved === 'function') onSaved();
          api.cerrar(true);
        } catch (err) {
          toast('No se pudo guardar: ' + err.message, { icono: false });
        }
      });
    });
  });
}

/* ============================================================
   Bolsillo · views/cfg-presupuestos.js
   Presupuesto mensual OPCIONAL por categoría → config.presupuestos.
   + config.quincenas (tope dividido en 2 quincenas, opcional).
   budget.js ya los usa para colorear el desglose de "En qué se va".
   ============================================================ */

import { getConfig, saveConfig } from '../db.js';
import { catalogo } from '../categories.js';
import { parseCOP, formatCOP } from '../money.js';
import { toast } from '../toast.js';
import { esc } from '../html.js';
import { hojaNav, cabecera, bindCabecera, notaCfg } from './cfg-sheet.js';

/**
 * Abre la hoja de presupuestos por categoría.
 * @param {{onSaved?: () => void}} [opts]
 */
export async function abrirPresupuestos({ onSaved } = {}) {
  let config = null;
  try {
    config = await getConfig();
  } catch (err) {
    console.warn('[Bolsillo] no se pudieron leer los presupuestos:', err);
    toast('No se pudieron cargar los presupuestos');
    return;
  }

  const actuales = config.presupuestos || {};
  const quincenas = config.quincenas || {};
  const techo = Number.isInteger(config.techoMensual) && config.techoMensual > 0 ? config.techoMensual : null;

  return hojaNav((api) => {
    const filas = catalogo().map((c) => {
      const v = actuales[c.id];
      const tiene = Number.isInteger(v) && v > 0;
      const qId = `presu-q-${esc(c.id)}`;
      return `
        <div class="cfg-presu-item">
          <label class="cfg-presu">
            <span class="cfg-presu__ic ${esc(c.cls)}">${c.icon}</span>
            <span class="cfg-presu__label">${esc(c.label)}</span>
            <input class="field__input cfg-presu__input" type="text" data-monto inputmode="numeric" autocomplete="off"
              data-cat="${esc(c.id)}" placeholder="Sin tope"
              value="${esc(tiene ? formatCOP(v).replace('$', '') : '')}" />
          </label>
          <label class="cfg-presu__q" for="${qId}"${tiene ? '' : ' hidden'}>
            <input type="checkbox" class="cfg-presu__qcheck" id="${qId}" data-quincena="${esc(c.id)}"${quincenas[c.id] === true ? ' checked' : ''} />
            <span>Dividir en 2 quincenas</span>
          </label>
        </div>`;
    }).join('');

    const html = `
      ${cabecera('Presupuestos por categoría')}
      ${techo ? `<p class="cfg-presu-reparto" data-reparto role="status"></p>` : ''}
      ${notaCfg('Opcional. Si le pones tope a una categoría, olbo te avisa cuando te acercas. Déjalo vacío para no ponerle límite.')}
      <div class="cfg-presu-list">${filas}</div>
      ${techo ? `<p class="sueldo-hint cfg-presu-aviso" data-aviso hidden></p>` : ''}
      <button type="button" class="btn btn--primary btn--block btn--save" data-act="guardar">Guardar presupuestos</button>`;

    api.pintar(html, (panel) => {
      bindCabecera(panel, { cerrar: () => api.cerrar() });

      // Con techo mensual activo: aviso en vivo si los topes por categoría suman más que el techo.
      const aviso = panel.querySelector('[data-aviso]');
      const reparto = panel.querySelector('[data-reparto]');
      const revisarSuma = () => {
        if (!aviso) return;
        let suma = 0;
        panel.querySelectorAll('[data-cat]').forEach((i) => {
          const m = parseCOP((i.value || '').trim());
          if (Number.isInteger(m) && m > 0) suma += m;
        });
        if (reparto) {
          const falta = techo - suma;
          reparto.classList.toggle('cfg-presu-reparto--alerta', falta < 0);
          reparto.textContent = falta < 0
            ? `Repartido ${formatCOP(suma)} de ${formatCOP(techo)} · te pasaste por ${formatCOP(-falta)}`
            : `Repartido ${formatCOP(suma)} de ${formatCOP(techo)} · sin repartir ${formatCOP(falta)}`;
        }
        aviso.hidden = !(suma > techo);
        if (suma > techo) {
          aviso.textContent = `Tus topes suman ${formatCOP(suma)}, más que tu techo de ${formatCOP(techo)}. Revisa para que cuadren.`;
        }
      };
      if (aviso) {
        panel.querySelectorAll('[data-cat]').forEach((i) => i.addEventListener('input', revisarSuma));
        revisarSuma();
      }
      // "Dividir en 2 quincenas" solo aparece cuando la categoría tiene tope.
      panel.querySelectorAll('[data-cat]').forEach((i) => i.addEventListener('input', () => {
        const q = panel.querySelector(`[data-quincena="${i.dataset.cat}"]`);
        if (!q) return;
        const m = parseCOP((i.value || '').trim());
        q.closest('.cfg-presu__q').hidden = !(Number.isInteger(m) && m > 0);
      }));

      panel.querySelector('[data-act="guardar"]').addEventListener('click', async () => {
        // Mapa NUEVO: solo entran los topes válidos (>0); el resto se omite.
        const presupuestos = {};
        let invalido = null;
        panel.querySelectorAll('[data-cat]').forEach((input) => {
          const bruto = (input.value || '').trim();
          if (bruto === '') return;
          const monto = parseCOP(bruto);
          if (!Number.isInteger(monto) || monto <= 0) { invalido = invalido || input; return; }
          presupuestos[input.dataset.cat] = monto;
        });

        if (invalido) {
          toast('Revisa el monto marcado: no se entiende');
          invalido.focus();
          return;
        }

        // Quincenas: solo para categorías que quedaron con tope.
        const quincenasNuevas = {};
        panel.querySelectorAll('[data-quincena]').forEach((chk) => {
          if (chk.checked && presupuestos[chk.dataset.quincena]) quincenasNuevas[chk.dataset.quincena] = true;
        });

        try {
          await saveConfig({ presupuestos, quincenas: quincenasNuevas });
          toast('Presupuestos guardados');
          if (typeof onSaved === 'function') onSaved();
          api.cerrar(true);
        } catch (err) {
          toast('No se pudo guardar: ' + err.message, { icono: false });
        }
      });
    });
  });
}

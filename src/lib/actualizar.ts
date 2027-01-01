/* eslint-disable */
// @ts-nocheck
// La app se actualiza sola cuando se publica una versión nueva (pedido de Gian, 28 dic 2026).
// Mira /version.json al volver a la app y cada 10 minutos. Si hay una nueva, recarga:
//   · al volver a la app, o · si quedó a la vista sin que nadie la toque por 2 minutos.
// Nunca con una ventana abierta (reserva, Cotizar, cerrar el día…) ni con algo escrito a medias: espera.
// Nadie vuelve a poner la clave por esta recarga, y todos siguen en la misma pestaña.
const MIA = typeof __FLOW_VERSION__ === 'string' ? __FLOW_VERSION__ : '';
const RETOMA = 'itze-flow-retoma'; // pase de una sola vez para seguir adentro después de recargar
const INTENTO = 'itze-flow-version-intento'; // no recargar dos veces por la misma versión
const QUIETA = 2 * 60e3;

let estado = null; // { tab } de quien está adentro; null = en el login
export const anotarEstado = (e) => { estado = e; };

// Se lee una sola vez, al abrir. Vale un minuto: después, rige la sesión abierta de cada aparato (lib/roles.ts).
export const retoma = (() => {
  try {
    const r = JSON.parse(sessionStorage.getItem(RETOMA) || 'null');
    sessionStorage.removeItem(RETOMA);
    return r && Date.now() - r.t < 60e3 ? r : null;
  } catch { return null; }
})();

const escritos = new Set(); // campos que alguien tocó
function ocupada() {
  if (document.querySelector('[data-tapa], .eq .sheet.on')) return true;
  for (const el of escritos) {
    if (!el.isConnected) escritos.delete(el);
    else if (el.value) return true;
  }
  return false;
}

export function vigilarVersion() {
  if (!MIA || !import.meta.env.PROD) return;
  let nueva = '', toque = Date.now(), mirando = false;
  const mirar = async () => {
    if (mirando || nueva || !navigator.onLine) return;
    mirando = true;
    try {
      const r = await fetch('/version.json', { cache: 'no-store' });
      const { v } = r.ok ? await r.json() : {};
      if (v && v !== MIA && sessionStorage.getItem(INTENTO) !== v) nueva = v;
    } catch { /* sin internet: la próxima */ }
    mirando = false;
  };
  const recargar = () => {
    if (!nueva || !navigator.onLine || ocupada()) return;
    try {
      sessionStorage.setItem(INTENTO, nueva);
      if (estado) sessionStorage.setItem(RETOMA, JSON.stringify({ ...estado, t: Date.now() }));
    } catch { return; } // sin almacenamiento perdería la sesión: mejor no recargar
    location.reload();
  };
  const volver = async () => {
    if (document.visibilityState !== 'visible') return;
    const al = Date.now();
    await mirar();
    // Si tardó y ya la está usando, espera a que quede quieta
    if (toque <= al && Date.now() - al < 4000) recargar();
  };
  document.addEventListener('visibilitychange', volver);
  ['pointerdown', 'keydown', 'wheel', 'touchmove'].forEach((ev) => document.addEventListener(ev, () => { toque = Date.now(); }, { passive: true, capture: true }));
  document.addEventListener('input', (e) => { toque = Date.now(); if (e.target && 'value' in e.target && !/checkbox|radio/.test(e.target.type || '')) escritos.add(e.target); }, true);
  setInterval(mirar, 10 * 60e3);
  setInterval(() => { if (document.visibilityState === 'visible' && Date.now() - toque > QUIETA) recargar(); }, 30e3);
}

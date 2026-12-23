// Vibración corta, tipo "toque".
// Android (y otros): vibración del navegador.
// iPhone: Safari no la tiene. Lo único que da un toque es un interruptor del sistema (<input switch>)
// y, desde iOS 26.5, solo si el dedo lo toca de verdad: por eso va una etiqueta invisible encima del
// botón (ver "Hoy" en Timeline.tsx). Al deslizar no se puede.
export const puedeVibrar = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
export const toqueConInterruptor = !puedeVibrar && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;

export function toque() {
  try {
    if (puedeVibrar) navigator.vibrate(15);
  } catch {
    /* sin vibración: no pasa nada */
  }
}

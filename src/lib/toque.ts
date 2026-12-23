// Vibración corta, tipo "toque".
// Android: vibración del navegador. iPhone: Safari no la tiene; lo único que da un toque es un
// interruptor del sistema (<input switch>) y solo si se activa dentro de un toque en un botón. Apple lo cerró en iOS 26.5: ahí no vibra.
export const vibraAndroid = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

export function toque() {
  try {
    if (vibraAndroid()) navigator.vibrate(15);
  } catch {
    /* sin vibración: no pasa nada */
  }
}

// Llamarla directo en el onClick del botón (no después de una espera)
export function toqueIPhone() {
  if (vibraAndroid() || typeof document === 'undefined') return;
  try {
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    label.appendChild(input);
    document.head.appendChild(label);
    label.click();
    label.remove();
  } catch {
    /* sin vibración: no pasa nada */
  }
}

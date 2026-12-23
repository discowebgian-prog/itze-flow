/* eslint-disable */
// @ts-nocheck
import { toqueConInterruptor } from '../../lib/toque';

// Envuelve un botón para que en iPhone dé un "toque" al apretarlo: pone encima un interruptor del
// sistema invisible (ver src/lib/toque.ts). En Android y en la compu no agrega nada: ahí se usa toque().
// `onTap` = lo mismo que el onClick del botón. `on` = false cuando no corresponde (ej. botón apagado).
// `style` = lo que el botón ocupa en su fila (ej. { flex: 1 }).
// Regla (Gian, 22 dic 2026): solo cuando algo importante queda hecho, nunca al navegar.
export function ConToque({ children, onTap, on = true, style }) {
  if (!toqueConInterruptor) return children;
  return (
    <div style={{ position: 'relative', display: 'flex', ...style }}>
      {children}
      {on && (
        <label
          aria-hidden="true"
          onClick={(e) => {
            e.stopPropagation();
            // Un instante después: si la acción saca el botón de la pantalla antes de que el
            // interruptor reciba el toque, no vibra
            setTimeout(onTap, 0);
          }}
          style={{ position: 'absolute', inset: 0, cursor: 'pointer' }}
        >
          <input
            type="checkbox"
            ref={(el) => el && el.setAttribute('switch', '')}
            onClick={(e) => e.stopPropagation()}
            style={{ display: 'none' }}
          />
        </label>
      )}
    </div>
  );
}

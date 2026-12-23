/* eslint-disable */
// @ts-nocheck
import { useEffect, useState } from 'react';
import { currency } from '../../lib/dates';
import { Icon, ic } from '../ui/Icon';
import { money } from './QuoteInfo';

// ── "¿EN BOOKING FIGURA OTRO MONTO?" ──────────────────────────────────────────
// Opcional y discreto (como la hora de llegada). Se copia el total que muestra Booking, sin impuestos.
// Primero, las personas que el tarifario deja sin cargo, con "Quitar bonificación" si Booking sí las cobra (pedido de Gian);
// debajo, el total de Booking para cualquier otra diferencia.
// onOpen: guardar cómo estaba · onVolver: volver a eso · onBono(id): quitar o volver a poner la bonificación
// onMonto(total) mientras se escribe; onMonto(null) = campo vacío
export function MontoBooking({ total, onOpen, onVolver, onMonto, bonos = [], onBono }) {
  const [tocado, setTocado] = useState(false);
  const [open, setOpen] = useState(false);
  const [txt, setTxt] = useState('');
  // Si el total cambia por otro lado (tarifa, adicionales, late check-out), el campo lo acompaña
  useEffect(() => {
    if (open && txt !== '' && Math.round(Number(txt)) > 0 && Math.round(Number(txt)) !== total) setTxt(String(total));
  }, [total]);
  const base = { fontFamily: 'inherit', fontSize: 13, fontWeight: 600 };
  if (!open)
    return (
      <button
        type="button"
        className="tap"
        onClick={() => {
          onOpen();
          setOpen(true);
        }}
        style={{ ...base, minHeight: 32, marginTop: 4, padding: 0, border: 'none', background: 'none', color: 'var(--mut)', cursor: 'pointer', textAlign: 'left' }}
      >
        {ic('edit', 13)}¿En Booking figura otro monto?
      </button>
    );
  return (
    <div style={{ marginTop: 8 }}>
      {bonos.length > 0 && (
        <div style={{ marginBottom: 10 }}>
          {bonos.map((b) => (
            <div
              key={b.id}
              data-bono={b.sinCargo ? 'si' : 'no'}
              style={{ ...base, minHeight: 40, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '2px 8px', marginBottom: 6, padding: '4px 10px', borderRadius: 'var(--r-field)', background: 'var(--card)', color: b.sinCargo ? 'var(--c-15803D)' : 'var(--ink)' }}
            >
              <span>{b.sinCargo ? 'Adicional sin cargo' : `Adicional: ${money(b.costo)}/noche`}</span>
              <button
                type="button"
                className="tap"
                onClick={() => {
                  setTocado(true);
                  setTxt('');
                  onBono(b.id);
                }}
                style={{ ...base, fontSize: 12.5, minHeight: 32, padding: 0, border: 'none', background: 'none', color: 'var(--acc)', cursor: 'pointer' }}
              >
                {b.sinCargo ? 'Quitar bonificación' : 'Volver a bonificar'}
              </button>
            </div>
          ))}
        </div>
      )}
      <div style={{ ...base, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--ink-2)' }}>
        {bonos.length > 0 ? 'Otro total $' : 'Total en Booking $'}
        <input
          type="number"
          inputMode="decimal"
          autoFocus={!bonos.length}
          aria-label="Total en Booking"
          value={txt}
          placeholder={currency(total).replace(/[^\d.,]/g, '')}
          onChange={(e) => {
            const v = e.target.value;
            setTocado(true);
            setTxt(v);
            const n = Math.round(Number(v) || 0);
            onMonto(n > 0 ? n : null);
          }}
          style={{ ...base, width: 92, minWidth: 0, height: 34, boxSizing: 'border-box', padding: '0 10px', border: '1px solid var(--line)', borderRadius: 'var(--r-field)', background: 'var(--card)', color: 'var(--ink)', outline: 'none' }}
        />
        <button
          type="button"
          className="tap"
          aria-label="Volver al monto de antes"
          onClick={() => {
            if (tocado) onVolver();
            setTocado(false);
            setTxt('');
            setOpen(false);
          }}
          style={{ width: 32, height: 32, padding: 0, border: 'none', background: 'none', color: 'var(--mut)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="close" size={15} />
        </button>
      </div>
      <div style={{ fontSize: 11, color: 'var(--mut)', marginTop: 4, lineHeight: 1.4 }}>
        {bonos.length > 0 ? 'Si la diferencia es por otra cosa, copiá el total de Booking, sin impuestos.' : 'El total de la estadía, sin impuestos. La tarifa se ajusta sola.'}
      </div>
    </div>
  );
}

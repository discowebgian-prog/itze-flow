/* eslint-disable */
// @ts-nocheck
import { useEffect, useState } from 'react';
import { currency } from '../../lib/dates';
import { Icon, ic } from '../ui/Icon';

// ── "¿EN BOOKING FIGURA OTRO MONTO?" ──────────────────────────────────────────
// Opcional y discreto (como la hora de llegada). Se copia el total que muestra Booking, sin impuestos.
// Primero, las personas que el tarifario deja sin cargo, para destildar la que Booking sí cobra (pedido de Gian);
// debajo, el total de Booking para cualquier otra diferencia.
// onOpen: guardar cómo estaba · onVolver: volver a eso · onBono(id): tildar / destildar una persona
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
          <div style={{ fontSize: 11.5, color: 'var(--mut)', marginBottom: 6, lineHeight: 1.4 }}>
            {bonos.length === 1 ? 'Este adicional va sin cargo. Destildalo si Booking lo cobra.' : 'Estas personas van sin cargo. Destildá las que Booking cobra.'}
          </div>
          {bonos.map((b) => (
            <button
              key={b.id}
              type="button"
              role="checkbox"
              aria-checked={b.sinCargo}
              className="tap"
              onClick={() => {
                setTocado(true);
                setTxt('');
                onBono(b.id);
              }}
              style={{ ...base, width: '100%', minHeight: 40, display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, padding: '6px 10px', border: 'none', borderRadius: 'var(--r-field)', background: 'var(--card)', color: 'var(--ink)', cursor: 'pointer', textAlign: 'left' }}
            >
              <span style={{ width: 20, height: 20, flexShrink: 0, boxSizing: 'border-box', borderRadius: '50%', border: `2px solid ${b.sinCargo ? 'var(--c-22C55E)' : 'var(--handle)'}`, background: b.sinCargo ? 'var(--c-22C55E)' : 'var(--card)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {b.sinCargo && <Icon name="tick" size={12} strokeWidth={3.5} />}
              </span>
              <span style={{ flex: 1 }}>{b.label}</span>
              <span style={{ fontSize: 12, color: b.sinCargo ? 'var(--c-15803D)' : 'var(--ink-2)' }}>{b.sinCargo ? 'Sin cargo' : `Paga ${currency(b.costo)}`}</span>
            </button>
          ))}
        </div>
      )}
      <div style={{ ...base, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--ink-2)' }}>
        {bonos.length > 0 ? 'Otro total $' : 'Total en Booking $'}
        <input
          type="number"
          inputMode="decimal"
          autoFocus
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

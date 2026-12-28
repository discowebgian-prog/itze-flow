/* eslint-disable */
// @ts-nocheck
import { useState } from 'react';
import { TODAY, fmt, parseD } from '../../lib/dates';
import { daysText } from '../../lib/rates';
import { Icon } from './Icon';

const MES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// ── CALENDARIO DE DÍAS SUELTOS ────────────────────────────────────────────────
// Cada toque suma o quita ESA noche y ninguna más (no arma rangos). Lo usa Tarifas.
// days: ['YYYY-MM-DD', …] · min: antes de ese día no se puede sumar (sí quitar lo ya elegido)
// Siempre 6 semanas, para que no salte al pasar de mes; abajo, lo elegido en palabras (también lo de otros meses).
export function DaysCalendar({ days = [], onChange, min }) {
  const [base, setBase] = useState(() => {
    const d = days.length ? parseD([...days].sort().find((x) => !min || x >= min) || [...days].sort()[0]) : TODAY;
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const y = base.getFullYear(), m = base.getMonth();
  const cells = Array(new Date(y, m, 1).getDay()).fill(null)
    .concat(Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => fmt(new Date(y, m, i + 1))));
  while (cells.length < 42) cells.push(null);
  const hoy = fmt(TODAY);
  const n = days.length;

  const toggle = (d) => onChange(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort());
  const nav = (dir, icon, label) => (
    <button
      type="button"
      onClick={() => setBase(new Date(y, m + dir, 1))}
      aria-label={label}
      style={{ width: 40, height: 40, borderRadius: '50%', border: 'none', background: 'var(--fill)', color: 'var(--acc)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
    >
      <Icon name={icon} size={18} strokeWidth={2.5} />
    </button>
  );

  return (
    <div style={{ marginBottom: 12, userSelect: 'none' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        {nav(-1, 'chevL', 'Mes anterior')}
        <div aria-live="polite" style={{ fontWeight: 'var(--w-title)', fontSize: 17, color: 'var(--ink)', textTransform: 'capitalize' }}>{MES_LARGO[m]} {y}</div>
        {nav(1, 'chev', 'Mes siguiente')}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, textAlign: 'center' }}>
        {['D', 'L', 'M', 'M', 'J', 'V', 'S'].map((d, i) => (
          <div key={i} style={{ fontSize: 11, fontWeight: 700, color: 'var(--mut)', padding: '2px 0' }}>{d}</div>
        ))}
        {cells.map((d, i) => {
          if (!d) return <div key={'e' + i} style={{ height: 42 }} />;
          const on = days.includes(d);
          const off = !on && min && d < min;
          return (
            <button
              key={d}
              type="button"
              disabled={off}
              aria-pressed={on}
              aria-label={daysText([d], TODAY.getFullYear())}
              onClick={() => toggle(d)}
              style={{
                height: 42, borderRadius: 12, border: 'none', padding: 0, fontFamily: 'inherit', fontSize: 15,
                background: on ? 'var(--acc)' : 'transparent',
                color: on ? '#fff' : off ? 'var(--handle)' : d === hoy ? 'var(--acc)' : 'var(--ink)',
                fontWeight: on || d === hoy ? 800 : 500,
                cursor: off ? 'default' : 'pointer',
              }}
            >
              {parseD(d).getDate()}
            </button>
          );
        })}
      </div>
      <div style={{ marginTop: 8, background: n ? 'var(--acc-soft)' : 'var(--inset)', borderRadius: 'var(--r-field)', padding: '10px 12px', minHeight: 62, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        {n ? (
          <>
            <div aria-live="polite" style={{ lineHeight: 1.35 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink)' }}>{daysText(days, TODAY.getFullYear())}</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>{n === 1 ? '1 noche' : `${n} noches`} · solo {n === 1 ? 'esa' : 'esas'}</div>
            </div>
            <button type="button" onClick={() => onChange([])} style={{ border: 'none', background: 'none', color: 'var(--acc)', fontFamily: 'inherit', fontWeight: 700, fontSize: 13, cursor: 'pointer', padding: '10px 2px', whiteSpace: 'nowrap' }}>
              Borrar todo
            </button>
          </>
        ) : (
          <div style={{ fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.4 }}>Tocá las noches que quieras, de a una. Tocá de nuevo para quitar.</div>
        )}
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--mut)', marginTop: 6 }}>Son noches: el 3 es la noche del 3 al 4.</div>
    </div>
  );
}

/* eslint-disable */
// @ts-nocheck
import { useState, useEffect, useRef } from 'react';
import { Icon, ic } from '../ui/Icon';
import { ConToque } from '../ui/ConToque';
import { currency, fmt } from '../../lib/dates';
import { nowMerida } from '../../lib/voice';
import { cobraBooking } from '../../lib/booking';
import { diaMes, mismoDia } from '../../lib/salidaAntes';

const btn = {
  minHeight: 42, padding: '9px 12px', border: 'none', borderRadius: 12, fontFamily: 'inherit', fontWeight: 700, fontSize: 13.5,
  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
};
const link = { background: 'none', border: 'none', padding: '6px 0', minHeight: 32, fontFamily: 'inherit', fontSize: 13, fontWeight: 700, color: 'var(--c-B45309)', cursor: 'pointer' };
const caja = { background: 'var(--c-FFFBEB)', border: '1.5px solid var(--c-FDE68A)', borderRadius: 16, padding: 14 };

function Opcion({ on, children, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      style={{ ...btn, flex: 1, background: on ? 'var(--c-FDE68A)' : 'var(--card)', border: `1.5px solid ${on ? 'var(--c-F59E0B)' : 'var(--line)'}`, color: on ? 'var(--c-92400E)' : 'var(--ink)' }}>
      {on && <Icon name="tick" size={14} />}{children}
    </button>
  );
}
function Monto({ value, onChange, max }) {
  return (
    <>
      <input type="number" inputMode="decimal" autoFocus value={value} onChange={(e) => onChange(e.target.value)} placeholder="Cuánto" aria-label="Cuánto se devuelve"
        style={{ width: '100%', boxSizing: 'border-box', marginTop: 8, padding: '10px 12px', fontSize: 16, border: '1.5px solid var(--line)', borderRadius: 10, fontFamily: 'inherit', background: 'var(--card)', color: 'var(--ink)' }} />
      {Number(value) > max && <div style={{ fontSize: 12.5, color: 'var(--c-DC2626)', marginTop: 6 }}>Es más de lo que pagaron ({currency(max)}).</div>}
    </>
  );
}

// Ventanita del panel. verPlata = dueños: ellos deciden devolución y saldo. Mary solo registra la salida.
export function SalidaAntesBox({ res, verPlata, avisoSaldo, onSave, onClose }) {
  const pagado = Number(res.paid) || 0;
  const saldo = Math.max(0, (Number(res.totalAmount) || 0) - pagado);
  const booking = cobraBooking(res);
  const [devuelve, setDevuelve] = useState(null); // null = sin responder
  const [monto, setMonto] = useState('');
  const [perdona, setPerdona] = useState(null);
  const [saving, setSaving] = useState(false);
  // Se abre al pie del panel: lo lleva entero a la vista
  const caj = useRef(null);
  useEffect(() => { const t = setTimeout(() => caj.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60); return () => clearTimeout(t); }, []);
  const pideDev = verPlata && pagado > 0;
  const pideSaldo = verPlata && saldo > 0;
  const dev = pideDev && devuelve ? Number(monto) || 0 : 0;
  const ok = (!pideDev || devuelve === false || (devuelve && dev > 0 && dev <= pagado)) && (!pideSaldo || perdona !== null);
  const hoy = res.checkIn === fmt(nowMerida());
  const guardar = async () => {
    if (!ok || saving) return;
    setSaving(true);
    const listo = await onSave(res, { devuelto: dev, perdona: !!perdona });
    setSaving(false);
    if (listo) onClose();
  };
  const preg = { fontSize: 14, fontWeight: 700, color: 'var(--ink)', margin: '12px 0 6px' };
  return (
    <div ref={caj} className="pop-in" data-salida-antes style={caja}>
      <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--c-92400E)' }}>{res.guestName || 'El huésped'} se va antes</div>
      <div style={{ fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.45, marginTop: 3 }}>
        {hoy ? 'Llegó hoy y se va hoy mismo.' : `Tenía hasta el ${diaMes(res.checkOut)}.`} {res.room || 'La habitación'} queda libre desde ahora y la reserva se conserva.
        {res.grupoId ? ' Es solo para esta habitación del grupo.' : ''}
        {res.estadiaId ? ' Ojo: si tiene más noches reservadas en otra habitación, siguen reservadas. Si no va a usarlas, eliminalas aparte.' : ''}
      </div>
      {pideDev && (
        <>
          <div style={preg}>{booking ? '¿Booking va a pagar menos?' : '¿Devolvés algo?'}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Opcion on={devuelve === false} onClick={() => setDevuelve(false)}>No, queda {currency(pagado)}</Opcion>
            <Opcion on={devuelve === true} onClick={() => setDevuelve(true)}>Sí</Opcion>
          </div>
          {devuelve && <Monto value={monto} onChange={setMonto} max={pagado} />}
        </>
      )}
      {pideSaldo && (
        <>
          <div style={preg}>Faltaba pagar {currency(saldo)}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Opcion on={perdona === true} onClick={() => setPerdona(true)}>Ya no lo pagan</Opcion>
            <Opcion on={perdona === false} onClick={() => setPerdona(false)}>Lo siguen debiendo</Opcion>
          </div>
        </>
      )}
      {!verPlata && (
        <div style={{ fontSize: 13, color: 'var(--c-92400E)', lineHeight: 1.45, marginTop: 8 }}>
          {avisoSaldo ? <b>{avisoSaldo} </b> : null}Si piden que se les devuelva dinero, avísale a Gian o a Marce.
        </div>
      )}
      {verPlata && ok && (pideDev || pideSaldo) && (
        <div style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: 10 }}>
          En Finanzas queda <b>{currency((Number(res.totalAmount) || 0) - dev - (perdona ? saldo : 0))}</b>.
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <ConToque style={{ flex: 2 }} on={ok && !saving} onTap={guardar}>
          <button type="button" onClick={guardar} disabled={!ok || saving}
            style={{ ...btn, flex: 2, width: '100%', background: 'var(--c-F59E0B)', color: '#fff', opacity: ok ? 1 : 0.45 }}>
            {saving ? 'Guardando…' : 'Sí, ya se fueron'}
          </button>
        </ConToque>
        <button type="button" onClick={onClose} style={{ ...btn, flex: 1, background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' }}>Cancelar</button>
      </div>
    </div>
  );
}

// En la reserva que ya se fue: qué pasó y, para los dueños, corregir la devolución o deshacer
export function SeFueAntes({ res, acciones }) {
  const s = res.salidaAntes;
  const [edit, setEdit] = useState(false);
  const [monto, setMonto] = useState('');
  const [ask, setAsk] = useState(false);
  const [saving, setSaving] = useState(false);
  const dev = Number(s.devuelto) || 0;
  const max = (Number(res.paid) || 0) + dev;
  const run = async (fn) => {
    if (saving) return;
    setSaving(true);
    const listo = await fn();
    setSaving(false);
    if (listo) { setEdit(false); setAsk(false); }
  };
  const ok = monto !== '' && Number(monto) >= 0 && Number(monto) <= max;
  return (
    <div style={{ ...caja, marginBottom: 14 }}>
      <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--c-92400E)' }}>{ic('checkOut', 15)}Se fue antes</div>
      <div style={{ fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.45, marginTop: 3 }}>
        {mismoDia(res) ? `Llegó y se fue el mismo día, ${diaMes(res.checkOut)}. Tenía hasta el ${diaMes(s.original)}.` : `Salió el ${diaMes(res.checkOut)}. Tenía hasta el ${diaMes(s.original)}.`}
        {s.por ? ` Lo registró ${s.por}.` : ''}
        {dev > 0 ? <> Se devolvió <b>{currency(dev)}</b>.</> : null}
        {Number(s.perdonado) > 0 ? <> No pagó el saldo de {currency(s.perdonado)}.</> : null}
      </div>
      {acciones && (edit ? (
        <>
          <Monto value={monto} onChange={setMonto} max={max} />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button type="button" disabled={!ok || saving} onClick={() => run(() => acciones.onDevolucion(res, Number(monto)))}
              style={{ ...btn, flex: 2, background: 'var(--c-F59E0B)', color: '#fff', opacity: ok ? 1 : 0.45 }}>{saving ? 'Guardando…' : 'Guardar devolución'}</button>
            <button type="button" onClick={() => setEdit(false)} style={{ ...btn, flex: 1, background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--ink)' }}>Cancelar</button>
          </div>
        </>
      ) : ask ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginTop: 6, fontSize: 13, color: 'var(--ink-2)' }}>
          <span>¿Vuelve a estar hospedado hasta el {diaMes(s.original)}?</span>
          <button type="button" disabled={saving} style={link} onClick={() => run(() => acciones.onDeshacer(res))}>{saving ? 'Guardando…' : 'Sí, deshacer'}</button>
          <button type="button" style={{ ...link, color: 'var(--mut)' }} onClick={() => setAsk(false)}>Cancelar</button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 18, marginTop: 4 }}>
          {max > 0 && <button type="button" style={link} onClick={() => { setMonto(dev ? String(dev) : ''); setEdit(true); }}>{dev ? 'Cambiar devolución' : 'Cargar una devolución'}</button>}
          {s.original > fmt(nowMerida()) && <button type="button" style={link} onClick={() => setAsk(true)}>Deshacer</button>}
        </div>
      ))}
    </div>
  );
}

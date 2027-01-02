/* eslint-disable */
// @ts-nocheck
import { useState } from 'react';
import { Icon, ic } from '../ui/Icon';
import { currency, diffDays, fmt, parseD, addDays } from '../../lib/dates';
import { ROOM_DESC } from '../../lib/constants';
import { nightAvailability, nightsText, oneDay, roomNum } from '../../lib/availability';
import { huecosDe, tramosDe, tramoFechas } from '../../lib/estadia';
import { quoteRoom, applyQuote, kidsOf } from '../../lib/rates';
import { calcStayTotal } from '../../lib/reservations';

// Ya está alojado y quiere quedarse más noches: si su habitación está reservada, elige dónde sigue.
// onSave(propio, nuevos): propio = cambios de esta reserva (o null); nuevos = tramos en otra habitación.
export function ExtenderBox({ res, allRes, tarifas, onSave, onClose }) {
  const [n, setN] = useState(1);
  const [elegidas, setElegidas] = useState({});
  const [busy, setBusy] = useState(false);
  const desde = res.checkOut;
  const hasta = fmt(addDays(parseD(desde), n));
  const g = Number(res.totalGuests) || 1;
  const av = nightAvailability(allRes, desde, hasta, n);
  const huecos = huecosDe(av, res.room, g);
  const falta = huecos.filter((h) => !h.options.includes(elegidas[h.key]));
  const lleno = huecos.find((h) => !h.options.length);
  const q = (room, a, b) => quoteRoom(room, a, b, g, tarifas, kidsOf(res.companions));
  const segs = tramosDe(av, res.room, huecos, elegidas).map((s) => ({ ...s, q: q(s.room, s.checkIn, s.checkOut) }));
  const sinPrecio = segs.find((s) => !s.q || s.q.missing);
  const sigue = segs[0] && segs[0].room === res.room && segs[0].checkIn === desde ? segs[0] : null;
  const booking = res.source === 'Booking' && sigue;
  // Las noches que sigue en la misma: la tarifa de la reserva pasa a ser el promedio
  let propio = null;
  if (sigue && !sinPrecio) {
    const n1 = diffDays(res.checkIn, desde), n2 = sigue.nights.length;
    const prom = (x, y) => Math.round(((Number(x) || 0) * n1 + (Number(y) || 0) * n2) * 100 / (n1 + n2)) / 100;
    const pq = applyQuote(res.pricing, sigue.q, g);
    const pricing = { ...res.pricing, ratePerNight: prom(res.pricing.ratePerNight, pq.ratePerNight), additionals: (pq.additionals || []).map((a, i) => ({ ...a, ratePerNight: prom((res.pricing.additionals || [])[i]?.ratePerNight, a.ratePerNight) })) };
    propio = { checkOut: sigue.checkOut, pricing, totalAmount: calcStayTotal(pricing, n1 + n2, 0) };
  }
  const nuevos = segs.slice(sigue ? 1 : 0).map((s) => {
    const pricing = applyQuote({ ratePerNight: 0, discountType: 'ninguno', discountValue: 0, additionals: [] }, s.q && !s.q.missing ? s.q : { avg: 0, extraAvg: 0, extraGuests: 0 }, g);
    return { room: s.room, checkIn: s.checkIn, checkOut: s.checkOut, pricing, totalAmount: calcStayTotal(pricing, s.nights.length, 0) };
  });
  const total = (propio ? propio.totalAmount - (Number(res.totalAmount) || 0) : 0) + nuevos.reduce((a, t) => a + t.totalAmount, 0);
  const ok = !falta.length && !lleno && !sinPrecio && !booking && segs.length > 0;
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const rnd = (dis) => ({ width: 44, height: 44, borderRadius: '50%', border: 'none', background: 'var(--fill)', color: dis ? 'var(--mut)' : 'var(--acc)', fontSize: 24, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', opacity: dis ? 0.5 : 1 });
  const guardar = async () => {
    if (!ok || busy) return;
    setBusy(true);
    const bien = await onSave(res, propio, nuevos);
    setBusy(false);
    if (bien) onClose();
  };
  return (
    <div data-extender className="pop-in" style={{ background: 'var(--inset)', borderRadius: 16, padding: 14, marginBottom: 14 }}>
      <div style={{ fontSize: 15.5, fontWeight: 800, color: 'var(--ink)' }}>¿Cuántas noches más se queda?</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, margin: '10px 0 6px' }}>
        <button type="button" aria-label="Una noche menos" disabled={n <= 1} onClick={() => setN(n - 1)} style={rnd(n <= 1)}>−</button>
        <b style={{ fontSize: 24, minWidth: 26, textAlign: 'center', color: 'var(--ink)' }}>{n}</b>
        <button type="button" aria-label="Una noche más" disabled={n >= 30} onClick={() => setN(n + 1)} style={rnd(n >= 30)}>+</button>
        <span style={{ fontSize: 13.5, color: 'var(--ink-2)' }}>Sale el {oneDay(hasta)}</span>
      </div>
      {!huecos.length && <div style={{ fontSize: 13.5, color: 'var(--c-059669)', fontWeight: 600 }}>La {roomNum(res.room)} está libre: sigue en la misma.</div>}
      {huecos.map((h) => (
        <div key={h.key} data-hueco={h.key} style={{ background: 'var(--card)', borderRadius: 13, padding: '10px 12px', marginTop: 8 }}>
          <div style={{ fontSize: 13.5, color: 'var(--ink)', lineHeight: 1.4, marginBottom: 7 }}>
            {cap(nightsText(h.nights))} la {roomNum(res.room)} está ocupada. {h.options.length ? <b>¿Dónde {g === 1 ? 'duerme' : 'duermen'}?</b> : <b style={{ color: 'var(--c-B45309)' }}>No queda otra habitación libre.</b>}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {h.options.map((id) => {
              const on = elegidas[h.key] === id, p = q(id, h.from, h.to);
              return (
                <button key={id} type="button" aria-pressed={on} className="tap" onClick={() => setElegidas((e) => ({ ...e, [h.key]: on ? '' : id }))}
                  style={{ minHeight: 44, padding: '6px 12px', borderRadius: 11, border: 'none', fontFamily: 'inherit', fontSize: 14, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, textAlign: 'left', background: on ? 'var(--c-7C3AED)' : 'var(--c-F5F3FF)', color: on ? '#fff' : 'var(--c-5B21B6)' }}>
                  <span><b>{on && ic('tick', 14)}{id}</b> <span style={{ fontSize: 12 }}>· {ROOM_DESC[id]}</span></span>
                  <b style={{ whiteSpace: 'nowrap' }}>{p && !p.missing ? currency(p.total) : 'Sin precio'}</b>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {ok && (
        <div style={{ marginTop: 10, fontSize: 13.5, color: 'var(--ink-2)', lineHeight: 1.5 }}>
          {segs.map((s) => <div key={s.checkIn}><b style={{ color: 'var(--ink)' }}>{s.room}</b> · {tramoFechas(s.checkIn, s.checkOut)}</div>)}
          <div style={{ marginTop: 3 }}>Se suman <b style={{ color: 'var(--ink)' }}>{currency(total)}</b> al saldo.</div>
        </div>
      )}
      {booking && <div style={{ marginTop: 8, fontSize: 13, color: 'var(--c-B45309)' }}>Es una reserva de Booking: las noches en la misma habitación cargalas con Editar.</div>}
      {sinPrecio && <div style={{ marginTop: 8, fontSize: 13, color: 'var(--c-B45309)' }}>Falta el precio de {sinPrecio.room} en Tarifas para esas fechas.</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button type="button" disabled={!ok || busy} onClick={guardar} style={{ flex: 2, minHeight: 46, border: 'none', borderRadius: 13, background: 'var(--acc)', color: '#fff', fontFamily: 'inherit', fontSize: 15, fontWeight: 700, opacity: ok ? 1 : 0.45, cursor: 'pointer' }}>
          {busy ? 'Guardando…' : `Agregar ${n === 1 ? '1 noche' : `${n} noches`}`}
        </button>
        <button type="button" onClick={onClose} style={{ flex: 1, minHeight: 46, border: 'none', borderRadius: 13, background: 'var(--card)', color: 'var(--ink)', fontFamily: 'inherit', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Cancelar</button>
      </div>
    </div>
  );
}

/* eslint-disable */
// @ts-nocheck
import { useState } from 'react';
import { ROOMS } from '../lib/constants';
import { TODAY, fmt, addDays, parseD, diffDays } from '../lib/dates';
import { findConflicts } from '../lib/reservations';
import { oneDay, dayRange } from '../lib/availability';
import { MOTIVOS, SIN_FIN } from '../lib/cierres';
import { crearCierres, cambiarCierre, borrarCierre } from '../lib/cierresDb';
import { notify, notifyError, CIERRE } from '../lib/voice';
import { ic } from './ui/Icon';

const sumar = (d, n) => fmt(addDays(parseD(d), n));
const lbl = { display: 'block', fontSize: 13, fontWeight: 700, color: 'var(--ink-2)', marginBottom: 6 };
const inp = { width: '100%', padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 'var(--r-field)', background: 'var(--card)', color: 'var(--ink)', fontSize: 16, fontFamily: 'inherit', boxSizing: 'border-box', minHeight: 44, outline: 'none' };
const card = { background: 'var(--card)', borderRadius: 'var(--r-item)', padding: 14, marginBottom: 10 };
const pill = (on) => ({
  minHeight: 38, padding: '8px 14px', border: 'none', borderRadius: 20, fontFamily: 'inherit', fontSize: 14, fontWeight: 700, cursor: 'pointer',
  background: on ? 'var(--acc)' : 'var(--fill)', color: on ? '#fff' : 'var(--ink)',
});

// ── CERRAR HABITACIÓN (solo dueños) ───────────────────────────────────────────
// En pantalla se habla de noches, las dos incluidas ("hasta la noche del 12"), como en Tarifas.
// En la base `hasta` es el día en que se reabre (noche siguiente a la última cerrada).
// cierre: el que se está editando · inicio: { rooms, desde, hasta } para uno nuevo
export function CierreForm({ cierre = null, inicio = null, allRes, who, onClose }) {
  const hoy = fmt(TODAY);
  const [rooms, setRooms] = useState(cierre ? [cierre.habitacion] : inicio?.rooms || []);
  const [desde, setDesde] = useState(cierre?.desde || inicio?.desde || hoy);
  const [hasta, setHasta] = useState(cierre ? (cierre.hasta ? sumar(cierre.hasta, -1) : '') : inicio?.hasta || inicio?.desde || hoy);
  const [sinFin, setSinFin] = useState(!!cierre && !cierre.hasta);
  const [motivo, setMotivo] = useState(cierre?.motivo || '');
  const [busy, setBusy] = useState(false);

  const fechasOk = !!desde && (sinFin || (!!hasta && hasta >= desde));
  const reabre = sinFin || !fechasOk ? null : sumar(hasta, 1);
  const choques = fechasOk
    ? rooms.flatMap((id) => findConflicts(allRes, 'hostel', id, desde, reabre || SIN_FIN, null)).filter((c) => c.id !== `cierre-${cierre?.id}`)
    : [];
  const listo = rooms.length > 0 && fechasOk && !choques.length && !busy;
  const noches = fechasOk && !sinFin ? diffDays(desde, reabre) : 0;

  const enCurso = cierre && cierre.desde < hoy && (!cierre.hasta || cierre.hasta > hoy);
  const pasado = cierre && cierre.hasta && cierre.hasta <= hoy;

  const hacer = async (fn, texto, que) => {
    setBusy(true);
    try {
      await fn();
      notify(texto);
      onClose();
    } catch (e) {
      // 23P01: en el otro aparato cerraron la misma habitación en esas fechas
      if (e?.code === '23P01') notify(CIERRE.yaCerrada, 'error');
      else notifyError(e, que);
      setBusy(false);
    }
  };
  const guardar = () => {
    const datos = { desde, hasta: reabre, motivo: motivo.trim(), cerrada_por: who };
    if (cierre) return hacer(() => cambiarCierre(cierre.id, datos), CIERRE.cambiada(rooms[0]), 'guardar el cierre');
    return hacer(() => crearCierres(rooms.map((habitacion) => ({ habitacion, ...datos }))), CIERRE.cerrada(rooms), 'cerrar la habitación');
  };
  // En curso: se reabre desde esta noche y las noches que ya estuvo cerrada quedan registradas (Finanzas las descuenta).
  // Si todavía no empezó (o empezó hoy), no queda nada que recordar: se borra.
  const reabrir = () =>
    hacer(() => (enCurso ? cambiarCierre(cierre.id, { hasta: hoy }) : borrarCierre(cierre.id)), pasado ? CIERRE.borrada(cierre.habitacion) : CIERRE.reabierta(cierre.habitacion), 'reabrir la habitación');

  return (
    <div>
      <div style={card}>
        <span style={lbl}>{cierre ? 'Habitación' : '¿Qué habitación?'}</span>
        {cierre ? (
          <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--ink)' }}>{cierre.habitacion}</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            {ROOMS.map((r) => {
              const on = rooms.includes(r.id);
              return (
                <button key={r.id} type="button" aria-pressed={on} onClick={() => setRooms((x) => (on ? x.filter((i) => i !== r.id) : [...x, r.id]))}
                  style={{ minHeight: 44, border: 'none', borderRadius: 'var(--r-field)', fontFamily: 'inherit', fontSize: 16, fontWeight: 700, cursor: 'pointer', background: on ? 'var(--acc-soft)' : 'var(--fill)', color: on ? 'var(--acc)' : 'var(--ink)', boxShadow: on ? 'inset 0 0 0 2px var(--acc)' : 'none' }}>
                  {on && ic('tick', 14)}{r.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div style={card}>
        <div style={{ display: 'grid', gridTemplateColumns: sinFin ? '1fr' : '1fr 1fr', gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <label style={lbl} htmlFor="cierre-desde">Desde la noche del</label>
            <input id="cierre-desde" type="date" value={desde} style={inp}
              onChange={(e) => { const v = e.target.value; setDesde(v); if (v && hasta && hasta < v) setHasta(v); }} />
          </div>
          {!sinFin && (
            <div style={{ minWidth: 0 }}>
              <label style={lbl} htmlFor="cierre-hasta">Hasta la noche del</label>
              <input id="cierre-hasta" type="date" value={hasta} min={desde || undefined} style={inp} onChange={(e) => setHasta(e.target.value)} />
            </div>
          )}
        </div>
        <button type="button" aria-pressed={sinFin} onClick={() => { if (sinFin && !hasta) setHasta(desde); setSinFin(!sinFin); }} style={{ ...pill(sinFin), marginTop: 10 }}>
          {sinFin && ic('tick', 14)}Hasta nuevo aviso
        </button>
        <div style={{ fontSize: 13, color: 'var(--mut)', marginTop: 10, lineHeight: 1.4 }}>
          {!fechasOk ? 'Elegí desde y hasta qué noche.'
            : sinFin ? 'Queda cerrada hasta que la reabras.'
            : `${noches} ${noches === 1 ? 'noche' : 'noches'}. Se vuelve a vender desde el ${oneDay(reabre)}.`}
        </div>
      </div>

      <div style={card}>
        <label style={lbl} htmlFor="cierre-motivo">Motivo <span style={{ fontWeight: 500, color: 'var(--mut)' }}>(opcional)</span></label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          {MOTIVOS.map((m) => <button key={m} type="button" aria-pressed={motivo === m} onClick={() => setMotivo(motivo === m ? '' : m)} style={pill(motivo === m)}>{m}</button>)}
        </div>
        <input id="cierre-motivo" value={motivo} maxLength={60} placeholder="O escribilo acá" onChange={(e) => setMotivo(e.target.value)} style={inp} />
      </div>

      {choques.length > 0 && (
        <div className="pop-in" role="alert" style={{ background: 'var(--c-FEF2F2)', color: 'var(--c-991B1B)', borderRadius: 'var(--r-item)', padding: '12px 14px', fontSize: 14, lineHeight: 1.45, marginBottom: 10 }}>
          {choques.map((c) => (
            <div key={c.id}>
              <b>{c.room}</b>: {c.cerrada ? 'ya está cerrada ' : `${c.guestName} `}
              {c.abierta ? `desde el ${oneDay(c.checkIn)}` : dayRange(c.checkIn, c.checkOut)}
            </div>
          ))}
          <div style={{ marginTop: 6, fontWeight: 700 }}>
            {choques.some((c) => !c.cerrada) ? 'Para cerrarla, primero mové esa reserva o elegí otras fechas.' : 'Elegí otras fechas o cambiá el cierre que ya está.'}
          </div>
        </div>
      )}

      {!pasado && (
        <div style={{ display: 'flex', gap: 8, fontSize: 13.5, lineHeight: 1.45, color: 'var(--c-92400E)', background: 'var(--c-FFFBEB)', borderRadius: 'var(--r-item)', padding: '11px 13px', marginBottom: 14 }}>
          <span>{ic('warning', 14)}Esto la cierra en Flow. En Booking hay que {cierre ? 'cambiarla' : 'cerrarla'} aparte.</span>
        </div>
      )}

      <button type="button" className="tap" disabled={!listo} onClick={guardar}
        style={{ width: '100%', minHeight: 50, border: 'none', borderRadius: 'var(--r-item)', fontFamily: 'inherit', fontSize: 16, fontWeight: 700, cursor: listo ? 'pointer' : 'default', background: listo ? 'var(--acc)' : 'var(--fill)', color: listo ? '#fff' : 'var(--mut)' }}>
        {busy ? 'Guardando…' : cierre ? 'Guardar cambios' : rooms.length > 1 ? `Cerrar ${rooms.length} habitaciones` : rooms.length ? `Cerrar ${rooms[0]}` : 'Elegí una habitación'}
      </button>
      {cierre && (
        <button type="button" className="tap" disabled={busy} onClick={reabrir}
          style={{ width: '100%', minHeight: 48, marginTop: 8, border: 'none', borderRadius: 'var(--r-item)', fontFamily: 'inherit', fontSize: 15.5, fontWeight: 700, cursor: 'pointer', background: pasado ? 'var(--c-FEF2F2)' : 'var(--c-DCFCE7)', color: pasado ? 'var(--red)' : 'var(--c-15803D)' }}>
          {pasado ? 'Borrar este cierre' : enCurso ? 'Reabrir desde esta noche' : 'Reabrir'}
        </button>
      )}
      {cierre?.cerrada_por && <div style={{ textAlign: 'center', fontSize: 12.5, color: 'var(--mut)', marginTop: 12 }}>La cerró {cierre.cerrada_por}</div>}
    </div>
  );
}

/* eslint-disable */
// @ts-nocheck
import { useState, useEffect } from 'react';
import { Icon, ic } from '../ui/Icon';
import { ConToque } from '../ui/ConToque';
import { supabase } from '../../lib/supabase';
import { waLink } from '../../lib/guests';
import { cambioManana, cambioLista, langFor } from '../../lib/guestMessages';
import { roomNum } from '../../lib/availability';

// El día del cambio de habitación, en el panel de la reserva: "Dejó la 7" → esperando → "Ya entró a la 5".
// Si la nueva ya está lista, "Pasó directo a la 5". Los dueños tienen también el mensaje para el huésped.
export function CambioBox({ cambio, hoy, equipo = false, onMudar }) {
  const { de, a, paso } = cambio;
  const n = (r) => roomNum(r.room);
  const [lista, setLista] = useState(null); // ¿Mary marcó lista la nueva hoy? null = cargando
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let vivo = true;
    const leer = () => supabase.from('equipo_habitaciones').select('lista_en').eq('fecha', hoy).eq('habitacion', a.room)
      .then(({ data }) => vivo && setLista(!!(data || []).some((x) => x.lista_en)));
    leer();
    const iv = setInterval(leer, 20000);
    return () => { vivo = false; clearInterval(iv); };
  }, [hoy, a.room]);
  useEffect(() => setAsk(false), [paso, a.id]);
  const quien = String(a.guestName || 'El huésped').split(' ')[0];
  const ir = async (que) => {
    if (busy) return;
    setBusy(true);
    await onMudar(que, cambio);
    setBusy(false);
  };
  const btn = (txt, on, pri = true, icon = null) => (
    <ConToque on={!busy} onTap={on}>
      <button type="button" disabled={busy} onClick={on}
        style={{ width: '100%', minHeight: 46, border: 'none', borderRadius: 13, fontFamily: 'inherit', fontSize: 15, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7,
          background: pri ? 'var(--c-7C3AED)' : 'var(--card)', color: pri ? '#fff' : 'var(--c-5B21B6)' }}>
        {icon && <Icon name={icon} size={17} />}{txt}
      </button>
    </ConToque>
  );
  const msg = paso === 'manana' ? cambioManana : paso === 'espera' && lista ? cambioLista : null;
  const wa = !equipo && msg && a.guestPhone
    ? `${waLink(a.guestPhone, a.guestPhonePrefix, a.guestNationality)}?text=${encodeURIComponent(msg(a.guestName, n(de), n(a), langFor(a.guestNationality)))}`
    : '';
  const estado = lista ? <b style={{ color: 'var(--c-059669)' }}>La {n(a)} ya está lista.</b> : lista === false ? <>La {n(a)} todavía no está marcada como lista.</> : null;
  return (
    <div data-cambio={paso} style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--c-DDD6FE)' }}>
      <div style={{ fontSize: 14.5, color: 'var(--ink)', lineHeight: 1.45, marginBottom: 9 }}>
        {paso === 'manana' ? <b>Mañana {quien} se cambia a la {n(a)}.</b>
          : paso === 'dejar' ? <><b>Hoy {quien} se cambia a la {n(a)}.</b> {estado}</>
          : <><b>{quien} ya dejó la {n(de)} y espera la {n(a)}.</b> {equipo ? 'Su equipaje queda guardado.' : 'Equipaje guardado.'} {estado}</>}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {paso === 'dejar' && (lista
          ? <>{btn(`Pasó directo a la ${n(a)}`, () => ir('directo'), true, 'shuffle')}{btn(`Dejó la ${n(de)}, entra más tarde`, () => ir('dejo'), false)}</>
          : btn(`Dejó la ${n(de)}`, () => ir('dejo'), true, 'checkOut'))}
        {paso === 'espera' && (ask ? (
          <>
            <div style={{ fontSize: 13.5, color: 'var(--c-B45309)', fontWeight: 600, textAlign: 'center' }}>La {n(a)} no está marcada como lista. ¿Entró igual?</div>
            {btn('Sí, ya entró', () => ir('entro'))}
            {btn('Todavía no', () => setAsk(false), false)}
          </>
        ) : btn(`Ya entró a la ${n(a)}`, () => (lista ? ir('entro') : setAsk(true)), true, 'checkIn'))}
        {wa && (
          <a href={wa} target="_blank" rel="noopener noreferrer"
            style={{ minHeight: 44, borderRadius: 13, background: 'var(--c-DCFCE7)', color: 'var(--c-166534)', textDecoration: 'none', fontSize: 14.5, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 7 }}>
            <Icon name="whatsapp" size={17} />{paso === 'manana' ? `Avisarle a ${quien}` : `Avisarle que la ${n(a)} está lista`}
          </a>
        )}
      </div>
    </div>
  );
}

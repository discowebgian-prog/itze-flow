/* eslint-disable */
// @ts-nocheck
import { useState, useEffect } from 'react';
import { Badge } from '../components/ui/Badge';
import { PROPS } from '../lib/constants';
import { nochesCerradas } from '../lib/cierres';
import { TODAY, fmt, parseD, addDays, currency } from '../lib/dates';
import dashboardCss from '../styles/dashboard.css?raw';
import { LateBadge } from '../components/ui/LateBadge';
import { CountUp } from '../components/ui/Motion';
import { greeting, daySummary, nowMerida } from '../lib/voice';
import { buildGuestDB } from '../lib/guests';
import { birthdayList, wasGreeted } from '../lib/guestMessages';
import { PushButton } from '../components/ui/PushButton';
import { weeklyPattern } from '../lib/paxStrategy';
import { useRadar, eventosAhora, SeVieneLista } from '../components/SeViene';
import { urgente } from '../lib/eventos';
import { cargarVistos, marcarVistos, quienDe } from '../lib/vistos';
import { Modal } from '../components/ui/Modal';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { Icon } from '../components/ui/Icon';
import { cambiosDe, vieneDe, vaA } from '../lib/estadia';
import { roomNum } from '../lib/availability';
import { proximasTransferencias, payoutText, porRevisarBooking } from '../lib/booking';
import { MOV_TIPO, movTexto, cuando } from '../lib/movimientos';
import { supabase } from '../lib/supabase';
import { notifyError } from '../lib/voice';

  // Grupo tipo lista de iPhone: tarjeta blanca con título y filas separadas por una línea fina.
// Va afuera de Dashboard para que no se rearme en cada render (si no, las filas repiten la animación de entrada).
const Group = ({ id = undefined, title, icon, col, children }) => (
  <section id={id} className="ui-card" style={{ padding: '4px 0 6px', marginBottom: 16 }}>
    <h3 style={{ margin: '14px 16px 6px', fontSize: 18, fontWeight: 'var(--w-title)', letterSpacing: '-.01em', color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 8 }}>
      <Icon name={icon} size={20} color={col} strokeWidth={2.2} />
      {title}
    </h3>
    {children}
  </section>
);


// ── DASHBOARD ─────────────────────────────────────────────────────────────────
export function Dashboard({
  user,
  reservations,
  properties,
  propStatus,
  setPropStatus,
  onGoTo,
  deviceName = '',
  onWho = null,
  decisions = [],
  movs = [], // movimientos de Mary sin ver (paso 9)
  onOpenMov = null,
  onVisto = null,
}) {
  // Saludo y resumen del día: se actualizan solos cada minuto (la hora cambia el saludo)
  const [now, setNow] = useState(nowMerida);
  useEffect(() => {
    const t = setInterval(() => setNow(nowMerida()), 60000);
    return () => clearInterval(t);
  }, []);
  const hello = greeting(deviceName, now);
  const summary = daySummary(reservations, now);
  // 🎂 Cumpleaños de hoy de todos los huéspedes (también los que ya se fueron), sin los ya saludados
  const bdAll = birthdayList(Object.values(buildGuestDB(reservations, decisions)), now);
  const bdToday = bdAll.filter((x) => x.next.days === 0);
  const bdWeek = bdAll.filter((x) => x.next.days <= 7).length;
  const bdPending = bdToday.filter((x) => !wasGreeted(x.g.key, now));

  // Insumos que avisó Mary (faltan): se ven en Inicio hasta que alguien los marca "Repuesto"
  const [insumos, setInsumos] = useState([]);
  useEffect(() => {
    let vivo = true;
    const cargar = () =>
      supabase.from('equipo_insumos').select('*').eq('estado', 'falta').order('creado_en', { ascending: false })
        .then(({ data, error }) => { if (vivo && !error) setInsumos(data || []); });
    cargar();
    const ch = supabase.channel('inicio-insumos')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'equipo_insumos' }, cargar)
      .subscribe();
    return () => { vivo = false; supabase.removeChannel(ch); };
  }, []);
  const insOrden = [...insumos].sort((a, b) => (b.urgente ? 1 : 0) - (a.urgente ? 1 : 0));
  const reponer = async (s) => {
    setInsumos((l) => l.filter((x) => x.id !== s.id));
    const { error } = await supabase.from('equipo_insumos')
      .update({ estado: 'repuesto', repuesto_en: new Date().toISOString(), repuesto_por_nombre: deviceName || 'Dueños' })
      .eq('id', s.id);
    if (error) { notifyError(error); setInsumos((l) => [s, ...l]); }
  };

  // --- NUEVO: Controladores de Animación ---
  const [pulseIn, setPulseIn] = useState(false);
  const [pulseOut, setPulseOut] = useState(false);

  const isNow = (r) => parseD(r.checkIn) <= TODAY && TODAY < parseD(r.checkOut);
  const active = reservations.filter(isNow);
  const ciToday = reservations.filter((r) => r.checkIn === fmt(TODAY) && !vieneDe(reservations, r));
  const coToday = reservations.filter((r) => r.checkOut === fmt(TODAY) && !vaA(reservations, r));
  // Cambios de habitación: no llega ni se va nadie, van en su propia lista
  const cambios = cambiosDe(reservations, fmt(TODAY)).sort((x, y) => (x.paso === 'manana') - (y.paso === 'manana'));
  const cambioSub = { dejar: 'Hoy, desde las 11', espera: 'Está esperando la habitación', hecho: 'Ya se cambió ✓', manana: 'Mañana · avisarle' };
  // Se van mañana (para organizar la limpieza y los check-outs del día siguiente)
  const coTomorrow = reservations.filter(
    (r) => r.checkOut === fmt(addDays(TODAY, 1)) && r.status !== 'cancelada' && r.status !== 'finalizada' && !vaA(reservations, r)
  );
  // Estrategia de la semana: patrón de las últimas 4 semanas (cambia los lunes)
  const pattern = weeklyPattern(reservations);
  const lunes = fmt(addDays(TODAY, -((TODAY.getDay() + 6) % 7)));

  // ── Píldoras "Se viene" y "Estrategia" (arriba, con circulito rojo de novedades por persona) ──
  const radar = useRadar();
  const quien = quienDe(deviceName);
  const [vistos, setVistos] = useState(null); // Set de lo que vio esta persona; null = sin tabla (sin circulitos)
  const [hoja, setHoja] = useState(null); // 'evento' | 'estrategia'
  const [nuevosAlAbrir, setNuevosAlAbrir] = useState(null);
  useEffect(() => {
    let vivo = true;
    cargarVistos(quien).then((v) => vivo && setVistos(v)).catch(() => {});
    return () => { vivo = false; };
  }, [quien]);
  const ahoraEv = radar.st.ok ? eventosAhora(radar, reservations, vistos) : [];
  const evNuevos = vistos ? ahoraEv.filter((x) => !vistos.has('evento:' + x.e.id)) : [];
  const evUrgente = ahoraEv.some((x) => urgente(x.e, x.pct));
  const estrClave = 'estrategia:' + lunes;
  const estrNueva = !!(vistos && pattern.length && !vistos.has(estrClave));
  const verVistos = (claves) => {
    if (!vistos || !claves.length) return;
    setVistos((v) => new Set([...(v || []), ...claves]));
    marcarVistos(quien, claves).catch(() => {});
  };
  const abrirSeViene = () => {
    setNuevosAlAbrir(new Set(evNuevos.map((x) => x.e.id)));
    setHoja('evento');
    verVistos(evNuevos.map((x) => 'evento:' + x.e.id));
  };
  const abrirEstrategia = () => {
    setHoja('estrategia');
    if (estrNueva) verVistos([estrClave]);
  };
  const isMobileW = typeof window !== 'undefined' && window.innerWidth < 769;
  // Píldora de Inicio con circulito rojo (como la de Cumpleaños)
  const pildora = ({ icon, label, color, bg = null, ink = null, badge = 0, onClick }) => (
    <button
      key={label.split(' ')[0]}
      className={badge ? 'tap pop-in' : 'tap'}
      onClick={onClick}
      style={{
        position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 20,
        fontFamily: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer', border: 'none',
        background: bg || 'var(--card)', color: ink || 'var(--ink-2)', boxShadow: bg ? 'none' : 'var(--shadow)',
      }}
    >
      <Icon name={icon} size={16} color={color} />
      {label}
      {badge > 0 && (
        <span
          style={{
            position: 'absolute', top: -6, right: -6, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9,
            background: 'var(--red)', color: '#fff', fontSize: 11, fontWeight: 800, lineHeight: '18px', textAlign: 'center', boxSizing: 'border-box',
          }}
        >
          {badge}
        </span>
      )}
    </button>
  );
  const pending = reservations.filter(
    (r) => r.status !== 'cancelada' && r.paid < r.totalAmount
  );
  // Booking cobra y transfiere el jueves siguiente a la salida (dic 2026; antes era la VCC).
  // Próximos 3 jueves con lo que va a llegar (monto de las reservas, antes de la comisión).
  const transfers = proximasTransferencias(reservations, fmt(TODAY), 3);
  // Booking cargadas antes del cambio: falta el OK de "Cobrado por Booking"
  const bkRevisar = porRevisarBooking(reservations, fmt(TODAY));
  
  // Tarjetas del panorama: ícono en círculo de color, número grande, nombre corto (como Itzé Limpieza)
  const tiles = [
    {
      label: 'Llegan hoy',
      val: ciToday.length,
      icon: 'rin',
      col: 'var(--c-2563EB)',
      bg: 'var(--c-EFF6FF)',
      onClick: () => {
        const el = document.getElementById('seccion-ingresos');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        // Apagamos y prendemos la animación (3 pulsos de 0,8 s después de bajar)
        setPulseIn(false);
        setTimeout(() => setPulseIn(true), 300);
        setTimeout(() => setPulseIn(false), 2700);
      },
    },
    {
      label: 'Se van hoy',
      val: coToday.length,
      icon: 'rout',
      col: 'var(--c-EA580C)',
      bg: 'var(--c-FFF7ED)',
      onClick: () => {
        const el = document.getElementById('seccion-salidas');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setPulseOut(false);
        setTimeout(() => setPulseOut(true), 300);
        setTimeout(() => setPulseOut(false), 2700);
      },
    },
    {
      label: 'En casa',
      val: active.length,
      icon: 'bed',
      col: 'var(--c-059669)',
      bg: 'var(--c-ECFDF5)',
      onClick: () => onGoTo('calendario', 'hospedado'),
    },
    {
      label: 'Saldos pendientes',
      val: pending.length,
      icon: 'wallet',
      col: 'var(--c-DC2626)',
      bg: 'var(--c-FEF2F2)',
      onClick: () => {
        onGoTo('finanzas');
        setTimeout(() => {
          const el = document.getElementById('seccion-saldos-pendientes');
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 400);
      },
    },
    {
      label: 'Ocupación de hoy',
      val: (() => {
        // Las habitaciones cerradas hoy no se pueden vender: no cuentan
        const totalRooms = properties.reduce((s, p) => s + (p.rooms || 1), 0) - nochesCerradas(reservations, fmt(TODAY), fmt(TODAY)).length;
        return totalRooms > 0 ? Math.round((active.length / totalRooms) * 100) + '%' : '0%';
      })(),
      icon: 'chart',
      col: 'var(--c-7C3AED)',
      bg: 'var(--c-F5F3FF)',
      onClick: () => onGoTo('calendario', 'hospedado'),
    },
  ];

  // Ícono en círculo de color (tarjetas y filas)
  const dot = (icon, col, bg, size = 34) => (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        background: bg,
        color: col,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <Icon name={icon} size={Math.round(size * 0.53)} strokeWidth={2.2} />
    </span>
  );

  const roomChip = (room) =>
    room ? (
      <span style={{ background: 'var(--fill)', color: 'var(--ink-2)', padding: '2px 7px', borderRadius: 7, fontSize: 12, fontWeight: 700, lineHeight: 1.2 }}>
        {room}
      </span>
    ) : null;

  const row = (r, liI, { icon, col, bg, pulse, after = null, right = null, sub = null }) => {
    const prop = PROPS.find((p) => p.id === r.propertyId);
    return (
      <div
        className="li-in dash-row"
        key={r.id + icon}
        onClick={() => onGoTo('abrir_reserva', r)}
        style={{ '--i': liI, animation: pulse || undefined }}
      >
        {dot(icon, col, bg, 32)}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, fontSize: 15.5, color: 'var(--ink)' }}>{r.guestName}</span>
            {roomChip(r.room)}
            {after}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--mut)', marginTop: 2 }}>{sub ?? prop?.name}</div>
        </div>
        {right ?? <Badge status={r.status} />}
      </div>
    );
  };

  return (
    <div style={{ maxWidth: 820 }}>
      {/* Pulsos al tocar "Llegan hoy" / "Se van hoy" y filas de las listas */}
      <style>{dashboardCss}</style>

      <div style={{ marginBottom: 20, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <h2 style={{ margin: '4px 0 0', fontSize: 30, fontWeight: 'var(--w-title)', color: 'var(--ink)', letterSpacing: 'var(--ls-title)', lineHeight: 1.15 }}>
          {/* "Buen día, Gian ☀️": tocar el nombre cambia quién usa el aparato */}
          {deviceName && onWho ? (
            <>
              {hello.text.replace(`, ${deviceName}`, ', ')}
              <span
                onClick={onWho}
                title="Cambiar quién usa este aparato"
                style={{ cursor: 'pointer', textDecoration: 'underline dotted var(--handle)', textUnderlineOffset: 7, textDecorationThickness: 2 }}
              >
                {deviceName}
              </span>
            </>
          ) : (
            hello.text
          )}{' '}
          <span style={{ fontSize: 26 }}>{hello.emoji}</span>
        </h2>
        <div style={{ fontSize: 17, fontWeight: 600, color: 'var(--mut)' }}>
          {(() => {
            const t = now.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
            return t.charAt(0).toUpperCase() + t.slice(1);
          })()}
        </div>
        {/* El día en palabras (1 a 3 renglones) */}
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {summary.map((line, i) => (
            <div
              key={line}
              className="li-in"
              style={{ '--i': i, fontSize: 15.5, color: i === 0 ? 'var(--ink)' : 'var(--ink-2)', fontWeight: i === 0 ? 600 : 500, lineHeight: 1.4 }}
            >
              {line}
            </div>
          ))}
        </div>
        {/* Cumpleaños: siempre está; si alguien cumple hoy y no lo saludamos, se marca como aviso */}
        <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-start' }}>
          <button
            className={bdPending.length ? 'tap pop-in' : 'tap'}
            onClick={() => onGoTo('huespedes', { birthday: bdPending.length === 1 ? bdPending[0].g.key : bdToday.length === 1 ? bdToday[0].g.key : null })}
            style={{
              position: 'relative',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 14px',
              borderRadius: 20,
              fontFamily: 'inherit',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
              border: 'none',
              background: bdPending.length ? 'var(--c-FCE7F3)' : 'var(--card)',
              color: bdPending.length ? 'var(--c-9D174D)' : 'var(--ink-2)',
              boxShadow: bdPending.length ? 'none' : 'var(--shadow)',
            }}
          >
            <Icon name="cake" size={16} color={bdPending.length ? 'var(--c-DB2777)' : 'var(--c-EC4899)'} />
            {bdPending.length === 1
              ? `Hoy cumple ${bdPending[0].g.name} · Saludar`
              : bdPending.length > 1
              ? `Hoy cumplen ${bdPending.length} huéspedes · Saludar`
              : bdToday.length
              ? 'Cumpleaños · ya saludados ✓'
              : bdWeek
              ? `Cumpleaños · ${bdWeek} esta semana`
              : 'Cumpleaños'}
            {bdPending.length > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: -6,
                  right: -6,
                  minWidth: 18,
                  height: 18,
                  padding: '0 5px',
                  borderRadius: 9,
                  background: 'var(--red)',
                  color: '#fff',
                  fontSize: 11,
                  fontWeight: 800,
                  lineHeight: '18px',
                  textAlign: 'center',
                  boxSizing: 'border-box',
                }}
              >
                {bdPending.length}
              </span>
            )}
          </button>
          {/* Se viene (radar de eventos): circulito = eventos en su momento que esta persona todavía no vio;
              roja si alguno está "¡Prepararse ya!". No aparece si falta el SQL del radar. */}
          {radar.st.ok && pildora({
            icon: 'megaphone',
            label: ahoraEv.length ? `Se viene · ${ahoraEv.length}` : 'Se viene',
            color: 'var(--c-DB2777)',
            bg: evUrgente ? 'var(--c-FCE7F3)' : null,
            ink: evUrgente ? 'var(--c-9D174D)' : null,
            badge: evNuevos.length,
            onClick: abrirSeViene,
          })}
          {/* Estrategia de la semana: circulito cuando cambió (los lunes) y esta persona no la vio */}
          {pildora({
            icon: 'target',
            label: 'Estrategia',
            color: 'var(--c-4F46E5)',
            badge: estrNueva ? pattern.length : 0,
            onClick: abrirEstrategia,
          })}
          {/* Activar avisos con la app cerrada (desaparece cuando ya están activos en este aparato) */}
          {deviceName && <PushButton deviceName={deviceName} />}
        </div>
      </div>

      {/* Panorama del día */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill,minmax(112px,1fr))',
          gap: 10,
          marginBottom: 20,
        }}
      >
        {tiles.map((k, liI) => (
          <div
            className="li-in tap dash-tile"
            key={k.label}
            onClick={k.onClick}
            style={{ '--i': liI }}
          >
            {dot(k.icon, k.col, k.bg, 36)}
            <div style={{ fontSize: 28, fontWeight: 'var(--w-title)', color: 'var(--ink)', letterSpacing: 'var(--ls-title)', marginTop: 10, lineHeight: 1 }}>
              <CountUp value={k.val} />
            </div>
            <div style={{ fontSize: 13, color: 'var(--mut)', marginTop: 4, fontWeight: 600, lineHeight: 1.25 }}>{k.label}</div>
          </div>
        ))}
      </div>

      {/* Movimientos de Mary sin ver: arriba de todo lo del día, hasta que se marcan "Visto" */}
      {movs.length > 0 && (
        <section className="ui-card pop-in" style={{ padding: '4px 0 6px', marginBottom: 16 }}>
          <h3 style={{ margin: '14px 16px 6px', fontSize: 18, fontWeight: 'var(--w-title)', letterSpacing: '-.01em', color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon name="sparkles" size={20} color="var(--acc-limpieza)" strokeWidth={2.2} />
            <span style={{ flex: 1 }}>Movimientos de Mary</span>
            <span style={{ minWidth: 22, height: 22, padding: '0 6px', borderRadius: 11, background: 'var(--red)', color: '#fff', fontSize: 12.5, fontWeight: 800, lineHeight: '22px', textAlign: 'center', boxSizing: 'border-box' }}>
              {movs.length}
            </span>
          </h3>
          {movs.map((m, liI) => {
            const tp = MOV_TIPO[m.tipo] || MOV_TIPO.edicion;
            const tx = movTexto(m);
            return (
              <div className="li-in dash-row" key={m.id} style={{ '--i': liI }} onClick={() => onOpenMov && onOpenMov(m)}>
                {dot(tp.icon, tp.col, tp.bg, 32)}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--ink)', lineHeight: 1.3 }}>{tx.title}</div>
                  <div style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: 2, lineHeight: 1.35 }}>{tx.body}</div>
                  <div style={{ fontSize: 12, color: 'var(--mut)', marginTop: 2 }}>{cuando(m.creado_en)}</div>
                </div>
                <button
                  className="tap"
                  onClick={(e) => { e.stopPropagation(); onVisto && onVisto([m.id]); }}
                  style={{ flexShrink: 0, border: 'none', borderRadius: 18, padding: '8px 14px', minHeight: 36, background: 'var(--acc-soft)', color: 'var(--acc)', fontFamily: 'inherit', fontSize: 14, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                >
                  <Icon name="check" size={15} strokeWidth={2.6} /> Visto
                </button>
              </div>
            );
          })}
          {movs.length > 1 && (
            <div style={{ padding: '8px 16px 6px', textAlign: 'right' }}>
              <button
                className="tap"
                onClick={() => onVisto && onVisto(movs.map((m) => m.id))}
                style={{ border: 'none', background: 'none', color: 'var(--acc)', fontFamily: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer', padding: '6px 0' }}
              >
                Marcar todos como vistos
              </button>
            </div>
          )}
        </section>
      )}

      {/* Insumos que faltan (los avisa Mary desde Equipo): arriba, para que no se pierdan */}
      {insOrden.length > 0 && (
        <section className="ui-card pop-in" style={{ padding: '4px 0 6px', marginBottom: 16 }}>
          <h3 onClick={() => onGoTo('equipo')} style={{ margin: '14px 16px 6px', fontSize: 18, fontWeight: 'var(--w-title)', letterSpacing: '-.01em', color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
            <Icon name="package" size={20} color="var(--acc-limpieza)" strokeWidth={2.2} />
            <span style={{ flex: 1 }}>Insumos por reponer</span>
            <span style={{ minWidth: 22, height: 22, padding: '0 6px', borderRadius: 11, background: insOrden.some((s) => s.urgente) ? 'var(--red)' : 'var(--acc-limpieza)', color: '#fff', fontSize: 12.5, fontWeight: 800, lineHeight: '22px', textAlign: 'center', boxSizing: 'border-box' }}>
              {insOrden.length}
            </span>
          </h3>
          {insOrden.map((s, liI) => (
            <div className="li-in dash-row" key={s.id} style={{ '--i': liI, cursor: 'default' }}>
              {dot(s.urgente ? 'warning' : 'package', s.urgente ? 'var(--red)' : 'var(--acc-limpieza)', s.urgente ? 'var(--c-FEE2E2)' : 'var(--c-FFF7ED)', 32)}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--ink)', lineHeight: 1.3 }}>{s.nombre}</div>
                <div style={{ fontSize: 13, color: s.urgente ? 'var(--red)' : 'var(--ink-2)', marginTop: 2, lineHeight: 1.35, fontWeight: s.urgente ? 600 : 400 }}>
                  {s.urgente ? 'Se acabó' : 'Queda poco'}
                  <span style={{ color: 'var(--mut)', fontWeight: 400 }}> · {(s.creado_por_nombre ? s.creado_por_nombre.split(' ')[0] + ', ' : '') + cuando(s.creado_en)}</span>
                </div>
              </div>
              <button
                className="tap"
                onClick={() => reponer(s)}
                style={{ flexShrink: 0, border: 'none', borderRadius: 18, padding: '8px 14px', minHeight: 36, background: 'var(--acc-soft)', color: 'var(--acc)', fontFamily: 'inherit', fontSize: 14, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5 }}
              >
                <Icon name="check" size={15} strokeWidth={2.6} /> Repuesto
              </button>
            </div>
          ))}
        </section>
      )}

      {/* Cambian de habitación (hoy y mañana) */}
      {cambios.length > 0 && (
        <Group title="Cambian de habitación" icon="shuffle" col="var(--c-7C3AED)">
          {cambios.map((c, liI) =>
            row(c.paso === 'dejar' || c.paso === 'manana' ? c.de : c.a, liI, {
              icon: 'shuffle', col: 'var(--c-7C3AED)', bg: 'var(--c-F5F3FF)', sub: cambioSub[c.paso],
              right: <b style={{ fontSize: 14, color: c.paso === 'espera' ? 'var(--c-B45309)' : 'var(--c-6D28D9)', whiteSpace: 'nowrap' }}>{roomNum(c.de.room)} → {roomNum(c.a.room)}</b>,
            })
          )}
        </Group>
      )}

      {/* Llegan hoy */}
      {ciToday.length > 0 && (
        <Group id="seccion-ingresos" title={`Llegan hoy (${ciToday.length})`} icon="rin" col="var(--c-2563EB)">
          {ciToday.map((r, liI) =>
            row(r, liI, { icon: 'rin', col: 'var(--c-2563EB)', bg: 'var(--c-EFF6FF)', pulse: pulseIn ? 'pulseBlue 0.8s ease-in-out 3' : null })
          )}
        </Group>
      )}

      {/* Se van hoy */}
      {coToday.length > 0 && (
        <Group id="seccion-salidas" title={`Se van hoy (${coToday.length})`} icon="rout" col="var(--c-EA580C)">
          {coToday.map((r, liI) =>
            row(r, liI, { icon: 'rout', col: 'var(--c-EA580C)', bg: 'var(--c-FFF7ED)', pulse: pulseOut ? 'pulseOrange 0.8s ease-in-out 3' : null, after: <LateBadge r={r} /> })
          )}
        </Group>
      )}

      {/* Se van mañana */}
      {coTomorrow.length > 0 && (
        <Group title={`Se van mañana (${coTomorrow.length})`} icon="rout" col="var(--c-EA580C)">
          {coTomorrow.map((r, liI) =>
            row(r, liI, { icon: 'rout', col: 'var(--c-EA580C)', bg: 'var(--c-FFF7ED)', after: <LateBadge r={r} /> })
          )}
        </Group>
      )}

      {/* Booking por revisar: cargadas antes de que Booking cobre */}
      {bkRevisar.length > 0 && (
        <Group title={`Booking por revisar (${bkRevisar.length})`} icon="card" col="var(--c-1E40AF)">
          <div style={{ fontSize: 12.5, color: 'var(--mut)', padding: '0 16px 6px', lineHeight: 1.4 }}>
            Cargadas antes del cambio. Revisá en Booking cada una: si la cobra Booking, tocá "Cobrado por Booking"; si es de antes y tiene saldo pendiente, se cobra como siempre.
          </div>
          {bkRevisar.map((r, liI) =>
            row(r, liI, {
              icon: 'card',
              col: 'var(--c-1E40AF)',
              bg: 'var(--c-DBEAFE)',
              sub: 'Llega el ' + payoutText(r.checkIn),
              right: (
                <span style={{ fontWeight: 800, fontSize: 15, color: 'var(--c-1E40AF)', whiteSpace: 'nowrap' }}>
                  {currency(Number(r.totalAmount) - Number(r.paid))}
                </span>
              ),
            })
          )}
        </Group>
      )}

      {/* Booking nos transfiere (jueves siguiente a la salida) */}
      {transfers.length > 0 && (
        <Group title="Booking nos transfiere" icon="card" col="var(--c-1E40AF)">
          {transfers.map((t, liI) => {
            const nombres = t.reservas.map((r) => (r.guestName || '').split(' ')[0]).filter(Boolean);
            const quien = nombres.length > 3 ? nombres.slice(0, 3).join(', ') + ` y ${nombres.length - 3} más` : nombres.join(', ');
            return (
              <div key={t.fecha} className="li-in dash-row" style={{ '--i': liI, cursor: 'default' }}>
                {dot('card', 'var(--c-1E40AF)', 'var(--c-DBEAFE)', 32)}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 15.5, color: 'var(--ink)', textTransform: 'capitalize' }}>
                    {payoutText(t.fecha)}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--mut)', marginTop: 2 }}>
                    {t.reservas.length === 1 ? '1 reserva' : `${t.reservas.length} reservas`}
                    {quien ? ` · ${quien}` : ''}
                  </div>
                </div>
                <span style={{ fontWeight: 800, fontSize: 15, color: 'var(--c-1E40AF)', whiteSpace: 'nowrap' }}>
                  {currency(t.total)}
                  <span style={{ display: 'block', fontSize: 11, fontWeight: 600, color: 'var(--mut)', textAlign: 'right' }}>+ impuestos</span>
                </span>
              </div>
            );
          })}
          <div style={{ fontSize: 12, color: 'var(--mut)', padding: '6px 16px 8px', lineHeight: 1.4 }}>
            Total de las reservas según Flow, más impuestos. El monto exacto está en Booking. La comisión se le paga aparte.
          </div>
        </Group>
      )}

      {/* Hojas de las píldoras */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {hoja === 'evento' && (
              <Modal key="seviene" title="Se viene" icon="megaphone" onClose={() => setHoja(null)} isMobile={isMobileW} tall>
                <SeVieneLista radar={radar} reservations={reservations} canEdit onGoTo={(t, x) => { setHoja(null); onGoTo(t, x); }} nuevos={nuevosAlAbrir} />
              </Modal>
            )}
            {hoja === 'estrategia' && (
              <Modal key="estrategia" title="Estrategia de la semana" icon="target" onClose={() => setHoja(null)} isMobile={isMobileW}>
                <div className="ui-card" style={{ padding: '2px 0' }}>
                  {pattern.length === 0 ? (
                    <div style={{ fontSize: 13.5, color: 'var(--mut)', padding: '14px 16px', lineHeight: 1.45 }}>
                      Por ahora no hay nada para cambiar: con las últimas 4 semanas la mezcla de huéspedes está pareja (o todavía hay pocas noches). Se renueva cada lunes.
                    </div>
                  ) : (
                    pattern.map((it, i) => (
                      <div key={i} className="li-in ui-row" style={{ '--i': i, alignItems: 'flex-start', gap: 10, cursor: 'default' }}>
                        <span style={{ color: 'var(--c-4F46E5)', flexShrink: 0, marginTop: 2 }}>
                          <Icon name={it.icon} size={18} />
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--ink)' }}>{it.title}</div>
                          <div style={{ fontSize: 13, color: 'var(--ink-2)', lineHeight: 1.45, marginTop: 2 }}>{it.text}</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--mut)', margin: '10px 4px 0', lineHeight: 1.45 }}>
                  Según quiénes vinieron las últimas 4 semanas, comparado con las 4 anteriores. Se renueva cada lunes. El detalle de cada mes está en Finanzas, tocando "Segmentación física".
                </div>
                <button
                  type="button"
                  className="tap"
                  onClick={() => { setHoja(null); onGoTo('finanzas'); }}
                  style={{ marginTop: 12, width: '100%', padding: '11px 14px', border: 'none', borderRadius: 14, background: 'var(--c-EEF2FF)', color: 'var(--c-4F46E5)', fontWeight: 700, fontSize: 14, fontFamily: 'inherit', cursor: 'pointer' }}
                >
                  Ver en Finanzas
                </button>
              </Modal>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}

/* eslint-disable */
// @ts-nocheck
import { useState, useEffect } from 'react';
import { motion, useDragControls } from 'motion/react';
import { FADE, SPRING_SHEET, shouldClose, dragStartOk } from '../ui/Motion';
import { Badge } from '../ui/Badge';
import { Icon, ic } from '../ui/Icon';
import { srcLabel, srcColor, BLOCK_COLORS, ROOMS } from '../../lib/constants';
import { fmtD, fmtDT, diffDays, currency, fmt, addDays } from '../../lib/dates';
import { waLink, stayInfo, stayBadge, guestKey, makeResolver } from '../../lib/guests';
import { lastVisitText, birthdayInStay, birthdayText, birthdayMessage, companionWelcome, langFor, markGreeted } from '../../lib/guestMessages';
import { DocLink } from '../ui/DocLink';
import { LATE_COLORS } from '../ui/LateBadge';
import { LatePicker } from './LatePicker';
import { lateHour, lateCostOf, findConflicts, calcStayTotal, isFreeStay } from '../../lib/reservations';
import { freeStayText, noGratoQuien } from '../../lib/voice';
import { groupOf, groupTitular, groupName, hasOwnContact, balanceOf, repartirCobro } from '../../lib/groups';
import { GROUP_COLORS } from '../ui/GroupBadge';
import { quoteRoom, pricingMatches } from '../../lib/rates';
import { QuoteInfo } from './QuoteInfo';
import { cobraBooking, bookingPayout, payoutText } from '../../lib/booking';

// ── NO GRATO ──────────────────────────────────────────────────────────────────
// Recuadro rojo del panel con el motivo: así quien abra la reserva sabe qué pasó y se lo puede explicar.
// Los dueños lo cambian con el lápiz (o lo cargan en las marcadas antes de que existiera el campo).
function NoGratoBox({ res, onSave }) {
  const [edit, setEdit] = useState(false);
  const [txt, setTxt] = useState(res.listaNegraMotivo || '');
  const [saving, setSaving] = useState(false);
  useEffect(() => setEdit(false), [res.id]);
  const motivo = (res.listaNegraMotivo || '').trim();
  const quien = noGratoQuien(res.listaNegraPor, res.listaNegraFecha);
  const save = async () => {
    if (!onSave || saving || !txt.trim()) return;
    setSaving(true);
    const ok = await onSave(res.id, txt.trim());
    setSaving(false);
    if (ok) setEdit(false);
  };
  return (
    <div className="pop-in" style={{ background: 'var(--c-FEF2F2)', border: '1px solid var(--c-FECACA)', borderRadius: 16, padding: '10px 14px', marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ flex: 1, fontSize: 11, fontWeight: 800, color: 'var(--c-991B1B)', textTransform: 'uppercase', letterSpacing: 0.4, display: 'flex', alignItems: 'center', gap: 5 }}>
          <Icon name="warning" size={13} /> Por qué es no grato
        </span>
        {onSave && !edit && (
          <button type="button" className="tap" onClick={() => { setTxt(res.listaNegraMotivo || ''); setEdit(true); }}
            style={{ border: 'none', background: 'none', color: 'var(--c-DC2626)', fontFamily: 'inherit', fontSize: 13.5, fontWeight: 700, cursor: 'pointer', padding: '4px 0', display: 'flex', alignItems: 'center', gap: 4 }}>
            <Icon name="edit" size={14} />{motivo ? 'Cambiar' : 'Escribir'}
          </button>
        )}
      </div>
      {edit ? (
        <>
          <MotivoField value={txt} onChange={setTxt} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="tap" onClick={() => setEdit(false)} style={sheetBtn('var(--fill)', 'var(--ink)')}>Cancelar</button>
            <button type="button" className="tap" onClick={save} disabled={saving || !txt.trim()}
              style={{ ...sheetBtn('var(--c-DC2626)', '#fff'), opacity: txt.trim() ? 1 : 0.5 }}>{saving ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </>
      ) : motivo ? (
        <div style={{ marginTop: 4, fontSize: 14, color: 'var(--c-7F1D1D)', fontWeight: 600, lineHeight: 1.4, whiteSpace: 'pre-wrap' }}>{motivo}</div>
      ) : (
        <div style={{ marginTop: 4, fontSize: 13, color: 'var(--c-991B1B)' }}>
          No se anotó qué pasó.{onSave ? ' Tocá Escribir para dejarlo anotado.' : ''}
        </div>
      )}
      {quien && !edit && <div style={{ marginTop: 6, fontSize: 12, color: 'var(--c-B91C1C)', opacity: 0.85 }}>{quien}</div>}
    </div>
  );
}
// Campo del motivo (el mismo al marcar y al cambiarlo)
function MotivoField({ value, onChange }) {
  return (
    <>
      <textarea autoFocus value={value} onChange={(e) => onChange(e.target.value)} rows={3}
        placeholder="Ej. Rompió la cerradura de la habitación 3 y no quiso pagarla"
        style={{ width: '100%', marginTop: 8, padding: '10px 12px', border: '1px solid var(--c-FECACA)', borderRadius: 'var(--r-field)', background: 'var(--card)', color: 'var(--ink)', fontSize: 14, fontFamily: 'inherit', outline: 'none', resize: 'vertical', boxSizing: 'border-box' }} />
      <div style={{ fontSize: 12, color: 'var(--mut)', marginTop: 4, lineHeight: 1.35 }}>
        Lo va a ver quien cargue una reserva de esta persona más adelante, para saber qué pasó y poder explicárselo.
      </div>
    </>
  );
}
const sheetBtn = (bg, col) => ({ border: 'none', borderRadius: 10, padding: '8px 14px', minHeight: 36, background: bg, color: col, fontFamily: 'inherit', fontSize: 14, fontWeight: 700, cursor: 'pointer' });

// ── DRAWER ────────────────────────────────────────────────────────────────────
// Recuadro "Nota para el equipo" del panel: se lee y se cambia con el lápiz, sin abrir Editar.
function NotaEquipoBox({ res, onSave }) {
  const [edit, setEdit] = useState(false);
  const [txt, setTxt] = useState(res.notaEquipo || '');
  const [saving, setSaving] = useState(false);
  const nota = (res.notaEquipo || '').trim();
  const save = async () => {
    if (!onSave || saving) return;
    setSaving(true);
    const ok = await onSave(res, txt.trim());
    setSaving(false);
    if (ok) setEdit(false);
  };
  const btn = (bg, col) => ({ border: 'none', borderRadius: 10, padding: '8px 14px', minHeight: 36, background: bg, color: col, fontFamily: 'inherit', fontSize: 14, fontWeight: 700, cursor: 'pointer' });
  return (
    <div style={{ background: 'var(--c-FFF7ED)', border: '1px solid var(--c-FDBA74)', borderRadius: 16, padding: '10px 14px', marginBottom: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ flex: 1, fontSize: 11, fontWeight: 800, color: 'var(--c-9A3412)', textTransform: 'uppercase', letterSpacing: 0.4, display: 'flex', alignItems: 'center', gap: 5 }}>
          <Icon name="chat" size={13} /> Nota para el equipo
        </span>
        {onSave && !edit && (
          <button type="button" className="tap" onClick={() => { setTxt(res.notaEquipo || ''); setEdit(true); }}
            style={{ border: 'none', background: 'none', color: 'var(--c-EA580C)', fontFamily: 'inherit', fontSize: 13.5, fontWeight: 700, cursor: 'pointer', padding: '4px 0', display: 'flex', alignItems: 'center', gap: 4 }}>
            <Icon name="edit" size={14} />{nota ? 'Cambiar' : 'Escribir'}
          </button>
        )}
      </div>
      {edit ? (
        <>
          <textarea autoFocus value={txt} onChange={(e) => setTxt(e.target.value)} rows={3}
            placeholder="Ej. Dejar toallas extra"
            style={{ width: '100%', marginTop: 8, padding: '10px 12px', border: '1px solid var(--c-FDBA74)', borderRadius: 'var(--r-field)', background: 'var(--card)', color: 'var(--ink)', fontSize: 14, fontFamily: 'inherit', outline: 'none', resize: 'vertical', boxSizing: 'border-box' }} />
          <div style={{ display: 'flex', gap: 8, marginTop: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="tap" onClick={() => setEdit(false)} style={btn('var(--fill)', 'var(--ink)')}>Cancelar</button>
            <button type="button" className="tap" onClick={save} disabled={saving} style={btn('var(--c-EA580C)', '#fff')}>{saving ? 'Guardando…' : 'Guardar'}</button>
          </div>
        </>
      ) : nota ? (
        <div style={{ marginTop: 4, fontSize: 14, color: 'var(--ink)', fontWeight: 600, lineHeight: 1.4, whiteSpace: 'pre-wrap' }}>{nota}</div>
      ) : (
        <div style={{ marginTop: 4, fontSize: 13, color: 'var(--mut)' }}>Sin nota todavía.</div>
      )}
    </div>
  );
}

export function ResDrawer({
  res,
  onClose,
  onEdit,
  onDelete,
  onToggleBlacklist,
  onBlacklistMotivo = null, // (id, motivo) => Promise<boolean>: cambiar el motivo de no grato
  properties,
  allRes,
  guestDecisions = [],
  isMobile,
  onCheckIn,
  onCheckOut,
  onSetLate,
  onOpenRes,
  onPay,
  onAddRoom,
  onUngroup,
  tarifas = [],
  equipo = null, // paso 9: panel abierto desde Equipo (Mary): { onCobrar(res, monto, forma) }
  onNotaEquipo = null, // (res, texto) => Promise<boolean>: guardar la nota para el equipo sin abrir Editar
}) {
  const drag = useDragControls(); // gesto para cerrar arrastrando (ver la hoja más abajo)
  // "No grato" es un caso raro: enlace chico al pie y pide confirmar antes de marcar
  const [askBlacklist, setAskBlacklist] = useState(false);
  const [blMotivo, setBlMotivo] = useState(''); // qué pasó (obligatorio para marcar)
  const [blSaving, setBlSaving] = useState(false);
  useEffect(() => {
    setAskBlacklist(false);
    setBlMotivo('');
  }, [res?.id]);
  // Late check-out rápido (se pide mucho durante la estancia)
  const [lateEdit, setLateEdit] = useState(false);
  const [lh, setLh] = useState('');
  const [lc, setLc] = useState('');
  const [lateSaving, setLateSaving] = useState(false);
  useEffect(() => setLateEdit(false), [res?.id]);
  const openLate = () => {
    setLh(lateHour(res));
    setLc(lateHour(res) ? lateCostOf(res) : '');
    setLateEdit(true);
  };
  const saveLate = async (hora, costo) => {
    if (!onSetLate || lateSaving) return;
    setLateSaving(true);
    const ok = await onSetLate(res.id, hora, costo);
    setLateSaving(false);
    if (ok) setLateEdit(false);
  };
  // ── GRUPO: varias habitaciones del mismo titular ──
  const members = groupOf(allRes, res).map((m) => (m.id === res.id ? res : m));
  const inGroup = members.length > 1;
  const titular = inGroup ? groupTitular(members) : null; // null = quien reservó no se aloja
  const isTit = inGroup && titular?.id === res.id;
  const bookerName = inGroup ? groupName(members) : '';
  const isActive = res.status === 'por_llegar' || res.status === 'hospedado';
  const needsContact = inGroup && !hasOwnContact(res, members) && isActive;

  // ── VERSIÓN SIMPLE: el día que llega ──
  // Por llegar con entrada hoy (o de antes, sin check-in): solo lo que hace falta para recibirlo.
  // "Ver todo" despliega el panel completo. Las futuras, hospedadas y finalizadas salen completas.
  const llega = res.status === 'por_llegar' && !!res.checkIn && res.checkIn <= fmt(new Date());
  const [verTodo, setVerTodo] = useState(false);
  useEffect(() => setVerTodo(false), [res?.id]);
  const corta = llega && !verTodo;
  // Cargar el documento: abre solo los datos del huésped y al terminar vuelve a esta reserva
  const cargarDoc = equipo ? equipo.onDocumento : (r) => onEdit(r, { focusDoc: true, corto: true });

  // ── SUMAR HABITACIÓN (al grupo, o arma un grupo desde una reserva común) ──
  const canAddRoom = !!onAddRoom && res.propertyId === 'hostel' && isActive;
  const [addOpen, setAddOpen] = useState(false);
  const [addRoom, setAddRoom] = useState('');
  const [addGuests, setAddGuests] = useState(1);
  const [addRate, setAddRate] = useState('');
  const [addExtra, setAddExtra] = useState('');
  const [addSaving, setAddSaving] = useState(false);
  const [askUngroup, setAskUngroup] = useState(false);
  useEffect(() => {
    setAddOpen(false);
    setAskUngroup(false);
  }, [res?.id]);
  const addNights = diffDays(res.checkIn, res.checkOut);
  const addMax = (ROOMS.find((r) => r.id === addRoom) || {}).maxGuests || 6;
  const addPricing = {
    ratePerNight: addRate,
    discountType: 'ninguno',
    discountValue: 0,
    rateLabel: '',
    additionals: Array.from({ length: Math.max(0, addGuests - 2) }, () => ({ ratePerNight: Number(addExtra) || 0, bonificada: false })),
  };
  const addTotal = calcStayTotal(addPricing, addNights, 0);
  // Cotizador: tarifa y adicional del tarifario hasta que se escriben a mano
  const [addAuto, setAddAuto] = useState(true);
  const addQuote = addRoom ? quoteRoom(addRoom, res.checkIn, res.checkOut, addGuests, tarifas) : null;
  const addQuoteOk = !!addQuote && !addQuote.missing;
  const addMatches = addQuoteOk && pricingMatches(addPricing, addQuote);
  useEffect(() => {
    if (!addAuto || !addQuoteOk || addMatches) return;
    setAddRate(addQuote.avg);
    if (addQuote.extraGuests) setAddExtra(addQuote.extraAvg);
  }, [addAuto, addQuoteOk, addMatches, addQuote?.avg, addQuote?.extraAvg, addQuote?.extraGuests]);
  const openAdd = () => {
    setAddOpen(true);
    setAddRoom('');
    setAddGuests(1);
    setAddRate('');
    setAddExtra('');
    setAddAuto(true);
    // El panel aparece arriba (debajo del grupo): lo llevamos a la vista
    setTimeout(() => document.getElementById('add-room-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };
  const saveAdd = async () => {
    if (!addRoom || addRate === '' || addSaving) return;
    setAddSaving(true);
    const ok = await onAddRoom(res, { room: addRoom, totalGuests: addGuests, pricing: addPricing, totalAmount: addTotal });
    setAddSaving(false);
    if (ok) setAddOpen(false);
  };
  // Plata del grupo: las habitaciones canceladas no cuentan
  const vivas = members.filter((m) => m.status !== 'cancelada');
  const enGrupo = inGroup && vivas.length > 1 && res.status !== 'cancelada';
  const groupSaldo = inGroup ? balanceOf(vivas) : 0;
  // Mary en un grupo que no cargó ella: conoce el saldo de cada habitación, no los montos
  const sinTotales = vivas.some((m) => m.sinMontos);
  const [eqPay, setEqPay] = useState(null); // su cobro: 'group' o 'room'
  useEffect(() => setEqPay(null), [res?.id]);
  const toCheckIn = members.filter((m) => m.status === 'por_llegar');
  const toCheckOut = members.filter((m) => m.status === 'hospedado');
  // Cobro rápido desde el panel: 'room' (esta habitación) o 'group' (saldo de todo el grupo)
  const [payMode, setPayMode] = useState(null);
  const [payTarget, setPayTarget] = useState(0);
  const [payMethod, setPayMethod] = useState('efectivo');
  const [paySaving, setPaySaving] = useState(false);
  useEffect(() => setPayMode(null), [res?.id]);
  // Totales del grupo (para cobrar la mitad o todo)
  const groupTotal = vivas.reduce((s, m) => s + (Number(m.totalAmount) || 0), 0);
  const groupPaid = vivas.reduce((s, m) => s + (Number(m.paid) || 0), 0);
  // Reparte lo que se cobra ahora entre las habitaciones que deben, según el saldo de cada una
  // (la del titular primero: ahí va el redondeo). Ninguna queda pagando más que su total.
  const groupPagos = (target, method) => {
    const owing = [...vivas]
      .sort((a, b) => (b.grupoTitular ? 1 : 0) - (a.grupoTitular ? 1 : 0))
      .filter((m) => (Number(m.totalAmount) || 0) > (Number(m.paid) || 0));
    const left = Math.max(0, Math.min(target - groupPaid, groupSaldo));
    if (!owing.length || left <= 0) return [];
    const parts = repartirCobro(left, owing.map((m) => (Number(m.totalAmount) || 0) - (Number(m.paid) || 0)));
    return owing
      .map((m, i) => ({ id: m.id, room: m.room, add: parts[i], paid: (Number(m.paid) || 0) + parts[i], paymentMethod: method }))
      .filter((x) => x.add > 0);
  };
  const openPay = (mode) => {
    setPayMode(mode);
    setPayTarget(mode === 'group' ? groupTotal : Number(res.totalAmount) || 0);
    setPayMethod(res.paymentMethod && !['vcc', 'booking'].includes(res.paymentMethod) ? res.paymentMethod : 'efectivo');
  };
  const savePay = async () => {
    if (!onPay || paySaving) return;
    const pagos =
      payMode === 'group'
        ? groupPagos(payTarget, payMethod).map(({ id, paid, paymentMethod }) => ({ id, paid, paymentMethod }))
        : [{ id: res.id, paid: payTarget, paymentMethod: payMethod }];
    if (!pagos.length) return setPayMode(null);
    setPaySaving(true);
    const ok = await onPay(pagos);
    setPaySaving(false);
    if (ok) setPayMode(null);
  };

  const prop = properties.find((p) => p.id === res.propertyId);
  const saldo = res.totalAmount - res.paid;
  const nights = diffDays(res.checkIn, res.checkOut);
  // Qué número de estancia es esta reserva para el huésped
  const stay = stayInfo(allRes, res, guestDecisions);
  const freq = stayBadge(stay);
  // "Vuelve por 3.ª vez · la última fue en agosto, en P2" y cumpleaños durante la estadía (desde la CURP)
  const stayLine = res.lista_negra ? '' : lastVisitText(stay);
  const bday = res.status === 'cancelada' ? null : birthdayInStay(res);
  const lang = langFor(res.guestNationality);
  const pmLabel = {
    efectivo: 'Efectivo',
    transferencia: 'Transferencia',
    debito: 'Débito',
    credito: 'Crédito',
    vcc: 'Tarjeta virtual (VCC)',
    booking: 'Booking',
    otro: 'Otro',
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 150,
        display: 'flex',
        flexDirection: isMobile ? 'column' : 'row',
        justifyContent: isMobile ? 'flex-end' : 'flex-end',
        alignItems: isMobile ? 'stretch' : 'flex-start',
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        style={{ background: 'rgba(0,0,0,.4)', position: 'absolute', inset: 0 }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, pointerEvents: 'none' }}
        transition={FADE}
        onClick={onClose}
      />
      {/* Animación tipo iOS: en el celular sube desde abajo y se cierra deslizando hacia abajo desde la barrita
          o el encabezado de color; en compu entra desde la derecha y se cierra deslizándolo hacia la derecha.
          La X y tocar afuera siguen funcionando. */}
      <motion.div
        initial={isMobile ? { y: '100%' } : { x: '100%' }}
        animate={isMobile ? { y: 0 } : { x: 0 }}
        exit={{ ...(isMobile ? { y: '100%' } : { x: '100%' }), transition: { duration: 0.24, ease: [0.32, 0.72, 0, 1] } }}
        transition={SPRING_SHEET}
        drag={isMobile ? 'y' : 'x'}
        dragListener={false}
        dragControls={drag}
        dragConstraints={isMobile ? { top: 0, bottom: 0 } : { left: 0, right: 0 }}
        dragElastic={isMobile ? { top: 0, bottom: 1 } : { left: 0, right: 1 }}
        onDragEnd={(e, info) => shouldClose(info, isMobile ? 'y' : 'x') && onClose()}
        // Con mouse no se arrastra (así se puede seleccionar y copiar el nombre); con el dedo sí
        onPointerDown={(e) => e.pointerType !== 'mouse' && e.target.closest('[data-drag-handle]') && dragStartOk(e) && drag.start(e)}
        style={{
          position: 'relative',
          width: isMobile ? '100vw' : 380,
          background: 'var(--bg)',
          height: isMobile ? 'auto' : '100%',
          maxHeight: isMobile ? '92vh' : '100%',
          overflowY: 'auto',
          boxShadow: isMobile
            ? '0 -4px 40px rgba(0,0,0,.15)'
            : '-8px 0 32px rgba(0,0,0,.15)',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: isMobile ? 'var(--r-sheet) var(--r-sheet) 0 0' : '0',
        }}
      >
        {isMobile && (
          <div data-drag-handle style={{ padding: '8px 0 8px', touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}>
          <div
            style={{
              width: 38,
              height: 5,
              background: 'var(--handle)',
              borderRadius: 3,
              margin: '0 auto',
            }}
          />
          </div>
        )}
        <div
          data-drag-handle
          style={{
            touchAction: 'none',
            userSelect: isMobile ? 'none' : undefined,
            WebkitUserSelect: isMobile ? 'none' : undefined,
            padding: '16px 20px',
            margin: isMobile ? '0 12px' : 0,
            borderRadius: isMobile ? 'var(--r-card)' : 0,
            // MAGIA: Si está en lista negra usa rojo oscuro, si no, usa el color exacto del estado en el calendario
            background: res.lista_negra 
              ? 'var(--c-991B1B)' 
              : (BLOCK_COLORS[res.status]?.bg || 'var(--c-3B82F6)'), 
            transition: 'background 0.3s ease',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
            }}
          >
            <div>
              {/* Línea superior: Solo el nombre del Hostel limpio */}
              <div
                style={{
                  fontSize: 11,
                  color: 'rgba(255,255,255,.75)',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: 0.4,
                  marginBottom: 6,
                }}
              >
                {prop?.name}
              </div>
              {/* Línea principal: Nombre del Huésped + Placa de Habitación destacada */}
              <div 
                style={{ 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: 8, 
                  flexWrap: 'wrap' 
                }}
              >
                <span style={{ fontSize: 20, fontWeight: 'var(--w-title)', color: '#fff', letterSpacing: '-.01em' }}>
                  {res.guestName}
                </span>
                {res.room && (
                  <span 
                    style={{ 
                      background: 'rgba(255, 255, 255, 0.25)',
                      color: '#fff', 
                      padding: '5px 11px',
                      borderRadius: 8,
                      fontSize: 16,
                      fontWeight: 900,
                      border: '1px solid rgba(255, 255, 255, 0.2)',
                      lineHeight: 1
                    }}
                  >
                    {res.room}
                  </span>
                )}
                {/* ── NUEVA ETIQUETA PAX ── */}
                <span 
                  style={{ 
                    background: 'rgba(0, 0, 0, 0.2)',
                    color: '#fff', 
                    padding: '3px 9px', 
                    borderRadius: 6, 
                    fontSize: 13, 
                    fontWeight: 700,
                    border: '1px solid rgba(0, 0, 0, 0.1)',
                    lineHeight: 1
                  }}
                >
                  {ic('users', 14)}{res.totalGuests || 1} {(Number(res.totalGuests) || 1) === 1 ? 'persona' : 'personas'}
                </span>
                {/* ── NUEVA ETIQUETA PIN TTLOCK ── */}
                {res.pin_acceso && (
                  <span 
                    style={{ 
                      background: 'var(--c-10B981)', 
                      color: '#fff', 
                      padding: '3px 9px', 
                      borderRadius: 6, 
                      fontSize: 13, 
                      fontWeight: 900,
                      border: '1px solid var(--c-059669)',
                      lineHeight: 1,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4
                    }}
                  >
                    <Icon name="pin" size={14} />{res.pin_acceso}
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={onClose}
              aria-label="Cerrar"
              style={{
                background: 'rgba(255,255,255,.22)',
                border: 'none',
                borderRadius: '50%',
                width: 30,
                height: 30,
                cursor: 'pointer',
                fontSize: 18,
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: 'inherit',
                flexShrink: 0,
              }}
            >
              <Icon name="close" size={17} strokeWidth={2.5} />
            </button>
          </div>
        </div>
        <div style={{ padding: 20, flex: 1 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginBottom: 16,
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 6,
            }}
          >
           <Badge status={res.status} large />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {res.lista_negra && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    color: '#fff',
                    background: 'var(--c-DC2626)',
                    padding: '2px 8px',
                    borderRadius: 20,
                  }}
                >
                  {ic('warning', 12)}NO GRATO
                </span>
              )}
              {freq && !res.lista_negra && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: freq.color,
                    background: freq.bg,
                    padding: '2px 8px',
                    borderRadius: 20,
                  }}
                >
                  {ic(freq.icon, 12)}{freq.label}
                </span>
              )}
              {/* Paso 9: la cargó alguien del equipo (solo lo ven los dueños) */}
              {!equipo && res.cargadaPorNombre && (
                <span
                  title="Esta reserva la cargó el equipo desde su vista"
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: 'var(--c-9A3412)',
                    background: 'var(--c-FFEDD5)',
                    padding: '2px 8px',
                    borderRadius: 20,
                  }}
                >
                  {ic('user', 12)}Cargada por {res.cargadaPorNombre}
                </span>
              )}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  background: res.source === 'Booking' ? 'var(--c-EFF6FF)' : 'var(--c-ECFDF5)',
                  padding: '4px 10px',
                  borderRadius: 20,
                  border: `1.5px solid ${res.source === 'Booking' ? 'var(--c-BFDBFE)' : 'var(--c-A7F3D0)'}`,
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: srcColor(res.source),
                  }}
                />
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 800,
                    color: res.source === 'Booking' ? 'var(--c-1E40AF)' : 'var(--c-065F46)',
                  }}
                >
                  {srcLabel(res.source)}
                </span>
              </div>
            </div>
          </div>
          {res.lista_negra && <NoGratoBox res={res} onSave={equipo ? null : onBlacklistMotivo} />}
          {(stayLine || bday) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: -4, marginBottom: 12 }}>
              {stayLine && (
                <div style={{ fontSize: 12.5, color: 'var(--c-475569)', fontWeight: 600 }}>{ic('history', 14)}{stayLine}</div>
              )}
              {bday && (
                <div
                  className="pop-in"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                    background: 'var(--c-FDF2F8)',
                    border: '1.5px solid var(--c-FBCFE8)',
                    borderRadius: 16,
                    padding: '8px 12px',
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--c-9D174D)' }}>{birthdayText(bday)}</span>
                  {/* Saludar por WhatsApp: solo los dueños (Mary no les escribe a los huéspedes) */}
                  {!equipo && res.guestPhone && bday.today && (
                    <a
                      href={`${waLink(res.guestPhone, res.guestPhonePrefix, res.guestNationality)}?text=${encodeURIComponent(birthdayMessage(res.guestName, lang))}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        e.stopPropagation();
                        // Saludado hoy: se apaga el aviso de Inicio en este aparato
                        if (bday.today) markGreeted(makeResolver(guestDecisions)(guestKey(res)));
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '5px 10px',
                        borderRadius: 8,
                        background: 'var(--c-DB2777)',
                        color: '#fff',
                        textDecoration: 'none',
                        fontWeight: 700,
                        fontSize: 12,
                      }}
                    >
                      <Icon name="whatsapp" size={14} /> Saludar
                    </a>
                  )}
                </div>
              )}
            </div>
          )}
          {inGroup && (
            <div
              data-group-band
              style={{
                background: GROUP_COLORS.bg,
                border: `1.5px solid ${GROUP_COLORS.border}`,
                borderRadius: 16,
                padding: '10px 12px',
                marginBottom: 12,
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 800, color: GROUP_COLORS.txt, marginBottom: 8 }}>
                {ic('link', 15)}Grupo de {bookerName}
                {!titular && <span style={{ fontWeight: 600, color: 'var(--c-4B5563)' }}> · no se aloja</span>}
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {members.map((m) => {
                  const here = m.id === res.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={here}
                      onClick={() => onOpenRes && onOpenRes(m)}
                      title={m.guestName}
                      style={{
                        minHeight: 32,
                        padding: '4px 12px',
                        borderRadius: 8,
                        border: `1.5px solid ${here ? GROUP_COLORS.solid : GROUP_COLORS.border}`,
                        background: here ? GROUP_COLORS.solid : 'var(--card)',
                        color: here ? '#fff' : GROUP_COLORS.txt,
                        fontFamily: 'inherit',
                        fontWeight: 800,
                        fontSize: 13,
                        cursor: here ? 'default' : 'pointer',
                      }}
                    >
                      {m.grupoTitular ? '★ ' : ''}
                      {m.room}
                    </button>
                  );
                })}
              </div>
              {needsContact && (
                <button
                  type="button"
                  onClick={() => (llega && cargarDoc ? cargarDoc(res) : onEdit(res, { focusDoc: true }))}
                  style={{
                    ...mainBtn,
                    width: '100%',
                    marginTop: 10,
                    minHeight: 40,
                    fontSize: 13,
                    background: 'var(--card)',
                    border: `1.5px solid ${GROUP_COLORS.txt}`,
                    color: GROUP_COLORS.txt,
                  }}
                >
                  {ic('camera')}Cargar documento del huésped
                </button>
              )}
              {canAddRoom && !addOpen && !corta && (
                <button
                  type="button"
                  onClick={openAdd}
                  style={{
                    ...mainBtn,
                    width: '100%',
                    marginTop: 8,
                    minHeight: 38,
                    fontSize: 13,
                    background: 'transparent',
                    border: `1.5px dashed ${GROUP_COLORS.txt}`,
                    color: GROUP_COLORS.txt,
                  }}
                >
                  {ic('plus')}Sumar habitación al grupo
                </button>
              )}
            </div>
          )}

          {addOpen && (() => {
            const lbl = { display: 'block', fontSize: 10.5, fontWeight: 700, color: 'var(--c-888888)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.4 };
            const inp = { width: '100%', padding: '9px 12px', border: '1.5px solid var(--c-E5E7EB)', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box', background: 'var(--card)' };
            const mine = new Set(members.length ? members.map((m) => m.room) : [res.room]);
            return (
              <div id="add-room-panel" className="pop-in" style={{ background: 'var(--card)', border: `1.5px solid ${GROUP_COLORS.border}`, borderRadius: 12, padding: 12, marginBottom: 12, scrollMarginTop: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: GROUP_COLORS.txt, marginBottom: 4 }}>
                  {ic('plus')}Sumar habitación {inGroup ? 'al grupo' : `a la reserva de ${res.guestName}`}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--c-6B7280)', marginBottom: 10 }}>
                  Mismas fechas: {fmtD(res.checkIn)} → {fmtD(res.checkOut)} ({addNights} {addNights === 1 ? 'noche' : 'noches'}).
                  {!inGroup && ' Se arma un grupo con esta reserva.'} El contacto de la nueva habitación se carga al llegar.
                </div>
                <label style={lbl}>Habitación</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginBottom: 10 }}>
                  {ROOMS.map((r) => {
                    const taken = mine.has(r.id);
                    const choques = taken ? [] : findConflicts(allRes, 'hostel', r.id, res.checkIn, res.checkOut, null);
                    const busy = choques.length > 0;
                    const off = taken || busy;
                    const on = addRoom === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        disabled={off}
                        onClick={() => {
                          setAddRoom(r.id);
                          setAddGuests(1);
                        }}
                        style={{
                          padding: '8px 4px',
                          minHeight: 44,
                          borderRadius: 8,
                          border: `1.5px solid ${on ? 'var(--c-3B82F6)' : 'var(--c-E5E7EB)'}`,
                          background: off ? 'var(--c-F3F4F6)' : on ? 'var(--c-EFF6FF)' : 'var(--card)',
                          color: off ? 'var(--c-9CA3AF)' : on ? 'var(--c-1E40AF)' : 'var(--c-111111)',
                          fontFamily: 'inherit',
                          fontWeight: 800,
                          fontSize: 13,
                          cursor: off ? 'default' : 'pointer',
                        }}
                      >
                        {on ? '✓ ' : ''}
                        {r.id}
                        <div style={{ fontSize: 10, fontWeight: 600 }}>
                          {taken ? 'En el grupo' : busy ? (choques.some((c) => c.cerrada) ? 'Cerrada' : 'Ocupada') : `hasta ${r.maxGuests}`}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {addRoom && (
                  <>
                    <label style={lbl}>Huéspedes</label>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                      {Array.from({ length: addMax }, (_, i) => i + 1).map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setAddGuests(n)}
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 8,
                            border: `2px solid ${addGuests === n ? 'var(--c-3B82F6)' : 'var(--c-E5E7EB)'}`,
                            background: addGuests === n ? 'var(--c-EFF6FF)' : 'var(--card)',
                            fontFamily: 'inherit',
                            fontWeight: 700,
                            fontSize: 14,
                            cursor: 'pointer',
                            color: addGuests === n ? 'var(--c-1E40AF)' : 'var(--c-6B7280)',
                          }}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                    <label style={lbl}>{addMatches && addQuote.varied ? 'Tarifa/noche (promedio) $' : 'Tarifa/noche $'}</label>
                    <input
                      type="number"
                      inputMode="numeric"
                      value={addRate}
                      placeholder="Tarifa de esta habitación"
                      onChange={(e) => {
                        setAddAuto(false);
                        setAddRate(e.target.value === '' ? '' : Number(e.target.value));
                      }}
                      style={{ ...inp, marginBottom: 8 }}
                    />
                    {addQuote && (
                      <div style={{ marginTop: -4, marginBottom: 8 }}>
                        <QuoteInfo q={addQuote} matches={addMatches} onUse={() => setAddAuto(true)} />
                      </div>
                    )}
                    {addGuests > 2 && (
                      <>
                        <label style={lbl}>Costo x noche por persona extra $</label>
                        <input
                          type="number"
                          inputMode="numeric"
                          value={addExtra}
                          placeholder="0"
                          onChange={(e) => {
                            setAddAuto(false);
                            setAddExtra(e.target.value === '' ? '' : Number(e.target.value));
                          }}
                          style={inp}
                        />
                        <div style={{ fontSize: 11, color: 'var(--c-6B7280)', marginTop: 4, marginBottom: 8 }}>
                          {addGuests - 2 === 1 ? '1 persona extra' : `${addGuests - 2} personas extra`} (la tarifa incluye 2)
                        </div>
                      </>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, margin: '6px 0 10px' }}>
                      <span style={{ color: 'var(--c-6B7280)', fontWeight: 600 }}>Total {addRoom}</span>
                      <b>{currency(addTotal)}</b>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--c-6B7280)', marginBottom: 10 }}>
                      Queda por llegar y sin pagar. Acompañantes, descuento o late check-out los cargás después con Editar.
                    </div>
                  </>
                )}
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={saveAdd}
                    disabled={!addRoom || addRate === '' || addSaving}
                    style={{
                      ...mainBtn,
                      flex: 2,
                      minHeight: 42,
                      fontSize: 13,
                      background: addRoom && addRate !== '' ? GROUP_COLORS.solid : 'var(--c-99D5CC)',
                      color: '#fff',
                    }}
                  >
                    {addSaving ? 'Guardando…' : addRoom ? `Sumar ${addRoom}` : 'Elegí una habitación'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddOpen(false)}
                    style={{ ...mainBtn, flex: 1, minHeight: 42, fontSize: 13, background: 'var(--card)', border: '1px solid var(--c-E5E7EB)', color: 'var(--c-374151)' }}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            );
          })()}

          {/* FILA SUPERIOR: Tiempos de la estadía (3 columnas en línea) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr 1fr',
              gap: 8,
              marginBottom: 8,
            }}
          >
            {[
              ['Check-in', fmtD(res.checkIn)],
              ['Check-out', fmtD(res.checkOut)],
              ['Duración', nights + ' noche' + (nights !== 1 ? 's' : '')],
            ].map(([l, v]) => (
              <div
                key={l}
                style={{
                  background: 'var(--card)',
                  borderRadius: 16,
                  padding: '10px 4px',
                  border: 'none',
                  textAlign: 'center',
                }}
              >
                <div
                  style={{
                    fontSize: 9.5,
                    color: 'var(--c-9CA3AF)',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    marginBottom: 2,
                  }}
                >
                  {l}
                </div>
                <div style={{ fontWeight: 700, color: 'var(--c-111111)', fontSize: 12.5 }}>
                  {v}
                </div>
                {/* Se va mañana: aviso corto debajo de la fecha (con la fecha de hoy del aparato, por si la app quedó abierta de un día al otro) */}
                {l === 'Check-out' &&
                  res.checkOut === fmt(addDays(new Date(), 1)) &&
                  res.status !== 'finalizada' &&
                  res.status !== 'cancelada' && (
                    <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--c-EA580C)', marginTop: 2 }}>
                      ¡Mañana!
                    </div>
                  )}
                {/* Extendió estadía (se marca solo al correr la salida de una hospedada) */}
                {l === 'Check-out' && res.extendidaNoches > 0 && res.checkoutOriginal && (
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--mut)', marginTop: 2 }}>salía el {fmtD(res.checkoutOriginal)}</div>
                )}
                {l === 'Duración' && res.extendidaNoches > 0 && (
                  <div style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--c-047857)', marginTop: 2 }}>
                    Extendió {res.extendidaNoches} {res.extendidaNoches === 1 ? 'noche' : 'noches'}
                  </div>
                )}
                {l === 'Check-out' && lateHour(res) && (
                  <div style={{ fontSize: 10.5, fontWeight: 800, color: LATE_COLORS.txt, marginTop: 2 }}>
                    {ic('clock', 13)}Late {lateHour(res)}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* LATE CHECK-OUT: ver, agregar o cambiar sin abrir el formulario */}
          {!lateEdit && lateHour(res) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                background: LATE_COLORS.bg,
                border: `1px solid ${LATE_COLORS.border}`,
                borderRadius: 16,
                padding: '8px 12px',
                marginBottom: 8,
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 800, color: LATE_COLORS.txt }}>
                {ic('clock')}Late check-out {lateHour(res)}
                {!res.sinMontos && (
                  <span style={{ fontWeight: 600 }}>
                    {' · '}
                    {lateCostOf(res) > 0 ? currency(lateCostOf(res)) : 'Cortesía'}
                  </span>
                )}
              </span>
              {onSetLate && (
                <button type="button" onClick={openLate} style={{ ...blLink(LATE_COLORS.txt), fontWeight: 800 }}>
                  Cambiar
                </button>
              )}
            </div>
          )}
          {!corta && !lateEdit && !lateHour(res) && onSetLate && (res.status === 'por_llegar' || res.status === 'hospedado') && (
            <div style={{ marginBottom: 8 }}>
              <button
                type="button"
                onClick={openLate}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  minHeight: 32,
                  padding: '5px 12px',
                  borderRadius: 20,
                  border: '1.5px dashed var(--c-A5B4FC)',
                  background: 'var(--card)',
                  color: LATE_COLORS.txt,
                  fontFamily: 'inherit',
                  fontWeight: 700,
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                {ic('clock')}Agregar late check-out
              </button>
            </div>
          )}
          {lateEdit && (
            <div
              className="pop-in"
              style={{
                background: 'var(--c-F5F7FF)',
                border: `1px solid ${LATE_COLORS.border}`,
                borderRadius: 16,
                padding: 12,
                marginBottom: 10,
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 800, color: LATE_COLORS.txt, marginBottom: 10 }}>
                {ic('clock')}Late check-out
              </div>
              <LatePicker hour={lh} cost={lc} onHour={setLh} onCost={setLc} />
              <div style={{ fontSize: 11, color: 'var(--c-6B7280)', margin: '8px 0 10px' }}>
                El costo se suma solo al total de la reserva.
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  disabled={!lh || lateSaving}
                  onClick={() => saveLate(lh, lc)}
                  style={{
                    ...mainBtn,
                    flex: 2,
                    minHeight: 40,
                    fontSize: 13,
                    background: lh ? LATE_COLORS.solid : 'var(--c-C7D2FE)',
                    color: '#fff',
                    cursor: lh ? 'pointer' : 'default',
                  }}
                >
                  {lateSaving ? 'Guardando…' : 'Guardar'}
                </button>
                <button
                  type="button"
                  onClick={() => setLateEdit(false)}
                  style={{
                    ...mainBtn,
                    flex: 1,
                    minHeight: 40,
                    fontSize: 13,
                    background: 'var(--card)',
                    border: '1px solid var(--c-E5E7EB)',
                    color: 'var(--c-374151)',
                  }}
                >
                  Cancelar
                </button>
              </div>
              {lateHour(res) && (
                <div style={{ textAlign: 'center', marginTop: 8 }}>
                  <button type="button" onClick={() => saveLate('', 0)} style={blLink('var(--c-DC2626)')}>
                    Quitar late check-out
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Antes del check-in: lo único que puede faltar además del saldo (en grupos, si falta el contacto, ya está el botón de arriba) */}
          {cargarDoc && (llega || (equipo && res.status === 'por_llegar')) && !res.url_ine_frente && !(needsContact && llega) && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: 'var(--c-FFFBEB)', color: 'var(--c-92400E)', borderRadius: 16, padding: '12px 14px', marginBottom: 14, fontSize: 13 }}>
              <span>Falta la foto del documento</span>
              <button type="button" onClick={() => cargarDoc(res)}
                style={{ ...mainBtn, minHeight: 36, padding: '4px 16px', fontSize: 13, background: 'var(--c-10B981)', color: '#fff' }}>
                Cargar
              </button>
            </div>
          )}
          {/* Nota para el equipo: la ven y la escriben los dueños y Mary (supabase/nota_equipo.sql) */}
          {res.notaEquipo !== undefined && ((onNotaEquipo && (!corta || equipo)) || res.notaEquipo) && (
            <NotaEquipoBox key={res.id} res={res} onSave={onNotaEquipo} />
          )}

          {/* GRUPO: en grande lo de todo el grupo, chico lo de esta habitación */}
          {enGrupo && (
            <GrupoSaldo
              res={res} vivas={vivas} sinTotales={sinTotales} pmLabel={pmLabel}
              cobrando={payMode || eqPay}
              onCobrar={sinTotales ? (equipo?.onCobrarGrupo ? setEqPay : null) : onPay ? openPay : null}
            />
          )}
          {enGrupo && eqPay && (
            <CobroEquipo
              key={eqPay}
              titulo={eqPay === 'group' ? 'Cobrar todo el grupo' : `Cobrar solo esta habitación (${res.room})`}
              deben={(eqPay === 'group' ? vivas : [res]).filter((m) => deudaDe(m) > 0)}
              pmLabel={pmLabel}
              onClose={() => setEqPay(null)}
              onSave={async (partes, forma) => {
                await equipo.onCobrarGrupo(partes, forma);
                setEqPay(null); // si alguna falló, el saldo de arriba ya muestra lo que falta
              }}
            />
          )}
          {res.sinMontos ? (
            enGrupo ? null : <EquipoSaldo res={res} onCobrar={equipo?.onCobrar} pmLabel={pmLabel} />
          ) : (<>
          {/* FILA INFERIOR: Bloque masivo del Total General */}
          {!corta && !enGrupo && <div
            style={{
              background: 'var(--card)',
              borderRadius: 16,
              padding: '12px 14px',
              border: 'none',
              marginBottom: 14,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div
              style={{
                fontSize: 11,
                color: 'var(--c-9CA3AF)',
                fontWeight: 700,
                textTransform: 'uppercase',
              }}
            >
              Total Reserva
            </div>
            <div style={{ fontWeight: 800, color: 'var(--c-111111)', fontSize: 16 }}>
              {currency(res.totalAmount)}
            </div>
          </div>}
          {enGrupo ? null : isFreeStay(res) ? (
            // Sin cargo (noches gratis que cubren todo…): no es "pagado", no hubo pago
            <div
              style={{
                background: 'var(--c-F5F3FF)',
                border: '1.5px solid var(--c-DDD6FE)',
                borderRadius: 16,
                padding: '12px 16px',
                marginBottom: 10,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  background: 'var(--c-EDE9FE)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 18,
                  flexShrink: 0,
                }}
              >
                <Icon name="gift" size={18} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, color: 'var(--c-5B21B6)', fontWeight: 800, textTransform: 'uppercase' }}>
                  Sin cargo
                </div>
                <div style={{ fontWeight: 800, fontSize: 20, color: 'var(--c-6D28D9)' }}>
                  {freeStayText(res) === 'Sin cargo' ? currency(0) : freeStayText(res)}
                </div>
                <div style={{ fontSize: 11, color: 'var(--c-6B7280)', marginTop: 1 }}>No hay nada que cobrar</div>
              </div>
            </div>
          ) : saldo <= 0 ? (
            // Pagado del todo: se lee primero "pagado", el saldo queda chiquito abajo
            <div
              style={{
                background: 'var(--c-D1FAE5)',
                border: '1.5px solid var(--c-A7F3D0)',
                borderRadius: 16,
                padding: '12px 16px',
                marginBottom: 10,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  background: 'var(--c-10B981)',
                  color: '#fff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 900,
                  fontSize: 18,
                  flexShrink: 0,
                }}
              >
                <Icon name="tick" size={18} strokeWidth={3} />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11, color: 'var(--c-065F46)', fontWeight: 800, textTransform: 'uppercase' }}>
                  Pagado completo
                </div>
                <div style={{ fontWeight: 800, fontSize: 20, color: 'var(--c-047857)' }}>{currency(res.paid)}</div>
                <div style={{ fontSize: 11, color: 'var(--c-6B7280)', marginTop: 1 }}>
                  {saldo < 0 ? `Pagó de más ${currency(-saldo)}` : 'Saldo $0'}
                  {res.paymentMethod ? ` · ${pmLabel[res.paymentMethod] || res.paymentMethod}` : ''}
                </div>
                {cobraBooking(res) && res.status !== 'cancelada' && (
                  <div style={{ fontSize: 11, color: 'var(--c-6B7280)', marginTop: 1 }}>
                    Booking nos transfiere el {payoutText(bookingPayout(res.checkOut))}
                  </div>
                )}
              </div>
            </div>
          ) : (
          <div
            style={{
              background: 'var(--c-FEF3C7)',
              borderRadius: 16,
              padding: '12px 16px',
              marginBottom: 10,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div>
              <div
                style={{
                  fontSize: 10,
                  color: 'var(--c-92400E)',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                }}
              >
                {inGroup ? 'Saldo de esta habitación' : 'Saldo pendiente'}
              </div>
              <div
                style={{
                  fontWeight: 800,
                  fontSize: 20,
                  color: 'var(--c-B45309)',
                }}
              >
                {currency(saldo)}
              </div>
              {(inGroup || llega) && onPay && payMode !== 'room' && (
                <button
                  type="button"
                  onClick={() => openPay('room')}
                  style={{ ...mainBtn, minHeight: 32, padding: '4px 12px', fontSize: 12, marginTop: 6, background: 'var(--c-10B981)', color: '#fff' }}
                >
                  Cobrar{inGroup ? ` ${res.room}` : ''}
                </button>
              )}
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 10, color: 'var(--c-6B7280)', fontWeight: 700 }}>
                Pagado
              </div>
              <div style={{ fontWeight: 700 }}>{currency(res.paid)}</div>
              {res.paymentMethod && (
                <div style={{ fontSize: 11, color: 'var(--c-9CA3AF)', marginTop: 2 }}>
                  {pmLabel[res.paymentMethod] || res.paymentMethod}
                </div>
              )}
            </div>
          </div>
          )}
          {/* Booking cargada antes del cambio: casilla (vacía) para marcarla como cobrada por Booking */}
          {res.source === 'Booking' && !['booking', 'vcc'].includes(res.paymentMethod) && saldo > 0 && res.status !== 'cancelada' && !payMode && (
            <div
              role={onPay ? 'button' : undefined}
              onClick={onPay ? () => onPay([{ id: res.id, paid: Number(res.totalAmount) || 0, paymentMethod: 'booking' }]) : undefined}
              style={{ display: 'flex', gap: 10, alignItems: 'flex-start', background: 'var(--card)', boxShadow: 'inset 0 0 0 1.5px var(--line)', borderRadius: 14, padding: '10px 12px', marginBottom: 10, cursor: onPay ? 'pointer' : 'default' }}
            >
              {onPay && (
                <span style={{ width: 22, height: 22, borderRadius: '50%', border: '2px solid var(--handle)', background: 'var(--card)', flexShrink: 0, marginTop: 1 }} />
              )}
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700, color: 'var(--ink)' }}>
                  {onPay ? 'Marcar como cobrada por Booking' : 'Revisar el pago en Booking'}
                </span>
                <span style={{ display: 'block', fontSize: 12, color: 'var(--mut)', lineHeight: 1.4, marginTop: 2 }}>
                  Revisá en Booking si esta reserva la cobra Booking. Si es una reserva de antes del cambio, el saldo pendiente se cobra acá, como siempre.
                </span>
              </span>
            </div>
          )}
          {payMode && (() => {
            const total = Number(res.totalAmount) || 0;
            const paid = Number(res.paid) || 0;
            const half = Math.round(total / 2);
            const isGroupPay = payMode === 'group';
            const owing = vivas.filter((m) => (Number(m.totalAmount) || 0) > (Number(m.paid) || 0));
            const gHalf = Math.round(groupTotal / 2);
            const gPlan = isGroupPay ? groupPagos(payTarget, payMethod) : [];
            const cobra = isGroupPay ? gPlan.reduce((s, x) => s + x.add, 0) : Math.max(0, payTarget - paid);
            // Sin pagos todavía: se elige la mitad o todo. Si ya pagaron algo, un solo botón cobra lo que falta.
            const yaPago = (isGroupPay ? groupPaid : paid) > 0;
            const quick = yaPago
              ? []
              : [{ k: 'Cobrar la mitad', v: isGroupPay ? gHalf : half }, { k: 'Cobrar todo', v: isGroupPay ? groupTotal : total }];
            return (
              <div style={{ background: 'var(--c-F0FDF4)', border: '1.5px solid var(--c-A7F3D0)', borderRadius: 16, padding: 12, marginBottom: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--c-065F46)', marginBottom: 8 }}>
                  {isGroupPay
                    ? `Cobrar todo el grupo (${owing.map((m) => m.room).join(', ')})`
                    : enGrupo ? `Cobrar solo esta habitación (${res.room})` : `Cobrar ${res.room}`}
                </div>
                {quick.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                    {quick.map((q) => (
                      <button
                        key={q.k}
                        type="button"
                        onClick={() => setPayTarget(q.v)}
                        style={{
                          ...mainBtn,
                          flex: 1,
                          minHeight: 36,
                          fontSize: 12,
                          background: payTarget === q.v ? 'var(--c-10B981)' : 'var(--c-D1FAE5)',
                          color: payTarget === q.v ? '#fff' : 'var(--c-065F46)',
                          border: '1.5px solid var(--c-10B981)',
                        }}
                      >
                        {q.k}
                      </button>
                    ))}
                  </div>
                )}
                {isGroupPay && gPlan.length > 0 && (
                  <div style={{ fontSize: 11.5, color: 'var(--c-065F46)', marginBottom: 8, lineHeight: 1.45 }}>
                    {gPlan.map((x) => `${x.room} ${currency(x.add)}`).join(' · ')}
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
                  <span style={{ fontSize: 12, color: 'var(--c-374151)', flex: 1 }}>
                    Cobra ahora <b>{currency(cobra)}</b>
                  </span>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    style={{ padding: '7px 8px', border: '1.5px solid var(--c-E5E7EB)', borderRadius: 8, fontFamily: 'inherit', fontSize: 12, background: 'var(--card)' }}
                  >
                    {Object.entries(pmLabel)
                      .filter(([k]) => k !== 'vcc' && k !== 'booking')
                      .map(([k, l]) => (
                        <option key={k} value={k}>
                          {l}
                        </option>
                      ))}
                  </select>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={savePay}
                    disabled={paySaving || cobra <= 0}
                    style={{ ...mainBtn, flex: 2, minHeight: 40, fontSize: 13, background: cobra > 0 ? 'var(--c-10B981)' : 'var(--c-A7F3D0)', color: '#fff' }}
                  >
                    {paySaving ? 'Guardando…' : yaPago ? 'Cobrar saldo pendiente' : 'Guardar cobro'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayMode(null)}
                    style={{ ...mainBtn, flex: 1, minHeight: 40, fontSize: 13, background: 'var(--card)', border: '1px solid var(--c-E5E7EB)', color: 'var(--c-374151)' }}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            );
          })()}

          </>)}

          {(res.requiresInvoice || res.notes) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 12px', borderBottom: '.5px solid var(--line)', borderTop: '.5px solid var(--line)', marginBottom: 14, background: 'var(--c-FAFAFA)' }}>
              {res.requiresInvoice && (
                <span style={{ fontSize: 12, color: 'var(--c-7C3AED)', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Icon name="invoice" size={14} /> Solicita factura fiscal
                </span>
              )}
              {res.notes && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%', marginTop: 4 }}>
                  {/* Título en mayúsculas y pequeño como indicador */}
                  <span style={{ fontSize: 10, color: 'var(--c-B45309)', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 5, textTransform: 'uppercase', letterSpacing: 0.4 }}>
                    <Icon name="edit" size={13} /> Notas Internas
                  </span>
                  {/* Bloque de texto más grande, destacado y que respeta saltos de línea */}
                  <div style={{ fontSize: 13.5, color: 'var(--c-78350F)', fontWeight: 600, background: 'var(--c-FEF3C7)', padding: '8px 12px', borderRadius: 8, lineHeight: 1.4, whiteSpace: 'pre-wrap' }}>
                    {res.notes}
                  </div>
                </div>
              )}
            </div>
          )}

          {!corta && (<>
          {(res.url_ine_frente || res.url_ine_dorso) && (
            <div style={{ background: 'var(--c-F0F9FF)', borderRadius: 16, padding: '12px 16px', marginBottom: 14, border: '1px solid var(--c-BAE6FD)' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--c-0369A1)', textTransform: 'uppercase', marginBottom: 8 }}>
                Documentos adjuntos
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                {res.url_ine_frente && (
                  <DocLink url={res.url_ine_frente} style={{ flex: 1, textDecoration: 'none' }}>
                    <div style={{ background: 'var(--c-0284C7)', color: '#fff', padding: '8px', borderRadius: 8, textAlign: 'center', fontSize: 12, fontWeight: 700 }}>
                      {ic('camera', 14)}Ver Frente
                    </div>
                  </DocLink>
                )}
                {res.url_ine_dorso && (
                  <DocLink url={res.url_ine_dorso} style={{ flex: 1, textDecoration: 'none' }}>
                    <div style={{ background: 'var(--c-0284C7)', color: '#fff', padding: '8px', borderRadius: 8, textAlign: 'center', fontSize: 12, fontWeight: 700 }}>
                      {ic('camera', 14)}Ver Dorso
                    </div>
                  </DocLink>
                )}
              </div>
            </div>
          )}
          <div
            style={{
              background: 'var(--card)',
              borderRadius: 16,
              padding: '12px 16px',
              marginBottom: 14,
              border: 'none',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 8,
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: 'var(--c-6B7280)',
                  textTransform: 'uppercase',
                  letterSpacing: 0.4,
                }}
              >
                Datos del huésped
              </div>
            </div>
            {[
              ['Documento', (res.guestDocType || 'Doc') + ': ' + res.guestDoc],
              ['Teléfono', res.guestPhone],
              ['Email', res.guestEmail],
            ].map(
              ([l, v]) =>
                v && (
                  <div
                    key={l}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '5px 0',
                      borderBottom: '.5px solid var(--line)',
                      fontSize: 13,
                    }}
                  >
                    <span style={{ color: 'var(--c-9CA3AF)' }}>{l}</span>
                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                    >
                      <span style={{ fontWeight: 600, color: 'var(--c-374151)' }}>
                        {v}
                      </span>
                      {l === 'Teléfono' && v && (
                        <a
                          href={waLink(
                            v,
                            res.guestPhonePrefix,
                            res.guestNationality
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: 26,
                            height: 26,
                            borderRadius: 6,
                            background: 'var(--c-22C55E)',
                            color: '#fff',
                            textDecoration: 'none',
                          }}
                          title="WhatsApp"
                        >
                          <Icon name="whatsapp" size={16} />
                        </a>
                      )}
                    </div>
                  </div>
                )
            )}
          </div>
          {res.companions && res.companions.length > 0 && (
            <div
              style={{
                background: 'var(--card)',
                borderRadius: 16,
                padding: '12px 16px',
                marginBottom: 14,
                border: 'none',
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: 'var(--c-6B7280)',
                  textTransform: 'uppercase',
                  marginBottom: 8,
                }}
              >
                Acompañantes ({res.companions.length})
              </div>
              {res.companions.map((c, i) => {
                // Preparamos el mensaje de WhatsApp para el acompañante
                // Bienvenida (en inglés si el titular no es de un país de habla hispana)
                const mensajeAcomp = encodeURIComponent(companionWelcome(c.name, res.room, res.pin_acceso, lang));
                return (
                  <div
                    key={i}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '6px 0',
                      borderBottom: '.5px solid var(--line)',
                      fontSize: 13,
                    }}
                  >
                    <span style={{ fontWeight: 600, color: 'var(--c-374151)' }}>
                      {c.name || `Acompañante ${i + 1}`}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {c.phone && (
                        <a
                          href={`${waLink(c.phone, res.guestPhonePrefix, res.guestNationality)}?text=${mensajeAcomp}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '3px 8px',
                            borderRadius: 6,
                            background: 'var(--c-ECFDF5)',
                            color: 'var(--c-059669)',
                            textDecoration: 'none',
                            fontWeight: 700,
                            fontSize: 11,
                            border: '1px solid var(--c-A7F3D0)'
                          }}
                          title="WhatsApp Acompañante"
                        >
                          <Icon name="whatsapp" size={12} /> {c.phone}
                        </a>
                      )}
                      {c.doc && (
                        <span style={{ color: 'var(--c-9CA3AF)', fontSize: 12 }}>{c.doc}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          
          {(res.checkInAt || res.checkOutAt) && (
            <div
              style={{
                background: 'var(--c-F8FAFC)',
                borderRadius: 8,
                padding: '8px 12px',
                fontSize: 11,
                color: 'var(--c-6B7280)',
                marginBottom: 14,
              }}
            >
              {res.checkInAt && (
                <div>
                  ⏱ <b>CI real:</b> {fmtDT(res.checkInAt)}
                </div>
              )}
              {res.checkOutAt && (
                <div>
                  ⏱ <b>CO real:</b> {fmtDT(res.checkOutAt)}
                </div>
              )}
            </div>
          )}
          </>)}
          {llega && (
            <button type="button" className="tap" onClick={() => setVerTodo((v) => !v)}
              style={{ ...mainBtn, width: '100%', minHeight: 40, fontSize: 13.5, background: 'none', color: 'var(--acc)' }}>
              {corta ? 'Ver todo' : 'Ver menos'}
              <Icon name="chev" size={15} style={{ transform: corta ? 'rotate(90deg)' : 'rotate(-90deg)' }} />
            </button>
          )}
        </div>
        <div
          style={{
            padding: '16px 20px',
            borderTop: '.5px solid var(--line)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            background: 'var(--card)',
          }}
        >
          {/* Acción principal (Check-in/out, más ancha) y Editar en la misma fila */}
          <div style={{ display: 'flex', gap: 8 }}>
            {res.status === 'por_llegar' && onCheckIn && (
              <button
                onClick={() => onCheckIn(res)}
                style={{ ...mainBtn, flex: 2, background: 'var(--c-10B981)', color: '#fff' }}
              >
                <Icon name="checkIn" size={18} /> Hacer Check-in
              </button>
            )}
            {res.status === 'hospedado' && onCheckOut && (
              <button
                onClick={() => onCheckOut(res)}
                style={{ ...mainBtn, flex: 2, background: 'var(--c-F59E0B)', color: '#fff' }}
              >
                <Icon name="checkOut" size={18} /> Hacer Check-out
              </button>
            )}
            <button
              onClick={() => onEdit(res)}
              style={{
                ...mainBtn,
                flex: 1,
                background: 'var(--card)',
                border: '1px solid var(--c-E5E7EB)',
                color: 'var(--c-374151)',
              }}
            >
              <Icon name="edit" size={16} /> Editar
            </button>
          </div>

          {/* Check-in / Check-out de todo el grupo de un toque */}
          {inGroup && onCheckIn && res.status === 'por_llegar' && toCheckIn.length > 1 && (
            <button
              type="button"
              onClick={() => onCheckIn(toCheckIn)}
              style={{ ...mainBtn, minHeight: 38, fontSize: 13, background: 'var(--card)', border: '1.5px solid var(--c-10B981)', color: 'var(--c-047857)' }}
            >
              <Icon name="link" size={16} />Hacer check-in de todo el grupo ({toCheckIn.length})
            </button>
          )}
          {inGroup && onCheckOut && res.status === 'hospedado' && toCheckOut.length > 1 && (
            <button
              type="button"
              onClick={() => onCheckOut(toCheckOut)}
              style={{ ...mainBtn, minHeight: 38, fontSize: 13, background: 'var(--card)', border: '1.5px solid var(--c-F59E0B)', color: 'var(--c-B45309)' }}
            >
              <Icon name="link" size={16} />Hacer check-out de todo el grupo ({toCheckOut.length})
            </button>
          )}

          {/* Reserva común del hostel: armar un grupo sumando otra habitación */}
          {!corta && !inGroup && canAddRoom && !addOpen && (
            <button
              type="button"
              onClick={openAdd}
              style={{
                ...mainBtn,
                minHeight: 38,
                fontSize: 13,
                background: 'var(--card)',
                border: `1.5px dashed ${GROUP_COLORS.txt}`,
                color: GROUP_COLORS.txt,
              }}
            >
              <Icon name="plus" size={16} />Sumar otra habitación (grupo)
            </button>
          )}

          {/* Acciones poco frecuentes, discretas al pie: Eliminar (pide confirmar en ventana) y No grato */}
          {equipo || corta ? null : askUngroup ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, fontSize: 11, color: 'var(--c-6B7280)', marginTop: 4, flexWrap: 'wrap' }}>
              <span>
                ¿Separar {res.room} del grupo?{members.length === 2 ? ' (el grupo deja de existir)' : ''}
              </span>
              <button
                type="button"
                onClick={async () => {
                  setAskUngroup(false);
                  await onUngroup(res);
                }}
                style={{ ...blLink(GROUP_COLORS.txt), fontWeight: 800, padding: 0 }}
              >
                Sí, separar
              </button>
              <button type="button" onClick={() => setAskUngroup(false)} style={{ ...blLink('var(--c-6B7280)'), padding: 0 }}>
                Cancelar
              </button>
            </div>
          ) : askBlacklist ? (
            <div className="pop-in" style={{ background: 'var(--c-FEF2F2)', border: '1px solid var(--c-FECACA)', borderRadius: 16, padding: '10px 14px', marginTop: 4 }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--c-991B1B)' }}>¿Qué pasó con {res.guestName || 'esta persona'}?</div>
              <MotivoField value={blMotivo} onChange={setBlMotivo} />
              <div style={{ display: 'flex', gap: 8, marginTop: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <button type="button" className="tap" onClick={() => { setAskBlacklist(false); setBlMotivo(''); }} style={sheetBtn('var(--fill)', 'var(--ink)')}>
                  Cancelar
                </button>
                <button
                  type="button"
                  className="tap"
                  disabled={!blMotivo.trim() || blSaving}
                  onClick={async () => {
                    setBlSaving(true);
                    const ok = await onToggleBlacklist(res.id, false, blMotivo.trim());
                    setBlSaving(false);
                    if (ok !== false) {
                      setAskBlacklist(false);
                      setBlMotivo('');
                    }
                  }}
                  style={{ ...sheetBtn('var(--c-DC2626)', '#fff'), opacity: blMotivo.trim() ? 1 : 0.5 }}
                >
                  {blSaving ? 'Guardando…' : 'Marcar como no grato'}
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => onDelete(res.id)} style={blLink('var(--c-9CA3AF)')}>
                Eliminar reserva
              </button>
              <span style={{ color: 'var(--c-D1D5DB)', fontSize: 11 }}>·</span>
              {inGroup && onUngroup && (
                <>
                  <button type="button" onClick={() => setAskUngroup(true)} style={blLink('var(--c-9CA3AF)')}>
                    Separar del grupo
                  </button>
                  <span style={{ color: 'var(--c-D1D5DB)', fontSize: 11 }}>·</span>
                </>
              )}
              {res.lista_negra ? (
                <button
                  type="button"
                  onClick={() => onToggleBlacklist(res.id, true)}
                  style={blLink('var(--c-DC2626)')}
                >
                  Quitar de lista negra
                </button>
              ) : (
                <button type="button" onClick={() => setAskBlacklist(true)} style={blLink('var(--c-9CA3AF)')}>
                  Marcar como no grato
                </button>
              )}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

const mainBtn = {
  minHeight: 44,
  padding: '10px 12px',
  border: 'none',
  borderRadius: 12,
  fontFamily: 'inherit',
  fontWeight: 700,
  fontSize: 14,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  whiteSpace: 'nowrap',
};

const blLink = (color) => ({
  background: 'none',
  border: 'none',
  padding: '2px 0',
  fontFamily: 'inherit',
  fontSize: 11,
  fontWeight: 600,
  color,
  cursor: 'pointer',
  textDecoration: 'underline',
  alignSelf: 'center',
});

// ── GRUPO ─────────────────────────────────────────────────────────────────────
// Cuánto debe una habitación (null = la cobra Booking y Mary no ve el monto)
const deudaDe = (m) =>
  m.sinMontos
    ? m.saldo === null || m.saldo === undefined ? null : Math.max(0, Number(m.saldo) || 0)
    : Math.max(0, (Number(m.totalAmount) || 0) - (Number(m.paid) || 0));

// Saldo del grupo en grande con su botón; abajo, en chico, el de la habitación abierta
function GrupoSaldo({ res, vivas, sinTotales, cobrando, onCobrar, pmLabel }) {
  const deudas = vivas.map(deudaDe);
  const saldo = deudas.reduce((s, d) => s + (d || 0), 0);
  const booking = vivas.filter((m, i) => deudas[i] === null).map((m) => m.room);
  const total = vivas.reduce((s, m) => s + (Number(m.totalAmount) || 0), 0);
  const pagado = vivas.reduce((s, m) => s + (Number(m.paid) || 0), 0);
  const gratis = !sinTotales && vivas.every(isFreeStay);
  const mia = deudaDe(res);
  const soloBooking = booking.length === vivas.length;
  const debe = saldo > 0;
  const tono = soloBooking
    ? { bg: 'var(--c-F3F4F6)', txt: 'var(--c-4B5563)' }
    : debe
    ? { bg: 'var(--c-FEF3C7)', txt: 'var(--c-92400E)' }
    : gratis
    ? { bg: 'var(--c-F5F3FF)', txt: 'var(--c-6D28D9)' }
    : { bg: 'var(--c-D1FAE5)', txt: 'var(--c-047857)' };
  const chico = { fontSize: 11.5, color: 'var(--c-6B7280)' };
  return (
    <div data-grupo-saldo style={{ marginBottom: 14 }}>
      <div style={{ background: tono.bg, color: tono.txt, borderRadius: 16, padding: '14px 16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase' }}>
              {ic('link', 13)}
              {soloBooking ? 'Cobro de Booking' : debe ? 'Saldo del grupo' : gratis ? 'Grupo sin cargo' : sinTotales ? 'Grupo sin saldo pendiente ✓' : 'Grupo pagado completo ✓'}
            </div>
            {soloBooking ? (
              <div style={{ fontSize: 13, marginTop: 2 }}>No disponible por el momento.</div>
            ) : debe ? (
              <div style={{ fontWeight: 800, fontSize: 28, lineHeight: 1.15, color: 'var(--c-B45309)', marginTop: 2 }}>{currency(saldo)}</div>
            ) : !sinTotales && !gratis ? (
              <div style={{ fontWeight: 800, fontSize: 24, lineHeight: 1.15, marginTop: 2 }}>{currency(pagado)}</div>
            ) : null}
          </div>
          {debe && !sinTotales && (
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <div style={chico}>Pagado <b style={{ color: 'var(--ink)' }}>{currency(pagado)}</b></div>
              <div style={{ ...chico, marginTop: 2 }}>de {currency(total)}</div>
            </div>
          )}
        </div>
        {booking.length > 0 && !soloBooking && (
          <div style={{ fontSize: 12, marginTop: 4 }}>Sin contar {booking.join(', ')}: lo cobra Booking.</div>
        )}
        {debe && onCobrar && !cobrando && (
          <button type="button" onClick={() => onCobrar('group')}
            style={{ ...mainBtn, width: '100%', marginTop: 10, background: GROUP_COLORS.solid, color: '#fff' }}>
            <Icon name="link" size={17} />Cobrar todo el grupo
          </button>
        )}
      </div>
      {!soloBooking && (
        <div style={{ padding: '10px 16px 0', fontSize: 13, color: 'var(--c-6B7280)' }}>
          <span>
            Esta habitación ({res.room}):{' '}
            {mia === null ? 'la cobra Booking' : mia > 0 ? (
              <>debe <b style={{ color: 'var(--c-B45309)' }}>{currency(mia)}</b>{!res.sinMontos && <> de {currency(res.totalAmount)}</>}</>
            ) : !res.sinMontos && isFreeStay(res) ? 'sin cargo' : (
              <><b style={{ color: 'var(--c-047857)' }}>{res.sinMontos ? 'sin saldo' : 'pagada'} ✓</b>
                {!res.sinMontos && <> {currency(res.paid)}{res.paymentMethod ? ` · ${pmLabel[res.paymentMethod] || res.paymentMethod}` : ''}</>}</>
            )}
            {!res.sinMontos && cobraBooking(res) && <> · nos transfiere el {payoutText(bookingPayout(res.checkOut))}</>}
          </span>
          {/* Si es la única que debe, alcanza con el botón grande */}
          {mia > 0 && mia < saldo && onCobrar && !cobrando && (
            <button type="button" onClick={() => onCobrar('room')}
              style={{ ...mainBtn, width: '100%', minHeight: 40, marginTop: 8, fontSize: 13.5, background: 'var(--card)', border: '1px solid var(--line)', color: 'var(--c-047857)' }}>
              Cobrar solo esta habitación ({res.room})
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// Cobro de Mary en un grupo: un monto que se reparte solo entre las habitaciones que deben
function CobroEquipo({ titulo, deben, pmLabel, onSave, onClose }) {
  const saldo = deben.reduce((s, m) => s + deudaDe(m), 0);
  const [monto, setMonto] = useState(String(saldo));
  const [forma, setForma] = useState('efectivo');
  const [saving, setSaving] = useState(false);
  const m = Number(monto) || 0;
  const ok = m > 0 && m <= saldo;
  const partes = ok ? repartirCobro(m, deben.map(deudaDe)).map((x, i) => ({ res: deben[i], monto: x })).filter((x) => x.monto > 0) : [];
  const campo = { border: '1.5px solid var(--c-E5E7EB)', borderRadius: 8, fontFamily: 'inherit', background: 'var(--card)', color: 'var(--ink)' };
  const save = async () => {
    if (!ok || saving) return;
    setSaving(true);
    await onSave(partes, forma);
    setSaving(false);
  };
  return (
    <div className="pop-in" style={{ background: 'var(--c-F0FDF4)', border: '1.5px solid var(--c-A7F3D0)', borderRadius: 16, padding: 12, marginBottom: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--c-065F46)', marginBottom: 8 }}>{titulo}</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input type="number" inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} aria-label="Monto a cobrar"
          style={{ ...campo, flex: 1, minWidth: 0, padding: '8px 10px', fontSize: 16 }} />
        <select value={forma} onChange={(e) => setForma(e.target.value)} aria-label="Forma de pago" style={{ ...campo, padding: 8, fontSize: 13 }}>
          {Object.entries(pmLabel).filter(([k]) => k !== 'vcc' && k !== 'booking').map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      {m > saldo && <div style={{ fontSize: 12, color: 'var(--c-DC2626)', marginTop: 6 }}>Es más que el saldo ({currency(saldo)}).</div>}
      {partes.length > 1 && (
        <div style={{ fontSize: 12, color: 'var(--c-065F46)', marginTop: 8 }}>{partes.map((x) => `${x.res.room} ${currency(x.monto)}`).join(' · ')}</div>
      )}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button type="button" onClick={save} disabled={!ok || saving}
          style={{ ...mainBtn, flex: 2, minHeight: 40, fontSize: 13, background: ok ? 'var(--c-10B981)' : 'var(--c-A7F3D0)', color: '#fff' }}>
          {saving ? 'Guardando…' : 'Guardar cobro'}
        </button>
        <button type="button" onClick={onClose}
          style={{ ...mainBtn, flex: 1, minHeight: 40, fontSize: 13, background: 'var(--card)', border: '1px solid var(--c-E5E7EB)', color: 'var(--c-374151)' }}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

// ── Paso 9: saldo de una reserva que no cargó Mary (sin ver montos: solo el saldo y cobrarlo) ──
function EquipoSaldo({ res, onCobrar, pmLabel }) {
  const saldo = res.saldo;
  const [open, setOpen] = useState(false);
  const [monto, setMonto] = useState('');
  const [forma, setForma] = useState('efectivo');
  const [saving, setSaving] = useState(false);
  useEffect(() => setOpen(false), [res?.id]);
  const box = (bg, color, children) => (
    <div style={{ background: bg, color, borderRadius: 16, padding: '12px 14px', marginBottom: 14, fontSize: 13 }}>{children}</div>
  );
  if (saldo === null || saldo === undefined)
    return box('var(--c-F3F4F6)', 'var(--c-4B5563)', <><b>Cobro de Booking</b><div style={{ marginTop: 2 }}>No disponible por el momento.</div></>);
  if (!(saldo > 0)) return box('var(--c-ECFDF5)', 'var(--c-047857)', <b>Sin saldo pendiente ✓</b>);
  const m = Number(monto) || 0;
  const ok = m > 0 && m <= saldo;
  const save = async () => {
    if (!ok || saving || !onCobrar) return;
    setSaving(true);
    const done = await onCobrar(res, m, forma);
    setSaving(false);
    if (done) setOpen(false);
  };
  return box(
    'var(--c-FFFBEB)',
    'var(--c-92400E)',
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span>
          Saldo pendiente <b style={{ fontSize: 18 }}>{currency(saldo)}</b>
        </span>
        {onCobrar && !open && (
          <button
            type="button"
            onClick={() => { setMonto(String(saldo)); setForma('efectivo'); setOpen(true); }}
            style={{ ...mainBtn, minHeight: 36, padding: '4px 16px', fontSize: 13, background: 'var(--c-10B981)', color: '#fff' }}
          >
            Cobrar
          </button>
        )}
      </div>
      {open && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="number"
              inputMode="decimal"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
              aria-label="Monto a cobrar"
              style={{ flex: 1, minWidth: 0, padding: '8px 10px', border: '1.5px solid var(--c-E5E7EB)', borderRadius: 8, fontFamily: 'inherit', fontSize: 15, background: 'var(--card)' }}
            />
            <select
              value={forma}
              onChange={(e) => setForma(e.target.value)}
              aria-label="Forma de pago"
              style={{ padding: '8px', border: '1.5px solid var(--c-E5E7EB)', borderRadius: 8, fontFamily: 'inherit', fontSize: 13, background: 'var(--card)' }}
            >
              {Object.entries(pmLabel)
                .filter(([k]) => k !== 'vcc' && k !== 'booking')
                .map(([k, l]) => (
                  <option key={k} value={k}>{l}</option>
                ))}
            </select>
          </div>
          {m > saldo && <div style={{ fontSize: 12, color: 'var(--c-DC2626)' }}>Es más que el saldo ({currency(saldo)}).</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={save} disabled={!ok || saving}
              style={{ ...mainBtn, flex: 2, minHeight: 40, fontSize: 13, background: ok ? 'var(--c-10B981)' : 'var(--c-A7F3D0)', color: '#fff' }}>
              {saving ? 'Guardando…' : 'Guardar cobro'}
            </button>
            <button type="button" onClick={() => setOpen(false)}
              style={{ ...mainBtn, flex: 1, minHeight: 40, fontSize: 13, background: 'var(--card)', border: '1px solid var(--c-E5E7EB)', color: 'var(--c-374151)' }}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </>
  );
}

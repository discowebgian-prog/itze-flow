/* eslint-disable */
// @ts-nocheck
import { useState, useMemo, useEffect, useRef } from 'react';
import { ROOMS, ROOM_DESC, ROOM_BEDS } from '../lib/constants';
import { roomTypeOf, quoteStay, spreadKids, companionsWithKids, sinCargoText, REGLA_ADICIONALES } from '../lib/rates';
import { findConflicts } from '../lib/reservations';
import { useCierres } from '../lib/cierresDb';
import { TODAY, fmt, addDays, parseD, diffDays, currency, DAYS } from '../lib/dates';
import { RangeCalendar } from './ui/RangeCalendar';
import { Icon, ic } from './ui/Icon';
import { money } from './reservations/QuoteInfo';
import {
  nightAvailability,
  busyText,
  noRoomText,
  nightsText,
  stayPlan,
  planText,
  nearestDates,
  listY,
  lateOutOn,
  entradaSalida,
  oneDay,
} from '../lib/availability';
import { quoteMessageEn } from '../lib/guestMessages';
import { huecosDe, tramosDe, rutaText, tramoHuesped, cambioHuesped, tarifaVaria } from '../lib/estadia';

// ── COTIZAR (sin crear reserva) ───────────────────────────────────────────────
// Se arma paso a paso: fechas → personas → en qué habitación va cada uno → cotización
// (subtotal por habitación, total, por persona y promedio por persona por noche) y texto para WhatsApp.

const msgMoney = (n) => {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return '$' + v.toLocaleString('es-MX', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
};
const noches = (n) => (n === 1 ? '1 noche' : `${n} noches`);
const personas = (n) => (n === 1 ? '1 persona' : `${n} personas`);
export { listY } from '../lib/availability';

// Animaciones: entrada de pasos y habitaciones (una debajo de otra) y expansión al tocar
export const QT_CSS = `
@keyframes qtIn { from { opacity: 0; transform: translateY(14px) scale(.98); } to { opacity: 1; transform: none; } }
.qt-in { animation: qtIn .38s cubic-bezier(.2,.8,.2,1) both; }
/* Resaltado de una vez (Personas al elegir fechas): aro azul que se apaga */
@keyframes qtGlow {
  0% { box-shadow: 0 0 0 0 rgba(37,99,235,.5); border-color: var(--acc); background: var(--acc-soft); }
  65% { box-shadow: 0 0 0 10px rgba(37,99,235,0); border-color: var(--c-93C5FD); background: var(--card); }
  100% { box-shadow: var(--shadow); border-color: transparent; background: var(--card); }
}
.qt-in.qt-glow { animation: qtIn .38s cubic-bezier(.2,.8,.2,1) both, qtGlow 1.4s .3s ease-out both; }
@media (prefers-reduced-motion: reduce) { .qt-in, .qt-in.qt-glow { animation: none; } }
`;
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// Desliza la ventana hasta el paso (arriba de todo, o lo justo para que se vea entero con 'nearest')
export const scrollToStep = (ref, block = 'start') =>
  ref.current?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block });
export const HOSTEL_CAPACITY = ROOMS.reduce((s, r) => s + r.maxGuests, 0);

// Texto para WhatsApp: termina en los precios (la charla sigue según venga)
// viajes: cada parte con cambio de habitación, con sus tramos en orden (un renglón por tramo, ver tramoHuesped)
export function quoteMessage({ checkIn, checkOut, guests, items, total, sinCargo = null, viajes = [] }) {
  const n = diffDays(checkIn, checkOut);
  // Los montos dicen de cuántas noches son: solos parecían el precio por noche (Gian, 2 ene 2027)
  const porLas = n > 1 ? ` por las ${n} noches` : '';
  // Sin saludo: es un insert en una charla que ya empezó
  const lines = [`Para ${personas(guests)}, ${entradaSalida(checkIn, checkOut)} (${noches(n)}):`];
  // Habitaciones iguales (mismas camas, personas y precio) van en una línea: "• 2 habitaciones con … c/u"
  const groups = [];
  items.filter((it) => !it.nightsLabel).forEach((it) => {
    const key = `${it.desc}|${it.guests}|${it.total}`;
    const g = groups.find((x) => x.key === key);
    if (g) g.count++;
    else groups.push({ key, it, count: 1 });
  });
  groups.forEach(({ it, count }) =>
    lines.push(
      count === 1
        ? `• Habitación con ${it.desc} (${personas(it.guests)}): ${msgMoney(it.total)}${porLas}`
        : `• ${count} habitaciones con ${it.desc} (${personas(it.guests)} c/u): ${msgMoney(it.total)} c/u${porLas}`
    )
  );
  viajes.forEach((v) =>
    v.forEach((it, i) => lines.push(`• ${tramoHuesped(v, i)}${!i && it.guests !== guests ? ` (${personas(it.guests)})` : ''}. ${noches(diffDays(it.from, it.to))}, ${msgMoney(it.total)}${diffDays(it.from, it.to) > 1 ? ' en total' : ''}`))
  );
  const gratis = sinCargoText(sinCargo || {});
  if (gratis) lines.push(`Incluye ${gratis}.`);
  if (viajes.length) lines.push(cambioHuesped(Math.max(...viajes.map((v) => v.length - 1)), guests));
  if (items.length > 1 || guests > 1) {
    lines.push(`*Total${porLas}: ${msgMoney(total)}*${guests > 1 ? ` (${msgMoney(total / guests)} por persona)` : ''}`);
  }
  if (n > 1 || guests > 1) {
    const varia = tarifaVaria(items) ? ' (la tarifa varía según el día)' : '';
    lines.push(`Promedio ${guests > 1 ? 'por persona ' : ''}por noche: ${msgMoney(total / guests / n)}${varia}`);
  }
  return lines.join('\n');
}

// Tarjeta de cada paso: número en un círculo (✓ verde cuando el paso está resuelto) y título
// note: aclaración chica en gris al lado del título (ej. "opcional")
export function Step({ num, title, done = false, glow = false, boxRef = undefined, note = '', children }) {
  return (
    <section
      ref={boxRef}
      className={glow ? 'qt-in qt-glow' : 'qt-in'}
      style={{
        scrollMarginTop: 12,
        background: 'var(--card)',
        border: '1px solid transparent',
        borderRadius: 20,
        padding: '15px 15px 16px',
        marginBottom: 10,
        boxShadow: 'var(--shadow)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 12 }}>
        <span
          style={{
            width: 26,
            height: 26,
            borderRadius: '50%',
            flexShrink: 0,
            background: done ? 'var(--ok)' : 'var(--acc)',
            color: '#fff',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 13,
            fontWeight: 800,
          }}
        >
          {done ? <Icon name="tick" size={15} strokeWidth={3} /> : num}
        </span>
        <span style={{ fontSize: 16, fontWeight: 'var(--w-title)', color: 'var(--ink)', letterSpacing: '-.01em' }}>{title}</span>
        {note && <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--mut)' }}>{note}</span>}
      </div>
      {children}
    </section>
  );
}

// onPaso: avisa hasta dónde va la cotización (Equipo: para avisarles a los dueños)
// sinWhatsApp: perfil de Mary (no habla con los huéspedes por WhatsApp): sin el paso del mensaje, más simple
export function Quoter({ allRes = [], tarifas = [], onReserve, onClose, initialIn = '', initialOut = '', sinWhatsApp = false, onPaso = null }) {
  // Arranca sin fechas: Personas aparece recién al elegir entrada y salida
  // (desde los días tocados del calendario llega con entrada y salida: va directo a Personas)
  const full0 = !!(initialIn && initialOut);
  const [checkIn, setCheckIn] = useState(full0 ? initialIn : '');
  const [checkOut, setCheckOut] = useState(full0 ? initialOut : '');
  const [guests, setGuests] = useState(0); // 0 = todavía no eligieron (las habitaciones aparecen al elegir)
  // Menores: acá solo se preguntan los de 0 a 6 (18 dic 2026); el resto cuenta como adulto. Siempre queda al menos un adulto.
  const [chicos, setChicos] = useState(0);
  // Tocaron "Listo" en Personas: recién ahí aparecen las habitaciones (así hay tiempo de poner personas y menores)
  const [personasOk, setPersonasOk] = useState(false);
  const maxKids = Math.max(0, guests - 1);
  useEffect(() => {
    if (chicos > maxKids) setChicos(maxKids);
  }, [maxKids]);
  const kids = { chicos };
  const [share, setShare] = useState(null); // ¿pueden compartir cama? null = sin responder
  const [sofaResp, setSofa] = useState(null); // ¿quieren usar el sofá cama? null = sin responder
  // Solo importa (y se pregunta) si cada uno quiere su cama
  const sofa = share === false ? sofaResp : null;
  const [dist, setDist] = useState({}); // habitación → personas
  const [covers, setCovers] = useState({}); // habitación ocupada algunas noches → { primera noche del hueco: habitación donde duermen }
  const [openRoom, setOpenRoom] = useState(''); // habitación con el selector desplegado
  const [copied, setCopied] = useState(false);
  // Idioma del mensaje para WhatsApp (en Cotizar todavía no sabemos la nacionalidad)
  const [lang, setLang] = useState('es');
  const [planOn, setPlanOn] = useState(false); // cotizar con cambio de habitación
  const [calKey, setCalKey] = useState(0); // para que el almanaque salte al mes de las fechas sugeridas
  // Entrada tocada, esperando la salida: lo de abajo sigue con las fechas anteriores (atenuado) para que nada salte
  // initialIn (Equipo, desde Libres hoy): arranca con la entrada elegida, falta tocar la salida
  const [draftIn, setDraftIn] = useState(!full0 && initialIn ? initialIn : null);
  const picking = draftIn !== null;
  // Recorrido guiado: fechas → Personas (resaltado) → habitaciones → cotización
  const [glowKey, setGlowKey] = useState(full0 ? 1 : 0); // sube al elegir fechas: Personas entra con resaltado
  const personasRef = useRef(null);
  const planRef = useRef(null);
  const quoteRef = useRef(null);
  const commitDates = (ci, co) => {
    setCheckIn(ci);
    setCheckOut(co);
    setDraftIn(null);
    setGlowKey((k) => k + 1);
  };
  const n = checkIn && checkOut ? diffDays(checkIn, checkOut) : 0;
  useEffect(() => setPlanOn(false), [checkIn, checkOut, guests]);

  // Disponibilidad noche por noche (una habitación ocupada alguna noche no suma lugar)
  const cierres = useCierres(); // habitaciones cerradas: si cambian, se recalcula
  const av = useMemo(() => nightAvailability(allRes, checkIn, checkOut, n), [allRes, checkIn, checkOut, n, cierres]);
  const rooms = ROOMS.map((r) => ({
    ...r,
    desc: ROOM_DESC[r.id] || r.name,
    busyNights: av.busy[r.id] || [],
    free: n > 0 && (av.busy[r.id] || []).length === 0,
  }));
  const freeRooms = rooms.filter((r) => r.free);
  const busyRooms = rooms.filter((r) => !r.free);
  // Ocupadas solo algunas noches: van debajo de las libres (así no hace falta mudarse), la que más noches tiene primero
  const parciales = busyRooms.filter((r) => r.busyNights.length < n).sort((a, b) => a.busyNights.length - b.busyNights.length);
  const ocupadasSiempre = busyRooms.filter((r) => r.busyNights.length === n);
  const freeCap = freeRooms.reduce((s, r) => s + r.maxGuests, 0);
  const full = n > 0 && freeCap === 0;
  const esosDias = n === 1 ? 'Ese día' : 'Esos días';
  const short = n > 0 && guests > freeCap; // no entran todos sin mudarse
  // Alguna noche no entran ni mudándose (el hostel está completo o no alcanza el lugar)
  const capNoche = (d) => ROOMS.reduce((s, r) => s + ((av.busy[r.id] || []).includes(d) ? 0 : r.maxGuests), 0);
  const sinLugar = n > 0 && guests > 0 && av.nights.some((d) => capNoche(d) < guests);
  // ¿Se puede con cambio de habitación? (habitaciones fijas + las personas que se mudan)
  const plan = useMemo(() => (short ? stayPlan(av, guests) : null), [short, av, guests]);
  const planActive = planOn && !!plan;
  // Fechas más cercanas (antes y después) con lugar para todos sin mudarse
  const near = useMemo(
    () => (short ? nearestDates(allRes, checkIn, n, guests, fmt(TODAY)) : null),
    [short, allRes, checkIn, n, guests, cierres]
  );
  const goDates = (ci) => {
    commitDates(ci, fmt(addDays(parseD(ci), n)));
    setCalKey((k) => k + 1);
  };
  const warnBox = {
    marginTop: 8,
    fontSize: 13,
    fontWeight: 600,
    color: 'var(--c-92400E)',
    background: 'var(--c-FFFBEB)',
    borderRadius: 'var(--r-field)',
    padding: '10px 12px',
    lineHeight: 1.4,
  };

  // Si una habitación elegida quedó ocupada todas las noches con las fechas nuevas, sale de la distribución.
  // Las ocupadas solo algunas noches se pueden elegir: se pregunta dónde duermen esas noches (Gian, 1 ene 2027).
  const distFree = {};
  Object.keys(dist).forEach((id) => {
    if (dist[id] > 0 && n > 0 && (av.busy[id] || []).length < n) distFree[id] = dist[id];
  });
  const placed = Object.values(distFree).reduce((s, v) => s + v, 0);
  const left = guests - placed;

  // Habitaciones ocupadas algunas noches que se eligieron: sus huecos y con qué se completan
  const usos = []; // { room, night } ya tomadas por otra parte de esta cotización
  const usada = (room, d) => !!distFree[room] && !(av.busy[room] || []).includes(d) ? true : usos.some((u) => u.room === room && u.night === d);
  const huecos = {};
  ROOMS.filter((r) => distFree[r.id] && (av.busy[r.id] || []).length).forEach((r) => {
    const hs = huecosDe(av, r.id, distFree[r.id], usada);
    huecos[r.id] = hs;
    hs.forEach((h) => {
      const c = (covers[r.id] || {})[h.key];
      if (h.options.includes(c)) h.nights.forEach((night) => usos.push({ room: c, night }));
    });
  });
  const tramosRoom = (id) => tramosDe(av, id, huecos[id], covers[id] || {});
  const sinResolver = Object.keys(huecos).flatMap((id) => huecos[id].filter((h) => !h.options.includes((covers[id] || {})[h.key])));
  const conCambio = Object.keys(huecos);

  const mkItem = (room, g, ci, co, nightsLabel = '', k = null) => {
    const t = roomTypeOf(room);
    const q = t ? quoteStay(ci, co, t.id, g, tarifas, k) : null;
    return { key: room + ci + g, room, desc: ROOM_DESC[room] || room, guests: g, kids: k, q, total: q && !q.missing ? q.total : null, from: ci, to: co, nightsLabel };
  };
  // Menores repartidos entre las habitaciones (con cambio de habitación, los que se mudan van en cada tramo)
  const distRooms = ROOMS.filter((r) => distFree[r.id]);
  const kidsFixed = planActive
    ? spreadKids([...plan.fixed, { guests: plan.moving }], kids)
    : spreadKids(distRooms.map((r) => ({ guests: distFree[r.id] })), kids);
  const items = planActive
    ? [
        ...plan.fixed.map((f, i) => mkItem(f.room, f.guests, checkIn, checkOut, '', kidsFixed[i])),
        ...plan.segs.map((sg, j) => ({ ...mkItem(sg.room, plan.moving, sg.from, sg.to, nightsText(sg.nights), kidsFixed[plan.fixed.length]), sigue: j > 0 })),
      ]
    : distRooms.flatMap((r, i) =>
        huecos[r.id]
          ? tramosRoom(r.id).map((t, j) => ({ ...mkItem(t.room, distFree[r.id], t.checkIn, t.checkOut, nightsText(t.nights), kidsFixed[i]), sigue: j > 0 }))
          : [mkItem(r.id, distFree[r.id], checkIn, checkOut, '', kidsFixed[i])]
      );
  // Personas sin cargo, menores y adicionales (los que se mudan cuentan una vez)
  const sinCargo = items
    .filter((it, i) => !(planActive && i > plan.fixed.length) && !it.sigue)
    .reduce(
      (s, it) =>
        it.q && !it.q.missing
          ? { menores: s.menores + it.q.bonus.menores, adicionales: s.adicionales + it.q.bonus.adicionales }
          : s,
      { menores: 0, adicionales: 0 }
    );
  const missingPrice = items.some((it) => it.total === null);
  const total = items.reduce((s, it) => s + (it.total || 0), 0);
  const done = n > 0 && (planActive || (left === 0 && !sinResolver.length)) && items.length > 0 && !missingPrice;

  // Hasta dónde va la cotización (Equipo: para los dueños). Empieza al elegir las fechas.
  const menores = chicos;
  const pasoKey = onPaso && n > 0 && !picking
    ? JSON.stringify({
        paso: done ? 'lista' : (full || short) && !planActive && !(personasOk && !sinLugar) ? 'lugar' : !guests || (!personasOk && !planActive) ? 'personas' : planActive || left === 0 ? 'precio' : 'habitaciones',
        checkIn,
        checkOut,
        detail: guests
          ? personas(guests) + (menores ? ` (${menores === 1 ? '1 menor' : menores + ' menores'})` : '') + (planActive || conCambio.length ? ' · con cambio de habitación' : '')
          : '',
        rooms: done ? listY([...new Set(items.map((it) => it.room))]) : null,
        total: done ? total : null,
      })
    : '';
  useEffect(() => {
    if (pasoKey) onPaso(JSON.parse(pasoKey));
  }, [pasoKey]);

  // Deslizamientos del recorrido guiado
  const allPlaced = n > 0 && guests > 0 && !planActive && left === 0 && !sinResolver.length && items.length > 0;
  // Al elegir fechas: que Personas (recién aparecida) se vea entera
  useEffect(() => {
    if (!glowKey) return;
    const t = setTimeout(() => scrollToStep(personasRef, 'nearest'), 250);
    return () => clearTimeout(t);
  }, [glowKey]);
  // Al tocar "Listo": el almanaque sube y quedan Personas arriba y las habitaciones a la vista.
  // Tocar + / − nunca mueve la pantalla.
  useEffect(() => {
    if (!personasOk) return;
    const t = setTimeout(() => scrollToStep(personasRef), 80);
    return () => clearTimeout(t);
  }, [personasOk]);
  // Todos ubicados: las habitaciones suben y queda a la vista la cotización
  useEffect(() => {
    if (!allPlaced) return;
    const t = setTimeout(() => scrollToStep(quoteRef), 350);
    return () => clearTimeout(t);
  }, [allPlaced]);
  // Con cambio de habitación: lo mismo, desde ese paso
  useEffect(() => {
    if (!planActive) return;
    const t = setTimeout(() => scrollToStep(planRef), 300);
    return () => clearTimeout(t);
  }, [planActive]);

  // Para la reserva. Cada parte con cambio de habitación es una sola reserva con sus tramos (un formulario).
  // Las que se quedan en la misma van primero, juntas; si hay de las dos, se abre un formulario tras otro.
  const partes = planActive
    ? [
        ...plan.fixed.map((p, i) => ({ room: p.room, guests: p.guests, kids: kidsFixed[i] })),
        { guests: plan.moving, kids: kidsFixed[plan.fixed.length], tramos: plan.segs.map((sg) => ({ room: sg.room, checkIn: sg.from, checkOut: sg.to })) },
      ]
    : distRooms.map((r, i) => ({ room: r.id, guests: distFree[r.id], kids: kidsFixed[i], tramos: huecos[r.id] ? tramosRoom(r.id).map(({ room, checkIn: a, checkOut: b }) => ({ room, checkIn: a, checkOut: b })) : null }));
  const mudanzas = partes.filter((p) => p.tramos);
  const reserveQueue = () => {
    const quietas = partes.filter((p) => !p.tramos);
    const ini = (p) => ({ propertyId: 'hostel', checkIn, checkOut, room: p.room, totalGuests: p.guests, companions: companionsWithKids(p.guests, p.kids) });
    const q = [];
    if (quietas.length)
      q.push({
        initial: ini(quietas[0]),
        rooms: quietas.length > 1 ? quietas.map((p) => ({ room: p.room, guests: p.guests, companions: companionsWithKids(p.guests, p.kids) })) : null,
      });
    mudanzas.forEach((p) =>
      q.push({ initial: { ...ini(p), room: p.tramos[0].room, tramos: p.tramos }, rooms: null })
    );
    return q;
  };

  // Habitación recomendada para las personas que faltan ubicar: la que menos lugar desperdicia
  // (así quedan libres las grandes para grupos); si ninguna alcanza, la más grande. Empate: la más barata.
  const priceFor = (room, g) => {
    const t = roomTypeOf(room);
    // Con menores: los que quedan sin ubicar, como si fueran en esta habitación
    const yaUbicados = spreadKids(distRooms.map((r) => ({ guests: distFree[r.id] })), kids).reduce(
      (k, x) => ({ chicos: k.chicos - x.chicos }),
      kids
    );
    const k = distFree[room] ? kidsFixed[distRooms.findIndex((r) => r.id === room)] : spreadKids([{ guests: g }], yaUbicados)[0];
    const q = t ? quoteStay(checkIn, checkOut, t.id, g, tarifas, k) : null;
    return q && !q.missing ? q.total : null;
  };
  const unassigned = freeRooms.filter((r) => !distFree[r.id]);
  const bedInfo = (r) => ROOM_BEDS[r.id] || { camas: r.maxGuests, plazas: r.maxGuests, sofa: 0 };
  const sofaOK = sofa !== false;
  // Por defecto el sofá cama cuenta como una cama más (a la mayoría no le molesta); "No" lo saca
  const sofaMode = sofa === false ? 'no' : 'ok';
  // Lugares de una habitación según si comparten cama (sh) y si usan el sofá cama (sf)
  const noSofaCap = (r, sh) => (sh ? bedInfo(r).plazas : bedInfo(r).camas);
  const capFor = (r, sh, sf) => noSofaCap(r, sh) + (sf ? bedInfo(r).sofa : 0);
  // Elige habitaciones para "need" personas: entre las que alcanzan, la más chica de verdad (capacidad
  // de la habitación, así quedan libres las grandes para grupos); empate, la que no necesita el sofá cama
  // y después la más barata. Si siguen empatadas (ej. 1, 2, 3 y 5 para 2 personas), son alternativas
  // iguales: van todas en `alts` y todas llevan ⭐.
  // Si ninguna alcanza sola, la más grande y sigue con las que faltan. Con varias habitaciones también
  // se guardan las iguales de cada una.
  // mode: 'ok' (por defecto: el sofá cama vale igual que una cama) · 'no' (no quieren usarlo)
  const pickRooms = (need, sh, mode) => {
    const capOf = (r) => capFor(r, sh, mode !== 'no');
    const byPrice = (a, b) => (priceFor(a.id, Math.min(need, a.maxGuests)) || 0) - (priceFor(b.id, Math.min(need, b.maxGuests)) || 0);
    let pool = unassigned.filter((r) => capOf(r) > 0);
    let rest = need;
    const out = [];
    while (rest > 0 && pool.length) {
      const fit = pool.filter((r) => capOf(r) >= rest);
      const sofaUse = (r) => (Math.min(rest, capOf(r)) > noSofaCap(r, sh) ? 1 : 0);
      // Empate de tamaño: siempre mejor la que no necesita el sofá cama
      const cmpFit = (a, b) => a.maxGuests - b.maxGuests || sofaUse(a) - sofaUse(b) || byPrice(a, b);
      const cmpBig = (a, b) => capOf(b) - capOf(a) || sofaUse(a) - sofaUse(b) || byPrice(a, b);
      const cmp = fit.length ? cmpFit : cmpBig;
      const sorted = [...(fit.length ? fit : pool)].sort(cmp);
      const r = sorted[0];
      const g = Math.min(rest, capOf(r));
      const alts = sorted.slice(1).filter((x) => cmp(x, r) === 0).map((x) => x.id);
      out.push({ id: r.id, g, cap: capOf(r), max: r.maxGuests, sofa: g > noSofaCap(r, sh), alts });
      rest -= g;
      pool = pool.filter((x) => x !== r);
    }
    return rest > 0 ? null : out;
  };
  // Habitaciones que llevan ⭐: las de la sugerencia y sus iguales
  const recIds = (sel) => sel.flatMap((x) => [x.id, ...x.alts]);
  let recRooms = [];
  // Con varias habitaciones a la vez, cuántas personas en cada una ("Recomendada para 3")
  const recG = {};
  let noAlcanza = '';
  let sofaAsk = false; // ¿mostrar "¿Quieren usar el sofá cama?"?
  if (left > 0 && unassigned.length > 1) {
    // Sin responder "¿Pueden compartir cama?" vale como sí; al responder que no, las ⭐ se acomodan solas
    const sh = left === 1 || share !== false;
    const sel = pickRooms(left, sh, sofaMode);
    // La pregunta del sofá cama: solo si cada uno quiere su cama y la sugerencia lo usa (o si ya la respondieron)
    sofaAsk = left > 1 && share === false && (sofa !== null || !!(pickRooms(left, sh, 'ok') || []).some((x) => x.sofa));
    if (sel) {
      recRooms = recIds(sel);
      if (sel.length > 1) sel.forEach((x) => [x.id, ...x.alts].forEach((id) => (recG[id] = recG[id] || x.g)));
    } else if (share !== null || sofa !== null) {
      noAlcanza = `${share ? 'Compartiendo cama' : 'Con cada uno en su cama'}${sofa === false ? ' y sin usar el sofá cama' : ''} no alcanzan las habitaciones libres.`;
    }
  }
  // Los tramos de cada parte que se muda, para el mensaje
  const viajes = items.filter((it) => it.nightsLabel).reduce((out, it) => (it.sigue ? out[out.length - 1].push(it) : out.push([it]), out), []);
  const msg = done ? (lang === 'en' ? quoteMessageEn : quoteMessage)({ checkIn, checkOut, guests, items, total, sinCargo, viajes }) : '';
  const cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);

  const setRoomGuests = (id, g) => {
    setDist((d) => {
      const x = { ...d };
      if (g > 0) x[id] = g;
      else delete x[id];
      return x;
    });
    setOpenRoom('');
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(msg);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = msg;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch (e2) {}
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const lbl = { fontSize: 11, fontWeight: 800, color: 'var(--mut)', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 6 };
  const stepBtn = (disabled) => ({
    width: 44,
    height: 44,
    flexShrink: 0,
    borderRadius: '50%',
    border: 'none',
    background: disabled ? 'var(--inset)' : 'var(--fill)',
    color: disabled ? 'var(--handle)' : 'var(--acc)',
    fontSize: 24,
    fontWeight: 600,
    lineHeight: 1,
    cursor: disabled ? 'default' : 'pointer',
    fontFamily: 'inherit',
  });

  return (
    <div>
      <style>{QT_CSS}</style>
      {/* 1 · Fechas */}
      <Step num={1} title="Fechas" done={n > 0 && !picking}>
      <RangeCalendar
        key={calKey}
        fixedRows
        checkIn={picking ? draftIn : checkIn}
        checkOut={picking ? '' : checkOut}
        onChange={(ci, co) => (co ? commitDates(ci, co) : setDraftIn(ci))}
      />
      {/* Alto fijo de dos renglones: el texto cambia sin mover lo de abajo */}
      <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--acc)', marginTop: 10, lineHeight: 1.35, minHeight: 37 }}>
        {picking
          ? `Entrada el ${oneDay(draftIn)}. Ahora tocá la fecha de salida.`
          : n > 0
          ? `${cap1(entradaSalida(checkIn, checkOut))} · ${noches(n)}`
          : checkIn
          ? 'Elegí la fecha de salida'
          : 'Tocá la fecha de entrada'}
      </div>
      </Step>

      {n > 0 && (
        <div
          aria-hidden={picking}
          style={{ opacity: picking ? 0.4 : 1, pointerEvents: picking ? 'none' : 'auto', transition: 'opacity .2s' }}
        >
          {/* 2 · Personas */}
          <Step
            key={'personas' + glowKey}
            num={2}
            title="Personas"
            done={guests > 0 && ((personasOk && !sinLugar) || planActive)}
            glow={glowKey > 0}
            boxRef={personasRef}
          >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button type="button" disabled={guests <= 1} onClick={() => setGuests((g) => Math.max(1, g - 1))} style={stepBtn(guests <= 1)}>
              −
            </button>
            <div style={{ fontSize: 26, fontWeight: 800, width: 40, flexShrink: 0, fontVariantNumeric: 'tabular-nums', textAlign: 'center', color: guests ? 'var(--ink)' : 'var(--handle)' }}>{guests}</div>
            <button
              type="button"
              disabled={guests >= HOSTEL_CAPACITY}
              onClick={() => setGuests((g) => Math.min(HOSTEL_CAPACITY, g + 1))}
              style={stepBtn(guests >= HOSTEL_CAPACITY)}
            >
              +
            </button>
            {/* A la derecha, en un lugar fijo: la ayuda se cambia por "Listo" sin mover nada */}
            <div style={{ display: 'grid', alignItems: 'center', justifyItems: 'start' }}>
              <div aria-hidden={!!guests} style={{ gridArea: '1 / 1', pointerEvents: 'none', fontSize: 12.5, color: 'var(--mut)', opacity: guests ? 0 : 1, transition: 'opacity .2s' }}>Tocá + para elegir</div>
              {(() => {
                const ver = guests > 0 && !personasOk && !sinLugar && !planActive;
                return (
                  <button
                    type="button"
                    disabled={!ver}
                    aria-hidden={!ver}
                    onClick={() => setPersonasOk(true)}
                    style={{
                      gridArea: '1 / 1',
                      height: 44,
                      padding: '0 22px',
                      borderRadius: 999,
                      border: 'none',
                      background: 'var(--acc)',
                      color: '#fff',
                      fontFamily: 'inherit',
                      fontWeight: 700,
                      fontSize: 15,
                      cursor: ver ? 'pointer' : 'default',
                      opacity: ver ? 1 : 0,
                      pointerEvents: ver ? 'auto' : 'none',
                      transition: 'opacity .2s',
                    }}
                  >
                    Listo
                  </button>
                );
              })()}
            </div>
          </div>
          {full ? (
            <div className="pop-in" style={warnBox}>{noRoomText(av, checkIn, checkOut, guests)}{guests > 0 && !sinLugar && !planActive && !personasOk ? ' Si preferís elegir vos las habitaciones, tocá Listo.' : ''}</div>
          ) : guests > freeCap ? (
            <div className="pop-in" style={warnBox}>
              {esosDias} solo nos queda lugar para {personas(freeCap)}. {busyText(av, busyRooms.map((r) => r.id))}
              {plan ? ` Pero ${planText(plan, guests)}.` : ''}
              {!sinLugar && !planActive && !personasOk ? ' Si preferís elegir vos las habitaciones, tocá Listo.' : ''}
            </div>
          ) : (
            <div style={{ marginTop: 6, fontSize: 12, color: 'var(--mut)' }}>
              {busyRooms.length
                ? `${esosDias} tenemos lugar para hasta ${personas(freeCap)}.`
                : `${esosDias} tenemos todo el hostel libre: lugar para hasta ${personas(freeCap)}.`}
            </div>
          )}

          {short && (plan || (near && (near.before || near.after)) || (near && !near.before && !near.after)) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
              {plan && (
                <button
                  type="button"
                  onClick={() => setPlanOn(!planOn)}
                  style={{
                    minHeight: 44,
                    borderRadius: 'var(--r-field)',
                    fontFamily: 'inherit',
                    fontWeight: 700,
                    fontSize: 14,
                    cursor: 'pointer',
                    background: planOn ? 'var(--c-7C3AED)' : 'var(--c-F5F3FF)',
                    color: planOn ? '#fff' : 'var(--c-6D28D9)',
                    border: 'none',
                  }}
                >
                  {ic(planOn ? 'tick' : 'shuffle', 16)}
                  {planOn ? 'Cotizando con el cambio de habitación' : 'Cotizar con este cambio de habitación'}
                </button>
              )}
              {near && (near.before || near.after) && (
                <div style={{ fontSize: 12.5, color: 'var(--ink-2)', marginTop: 4 }}>
                  {ic('cal', 14)}Fechas más cercanas con lugar para {guests === 1 ? 'esa persona' : `las ${guests} personas`}
                  {plan ? ' sin cambiar de habitación' : ''}:
                </div>
              )}
              {near &&
                [near.after, near.before]
                  .filter(Boolean)
                  .sort((a, b) => Math.abs(diffDays(checkIn, a)) - Math.abs(diffDays(checkIn, b)))
                  .map((ci) => (
                    <button
                      key={ci}
                      type="button"
                      onClick={() => goDates(ci)}
                      style={{
                        minHeight: 44,
                        borderRadius: 'var(--r-field)',
                        fontFamily: 'inherit',
                        fontWeight: 600,
                        fontSize: 13.5,
                        cursor: 'pointer',
                        background: 'var(--acc-soft)',
                        color: 'var(--acc)',
                        border: 'none',
                        textAlign: 'left',
                        padding: '9px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      {cap1(entradaSalida(ci, fmt(addDays(parseD(ci), n))))}
                      <Icon name="chev" size={17} />
                    </button>
                  ))}
              {near && !near.before && !near.after && !plan && (
                <div style={{ fontSize: 12, color: 'var(--mut)' }}>
                  No encontré fechas cercanas (3 meses antes o después) con lugar para {personas(guests)} juntas.
                </div>
              )}
            </div>
          )}

          {guests >= 2 && (
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--line)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 44 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink)' }}>¿Hay menores?</div>
                  <div style={{ fontSize: 13, color: 'var(--ink-2)', marginTop: 1 }}>De 0 a 6 años</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button type="button" aria-label="Quitar un menor" disabled={chicos <= 0} onClick={() => setChicos((v) => Math.max(0, v - 1))} style={{ ...stepBtn(chicos <= 0), width: 40, height: 40, fontSize: 21 }}>
                    −
                  </button>
                  <div style={{ fontSize: 20, fontWeight: 800, width: 28, flexShrink: 0, fontVariantNumeric: 'tabular-nums', textAlign: 'center', color: chicos ? 'var(--ink)' : 'var(--handle)' }}>{chicos}</div>
                  <button type="button" aria-label="Sumar un menor" disabled={chicos >= maxKids} onClick={() => setChicos((v) => Math.min(maxKids, v + 1))} style={{ ...stepBtn(chicos >= maxKids), width: 40, height: 40, fontSize: 21 }}>
                    +
                  </button>
                </div>
              </div>
              {/* Siempre a la vista (no aparece al tocar): así nada se corre */}
              <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink-2)', marginTop: 8 }}>
                {guests - chicos === 1 ? '1 adulto' : `${guests - chicos} adultos`}
                {chicos > 0 && ` y ${chicos === 1 ? '1 menor' : `${chicos} menores`}`}
              </div>
              <div style={{ fontSize: 12, color: 'var(--mut)', marginTop: 2, lineHeight: 1.4 }}>
                {REGLA_ADICIONALES}
              </div>
            </div>
          )}
          </Step>

          {planActive && (
            <Step num={3} title="Con cambio de habitación" done boxRef={planRef}>
            <div style={{ fontSize: 13, color: 'var(--c-5B21B6)', background: 'var(--c-F5F3FF)', borderRadius: 'var(--r-field)', padding: '10px 12px', lineHeight: 1.4 }}>
              {ic('shuffle', 14)}Cotizando con cambio de habitación: {rutaText(partes[partes.length - 1].tramos)}.
            </div>
            </Step>
          )}

          {guests > 0 && personasOk && !sinLugar && !planActive && (
          <>
          {/* 3 · Distribución */}
          <Step num={3} title="¿Qué habitación/es prefieren?" done={left === 0 && !sinResolver.length}>
          {/* ¿Comparten cama? cambia la sugerencia (amigos o compañeros de trabajo suelen querer cada uno la suya) */}
          {guests >= 2 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink)', marginRight: 2 }}>¿Pueden compartir cama?</span>
              {[
                [true, 'Sí'],
                [false, 'No, cada uno en su cama'],
              ].map(([v, l]) => (
                <button
                  key={String(v)}
                  type="button"
                  onClick={() => setShare(share === v ? null : v)}
                  style={{
                    minHeight: 36,
                    padding: '0 14px',
                    borderRadius: 999,
                    fontFamily: 'inherit',
                    fontWeight: 600,
                    fontSize: 14,
                    cursor: 'pointer',
                    background: share === v ? 'var(--acc)' : 'var(--fill)',
                    color: share === v ? '#fff' : 'var(--ink)',
                    border: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  {share === v && <Icon name="tick" size={14} strokeWidth={3} />}
                  {l}
                </button>
              ))}
            </div>
          )}
          {sofaAsk && (
            <div className="qt-in" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink)', marginRight: 2 }}>¿Quieren usar el sofá cama?</span>
              {[
                [true, 'Sí'],
                [false, 'No'],
              ].map(([v, l]) => (
                <button
                  key={String(v)}
                  type="button"
                  onClick={() => setSofa(sofa === v ? null : v)}
                  style={{
                    minHeight: 36,
                    padding: '0 14px',
                    borderRadius: 999,
                    fontFamily: 'inherit',
                    fontWeight: 600,
                    fontSize: 14,
                    cursor: 'pointer',
                    background: sofa === v ? 'var(--acc)' : 'var(--fill)',
                    color: sofa === v ? '#fff' : 'var(--ink)',
                    border: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  {sofa === v && <Icon name="tick" size={14} strokeWidth={3} />}
                  {l}
                </button>
              ))}
            </div>
          )}
          {/* Va apareciendo según el proceso: sugerencia → (al elegir) cuántos faltan → listo */}
          {placed > 0 && (
            <div
              style={{
                fontSize: 13,
                fontWeight: 800,
                marginBottom: 8,
                color: left === 0 ? 'var(--c-047857)' : left > 0 ? 'var(--c-B45309)' : 'var(--c-B91C1C)',
              }}
            >
              {left === 0 && sinResolver.length
                ? <span style={{ color: 'var(--c-B45309)' }}>Falta elegir dónde {guests === 1 ? 'duerme' : 'duermen'} {nightsText(sinResolver[0].nights)}.</span>
                : left === 0
                ? <>{ic('check', 15)}¡Listo! Todos tienen lugar.</>
                : left > 0
                ? `Falta ubicar a ${personas(left)}`
                : `Hay ${personas(-left)} de más: quitá en alguna habitación.`}
            </div>
          )}
          {noAlcanza && <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--c-B45309)', marginBottom: 8 }}>{noAlcanza}</div>}
          {placed === 0 && <div style={{ fontSize: 12, color: 'var(--mut)', marginBottom: 8 }}>Tocá la habitación que prefieran.</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {[...freeRooms, ...parciales].map((r, idx) => {
              const parcial = !r.free;
              const g = distFree[r.id] || 0;
              const isOpen = openRoom === r.id;
              // La está usando otra habitación para completar sus noches: no se puede elegir entera
              const tomada = !g && usos.some((u) => u.room === r.id);
              const canAdd = (left > 0 && !tomada) || g > 0;
              const maxHere = Math.min(r.maxGuests, g + Math.max(0, left));
              return (
                <div
                  key={r.id}
                  className="qt-in"
                  style={{
                    animationDelay: `${idx * 60}ms`,
                    background: g ? 'var(--acc-soft)' : isOpen ? 'var(--card)' : 'var(--inset)',
                    borderRadius: 'var(--r-item)',
                    overflow: 'hidden',
                    boxShadow: g
                      ? 'inset 0 0 0 1.5px var(--acc)'
                      : isOpen
                      ? 'inset 0 0 0 1.5px var(--c-93C5FD), 0 4px 14px rgba(37,99,235,.12)'
                      : 'none',
                    transition: 'background .2s, box-shadow .25s',
                  }}
                >
                  <div
                    className={!g && canAdd ? "tap" : undefined}
                    onClick={() => !g && canAdd && setOpenRoom(isOpen ? '' : r.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '11px 12px 11px 14px',
                      cursor: !g && canAdd ? 'pointer' : 'default',
                    }}
                  >
                    {/* Datos de la habitación (sin personas: tocar la tarjeta abre "¿Cuántas van aquí?") */}
                    <div style={{ flex: 1, minWidth: 0, opacity: canAdd ? 1 : 0.5 }}>
                    <span>
                        <span style={{ fontWeight: 700, fontSize: 15.5, color: 'var(--ink)' }}>{r.id}</span>
                        <span style={{ fontSize: 12, color: 'var(--mut)' }}> · {r.desc} · hasta {r.maxGuests}</span>
                        {(() => {
                          const k = g || recG[r.id] || Math.min(Math.max(left, 1), r.maxGuests);
                          const pr = priceFor(r.id, k);
                          const late = lateOutOn(allRes, r.id, checkIn);
                          if (parcial || tomada)
                            return (
                              <span style={{ display: 'block', fontSize: 12, marginTop: 2, lineHeight: 1.4 }}>
                                {tomada ? (
                                  <span style={{ color: 'var(--c-7C3AED)', fontWeight: 600 }}>Ya la usás para el cambio de habitación</span>
                                ) : (
                                  <>
                                    <span style={{ color: 'var(--c-6D28D9)', fontWeight: 700 }}>Libre {n - r.busyNights.length} de {n} noches</span>
                                    <span style={{ color: 'var(--ink-2)' }}> · {av.closed[r.id] ? 'cerrada' : 'ocupada'} {nightsText(r.busyNights)}</span>
                                  </>
                                )}
                              </span>
                            );
                          return (
                            <span style={{ display: 'block', fontSize: 11.5, marginTop: 2 }}>
                              {pr !== null && (
                                <span style={{ color: 'var(--ink-2)', fontWeight: 600 }}>
                                  {g ? currency(pr) : `${personas(k)}: ${currency(pr)}`}
                                  {g > 0 &&
                                    (() => {
                                      // Cómo duermen en esta habitación con esa cantidad
                                      const bi = bedInfo(r);
                                      let note = '';
                                      let warn = false;
                                      if (share === false) {
                                        const conSofa = bi.camas + (sofaOK ? bi.sofa : 0);
                                        if (g > conSofa) {
                                          note = `${(g - conSofa) * 2} comparten cama`;
                                          warn = true;
                                        } else if (g > bi.camas) note = '1 en el sofá cama';
                                      } else if (share && g > bi.plazas) {
                                        note = '1 en el sofá cama';
                                      } else if (share === null && g > bi.camas + bi.sofa) {
                                        note = `${(g - bi.camas - bi.sofa) * 2} comparten cama`;
                                      }
                                      return note ? (
                                        <span style={{ color: warn ? 'var(--c-B45309)' : 'var(--mut)', fontWeight: warn ? 800 : 600 }}>
                                          {' '}
                                          · {warn ? ic('warning', 12, { marginRight: 3 }) : ''}
                                          {note}
                                        </span>
                                      ) : null;
                                    })()}
                                </span>
                              )}
                              {recRooms.includes(r.id) && (
                                <span style={{ marginLeft: 6, color: 'var(--c-B45309)', fontWeight: 700, whiteSpace: 'nowrap' }}>{ic('star', 12, { marginRight: 3 })}Recomendada{recG[r.id] ? ` para ${recG[r.id]}` : ''}</span>
                              )}
                              {late && (
                                <span style={{ display: 'block', color: 'var(--c-4F46E5)', fontWeight: 700 }}>
                                  {ic('clock', 12, { marginRight: 3 })}Libre desde las {late}: ese día sale alguien con late check-out
                                </span>
                              )}
                            </span>
                          );
                        })()}
                      </span>
                    </div>
                    {g ? (
                      // Con personas: contador − N + (con 1, el − la quita)
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <button
                          type="button"
                          title={g === 1 ? `Quitar ${r.id}` : 'Una persona menos'}
                          onClick={() => setRoomGuests(r.id, g - 1)}
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: '50%',
                            fontFamily: 'inherit',
                            fontWeight: 600,
                            fontSize: 22,
                            lineHeight: 1,
                            cursor: 'pointer',
                            background: 'var(--card)',
                            color: g === 1 ? 'var(--red)' : 'var(--acc)',
                            border: 'none',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: 0,
                          }}
                        >
                          {g === 1 ? <Icon name="close" size={17} strokeWidth={2.5} /> : '−'}
                        </button>
                        <div style={{ textAlign: 'center', minWidth: 58 }}>
                          <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--acc)', lineHeight: 1.1 }}>{g}</div>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--acc)' }}>{g === 1 ? 'persona' : 'personas'}</div>
                        </div>
                        <button
                          type="button"
                          title="Una persona más"
                          disabled={g >= maxHere}
                          onClick={() => setRoomGuests(r.id, g + 1)}
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: '50%',
                            fontFamily: 'inherit',
                            fontWeight: 600,
                            fontSize: 22,
                            lineHeight: 1,
                            cursor: g >= maxHere ? 'default' : 'pointer',
                            background: g >= maxHere ? 'var(--card)' : 'var(--acc)',
                            color: g >= maxHere ? 'var(--handle)' : '#fff',
                            border: 'none',
                            padding: 0,
                          }}
                        >
                          +
                        </button>
                      </div>
                    ) : (
                      // Sin personas: flechita gris (se toca la tarjeta entera)
                      <span
                        aria-hidden
                        style={{
                          flexShrink: 0,
                          display: 'inline-flex',
                          color: !canAdd ? 'var(--line)' : isOpen ? 'var(--acc)' : 'var(--handle)',
                          transform: isOpen ? 'rotate(90deg)' : 'none',
                          transition: 'transform .15s',
                        }}
                      >
                        <Icon name="chev" size={20} strokeWidth={2.5} />
                      </span>
                    )}
                  </div>
                  {g > 0 && parcial && (
                    <div className="pop-in" style={{ padding: '0 12px 12px' }}>
                      {huecos[r.id].map((h) => {
                        const elegida = (covers[r.id] || {})[h.key];
                        return (
                          <div key={h.key} data-hueco={h.key} style={{ background: 'var(--card)', borderRadius: 'var(--r-field)', padding: '10px 12px', marginTop: 6 }}>
                            <div style={{ fontSize: 13.5, color: 'var(--ink)', lineHeight: 1.4, marginBottom: h.options.length ? 8 : 0 }}>
                              {cap1(nightsText(h.nights))} la {r.id.slice(1)} está {av.closed[r.id] ? 'cerrada' : 'ocupada'}.{' '}
                              {h.options.length ? (
                                <b>¿Dónde {g === 1 ? 'duerme' : 'duermen'} {h.nights.length === 1 ? 'esa noche' : 'esas noches'}?</b>
                              ) : (
                                <b style={{ color: 'var(--c-B45309)' }}>No queda otra habitación libre para {personas(g)}.</b>
                              )}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              {h.options.map((id) => {
                                const on = elegida === id;
                                const it = mkItem(id, g, h.from, h.to, '', kidsFixed[distRooms.findIndex((x) => x.id === r.id)]);
                                return (
                                  <button
                                    key={id}
                                    type="button"
                                    className="tap"
                                    aria-pressed={on}
                                    onClick={() => setCovers((c) => ({ ...c, [r.id]: { ...(c[r.id] || {}), [h.key]: on ? '' : id } }))}
                                    style={{
                                      minHeight: 46,
                                      padding: '7px 12px',
                                      borderRadius: 'var(--r-field)',
                                      border: 'none',
                                      background: on ? 'var(--c-7C3AED)' : 'var(--c-F5F3FF)',
                                      color: on ? '#fff' : 'var(--c-5B21B6)',
                                      fontFamily: 'inherit',
                                      fontSize: 14,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'space-between',
                                      gap: 10,
                                      textAlign: 'left',
                                    }}
                                  >
                                    <span style={{ minWidth: 0 }}>
                                      <b>{on && ic('tick', 15)}{id}</b>
                                      <span style={{ fontSize: 12, opacity: 0.85 }}> · {ROOM_DESC[id]}</span>
                                    </span>
                                    <b style={{ whiteSpace: 'nowrap' }}>{it.total === null ? 'Sin precio' : currency(it.total)}</b>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {!g && (
                    // Expansión suave al tocar la habitación
                    <div style={{ display: 'grid', gridTemplateRows: isOpen ? '1fr' : '0fr', transition: 'grid-template-rows .28s ease' }}>
                      <div style={{ overflow: 'hidden', opacity: isOpen ? 1 : 0, transition: 'opacity .22s ease' }}>
                    <div style={{ padding: '0 12px 12px' }}>
                      <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--acc)', marginBottom: 6 }}>¿Cuántas van aquí?</div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {Array.from({ length: r.maxGuests }, (_, i) => i + 1).map((k) => {
                          const dis = k > maxHere;
                          return (
                            <button
                              key={k}
                              type="button"
                              disabled={dis}
                              onClick={() => setRoomGuests(r.id, k)}
                              style={{
                                minWidth: 44,
                                minHeight: 42,
                                borderRadius: 'var(--r-field)',
                                fontFamily: 'inherit',
                                fontWeight: 700,
                                fontSize: 16,
                                cursor: dis ? 'default' : 'pointer',
                                background: g === k ? 'var(--acc)' : 'var(--fill)',
                                color: g === k ? '#fff' : dis ? 'var(--handle)' : 'var(--ink)',
                                border: 'none',
                                opacity: dis ? 0.5 : 1,
                              }}
                            >
                              {k}
                            </button>
                          );
                        })}
                        {g > 0 && (
                          <button
                            type="button"
                            onClick={() => setRoomGuests(r.id, 0)}
                            style={{
                              minHeight: 42,
                              padding: '0 14px',
                              borderRadius: 'var(--r-field)',
                              fontFamily: 'inherit',
                              fontWeight: 600,
                              fontSize: 14,
                              cursor: 'pointer',
                              background: 'var(--c-FEF2F2)',
                              color: 'var(--red)',
                              border: 'none',
                            }}
                          >
                            Quitar
                          </button>
                        )}
                      </div>
                    </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {ocupadasSiempre.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 8 }}>
              {ocupadasSiempre.map((r, idx) => (
                <div
                  key={r.id}
                  className="qt-in"
                  style={{
                    animationDelay: `${(freeRooms.length + parciales.length + idx) * 60}ms`,
                    padding: '8px 14px',
                    borderRadius: 'var(--r-field)',
                    background: 'var(--inset)',
                    opacity: 0.75,
                    fontSize: 12.5,
                    color: 'var(--mut)',
                  }}
                >
                  <b style={{ color: 'var(--mut)' }}>{r.id}</b> ·{' '}
                  {r.busyNights.length === n ? `${av.closed[r.id] ? 'cerrada' : 'ocupada'} ${n === 1 ? 'ese día' : 'esos días'}` : `${av.closed[r.id] ? 'cerrada' : 'ocupada'} ${nightsText(r.busyNights)}`}
                </div>
              ))}
            </div>
          )}

          </Step>
          </>
          )}

          {/* 4 · Cotización */}
          {items.length > 0 && (
            <Step num={4} title="Cotización" done={done} boxRef={quoteRef}>
              <div style={{ background: 'var(--inset)', borderRadius: 'var(--r-item)', overflow: 'hidden' }}>
                {items.map((it) => (
                  <div key={it.key} style={{ padding: '11px 14px', borderBottom: '1px solid var(--line)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                      <div style={{ fontSize: 13, color: 'var(--ink)' }}>
                        <b>{it.room}</b> · {personas(it.guests)}
                        {it.nightsLabel && <span style={{ color: 'var(--c-7C3AED)', fontSize: 12 }}> · {it.nightsLabel}</span>}
                      </div>
                      <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--ink)', whiteSpace: 'nowrap' }}>
                        {it.total === null ? 'Sin precio' : currency(it.total)}
                      </div>
                    </div>
                    {it.q && !it.q.missing && (
                      <div style={{ fontSize: 11.5, color: 'var(--mut)', marginTop: 2, lineHeight: 1.45 }}>
                        {it.q.lines.map((l) => `${l.count} × ${currency(l.price)}`).join(' + ')}
                        {it.q.paidGuests > 0 &&
                          ` + ${it.q.paidGuests === 1 ? '1 persona extra' : `${it.q.paidGuests} personas extra`} ${currency(it.q.extraTotal)}`}
                        {it.q.bonusGuests > 0 && ` · ${sinCargoText(it.q.bonus)}`}
                      </div>
                    )}
                  </div>
                ))}
                {done ? (
                  <div style={{ padding: '12px 14px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                      <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--ink)' }}>Total</div>
                      <div style={{ fontSize: 21, fontWeight: 800, color: 'var(--ink)' }}>
                        {currency(total)}
                        {guests > 1 && (
                          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-2)' }}> ({money(total / guests)} por persona)</span>
                        )}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', fontSize: 12.5, color: 'var(--mut)', marginTop: 4 }}>
                      Promedio por persona por noche: <b style={{ color: 'var(--ink)' }}>{money(Math.round((total / guests / n) * 100) / 100)}</b>
                    </div>
                  </div>
                ) : (
                  <div style={{ padding: '11px 14px', fontSize: 13, color: 'var(--c-92400E)', background: 'var(--c-FFFBEB)' }}>
                    {missingPrice
                      ? 'Una de las habitaciones no tiene precio cargado en Tarifas para esas fechas.'
                      : left > 0
                      ? 'Cuando ubiques a todos, te muestro el total.'
                      : sinResolver.length
                      ? `Falta elegir dónde ${guests === 1 ? 'duerme' : 'duermen'} ${nightsText(sinResolver[0].nights)}.`
                      : 'Ajustá las habitaciones y te muestro el total.'}
                  </div>
                )}
              </div>
            </Step>
          )}

          {done && sinWhatsApp && (
            <div style={{ fontSize: 12, color: 'var(--ink-2)', fontWeight: 500, margin: '2px 4px 0', lineHeight: 1.45 }}>
              * Ojo: si entró una reserva de Booking que todavía no aparece en el calendario, esa habitación puede figurar libre.
            </div>
          )}

          {done && !sinWhatsApp && (
            <Step num={5} title="Mensaje para WhatsApp" done={copied}>
              {/* Español / English: para huéspedes que no hablan español (en inglés aclara que son pesos MXN) */}
              <div style={{ display: 'inline-flex', gap: 2, padding: 2, marginBottom: 10, background: 'var(--fill)', borderRadius: 10 }}>
                {[['es', 'Español'], ['en', 'English']].map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setLang(k);
                      setCopied(false);
                    }}
                    style={{
                      padding: '6px 16px',
                      borderRadius: 8,
                      fontFamily: 'inherit',
                      fontSize: 13,
                      fontWeight: lang === k ? 700 : 600,
                      cursor: 'pointer',
                      border: 'none',
                      background: lang === k ? 'var(--card)' : 'transparent',
                      boxShadow: lang === k ? '0 1px 3px rgba(0,0,0,.12)' : 'none',
                      color: lang === k ? 'var(--ink)' : 'var(--mut)',
                      transition: 'background .15s',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div
                style={{
                  whiteSpace: 'pre-wrap',
                  fontSize: 13,
                  lineHeight: 1.5,
                  background: 'var(--c-F0FDF4)',
                  borderRadius: 'var(--r-item)',
                  padding: '12px 14px',
                  color: 'var(--c-14532D)',
                }}
              >
                {msg.split('*').map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x))}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <button
                  type="button"
                  onClick={copy}
                  style={{
                    flex: 1,
                    minHeight: 46,
                    borderRadius: 'var(--r-field)',
                    fontFamily: 'inherit',
                    fontWeight: 700,
                    fontSize: 15,
                    cursor: 'pointer',
                    background: copied ? '#047857' : '#16A34A',
                    color: '#fff',
                    border: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 7,
                  }}
                >
                  <Icon name={copied ? 'tick' : 'whatsapp'} size={18} strokeWidth={copied ? 3 : 2} />
                  {copied ? 'Copiado' : 'Copiar para WhatsApp'}
                </button>
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-2)', fontWeight: 500, marginTop: 10, lineHeight: 1.45 }}>
                * Ojo: si entró una reserva de Booking que todavía no aparece en el calendario, esa habitación puede figurar libre.
              </div>
            </Step>
          )}

          {/* 6 · Reservar: en su propia tarjeta, separado del mensaje */}
          {done && onReserve && (
            <Step num={sinWhatsApp ? 5 : 6} title="Reservar">
              <div style={{ fontSize: 12.5, color: 'var(--ink-2)', marginBottom: 10, lineHeight: 1.45 }}>
                {mudanzas.length && partes.length === 1
                  ? `Abre un solo formulario con toda la estadía (${rutaText(mudanzas[0].tramos)}): un total y un solo cobro.`
                  : mudanzas.length
                  ? `Se abren ${reserveQueue().length} formularios, uno tras otro, con los datos del huésped del primero.`
                  : items.length > 1
                  ? `Abre el formulario como reserva de grupo, con las ${items.length} habitaciones, sus personas y tarifas cargadas.`
                  : 'Abre el formulario con fechas, habitación, personas y tarifa cargadas.'}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
              <button
                type="button"
                onClick={() => onReserve({ queue: reserveQueue() })}
                style={{
                  flex: 2,
                  minHeight: 48,
                  borderRadius: 'var(--r-field)',
                  fontFamily: 'inherit',
                  fontWeight: 700,
                  fontSize: 15,
                  cursor: 'pointer',
                  background: 'var(--acc)',
                  color: '#fff',
                  border: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Icon name="plus" size={18} strokeWidth={2.5} />
                Reservar
              </button>
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  style={{
                    flex: 1,
                    minHeight: 48,
                    borderRadius: 'var(--r-field)',
                    fontFamily: 'inherit',
                    fontWeight: 600,
                    fontSize: 13.5,
                    cursor: 'pointer',
                    background: 'var(--fill)',
                    color: 'var(--ink)',
                    border: 'none',
                    lineHeight: 1.2,
                  }}
                >
                  Cerrar sin reservar
                </button>
              )}
              </div>
            </Step>
          )}
        </div>
      )}
    </div>
  );
}

// Botón "Cotizar" (calculadora) (va al lado de cada "+ Reserva" / "+ Nueva")
export function QuoteButton({ onClick, compact = false, style = {} }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Cotizar"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        padding: compact ? '7px 10px' : '7px 13px',
        background: 'var(--acc-soft)',
        border: 'none',
        borderRadius: 20,
        color: 'var(--acc)',
        fontFamily: 'inherit',
        fontWeight: 700,
        fontSize: 13,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      <Icon name="calculator" size={16} />{compact ? '' : 'Cotizar'}
    </button>
  );
}

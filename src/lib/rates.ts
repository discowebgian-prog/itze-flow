/* eslint-disable */
// @ts-nocheck
import { diffDays, parseD, addDays, fmt } from './dates';

// ── TARIFARIO ─────────────────────────────────────────────────────────────────
// Tipos de tarifa del hostel (todas las habitaciones son privadas) y qué habitaciones van en cada uno.
// El id queda como estaba en la base (privada, king, matrimonial); lo que se ve es `label`.
// `extra`: si admite personas adicionales (se cobra el adicional desde la 3.ª).
// `sameAs`: mientras un período no tenga precios propios para ese tipo, usa los de ese otro
// (la Habitación 3 se separó de las 1, 2 y 5 en dic 2026: los períodos viejos siguen con su precio).
export const ROOM_TYPES = [
  { id: 'privada', label: 'Habitaciones 1, 2 y 5', rooms: ['P1', 'P2', 'P5'], extra: true },
  { id: 'hab3', label: 'Habitación 3', rooms: ['P3'], extra: true, sameAs: 'privada' },
  { id: 'king', label: 'Habitación 4', rooms: ['P4'], extra: true },
  { id: 'matrimonial', label: 'Habitación 6', rooms: ['P6'], extra: false },
];

// La tarifa por noche es para 2 personas
export const BASE_GUESTS = 2;

// ── MENORES (política acordada con Gian el 11 dic 2026) ─────────────────────────
// Cada acompañante puede marcarse con su edad: `edad` = 'chico' (0 a 6 años inclusive) o 'grande' (7 o más);
// sin marca = adulto. Solo cambia cuántas personas extra (desde la 3.ª) se cobran:
//   · solo hijos de 0 a 6: hasta 2 no pagan el extra
//   · solo hijos de 7 o más: pagan el extra; con 3 o más, uno no paga
//   · mezclados: solo los de 0 a 6 (hasta 2) no pagan
// Nunca se bonifican más personas que las extra. Otras bonificaciones: a mano, como excepción.
export const EDADES = [
  { id: '', label: 'Adulto' },
  { id: 'chico', label: '0 a 6 años' },
  { id: 'grande', label: '7 años o más' },
];
export const kidsOf = (companions = []) => ({
  chicos: (companions || []).filter((c) => c && c.edad === 'chico').length,
  grandes: (companions || []).filter((c) => c && c.edad === 'grande').length,
});
// Cuántas personas extra no pagan en una habitación con esos menores
export function kidsBonus(guests, kids) {
  const extra = Math.max(0, (Number(guests) || 1) - BASE_GUESTS);
  const ch = Number(kids?.chicos) || 0;
  const gr = Number(kids?.grandes) || 0;
  const raw = ch > 0 ? Math.min(ch, 2) : gr >= 3 ? 1 : 0;
  return Math.min(extra, raw);
}
// Reparte los menores entre varias habitaciones ([{ guests }]): primero en los lugares extra
// (desde la 3.ª persona de cada una), los de 0 a 6 antes; después en el resto, dejando al menos un adulto.
export function spreadKids(rooms = [], kids) {
  let ch = Number(kids?.chicos) || 0;
  let gr = Number(kids?.grandes) || 0;
  const out = rooms.map(() => ({ chicos: 0, grandes: 0 }));
  const put = (i, slots) => {
    while (slots > 0 && (ch || gr)) {
      if (ch) (out[i].chicos++, ch--);
      else (out[i].grandes++, gr--);
      slots--;
    }
  };
  rooms.forEach((r, i) => put(i, Math.max(0, (Number(r.guests) || 1) - BASE_GUESTS)));
  rooms.forEach((r, i) => put(i, Math.min(1, Math.max(0, (Number(r.guests) || 1) - 1))));
  return out;
}
// Acompañantes en blanco con la edad marcada (adultos primero, después los menores)
export function companionsWithKids(guests, kids) {
  const n = Math.max(0, (Number(guests) || 1) - 1);
  const ch = Math.min(Number(kids?.chicos) || 0, n);
  const gr = Math.min(Number(kids?.grandes) || 0, n - ch);
  return Array.from({ length: n }, (_, i) => {
    const edad = i >= n - gr ? 'grande' : i >= n - gr - ch ? 'chico' : '';
    return edad ? { name: '', phone: '', edad } : { name: '', phone: '' };
  });
}

export const roomTypeOf = (roomId) => ROOM_TYPES.find((t) => t.rooms.includes(roomId)) || null;

// Fin de semana = noches de jueves, viernes, sábado y domingo. Entre semana = lunes a miércoles.
// (getDay(): 0 domingo … 6 sábado). Lo usan también Finanzas y el cotizador.
export const isFindeDow = (d) => d === 0 || d >= 4;

// La Normal es la que no tiene fechas
export const isNormal = (p) => !p.desde && !p.hasta;

// Cantidad de noches de un período con fechas (desde y hasta incluidas)
export const periodNights = (p) => (isNormal(p) ? Infinity : diffDays(p.desde, p.hasta) + 1);

// Período que rige una noche ('YYYY-MM-DD'): el más corto de los que la incluyen;
// si empatan, el creado más recientemente. Sin ninguno, la Normal.
export function periodFor(dateStr, periods = []) {
  const cands = periods.filter((p) => !isNormal(p) && p.desde <= dateStr && dateStr <= p.hasta);
  if (cands.length) {
    return [...cands].sort(
      (a, b) =>
        periodNights(a) - periodNights(b) ||
        String(b.creado_en || '').localeCompare(String(a.creado_en || ''))
    )[0];
  }
  return periods.find(isNormal) || null;
}

// ¿El período tiene precios propios para ese tipo? (no heredados con `sameAs`)
export function hasOwnPrices(period, typeId) {
  const own = (period?.precios || {})[typeId];
  return !!own && (Number(own.entre) > 0 || Number(own.finde) > 0);
}

// Precios de un tipo en un período { entre, finde, extra }: los suyos o, si no tiene, los de `sameAs`
export function pricesOf(period, typeId) {
  const pr = period?.precios || {};
  if (hasOwnPrices(period, typeId)) return pr[typeId];
  const t = ROOM_TYPES.find((x) => x.id === typeId);
  return (t?.sameAs && pr[t.sameAs]) || pr[typeId] || {};
}

// Precio de una noche para un tipo de habitación: { period, finde, price, extra }
export function nightPrice(dateStr, typeId, periods = []) {
  const period = periodFor(dateStr, periods);
  const finde = isFindeDow(parseD(dateStr).getDay());
  const p = pricesOf(period, typeId);
  return {
    period,
    finde,
    price: Number(finde ? p.finde : p.entre) || 0,
    extra: Number(p.extra) || 0,
  };
}

// Períodos con fechas que se pisan con uno dado (para avisar al cargarlo)
export function overlapsOf(period, periods = []) {
  if (isNormal(period) || !period.desde || !period.hasta) return [];
  return periods.filter(
    (p) => p.id !== period.id && !isNormal(p) && p.desde <= period.hasta && period.desde <= p.hasta
  );
}

// ── COTIZADOR ─────────────────────────────────────────────────────────────────
// Calcula una estadía noche por noche con el tarifario.
// Devuelve null si falta algo para cotizar (fechas, tipo o tarifario sin cargar),
// { missing: true } si alguna noche no tiene precio para ese tipo, o:
//   lines: noches agrupadas por precio y período ({ count, price, periodName, dayLabel })
//   base: suma de las noches · avg: promedio por noche (con centavos si no da redondo)
//   extraAvg: adicional por persona por noche (promedio) · extraGuests: personas extra
//   extraTotal · total · varied: true si las noches tienen precios distintos
// kids (opcional): { chicos, grandes } en esa habitación → bonusGuests = personas extra que no pagan
export function quoteStay(checkIn, checkOut, typeId, guests = 1, periods = [], kids = null) {
  const n = checkIn && checkOut ? diffDays(checkIn, checkOut) : 0;
  const type = ROOM_TYPES.find((t) => t.id === typeId);
  if (!type || n <= 0 || !periods.length) return null;
  const nightsArr = [];
  let d = parseD(checkIn);
  for (let i = 0; i < n; i++) {
    const ds = fmt(d);
    nightsArr.push(nightPrice(ds, typeId, periods));
    d = addDays(d, 1);
  }
  if (nightsArr.some((x) => !x.price)) return { missing: true, nights: n };
  const lines = [];
  nightsArr.forEach((x) => {
    const key = `${x.price}|${x.period?.id ?? ''}`;
    const l = lines.find((y) => y.key === key);
    if (l) {
      l.count++;
      return;
    }
    // Lun–Mié / Jue–Dom solo si en ese período el precio cambia según el día
    const pp = pricesOf(x.period, typeId);
    const splitDays = Number(pp.entre) !== Number(pp.finde);
    lines.push({
      key,
      count: 1,
      price: x.price,
      periodName: x.period ? (isNormal(x.period) ? 'Normal' : x.period.nombre || 'Período') : '',
      dayLabel: splitDays ? (x.finde ? 'Jue–Dom' : 'Lun–Mié') : '',
    });
  });
  const base = nightsArr.reduce((s, x) => s + x.price, 0);
  const extraSum = type.extra ? nightsArr.reduce((s, x) => s + x.extra, 0) : 0;
  const extraGuests = type.extra ? Math.max(0, (Number(guests) || 1) - BASE_GUESTS) : 0;
  const bonusGuests = type.extra ? kidsBonus(guests, kids) : 0;
  const paidGuests = extraGuests - bonusGuests;
  const round2 = (v) => Math.round(v * 100) / 100;
  return {
    missing: false,
    nights: n,
    lines,
    base,
    avg: round2(base / n),
    extraAvg: round2(extraSum / n),
    extraGuests,
    bonusGuests,
    paidGuests,
    extraTotal: extraSum * paidGuests,
    total: base + extraSum * paidGuests,
    varied: new Set(nightsArr.map((x) => x.price)).size > 1,
  };
}

// Cotiza una habitación (P1…P6) por su tipo
export const quoteRoom = (roomId, checkIn, checkOut, guests, periods, kids = null) => {
  const t = roomTypeOf(roomId);
  return t ? quoteStay(checkIn, checkOut, t.id, guests, periods, kids) : null;
};

const near = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.01;

// ¿La tarifa y los adicionales cargados son los del tarifario?
// (tantos bonificados como diga la política de menores; los demás con el adicional del tarifario;
// con 2 o menos huéspedes no hay adicional)
export function pricingMatches(pricing, q) {
  if (!q || q.missing || !pricing) return false;
  if (pricing.ratePerNight === '' || pricing.ratePerNight === null || pricing.ratePerNight === undefined) return false;
  if (!near(pricing.ratePerNight, q.avg)) return false;
  const all = (pricing.additionals || []).slice(0, q.extraGuests);
  if (all.filter((a) => a.bonificada).length !== (q.bonusGuests || 0)) return false;
  return all.filter((a) => !a.bonificada).every((a) => near(a.ratePerNight, q.extraAvg));
}

// Aplica la cotización a un pricing: tarifa = promedio y cada adicional = adicional del tarifario;
// las últimas `bonusGuests` quedan bonificadas (política de menores)
export function applyQuote(pricing, q, guests) {
  const count = Math.max(0, (Number(guests) || 1) - BASE_GUESTS);
  const bonus = Math.min(count, q.bonusGuests || 0);
  const cur = pricing.additionals || [];
  return {
    ...pricing,
    ratePerNight: q.avg,
    additionals: Array.from({ length: count }, (_, i) => ({
      ...(cur[i] || {}),
      bonificada: i >= count - bonus,
      ratePerNight: q.extraGuests ? q.extraAvg : 0,
    })),
  };
}

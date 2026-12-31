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
  { id: 'hab7', label: 'Habitación 7', rooms: ['P7'], extra: true }, // desde el 31 dic 2026; precio entre la 6 y la 4 (Lun–Mié normal, igual que la 4)
];

// La tarifa por noche es para 2 personas
export const BASE_GUESTS = 2;

// ── MENORES Y ADICIONALES (regla de Gian, 19 dic 2026) ──
// Por habitación, sobre las personas extra (desde la 3.ª):
//  · de 0 a 6 años (inclusive) no pagan;
//  · con 2 o más adicionales de 7 años o más (adultos incluidos), uno va sin cargo;
//  · tope: 2 personas sin cargo en total, sumando las dos cosas (también si son todos menores de 0 a 6).
// Un acompañante puede marcarse con `edad` = 'chico' (0 a 6). Sin marca, o el viejo 'grande' = 7 o más.
// Otras bonificaciones: a mano, como excepción ("Bonif." en el formulario).
export const MAX_SIN_CARGO = 2;
export const REGLA_ADICIONALES =
  'De 0 a 6 años no pagan. Con 2 o más adicionales de 7 años o más, uno va sin cargo. Máximo 2 personas sin cargo por habitación.';
export const EDADES = [
  { id: '', label: 'Adulto', nota: '(o 7+ años)' },
  { id: 'chico', label: '0 a 6 años' },
];
export const kidsOf = (companions = []) => ({
  chicos: (companions || []).filter((c) => c && c.edad === 'chico').length,
});
// Cuántas personas extra no pagan en una habitación: { menores, adicionales, total }
export function bonusOf(guests, kids) {
  const extra = Math.max(0, (Number(guests) || 1) - BASE_GUESTS);
  const chicos = Math.min(extra, Number(kids?.chicos) || 0); // los menores ocupan primero los lugares extra
  const menores = Math.min(chicos, MAX_SIN_CARGO);
  const adicionales = Math.min(extra - chicos >= 2 ? 1 : 0, MAX_SIN_CARGO - menores);
  return { menores, adicionales, total: menores + adicionales };
}
// "1 menor y 1 adicional sin cargo" ('' si no hay ninguno)
export function sinCargoText({ menores = 0, adicionales = 0 } = {}) {
  const t = [];
  if (menores) t.push(menores === 1 ? '1 menor' : `${menores} menores`);
  if (adicionales) t.push(adicionales === 1 ? '1 adicional' : `${adicionales} adicionales`);
  return t.length ? `${t.join(' y ')} sin cargo` : '';
}
// Reparte los menores entre varias habitaciones ([{ guests }]), dejando al menos un adulto en cada una:
// de la forma que deja más personas sin cargo; si da igual, completa primero las primeras habitaciones.
export function spreadKids(rooms = [], kids) {
  const ch = Math.max(0, Number(kids?.chicos) || 0);
  const maxOf = (r) => Math.max(0, (Number(r.guests) || 1) - 1);
  const room = rooms.map(maxOf);
  // best(i, k): mejor reparto de k menores desde la habitación i → { bonus, list }
  const memo = {};
  const best = (i, k) => {
    if (i === rooms.length) return { bonus: 0, list: [] };
    const key = `${i}|${k}`;
    if (memo[key]) return memo[key];
    const after = room.slice(i + 1).reduce((s, v) => s + v, 0);
    let top = null;
    for (let x = Math.min(k, room[i]); x >= Math.max(0, k - after); x--) {
      const rest = best(i + 1, k - x);
      const bonus = bonusOf(rooms[i].guests, { chicos: x }).total + rest.bonus;
      if (!top || bonus > top.bonus) top = { bonus, list: [x, ...rest.list] };
    }
    return (memo[key] = top);
  };
  const total = Math.min(ch, room.reduce((s, v) => s + v, 0));
  return best(0, total).list.map((chicos) => ({ chicos }));
}
// Acompañantes en blanco con la edad marcada (adultos primero, después los menores)
export function companionsWithKids(guests, kids) {
  const n = Math.max(0, (Number(guests) || 1) - 1);
  const ch = Math.min(Number(kids?.chicos) || 0, n);
  return Array.from({ length: n }, (_, i) => (i >= n - ch ? { name: '', phone: '', edad: 'chico' } : { name: '', phone: '' }));
}

export const roomTypeOf = (roomId) => ROOM_TYPES.find((t) => t.rooms.includes(roomId)) || null;

// Fin de semana = noches de jueves, viernes, sábado y domingo. Entre semana = lunes a miércoles.
// (getDay(): 0 domingo … 6 sábado). Lo usan también Finanzas y el cotizador.
export const isFindeDow = (d) => d === 0 || d >= 4;

// La Normal es la que no tiene fechas
export const isNormal = (p) => !p.desde && !p.hasta;

// Días sueltos (28 dic 2026): `fechas` = ['2027-02-03', '2027-02-04', '2027-02-10'], en orden.
// desde/hasta son la primera y la última, pero el período rige SOLO en esas noches, no en las del medio.
// Sin `fechas` (lo de siempre) rige todas las noches de desde a hasta.
export const looseDays = (p) => (Array.isArray(p?.fechas) && p.fechas.length ? p.fechas : null);

// ¿El período incluye esa noche? Usar siempre esto: nunca comparar desde/hasta a mano.
export function coversNight(p, dateStr) {
  if (isNormal(p) || !p.desde || !p.hasta) return false;
  const l = looseDays(p);
  return l ? l.includes(dateStr) : p.desde <= dateStr && dateStr <= p.hasta;
}

// Cantidad de noches de un período con fechas (desde y hasta incluidas)
export const periodNights = (p) => (isNormal(p) ? Infinity : looseDays(p)?.length || diffDays(p.desde, p.hasta) + 1);

// Todas las noches entre dos fechas, incluidas
export function daysBetween(a, b) {
  const out = [];
  for (let d = parseD(a); fmt(d) <= b; d = addDays(d, 1)) out.push(fmt(d));
  return out;
}

// Agrupa días en tramos seguidos: [['2027-02-03','2027-02-04'], ['2027-02-10','2027-02-10']]
export function runsOf(days = []) {
  const out = [];
  [...days].sort().forEach((d) => {
    const last = out[out.length - 1];
    if (last && fmt(addDays(parseD(last[1]), 1)) === d) last[1] = d;
    else out.push([d, d]);
  });
  return out;
}

// Días tocados → lo que se guarda. Si son todos seguidos es un período común (sin `fechas`).
export function datesToRow(days = []) {
  const l = [...new Set(days)].sort();
  if (!l.length) return { desde: '', hasta: '', fechas: null };
  return { desde: l[0], hasta: l[l.length - 1], fechas: runsOf(l).length > 1 ? l : null };
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
// "3, 4 y 10 de febrero" · "3 al 6 y 10 de febrero" · "27 de febrero y 3 de marzo" (con año si no es el de `year`)
export function daysText(days = [], year = new Date().getFullYear()) {
  const byMonth = [];
  // Cada tramo se corta al cambiar de mes; de 3 días o más va como "3 al 6"
  [...days].sort().forEach((d) => {
    const m = d.slice(0, 7);
    const g = byMonth[byMonth.length - 1];
    if (g && g.m === m) g.days.push(d);
    else byMonth.push({ m, days: [d] });
  });
  const y = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} y ${a[a.length - 1]}`);
  const n = (d) => Number(d.slice(8));
  const parts = byMonth.map((g, i) => {
    const t = runsOf(g.days).flatMap(([a, b]) => (n(b) - n(a) >= 2 ? [`${n(a)} al ${n(b)}`] : a === b ? [`${n(a)}`] : [`${n(a)}`, `${n(b)}`]));
    const yr = Number(g.m.slice(0, 4));
    const next = byMonth[i + 1];
    // El año va una sola vez, en el último mes de ese año
    const conAnio = byMonth.some((x) => Number(x.m.slice(0, 4)) !== year) && (!next || next.m.slice(0, 4) !== g.m.slice(0, 4));
    return `${y(t)} de ${MESES[Number(g.m.slice(5)) - 1]}${conAnio ? ` de ${yr}` : ''}`;
  });
  return parts.length > 2 ? parts.join(' · ') : parts.join(' y ');
}

// Período que rige una noche ('YYYY-MM-DD'): el más corto de los que la incluyen;
// si empatan, el creado más recientemente. Sin ninguno, la Normal.
export function periodFor(dateStr, periods = []) {
  const cands = periods.filter((p) => coversNight(p, dateStr));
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
    (p) => p.id !== period.id && !isNormal(p) && p.desde <= period.hasta && period.desde <= p.hasta && sharedNights(p, period).length > 0
  );
}

// Noches que comparten dos períodos con fechas
export function sharedNights(a, b) {
  const from = a.desde > b.desde ? a.desde : b.desde;
  const to = a.hasta < b.hasta ? a.hasta : b.hasta;
  if (from > to) return [];
  return daysBetween(from, to).filter((d) => coversNight(a, d) && coversNight(b, d));
}

// ── COTIZADOR ─────────────────────────────────────────────────────────────────
// Calcula una estadía noche por noche con el tarifario.
// Devuelve null si falta algo para cotizar (fechas, tipo o tarifario sin cargar),
// { missing: true } si alguna noche no tiene precio para ese tipo, o:
//   lines: noches agrupadas por precio y período ({ count, price, periodName, dayLabel })
//   base: suma de las noches · avg: promedio por noche (con centavos si no da redondo)
//   extraAvg: adicional por persona por noche (promedio) · extraGuests: personas extra
//   extraTotal · total · varied: true si las noches tienen precios distintos
// kids (opcional): { chicos } en esa habitación → bonusGuests = personas extra que no pagan
// (bonus: cuántas son menores y cuántas adicionales de 7 o más)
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
  const bonus = type.extra ? bonusOf(guests, kids) : { menores: 0, adicionales: 0, total: 0 };
  const bonusGuests = bonus.total;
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
    bonus,
    bonusGuests,
    paidGuests,
    extraTotal: extraSum * paidGuests,
    total: base + extraSum * paidGuests,
    varied: new Set(nightsArr.map((x) => x.price)).size > 1,
  };
}

// Cotiza una habitación (P1…P7) por su tipo
export const quoteRoom = (roomId, checkIn, checkOut, guests, periods, kids = null) => {
  const t = roomTypeOf(roomId);
  return t ? quoteStay(checkIn, checkOut, t.id, guests, periods, kids) : null;
};

const near = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.01;

// ¿La tarifa y los adicionales cargados son los del tarifario?
// (tantos bonificados como diga la regla de menores y adicionales; los demás con el adicional del tarifario;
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
// las últimas `bonusGuests` quedan bonificadas (regla de menores y adicionales)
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

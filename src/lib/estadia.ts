/* eslint-disable */
// @ts-nocheck
import { ROOMS } from './constants';
import { nextDay, dayNum, mes } from './availability';
import { diffDays } from './dates';

// ── ESTADÍA CON CAMBIO DE HABITACIÓN ──────────────────────────────────────────
// Un mismo huésped que duerme unas noches en una habitación y otras en otra. Por dentro es una
// reserva por tramo (así calendario, empalmes, ocupación y Finanzas no cambian), unidas por
// estadiaId (supabase/estadia.sql). No es un grupo: son las mismas personas, una habitación tras otra.

// El día del cambio (Gian, 1 ene 2027): dejan la habitación a las 11 y entran a la otra a las 2 pm,
// o antes si está lista; mientras tanto se les guarda el equipaje.

// Tramos de la estadía de una reserva, en orden de fechas (sin eliminadas)
export function estadiaOf(all, r) {
  if (!r || !r.estadiaId) return [];
  return all
    .filter((x) => x.estadiaId === r.estadiaId && !x.deleted && x.status !== 'eliminada')
    .sort((a, b) => String(a.checkIn).localeCompare(String(b.checkIn)));
}

// "P2 → P5 → P2"
export const rutaText = (tramos) => tramos.map((t) => t.room).join(' → ');

// "5 al 12 de ene" · "30 de dic al 2 de ene" (corto, para las pastillas del panel)
export const tramoFechas = (a, b) => {
  const d = (s) => Number(String(s).slice(8, 10));
  return mes(a) === mes(b) ? `${d(a)} al ${d(b)} de ${mes(b)}` : `${d(a)} de ${mes(a)} al ${d(b)} de ${mes(b)}`;
};

// Para el huésped (WhatsApp): el recorrido, un renglón por tramo y sin números de habitación, que no conoce.
// El monto va con sus noches ("8 noches, $8,420 en total") para que nadie lo lea como precio por noche.
// La que ya usó no se vuelve a describir (Gian, 2 ene 2027):
//   "• Del lun 18 al mar 19 de ene: vuelta a la misma habitación de cama queen. 1 noche, $990"
const camaCorta = (desc) => String(desc).split(' + ')[0];
export const esVuelta = (items, i) => items.slice(0, i).some((x) => x.room === items[i].room);
export const tramoHuesped = (items, i) => {
  const { from, to, desc } = items[i];
  const fechas = mes(from) === mes(to) ? `Del ${dayNum(from)} al ${dayNum(to)} de ${mes(to)}` : `Del ${dayNum(from)} de ${mes(from)} al ${dayNum(to)} de ${mes(to)}`;
  const que = !i
    ? `habitación con ${desc}`
    : esVuelta(items, i)
    ? `vuelta a la misma habitación de ${camaCorta(desc)}`
    : desc === items[i - 1].desc
    ? 'cambio a otra habitación igual'
    : `cambio a habitación con ${desc}`;
  return `${fechas}: ${que}`;
};
// ¿Hay noches con distinta tarifa? (entre semana / fin de semana, promos): el mensaje lo aclara
const porNoche = (it) => (Number(it.total) || 0) / diffDays(it.from, it.to);
export const tarifaVaria = (items) =>
  items.some((it, i) => (it.q && it.q.varied) || items.slice(0, i).some((x) => x.room === it.room && x.guests === it.guests && Math.abs(porNoche(x) - porNoche(it)) > 0.5));
export const cambioHuesped = (cambios, guests) =>
  `${cambios > 1 ? 'Los días de cambio' : 'El día del cambio'}, salida 11 am y entrada 2 pm; ${guests === 1 ? 'te' : 'les'} guardamos el equipaje.`;

// ── HUECOS: noches en que la habitación elegida está ocupada ──────────────────
// Devuelve los huecos en orden, cada uno con las habitaciones libres TODAS esas noches:
//   [{ key, nights, from, to, options: ['P4', 'P5'] }]
// Si ninguna cubre el hueco entero, lo parte en pedazos (la que más noches cubre manda).
// options vacío = esa noche no queda ninguna con lugar para ellos.
// usada(room, night): la está usando otra parte de la misma cotización.
export function huecosDe(av, roomId, guests, usada = () => false, rooms = ROOMS) {
  const busy = new Set(av.busy[roomId] || []);
  const sirve = (r, d) => r.id !== roomId && r.maxGuests >= guests && !(av.busy[r.id] || []).includes(d) && !usada(r.id, d);
  const out = [];
  let i = 0;
  while (i < av.nights.length) {
    if (!busy.has(av.nights[i])) {
      i++;
      continue;
    }
    let fin = i;
    while (fin < av.nights.length && busy.has(av.nights[fin])) fin++;
    // hasta dónde llega cada una desde esta noche
    const largo = (r) => {
      let k = i;
      while (k < fin && sirve(r, av.nights[k])) k++;
      return k - i;
    };
    const max = Math.max(0, ...rooms.map(largo));
    const n = max || 1;
    const nights = av.nights.slice(i, i + n);
    out.push({
      key: nights[0],
      nights,
      from: nights[0],
      to: nextDay(nights[n - 1]),
      options: max ? rooms.filter((r) => largo(r) >= max).map((r) => r.id) : [],
    });
    i += n;
  }
  return out;
}

// Arma los tramos de la habitación con lo que se eligió en cada hueco ({ [key]: room }).
// Noches seguidas en la misma habitación van juntas. Los huecos sin elegir no salen.
export function tramosDe(av, roomId, huecos, elegidas) {
  const out = [];
  av.nights.forEach((d) => {
    const h = huecos.find((x) => x.nights.includes(d));
    const room = h ? (h.options.includes(elegidas[h.key]) ? elegidas[h.key] : null) : roomId;
    const last = out[out.length - 1];
    if (!room) return;
    if (last && last.room === room && last.checkOut === d) {
      last.checkOut = nextDay(d);
      last.nights.push(d);
    } else out.push({ room, checkIn: d, checkOut: nextDay(d), nights: [d] });
  });
  return out;
}

// Un pago de la estadía cubre los tramos en orden: primero las noches que pasan antes.
// Así, el día que se mudan, lo que ya durmieron figura pagado. Lo que sobre va al último.
export function pagoEnOrden(monto, totales) {
  let rest = Math.max(0, Number(monto) || 0);
  const parts = totales.map((t) => {
    const x = Math.min(rest, Number(t) || 0);
    rest = Math.round((rest - x) * 100) / 100;
    return Math.round(x * 100) / 100;
  });
  if (parts.length) parts[parts.length - 1] = Math.round((parts[parts.length - 1] + rest) * 100) / 100;
  return parts;
}

// ── EL DÍA DEL CAMBIO (Gian, 2 ene 2027): dos pasos, porque la otra habitación puede no estar lista ──
// 1. Dejó la habitación → ese tramo queda finalizado · 2. Ya entró a la otra → ese tramo queda hospedado.
// "Esperando" no se guarda: es el tramo viejo finalizado y el nuevo todavía por llegar.
const vivo = (r) => r && !r.deleted && r.status !== 'cancelada' && r.status !== 'eliminada';
// De dónde viene / a dónde se cambia una reserva (el tramo pegado en fechas), o null
export const vieneDe = (all, r) => (r && r.estadiaId ? all.find((x) => vivo(x) && x.id !== r.id && x.estadiaId === r.estadiaId && x.checkOut === r.checkIn) : null) || null;
export const vaA = (all, r) => (r && r.estadiaId ? all.find((x) => vivo(x) && x.id !== r.id && x.estadiaId === r.estadiaId && x.checkIn === r.checkOut) : null) || null;
// 'dejar' (hoy se muda) · 'espera' (ya dejó la vieja) · 'hecho' · 'manana' · null
export function pasoDe(de, a, hoy) {
  if (!de || !a) return null;
  if (a.checkIn === nextDay(hoy)) return de.status === 'hospedado' || de.status === 'por_llegar' ? 'manana' : null;
  if (a.checkIn > hoy || a.checkOut <= hoy) return null;
  if (a.status === 'hospedado') return a.checkIn === hoy ? 'hecho' : null;
  if (a.status !== 'por_llegar') return null;
  return de.status === 'hospedado' ? 'dejar' : de.status === 'finalizada' ? 'espera' : null;
}
// Todos los cambios de hoy (o que quedaron sin terminar) y de mañana: [{ de, a, paso }]
export const cambiosDe = (all, hoy) =>
  all.filter((r) => vivo(r) && r.estadiaId).map((a) => ({ a, de: vieneDe(all, a) })).map((c) => ({ ...c, paso: pasoDe(c.de, c.a, hoy) })).filter((c) => c.paso);

/* eslint-disable */
// @ts-nocheck
import { fmt, addDays, parseD } from './dates';
import { ROOMS } from './constants';

// ── HABITACIONES CERRADAS (supabase/habitaciones_cerradas.sql) ────────────────
// La lista vive acá para que TODA la disponibilidad la tenga en cuenta sin pasarla por cada pantalla:
// findConflicts (reservations.ts) suma los cierres, así el formulario, Cotizar, arrastrar, sumar habitación
// y "Contame la reserva" no ofrecen una habitación cerrada.
// Sin Supabase ni React a propósito: voice.ts la usa y también corre en el servidor (api/_voz.mjs).
// Cargar y guardar: src/lib/cierresDb.ts.
//
// Fila: { id, habitacion, desde, hasta, motivo, cerrada_por }
//   desde = primera noche cerrada · hasta = día en que se reabre (esa noche ya se vende) · null = hasta nuevo aviso
let lista = [];
const oyentes = new Set();
export const getCierres = () => lista;
export const setCierres = (rows) => {
  const next = Array.isArray(rows) ? rows : [];
  if (JSON.stringify(next) === JSON.stringify(lista)) return;
  lista = next;
  oyentes.forEach((fn) => fn());
};
export const onCierres = (fn) => {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
};

export const SIN_FIN = '2999-12-31';
export const finDe = (c) => c.hasta || SIN_FIN;
export const MOTIVOS = ['Mantenimiento', 'Uso propio', 'Pintura', 'Limpieza profunda'];

// Cierres que tocan las noches [ci, co)
export const cierresEntre = (room, ci, co) => lista.filter((c) => c.habitacion === room && c.desde < co && finDe(c) > ci);
// ¿Cerrada la noche `d`? Devuelve el cierre o undefined
export const cerradaEn = (room, d) => lista.find((c) => c.habitacion === room && c.desde <= d && finDe(c) > d);

// Con forma de reserva, para los avisos de conflicto (cerrada: true lo distingue)
export const cierreComoConflicto = (c) => ({
  id: `cierre-${c.id}`,
  cerrada: true,
  propertyId: 'hostel',
  room: c.habitacion,
  guestName: c.motivo ? `Cerrada · ${c.motivo}` : 'Cerrada',
  checkIn: c.desde,
  checkOut: finDe(c),
  abierta: !c.hasta,
});

// Noches cerradas entre `from` y `to` (las dos incluidas): no se podían vender, así que no cuentan en la
// ocupación ni en el RevPAR (decisión de Gian, 17 dic 2026). Si esa noche igual hubo una reserva, sí cuenta.
// También las noches anteriores al estreno de una habitación (`desde` en ROOMS): van con `antes: true`.
export function nochesCerradas(reservations, from, to) {
  const out = [];
  const ocupada = (room, d) =>
    reservations.some((r) => r.room === room && r.status !== 'cancelada' && r.deleted !== true && r.checkIn <= d && r.checkOut > d);
  const estreno = (room) => ROOMS.find((r) => r.id === room)?.desde || '';
  lista.forEach((c) => {
    let d = [c.desde, from, estreno(c.habitacion)].sort().pop();
    while (d <= to && d < finDe(c)) {
      if (!ocupada(c.habitacion, d)) out.push({ date: d, room: c.habitacion });
      d = fmt(addDays(parseD(d), 1));
    }
  });
  ROOMS.forEach((r) => {
    if (!r.desde) return;
    for (let d = from; d <= to && d < r.desde; d = fmt(addDays(parseD(d), 1))) {
      if (!ocupada(r.id, d)) out.push({ date: d, room: r.id, antes: true });
    }
  });
  return out;
}

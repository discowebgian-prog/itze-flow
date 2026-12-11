/* eslint-disable */
// @ts-nocheck
// ── BOOKING COBRA (desde dic 2026) ────────────────────────────────────────────
// Booking le cobra al huésped y le transfiere al hostel el TOTAL (bruto) el jueves
// siguiente al día de salida; la comisión se le paga aparte, por transferencia.
// Ya no hay tarjeta virtual (VCC): las reservas nuevas de Booking se guardan pagadas
// al 100% con forma de pago 'booking'. Las ya cargadas antes del cambio se revisan a
// mano con el tilde "Cobrado por Booking" (lista "Booking por revisar" de Inicio).
// Las viejas con 'vcc' quedan como estaban (las cobró el hostel con la tarjeta).
import { parseD, fmt, addDays } from './dates';

export const BOOKING_PAGO = 'booking';

// Lo cobra Booking (y lo transfiere): solo las marcadas con la forma de pago nueva
export const cobraBooking = (r) => r && r.source === 'Booking' && r.paymentMethod === BOOKING_PAGO;

// Jueves siguiente al día de salida (si sale un jueves, el de la semana que viene)
export function bookingPayout(checkOut) {
  if (!checkOut) return null;
  const d = parseD(checkOut);
  const dias = ((4 - d.getDay() + 7) % 7) || 7;
  return fmt(addDays(d, dias));
}

// "jue 17 de dic"
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const payoutText = (ymd) => {
  if (!ymd) return '';
  const d = parseD(ymd);
  return `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
};

// Cargadas antes del cambio, de hoy en adelante, sin el OK de "Cobrado por Booking"
export function porRevisarBooking(reservations, hoy) {
  return (reservations || [])
    .filter(
      (r) =>
        r.source === 'Booking' &&
        r.status !== 'cancelada' &&
        r.checkOut >= hoy &&
        r.paymentMethod !== BOOKING_PAGO &&
        r.paymentMethod !== 'vcc' &&
        Number(r.paid) < Number(r.totalAmount)
    )
    .sort((a, b) => a.checkIn.localeCompare(b.checkIn));
}

// Próximas transferencias de Booking (desde hoy), agrupadas por jueves
export function proximasTransferencias(reservations, hoy, cuantas = 3) {
  const porJueves = {};
  (reservations || []).forEach((r) => {
    if (r.status === 'cancelada' || !cobraBooking(r)) return;
    const j = bookingPayout(r.checkOut);
    if (!j || j < hoy) return;
    (porJueves[j] = porJueves[j] || { fecha: j, total: 0, reservas: [] });
    porJueves[j].total += Number(r.totalAmount) || 0;
    porJueves[j].reservas.push(r);
  });
  return Object.values(porJueves)
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .slice(0, cuantas);
}

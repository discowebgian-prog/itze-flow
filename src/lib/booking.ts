/* eslint-disable */
// @ts-nocheck
// ── BOOKING COBRA (desde dic 2026) ────────────────────────────────────────────
// Booking le cobra al huésped y le transfiere al hostel el TOTAL (bruto) el jueves
// siguiente al día de salida; la comisión se le paga aparte, por transferencia.
// Ya no hay tarjeta virtual (VCC): las reservas nuevas de Booking se guardan pagadas
// al 100% con forma de pago 'booking'. Las ya cargadas antes del cambio se revisan a
// mano con el tilde "Cobrado por Booking" (lista "Booking por revisar" de Inicio).
// Las viejas con 'vcc' quedan como estaban (las cobró el hostel con la tarjeta).
import { calcStayTotal } from './reservations';
import { parseD, fmt, addDays } from './dates';

export const BOOKING_PAGO = 'booking';

// Lo cobra Booking (y lo transfiere): solo las marcadas con la forma de pago nueva
export const cobraBooking = (r) => r && r.source === 'Booking' && r.paymentMethod === BOOKING_PAGO;

// Si se fue antes, Booking sigue contando con la salida que tenía la reserva
export const salidaBooking = (r) => (r.salidaAntes && r.salidaAntes.original) || r.checkOut;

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
    const j = bookingPayout(salidaBooking(r));
    if (!j || j < hoy) return;
    (porJueves[j] = porJueves[j] || { fecha: j, total: 0, reservas: [] });
    porJueves[j].total += Number(r.totalAmount) || 0;
    porJueves[j].reservas.push(r);
  });
  return Object.values(porJueves)
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .slice(0, cuantas);
}

// ── EN BOOKING FIGURA OTRO MONTO ──────────────────────────────────────────────
// Devuelve el pricing que da exactamente `monto` (total de la estadía, sin impuestos).
// 1. Si la diferencia es de adicionales con o sin cargo, solo cambia cuáles están bonificados.
// 2. Si no, se ajusta la tarifa por noche (el descuento ya queda dentro del monto).
export function pricingConMonto(pricing, nights, lateCost, monto) {
  const total = Math.round(Number(monto) || 0);
  if (!pricing || nights <= 0 || total <= 0) return pricing;
  const da = (p) => calcStayTotal(p, nights, lateCost) === total;
  if (da(pricing)) return pricing;
  const ads = pricing.additionals || [];
  const precio = Math.max(0, ...ads.map((a) => Number(a.ratePerNight) || 0));
  if (precio > 0) {
    for (let pagan = 0; pagan <= ads.length; pagan++) {
      const p = { ...pricing, additionals: ads.map((a, i) => ({ ...a, ratePerNight: precio, bonificada: i >= pagan })) };
      if (da(p)) return p;
    }
  }
  const sinDesc = { ...pricing, discountType: 'ninguno', discountValue: '', discountReason: '' };
  const conTarifa = (p) => {
    const fijo = calcStayTotal({ ...p, ratePerNight: 0 }, nights, lateCost); // adicionales + late check-out
    return { ...p, ratePerNight: Math.round(((total - fijo) / nights) * 100) / 100 };
  };
  const conAds = conTarifa(sinDesc);
  // Un monto menor que los adicionales: van sin cargo
  return conAds.ratePerNight > 0 ? conAds : conTarifa({ ...sinDesc, additionals: ads.map((a) => ({ ...a, bonificada: true })) });
}

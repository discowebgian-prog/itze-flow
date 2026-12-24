/* eslint-disable */
// @ts-nocheck
// ── SE VAN ANTES (supabase/salida_antes.sql) ──────────────────────────────────
// El huésped se va antes de su fecha: la salida pasa a ser ese día, se hace el check-out y la habitación queda libre.
// Si llegó y se fue el mismo día, la reserva queda con entrada = salida (0 noches): no ocupa la noche ni choca con nadie,
// pero la plata cobrada sigue contando. salidaAntes = { original, en, por, devuelto, perdonado }, null si fue normal
// y undefined si la base todavía no tiene la columna (ahí el botón no aparece).
import { fmt, parseD } from './dates';
import { nowMerida } from './voice';

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const diaMes = (s) => { const d = parseD(s); return `${d.getDate()} de ${MES[d.getMonth()]}`; };

// También si ya le hicieron el check-out común: sin esto la habitación sigue figurando ocupada hasta su fecha
export const puedeIrseAntes = (r) => {
  const hoy = fmt(nowMerida());
  return !!r && r.salidaAntes !== undefined && (r.status === 'hospedado' || (r.status === 'finalizada' && !r.salidaAntes)) && r.checkIn <= hoy && r.checkOut > hoy;
};
export const mismoDia = (r) => !!r && !!r.salidaAntes && r.checkIn === r.checkOut;

const viva = (r) => r && !r.deleted && r.status !== 'cancelada' && r.status !== 'eliminada';
const orden = (a, b) => String(a.salidaAntes.en || '').localeCompare(String(b.salidaAntes.en || ''));

// Quiénes dejaron antes de tiempo esa habitación ese día
export const salieronAntes = (all, room, dia) =>
  (all || []).filter((r) => viva(r) && r.salidaAntes && r.room === room && r.checkOut === dia).sort(orden);

// Los que estuvieron antes en la misma habitación el día en que entra r (se fueron antes de tiempo ese mismo día)
export const antesQue = (all, r) =>
  !r || !r.room || !r.checkIn ? [] : salieronAntes(all, r.room, r.checkIn).filter((x) =>
    x.id !== r.id && x.propertyId === r.propertyId && (!mismoDia(r) || String(x.salidaAntes.en) < String(r.salidaAntes.en)));

// "Hoy mismo llegó y se fue Ana López" · "Este mismo día, 24 de dic, salió Ana López (tenía hasta el 27 de dic)"
export function textoMismoDia(x) {
  const quien = x.guestName || 'otro huésped';
  const cuando = x.checkOut === fmt(nowMerida()) ? 'Hoy mismo' : `Este mismo día, ${diaMes(x.checkOut)},`;
  return mismoDia(x) ? `${cuando} llegó y se fue ${quien}` : `${cuando} salió ${quien} (tenía hasta el ${diaMes(x.salidaAntes.original)})`;
}

/* eslint-disable */
// @ts-nocheck
// Movimientos de Mary (paso 9, parte 4): lo que el equipo hace con reservas, para que los dueños lo marquen "Visto".
// Base: tabla equipo_movimientos (supabase/equipo_reservas_mary.sql; solo dueños, tiempo real). La llena la base sola.
// Se muestran: los que faltan ver (aunque sean de días anteriores) y los vistos de hoy (se renueva día a día, como Limpieza).
import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from './supabase';
import { PROP, hoyStr, prevOf } from './equipo';
import { notifyError } from './voice';

const PAGO = { efectivo: 'efectivo', transferencia: 'transferencia', debito: 'débito', credito: 'crédito', vcc: 'tarjeta virtual', booking: 'Booking', otro: 'otro medio' };
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const diaCorto = (d) => { const [, m, dd] = String(d).slice(0, 10).split('-').map(Number); return `${dd} ${MESES[m - 1]}`; };
const plata = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-MX');
const ymd = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Merida' });
// "3:20 pm"
const hora = (iso) => { const [h, m] = new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Merida' }).split(':').map(Number); return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); };

// Ícono y colores de cada tipo (los mismos nombres de <Icon>)
export const MOV_TIPO = {
  nueva: { icon: 'plus', col: 'var(--c-2563EB)', bg: 'var(--c-EFF6FF)' },
  edicion: { icon: 'edit', col: 'var(--c-7C3AED)', bg: 'var(--c-F5F3FF)' },
  cancelacion: { icon: 'close', col: 'var(--c-DC2626)', bg: 'var(--c-FEF2F2)' },
  checkin: { icon: 'checkIn', col: 'var(--c-059669)', bg: 'var(--c-ECFDF5)' },
  checkout: { icon: 'checkOut', col: 'var(--c-EA580C)', bg: 'var(--c-FFF7ED)' },
  cobro: { icon: 'money', col: 'var(--c-059669)', bg: 'var(--c-ECFDF5)' },
  cotizacion: { icon: 'calculator', col: 'var(--c-2563EB)', bg: 'var(--c-EFF6FF)' },
  cotizacion_dejada: { icon: 'calculator', col: 'var(--c-EA580C)', bg: 'var(--c-FFF7ED)' },
  cotizacion_sin_lugar: { icon: 'calculator', col: 'var(--c-EA580C)', bg: 'var(--c-FFF7ED)' },
  documento: { icon: 'camera', col: 'var(--c-7C3AED)', bg: 'var(--c-F5F3FF)' },
  nota: { icon: 'chat', col: 'var(--c-EA580C)', bg: 'var(--c-FFF7ED)' },
};

// Lo mismo que dice el aviso al celular (api/push.js, equipoMensaje), más el check-out
export function movTexto(m) {
  const por = m.por_nombre || 'Mary';
  const quien = (m.huesped || 'Sin nombre') + (m.habitacion ? ` (${m.habitacion})` : '');
  const forma = PAGO[String(m.forma_pago || '').toLowerCase()] || String(m.forma_pago || 'efectivo').toLowerCase();
  const fechas = m.fecha_ingreso && m.fecha_salida ? ` · ${diaCorto(m.fecha_ingreso)} → ${diaCorto(m.fecha_salida)}` : '';
  switch (m.tipo) {
    case 'nueva':
      return { title: `${por} cargó una reserva`, body: quien + fechas + (Number(m.pagado) > 0 ? ` · pagó ${plata(m.pagado)} en ${forma}` : ' · sin pago todavía') };
    case 'cobro': return { title: `${por} cobró ${plata(m.monto)} en ${forma}`, body: quien };
    case 'checkin': if (/^Viene de/.test(m.nota || '')) return { title: `${m.huesped || 'El huésped'} ya está en la ${String(m.habitacion || '').replace(/^P/i, '')}`, body: `Lo registró ${por} · ${m.nota.toLowerCase()}` };
      return { title: `${por} hizo el check-in`, body: quien };
    case 'checkout': if (/^Se cambia/.test(m.nota || '')) return { title: `${m.huesped || 'El huésped'} dejó la ${String(m.habitacion || '').replace(/^P/i, '')}`, body: `Lo registró ${por} · ${m.nota.toLowerCase()}` };
      return { title: `${por} hizo el check-out`, body: quien + (m.nota ? ` · ${m.nota}` : '') };
    case 'nota': return m.nota ? { title: `${por} dejó una nota para el equipo`, body: `${quien}: “${m.nota}”` } : { title: `${por} borró la nota para el equipo`, body: quien };
    case 'cotizacion': return { title: `${por} hizo una cotización`, body: [m.habitacion, m.nota].filter(Boolean).join(' · ') + fechas + ` · ${plata(m.monto)}` };
    case 'cotizacion_dejada': return { title: `${por} dejó una cotización a mitad`, body: (m.nota || '') + fechas };
    case 'cotizacion_sin_lugar': return { title: `${por} cotizó y no había lugar`, body: (m.nota ? m.nota + fechas : fechas.slice(3)) };
    case 'documento': return { title: `${por} está cargando un documento`, body: ((m.habitacion || '') + fechas).replace(/^ · /, '') || 'Claude está leyendo la foto' };
    case 'cancelacion': return { title: `${por} canceló una reserva`, body: quien + fechas };
    default: return { title: `${por} cambió una reserva`, body: quien + fechas };
  }
}

// "hoy 3:20 pm" · "ayer 3:20 pm" · "lun 9 nov · 3:20 pm"
export function cuando(iso) {
  if (!iso) return '';
  const d = ymd(iso), t = hoyStr();
  if (d === t) return 'hoy ' + hora(iso);
  if (d === prevOf(t)) return 'ayer ' + hora(iso);
  const [y, mm, dd] = d.split('-').map(Number);
  return `${DIAS[new Date(y, mm - 1, dd).getDay()]} ${dd} ${MESES[mm - 1]} · ${hora(iso)}`;
}
export const visoTexto = (m) => (m.visto ? `Visto${m.visto_por_nombre ? ' por ' + m.visto_por_nombre : ''}${m.visto_en ? ' · ' + hora(m.visto_en) : ''}` : '');

// Numerito del ícono de la app (dueños) = movimientos sin ver + otros avisos de Mary (notas, insumos,
// habitación lista, tareas, su día) que llegaron desde la última vez que entraron a Equipo.
// El service worker suma 1 con cada aviso ('/__mov' o '/__eq' en la caché); al abrir Flow se pone
// el número exacto de movimientos, y '/__eq' vuelve a 0 al entrar a la pestaña Equipo.
const BADGE_CACHE = 'itze-badge';
async function leerNum(k) {
  try { if (!window.caches) return 0; const r = await (await caches.open(BADGE_CACHE)).match(k); return parseInt(r ? await r.text() : '0', 10) || 0; } catch (_) { return 0; }
}
async function ponerNum(k, n) {
  try { if (window.caches) await (await caches.open(BADGE_CACHE)).put(k, new Response(String(n || 0))); } catch (_) {}
}
export async function setIconBadge(nMov, nEq = null) {
  await ponerNum('/__mov', nMov);
  if (nEq !== null) await ponerNum('/__eq', nEq);
  const n = (nMov || 0) + (nEq !== null ? nEq : await leerNum('/__eq'));
  try {
    if (n > 0) { if (navigator.setAppBadge) await navigator.setAppBadge(n); }
    else if (navigator.clearAppBadge) await navigator.clearAppBadge();
  } catch (_) {}
}

// Trae y escucha los movimientos. activo = solo dueños (el equipo no puede leer la tabla).
// enEquipo = la pestaña Equipo está abierta (ahí se ven los otros avisos de Mary y su cuenta vuelve a 0).
export function useMovimientos(activo, enEquipo = false) {
  const [movs, setMovs] = useState([]);
  const [cargado, setCargado] = useState(false); // el número del ícono se toca recién con datos reales
  const tRef = useRef(null);
  const load = useCallback(async () => {
    if (!activo) return;
    const desde = hoyStr() + 'T00:00:00-06:00'; // inicio de hoy en Progreso
    const { data, error } = await supabase
      .from('equipo_movimientos')
      .select('*')
      .eq('propiedad', PROP)
      .or(`visto.eq.false,visto_en.gte.${desde}`)
      .order('creado_en', { ascending: false })
      .limit(200);
    if (!error) { setMovs(data || []); setCargado(true); }
  }, [activo]);
  const refresh = useCallback(() => { clearTimeout(tRef.current); tRef.current = setTimeout(load, 150); }, [load]);

  useEffect(() => {
    if (!activo) { setMovs([]); setCargado(false); return; }
    load();
    const ch = supabase.channel('equipo-movimientos')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'equipo_movimientos' }, refresh)
      .subscribe();
    const vis = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', vis);
    // Cada 5 minutos: por si se cortó el tiempo real y para que los vistos de ayer se limpien solos
    const iv = setInterval(() => { if (!document.hidden) refresh(); }, 300000);
    return () => { supabase.removeChannel(ch); document.removeEventListener('visibilitychange', vis); clearInterval(iv); clearTimeout(tRef.current); };
  }, [activo, load, refresh]);

  // Otros avisos de Mary sin ver (los cuenta el service worker; ver arriba)
  const [eq, setEq] = useState(0);
  useEffect(() => {
    if (!activo) { setEq(0); return; }
    const leer = () => { if (!document.hidden) leerNum('/__eq').then(setEq); };
    leer();
    const sw = navigator.serviceWorker;
    const msg = (e) => { if (e.data && e.data.tipo === 'badge') leer(); };
    if (sw) sw.addEventListener('message', msg);
    document.addEventListener('visibilitychange', leer);
    return () => { if (sw) sw.removeEventListener('message', msg); document.removeEventListener('visibilitychange', leer); };
  }, [activo]);
  const eqVisto = activo && enEquipo;
  useEffect(() => { if (eqVisto && eq > 0) setEq(0); }, [eqVisto, eq]);

  const pendientes = movs.filter((m) => !m.visto);
  useEffect(() => { if (activo && cargado) setIconBadge(pendientes.length, eqVisto ? 0 : eq); }, [activo, cargado, pendientes.length, eq, eqVisto]);

  // Marcar como visto (uno o varios). Se ve al instante; si falla, vuelve atrás y avisa.
  const marcarVisto = useCallback(async (ids, quien) => {
    if (!ids.length) return;
    const cambio = { visto: true, visto_en: new Date().toISOString(), visto_por_nombre: quien || 'Dueños' };
    setMovs((prev) => prev.map((m) => (ids.includes(m.id) ? { ...m, ...cambio } : m)));
    const { error } = await supabase.from('equipo_movimientos').update(cambio).in('id', ids);
    if (error) { notifyError(error, 'marcar como visto'); load(); }
  }, [load]);

  return { movs, pendientes, marcarVisto, otros: eqVisto ? 0 : eq };
}

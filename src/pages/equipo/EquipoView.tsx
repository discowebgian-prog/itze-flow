/* eslint-disable */
// @ts-nocheck
// Sección Equipo (ex Itzé Limpieza) dentro de Flow. Paso 5 del plan de estilo y fusión.
// - Mary (rol equipo con permiso "limpieza") la ve a pantalla completa, exactamente como hoy en Limpieza, en naranja.
// - Los dueños la ven como pestaña "Equipo" (vista de dueños) y pueden tocar "Ver como Mary".
// Copia la lógica de render() de Limpieza (app.js). Estilos: limpieza-base.css (los de Limpieza dentro de .eq).
// Las habitaciones del día salen de las reservas de Flow (equipo_reservas), sin carga a mano.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { notify, notifyError, nowMerida } from '../../lib/voice';
import {
  PROP, SALIDA, hoyStr, mananaStr, prevOf, hhmm, ampm, money, RST, roomsOfDay, linOn, ordenarHoy, stayDay, priceToday,
  ALLZ, ALLH, ZONE_ROOMS, COMMON, PRIV, SECTORES, sectorOf, DOWS, progLabel, loadEquipo, shrink, WA,
  faltaLimpiar, quedoPorLibre, vuelveEl, extrasDe, roomNum } from '../../lib/equipo';
import { ROOMS } from '../../lib/constants';
import { cerradaEn } from '../../lib/cierres';
import { oneDay } from '../../lib/availability';
import { useCierres } from '../../lib/cierresDb';
import { fmt } from '../../lib/dates';
import { TIPS, careLine, WATER_NUDGE, waterText, HELP } from '../../lib/equipoVoz';
import { I } from './icons';
import { movTexto, cuando, visoTexto } from '../../lib/movimientos';
import { UsoMary } from './UsoMary';
import { useAvisoCotizacion } from '../../lib/avisoCotizacion';
import { pushSupported, pushGranted, pushBlocked, isIOS, isStandalone, enablePush, syncPush } from '../../lib/push';
import Sortable from 'sortablejs';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Modal } from '../../components/ui/Modal';
import { Toast } from '../../components/ui/Toast';
import { Quoter } from '../../components/Quoter';
import { ResForm } from '../../components/reservations/ResForm';
import { ResDrawer } from '../../components/reservations/ResDrawer';
import { ConToque } from '../../components/ui/ConToque';
import { Collapse } from '../../components/ui/Motion';
import { puede } from '../../lib/roles';
import { prepRes, soloContacto } from '../../lib/resDb';
import { extensionDe } from '../../lib/reservations';
import { PERSON_FIELDS } from '../../lib/groups';
import { PROPS } from '../../lib/constants';
import { SAVED } from '../../lib/voice';
import './limpieza-base.css';
import './equipo.css';

const ls = {
  get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
};
const ymdMerida = (iso) => fmt(new Date(new Date(iso).toLocaleString('en-US', { timeZone: 'America/Merida' })));
const vib = (n) => { try { navigator.vibrate && navigator.vibrate(n); } catch (e) {} };

// Consejo del día de "Tu momento" (igual que Limpieza: según las tareas de hoy, sin repetir; si no, día por medio)
function pickTip(t, tareas) {
  try {
    const saved = ls.get('eq-tip-' + t);
    if (saved !== null) return saved === '-' ? '' : TIPS[+saved] ? TIPS[+saved].t : '';
    const txt = tareas.filter((x) => x.tipo === 'hoy' && x.fecha === t).map((x) => x.texto + ' ' + (x.zona || '')).join(' ').toLowerCase();
    const day = Math.floor(Date.now() / 864e5);
    let seen = JSON.parse(ls.get('eq-tips-vistos') || '[]');
    const idx = TIPS.map((x, i) => i);
    let pool = txt ? idx.filter((i) => TIPS[i].k && TIPS[i].k.test(txt) && !seen.includes(i)) : [];
    if (!pool.length) {
      if (day % 2) { ls.set('eq-tip-' + t, '-'); return ''; }
      const base = idx.filter((i) => !TIPS[i].k);
      pool = base.filter((i) => !seen.includes(i));
      if (!pool.length) { seen = seen.filter((i) => TIPS[i] && TIPS[i].k); pool = base; }
    }
    const i = pool[Math.floor(Math.random() * pool.length)];
    seen.push(i); ls.set('eq-tips-vistos', JSON.stringify(seen)); ls.set('eq-tip-' + t, String(i));
    return TIPS[i].t;
  } catch (e) { return ''; }
}

function burst() {
  for (let i = 0; i < 22; i++) {
    const s = document.createElement('span');
    s.className = 'eq-conf'; s.textContent = ['🎉', '✨', '🧼', '⭐', '💛'][i % 5];
    s.style.left = Math.random() * 95 + '%'; s.style.animationDelay = Math.random() * 0.6 + 's';
    document.body.appendChild(s); setTimeout(() => s.remove(), 3200);
  }
}

// Al marcar una habitación, primero se ve el "Lista" en su lugar y recién después se va y sube la que sigue
// (Gian, 25 dic 2026: cambiaba tan rápido que parecía que no se había marcado).
const ESPERA_LISTA = 800, ESPERA_DESMARCAR = 350;
const RUEDA = { duration: 0.45, ease: [0.32, 0.72, 0, 1] };
// Devuelve cuáles ya cuentan como listas para el orden (`asentada`) y cuántas veces se mudó cada una
// (`mudanza`: va en la key, así la fila se cierra en su lugar viejo y se abre en el nuevo).
function useListasSuaves(list, dia, loaded) {
  const reales = list.filter((r) => r.ready_at).map((r) => r.room).sort().join(',');
  const [st, setSt] = useState(null); // { dia, listas, mudanza }
  const ref = useRef(list); ref.current = list;
  useEffect(() => {
    if (!loaded) return undefined;
    if (!st || st.dia !== dia) { setSt({ dia, listas: reales, mudanza: {} }); return undefined; }
    if (st.listas === reales) return undefined;
    const antes = new Set(st.listas.split(',')), ahora = new Set(reales.split(','));
    const marco = [...ahora].some((r) => r && !antes.has(r));
    const tm = setTimeout(() => setSt((s) => {
      const lugar = (set) => ordenarHoy(ref.current, (r) => set.has(r.room)).map((r) => r.room);
      const a = lugar(antes), b = lugar(ahora), mudanza = { ...s.mudanza };
      a.forEach((room, i) => { if (antes.has(room) !== ahora.has(room) && b[i] !== room) mudanza[room] = (mudanza[room] || 0) + 1; });
      return { dia, listas: reales, mudanza };
    }), marco ? ESPERA_LISTA : ESPERA_DESMARCAR);
    return () => clearTimeout(tm);
  }, [reales, dia, loaded, st]);
  const ok = st && st.dia === dia ? st : { listas: reales, mudanza: {} };
  const set = new Set(ok.listas.split(','));
  return { asentada: (r) => set.has(r.room), mudanza: ok.mudanza };
}

export function EquipoView({ user, who = '', standalone = false, onLogout = null, movs = [], onOpenMov = null, onVisto = null, resDuenos = [] }) {
  const isDueno = user?.role === 'dueno';
  const role = isDueno ? 'owner' : 'mary';
  const myName = isDueno ? who || 'Dueños' : user?.name || 'Mary';
  const maryName = isDueno ? 'Mary' : myName;
  const [view, setView] = useState(isDueno ? 'owner' : 'mary');
  const own = isDueno && view === 'owner';
  // Paso 9: Mary cotiza y reserva (los mismos Cotizar y formulario de los dueños, canal Por puerta)
  const canQuote = !isDueno && puede(user, 'cotizar');
  const canBook = !isDueno && puede(user, 'reservar');
  const canCheck = !isDueno && puede(user, 'checkin'); // check-in/out y cobrar el saldo
  const canOpen = canBook || canCheck; // tocar el nombre abre el panel de la reserva
  const [drawerId, setDrawerId] = useState(null);
  const volverA = useRef(null); // fue a cargar el documento desde la reserva: al terminar vuelve a ella
  const [editRes, setEditRes] = useState(null); // reserva a editar (propia: todo; ajena: solo datos del huésped)
  const [quoter, setQuoter] = useState(null); // { initialIn }
  const avisoCot = useAvisoCotizacion(canQuote); // avisa a los dueños lo que cotiza Mary
  const [form, setForm] = useState(null); // { initial, rooms, queue, chain, key }
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 769);
  useEffect(() => {
    const r = () => setIsMobile(window.innerWidth < 769);
    window.addEventListener('resize', r);
    return () => window.removeEventListener('resize', r);
  }, []);

  const [data, setData] = useState({ tareas: [], fotos: {}, dia: null, libres: [], insumos: [], marcas: [], reservas: [], tarifas: [] });
  const [loaded, setLoaded] = useState(false);
  const [loadErr, setLoadErr] = useState('');
  useCierres(); // habitaciones cerradas: si cambian, se redibuja
  const [, setTick] = useState(0);
  const [dial, setDial] = useState(false);
  const [showDay, setShowDay] = useState(false);
  const [libreOpen, setLibreOpen] = useState(false); // hoja para marcar los días libres de Mary
  const [zoom, setZoom] = useState('');
  const [ask, setAsk] = useState(null); // { text, yes, resolve }
  const [sheet, setSheet] = useState(null); // nota: { edit }
  const [sup, setSup] = useState(null); // { fin }
  const [fin, setFin] = useState(null); // 'warn' | 'first' | 'again' | 'sup'
  const lastAll = useRef(false);
  const finStep = useRef('first'); // paso del cierre desde el que se abrió la nota

  // ── carga y tiempo real ─────────────────────────────────────────────────────
  const rt = useRef(null);
  const dragging = useRef(false);
  const rootRef = useRef(null);
  const load = useCallback(async () => {
    if (dragging.current) { clearTimeout(rt.current); rt.current = setTimeout(load, 400); return; }
    try { const d = await loadEquipo({ conReservas: canQuote || canOpen }); if (!dragging.current) { setData(d); setLoaded(true); setLoadErr(''); } }
    catch (e) { setLoadErr(e?.message || 'sin conexión'); }
  }, [canQuote, canBook]);
  const refresh = useCallback(() => { clearTimeout(rt.current); rt.current = setTimeout(load, 80); }, [load]);
  useEffect(() => {
    load();
    const ch = supabase.channel('equipo')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'equipo_tareas' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'equipo_dias' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'equipo_insumos' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'equipo_habitaciones' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tarifas' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'habitaciones_cerradas' }, refresh)
      .subscribe();
    // Las reservas no llegan en tiempo real al equipo (no puede leer la tabla): se vuelven a pedir cada minuto
    const iv = setInterval(() => { setTick((x) => x + 1); if (!document.hidden) refresh(); }, 60000);
    const vis = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', vis);
    return () => { supabase.removeChannel(ch); clearInterval(iv); document.removeEventListener('visibilitychange', vis); };
  }, [load, refresh]);

  // Avisos (paso 7): Mary anota este aparato con su nombre al abrir; al abrir se borra el numerito del ícono
  const [pushOn, setPushOn] = useState(() => pushGranted());
  useEffect(() => {
    if (isDueno) return undefined;
    syncPush(myName);
    const clear = () => {
      try {
        if (navigator.clearAppBadge) navigator.clearAppBadge();
        if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.forEach((n) => n.close())).catch(() => {});
      } catch (e) {}
    };
    clear();
    const vis = () => { if (!document.hidden) clear(); };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [isDueno, myName]);
  async function activarAvisos() {
    if (!pushSupported()) {
      notify(isIOS() && !isStandalone()
        ? 'Para recibir avisos en iPhone: abre Flow en Safari, toca Compartir › "Agregar a pantalla de inicio" y abre la app desde ese ícono. Ahí toca otra vez "Activar avisos".'
        : 'Este navegador no permite avisos.', 'info');
      return;
    }
    if (pushBlocked()) { notify('Los avisos están bloqueados. Actívalos en los ajustes del navegador o de la app para este sitio.', 'info'); return; }
    try {
      const r = await enablePush(myName);
      if (r === 'ok') { setPushOn(true); notify('¡Listo! Avisos activados.'); }
    } catch (e) { notifyError(e, 'activar los avisos'); }
  }

  const t = hoyStr();
  const { tareas, fotos, dia, insumos, marcas, reservas, tarifas } = data;
  const closed = !!dia?.cerrado;
  const started = dia?.empezo_en || null;
  const libres = new Set(data.libres || []);
  const libre = libres.has(t); // hoy Mary no trabaja: limpian los dueños
  const puedeMarcar = own && libre; // ese día los dueños tildan las tareas

  const habsHoy = roomsOfDay(reservas, marcas, t);
  const { asentada, mudanza } = useListasSuaves(habsHoy, t, loaded);
  // Alto de cada habitación: la recién marcada lo mantiene mientras espera, para que la de abajo no pegue un salto
  const altos = useRef({});
  useLayoutEffect(() => {
    rootRef.current?.querySelectorAll('.eq-rw > .it:not(.eq-recien)').forEach((el) => { altos.current[el.dataset.room] = el.offsetHeight; });
  });

  // ── confirmación (en vez de confirm()) ──────────────────────────────────────
  // conToque: en iPhone, el "Sí" da un toque de vibración (check-in y check-out)
  // mas: { lista: [{ icn, t }], pie, no } para repasar una lista antes de confirmar
  const confirmar = (text, yes = 'Sí', conToque = false, mas = {}) => new Promise((resolve) => setAsk({ text, yes, resolve, conToque, ...mas }));
  const fail = (err) => { notifyError(err, 'guardar'); refresh(); };
  const patchLocal = (key, fn) => setData((d) => ({ ...d, [key]: fn(d[key]) }));

  // ── tareas ───────────────────────────────────────────────────────────────────
  const isDone = (x) => (x.tipo === 'rutina' ? x.hecha_fecha === t : !!x.hecha);
  const mine = tareas.filter((x) => x.tipo === 'rutina' || (x.tipo === 'hoy' && (x.fecha === t || (!x.hecha && x.fecha < t))));
  const srt = (a) => a.slice().sort((p, q) => (isDone(p) - isDone(q)) || ((p.orden ?? 1e9) - (q.orden ?? 1e9)) || (p.creada_en < q.creada_en ? -1 : 1));
  const viejas = mine.filter((x) => x.tipo === 'hoy' && x.fecha < t);
  const back = srt(viejas.filter((x) => quedoPorLibre(x.fecha, libres, t))); // de su día libre: no son "pendientes"
  const late = srt(viejas.filter((x) => !quedoPorLibre(x.fecha, libres, t)));
  const hoy = srt(mine.filter((x) => x.tipo === 'hoy' && x.fecha === t));
  const fij = srt(mine.filter((x) => x.tipo === 'rutina'));
  const total = mine.length, done = mine.filter(isDone).length, all = total > 0 && done === total;
  const pendNames = mine.filter((x) => !isDone(x)).map((x) => x.texto);
  // Habitaciones que ya tendrían que estar marcadas. Con late check-out y el huésped todavía adentro, no cuenta.
  const horaYa = String(nowMerida().getHours()).padStart(2, '0') + ':' + String(nowMerida().getMinutes()).padStart(2, '0');
  const pendHabs = habsHoy.filter((r) => !r.ready_at && !(r.sale_id && !r.out_at && r.departure > SALIDA && r.departure > horaYa));
  const pendTareas = [...late, ...back, ...hoy, ...fij].filter((x) => !isDone(x));
  const abrirCierre = () => role === 'mary' && setFin(pendNames.length || pendHabs.length ? 'warn' : 'first');
  const pct = total ? Math.round((done / total) * 100) : 0;

  useEffect(() => {
    if (loaded && all && !lastAll.current) burst();
    lastAll.current = all;
  }, [loaded, all]);

  useEffect(() => {
    if (!own || !rootRef.current) return undefined;
    const list = [...rootRef.current.querySelectorAll('.grp')].map((g) => {
      let before = [];
      return Sortable.create(g, {
        draggable: '.it', animation: 180, forceFallback: true, delay: 350, delayOnTouchOnly: true, touchStartThreshold: 6,
        ghostClass: 'drag-ghost', chosenClass: 'drag-chosen', filter: '.ck, .x, .okb, .ph', preventOnFilter: false,
        onChoose: () => { dragging.current = true; vib(25); before = [...g.querySelectorAll('.it[data-id]')]; },
        onUnchoose: () => setTimeout(() => { dragging.current = false; }, 0),
        onEnd: async () => {
          const ids = [...g.querySelectorAll('.it[data-id]')].map((el) => el.dataset.id);
          before.forEach((el) => g.appendChild(el)); // React vuelve a ordenar con el estado nuevo
          dragging.current = false;
          patchLocal('tareas', (a) => a.map((q) => (ids.includes(q.id) ? { ...q, orden: ids.indexOf(q.id) } : q)));
          const res = await Promise.all(ids.map((id, i) => supabase.from('equipo_tareas').update({ orden: i }).eq('id', id)));
          const err = res.find((r) => r.error); if (err) fail(err.error);
        },
      });
    });
    return () => list.forEach((x) => x.destroy());
  });

  async function tog(x) {
    if (role === 'owner' && x.tipo !== 'mensaje' && !puedeMarcar) return; // los dueños solo tildan tareas en el día libre de Mary
    const patch = x.tipo === 'rutina'
      ? { hecha_fecha: x.hecha_fecha === t ? null : t, hecha_por_nombre: myName }
      : { hecha: !x.hecha, hecha_en: new Date().toISOString(), hecha_por_nombre: myName };
    patchLocal('tareas', (a) => a.map((q) => (q.id === x.id ? { ...q, ...patch } : q)));
    const { error } = await supabase.from('equipo_tareas').update(patch).eq('id', x.id);
    if (error) fail(error);
  }
  async function del(x) {
    if (!(await confirmar('¿Borrar esto?', 'Sí, borrar'))) return;
    const { error } = await supabase.from('equipo_tareas').delete().eq('id', x.id);
    if (error) return fail(error);
    if (x.foto && !tareas.some((q) => q.id !== x.id && q.foto === x.foto)) supabase.storage.from('equipo_fotos').remove([x.foto]);
    refresh();
  }
  async function marcarLibre(d, on) {
    patchLocal('libres', (a) => (on ? [...(a || []), d] : (a || []).filter((q) => q !== d)));
    const { error } = await supabase.rpc('equipo_dia_libre', { p_fecha: d, p_libre: on });
    if (error) return fail(error);
    refresh();
  }
  async function startDay() {
    const now = new Date().toISOString();
    patchLocal('dia', (d) => ({ ...(d || {}), empezo_en: now })); vib(30);
    const { error } = await supabase.from('equipo_dias').upsert({ propiedad: PROP, fecha: t, empezo_en: now });
    if (error) fail(error);
  }
  async function closeDay() {
    const { error } = await supabase.from('equipo_dias').upsert({ propiedad: PROP, fecha: t, cerrado: true, cerrado_en: new Date().toISOString(), cerrado_por_nombre: myName, pendientes: pendNames.length, habs_sin_marcar: pendHabs.map((r) => r.room) });
    if (error) return fail(error);
    setFin(null); setSup(null); setShowDay(false); burst(); refresh();
  }

  // "Salir" no cierra el día: si lo empezó y no lo cerró, se lo recuerda
  async function salir() {
    if (role === 'mary' && loaded && started && !closed && !libre) {
      const r = await confirmar('Todavía no has cerrado tu día', 'Cerrar mi día', false, { pie: 'Toma un momento y nos ayuda a saber cómo quedó todo.', no: 'Salir sin cerrar' });
      if (r === null) return;
      if (r) { abrirCierre(); return; }
    }
    onLogout();
  }

  // ── Reservas de Mary (paso 9) ───────────────────────────────────────────────
  // Guarda como los dueños (prepRes); la base anota quién la cargó y avisa a los dueños.
  async function guardarReserva(input) {
    const lista = Array.isArray(input) ? input : [input];
    const momento = new Date().toLocaleString('es-MX', { timeZone: 'America/Merida', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const filas = lista.map((r) => {
      const p = prepRes({ ...r, source: r.source || 'Directo-Puerta' });
      return { ...p.datosLimpios, fecha_carga: momento, usuario_carga: myName, modificado_por: myName };
    });
    const { error } = await supabase.from('reservas').insert(filas);
    if (error) { notifyError(error, lista.length > 1 && !lista[0].estadiaId ? 'guardar el grupo' : 'guardar la reserva', { keep: true }); return false; }
    notify(lista.length > 1 ? (lista[0].estadiaId ? SAVED.estadia(lista) : SAVED.grupo(lista)) : SAVED.reserva(lista[0]));
    refresh();
    return true;
  }
  function abrirReserva(queue) {
    const [first, ...rest] = queue;
    const ini = { ...first.initial, source: 'Directo-Puerta' };
    if (!ini.status) ini.status = ini.checkIn === t ? 'hospedado' : 'por_llegar';
    setForm({ initial: ini, rooms: first.rooms, queue: rest, chain: queue.length > 1 ? { i: 1, total: queue.length } : null, key: Date.now() });
  }

  // Panel de la reserva: check-in, check-out ("Ya salieron") y cobro, por funciones de la base
  const resById = (id) => (data.allRes || []).find((x) => String(x.id) === String(id));
  // Cuántas personas llegan (toallas, jabones…). Los dueños ya tienen las reservas cargadas en App.
  const personasDe = (id) => (isDueno ? resDuenos.find((x) => String(x.id) === String(id)) : resById(id))?.totalGuests || 0;
  // Lo extra que hay que dejar según cuántos entran ([] = nada especial)
  const extrasHab = (r) => (r.entra_id ? extrasDe(r.room, personasDe(r.entra_id)) : []);
  // Al salir: "Todavía debe $500." si ve los montos, o el aviso sin monto si no los ve ('' = no debe nada)
  const avisoDeuda = (lista) => {
    const debe = lista.reduce((a, r) => a + (r.sinMontos ? 0 : Math.max(0, (Number(r.totalAmount) || 0) - (Number(r.paid) || 0))), 0);
    if (debe > 0) return 'Todavía debe ' + money(debe) + '.';
    return lista.some((r) => r.debe) ? 'Tiene un pago pendiente. Avísale a Gian o a Marce antes de que se vaya.' : '';
  };
  const nombreDe = (lista) => (lista.length > 1 ? lista.length + ' habitaciones' : (lista[0].guestName || 'el huésped') + ' (' + (lista[0].room || '') + ')');
  async function rpcTodas(fn, lista, que) {
    for (const r of lista) {
      const { error } = await supabase.rpc(fn, { p_id: String(r.id) });
      if (error) { notifyError(error, que); refresh(); return false; }
    }
    refresh();
    return true;
  }
  async function hacerCheckIn(x) {
    const lista = Array.isArray(x) ? x : [x];
    setDrawerId(null);
    if (!(await confirmar('¿Ya llegó ' + nombreDe(lista) + '?', 'Sí, hacer check-in', true))) return;
    if (await rpcTodas('equipo_checkin', lista, 'hacer el check-in')) { vib(30); notify('Check-in hecho · ' + nombreDe(lista)); }
  }
  async function hacerCheckOut(x) {
    const lista = Array.isArray(x) ? x : [x];
    setDrawerId(null);
    const aviso = avisoDeuda(lista);
    const txt = aviso ? aviso + ' ¿Hacer el check-out igual?' : '¿Ya salió ' + nombreDe(lista) + '?';
    if (!(await confirmar(txt, 'Sí, hacer check-out', true))) return;
    if (await rpcTodas('equipo_checkout', lista, 'hacer el check-out')) { vib(30); notify('Check-out hecho · ' + nombreDe(lista)); }
  }
  // Se van antes de su fecha: la base registra la salida y libera la habitación (la plata la deciden los dueños)
  async function seVanAntes(r) {
    const { error } = await supabase.rpc('salida_antes', { p_id: String(r.id) });
    if (error) { notifyError(error, 'registrar la salida'); return false; }
    setDrawerId(null);
    vib(30);
    const mas = (data.allRes || []).some((x) => r.estadiaId && x.estadiaId === r.estadiaId && x.checkIn >= r.checkOut && x.status === 'por_llegar');
    notify('Salida registrada · ' + nombreDe([r]) + '. Hay que prepararla de nuevo.' + (mas ? ' Tenía más noches en otra habitación: avísale a Gian o a Marce para liberarlas.' : ''), mas ? 'info' : 'ok');
    refresh();
    return true;
  }
  // Cobro (una habitación o un grupo): lo que le toca a cada una, con un solo cartelito al final
  async function cobrar(partes, forma) {
    let hecho = 0;
    for (const p of partes) {
      const { error } = await supabase.rpc('equipo_cobrar', { p_id: String(p.res.id), p_monto: p.monto, p_forma: forma });
      if (error) {
        notifyError(error, 'guardar el cobro de ' + p.res.room);
        await load();
        return false;
      }
      hecho += p.monto;
    }
    await load();
    vib(30);
    notify('Cobro guardado · ' + money(hecho));
    return true;
  }
  function cerrarEdicion() {
    setEditRes(null);
    if (volverA.current) { setDrawerId(volverA.current); volverA.current = null; }
  }
  async function guardarEdicion(p, opts = {}) {
    const r = editRes;
    // Extensión de estadía (si a una hospedada se le corrió la salida más tarde)
    const ext = extensionDe(r, p.checkOut);
    const { datosLimpios } = prepRes(ext ? { ...p, ...ext } : p.extendidaNoches === undefined && r.extendidaNoches !== undefined ? { ...p, extendidaNoches: r.extendidaNoches, checkoutOriginal: r.checkoutOriginal } : p);
    delete datosLimpios.notas; // las notas internas son de los dueños: Mary no las ve ni las pisa al guardar
    let error;
    if (r.propia) ({ error } = await supabase.from('reservas').update({ ...(volverA.current ? soloContacto(datosLimpios) : datosLimpios), modificado_por: myName }).eq('id', r.id));
    else {
      ({ error } = await supabase.rpc('equipo_contacto', { p_id: String(r.id), p_datos: soloContacto(datosLimpios) }));
    }
    // Cambio de habitación: los otros tramos de la estadía (mismo huésped) se guardan con este
    for (const o of !error && r.estadiaId ? opts.also || [] : []) {
      const d = prepRes(o).datosLimpios;
      delete d.notas;
      ({ error } = o.propia
        ? await supabase.from('reservas').update({ ...(volverA.current ? soloContacto(d) : d), modificado_por: myName }).eq('id', o.id)
        : await supabase.rpc('equipo_contacto', { p_id: String(o.id), p_datos: soloContacto(d) }));
      if (error) break;
    }
    if (error) { notifyError(error, 'guardar los cambios', { keep: true }); return; }
    notify('Cambios guardados · ' + (p.guestName || r.guestName || ''));
    cerrarEdicion();
    refresh();
  }

  // Nota para el equipo desde el panel: en las suyas directo; en las ajenas por equipo_contacto (la base avisa a los dueños)
  async function notaEquipo(r, texto) {
    const { error } = r.propia
      ? await supabase.from('reservas').update({ nota_equipo: texto || null, modificado_por: myName }).eq('id', r.id)
      : await supabase.rpc('equipo_contacto', { p_id: String(r.id), p_datos: { nota_equipo: texto || '' } });
    if (error) { notifyError(error, 'guardar la nota', { keep: true }); return false; }
    setData((d) => ({ ...d, allRes: (d.allRes || []).map((x) => (x.id === r.id ? { ...x, notaEquipo: texto || '' } : x)),
      reservas: (d.reservas || []).map((x) => (String(x.id) === String(r.id) ? { ...x, nota_equipo: texto || null } : x)) }));
    notify(texto ? 'Nota guardada · ' + (r.guestName || '') : 'Nota borrada');
    refresh();
    return true;
  }

  // ── cambio de habitación ────────────────────────────────────────────────────
  // que: 'dejo' (sale de la vieja y espera) · 'entro' (ya está en la nueva) · 'directo' (las dos cosas)
  async function mudar(que, { deId, aId, deRoom, aRoom, nombre }) {
    const quien = String(nombre || 'El huésped').split(' ')[0], nd = String(deRoom).replace(/^P/i, ''), na = String(aRoom).replace(/^P/i, '');
    const pasos = [...(que !== 'entro' ? [[deId, 'equipo_checkout', 'finalizada']] : []), ...(que !== 'dejo' ? [[aId, 'equipo_checkin', 'hospedado']] : [])];
    for (const [id, fn, estado] of pasos) {
      const { error } = isDueno
        ? await supabase.from('reservas').update({ estado, modificado_por: myName }).eq('id', id)
        : await supabase.rpc(fn, { p_id: String(id) });
      if (error) { notifyError(error, 'guardar el cambio de habitación'); refresh(); return false; }
    }
    if (isDueno && que !== 'entro') {
      const { error } = await supabase.from('equipo_habitaciones').upsert({ propiedad: PROP, fecha: t, habitacion: deRoom, salieron_en: new Date().toISOString(), salieron_por_nombre: myName });
      if (error) notifyError(error, 'marcar que dejaron la ' + nd);
    }
    vib(30);
    notify(que === 'dejo' ? `${quien} dejó la ${nd} · espera la ${na}` : `${quien} ya está en la ${na}`);
    refresh();
    return true;
  }

  // ── habitaciones del día ────────────────────────────────────────────────────
  async function markRoom(r, field) {
    const key = field === 'lista' ? 'ready_at' : 'out_at';
    // Se cambia a otra habitación: al dejar esta queda esperando la otra (no es una salida)
    if (field === 'salieron' && !r.out_at && r.va_a && r.sale_estado === 'hospedado' && (isDueno || canCheck)) {
      const sig = reservas.find((x) => x.habitacion === r.va_a && x.fecha_ingreso === t && x.estadia_id);
      if (sig) { await mudar('dejo', { deId: r.sale_id, aId: sig.id, deRoom: r.room, aRoom: r.va_a, nombre: r.guest }); return; }
    }
    const sale = field === 'salieron' && !r.out_at && canCheck && r.sale_id ? resById(r.sale_id) : null;
    if (sale && sale.status === 'hospedado') {
      // "Ya salieron" también hace el check-out (la base marca que salieron)
      if (avisoDeuda([sale]) && !(await confirmar(avisoDeuda([sale]) + ' ¿Marcar que salieron igual?', 'Sí, salieron'))) return;
      patchLocal('marcas', (a) => [...a.filter((m) => !(m.fecha === t && m.habitacion === r.room)), { ...(a.find((m) => m.fecha === t && m.habitacion === r.room) || {}), propiedad: PROP, fecha: t, habitacion: r.room, salieron_en: new Date().toISOString(), salieron_por_nombre: myName }]);
      vib(30);
      await rpcTodas('equipo_checkout', [sale], 'hacer el check-out');
      return;
    }
    if (r[key] && !(await confirmar(field === 'lista' ? '¿Desmarcar la habitación ' + r.num + '?' : '¿Desmarcar que salieron de la habitación ' + r.num + '?', 'Sí, desmarcar'))) return;
    const extras = field === 'lista' && !r[key] ? extrasHab(r) : [];
    if (extras.length && !(await confirmar('Hab ' + r.num + ': entran ' + personasDe(r.entra_id) + ' personas', extras.length > 1 ? 'Sí, está todo' : 'Sí, ya están', true, { lista: extras, pie: extras.length > 1 ? '¿Ya quedó todo esto?' : '¿Ya las dejaste?', no: 'Todavía no' }))) return;
    const now = new Date().toISOString();
    const on = !r[key];
    const row = { propiedad: PROP, fecha: t, habitacion: r.room };
    if (field === 'lista') Object.assign(row, { lista_en: on ? now : null, lista_por_nombre: on ? myName : null });
    else Object.assign(row, { salieron_en: on ? now : null, salieron_por_nombre: on ? myName : null });
    patchLocal('marcas', (a) => [...a.filter((m) => !(m.fecha === t && m.habitacion === r.room)), { ...(a.find((m) => m.fecha === t && m.habitacion === r.room) || {}), ...row }]);
    if (on) vib(30);
    const { error } = await supabase.from('equipo_habitaciones').upsert(row);
    if (error) fail(error);
  }

  // ── insumos ─────────────────────────────────────────────────────────────────
  async function supDone(s) {
    const { error } = await supabase.from('equipo_insumos').update({ estado: 'repuesto', repuesto_en: new Date().toISOString(), repuesto_por_nombre: myName }).eq('id', s.id);
    if (error) return fail(error); refresh();
  }
  async function supDel(s) {
    if (!(await confirmar('¿Borrar este insumo?', 'Sí, borrar'))) return;
    const { error } = await supabase.from('equipo_insumos').delete().eq('id', s.id);
    if (error) return fail(error); refresh();
  }

  // ── pantalla ────────────────────────────────────────────────────────────────
  const now = nowMerida();
  const h = now.getHours();
  const hi = (h < 12 ? 'Buen día' : h < 19 ? 'Buenas tardes' : 'Buenas noches') + (view === 'mary' ? ', ' + maryName + ' 💛' : ', ' + myName);
  const f = now.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  const fecha = f.charAt(0).toUpperCase() + f.slice(1);

  const obs = tareas.filter((x) => x.tipo === 'mensaje' && (view === 'owner' ? !x.hecha || x.fecha === t : x.fecha === t || (x.de_rol === 'dueno' && !x.hecha)));
  const obsM = obs.filter((x) => x.de_rol !== 'dueno'), obsO = obs.filter((x) => x.de_rol === 'dueno');

  const item = (x, cls = '') => {
    const d = isDone(x), m = x.tipo === 'mensaje' && x.de_rol === 'dueno', n = x.tipo === 'mensaje' && !m;
    const tag = x.zona ? <div className="zt">{x.zona.split(' · ').map((z) => <span key={z} className="ztag">{z}</span>)}</div> : null;
    const hr = x.hecha_en ? ' · ' + hhmm(x.hecha_en) : '';
    let ack = null;
    if (m) ack = own
      ? <div className={'ack ' + (d ? 'ok' : '')}>{d ? <><I n="tick" /> Mary lo vio{hr}</> : 'Esperando que Mary lo vea'}</div>
      : d ? <div className="ack ok"><I n="tick" /> Lo viste</div>
      : role === 'mary' ? <button className="btn okb" onClick={() => tog(x)}><I n="thumb" /> Entendido</button> : <div className="ack">Esperando que Mary lo vea</div>;
    if (n) ack = own
      ? (d ? <div className="ack ok"><I n="tick" /> Atendido{hr}</div> : <button className="btn okb" onClick={() => tog(x)}><I n="tick" /> Listo</button>)
      : d ? <div className="ack ok"><I n="tick" /> Lo vieron</div> : null;
    const noCk = x.tipo === 'mensaje' || x.tipo === 'programada' || x.tipo === 'salida' || (x.tipo === 'hoy' && x.fecha > t);
    const ck = noCk ? null : role === 'owner' && !puedeMarcar
      ? <span className="ck">{d ? <I n="tick" /> : null}</span>
      : <button className="ck" onClick={() => tog(x)} aria-label="Hecho">{d ? <I n="tick" /> : null}</button>;
    const canEdit = (own && !n) || (role === 'mary' && n);
    return (
      <div key={x.id} data-id={x.id} className={'it ' + cls + ' ' + (d ? (x.tipo === 'mensaje' ? 'seen' : 'd') : '')}>
        {ck}
        <div className="tx">
          {tag}<b>{x.texto}</b>
          {x.tipo === 'programada' ? <span className="chip pchip">{progLabel(x)}</span> : null}
          {x.foto && fotos[x.foto] ? <img className="ph" src={fotos[x.foto]} alt="Foto" onClick={() => setZoom(fotos[x.foto])} /> : null}
          {ack}
        </div>
        {canEdit ? <button className="x" aria-label="Editar" onClick={() => setSheet({ edit: x })}><I n="pencil" /></button> : null}
        {canEdit ? <button className="x" aria-label="Borrar" onClick={() => del(x)}><I n="trash" /></button> : null}
      </div>
    );
  };
  const sec = (key, title, a, c) => (a.length ? <div key={key} className={'grp ' + c} data-grp={c}><h2>{title}</h2>{a.map((x) => item(x, c))}</div> : null);
  const obsSec = (key, title, a) => (a.length ? <div key={key}><h2 className="hl">{title}</h2>{a.map((x) => item(x, 'obs'))}</div> : null);

  // Movimientos de Mary con reservas (paso 9, solo dueños): los que faltan ver quedan hasta tocar "Visto";
  // los vistos de hoy quedan abajo en gris y al día siguiente se limpian (como Limpieza)
  const MOV_I = { nueva: 'cal', edicion: 'pencil', cancelacion: 'alert', checkin: 'rin', checkout: 'rout', cobro: 'check', nota: 'pencil', cotizacion: 'calc', cotizacion_dejada: 'calc', cotizacion_sin_lugar: 'calc', documento: 'camera' };
  const movSec = () => {
    if (!own || !movs.length) return null;
    const pend = movs.filter((m) => !m.visto), vis = movs.filter((m) => m.visto);
    const mi = (m) => {
      const tx = movTexto(m);
      return (
        <div key={m.id} className={'it eq-mov ' + (m.visto ? 'seen' : 'obs')} onClick={() => onOpenMov && onOpenMov(m)}>
          <span className="ico"><I n={MOV_I[m.tipo] || 'pencil'} c={m.visto ? 'm' : m.tipo === 'cancelacion' ? 'r' : 'a'} /></span>
          <div className="tx">
            <b>{tx.title}</b>
            <div className="eq-movb">{tx.body}</div>
            <div className="eq-movt">{cuando(m.creado_en)}</div>
            {m.visto
              ? <div className="ack ok"><I n="tick" /> {visoTexto(m)}</div>
              : <button className="btn okb" onClick={(e) => { e.stopPropagation(); onVisto && onVisto([m.id]); }}><I n="tick" /> Visto</button>}
          </div>
        </div>
      );
    };
    return (
      <div key="movs">
        <h2 className="hl"><I n="eye" />Movimientos de Mary{pend.length ? ` (${pend.length})` : ''}</h2>
        {pend.map(mi)}
        {pend.length > 1 ? <button className="fdlink eq-movall" onClick={() => onVisto && onVisto(pend.map((m) => m.id))}>Marcar todos como vistos</button> : null}
        {vis.length ? <><div className="zl">Vistos hoy</div>{vis.map(mi)}</> : null}
      </div>
    );
  };

  // Tu momento
  const care = () => {
    const day = Math.floor(Date.now() / 864e5), pick = (a) => a[day % a.length];
    const mins = h * 60 + now.getMinutes();
    let start = 8;
    if (started) { const s = new Date(new Date(started).toLocaleString('en-US', { timeZone: 'America/Merida' })); start = s.getHours() + s.getMinutes() / 60; }
    else { const k = 'eq-turno-' + t; let v = ls.get(k); if (!v && role === 'mary') { v = mins < 570 ? '8' : '10'; ls.set(k, v); } if (v) start = +v; }
    const el = mins / 60 - start;
    const rit = careLine({ total, pct, all }, el, start, pick);
    const ag = +(ls.get('eq-agua-' + t) || 0), goal = 6, expected = Math.floor(Math.max(0, el));
    const tip = pickTip(t, tareas);
    return (
      <div className="card care" key="care">
        <div className="ch2">Tu momento</div>
        <div className="crit">{rit}</div>
        <div className="cag">
          <div className="agh"><span className="agt"><I n="drop" /> Tu agua de hoy</span><span className="agn">{ag}/{goal}</span></div>
          <div className="muted agd">{waterText(ag, goal)}</div>
          <div className="vasos">
            {Array.from({ length: goal }, (_, i) => (
              <button key={i} className={'vaso ' + (i < ag ? 'on' : '') + ' ' + (ag === 0 && i === 0 ? 'next' : '')} aria-label={'Vaso ' + (i + 1)}
                onClick={() => { ls.set('eq-agua-' + t, String(ag === i + 1 ? i : i + 1)); setTick((x) => x + 1); }}><I n="drop" /></button>
            ))}
          </div>
        </div>
        {ag < goal && el >= 2 && ag < expected - 1 ? <div className="cw">{pick(WATER_NUDGE)}</div> : null}
        {tip ? <div className="ctip"><I n="sparkles" c="a" /> {tip}</div> : null}
      </div>
    );
  };

  // Habitaciones de hoy + Libres hoy
  const roomsSec = () => {
    const list = ordenarHoy(habsHoy, asentada);
    const occ = new Set(list.filter((r) => r.status !== 'salida').map((r) => r.room));
    const free = ROOMS.filter((r) => !occ.has(r.id) && !cerradaEn(r.id, t)).map((r) => {
      const x = list.find((q) => q.room === r.id);
      const sucia = x ? null : faltaLimpiar(r.id, reservas, marcas, t); // se fueron otro día y nadie la marcó lista
      return { id: r.id, n: r.id.replace(/^P/, ''), ok: x ? !!x.ready_at : !sucia, sucia, rate: priceToday(r.id, t, tarifas) };
    });
    const cerradas = ROOMS.filter((r) => !occ.has(r.id)).map((r) => ({ n: r.id.replace(/^P/, ''), c: cerradaEn(r.id, t) })).filter((x) => x.c);
    const freeSec = (
      <div className="rfree">
        <div className="rfh"><I n="key" />Libres hoy</div>
        {free.length ? <>
          {!own ? <div className="muted rfs">Revisa que estén todas ok, por cualquier detalle :)</div> : null}
          {free.map((fr) => (
            <div className={'rfr' + (canQuote ? ' eq-tap' : '')} key={fr.n} onClick={canQuote ? () => setQuoter({ initialIn: t }) : undefined}>
              <div className="rft"><b>Hab {fr.n}</b><span className={'rfst ' + (fr.ok ? 'ok' : '')}>{fr.ok ? 'lista' : 'falta limpiar'}</span><span className={'rfp ' + (fr.rate ? '' : 'rfq')}>{fr.rate ? money(fr.rate.price) : 'consultar precio'}</span></div>
              {fr.rate ? <div className="muted rfd">Tarifa para {fr.rate.guests} personas{fr.rate.extra ? ' · ' + money(fr.rate.extra) + ' por persona adicional' : ''}</div> : null}
              {fr.sucia ? <>
                <div className="muted rfd">Se fueron el {oneDay(fr.sucia)} y quedó sin marcar.</div>
                <ConToque style={{ width: 'fit-content' }} onTap={() => markRoom({ room: fr.id, num: fr.n, ready_at: null }, 'lista')}>
                  <button className="rbtn" onClick={(e) => { e.stopPropagation(); markRoom({ room: fr.id, num: fr.n, ready_at: null }, 'lista'); }}><I n="circ" /> Marcar como lista</button>
                </ConToque>
              </> : null}
            </div>
          ))}
          {!own ? <><div className="muted rfm">{canQuote ? 'Precio por noche de hoy. Para varias noches, más personas o promos, toca Cotizar :)' : 'Precio por noche de hoy. Para promos o varias noches, consulta antes :)'}</div>{canQuote ? <button className="pill rfwa" onClick={() => setQuoter({ initialIn: t })}><I n="calc" c="a" /> Cotizar</button> : null}</> : null}
        </> : <div className="muted">Hoy no queda ninguna libre.</div>}
        {cerradas.map(({ n, c }) => (
          <div className="rfr" key={'c' + n}>
            <div className="rft"><b>Hab {n}</b><span className="rfst">cerrada</span></div>
            <div className="muted rfd">{[c.motivo, c.hasta ? 'se reabre el ' + oneDay(c.hasta) : 'hasta nuevo aviso'].filter(Boolean).join(' · ')}</div>
          </div>
        ))}
      </div>
    );
    const head = <div className="rmh"><h2><I n="bed" />Habitaciones de hoy</h2></div>;
    if (data.sinReservas) return <div className="rgrp" key="rooms">{head}<div className="muted rme">No se pudieron leer las reservas. Avisa a Gian o Marce :){data.errReservas ? <div style={{ marginTop: 6, fontSize: 12 }}>Detalle: {data.errReservas}</div> : null}</div></div>;
    if (!list.length) return <div className="rgrp" key="rooms">{head}<div className="muted rme">Hoy no hay salidas, entradas ni huéspedes.</div>{freeSec}</div>;
    const tot = list.length, ready = list.filter((r) => r.ready_at).length;
    const pend = list.filter((r) => !r.ready_at), pendSE = pend.filter((r) => r.status === 'sale_entra').length;
    const sub = [];
    if (tot > 1) sub.push(ready === tot ? '¡Todas listas!' : `${ready} de ${tot} listas`);
    if (!own && pendSE && pend.length > pendSE) sub.push(pendSE === 1 ? 'Empieza por la que tiene entrada :)' : 'Empieza por las que tienen entrada :)');
    // "Con cada salida": cómo dejar las habitaciones que se van hoy. Una sola vez, arriba de las habitaciones,
    // solo los días con salidas; cada habitación se pone verde al quedar lista y, con todas listas, se achica.
    const salTareas = srt(tareas.filter((x) => x.tipo === 'salida'));
    const outs = list.filter((r) => r.status === 'salida' || r.status === 'sale_entra').sort((p, q) => p.room.localeCompare(q.room));
    const guia = salTareas.length && outs.length ? (() => {
      const todas = outs.every((r) => r.ready_at && asentada(r)); // se achica junto con la mudanza de la última
      const chips = (
        <div className="eq-salp">
          {outs.map((r) => (
            <span key={r.room} className={'eq-salc' + (r.ready_at ? ' ok' : r.status === 'sale_entra' ? ' in' : '')}>
              {r.ready_at ? <I n="tick" /> : null}Hab {r.num}{!r.ready_at && r.status === 'sale_entra' ? ' · entra ' + (r.arrival ? ampm(r.arrival) : '2 pm') : ''}
            </span>
          ))}
        </div>
      );
      return (
        <div className={'eq-sal' + (todas ? ' ok' : '')}>
          {todas
            ? <div className="eq-salh"><I n="check" c="g" />{outs.length > 1 ? 'Las que se fueron hoy quedaron listas' : 'La que se fue hoy quedó lista'}</div>
            : <div className="eq-salh"><I n="sparkles" c="a" />{outs.length > 1 ? 'Para dejarlas listas' : 'Para dejarla lista'}</div>}
          {chips}
          <Collapse open={!todas}>
          {salTareas.map((x) => {
            const m = String(x.texto).match(/^([^:|]{2,30}):\s*(.+)$/);
            const lab = m ? m[1].trim() : '', partes = (m ? m[2] : x.texto).split('|').map((q) => q.trim().replace(/\.$/, '')).filter(Boolean);
            const icn = /baño/i.test(lab) ? 'drop' : /habita/i.test(lab) ? 'bed' : 'check';
            return (
              <div key={x.id} className="eq-sali">
                {lab ? <div className="eq-sall"><I n={icn} c="a" />{lab}</div> : null}
                <div className="eq-salt">{partes.map((q, i) => <span key={i}>{q}</span>)}</div>
                {x.foto && fotos[x.foto] ? <img className="ph" src={fotos[x.foto]} alt="Foto" onClick={() => setZoom(fotos[x.foto])} /> : null}
              </div>
            );
          })}
          </Collapse>
        </div>
      );
    })() : null;
    const ln = (icn, cls, lab, name, hr, hc = '', id = null) => {
      const go = canOpen && id && resById(id) ? () => setDrawerId(id) : null;
      return (
        <div className={'rln ' + cls + (go ? ' eq-tap' : '')} onClick={go || undefined}><I n={icn} />{lab ? <span className="rlb">{lab}</span> : null}<span className="rnm">{name || ''}{go ? <I n="chev" /> : null}</span><span className={'rtm ' + hc}>{hr}</span></div>
      );
    };
    const row = (r) => {
      const s = RST[r.status], est = r.status === 'estancia', ok = !!r.ready_at, lin = linOn(r, r.date), dN = est ? stayDay(r, r.date) : 0;
      const islate = r.departure && r.departure.slice(0, 5) !== '11:00';
      const dep = islate ? ampm(r.departure) : '11 am';
      const arr = r.arrival ? ampm(r.arrival) : '2 pm';
      const doneTxt = ok ? (est ? (lin ? 'Cambio hecho' : 'Repaso hecho') : 'Lista') + ' · ' + hhmm(r.ready_at) : '';
      const hasOut = r.status === 'salida' || r.status === 'sale_entra', out = !!r.out_at;
      const outTxt = out ? 'Salieron · ' + hhmm(r.out_at) : '';
      const extras = extrasHab(r); // con extras, "Marcar como lista" primero pregunta (vibra recién en el Sí)
      let act;
      if (role === 'mary') {
        if (ok) act = <button className="rbtn ok" onClick={() => markRoom(r, 'lista')}><I n="tick" /> {doneTxt}</button>;
        else if (hasOut && !out) act = <ConToque style={{ width: 'fit-content' }} onTap={() => markRoom(r, 'salieron')}><button className="rbtn" onClick={() => markRoom(r, 'salieron')}><I n="circ" /> Marcar que salieron</button></ConToque>;
        else act = <>
          {out ? <><button className="rbtn ok" onClick={() => markRoom(r, 'salieron')}><I n="tick" /> {outTxt}</button><div className="rwash"><I n="drop" /> Saca sábanas y toallas y ponlas a lavar :)</div></> : null}
          <ConToque on={!extras.length} style={{ width: 'fit-content' }} onTap={() => markRoom(r, 'lista')}><button className="rbtn" onClick={() => markRoom(r, 'lista')}><I n="circ" /> {est ? (lin ? 'Marcar cambio hecho' : 'Marcar repaso hecho') : 'Marcar como lista'}</button></ConToque>
        </>;
      } else {
        // Los dueños también la pueden dejar lista (cuando limpian ellos)
        const listaTxt = est ? (lin ? 'Marcar cambio hecho' : 'Marcar repaso hecho') : 'Marcar como lista';
        if (ok) act = <button className="rbtn ok" onClick={() => markRoom(r, 'lista')}><I n="tick" /> {out ? outTxt + ' · ' : ''}{doneTxt}</button>;
        else if (hasOut && !out) act = <><div className="ack">Todavía no salen</div><ConToque style={{ width: 'fit-content' }} onTap={() => markRoom(r, 'salieron')}><button className="rbtn g" onClick={() => markRoom(r, 'salieron')}><I n="rout" /> Marcar que salieron</button></ConToque></>;
        else act = <>
          {out ? <button className="rbtn ok" onClick={() => markRoom(r, 'salieron')}><I n="tick" /> {outTxt}</button> : null}
          <div className="ack">{out ? 'Falta dejarla lista' : est ? (lin ? 'Cambio pendiente' : 'Repaso pendiente') : 'Todavía no está lista'}</div>
          <ConToque on={!extras.length} style={{ width: 'fit-content' }} onTap={() => markRoom(r, 'lista')}><button className="rbtn" onClick={() => markRoom(r, 'lista')}><I n="circ" /> {listaTxt}</button></ConToque>
        </>;
      }
      // "Hacer Check-in": un solo botón, cuando la habitación está lista. Abre la reserva (saldo, documento y check-in).
      // A quien se queda y todavía figura por llegar (entró de madrugada) le sale siempre.
      const llega = reservas.find((x) => x.id === (est ? r.queda_id : r.entra_id));
      const llego = llega && !est && llega.estado === 'hospedado';
      const abreLlegada = canCheck && llega && resById(llega.id) ? () => setDrawerId(llega.id)
        : isDueno && !own ? () => notify('A Mary este botón le abre la reserva para cobrar, cargar el documento y hacer el check-in.', 'info') : null;
      const pasaYa = r.viene_de && r.entra_estado === 'por_llegar' && ok && (isDueno || canCheck);
      const llegada = pasaYa
        ? (() => { const ir = () => mudar(r.espera ? 'entro' : 'directo', { deId: r.antes_id, aId: r.entra_id, deRoom: r.viene_de, aRoom: r.room, nombre: r.guest_in });
            return <ConToque style={{ width: 'fit-content' }} onTap={ir}><button className="rbtn eq-llego" onClick={ir}><I n="rin" /> {r.espera ? 'Ya entró a la ' + r.num : 'Pasó directo a la ' + r.num}</button></ConToque>; })()
        : r.viene_de ? (llego ? <div className="rbtn ok"><I n="tick" /> Ya está en la {r.num}</div> : null)
        : llega && llega.estado === 'por_llegar' && (ok || est) && abreLlegada
        ? <button className="rbtn eq-llego" onClick={abreLlegada}><I n="rin" /> Hacer Check-in</button>
        : llego ? <div className="rbtn ok"><I n="tick" /> Check-in hecho</div> : null;
      return (
        <motion.div key={r.room + '-' + (mudanza[r.room] || 0)} className="eq-rw"
          initial={{ height: 0, opacity: 0, overflow: 'hidden' }}
          animate={{ height: 'auto', opacity: 1, transitionEnd: { overflow: 'visible' } }}
          exit={{ height: 0, opacity: 0, overflow: 'hidden', pointerEvents: 'none' }}
          transition={RUEDA}>
        <div data-room={r.room} style={{ minHeight: ok && !asentada(r) ? altos.current[r.room] || 0 : 0 }} className={'it ' + (ok ? 'rok' : '') + (ok && !asentada(r) ? ' eq-recien' : '') + ' rs-' + r.status + ' ' + (lin ? 'rlin' : '')}>
          <div className="rnum"><small>Hab</small>{r.num}</div>
          <div className="tx">
            <span className="rchip">{lin ? 'Cambio de sábanas y toallas' : (r.status === 'salida' && r.va_a) || (r.status === 'entrada' && r.viene_de) ? 'Cambio de habitación' : s.l}</span>{own && dN ? <span className="rday">Día {dN}</span> : null}
            <div className="rls">
              {r.status === 'salida' || r.status === 'sale_entra' ? r.va_a ? ln('rout', 'out', '', (r.guest || 'El huésped').split(' ')[0] + ' se cambia a la ' + roomNum(r.va_a), dep, '', r.sale_id) : ln('rout', 'out', 'Sale', r.guest, dep, islate ? 'late' : '', r.sale_id) : null}
              {r.status === 'entrada' || r.status === 'sale_entra' ? r.viene_de ? ln('rin', 'in', '', (r.guest_in || 'El huésped').split(' ')[0] + ' viene de la ' + roomNum(r.viene_de), arr, '', r.entra_id) : ln('rin', 'in', 'Entra', r.guest_in, arr, '', r.entra_id) : null}
              {r.espera && !(ok && llego) ? <div className="eq-espera">{(r.guest_in || 'El huésped').split(' ')[0]} {ok ? 'ya puede pasar' : 'está esperando esta habitación'}</div> : null}
              {r.entra_id && personasDe(r.entra_id) ? <div className="rln in eq-pers"><I n="users" /><b>{personasDe(r.entra_id) === 1 ? '1 persona' : personasDe(r.entra_id) + ' personas'}</b></div> : null}
              {est ? ln('rstay', 'stay', 'Se queda', r.guest, lin ? 'Limpieza profunda' : 'Repaso', lin ? 'deep' : '', r.queda_id) : null}
            </div>
            {extras.length && !(ok && llego) ? (
              <div className={'eq-ext' + (ok ? ' ok' : '')}>
                <b>{ok ? 'Lleva' : 'Prepara también'}</b>
                {extras.map((x) => <span key={x.t}><I n={x.icn} />{x.t}</span>)}
              </div>
            ) : null}
            {(r.notas || []).map((n, i) => (
              <div key={i} className="eq-nota"><I n="pencil" c="a" /><span>{r.notas.length > 1 && n.quien ? <b>{n.quien.split(' ')[0]}: </b> : null}{n.texto}</span></div>
            ))}
            {act}
            {llegada}
          </div>
        </div>
        </motion.div>
      );
    };
    return <div className="rgrp" key="rooms">{head}{sub.length ? <div className="muted rme">{sub.join(' · ')}</div> : null}{guia}<AnimatePresence initial={false}>{list.map(row)}</AnimatePresence>{freeSec}</div>;
  };

  // Insumos (pendientes agrupados por sector y los repuestos de hoy)
  const supSec = () => {
    const sPend = insumos.filter((s) => s.estado === 'falta').sort((a, b) => b.urgente - a.urgente);
    const sDone = insumos.filter((s) => s.estado === 'repuesto' && s.repuesto_en && ymdMerida(s.repuesto_en) === t);
    const supItem = (s) => {
      const d = s.estado === 'repuesto';
      return (
        <div className={'it ' + (d ? 'd' : '')} key={s.id}>
          {own && !d ? <button className="ck" aria-label="Repuesto" onClick={() => supDone(s)} /> : <span className="ico">{d ? <I n="check" c="g" /> : s.urgente ? <I n="alert" c="r" /> : <I n="package" c="m" />}</span>}
          <div className="tx"><b>{s.nombre}</b><span className="chip">{d ? 'repuesto' : s.urgente ? 'se acabó' : 'queda poco'}</span></div>
          {own && !d ? <button className="x" aria-label="Borrar" onClick={() => supDel(s)}><I n="trash" /></button> : null}
        </div>
      );
    };
    const supAll = sPend.concat(sDone);
    if (!supAll.length) return null;
    const groups = SECTORES.map((g) => ({ ...g, list: supAll.filter((s) => (s.sector || sectorOf(s.nombre)) === g.id) })).filter((g) => g.list.length);
    return (
      <div key="sup">
        <h2><I n="package" />Insumos{own && sPend.length ? ' por reponer' : ''}</h2>
        {groups.map((g) => <div key={g.id}>{groups.length > 1 ? <div className="zl eq-supl">{g.label}</div> : null}{g.list.map(supItem)}</div>)}
      </div>
    );
  };

  // Para los dueños, si Mary avisó que falta algo, los insumos van arriba de todo
  const supTop = view === 'owner' && insumos.some((s) => s.estado === 'falta');

  let body;
  if (!loaded) body = <div className="card muted">{loadErr ? 'No se pudo cargar: revisa la conexión.' : 'Cargando…'}</div>;
  else if (view === 'mary' && closed && !showDay) {
    const notes = tareas.filter((x) => x.tipo === 'mensaje' && x.de_rol !== 'dueno' && x.fecha === t).length;
    body = (
      <div className="endscreen">
        <div className="fdic big2"><I n="moon" /></div>
        <div className="eth">¡Gracias, {maryName}!</div>
        <div className="ets">Tu día quedó cerrado.</div>
        <div className="card esum">
          {total ? <div><I n="check" c="g" /> Hiciste {done} de {total} tareas</div> : null}
          {notes ? <div><I n="pencil" c="a" /> Anotaste {notes} cosa{notes > 1 ? 's' : ''}</div> : null}
          {pendNames.length ? <div><I n="history" c="r" /> {pendNames.length} pendiente{pendNames.length > 1 ? 's pasan' : ' pasa'} para mañana</div> : <div><I n="sparkles" c="a" /> No quedó nada pendiente</div>}
        </div>
        <div className="etb">Hasta mañana 💛</div>
        <button className="fdlink" onClick={() => setShowDay(true)}>Ver mi día</button>
      </div>
    );
  } else if (view === 'mary' && libre && !showDay) {
    const v = vuelveEl(libres, t);
    body = (
      <div className="endscreen">
        <div className="fdic big2"><I n="coffee" /></div>
        <div className="eth">Hoy es tu día libre</div>
        <div className="ets">Descansa, {maryName}. Hoy nos encargamos nosotros.</div>
        <div className="etb" style={{ marginTop: 18 }}>{v === mananaStr() ? 'Nos vemos mañana 💛' : `Nos vemos el ${oneDay(v)} 💛`}</div>
        <button className="fdlink" onClick={() => setShowDay(true)}>Ver el día igual</button>
      </div>
    );
  } else {
    const [mi, mc, mt] = !total ? ['smile', 'a', 'Hoy no hay tareas cargadas'] : all ? ['check', 'g', '¡Todo listo!'] : pct === 0 ? ['sun', 'a', '¡Arrancamos el día!'] : pct < 50 ? ['zap', 'a', '¡Buen ritmo!'] : ['sparkles', 'a', '¡Ya casi!'];
    const td = new Date(now); td.setDate(td.getDate() + 1); const tm = mananaStr(), tdw = td.getDay();
    const tmLibre = libres.has(tm);
    const repite = (x, dw, d) => x.tipo === 'programada' && x.dias_semana && x.dias_semana.length && x.dias_semana.includes(dw) && x.fecha <= d;
    const noCargadas = libre ? tareas.filter((x) => repite(x, now.getDay(), t) && !tareas.some((q) => q.plantilla_id === x.id && q.fecha === t)) : [];
    const proximos = [...libres].filter((d) => d > t).sort();
    const onTm = (x) => (x.tipo === 'hoy' ? x.fecha > t : x.tipo === 'programada' && (x.dias_semana && x.dias_semana.length ? !tmLibre && x.dias_semana.includes(tdw) && x.fecha <= tm : x.fecha === tm));
    body = <>
      {view === 'owner' && supTop ? supSec() : null}
      {view === 'owner' ? (libre ? (
        <div className="card eq-libre">
          <div className="eq-libh"><I n="coffee" c="a" /> Mary tiene el día libre</div>
          <div className="muted">Hoy limpian ustedes: pueden tildar las tareas y dejar listas las habitaciones. A ella no le llegan avisos; lo que le escriban lo ve cuando vuelve.</div>
          {noCargadas.length ? <div className="muted eq-libn">Hoy no se cargó: {noCargadas.map((x) => x.texto).join(' · ')}</div> : null}
          <button className="pill" onClick={() => setLibreOpen(true)}><I n="cal" c="a" /> Cambiar días libres</button>
        </div>
      ) : (
        <div className="stl eq-stl">
          <span>{started ? <><I n="sun" c="a" /> Mary empezó su día a las {hhmm(started)}</> : <><I n="sun" c="m" /> Mary todavía no empezó su día</>}</span>
          <button className="pill" onClick={() => setLibreOpen(true)}><I n="coffee" c="a" /> {proximos.length ? `Libre el ${oneDay(proximos[0])}` : 'Día libre'}</button>
        </div>
      )) : null}
      {view === 'mary' && !closed && !started ? (
        <div className="card startc">
          <div className="fdic"><I n="sun" /></div>
          <div className="stt">{libres.has(prevOf(t)) ? `¡Qué bueno tenerte de vuelta, ${maryName}!` : `¡Buen día, ${maryName}!`}</div>
          <div className="muted">Cuando llegues, toca aquí para empezar tu jornada.</div>
          <button className="btn fdbig" onClick={startDay} disabled={role !== 'mary'}><I n="sun" /> Empezar mi día</button>
        </div>
      ) : null}
      {view === 'mary' && started ? care() : null}
      <div className="card">
        <div className="big"><I n={mi} c={mc} />{mt}</div>
        {total ? <><div className="bar"><i style={{ width: pct + '%' }} /></div><div className="muted">{done} de {total} hechas</div></> : null}
        {view === 'mary' && total && !done ? <div className="hint"><I n="check" /> Toca el círculo en cuanto termines cada tarea :)</div> : null}
        {view === 'mary' ? (closed ? <div className="closed"><I n="check" c="g" /> Día cerrado · Gracias por todo 💛</div> : all ? <button className="btn fin2" onClick={abrirCierre}><I n="moon" /> Cerrar el día</button> : null) : null}
      </div>
      {movSec()}
      {view === 'owner'
        ? <>{obsSec('am', <><I n="pencil" />Avisos de Mary</>, obsM)}{obsSec('mm', <><I n="megaphone" />Mensajes para Mary</>, obsO)}</>
        : <>{obsSec('mt', <><I n="megaphone" />Mensajes para ti</>, obsO)}{obsSec('la', <><I n="pencil" />Lo que anotaste hoy</>, obsM)}</>}
      {roomsSec()}
      {sec('late', <><I n="history" />{late.every((x) => x.fecha === prevOf(t))
        ? (late.length === 1 ? '¡Acuérdate de este pendiente de ayer!' : '¡Acuérdate de estos pendientes de ayer!')
        : (late.length === 1 ? '¡Acuérdate de este pendiente de antes!' : '¡Acuérdate de estos pendientes de antes!')}</>, late, 'late')}
      {sec('back', <><I n="coffee" />{own ? 'Quedó de su día libre' : 'Esto quedó para hoy'}</>, back, 'back')}
      {sec('hoy', <><I n="sun" />Tareas de hoy</>, hoy, 'hoy')}
      {sec('fija', <><I n="repeat" />Rutina diaria</>, fij, 'fija')}
      {view === 'owner' ? sec('sal', <><I n="rout" />Con cada salida</>, srt(tareas.filter((x) => x.tipo === 'salida')), 'sal') : null}
      {view === 'owner' ? sec('man', <><I n="moon" />{tmLibre ? 'Para mañana (Mary libre)' : 'Para mañana'}</>, srt(tareas.filter(onTm)), 'man') : null}
      {view === 'owner' ? sec('prog', <><I n="cal" />Programadas</>, srt(tareas.filter((x) => x.tipo === 'programada' && ((x.dias_semana && x.dias_semana.length) || x.fecha >= t))), 'prog') : null}
      {view === 'owner' && !closed && !libre ? <div className="muted" style={{ margin: '8px 4px' }}>Cierre del día: pendiente</div> : null}
      {own ? <UsoMary movs={movs} /> : null}
      {!supTop ? supSec() : null}
      {view === 'owner' && closed ? (pendNames.length || pendHabs.length
        ? <div className="card endo"><I n="alert" c="r" /> Mary cerró el día{pendNames.length ? ` con ${pendNames.length} pendiente${pendNames.length > 1 ? 's' : ''}. Pasan para mañana.` : '.'}{pendHabs.length ? ` Sin marcar: ${pendHabs.map((r) => 'Hab ' + r.num).join(', ')}.` : ''}</div>
        : <div className="muted" style={{ margin: '8px 4px' }}><I n="check" c="g" /> Mary cerró el día con todo listo.</div>) : null}
      {view === 'mary' && !closed && !all ? (
        <div className="card endc">
          <div className="endt"><I n="moon" c="a" /> ¿Terminaste por hoy?</div>
          <div className="muted">Aunque haya quedado algo, cierra el día y cuéntanos qué faltó.</div>
          <button className="btn g fin2" onClick={abrirCierre}>Finalizar día</button>
        </div>
      ) : null}
    </>;
  }

  return (
    <div ref={rootRef} className={'eq ' + (own ? 'own ' : '') + (dial ? 'dial-open ' : '') + (standalone ? 'eq-solo' : 'eq-tab')}>
      <div className="top">
        <div><h1>{hi}</h1><div className="sub">{fecha}</div></div>
        <div className="row">
          {canQuote ? <button className="pill" onClick={() => setQuoter({})}><I n="calc" c="a" /> Cotizar</button> : null}
          {canBook ? <button className="pill" onClick={() => setForm({ initial: null, key: Date.now() })}><I n="cal" c="a" /> Reservar</button> : null}
          {!isDueno && !pushOn ? <button className="pill" onClick={activarAvisos}><I n="bell" c="a" /> Activar avisos</button> : null}
          {isDueno ? <button className="pill" onClick={() => setView(view === 'owner' ? 'mary' : 'owner')}>{view === 'owner' ? 'Ver como Mary' : 'Volver a dueños'}</button> : null}
          {onLogout ? <button className="pill" onClick={salir}>Salir</button> : null}
        </div>
      </div>
      {body}

      {/* Botón + y sus burbujas */}
      <div className="dback" onClick={() => setDial(false)} />
      <div className="dopts">
        <button className="dopt wa om" onClick={() => { setDial(false); location.href = 'whatsapp://send?phone=' + WA.Mary; }}><span>Mary</span><i><img src="/whatsapp.png" alt="" /></i></button>
        <button className="dopt wa mo" onClick={() => { setDial(false); location.href = 'whatsapp://send?phone=' + WA.Marce; }}><span>Marce</span><i><img src="/whatsapp.png" alt="" /></i></button>
        <button className="dopt wa mo" onClick={() => { setDial(false); location.href = 'whatsapp://send?phone=' + WA.Gian; }}><span>Gian</span><i><img src="/whatsapp.png" alt="" /></i></button>
        <button className="dopt mo" onClick={() => { setDial(false); setSup({}); }}><span>Insumos</span><i>🧴</i></button>
        <button className="dopt" onClick={() => { setDial(false); setSheet({}); }}><span>Notas</span><i>📝</i></button>
      </div>
      {loaded && !drawerId && !editRes && !form && !quoter ? <button className="fab" aria-label="Agregar" onClick={() => setDial(!dial)}>＋</button> : null}

      {sheet ? <NoteSheet key={sheet.edit?.id || 'new'} edit={sheet.edit} owner={view === 'owner'} role={role} myName={myName} tareas={tareas} fotos={fotos}
        onClose={(saved) => { const wasFin = fin; setSheet(null); refresh(); if (wasFin === 'note') setFin(saved && !sheet.edit ? 'again' : finStep.current); }} /> : null}
      {libreOpen ? <LibreSheet libres={libres} hoy={t} onToggle={marcarLibre} onClose={() => setLibreOpen(false)} /> : null}
      {sup ? <SupSheet insumos={insumos} myName={myName} fin={sup.fin}
        onClose={(ok) => { const f = sup.fin; setSup(null); refresh(); if (f) { if (ok) closeDay(); else setFin('sup'); } }} /> : null}
      {fin && fin !== 'note' ? <FinSheet mode={fin} tareas={pendTareas} habs={pendHabs} onTarea={tog} onHab={(r, campo) => markRoom(r, campo)}
        onYes={() => { if (fin === 'warn') setFin('first'); else if (fin === 'sup') { setFin(null); setSup({ fin: true }); } else { finStep.current = fin; setFin('note'); setSheet({}); } }}
        onNo={() => { if (fin === 'warn') setFin(null); else if (fin === 'sup') closeDay(); else setFin('sup'); }}
        onClose={() => setFin(null)} /> : null}
      {(canQuote || canOpen) && typeof document !== 'undefined' ? createPortal(<div style={{ fontFamily: 'var(--font)', color: 'var(--ink)', WebkitFontSmoothing: 'antialiased' }}>
        <AnimatePresence>{quoter && (
          <Modal key="quoter" title="Cotizar" icon="calculator" onClose={() => { setQuoter(null); avisoCot.cerrar(); }} isMobile={isMobile} tall altoFijo>
            <Quoter sinWhatsApp allRes={data.allRes || []} tarifas={tarifas} initialIn={quoter.initialIn || ''} onPaso={avisoCot.paso} onClose={() => { setQuoter(null); avisoCot.cerrar(); }}
              onReserve={({ queue }) => { setQuoter(null); if (canBook) { avisoCot.alFormulario(); abrirReserva(queue); } else avisoCot.cerrar(); }} />
          </Modal>
        )}</AnimatePresence>
        <AnimatePresence>{form && (
          <Modal key="new" title={form.chain ? `Nueva reserva · ${form.chain.i} de ${form.chain.total}` : 'Nueva reserva'} onClose={() => { setForm(null); avisoCot.cerrar(); }} isMobile={isMobile} tall>
            <ResForm desdeCotizar={!!form.initial} key={form.key} visibleProps={PROPS} prefillProp="hostel" prefillDate={form.initial?.checkIn || t}
              initial={form.initial} initialRooms={form.rooms || null} allRes={data.allRes || []} guestDecisions={[]} tarifas={tarifas}
              fixedSource="Directo-Puerta" equipo canPrice={puede(user, 'precio')}
              onClose={() => { setForm(null); avisoCot.cerrar(); }}
              onSave={async (p) => {
                const ok = await guardarReserva(p);
                if (!ok) return;
                avisoCot.reservada(); // ya les llega "cargó una reserva"
                const q = form.queue || [];
                if (!q.length) { setForm(null); return; }
                // Cambio de habitación: abre la siguiente con los mismos datos del huésped
                const g = Array.isArray(p) ? p[0] : p;
                const carry = {};
                [...PERSON_FIELDS, 'source', 'requiresInvoice', 'company', 'status'].forEach((k) => { if (g && g[k] !== undefined) carry[k] = g[k]; });
                const [next, ...rest] = q;
                const ch = form.chain || { i: 1, total: q.length + 1 };
                setForm({ initial: { ...next.initial, ...carry }, rooms: next.rooms, queue: rest, chain: { i: ch.i + 1, total: ch.total }, key: Date.now() });
              }} />
          </Modal>
        )}</AnimatePresence>
        <AnimatePresence>{drawerId && resById(drawerId) && (
          <ResDrawer key="drawer" res={resById(drawerId)} onClose={() => setDrawerId(null)}
            onEdit={(r) => { volverA.current = null; setDrawerId(null); setEditRes(r); }}
            onDelete={() => {}} onToggleBlacklist={() => {}}
            onOpenRes={(r) => setDrawerId(r.id)}
            onCheckIn={canCheck ? hacerCheckIn : undefined} onCheckOut={canCheck ? hacerCheckOut : undefined}
            properties={PROPS} allRes={data.allRes || []} guestDecisions={[]} isMobile={isMobile} tarifas={tarifas}
            equipo={{ onCobrar: canCheck ? cobrar : null, onDocumento: canCheck ? (r) => { volverA.current = r.id; setDrawerId(null); setEditRes(r); } : null }} onNotaEquipo={canOpen ? notaEquipo : null}
            onMudar={canCheck ? (que, c) => mudar(que, { deId: c.de.id, aId: c.a.id, deRoom: c.de.room, aRoom: c.a.room, nombre: c.a.guestName }) : null}
            onSalidaAntes={canCheck ? seVanAntes : null} avisoSaldo={drawerId && resById(drawerId) ? avisoDeuda([resById(drawerId)]) : ''} />
        )}</AnimatePresence>
        <AnimatePresence>{editRes && (
          <Modal key="edit" title={editRes.propia && !volverA.current ? 'Editar reserva' : 'Datos del huésped'} onClose={cerrarEdicion} isMobile={isMobile} tall>
            <ResForm key={editRes.id} initial={editRes} onSwitchRoom={(r) => setEditRes(r)} visibleProps={PROPS} allRes={data.allRes || []} guestDecisions={[]} tarifas={tarifas}
              soloDatos={!editRes.propia || !!volverA.current} personasFijas={editRes.propia && !!volverA.current} equipo canPrice={puede(user, 'precio')} fixedSource={editRes.propia ? 'Directo-Puerta' : ''}
              focusDoc={!!volverA.current} onClose={cerrarEdicion} onSave={guardarEdicion} />
          </Modal>
        )}</AnimatePresence>
      </div>, document.body) : null}
      {standalone ? <Toast isMobile={isMobile} /> : null}
      {zoom ? <div className="zoom on" onClick={() => setZoom('')}><img src={zoom} alt="" /></div> : null}
      {ask ? (
        <div className="sheet on" onClick={(e) => { if (e.target === e.currentTarget) { ask.resolve(null); setAsk(null); } }}>
          <div className="fdbox">
            <div className="fdt" style={{ fontSize: 22 }}>{ask.text}</div>
            {ask.lista ? <div className="eq-extl">{ask.lista.map((x) => <span key={x.t}><I n={x.icn} c="a" />{x.t}</span>)}</div> : null}
            {ask.pie ? <div className="eq-extp">{ask.pie}</div> : null}
            <ConToque on={!!ask.conToque} onTap={() => { ask.resolve(true); setAsk(null); }}>
              <button className="btn fdbig" style={{ marginTop: 22 }} onClick={() => { ask.resolve(true); setAsk(null); }}>{ask.yes}</button>
            </ConToque>
            <button className="btn g fdbig" onClick={() => { ask.resolve(false); setAsk(null); }}>{ask.no || 'Cancelar'}</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ── Nueva nota / editar (tareas de dueños o "Anotar lo que vi" de Mary) ────────
function NoteSheet({ edit, owner, role, myName, tareas, fotos, onClose }) {
  const x = edit || null;
  const mNote = !!(x && x.tipo === 'mensaje' && x.de_rol !== 'dueno');
  const pick = owner && !mNote;
  const kinds = pick
    ? [['hoy', 'sun', 'Tarea de hoy'], ['rutina', 'repeat', 'Rutina diaria'], ['salida', 'rout', 'Con cada salida'], ['mensaje', 'megaphone', 'Mensaje para Mary'], ['programada', 'cal', 'Programada']]
    : [['mensaje', 'eye', 'Anotar lo que vi']];
  const t = hoyStr();
  const [kind, setKind] = useState(x ? x.tipo : kinds[0][0]);
  const [text, setText] = useState(x ? x.texto : '');
  const [zSel, setZSel] = useState(x && x.zona ? x.zona.split(' · ') : []);
  const [zOpen, setZOpen] = useState(false);
  const [tom, setTom] = useState(!!(x && x.tipo === 'hoy' && x.fecha > t));
  const [pmode, setPmode] = useState(x && x.tipo === 'programada' && !(x.dias_semana && x.dias_semana.length) ? 'dia' : 'rep');
  const [pdays, setPdays] = useState(x && x.dias_semana ? [...x.dias_semana] : []);
  const [pdate, setPdate] = useState(x && x.tipo === 'programada' && pmode === 'dia' ? x.fecha : mananaStr());
  const [photo, setPhoto] = useState(null);
  const [keep, setKeep] = useState(x ? x.foto || null : null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const zText = () => ALLZ.filter((z) => zSel.includes(z)).join(' · ');
  const togZ = (n) => {
    let s = zSel.includes(n) ? zSel.filter((q) => q !== n) : [...zSel, n];
    if (n === ALLH && s.includes(ALLH)) s = s.filter((q) => !q.startsWith('Hab '));
    if (n.startsWith('Hab ')) s = s.filter((q) => q !== ALLH);
    setZSel(s);
  };
  const title = x ? (pick ? 'Editar' : owner ? 'Editar aviso de Mary' : 'Corregir mi nota') : owner ? 'Nueva nota' : '¿Hay algo que reportar?';
  async function save() {
    if (!text.trim()) return setErr('Escribe qué hay que hacer o qué viste.');
    if (kind === 'programada') {
      if (pmode === 'rep' && !pdays.length) return setErr('Elige al menos un día de la semana.');
      if (pmode === 'dia' && (!pdate || pdate < t)) return setErr('Elige una fecha de hoy en adelante.');
    }
    setBusy(true); setErr('');
    try {
      let foto = x ? keep : null;
      if (photo) {
        const { data: u } = await supabase.auth.getUser();
        foto = `${u?.user?.id || 'equipo'}/${Date.now()}.jpg`;
        const up = await supabase.storage.from('equipo_fotos').upload(foto, photo, { contentType: 'image/jpeg' });
        if (up.error) throw up.error;
      }
      let fecha = kind === 'hoy' && tom ? mananaStr() : x && x.tipo === kind && x.fecha <= t ? x.fecha : t;
      if (kind === 'programada') fecha = pmode === 'dia' ? pdate : x && x.tipo === 'programada' && x.dias_semana && x.dias_semana.length ? x.fecha : t;
      const row = { propiedad: PROP, texto: text.trim(), zona: zText(), tipo: kind, fecha, foto, dias_semana: kind === 'programada' && pmode === 'rep' ? pdays.slice().sort() : null };
      if (x) {
        Object.assign(row, { editada_en: new Date().toISOString(), editada_por_nombre: myName });
        if (x.tipo !== kind) Object.assign(row, { hecha: false, hecha_fecha: null, hecha_en: null });
        else if (kind === 'mensaje' && x.de_rol === 'dueno' && owner) Object.assign(row, { hecha: false, hecha_en: null });
        if (!pick) { delete row.tipo; delete row.fecha; delete row.dias_semana; delete row.propiedad; }
        const { error } = await supabase.from('equipo_tareas').update(row).eq('id', x.id);
        if (error) throw error;
        if (x.foto && x.foto !== foto && !tareas.some((q) => q.id !== x.id && q.foto === x.foto)) supabase.storage.from('equipo_fotos').remove([x.foto]);
      } else {
        row.creada_por_nombre = myName;
        const { error } = await supabase.from('equipo_tareas').insert(row);
        if (error) throw error;
      }
      if (kind === 'programada') await supabase.rpc('equipo_programadas_hoy');
      onClose(true);
    } catch (e) { notifyError(e, 'guardar'); setBusy(false); }
  }
  return (
    <div className="sheet on" onClick={(e) => e.target === e.currentTarget && onClose(false)}>
      <div>
        <div className="big" style={{ marginBottom: 8 }}>{title}</div>
        {pick ? <div className="seg row eq-kinds">{kinds.map(([k, ic, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}><I n={ic} /> {l}</button>)}</div> : null}
        {owner && pick ? <div className="muted" id="khelp">{HELP[kind]}</div> : null}
        <input type="text" placeholder={pick ? '¿Qué hay que hacer?' : 'Cuéntame qué viste…'} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        <button type="button" className={'where ' + (zSel.length ? 'on' : '')} onClick={() => setZOpen(!zOpen)}><I n="pin" /><span>{zSel.length ? zText() : '¿Dónde? (opcional)'}</span></button>
        {zOpen ? (
          <div className="zones">
            <div className="zl">Habitaciones</div>
            <div className="zrow">{ZONE_ROOMS.map((n) => <button key={n} type="button" className={'zc zn ' + (zSel.includes('Hab ' + n) ? 'on' : '')} onClick={() => togZ('Hab ' + n)}>{n}</button>)}<button type="button" className={'zc ' + (zSel.includes(ALLH) ? 'on' : '')} onClick={() => togZ(ALLH)}>Todas</button></div>
            <div className="zl">Áreas comunes</div>
            <div className="zrow">{COMMON.map((n) => <button key={n} type="button" className={'zc ' + (zSel.includes(n) ? 'on' : '')} onClick={() => togZ(n)}>{n}</button>)}</div>
            <div className="zl">Áreas privadas</div>
            <div className="zrow">{PRIV.map((n) => <button key={n} type="button" className={'zc ' + (zSel.includes(n) ? 'on' : '')} onClick={() => togZ(n)}>{n}</button>)}</div>
          </div>
        ) : null}
        {kind === 'hoy' && pick ? <label className="muted" style={{ display: 'block' }}><input type="checkbox" checked={tom} onChange={(e) => setTom(e.target.checked)} /> Es para mañana</label> : null}
        {kind === 'programada' && pick ? (
          <div>
            <div className="seg row"><button type="button" className={pmode === 'rep' ? 'on' : ''} onClick={() => setPmode('rep')}>Repetir</button><button type="button" className={pmode === 'dia' ? 'on' : ''} onClick={() => setPmode('dia')}>Un día</button></div>
            {pmode === 'dia' ? <input type="date" min={t} value={pdate} onChange={(e) => setPdate(e.target.value)} /> : (
              <div className="zrow" style={{ margin: '6px 0 4px', justifyContent: 'space-between' }}>
                {DOWS.map(([v, l]) => <button key={v} type="button" className={'zc zn ' + (pdays.includes(v) ? 'on' : '')} onClick={() => setPdays(pdays.includes(v) ? pdays.filter((q) => q !== v) : [...pdays, v])}>{l}</button>)}
              </div>
            )}
          </div>
        ) : null}
        <div className="row" style={{ marginTop: 10 }}>
          <label className="btn g"><I n="camera" /> Foto<input type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const f = e.target.files[0]; if (f) { setPhoto(await shrink(f)); } e.target.value = ''; }} /></label>
          <span className="muted" style={{ alignSelf: 'center' }}>
            {photo ? <><I n="check" c="g" /> Foto lista <button type="button" className="fpx" onClick={() => setPhoto(null)}>Quitar</button></>
              : keep ? <>{fotos[keep] ? <img className="fpt" src={fotos[keep]} alt="" /> : null}<button type="button" className="fpx" onClick={() => setKeep(null)}>Quitar foto</button></> : null}
          </span>
        </div>
        {err ? <div className="muted" style={{ color: 'var(--red)', marginTop: 8 }}>{err}</div> : null}
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn g" onClick={() => onClose(false)}>Cancelar</button>
          <button className="btn" style={{ flex: 1 }} disabled={busy} onClick={save}>{x ? 'Guardar cambios' : 'Guardar'}</button>
        </div>
      </div>
    </div>
  );
}

// ── Días libres de Mary (solo dueños): se tocan; ayer por si se olvidaron de marcarlo ─
function LibreSheet({ libres, hoy, onToggle, onClose }) {
  const [y, m, dd] = hoy.split('-').map(Number);
  const dias = Array.from({ length: 15 }, (_, i) => new Date(y, m - 1, dd - 1 + i));
  const nom = (d, i) => (i === 0 ? 'Ayer' : i === 1 ? 'Hoy' : i === 2 ? 'Mañana' : d.toLocaleDateString('es-MX', { weekday: 'short' }).replace('.', ''));
  return (
    <div className="sheet on" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rmbox">
        <div className="big" style={{ marginBottom: 4 }}>Días libres de Mary</div>
        <div className="muted">Toca los días que no trabaja. Se guarda solo.</div>
        <div className="eq-dias">
          {dias.map((d, i) => {
            const k = fmt(d), on = libres.has(k);
            return <button key={k} type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => { vib(15); onToggle(k, !on); }}><span>{nom(d, i)}</span><b>{d.getDate()}</b><I n={on ? 'coffee' : 'circ'} /></button>;
          })}
        </div>
        <div className="muted">Ese día no se le cargan las tareas que se repiten ni le llegan avisos. Las tareas sueltas las ve cuando vuelve.</div>
        <button className="btn fdbig" style={{ marginTop: 16 }} onClick={onClose}>Listo</button>
      </div>
    </div>
  );
}

// ── Insumos: lista rápida agrupada por sector ─────────────────────────────────
function SupSheet({ insumos, myName, fin, onClose }) {
  const pend = new Set(insumos.filter((s) => s.estado === 'falta').map((s) => s.nombre.toLowerCase()));
  const [sel, setSel] = useState([]);
  const [other, setOther] = useState('');
  const [urg, setUrg] = useState(false);
  const [busy, setBusy] = useState(false);
  async function send() {
    const names = [...sel, ...(other.trim() ? [other.trim()] : [])].filter((n) => !pend.has(n.toLowerCase()));
    if (!names.length) return onClose(false);
    setBusy(true);
    const { error } = await supabase.from('equipo_insumos').insert(names.map((nombre) => ({ propiedad: PROP, nombre, sector: sectorOf(nombre), urgente: urg, estado: 'falta', creado_por_nombre: myName })));
    setBusy(false);
    if (error) return notifyError(error, 'guardar');
    onClose(true);
  }
  return (
    <div className="sheet on" onClick={(e) => e.target === e.currentTarget && onClose(false)}>
      <div className="rmbox">
        <div className="big" style={{ marginBottom: 4 }}>¿Qué insumo falta?</div>
        <div className="muted">Toca los que hagan falta.</div>
        {SECTORES.map((g) => (
          <div key={g.id}>
            <div className="zl">{g.label}</div>
            <div className="chips" style={{ marginTop: 0 }}>
              {g.items.map((it) => {
                const done = pend.has(it.name.toLowerCase()), on = sel.includes(it.name);
                return <button key={it.name} className={'sc ' + (on ? 'on' : '')} disabled={done} title={done ? 'Ya avisado' : ''} onClick={() => setSel(on ? sel.filter((q) => q !== it.name) : [...sel, it.name])}>{it.label}{done ? <> <I n="tick" /></> : null}</button>;
              })}
            </div>
          </div>
        ))}
        <input type="text" placeholder="Otro (escríbelo)" maxLength={60} value={other} onChange={(e) => setOther(e.target.value)} />
        <label className="muted"><input type="checkbox" checked={urg} onChange={(e) => setUrg(e.target.checked)} /> <I n="alert" c="r" /> Ya se acabó (si no, queda poco)</label>
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn g" onClick={() => onClose(false)}>Cancelar</button>
          <button className="btn" style={{ flex: 1 }} disabled={busy} onClick={send}>{fin ? 'Avisar y cerrar el día' : 'Avisar'}</button>
        </div>
      </div>
    </div>
  );
}

// ── Cerrar el día (2 pasos) ───────────────────────────────────────────────────
// Lo que falta se marca acá mismo, sin volver a la lista
function FinSheet({ mode, tareas, habs, onTarea, onHab, onYes, onNo, onClose }) {
  const n = tareas.length + habs.length;
  let step = '', title, msg, no, yes, noCls = 'btn g fdbig', yesCls = 'btn g fdbig';
  if (mode === 'warn') {
    title = n === 0 ? '¡Listo, quedó todo marcado!' : n === 1 ? 'Te queda 1 cosa sin marcar' : `Te quedan ${n} cosas sin marcar`;
    const accion = (r) => (r.sale_id && !r.out_at ? ['salieron', 'Ya salieron'] : ['lista', r.status === 'estancia' ? (linOn(r, r.date) ? 'Cambio hecho' : 'Repaso hecho') : 'Ya está lista']);
    msg = n ? <>
      Toca lo que ya hiciste.
      <div className="eq-finl">
        {habs.map((r) => { const [campo, txt] = accion(r); return <button key={r.room + campo} onClick={() => onHab(r, campo)}><I n="circ" /><span><b>Hab {r.num}</b> · {txt}</span></button>; })}
        {tareas.map((x) => <button key={x.id} onClick={() => onTarea(x)}><I n="circ" /><span>{x.texto}</span></button>)}
      </div>
      {tareas.length ? 'Las tareas de hoy que no se pudieron pasan para mañana.' : null}
    </> : 'Ya puedes cerrar tu día.';
    no = <><I n="tick" /> Regresar a mi lista</>; yes = n ? 'Cerrar con esto pendiente' : 'Seguir';
    if (!n) yesCls = 'btn fdbig';
  } else if (mode === 'sup') {
    step = 'Paso 2 de 2'; title = '¿Algún insumo se acabó o queda poco?'; msg = 'Así lo reponemos antes de que haga falta.';
    no = <><I n="moon" /> No, cerrar el día</>; yes = <><I n="package" /> Sí, avisar</>;
  } else {
    const again = mode === 'again';
    step = 'Paso 1 de 2';
    title = again ? '¿Algo más?' : '¿Quedó algo pendiente o viste algo?';
    msg = again ? 'Si te acordaste de otra cosa, anótala.' : 'Algo roto, algo que no se pudo terminar o algo que tengamos que saber.';
    no = <><I n="tick" />{again ? ' No, seguir' : ' No, nada'}</>; yes = <><I n="pencil" />{again ? ' Sí, anotar otra cosa' : ' Sí, anotar algo'}</>;
  }
  return (
    <div className="sheet on" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fdbox">
        <div className="fdic"><I n="moon" /></div>
        {step ? <div className="fdstep">{step}</div> : null}
        <div className="fdt">{title}</div>
        <div className="fdm">{msg}</div>
        <button className={noCls} onClick={onNo}>{no}</button>
        <button className={yesCls} onClick={onYes}>{yes}</button>
      </div>
    </div>
  );
}

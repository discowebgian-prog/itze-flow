/* eslint-disable */
// @ts-nocheck
import { vieneDe, vaA } from '../lib/estadia';
import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';
import { ROOMS, srcShort, RS, PS, BLOCK_COLORS, ALERTS, getAlerts } from '../lib/constants';
import { TODAY, fmt, fmtD, addDays, diffDays, parseD, currency, MONTHS, DAYS } from '../lib/dates';
import { findConflicts, lateHour } from '../lib/reservations';
import { textoMismoDia, mismoDia } from '../lib/salidaAntes';
import { oneDay, dayRange, listY } from '../lib/availability';
import { groupOf } from '../lib/groups';
import { cierresEntre, finDe } from '../lib/cierres';
import { ROOM_TYPES, nightPrice } from '../lib/rates';
import { toque } from '../lib/toque';
import { ConToque } from '../components/ui/ConToque';
import { Icon, ic } from '../components/ui/Icon';
import { TimelineMobile } from './TimelineMobile';
import timelineCss from '../styles/timeline.css?raw';
import { QuoteButton } from '../components/Quoter';
import { AnimatePresence } from 'motion/react';
import { Backdrop, PopCard } from '../components/ui/Motion';

// Polígono con las esquinas redondeadas: cada punto es [x, y, radio]; radio 0 = esquina en punta
function roundedShape(pts) {
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const [px, py] = pts[(i + n - 1) % n];
    const [x, y, rad] = pts[i];
    const [nx, ny] = pts[(i + 1) % n];
    const d1 = Math.hypot(px - x, py - y) || 1;
    const d2 = Math.hypot(nx - x, ny - y) || 1;
    const k = Math.min(rad, d1 / 2, d2 / 2);
    const a = [x + ((px - x) / d1) * k, y + ((py - y) / d1) * k];
    const b = [x + ((nx - x) / d2) * k, y + ((ny - y) / d2) * k];
    out.push(`${i ? 'L' : 'M'}${a[0]},${a[1]} Q${x},${y} ${b[0]},${b[1]}`);
  }
  return out.join(' ') + ' Z';
}

// ── TIMELINE DESKTOP ──────────────────────────────────────────────────────────
// "vie 13 nov"
const dayShort = (d) => parseD(d).toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '').replace(',', '').replace(' de ', ' ');

const cap1 = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// ── PIEZAS DEL ENCABEZADO (estilo Limpieza) ──
const TITLE = { margin: 0, fontSize: 30, fontWeight: 'var(--w-title)', color: 'var(--ink)', letterSpacing: 'var(--ls-title)' };
const ADD_BTN = {
  display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 14px', background: 'var(--acc)', border: 'none',
  borderRadius: 20, color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit',
};
const NAV_BTN = {
  display: 'inline-flex', alignItems: 'center', gap: 2, padding: '6px 12px', border: 'none', borderRadius: 8,
  background: 'transparent', cursor: 'pointer', fontSize: 14, fontWeight: 600, fontFamily: 'inherit', color: 'var(--ink)',
};
// Lista / Timeline como control segmentado de iPhone
function ViewSwitch({ view, setView }) {
  const opt = (v, icon, label) => {
    const on = view === v;
    return (
      <button
        onClick={() => setView(v)}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 12px', borderRadius: 8, border: 'none',
          fontFamily: 'inherit', fontWeight: on ? 700 : 600, fontSize: 13.5, cursor: 'pointer',
          background: on ? 'var(--card)' : 'transparent', color: on ? 'var(--ink)' : 'var(--mut)',
          boxShadow: on ? '0 1px 3px rgba(0,0,0,.12)' : 'none', transition: 'background .15s',
        }}
      >
        <Icon name={icon} size={15} />
        {label}
      </button>
    );
  };
  return (
    <div style={{ display: 'flex', background: 'var(--fill)', borderRadius: 10, padding: 2, gap: 2 }}>
      {opt('lista', 'list', 'Lista')}
      {opt('timeline', 'calendar', 'Timeline')}
    </div>
  );
}

// Cerrar habitación: caso poco frecuente, botón discreto debajo del calendario
const CerrarBtn = ({ onClick }) => (
  <button
    className="tap"
    onClick={onClick}
    style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 40, marginTop: 12, padding: '8px 14px', border: 'none',
      borderRadius: 20, background: 'var(--fill)', color: 'var(--ink-2)', fontFamily: 'inherit', fontSize: 14, fontWeight: 600, cursor: 'pointer',
    }}
  >
    <Icon name="lock" size={15} />
    Cerrar habitación
  </button>
);

export function Timeline({
  reservations,
  properties,
  onClickRes,
  onAddRes,
  onQuote,
  onQuoteDates,
  onUpdateRes,
  isMobile,
  calView,
  setCalView,
  offset,
  setOffset,
  highlightStatus,
  tarifas = [],
  cierres = [], // habitaciones cerradas
  onCierre, // abre la ventana de cerrar / reabrir
}) {
  const NCOLS = isMobile ? 45 : 70,
    COL = 60,
    ROW = 62,
    LABEL = 70,
    SH = 4;
  // BORRAMOS EL const [offset, setOffset] = useState(-2);
  const [drag, setDrag] = useState(null);
  const [dConf, setDConf] = useState(null);
  const [tooltip, setTooltip] = useState(null);
  const [estSel, setEstSel] = useState(null); // estadía con cambio de habitación que se tocó: se marcan todas sus barras
  const [antes, setAntes] = useState(null); // marquita "se fue antes": lista de reservas de ese día
  const [hdrDrag, setHdrDrag] = useState(null);
  const [gridEl, setGridEl] = useState(null);
  // Días tocados en la fila de arriba: { a, b } (noches, incluidas). Sin tocar = esta noche.
  // Las habitaciones libres TODAS esas noches se resaltan en la columna de la izquierda.
  const [sel, setSel] = useState(null);
  const hdrTap = useRef(null);
  const lastTouch = useRef(0); // último toque con el dedo (para ignorar el clic de mouse que llega después) // dónde empezó el toque en la fila de los días (toque vs. deslizar)

  // ── Arrastre de reservas ──
  // En el celular: mantener apretada la barra (350 ms) la "levanta"; recién ahí se arrastra.
  // Deslizar sin esperar mueve el calendario como siempre. En la compu: arrastrar con el mouse.
  const dragRef = useRef(null); // arrastre en curso (lo mismo que `drag`, pero siempre al día)
  const pressRef = useRef(null); // toque largo o clic esperando que empiece el arrastre
  const scrollRef = useRef(null); // el recuadro que se desliza a los costados
  const headRef = useRef(null); // fila de los días (para saber dónde empiezan las habitaciones)
  const pillRef = useRef(null); // cartelito que sigue al dedo
  const tapRef = useRef(null); // dónde empezó el toque (para no confundir deslizar con doble toque)
  const noClickUntil = useRef(0); // al soltar una barra, que no se abra la reserva
  const auto = useRef({ v: 0, raf: 0, x: 0, y: 0 }); // desplazamiento solo cerca de los bordes
  const fn = useRef({}); // funciones del arrastre con los datos de este render
  const navAnim = useRef(0); // animación de los botones 7d

  // ── Deslizar sin límite, hacia atrás y hacia adelante ──
  // El recuadro que se desliza mide SPAN días hacia cada lado de hoy (5 años), pero solo se
  // dibujan NCOLS días (`offset` = primer día dibujado), ubicados en su lugar con un margen.
  // Al deslizar, cuando lo que se ve se acerca al borde de lo dibujado, se dibujan otros días
  // en su lugar. La posición del deslizamiento NUNCA se corrige: el iPhone no lo acepta
  // mientras hay dedo o envión, y eso hacía parpadear y saltar el calendario.
  const SPAN = 1825,
    PAD = 14, // días dibujados antes del día pedido desde afuera
    MARGIN = 8; // días de margen antes de dibujar otros
  const wrapRef = useRef(null); // el ancho completo (no se mueve cuando cambian los días dibujados)
  const ownOff = useRef(null); // último offset que puso el calendario (lo distinto viene de afuera: Hoy, Inicio, guardar)
  const pendLeft = useRef(null); // desplazamiento a aplicar cuando se dibuje
  const lastLeft = useRef(0); // dónde quedó el deslizamiento (para volver de Lista a Timeline)
  const lastView = useRef(calView);
  const setOff = (v) =>
    setOffset((o) => {
      const n = typeof v === 'function' ? v(o) : v;
      ownOff.current = n;
      return n;
    });
  useLayoutEffect(() => {
    if (ownOff.current !== offset) {
      // Pedido de afuera: ese día queda a la izquierda
      ownOff.current = offset - PAD;
      pendLeft.current = (offset + SPAN) * COL;
      setOffset(offset - PAD);
      return;
    }
    const sc = scrollRef.current;
    // Volver de Lista a Timeline: la grilla nueva arranca en 0; dejarla donde estaba
    if (sc && pendLeft.current == null && lastView.current !== calView && sc.scrollLeft === 0) pendLeft.current = lastLeft.current;
    lastView.current = calView;
    if (sc && pendLeft.current != null) {
      sc.scrollLeft = pendLeft.current;
      lastLeft.current = pendLeft.current;
      pendLeft.current = null;
    }
  }, [offset, calView]);
  // El resaltado de habitaciones libres habla de una noche (hoy o los días tocados). Si al deslizar
  // esa noche queda fuera de la vista, se apaga: si no, parece que son las libres de lo que se está mirando.
  const [nightOut, setNightOut] = useState(false);
  const checkNight = () => {
    const sc = scrollRef.current;
    if (!sc || pendLeft.current != null) return;
    const hoy = fmt(TODAY);
    const from = (diffDays(hoy, sel ? sel.a : hoy) + SPAN) * COL,
      to = (diffDays(hoy, sel ? sel.b : hoy) + 1 + SPAN) * COL;
    const L = sc.scrollLeft,
      R = L + sc.clientWidth - LABEL;
    setNightOut(Math.min(to, R) - Math.max(from, L) < COL / 2);
  };
  useLayoutEffect(() => {
    checkNight();
    window.addEventListener('resize', checkNight);
    return () => window.removeEventListener('resize', checkNight);
  }, [sel, offset, calView]);
  // Volver a hoy deslizando o con el botón: un toque de vibración cuando la columna de hoy entra entera
  // (y no se repite hasta que haya salido del todo)
  const hoyFuera = useRef(false);
  const [hoyLejos, setHoyLejos] = useState(false); // lo mismo, para dibujar el interruptor del iPhone
  const checkHoy = (sc) => {
    const x = SPAN * COL - sc.scrollLeft; // dónde empieza la columna de hoy en lo que se ve
    const W = sc.clientWidth - LABEL;
    if (x + COL <= 0 || x >= W) {
      hoyFuera.current = true;
      setHoyLejos(true);
    }
    else if (hoyFuera.current && x >= -1 && x + COL <= W + 1) {
      hoyFuera.current = false;
      setHoyLejos(false);
      if (!dragRef.current) toque();
    }
  };
  const onGridScroll = () => {
    const sc = scrollRef.current;
    if (!sc || pendLeft.current != null) return;
    checkNight();
    checkHoy(sc);
    lastLeft.current = sc.scrollLeft;
    const v = Math.floor(sc.scrollLeft / COL) - SPAN; // primer día a la vista
    const vis = Math.ceil((sc.clientWidth - LABEL) / COL);
    const o = ownOff.current;
    if (v >= o + MARGIN && v + vis <= o + NCOLS - MARGIN) return;
    const n = v - Math.max(MARGIN, Math.floor((NCOLS - vis) / 2));
    if (n !== o) flushSync(() => setOff(n));
  };
  useEffect(() => {
    if (!gridEl) return;
    // Escuchas propias (no pasivas): así el arrastre puede frenar el desplazamiento de la página.
    const tm = (e) => {
      const t = e.touches[0];
      if (!t) return;
      const p = pressRef.current;
      if (p && !dragRef.current) {
        // Se movió antes de levantar la barra: es un deslizamiento normal
        if (Math.hypot(t.clientX - p.x, t.clientY - p.y) > 8) {
          clearTimeout(p.timer);
          pressRef.current = null;
        }
        return;
      }
      if (dragRef.current) {
        if (e.cancelable) e.preventDefault();
        fn.current.move(t.clientX, t.clientY);
      }
    };
    const te = (e) => {
      if (pressRef.current) {
        clearTimeout(pressRef.current.timer);
        pressRef.current = null;
      }
      if (dragRef.current) fn.current.end(e.type === 'touchcancel');
    };
    const cm = (e) => {
      if (pressRef.current || dragRef.current) e.preventDefault();
    };
    gridEl.addEventListener('touchmove', tm, { passive: false });
    gridEl.addEventListener('touchend', te);
    gridEl.addEventListener('touchcancel', te);
    gridEl.addEventListener('contextmenu', cm);
    return () => {
      gridEl.removeEventListener('touchmove', tm);
      gridEl.removeEventListener('touchend', te);
      gridEl.removeEventListener('touchcancel', te);
      gridEl.removeEventListener('contextmenu', cm);
    };
  }, [gridEl]);

  useEffect(
    () => () => {
      if (pressRef.current) clearTimeout(pressRef.current.timer);
      cancelAnimationFrame(auto.current.raf);
      cancelAnimationFrame(navAnim.current);
    },
    []
  );

  // (va antes del return de la vista lista: los hooks siempre en el mismo orden)
  // Que las tarifas entren en un renglón en cualquier celular: si no entran, la letra se achica un poco (mín. 10 px)
  const ratesRef = useRef(null);
  useLayoutEffect(() => {
    const fit = () => {
      const el = ratesRef.current;
      if (!el) return;
      el.style.fontSize = '';
      let fs = parseFloat(getComputedStyle(el).fontSize);
      while (el.scrollWidth > el.clientWidth + 0.5 && fs > 10) {
        fs -= 0.5;
        el.style.fontSize = fs + 'px';
      }
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [tarifas, sel, calView, nightOut]);

  if (calView === 'lista')
    return (
      <div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 16,
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <h2 style={TITLE}>Calendario</h2>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <ViewSwitch view="lista" setView={setCalView} />
            {onQuote && <QuoteButton onClick={onQuote} style={{ marginRight: 6, padding: '5px 12px' }} />}
            <button onClick={() => onAddRes()} style={ADD_BTN}>
              <Icon name="plus" size={16} strokeWidth={2.5} />
              Reserva
            </button>
          </div>
        </div>
        <TimelineMobile
          reservations={reservations}
          properties={properties}
          onClickRes={onClickRes}
          onAddRes={onAddRes}
          onQuote={onQuote}
          highlightStatus={highlightStatus}
          cierres={cierres}
          onCierre={onCierre}
        />
        {onCierre && <CerrarBtn onClick={() => onCierre({ inicio: null })} />}
      </div>
    );

  const days = Array.from({ length: NCOLS }, (_, i) =>
    addDays(TODAY, offset + i)
  );
  const getCellBg = (d) => {
    const dow = new Date(d).getDay();
    const isPast = parseD(fmt(d)) < parseD(fmt(TODAY));
    if (fmt(d) === fmt(TODAY)) return 'var(--acc-soft)'; 
    if (isPast) return 'var(--bg)'; 
    if (dow === 0 || dow === 6) return 'var(--c-F5F3FF)';
    return 'var(--card)';
  };
  const rows = [];
  properties.forEach((p) => {
    if (p.type === 'hostel')
      ROOMS.forEach((r) => rows.push({ type: 'room', prop: p, room: r }));
    else rows.push({ type: 'prop', prop: p });
  });

  // ── Libres esas noches ──
  const nightsSel = [];
  if (sel) for (let d = sel.a; d <= sel.b; d = fmt(addDays(parseD(d), 1))) nightsSel.push(d);
  else nightsSel.push(fmt(TODAY));
  const n0 = nightsSel[0],
    nEnd = fmt(addDays(parseD(nightsSel[nightsSel.length - 1]), 1)); // día de salida
  const rowRes = (row) =>
    reservations.filter(
      (r) =>
        r.propertyId === row.prop.id &&
        (row.type !== 'room' || r.room === row.room.id) &&
        r.status !== 'cancelada' &&
        r.deleted !== true
    );
  const freeInfo = rows.map((row) => {
    const rs = rowRes(row);
    const closed = row.type === 'room' && cierresEntre(row.room.id, n0, nEnd).length > 0;
    const free = !closed && !rs.some((r) => r.checkIn < nEnd && r.checkOut > n0);
    // Alguien sale esa mañana con late check-out: libre desde esa hora
    const lt = free ? rs.find((r) => r.checkOut === n0 && lateHour(r)) : null;
    return { free, closed, late: lt ? lateHour(lt) : '' };
  });
  const freeRows = rows.filter((_, i) => freeInfo[i].free);
  const freeNames = freeRows.map((r) => (r.type === 'room' ? r.room.name : r.prop.name));
  // Tarifas base (2 personas) de esa noche, una por tipo: "Hab. 1, 2 y 5: $1,290 | 3: $1,390 | 4: $1,100…"
  // ("Hab." solo en la primera, para que entre en un renglón del celular).
  const rateParts = tarifas.length
    ? ROOM_TYPES.map((t) => {
        const { price } = nightPrice(n0, t.id, tarifas);
        return { k: t.id, label: listY(t.rooms.map((r) => r.replace(/^P/, ''))), price: price ? '$' + price.toLocaleString('es-MX') : 'n/a' };
      })
    : [];
  const freeCap = freeRows.reduce((t, r) => t + (r.type === 'room' ? r.room.maxGuests : 0), 0);
  const lit = freeInfo.map((f) => !nightOut && f.free); // resaltadas en la columna
  const selKey = sel ? `${sel.a}_${sel.b}` : 'hoy';
  // Tocar días: uno = esa noche; otro = de una a otra; otro más = empieza de nuevo; el mismo = vuelve a hoy
  const tapDay = (s) =>
    setSel((p) => {
      if (!p) return { a: s, b: s };
      if (p.a === p.b) {
        if (s === p.a) return null;
        return s < p.a ? { a: s, b: p.a } : { a: p.a, b: s };
      }
      return { a: s, b: s };
    });
  const dayAtX = (cx) => {
    const sc = scrollRef.current;
    if (!gridEl || !sc) return null;
    if (cx < sc.getBoundingClientRect().left + LABEL) return null; // la columna de las habitaciones
    const i = Math.floor((cx - gridEl.getBoundingClientRect().left - LABEL) / COL);
    return i >= 0 && i < NCOLS ? fmt(addDays(TODAY, offset + i)) : null;
  };
  const tapAt = (cx) => {
    const d = dayAtX(cx);
    if (d) tapDay(d);
  };

  const getBlocks = (row) => {
    const pid = row.prop.id;
    const fn =
      row.type === 'room'
        ? (r) =>
            r.propertyId === pid &&
            r.room === row.room.id &&
            r.status !== 'cancelada'
        : (r) => r.propertyId === pid && r.status !== 'cancelada';
    const all = reservations.filter(fn);
    const ws = addDays(TODAY, offset),
      we = addDays(TODAY, offset + NCOLS);
    return all
      .map((r) => {
        if (mismoDia(r)) return null; // llegó y se fue el mismo día: va como marquita, no como barra
        if (parseD(r.checkOut) <= ws || parseD(r.checkIn) >= we) return null;
        const cutLeft = parseD(r.checkIn) < ws;
        const cutRight = parseD(r.checkOut) > we;
        const cs = Math.max(0, diffDays(fmt(ws), r.checkIn)),
          ce = Math.min(NCOLS, diffDays(fmt(ws), r.checkOut));
        const pxL = cs * COL + (cutLeft ? 0 : COL / 2);
        const pxR = ce * COL + (cutRight ? COL : COL / 2);

        return {
          ...r,
          colStart: cs,
          width: ce - cs,
          pxL,
          pxR,
          cutLeft,
          cutRight,
        };
      })
      .filter(Boolean);
  };

  // Levanta la barra: desde acá la reserva sigue al dedo (o al mouse)
  const beginDrag = (cx, cy, r, row) => {
    if (!gridEl || !wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const room = row.type === 'room' ? row.room.id : '';
    const d = {
      id: r.id,
      guestName: r.guestName,
      status: r.status,
      orig: { checkIn: r.checkIn, checkOut: r.checkOut, propId: row.prop.id, room },
      nights: diffDays(r.checkIn, r.checkOut),
      // dónde se agarró, medido dentro de la grilla (así no importa si se desliza el calendario)
      startGX: cx - rect.left,
      startCX: cx,
      delta: 0,
      origRowIdx: rows.indexOf(row),
      currentRowIdx: rows.indexOf(row),
      newPropId: row.prop.id,
      newRoom: room,
      newCheckIn: r.checkIn,
      newCheckOut: r.checkOut,
      conflicts: [],
    };
    dragRef.current = d;
    auto.current.x = cx;
    auto.current.y = cy;
    setTooltip(null);
    setHdrDrag(null);
    setDrag(d);
    placePill(cx, cy);
  };

  // El cartelito va arriba del dedo (si no, el dedo lo tapa); se mueve sin redibujar el calendario
  const placePill = (cx, cy) => {
    const el = pillRef.current;
    if (!el) return;
    const half = Math.min(150, window.innerWidth / 2 - 8);
    const x = Math.max(half + 8, Math.min(window.innerWidth - half - 8, cx));
    el.style.transform = `translate(${x}px, ${Math.max(8, cy - 92)}px) translateX(-50%)`;
  };

  const moveDrag = (cx, cy) => {
    const d = dragRef.current;
    if (!d || !gridEl) return;
    auto.current.x = cx;
    auto.current.y = cy;
    placePill(cx, cy);
    const rect = gridEl.getBoundingClientRect();
    const wl = wrapRef.current ? wrapRef.current.getBoundingClientRect().left : rect.left;
    const delta = Math.round((cx - wl - d.startGX) / COL);
    const top = rect.top + (headRef.current ? headRef.current.offsetHeight : 36);
    const ri = Math.max(0, Math.min(rows.length - 1, Math.floor((cy - top) / ROW)));
    autoScroll(cx, d.startCX);
    if (delta === d.delta && ri === d.currentRowIdx) return;
    const nr = rows[ri];
    const npid = nr.prop.id;
    const nroom = nr.type === 'room' ? nr.room.id : '';
    const nci = fmt(addDays(parseD(d.orig.checkIn), delta));
    const nco = fmt(addDays(parseD(nci), d.nights));
    const nd = {
      ...d,
      delta,
      currentRowIdx: ri,
      newPropId: npid,
      newRoom: nroom,
      newCheckIn: nci,
      newCheckOut: nco,
      conflicts: findConflicts(reservations, npid, nroom, nci, nco, d.id),
    };
    dragRef.current = nd;
    setDrag(nd);
    if (window.navigator && window.navigator.vibrate) window.navigator.vibrate(8);
  };

  // Cerca del borde, el calendario se desliza solo para llevar la reserva más lejos
  // Solo si el dedo fue hacia ese borde: levantar una barra que ya está en el borde no desliza nada.
  const autoScroll = (cx, sx) => {
    const sc = scrollRef.current;
    if (!sc) return;
    const sr = sc.getBoundingClientRect();
    const L = sr.left + LABEL + 24,
      R = sr.right - 30;
    let v = 0;
    if (cx < L && sx - cx > 12 && sc.scrollLeft > 0) v = -Math.min(14, (L - cx) / 3 + 3);
    else if (cx > R && cx - sx > 12 && sc.scrollLeft < sc.scrollWidth - sc.clientWidth)
      v = Math.min(14, (cx - R) / 3 + 3);
    auto.current.v = v;
    if (v && !auto.current.raf) {
      const step = () => {
        const a = auto.current;
        if (!a.v || !dragRef.current) {
          a.raf = 0;
          return;
        }
        sc.scrollLeft += a.v;
        fn.current.move(a.x, a.y);
        a.raf = requestAnimationFrame(step);
      };
      auto.current.raf = requestAnimationFrame(step);
    }
  };

  const endDrag = (cancel) => {
    const d = dragRef.current;
    dragRef.current = null;
    auto.current.v = 0;
    cancelAnimationFrame(auto.current.raf);
    auto.current.raf = 0;
    setDrag(null);
    noClickUntil.current = Date.now() + 450;
    if (cancel || !d) return;
    const ch =
      d.newCheckIn !== d.orig.checkIn ||
      d.newPropId !== d.orig.propId ||
      d.newRoom !== d.orig.room;
    if (ch) setDConf({ ...d, dragConflicts: d.conflicts.length ? d.conflicts : undefined });
  };
  fn.current = { move: moveDrag, end: endDrag };

  // Toque en la barra: espera el toque largo para levantarla
  const pressBar = (e, r, row) => {
    if (e.touches.length > 1) return;
    const t = e.touches[0];
    const x = t.clientX,
      y = t.clientY;
    if (pressRef.current) clearTimeout(pressRef.current.timer);
    const timer = setTimeout(() => {
      pressRef.current = null;
      beginDrag(x, y, r, row);
      if (window.navigator && window.navigator.vibrate) window.navigator.vibrate(30);
    }, 350);
    pressRef.current = { timer, x, y };
  };

  // Mouse: el arrastre empieza recién al moverse unos píxeles (un clic simple abre la reserva)
  const mouseBar = (e, r, row) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setTooltip(null);
    const sx = e.clientX,
      sy = e.clientY;
    const mm = (ev) => {
      if (!dragRef.current) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
        beginDrag(sx, sy, r, row);
      }
      fn.current.move(ev.clientX, ev.clientY);
    };
    const mu = () => {
      window.removeEventListener('mousemove', mm);
      window.removeEventListener('mouseup', mu);
      if (dragRef.current) fn.current.end(false);
    };
    window.addEventListener('mousemove', mm);
    window.addEventListener('mouseup', mu);
  };

  // Botones 7d: el calendario se desliza (arranca suave, acelera y frena de a poco) en vez de saltar.
  const slideDays = (n) => {
    const sc = scrollRef.current;
    if (!sc) return;
    cancelAnimationFrame(navAnim.current);
    const from = sc.scrollLeft,
      to = from + n * COL;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      sc.scrollLeft = to;
      return;
    }
    const T = 520;
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / T);
      sc.scrollLeft = from + (to - from) * ease(t);
      if (t < 1) navAnim.current = requestAnimationFrame(step);
    };
    navAnim.current = requestAnimationFrame(step);
  };

  const irAHoy = () => {
    // Hoy queda a la izquierda (con 2 días antes); si está lejos, va directo
    const sc = scrollRef.current;
    if (!sc) return;
    cancelAnimationFrame(navAnim.current);
    const left = (SPAN - 2) * COL;
    // Si venía con envión, primero se frena (si no, el iPhone sigue de largo)
    sc.style.overflowX = 'hidden';
    setTimeout(() => {
      sc.style.overflowX = 'auto';
      if (Math.abs(sc.scrollLeft - left) > 30 * COL) sc.scrollLeft = left;
      else sc.scrollTo({ left, behavior: 'smooth' });
    }, 80);
  };

  // Deslizar la fila de los días (y en la compu, toda la grilla con el mouse) cambia las fechas
  const onMove = (e) => {
    if (!hdrDrag) return;
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    if (scrollRef.current) scrollRef.current.scrollLeft = hdrDrag.startLeft - (cx - hdrDrag.startX);
  };
  const endPan = () => setHdrDrag(null);

  const confDrag = (nci, nco, npid, nr) => {
    const confs = findConflicts(reservations, npid, nr, nci, nco, dConf.id);
    if (confs.length > 0) {
      setDConf((d) => ({ ...d, dragConflicts: confs }));
      return;
    }
    if (onUpdateRes)
      onUpdateRes(dConf.id, {
        checkIn: nci,
        checkOut: nco,
        propertyId: npid,
        room: nr,
      });
    setDConf(null);
  };

  const newCI = dConf?.newCheckIn;
  const newCO = dConf
    ? fmt(
        addDays(
          parseD(dConf.newCheckIn),
          diffDays(dConf.orig.checkIn, dConf.orig.checkOut)
        )
      )
    : null;
  return (
    <div
      onMouseMove={onMove}
      onMouseUp={endPan}
      onMouseLeave={endPan}
      onTouchMove={onMove}
      onTouchEnd={endPan}
      // Sin selección de texto ni el menú del toque largo (iPhone y Android)
      style={{
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      {/* ESTILOS DE ANIMACIÓN DE PULSO VERDE */}
      <style>{timelineCss}</style>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 20,
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        {/* GRUPO IZQUIERDO: Título y Vistas */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <h2 style={TITLE}>Calendario</h2>
          <ViewSwitch view="timeline" setView={setCalView} />
        </div>

        {/* GRUPO DERECHO: Navegación de Fechas y Acción Principal */}
        <div
          style={{
            display: 'flex',
            gap: 12,
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          {/* Navegador de fechas estilo "Píldora Unida" */}
          <div
            style={{
              display: 'flex',
              background: 'var(--fill)',
              borderRadius: 10,
              padding: 2,
              gap: 2,
            }}
          >
            <button
              onClick={() => slideDays(-7)}
              aria-label="7 días antes"
              style={NAV_BTN}
            >
              <Icon name="chevL" size={16} strokeWidth={2.5} />7d
            </button>
            {/* En iPhone, lejos de hoy, el botón da un toque de vibración */}
            <ConToque on={hoyLejos} onTap={irAHoy}>
              <button
                onClick={irAHoy}
                style={{ ...NAV_BTN, background: 'var(--card)', color: 'var(--acc)', fontWeight: 700, boxShadow: '0 1px 3px rgba(0,0,0,.12)' }}
              >
                Hoy
              </button>
            </ConToque>
            <button
              onClick={() => slideDays(7)}
              aria-label="7 días después"
              style={NAV_BTN}
            >
              7d<Icon name="chev" size={16} strokeWidth={2.5} />
            </button>
          </div>

          {/* Botón de Acción Principal */}
          {onQuote && <QuoteButton onClick={onQuote} style={{ marginRight: 6, borderRadius: 10 }} />}
          <button onClick={() => onAddRes()} style={ADD_BTN}>
              <Icon name="plus" size={16} strokeWidth={2.5} />
              Reserva
            </button>
        </div>
      </div>
      {/* Qué está libre esas noches, en palabras */}
      <div className="tl-libres">
        <div className="tl-libres-top">
          <span className="tl-libres-dot" />
          <div key={selKey} className="tl-libres-txt">
            <b>{!sel ? 'Esta noche' : sel.a === sel.b ? cap1(oneDay(sel.a)) : `${cap1(dayRange(sel.a, sel.b))} inclusive`}</b>
            {' · '}
            {freeNames.length
              ? freeNames.length === rows.length
                ? `todo libre (lugar para ${freeCap})`
                : `${freeNames.length === 1 ? 'libre' : 'libres'}: ${listY(freeNames)} (lugar para ${freeCap})`
              : sel && nightsSel.length > 1
              ? 'ninguna habitación libre todas esas noches'
              : 'todo ocupado'}
          </div>
        </div>
        {/* Abajo siempre el mismo alto: la grilla no se mueve al tocar días */}
        <div className={`tl-libres-bottom${!sel && !nightOut && rateParts.length ? ' con-tarifas' : ''}`}>
          {!sel && !nightOut && rateParts.length > 0 ? (
            <div ref={ratesRef} className="tl-libres-rates" aria-label="Tarifas de esta noche para 2 personas">
              {rateParts.map((r, i) => (
                <span key={r.k}>
                  {i > 0 && <i>|</i>}
                  {i === 0 && 'Hab. '}
                  {r.label}: <b>{r.price}</b>
                </span>
              ))}
            </div>
          ) : (
          <div className="tl-libres-hint">
            {!sel && nightOut
              ? 'Tocá un día para ver qué hay libre esa noche.'
              : !sel
              ? 'Tocá los días de arriba para ver otras fechas.'
              : sel.a === sel.b
              ? 'Tocá otro día para sumar.'
              : 'Tocá un día para reiniciar.'}
          </div>
          )}
          {sel && onQuoteDates && freeNames.length > 0 && (
            <button className="tl-libres-btn" onClick={() => onQuoteDates(n0, nEnd)}>
              {ic('calculator', 13)}Cotizar
            </button>
          )}
          {sel && (
            <button className="tl-libres-x" aria-label="Volver a esta noche" onClick={() => setSel(null)}>
              <Icon name="close" size={12} strokeWidth={2.5} />
              Hoy
            </button>
          )}
        </div>
      </div>
      <div
        id="calendario-scroll"
        ref={scrollRef}
        onScroll={onGridScroll}
        style={{
          overflowX: 'auto',
          borderRadius: 'var(--r-card)',
          boxShadow: 'var(--shadow)',
          background: 'var(--card)',
          cursor: drag ? 'grabbing' : hdrDrag ? 'grabbing' : 'grab',
        }}
      >
        <div ref={wrapRef} style={{ width: LABEL + COL * SPAN * 2 }}>
        <div
          ref={(el) => setGridEl(el)}
          style={{ width: LABEL + COL * NCOLS, marginLeft: (offset + SPAN) * COL, position: 'relative' }}
          onMouseDown={(e) => {
            e.preventDefault();
            const cx = e.touches ? e.touches[0].clientX : e.clientX;
            tapRef.current = { x: cx, y: e.clientY, mx: cx };
            setHdrDrag({ startX: cx, startLeft: scrollRef.current ? scrollRef.current.scrollLeft : 0 });
          }}
          onTouchStart={(e) => {
            // Con el dedo, la grilla se desliza sola (nativo); solo se anota dónde empezó el toque
            const t = e.touches[0];
            tapRef.current = { x: t.clientX, y: t.clientY };
          }}
        >
          <div
            ref={headRef}
            onTouchStart={(e) => {
              const cx = e.touches[0].clientX;
              hdrTap.current = { x: cx, y: e.touches[0].clientY };
              setHdrDrag({ startX: cx, startLeft: scrollRef.current ? scrollRef.current.scrollLeft : 0 });
            }}
            onTouchEnd={(e) => {
              // Toque (sin deslizar) en un día: elige esa noche
              const t = e.changedTouches[0],
                s0 = hdrTap.current;
              hdrTap.current = null;
              lastTouch.current = Date.now();
              if (t && s0 && Math.hypot(t.clientX - s0.x, t.clientY - s0.y) < 8) {
                if (e.cancelable) e.preventDefault(); // sin el clic de mouse que el celular manda después
                tapAt(t.clientX);
              }
            }}
            onMouseUp={(e) => {
              if (Date.now() - lastTouch.current < 800) return; // ya lo atendió el toque
              if (hdrDrag && Math.abs(e.clientX - hdrDrag.startX) < 5) tapAt(e.clientX);
            }}
            style={{
              display: 'flex',
              borderBottom: '1px solid var(--line)',
              position: 'sticky',
              top: 0,
              zIndex: 20,
              background: 'var(--inset)',
              cursor: hdrDrag ? 'grabbing' : 'grab',
              touchAction: 'none',
            }}
          >
            <div
              style={{
                width: LABEL,
                flexShrink: 0,
                padding: '8px 14px',
                fontSize: 13,
                fontWeight: 800,
                color: 'var(--ink-2)',
                borderRight: '1px solid var(--line)',
                cursor: 'default',
                position: 'sticky',
                left: 0,
                background: 'var(--inset)',
                zIndex: 30,
              }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              Itzé
            </div>
            {days.map((d, i) => {
              const it = fmt(d) === fmt(TODAY),
                dow = d.getDay();
              const isPast = parseD(fmt(d)) < parseD(fmt(TODAY)); 
              const ds = fmt(d);
              const on = !!sel && ds >= sel.a && ds <= sel.b; // día tocado
              const first = on && ds === sel.a,
                last = on && ds === sel.b;

              return (
                <div
                  key={i}
                  style={{
                    width: COL,
                    flexShrink: 0,
                    // Hoy un poco más alto: la fila de días crece unos píxeles para que entre el recuadro grande
                    padding: it ? '10px 2px' : '5px 2px',
                    textAlign: 'center',
                    borderRight: '1px solid var(--line)',
                    background: it ? 'var(--hoy-col)' : on ? 'var(--c-DCFCE7)' : getCellBg(d),
                    transition: 'background-color .3s ease',
                    pointerEvents: 'none',
                    position: it || on ? 'relative' : undefined,
                    zIndex: it ? 2 : undefined,
                  }}
                >
                  {/* Día tocado: franja verde abajo (no pinta la columna, para no confundirlo con hoy) */}
                  {on && (
                    <div
                      key={selKey}
                      className="tl-sel"
                      style={{
                        left: first ? 6 : 0,
                        right: last ? 6 : 0,
                        borderTopLeftRadius: first ? 3 : 0,
                        borderBottomLeftRadius: first ? 3 : 0,
                        borderTopRightRadius: last ? 3 : 0,
                        borderBottomRightRadius: last ? 3 : 0,
                        animationDelay: `${diffDays(sel.a, ds) * 35}ms`,
                      }}
                    />
                  )}
                  {/* Hoy: un recuadro más grande que pisa un poco los días de al lado, para ubicarlo de un vistazo */}
                  {it && (
                    <div
                      style={{
                        position: 'absolute',
                        top: 3,
                        bottom: 3,
                        left: -7,
                        right: -7,
                        borderRadius: 12,
                        background: 'var(--c-DBEAFE)',
                        border: '1px solid var(--acc)',
                        boxShadow: '0 4px 12px rgba(37,99,235,.25)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--acc)',
                        lineHeight: 1.15,
                      }}
                    >
                      <div style={{ fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase' }}>{DAYS[dow]}</div>
                      <div style={{ fontSize: 17, fontWeight: 800 }}>{d.getDate()}</div>
                      <div style={{ fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase' }}>{MONTHS[d.getMonth()]}</div>
                    </div>
                  )}
                  <div
                    style={{
                      fontSize: 9,
                      color: it ? 'var(--acc)' : isPast ? 'var(--handle)' : 'var(--mut)',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                    }}
                  >
                    {DAYS[dow]}
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: it || on ? 800 : 500,
                      color: it
                    ? 'var(--acc)'
                    : on
                    ? 'var(--c-15803D)'
                    : isPast
                    ? 'var(--mut)'
                    : dow === 0 || dow === 6
                    ? 'var(--c-8B5CF6)' 
                    : 'var(--ink-2)',
                    }}
                  >
                    {d.getDate()}
                  </div>
                  <div
                    style={{
                      fontSize: 9,
                      color: it ? 'var(--acc)' : isPast ? 'var(--handle)' : 'var(--mut)',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                    }}
                  >
                    {MONTHS[d.getMonth()]}
                  </div>
                </div>
              );
            })}
          </div>
          {rows.map((row, ri) => {
            const ilp = ri === 0 || rows[ri - 1].prop.id !== row.prop.id;
            const ilast =
              ri === rows.length - 1 || rows[ri + 1].prop.id !== row.prop.id;
            const pst = PS[row.prop._status] || PS.libre;
            const rk =
              row.type === 'room'
                ? `${row.prop.id}-${row.room.id}`
                : row.prop.id;
            const blocks = getBlocks(row);
            const ghost = drag && drag.currentRowIdx === ri ? drag : null;
            return (
              <div
                key={rk}
                style={{
                  display: 'flex',
                  borderBottom: ilast
                    ? '2px solid var(--handle)'
                    : '1px solid var(--line)',
                  position: 'relative',
                  height: ROW,
                }}
              >
               <div
                  style={{
                    width: LABEL,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    padding: '0 12px',
                    borderRight: '1px solid var(--line)',
                    background: row.type === 'room' ? 'var(--c-FAFAFA)' : 'var(--c-F3F4F6)',
                    zIndex: 25,
                    position: 'sticky',
                    left: 0,
                    borderLeft: `3px solid ${row.prop.color}`,
                  }}
                >
                  {/* Libre esas noches: recuadro verde, como el de hoy pero propio de cada habitación */}
                  <div
                    className={'tl-free' + (lit[ri] ? ' on' : '')}
                    style={{ transitionDelay: `${ri * 45}ms` }}
                  />
                  {row.type === 'room' ? (
                    <div style={{ width: '100%', position: 'relative', zIndex: 1 }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <span
                          style={{
                            fontSize: 13,
                            fontWeight: 800,
                            color: lit[ri] ? 'var(--c-15803D)' : 'var(--ink)',
                            transition: 'color .25s',
                          }}
                        >
                          {row.room.name}
                        </span>
                        <span
                          style={{
                            fontSize: 10,
                            color: 'var(--c-C4C4C4)',
                            fontWeight: 600,
                          }}
                        >
                          ≤{row.room.maxGuests}p
                        </span>
                      </div>
                      {lit[ri] && (
                        <div
                          key={selKey}
                          className="tl-free-txt"
                          style={{ animationDelay: `${ri * 45 + 120}ms` }}
                        >
                          {freeInfo[ri].late ? (
                            <>
                              {ic('clock', 9)}
                              {freeInfo[ri].late}
                            </>
                          ) : (
                            'libre'
                          )}
                        </div>
                      )}
                      {!nightOut && freeInfo[ri].closed && (
                        <div className="tl-free-txt" style={{ color: 'var(--mut)' }}>cerrada</div>
                      )}
                    </div>
                  ) : (
                    <div style={{ position: 'relative', zIndex: 1 }}>
                      <div
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: 'var(--ink)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          maxWidth: 130,
                        }}
                      >
                        {row.prop.emoji} {row.prop.name}
                      </div>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          color: pst.color,
                        }}
                      >
                        {pst.label}
                      </span>
                    </div>
                  )}
                </div>
                {days.map((d, i) => (
                  <div
                    key={i}
                    style={{
                      width: COL,
                      flexShrink: 0,
                      height: '100%',
                      borderRight: '1px solid var(--line)',
                      // Días tocados: la columna se pinta de verde suave (hoy queda azul)
                      background:
                        sel && fmt(d) >= sel.a && fmt(d) <= sel.b
                          ? 'var(--c-DCFCE7)'
                          : fmt(d) === fmt(TODAY)
                          ? 'var(--hoy-col)'
                          : getCellBg(d),
                      transition: 'background-color .3s ease',
                      transitionDelay: sel && fmt(d) >= sel.a && fmt(d) <= sel.b ? `${diffDays(sel.a, fmt(d)) * 35}ms` : '0ms',
                      cursor: hdrDrag ? 'grabbing' : 'cell',
                    }}
                    onDoubleClick={() => {
                      if (!drag && !hdrDrag) onAddRes(row.prop.id, fmt(d), row.type === 'room' ? { room: row.room.id } : null);
                    }}
                    onTouchEnd={(e) => {
                      if (drag || hdrDrag || Date.now() < noClickUntil.current) return;
                      const t = e.changedTouches[0],
                        s = tapRef.current;
                      // Fue un deslizamiento, no un toque
                      if (t && s && Math.hypot(t.clientX - s.x, t.clientY - s.y) > 10) {
                        e.currentTarget._lt = 0;
                        return;
                      }
                      const n = Date.now();
                      if (
                        e.currentTarget._lt &&
                        n - e.currentTarget._lt < 350
                      ) {
                        e.preventDefault();
                        onAddRes(row.prop.id, fmt(d), row.type === 'room' ? { room: row.room.id } : null);
                        e.currentTarget._lt = 0;
                      } else {
                        e.currentTarget._lt = n;
                      }
                    }}
                  />
                ))}
                {ghost && (() => {
                  // Dónde cae: misma cuenta que las barras (entra a mitad del día, sale a mitad del día)
                  const ci = diffDays(fmt(addDays(TODAY, offset)), ghost.orig.checkIn) + ghost.delta;
                  const co = ci + ghost.nights;
                  const cs = Math.max(0, ci),
                    ce = Math.min(NCOLS, co);
                  if (ce <= cs) return null;
                  const pxL = cs * COL + (ci < 0 ? 0 : COL / 2);
                  const pxR = ce * COL + (co > NCOLS ? COL : COL / 2);
                  const bad = ghost.conflicts.length > 0;
                  const bc = BLOCK_COLORS[ghost.status] || BLOCK_COLORS.por_llegar;
                  return (
                    <div
                      style={{
                        position: 'absolute',
                        top: 4,
                        height: ROW - 8,
                        left: LABEL + pxL + 2,
                        width: Math.max(8, pxR - pxL - 4),
                        borderRadius: 10,
                        background: bad ? 'var(--c-FEF2F2)' : bc.bg,
                        border: `2px ${bad ? 'dashed' : 'solid'} ${bad ? 'var(--red)' : 'var(--acc)'}`,
                        boxShadow: '0 8px 22px rgba(0,0,0,.25)',
                        color: bad ? 'var(--red)' : bc.text,
                        fontSize: 11,
                        fontWeight: 800,
                        display: 'flex',
                        alignItems: 'center',
                        padding: '0 10px',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        zIndex: 16,
                        pointerEvents: 'none',
                        transition: 'left .12s ease-out',
                      }}
                    >
                      {ghost.guestName}
                    </div>
                  );
                })()}
                {/* Cierres: barra gris rayada. No se arrastra; tocarla abre la ventana para cambiarla o reabrir */}
                {row.type === 'room' && cierres.filter((c) => c.habitacion === row.room.id).map((c) => {
                  const ws = fmt(addDays(TODAY, offset));
                  const a = diffDays(ws, c.desde), b = diffDays(ws, finDe(c));
                  if (b <= 0 || a >= NCOLS) return null;
                  const cutL = a < 0, cutR = b > NCOLS;
                  const pxL = Math.max(0, a) * COL + (cutL ? 0 : COL / 2);
                  const pxR = Math.min(NCOLS, b) * COL + (cutR ? 0 : COL / 2);
                  const txt = c.motivo ? `Cerrada · ${c.motivo}` : 'Cerrada';
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className="tl-cierre"
                      title={txt}
                      aria-label={`${row.room.name}: ${txt}`}
                      style={{
                        left: LABEL + pxL + 2, width: Math.max(8, pxR - pxL - 4), top: 6, height: ROW - 12,
                        borderRadius: `${cutL ? 0 : 8}px ${cutR ? 0 : 8}px ${cutR ? 0 : 8}px ${cutL ? 0 : 8}px`,
                        pointerEvents: drag ? 'none' : undefined,
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        // Deslizar la grilla con el mouse empezando en la barra no la abre
                        if (tapRef.current && tapRef.current.mx != null && Math.abs(e.clientX - tapRef.current.mx) > 5) return;
                        if (onCierre) onCierre({ cierre: c });
                      }}
                    >
                      <span>{ic('lock', 12)}{txt}</span>
                    </button>
                  );
                })}
                {/* Se fueron antes: marquita al mediodía de ese día. Con la noche vendida, solo el ícono al borde de la barra
                    de quien entró; si quedó libre, con texto. Tocarla cuenta qué pasó y lleva a esa reserva. */}
                {row.type === 'room' && (() => {
                  const ws = fmt(addDays(TODAY, offset));
                  const porDia = {};
                  rowRes(row).forEach((r) => { if (r.salidaAntes) (porDia[r.checkOut] = porDia[r.checkOut] || []).push(r); });
                  return Object.entries(porDia).map(([dia, list]) => {
                    const i = diffDays(ws, dia);
                    if (i < 0 || i >= NCOLS) return null;
                    const ocupada = rowRes(row).some((r) => r.checkIn <= dia && r.checkOut > dia) || cierresEntre(row.room.id, dia, fmt(addDays(parseD(dia), 1))).length > 0;
                    const nombre = list.length > 1 ? `salieron ${list.length}` : `salió ${(list[0].guestName || 'huésped').split(' ')[0]}`;
                    return (
                      <button key={'antes' + dia} type="button" className="tl-antes" aria-label={`${row.room.name}: ${list.map(textoMismoDia).join('. ')}`}
                        style={{
                          position: 'absolute', zIndex: 6, border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit',
                          top: ocupada ? 0 : 6, height: ocupada ? 30 : ROW - 12, left: LABEL + i * COL + COL / 2 + (ocupada ? -15 : 3), width: ocupada ? 30 : COL - 6,
                          pointerEvents: drag ? 'none' : undefined, display: 'flex', alignItems: ocupada ? 'flex-start' : 'center', justifyContent: 'center',
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (tapRef.current && tapRef.current.mx != null && Math.abs(e.clientX - tapRef.current.mx) > 5) return;
                          setTooltip(null);
                          setAntes(list);
                        }}>
                        {ocupada ? (
                          <span style={{ marginTop: 1, width: 19, height: 19, borderRadius: 10, background: 'var(--c-FEF3C7)', color: 'var(--c-92400E)', border: '1.5px solid var(--c-F59E0B)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>
                            <Icon name="checkOut" size={11} strokeWidth={2.6} />
                          </span>
                        ) : (
                          <span style={{ width: '100%', boxSizing: 'border-box', borderRadius: 8, padding: '4px 3px', background: 'var(--c-FEF3C7)', color: 'var(--c-92400E)', border: '1px dashed var(--c-F59E0B)', fontSize: 9, fontWeight: 700, lineHeight: 1.25, letterSpacing: '-.02em', whiteSpace: 'nowrap', overflow: 'hidden' }}>
                            Mismo día:<span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nombre}</span>
                          </span>
                        )}
                      </button>
                    );
                  });
                })()}
                {blocks.map((r) => {
                  const bc = BLOCK_COLORS[r.status] || BLOCK_COLORS.por_llegar;
                  const alerts = getAlerts(r);
                  const H = ROW - 12; 
                  const W = Math.max(4, r.pxR - r.pxL - 4);
                  const isDrag = drag && drag.id === r.id;
                  // Cambio de habitación: de dónde viene (antes del nombre) y a dónde va (en la punta)
                  const viene = vieneDe(reservations, r), va = vaA(reservations, r);
                  const cid = `c${r.id}`;
                  const tx = (r.cutLeft ? 8 : Math.min(14, W * 0.2) + 4) + (r.source === 'Booking' ? 4 : 0);

                  // Forma de la barra: puntas en ángulo (entra a la tarde, sale a la mañana) con las esquinas
                  // redondeadas, como el resto de la app. Si la estadía sigue fuera de lo que se ve, ese lado
                  // queda recto y sin redondear: la barra continúa.
                  const D = Math.min(10, W * 0.25);
                  const RAD = 6;
                  const shape = roundedShape([
                    [r.cutLeft ? 0 : D, 0, r.cutLeft ? 0 : RAD],
                    [W, 0, r.cutRight ? 0 : RAD],
                    [r.cutRight ? W : W - D, H, r.cutRight ? 0 : RAD],
                    [0, H, r.cutLeft ? 0 : RAD],
                  ]);

                  return (
                    <div
                      key={r.id}
                      style={{
                        position: 'absolute',
                        top: 6,
                        left: LABEL + r.pxL + 2,
                        width: W,
                        zIndex: isDrag ? 10 : (highlightStatus && r.status === highlightStatus ? 15 : 4),
                        opacity: isDrag ? 0.3 : 1,
                        pointerEvents: drag && !isDrag ? 'none' : undefined,
                        transition: 'opacity .15s',
                        animation: (highlightStatus && r.status === highlightStatus) ? 'pulseGreenBlock 0.8s ease-in-out 3' : 'none',
                      }}
                      onMouseEnter={(e) => {
                        if (!isMobile && !dragRef.current)
                          setTooltip({ r, x: e.clientX, y: e.clientY });
                      }}
                      onMouseLeave={() => setTooltip(null)}
                      onMouseMove={(e) => {
                        if (!isMobile && tooltip && !dragRef.current)
                          setTooltip({ r, x: e.clientX, y: e.clientY });
                      }}
                      onMouseDown={(e) => mouseBar(e, r, row)}
                      onTouchStart={(e) => pressBar(e, r, row)}
                      onContextMenu={(e) => e.preventDefault()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (dragRef.current || Date.now() < noClickUntil.current) return;
                        setEstSel(r.estadiaId || null);
                        onClickRes(r);
                      }}
                    >
                      {W > 12 ? (
                        <svg
                          width={W}
                          height={H}
                          style={{
                            display: 'block',
                            overflow: 'visible',
                            cursor: 'grab',
                            filter: 'drop-shadow(0 1px 3px rgba(0,0,0,.18))',
                          }}
                        >
                          <defs>
                            <clipPath id={cid}>
                              <path d={shape} />
                            </clipPath>
                          </defs>
                          <rect
                            x={0}
                            y={0}
                            width={W}
                            height={H}
                            fill={bc.bg}
                            clipPath={`url(#${cid})`}
                          />
                          {/* Avisos (saldo, etc.): rayitas abajo, dentro de la forma de la barra */}
                          {alerts.map((a, i) => (
                            <rect
                              key={a.key}
                              x={0}
                              y={H - SH * (alerts.length - i)}
                              width={W}
                              height={SH}
                              fill={a.color}
                              clipPath={`url(#${cid})`}
                            />
                          ))}
                          {/* NUEVA MARCA VISUAL BOOKING EN PC */}
                          {r.source === 'Booking' && (
                            <rect
                              x={0}
                              y={0}
                              width={r.cutLeft ? 6 : 8}
                              height={H}
                              fill="var(--acc)"
                              clipPath={`url(#${cid})`}
                            />
                          )}
                          <text
                            x={tx}
                            y={H / 2 - 2}
                            fontSize={10}
                            fontWeight={700}
                            fill={bc.text}
                            style={{
                              fontFamily: 'system-ui,sans-serif',
                              pointerEvents: 'none',
                            }}
                            clipPath={`url(#${cid})`}
                          >
                                                        {r.grupoId ? ic('link', 11, { marginRight: 3 }) : ''}{viene && W > 95 ? `${viene.room} → ` : r.estadiaId ? '⇄ ' : ''}
                            {r.guestName}
                            {r.companions?.length > 0
                              ? ` +${r.companions.length}`
                              : ''}{' '}
                            ({srcShort(r.source)})
                          </text>
                          {va && !r.cutRight && W > 95 && (
                            <g clipPath={`url(#${cid})`} style={{ pointerEvents: 'none' }}>
                              <rect x={W - D - 32} y={0} width={34 + D} height={H / 2 + 2} fill={bc.bg} />
                              <text x={W - D - 4} y={H / 2 - 2} textAnchor="end" fontSize={10.5} fontWeight={800} fill={bc.text} style={{ fontFamily: 'system-ui,sans-serif' }}>→ {va.room}</text>
                            </g>
                          )}
                          {r.estadiaId && r.estadiaId === estSel && <path d={shape} fill="none" stroke="var(--c-7C3AED)" strokeWidth={3} style={{ pointerEvents: 'none' }} />}
                          <text
                            x={tx}
                            y={H / 2 + 10}
                            fontSize={8}
                            fontWeight={600}
                            fill={bc.text}
                            style={{
                              fontFamily: 'system-ui,sans-serif',
                              pointerEvents: 'none',
                              opacity: 0.85,
                            }}
                            clipPath={`url(#${cid})`}
                          >
                            {fmtD(r.checkIn).slice(0, 5)} al{' '}
                            {fmtD(r.checkOut).slice(0, 5)}
                            {lateHour(r) ? <> · {ic('clock', 10, { marginRight: 2 })}Late {lateHour(r)}</> : ''}
                          </text>
                        </svg>
                      ) : (
                        <div
                          style={{
                            height: H,
                            borderRadius:
                              alerts.length > 0 ? '8px 8px 0 0' : '8px',
                            background: bc.bg,
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'center',
                            paddingLeft: 8,
                            overflow: 'hidden',
                            boxShadow: '0 1px 3px rgba(0,0,0,.15)',
                            cursor: 'grab',
                          }}
                        >
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              color: bc.text,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              pointerEvents: 'none',
                              lineHeight: '1.2',
                            }}
                          >
                                                        {r.grupoId ? ic('link', 11, { marginRight: 3 }) : ''}{viene && W > 95 ? `${viene.room} → ` : r.estadiaId ? '⇄ ' : ''}
                            {r.guestName} ({srcShort(r.source)})
                          </span>
                          <span
                            style={{
                              fontSize: 8,
                              fontWeight: 600,
                              color: bc.text,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              pointerEvents: 'none',
                              lineHeight: '1.2',
                              opacity: 0.85,
                            }}
                          >
                            {fmtD(r.checkIn).slice(0, 5)} al{' '}
                            {fmtD(r.checkOut).slice(0, 5)}
                            {lateHour(r) ? <> · {ic('clock', 10, { marginRight: 2 })}Late {lateHour(r)}</> : ''}
                          </span>
                        </div>
                      )}
                     {alerts.length > 0 && W <= 12 && (
                            <div
                              style={{
                                position: 'absolute',
                                bottom: 0,
                                left: 0,
                                width: '100%',
                                overflow: 'hidden',
                                borderRadius: '0 0 4px 4px',
                              }}
                            >
                              {alerts.map((a) => (
                                <div
                                  key={a.key}
                                  style={{ height: SH, background: a.color }}
                                />
                              ))}
                            </div>
                          )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        </div>
      </div>
      {onCierre && (
        <CerrarBtn onClick={() => onCierre({ inicio: sel ? { desde: sel.a, hasta: sel.b } : null })} />
      )}
      <div
        style={{
          marginTop: 14,
          display: 'flex',
          gap: 16,
          flexWrap: 'wrap',
          alignItems: 'center',
        }}
      >
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: 'var(--mut)',
            textTransform: 'uppercase',
            letterSpacing: 0.4,
          }}
        >
          Estado:
        </span>
        {Object.entries(BLOCK_COLORS).map(([k, v]) => (
          <div
            key={k}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11,
              color: 'var(--ink-2)',
            }}
          >
            <div
              style={{
                width: 14,
                height: 14,
                borderRadius: 3,
                background: v.bg,
              }}
            />
            {RS[k]?.label || k}
          </div>
        ))}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--ink-2)' }}>
          <div className="tl-cierre-muestra" />
          Cerrada
        </div>
        <span
          style={{
            fontSize: 11,
            fontWeight: 700,
            color: 'var(--mut)',
            textTransform: 'uppercase',
            letterSpacing: 0.4,
          }}
        >
          Alertas:
        </span>
        {ALERTS.map((a) => (
          <div
            key={a.key}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11,
              color: 'var(--ink-2)',
            }}
          >
            <div
              style={{
                width: 18,
                height: 4,
                borderRadius: 2,
                background: a.color,
              }}
            />
            {a.label}
          </div>
        ))}
      </div>
      {drag && (() => {
        const nr = rows[drag.currentRowIdx];
        const where = nr ? (nr.type === 'room' ? nr.room.name : nr.prop.name) : '';
        const moved =
          drag.newCheckIn !== drag.orig.checkIn ||
          drag.newPropId !== drag.orig.propId ||
          drag.newRoom !== drag.orig.room;
        const bad = drag.conflicts.length > 0;
        return (
          <div
            ref={(el) => {
              pillRef.current = el;
              if (el) placePill(auto.current.x, auto.current.y);
            }}
            style={{
              position: 'fixed',
              left: 0,
              top: 0,
              zIndex: 600,
              maxWidth: 300,
              background: bad ? 'var(--red)' : 'var(--tip)',
              color: '#fff',
              borderRadius: 14,
              padding: '8px 14px',
              boxShadow: '0 10px 30px rgba(0,0,0,.3)',
              pointerEvents: 'none',
              textAlign: 'center',
              lineHeight: 1.3,
              whiteSpace: 'nowrap',
            }}
          >
            <div style={{ fontSize: 13.5, fontWeight: 800 }}>
              {bad ? <>{ic('warning', 14)}{where} está {drag.conflicts.some((c) => c.cerrada) ? 'cerrada' : 'ocupada'}</> : moved ? <>{where} · {drag.nights} {drag.nights === 1 ? 'noche' : 'noches'}</> : 'Movela a otro día o habitación'}
            </div>
            <div style={{ fontSize: 12, fontWeight: 600, opacity: 0.85 }}>
              {dayShort(drag.newCheckIn)} → {dayShort(drag.newCheckOut)}
            </div>
          </div>
        );
      })()}
      {tooltip && (
        <div
          style={{
            position: 'fixed',
            left: Math.min(tooltip.x + 12, window.innerWidth - 220),
            top: Math.max(tooltip.y - 10, 8),
            zIndex: 500,
            background: 'var(--tip)',
            borderRadius: 10,
            padding: '10px 14px',
            boxShadow: '0 8px 32px rgba(0,0,0,.35)',
            width: 210,
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              fontWeight: 800,
              fontSize: 13,
              color: '#fff',
              marginBottom: 4,
            }}
          >
            {tooltip.r.guestName}
          </div>
          <div
            style={{
              fontSize: 11,
              color: 'rgba(255,255,255,.5)',
              marginBottom: 8,
            }}
          >
            {fmtD(tooltip.r.checkIn)} → {fmtD(tooltip.r.checkOut)} ·{' '}
            {diffDays(tooltip.r.checkIn, tooltip.r.checkOut)}n
          </div>
          {/* Se va mañana: abajito de las fechas, para prepararse */}
          {tooltip.r.status !== 'finalizada' && tooltip.r.checkOut === fmt(addDays(TODAY, 1)) && (
            <div style={{ fontSize: 12, fontWeight: 800, color: '#FCD34D', marginTop: -4, marginBottom: 8 }}>
              {ic('checkOut', 12)}Sale mañana
            </div>
          )}
          {tooltip.r.grupoId && (() => {
            const g = groupOf(reservations, tooltip.r);
            return g.length > 1 ? (
              <div style={{ fontSize: 11, fontWeight: 800, color: '#5EEAD4', marginBottom: 8 }}>
                {ic('link', 12)}Grupo de {g.length}: {g.map((m) => m.room).filter(Boolean).join(', ')}
              </div>
            ) : null;
          })()}
          {lateHour(tooltip.r) && (
            <div style={{ fontSize: 11, fontWeight: 800, color: '#A5B4FC', marginBottom: 8 }}>
              {ic('clock', 12)}Late check-out {lateHour(tooltip.r)}
            </div>
          )}
          {getAlerts(tooltip.r).map((a) => (
            <div
              key={a.key}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                fontSize: 11,
                marginBottom: 3,
              }}
            >
              <div
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 2,
                  background: a.color,
                  flexShrink: 0,
                }}
              />
              <span style={{ color: 'rgba(255,255,255,.85)', fontWeight: 600 }}>
                {a.key === 'notes' ? 'Tiene nota' : a.label}
              </span>
              {a.key === 'saldo' && (
                <span
                  style={{
                    color: '#FCA5A5',
                    marginLeft: 'auto',
                    fontWeight: 700,
                  }}
                >
                  {currency(tooltip.r.totalAmount - tooltip.r.paid)}
                </span>
              )}
            </div>
          ))}
          {/* Abajo de todo, en palabras: si está en el hostel o si ya se fue */}
          {(tooltip.r.status === 'hospedado' || tooltip.r.status === 'finalizada') && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11, marginTop: 6 }}>
              <div
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  background: BLOCK_COLORS[tooltip.r.status].bg,
                  flexShrink: 0,
                }}
              />
              <span style={{ color: '#fff', fontWeight: 700 }}>
                {tooltip.r.status === 'hospedado' ? 'En casa' : 'Ya salió'}
              </span>
            </div>
          )}
        </div>
      )}
      <AnimatePresence>{antes && (
        <Backdrop key="antes" onClick={(e) => e.target === e.currentTarget && setAntes(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <PopCard style={{ background: 'var(--card)', borderRadius: 22, maxWidth: 340, width: '100%', padding: 20, boxShadow: '0 24px 64px rgba(0,0,0,.25)' }}>
            {antes.map((r) => (
              <div key={r.id} style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink)', lineHeight: 1.35 }}>{textoMismoDia(r)}</div>
                <div style={{ fontSize: 13.5, color: 'var(--mut)', margin: '4px 0 10px' }}>{r.room} · {Number(r.paid) > 0 ? `pagó ${currency(r.paid)}` : 'sin pagos'}</div>
                <button type="button" onClick={() => { setAntes(null); onClickRes(r); }}
                  style={{ width: '100%', minHeight: 44, border: 'none', borderRadius: 12, background: 'var(--acc)', color: '#fff', fontFamily: 'inherit', fontWeight: 700, fontSize: 14.5, cursor: 'pointer' }}>Ver su reserva</button>
              </div>
            ))}
            <button type="button" onClick={() => setAntes(null)}
              style={{ width: '100%', minHeight: 40, border: 'none', borderRadius: 12, background: 'var(--fill)', color: 'var(--ink)', fontFamily: 'inherit', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>Cerrar</button>
          </PopCard>
        </Backdrop>
      )}</AnimatePresence>
      <AnimatePresence>{dConf && (
        <Backdrop key="dConf"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,.5)',
            zIndex: 300,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <PopCard
            style={{
              background: 'var(--card)',
              borderRadius: 22,
              width: '100%',
              maxWidth: 400,
              boxShadow: '0 24px 64px rgba(0,0,0,.25)',
              overflow: 'hidden',
            }}
          >
            <div style={{ padding: '22px 22px 4px', textAlign: 'center' }}>
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--mut)',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  marginBottom: 4,
                }}
              >
                Confirmar cambio
              </div>
              <div style={{ fontSize: 19, fontWeight: 'var(--w-title)', color: 'var(--ink)' }}>
                {dConf.guestName}
              </div>
            </div>
            <div style={{ padding: '20px 22px' }}>
              {dConf.newCheckIn !== dConf.orig.checkIn && (
                <div
                  style={{
                    background: 'var(--inset)',
                    borderRadius: 'var(--r-item)',
                    padding: '12px 14px',
                    marginBottom: 14,
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--mut)',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      marginBottom: 6,
                    }}
                  >
                    Cambio de fechas
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--mut)', textDecoration: 'line-through' }}>
                    {dayShort(dConf.orig.checkIn)} → {dayShort(dConf.orig.checkOut)}
                  </div>
                  <div style={{ fontSize: 14.5, marginTop: 2 }}>
                    <b style={{ color: 'var(--acc)' }}>
                      {dayShort(newCI)} → {dayShort(newCO)}
                    </b>
                  </div>
                </div>
              )}
              {(dConf.newPropId !== dConf.orig.propId ||
                dConf.newRoom !== dConf.orig.room) && (
                <div
                  style={{
                    background: 'var(--inset)',
                    borderRadius: 'var(--r-item)',
                    padding: '12px 14px',
                    marginBottom: 14,
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--mut)',
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      marginBottom: 6,
                    }}
                  >
                    Cambio de habitación
                  </div>
                  <div style={{ fontSize: 13 }}>
                    {dConf.orig.room || dConf.orig.propId} →{' '}
                    <b style={{ color: 'var(--acc)' }}>
                      {dConf.newRoom || dConf.newPropId}
                    </b>
                  </div>
                </div>
              )}
              {dConf.dragConflicts?.length > 0 && (
                <div
                  style={{
                    background: 'var(--c-FEF2F2)',
                    borderRadius: 12,
                    padding: '10px 12px',
                    marginBottom: 12,
                  }}
                >
                  <div
                    style={{
                      fontWeight: 700,
                      fontSize: 12,
                      color: 'var(--red)',
                      marginBottom: 4,
                    }}
                  >
                    {ic('warning', 14)}Conflicto en el destino
                  </div>
                  {dConf.dragConflicts.map((r) => (
                    <div key={r.id} style={{ fontSize: 11, color: 'var(--c-7F1D1D)' }}>
                      {r.guestName} · {dayShort(r.checkIn)} → {r.abierta ? 'hasta nuevo aviso' : dayShort(r.checkOut)}
                    </div>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                <button
                  onClick={() => setDConf(null)}
                  style={{
                    flex: 1,
                    padding: '12px',
                    background: 'var(--fill)',
                    border: 'none',
                    borderRadius: 'var(--r-field)',
                    fontFamily: 'inherit',
                    fontWeight: 600,
                    cursor: 'pointer',
                    color: 'var(--ink)',
                    fontSize: 14,
                  }}
                >
                  Cancelar
                </button>
                {(!dConf.dragConflicts || !dConf.dragConflicts.length) && (
                  <button
                    onClick={() =>
                      confDrag(newCI, newCO, dConf.newPropId, dConf.newRoom)
                    }
                    style={{
                      flex: 2,
                      padding: '11px',
                      background: 'var(--c-10B981)',
                      border: 'none',
                      borderRadius: 10,
                      fontFamily: 'inherit',
                      fontWeight: 700,
                      cursor: 'pointer',
                      color: '#fff',
                      fontSize: 14,
                    }}
                  >
                    {ic('tick', 15)}Confirmar
                  </button>
                )}
              </div>
            </div>
          </PopCard>
        </Backdrop>
      )}</AnimatePresence>
    </div>
  );
}

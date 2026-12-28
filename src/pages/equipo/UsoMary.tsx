/* eslint-disable */
// @ts-nocheck
// Equipo, solo dueños: reporte del mes (supabase/uso_mary.sql), con ‹ › para ver los anteriores.
// - Lo que gestionó Mary: check-ins, reservas y procesos completos (para un bono o premio).
// - Cotizaciones: dónde se traba (capacitación). - Documentos leídos por Claude: cuánto cuestan.
import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { PROP, hoyStr } from '../../lib/equipo';
import { I } from './icons';

const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const y = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1]);
const usd = (n) => 'US$' + (n > 0 && n < 0.01 ? 'menos de 0.01' : n.toFixed(2));

export function cotizacionesTexto(cot) {
  if (!cot.length) return [];
  const lista = cot.filter((c) => c.paso === 'lista').length;
  const reservo = cot.filter((c) => c.reservada).length;
  const dejadas = cot.filter((c) => c.estado === 'dejada');
  const en = (p) => dejadas.filter((c) => c.paso === p).length;
  const out = [`Empezó ${cot.length}, terminó ${lista} y reservó ${reservo}.`];
  const donde = [[en('personas'), 'en Personas'], [en('habitaciones'), 'en Habitaciones'], [en('precio'), 'sin precio en Tarifas']].filter(([n]) => n);
  if (donde.length) out.push('Quedaron a mitad: ' + y(donde.map(([n, t]) => `${n} ${t}`)) + '.');
  const sin = en('lugar');
  if (sin) out.push(sin === 1 ? 'En 1 no había lugar.' : `En ${sin} no había lugar.`);
  return out;
}

export function lecturasTexto(lec) {
  if (!lec.length) return [];
  const mary = lec.filter((l) => l.por_rol === 'equipo').length;
  const costo = lec.reduce((s, l) => s + (Number(l.costo_usd) || 0), 0);
  const mal = lec.filter((l) => l.leido === false).length;
  const rep = lec.length - new Set(lec.map((l) => l.carga)).size;
  const out = [`${lec.length === 1 ? '1 foto' : lec.length + ' fotos'} (Mary ${mary}, ustedes ${lec.length - mary}) · ${usd(costo)} en total.`];
  const x = [];
  if (mal) x.push(mal === 1 ? '1 no se pudo leer' : `${mal} no se pudieron leer`);
  if (rep) x.push(rep === 1 ? '1 fue repetida' : `${rep} fueron repetidas`);
  if (x.length) { const t = y(x); out.push(t + '.'); }
  return out;
}

// Qué tan seguido marca lo que hace (supabase/recordatorios_mary.sql)
export function cumpleTexto(c) {
  const out = [];
  if (c.esperaban) out.push(`Listas antes de que llegara el huésped: ${c.a_tiempo} de ${c.esperaban}.`);
  if (c.rutinas) out.push(`Rutinas marcadas: ${c.rutinas_hechas} de ${c.rutinas}.`);
  else out.push('Las rutinas se cuentan desde que se activó este reporte.');
  if (c.olvida) out.push(`La que más queda sin marcar: “${c.olvida.texto}” (${c.olvida.veces === 1 ? '1 día' : c.olvida.veces + ' días'}).`);
  return out;
}

const PRIMERO = '2026-12'; // Mary empezó a usar Flow
const mover = (mes, n) => { const [a, m] = mes.split('-').map(Number); const d = new Date(a, m - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };

export function UsoMary({ movs }) {
  const actual = hoyStr().slice(0, 7);
  const [mes, setMes] = useState(actual);
  const [d, setD] = useState(null);
  const ult = movs.map((m) => m.id).join().length + (movs[0]?.id || '');
  useEffect(() => {
    let vivo = true;
    const desde = mes + '-01T00:00:00-06:00', hasta = mover(mes, 1) + '-01T00:00:00-06:00'; // Progreso
    const delMes = (t, cols) => supabase.from(t).select(cols).eq('propiedad', PROP).gte('creado_en', desde).lt('creado_en', hasta).limit(1000);
    Promise.all([
      supabase.rpc('equipo_gestion', { p_mes: mes + '-01' }),
      supabase.rpc('equipo_cumplimiento', { p_mes: mes + '-01' }),
      delMes('equipo_cotizaciones', 'paso, estado, reservada'),
      delMes('lecturas_documento', 'carga, por_rol, leido, costo_usd'),
    ]).then(([g, k, c, l]) => { if (vivo) setD({ mes, falla: !!g.error, ges: g.data || [], cum: k.error ? null : k.data, cot: c.data || [], lec: l.data || [] }); }).catch(() => {});
    return () => { vivo = false; };
  }, [ult, mes]);
  if (!d || (d.falla && !d.cot.length && !d.lec.length)) return null; // sin el SQL, no aparece
  const fila = (icono, titulo, lineas) => lineas.length ? (
    <div className="it">
      <span className="ico"><I n={icono} c="a" /></span>
      <div className="tx"><b>{titulo}</b>{lineas.map((t) => <div className="eq-usob" key={t}>{t}</div>)}</div>
    </div>
  ) : null;
  const [a, m] = mes.split('-').map(Number);
  const gente = d.ges.length ? d.ges : [{ nombre: 'Mary', checkins: 0, reservas: 0, completas: 0, caidas: 0 }];
  const cifra = (n, t) => <div><b>{n}</b><span>{t}</span></div>;
  return (
    <div key="uso">
      <div className="eq-mes">
        <h2 className="hl"><I n="cal" />Reporte de {MES[m - 1]}{a !== Number(actual.slice(0, 4)) ? ' ' + a : ''}</h2>
        <button aria-label="Mes anterior" disabled={mes <= PRIMERO} onClick={() => setMes(mover(mes, -1))}>‹</button>
        <button aria-label="Mes siguiente" disabled={mes >= actual} onClick={() => setMes(mover(mes, 1))}>›</button>
      </div>
      <div style={{ opacity: d.mes === mes ? 1 : 0.5 }}>
        {!d.falla && gente.map((g) => (
          <div className="it" key={g.nombre}>
            <div className="tx">
              <b>Lo que gestionó {g.nombre}</b>
              <div className="eq-cifras">
                {cifra(g.checkins, 'check-ins')}
                {cifra(g.reservas, g.reservas === 1 ? 'reserva cargada' : 'reservas cargadas')}
                {cifra(g.completas, g.completas === 1 ? 'proceso completo' : 'procesos completos')}
              </div>
              <div className="eq-usob">Proceso completo: cargó la reserva y también hizo el check-in. Un grupo cuenta como uno.</div>
              {g.caidas ? <div className="eq-usob">{g.caidas === 1 ? '1 reserva suya se canceló y no cuenta.' : `${g.caidas} reservas suyas se cancelaron y no cuentan.`}</div> : null}
            </div>
          </div>
        ))}
        {d.cum && d.cum.dias ? (
          <div className="it">
            <div className="tx">
              <b>Lo que marcó Mary</b>
              <div className="eq-cifras" style={{ gridTemplateColumns: '1fr 1fr' }}>
                {cifra(`${d.cum.cerrados} de ${d.cum.dias}`, 'días cerrados')}
                {cifra(`${d.cum.marcadas} de ${d.cum.habs}`, 'habitaciones marcadas')}
              </div>
              {cumpleTexto(d.cum).map((t) => <div className="eq-usob" key={t}>{t}</div>)}
            </div>
          </div>
        ) : null}
        {fila('calc', 'Cotizaciones de Mary', cotizacionesTexto(d.cot))}
        {fila('camera', 'Documentos leídos con Claude', lecturasTexto(d.lec))}
      </div>
    </div>
  );
}

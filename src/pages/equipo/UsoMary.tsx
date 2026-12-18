/* eslint-disable */
// @ts-nocheck
// Equipo, solo dueños: cotizaciones de Mary y documentos leídos por Claude en el mes (supabase/uso_mary.sql).
// Sirve para ver dónde se traba (capacitación) y cuánto cuestan las lecturas. Sin nada en el mes, no aparece.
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

export function UsoMary({ movs }) {
  const [d, setD] = useState(null);
  const ult = movs.length ? movs[0].id : '';
  const mes = hoyStr().slice(0, 7);
  useEffect(() => {
    let vivo = true;
    const desde = mes + '-01T00:00:00-06:00'; // Progreso
    Promise.all([
      supabase.from('equipo_cotizaciones').select('paso, estado, reservada').eq('propiedad', PROP).gte('creado_en', desde).limit(1000),
      supabase.from('lecturas_documento').select('carga, por_rol, leido, costo_usd').eq('propiedad', PROP).gte('creado_en', desde).limit(1000),
    ]).then(([c, l]) => { if (vivo) setD({ cot: c.data || [], lec: l.data || [] }); }).catch(() => {});
    return () => { vivo = false; };
  }, [ult, mes]);
  if (!d || (!d.cot.length && !d.lec.length)) return null;
  const fila = (icono, titulo, lineas) => lineas.length ? (
    <div className="it">
      <span className="ico"><I n={icono} c="a" /></span>
      <div className="tx"><b>{titulo}</b>{lineas.map((t) => <div className="eq-usob" key={t}>{t}</div>)}</div>
    </div>
  ) : null;
  return (
    <div key="uso">
      <h2 className="hl"><I n="eye" />Uso de Flow en {MES[Number(mes.slice(5)) - 1]}</h2>
      {fila('calc', 'Cotizaciones de Mary', cotizacionesTexto(d.cot))}
      {fila('pencil', 'Documentos leídos con Claude', lecturasTexto(d.lec))}
    </div>
  );
}

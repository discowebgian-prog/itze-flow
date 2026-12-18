/* eslint-disable */
// @ts-nocheck
// Cotizaciones de Mary: anota hasta dónde llega y avisa a los dueños (supabase/uso_mary.sql).
// - Terminada: avisa a los 20 segundos quieta, o al cerrar Cotizar / salir de la app.
// - A mitad: avisa al cerrar Cotizar. Si cierra la app, la base la da por dejada a los 3 minutos.
// - Si toca Reservar, espera: si guarda llega "cargó una reserva"; si no, llega la cotización.
// Si algo falla Mary no se entera (no es cosa suya): queda en la consola.
import { useEffect, useRef } from 'react';
import { supabase } from './supabase';

const QUIETA = 20000;

export function useAvisoCotizacion(activo) {
  const api = useRef(null);
  if (!api.current) {
    let id = null, q = null, enForm = false, tPaso = null, tLista = null, cola = Promise.resolve();
    const parar = () => { clearTimeout(tPaso); clearTimeout(tLista); };
    // En fila: los pasos llegan a la base en el orden en que los hizo
    const mandar = (fin = null) => {
      if (!id || !q) return;
      const p = { p_id: id, p_paso: q.paso, p_desde: q.checkIn, p_hasta: q.checkOut, p_detalle: q.detail, p_habitacion: q.rooms, p_monto: q.total, p_fin: fin };
      cola = cola.then(async () => {
        const { error } = await supabase.rpc('equipo_cotizacion', p);
        if (error) console.error('Cotización sin anotar', error);
      }).catch((e) => console.error('Cotización sin anotar', e));
    };
    const terminar = (fin) => { parar(); mandar(fin); id = null; q = null; enForm = false; };
    api.current = {
      paso: (x) => {
        parar();
        if (!id) id = crypto.randomUUID();
        q = x; enForm = false;
        tPaso = setTimeout(() => mandar(), 800);
        if (x.paso === 'lista') tLista = setTimeout(() => { clearTimeout(tPaso); mandar('avisar'); }, QUIETA);
      },
      alFormulario: () => { parar(); mandar(); enForm = true; },
      cerrar: () => terminar('cerrar'),
      reservada: () => terminar('reservada'),
      // Salió de la app. Con el formulario abierto no: puede ser la cámara del escáner
      oculta: () => { if (id && !enForm) { parar(); mandar(q.paso === 'lista' ? 'avisar' : null); } },
    };
  }
  useEffect(() => {
    if (!activo) return;
    const vis = () => { if (document.hidden) api.current.oculta(); };
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); api.current.cerrar(); };
  }, [activo]);
  return api.current;
}

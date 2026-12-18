/* eslint-disable */
// @ts-nocheck
// Aviso a los dueños cuando Mary cotiza (supabase/aviso_cotizacion.sql).
// Para no mandar uno por cada toque, avisa cuando la cotización queda quieta 20 segundos, o al cerrar
// Cotizar / salir de la app. Si toca Reservar, espera: si guarda, ya llega "cargó una reserva"; si cierra
// el formulario sin guardar (o lo deja abierto 10 minutos), avisa la cotización.
import { useEffect, useRef } from 'react';
import { supabase } from './supabase';

const ESPERA = 20000;
const ESPERA_FORM = 10 * 60000;

export function useAvisoCotizacion(activo) {
  const pend = useRef(null);
  const timer = useRef(null);
  const enForm = useRef(false); // formulario abierto: salir a la cámara (escáner) no manda el aviso
  const enviadas = useRef(new Set());
  const api = useRef(null);
  if (!api.current) {
    const parar = () => { clearTimeout(timer.current); timer.current = null; };
    const enviar = async () => {
      parar();
      enForm.current = false;
      const q = pend.current;
      pend.current = null;
      if (!q) return;
      const k = JSON.stringify(q);
      if (enviadas.current.has(k)) return;
      enviadas.current.add(k);
      // Si falla, Mary no se entera (no es cosa suya): queda en la consola
      const { error } = await supabase.rpc('equipo_cotizo', {
        p_habitacion: q.rooms, p_desde: q.checkIn, p_hasta: q.checkOut, p_detalle: q.detail, p_monto: q.total,
      });
      if (error) { enviadas.current.delete(k); console.error('Aviso de cotización', error); }
    };
    api.current = {
      enviar,
      cotizo: (q) => { parar(); enForm.current = false; pend.current = q; timer.current = setTimeout(enviar, ESPERA); },
      esperar: () => { if (!pend.current) return; parar(); enForm.current = true; timer.current = setTimeout(enviar, ESPERA_FORM); },
      descartar: () => { parar(); enForm.current = false; pend.current = null; },
    };
  }
  useEffect(() => {
    if (!activo) return;
    const vis = () => { if (document.hidden && !enForm.current) api.current.enviar(); };
    document.addEventListener('visibilitychange', vis);
    return () => { document.removeEventListener('visibilitychange', vis); api.current.enviar(); };
  }, [activo]);
  return api.current;
}

/* eslint-disable */
// @ts-nocheck
import { useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { getCierres, setCierres, onCierres } from './cierres';

// Redibuja la pantalla cuando cambia la lista de habitaciones cerradas
export const useCierres = () => useSyncExternalStore(onCierres, getCierres);

// Si la tabla no existe o no hay internet, queda lo que había
export async function cargarCierres() {
  const { data, error } = await supabase.from('habitaciones_cerradas').select('*').order('desde');
  if (error) {
    console.error('Error al cargar habitaciones cerradas:', error);
    return false;
  }
  setCierres(data || []);
  return true;
}
// Una sola operación por vez; tira el error para que la ventana lo diga en palabras
const correr = async (q) => {
  const { data, error } = await q.select();
  if (error) throw error;
  // Sin permiso, la base no da error: simplemente no toca ninguna fila
  if (!data || !data.length) throw Object.assign(new Error('permission denied'), { code: '42501' });
  await cargarCierres();
};
export const crearCierres = (rows) => correr(supabase.from('habitaciones_cerradas').insert(rows));
export const cambiarCierre = (id, cambios) => correr(supabase.from('habitaciones_cerradas').update(cambios).eq('id', id));
export const borrarCierre = (id) => correr(supabase.from('habitaciones_cerradas').delete().eq('id', id));

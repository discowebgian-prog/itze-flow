/* eslint-disable */
// @ts-nocheck
// Roles y permisos de cada usuario (tabla perfiles, supabase/perfiles.sql).
// - dueno: Gian y Marce (mismo usuario; quién usa el aparato se elige con "¿Quién usa este dispositivo?").
// - equipo: Mary y quien se sume a trabajar en el hostel. Lo que puede hacer lo dicen sus permisos.
// - staff: preparado, sin uso por ahora.

export const ROLES = {
  dueno: 'Dueños',
  equipo: 'Equipo',
  staff: 'Staff',
};

// Permisos sueltos para el rol equipo (los dueños pueden todo).
// Se prenden o apagan en la columna permisos de perfiles, sin tocar código.
export const PERMISOS = {
  limpieza: 'Su vista de habitaciones, tareas e insumos',
  cotizar: 'Usar Cotizar',
  reservar: 'Cargar reservas (por puerta)',
  precio: 'Aplicar descuento o cambiar el precio',
  checkin: 'Hacer check-in y check-out y cobrar el saldo',
};

export const esDueno = (user) => user?.role === 'dueno';

export const puede = (user, permiso) =>
  esDueno(user) || (Array.isArray(user?.permisos) && user.permisos.includes(permiso));

// Lee el perfil del usuario que acaba de entrar.
// Devuelve { perfil } o { error: 'sin_perfil' | 'sin_tabla' | 'red' }.
export async function leerPerfil(supabase, userId) {
  const { data, error } = await supabase
    .from('perfiles')
    .select('nombre, rol, permisos')
    .eq('id', userId)
    .maybeSingle();
  if (error) {
    const msg = `${error.message || ''} ${error.code || ''}`;
    if (/perfiles|42P01|PGRST205/i.test(msg)) return { error: 'sin_tabla' };
    return { error: 'red' };
  }
  if (!data || !ROLES[data.rol]) return { error: 'sin_perfil' };
  return { perfil: { nombre: data.nombre, rol: data.rol, permisos: data.permisos || [] } };
}

// ── Sesión abierta en el celular ──────────────────────────────────────────────
// Marca de que en este aparato la sesión queda abierta (se borra al cerrar sesión):
// · equipo: en cualquier aparato · dueños: solo en celulares; en la compu entran con clave (Gian, 1 ene 2027).
const EQUIPO_K = 'itze-flow-equipo';
const DUENO_K = 'itze-flow-dueno';
const marcado = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
export const esCelular = () => /iphone|ipod|android.+mobile/i.test(navigator.userAgent || '');
export const haySesionDueno = () => esCelular() && marcado(DUENO_K);
export const haySesionAbierta = () => marcado(EQUIPO_K) || haySesionDueno();
export function recordarSesion(user) {
  try {
    const poner = (k, si) => (si ? localStorage.setItem(k, '1') : localStorage.removeItem(k));
    poner(EQUIPO_K, user?.role === 'equipo');
    poner(DUENO_K, esDueno(user) && esCelular());
  } catch { /* sin almacenamiento: entra con clave */ }
}
// La sesión guardada, si sigue válida y en este aparato queda abierta. El perfil se lee siempre de la base.
// Devuelve el usuario, null (va al login) o 'red' (hay sesión pero no hubo conexión para comprobarla).
// cualquiera = true: recarga por versión nueva (src/lib/actualizar.ts); ahí siguen adentro todos.
export async function volverSesion(supabase, cualquiera = false) {
  const buscar = async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error?.name === 'AuthRetryableFetchError') return 'red';
    const id = data?.session?.user?.id;
    if (!id) return null;
    const { perfil, error: pErr } = await leerPerfil(supabase, id);
    if (pErr === 'red') return 'red';
    return perfil && (cualquiera || perfil.rol === 'equipo' || (esDueno({ role: perfil.rol }) && haySesionDueno()))
      ? { id, name: perfil.nombre, role: perfil.rol, permisos: perfil.permisos } : null;
  };
  try {
    return await Promise.race([buscar(), new Promise((r) => setTimeout(() => r('red'), 8000))]);
  } catch { return null; }
}

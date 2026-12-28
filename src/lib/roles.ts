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

// ── Sesión del equipo en su celular ───────────────────────────────────────────
// Marca de que en este aparato entró alguien del equipo (se borra al tocar Salir o si entra un dueño).
const EQUIPO_K = 'itze-flow-equipo';
export function haySesionEquipo() {
  try { return localStorage.getItem(EQUIPO_K) === '1'; } catch { return false; }
}
export function recordarEquipo(user) {
  try { if (user?.role === 'equipo') localStorage.setItem(EQUIPO_K, '1'); else localStorage.removeItem(EQUIPO_K); } catch { /* sin almacenamiento: entra con clave */ }
}
// La sesión guardada, si sigue válida y es del equipo. Si no, null (va al login). El perfil se lee siempre de la base.
// cualquiera = true: recarga por versión nueva (src/lib/actualizar.ts); ahí también siguen adentro los dueños.
export async function volverSesion(supabase, cualquiera = false) {
  const buscar = async () => {
    const { data } = await supabase.auth.getSession();
    const id = data?.session?.user?.id;
    if (!id) return null;
    const { perfil } = await leerPerfil(supabase, id);
    return perfil && (cualquiera || perfil.rol === 'equipo') ? { id, name: perfil.nombre, role: perfil.rol, permisos: perfil.permisos } : null;
  };
  try {
    return await Promise.race([buscar(), new Promise((r) => setTimeout(() => r(null), 8000))]);
  } catch { return null; }
}

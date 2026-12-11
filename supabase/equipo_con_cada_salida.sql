-- Itzé Flow · Equipo: tareas "Con cada salida" (6 dic 2026).
-- Pegalo en Supabase › SQL Editor (consulta vacía) › Run. Se puede correr más de una vez.
-- Antes de probar la Preview (sin esto, guardar una nota "Con cada salida" falla).
--
-- Son las indicaciones de cómo dejar una habitación que se va (cristales, vestidor, baño sin pelos…).
-- No van en la rutina diaria: Mary las ve en "Habitaciones de hoy" solo los días en que se va alguien.

-- 1) Permitir el tipo nuevo 'salida' (borra la regla vieja de tipos, se llame como se llame)
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.equipo_tareas'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%tipo%programada%'
  loop
    execute format('alter table public.equipo_tareas drop constraint %I', c);
  end loop;
end $$;

alter table public.equipo_tareas add constraint equipo_tareas_tipo_check
  check (tipo in ('hoy', 'rutina', 'mensaje', 'programada', 'salida'));

-- 2) Pasar las dos rutinas de hoy ("Habitaciones: cristales…" y "Baños: Cifas…") a "Con cada salida"
update public.equipo_tareas
set tipo = 'salida', hecha_fecha = null, hecha = false, hecha_en = null
where tipo = 'rutina'
  and (texto ilike 'Habitaciones: cristales%' or texto ilike 'Baños: cifas%');

-- Para comprobar: tiene que mostrar las dos
select texto, tipo from public.equipo_tareas where tipo = 'salida';

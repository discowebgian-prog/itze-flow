-- Itzé Flow · Hora de llegada que indicó el huésped (22 dic 2026). Opcional; vacía = 2 pm, como siempre.
-- Solo suma: no cambia ninguna reserva. Se puede correr más de una vez. Vuelta atrás: hora_llegada_volver_atras.sql

begin;

alter table public.reservas add column if not exists hora_llegada text;

-- Habitaciones de hoy (Mary): suma la hora. Cambia lo que devuelve, por eso se borra y se vuelve a crear.
drop function if exists public.equipo_reservas(date, date);
create function public.equipo_reservas(p_desde date, p_hasta date)
returns table (
  id text, propiedad text, habitacion text, huesped text,
  fecha_ingreso date, fecha_salida date, estado text, late_checkout_hora text, grupo_id text, nota_equipo text, hora_llegada text
)
language sql stable security definer set search_path = public as $$
  with r as (select to_jsonb(x) as j from public.reservas x)
  select j->>'id', coalesce(nullif(j->>'propiedad', ''), 'hostel'), j->>'habitacion', j->>'huesped',
         left(j->>'fecha_ingreso', 10)::date, left(j->>'fecha_salida', 10)::date,
         j->>'estado', nullif(j->>'late_checkout_hora', ''), j->>'grupo_id', nullif(j->>'nota_equipo', ''),
         nullif(j->>'hora_llegada', '')
  from r
  where public.tiene_permiso('limpieza')
    and coalesce(j->>'estado', '') not in ('cancelada', 'eliminada')
    and nullif(j->>'fecha_ingreso', '') is not null
    and nullif(j->>'fecha_salida', '') is not null
    and left(j->>'fecha_ingreso', 10)::date <= p_hasta
    and left(j->>'fecha_salida', 10)::date >= p_desde
    and p_hasta - p_desde <= 31;
$$;
revoke all on function public.equipo_reservas(date, date) from public, anon;
grant execute on function public.equipo_reservas(date, date) to authenticated;

commit;
notify pgrst, 'reload schema';

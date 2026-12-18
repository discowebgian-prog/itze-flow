-- Itzé Flow · Aviso a los dueños cuando Mary cotiza (17 dic 2026).
-- Correr DESPUÉS de publicar la app (la base llama a /api/push). Se puede correr más de una vez.
-- No toca reservas ni datos existentes. Volver atrás: supabase/aviso_cotizacion_volver_atras.sql.
-- La cotización queda en equipo_movimientos (tipo "cotizacion", sin reserva); el disparador
-- equipo_aviso_movimiento, que ya existe, avisa a los dueños.

begin;

alter table public.equipo_movimientos drop constraint if exists equipo_movimientos_tipo_check;
alter table public.equipo_movimientos add constraint equipo_movimientos_tipo_check
  check (tipo in ('nueva', 'edicion', 'cancelacion', 'checkin', 'checkout', 'cobro', 'nota', 'cotizacion'));

-- p_detalle: "2 personas" · "4 personas (1 menor) · con cambio de habitación"
create or replace function public.equipo_cotizo(p_habitacion text, p_desde date, p_hasta date, p_detalle text, p_monto numeric)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.es_dueno() then return; end if;
  if not public.tiene_permiso('cotizar') then raise exception 'Sin permiso.'; end if;
  if p_desde is null or p_hasta is null or p_hasta <= p_desde then raise exception 'Faltan las fechas.'; end if;
  -- La misma cotización repetida en la última media hora no vuelve a avisar
  if exists (
    select 1 from public.equipo_movimientos m
    where m.tipo = 'cotizacion' and m.por_usuario = auth.uid() and m.creado_en > now() - interval '30 minutes'
      and m.habitacion is not distinct from left(p_habitacion, 80)
      and m.fecha_ingreso = p_desde::text and m.fecha_salida = p_hasta::text
      and m.nota is not distinct from left(p_detalle, 120) and m.monto is not distinct from p_monto
  ) then return; end if;
  insert into public.equipo_movimientos (reserva_id, tipo, habitacion, fecha_ingreso, fecha_salida, monto, nota, por_nombre, por_usuario)
  values ('', 'cotizacion', left(p_habitacion, 80), p_desde::text, p_hasta::text, p_monto, left(p_detalle, 120), public.mi_nombre(), auth.uid());
end $$;
revoke all on function public.equipo_cotizo(text, date, date, text, numeric) from public, anon;
grant execute on function public.equipo_cotizo(text, date, date, text, numeric) to authenticated;

commit;

notify pgrst, 'reload schema';

-- Comprobar: tiene que salir "equipo_cotizo".
select proname from pg_proc where proname = 'equipo_cotizo';

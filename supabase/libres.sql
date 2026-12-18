-- Habitaciones libres esta noche, con el precio de hoy: aviso al celular de los dueños
-- a las 9:00, 13:00 y 17:00 de Progreso (pedido de Gian, 5 dic 2026). Si está todo ocupado,
-- llega "Hostel completo esta noche".
-- Correr en Supabase → SQL Editor DESPUÉS de publicar la app (la versión anterior de /api/push
-- tomaría este aviso como un "Buen día"). Se puede volver a correr sin problema.
-- Necesita antes: buen_dia.sql (flow_secreto) y equipo_avisos.sql (flow_url, flow_avisos_subs).
--
-- Cómo funciona (igual que el Buen día):
-- 1. pg_cron llama a flow_libres_ahora() a las 15, 19 y 23 UTC = 9, 13 y 17 h en Progreso.
-- 2. Esa función llama a la app (/api/push) con la clave de flow_secreto.
-- 3. La app le pide a flow_libres() las reservas que tocan hoy y el tarifario; sin la clave no devuelve nada.

-- Reservas que ocupan la noche de hoy o salen hoy (para el late check-out) y el tarifario.
create or replace function public.flow_libres(p_clave text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  hoy text := ((now() at time zone 'America/Merida')::date)::text;
begin
  if p_clave is null or p_clave <> (select clave from public.flow_secreto where id = 1) then
    return null;
  end if;
  return jsonb_build_object(
    'hoy', hoy,
    'reservas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'habitacion', r.habitacion, 'fecha_ingreso', r.fecha_ingreso, 'fecha_salida', r.fecha_salida,
        'estado', r.estado, 'late_checkout_hora', r.late_checkout_hora))
      from public.reservas r
      where left(r.fecha_ingreso::text, 10) <= hoy and left(r.fecha_salida::text, 10) >= hoy
        and coalesce(r.estado, '') not in ('cancelada', 'eliminada')
    ), '[]'::jsonb)
    -- Habitaciones cerradas (habitaciones_cerradas.sql): no se ofrecen como libres
    || coalesce((
      select jsonb_agg(jsonb_build_object(
        'habitacion', c.habitacion, 'fecha_ingreso', c.desde, 'fecha_salida', coalesce(c.hasta, date '2999-12-31'),
        'estado', 'cerrada', 'late_checkout_hora', null))
      from public.habitaciones_cerradas c
      where c.desde::text <= hoy and (c.hasta is null or c.hasta::text > hoy)
    ), '[]'::jsonb),
    'tarifas', coalesce((select jsonb_agg(to_jsonb(t)) from public.tarifas t), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.flow_libres(text) from public;
grant execute on function public.flow_libres(text) to anon, authenticated;

-- Manda el aviso ya. La usa el reloj; para probar: select public.flow_libres_ahora();
create or replace function public.flow_libres_ahora()
returns bigint
language sql
security definer
set search_path = public, extensions
as $$
  select net.http_post(
    url := public.flow_url() || '/api/push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-flow-clave', (select clave from public.flow_secreto where id = 1)
    ),
    body := jsonb_build_object('tipo', 'libres'),
    timeout_milliseconds := 20000
  );
$$;
revoke all on function public.flow_libres_ahora() from public, anon, authenticated;

-- 9:00, 13:00 y 17:00 de Progreso (Yucatán no cambia la hora). Si ya existía, se reemplaza.
select cron.schedule('flow-libres', '0 15,19,23 * * *', 'select public.flow_libres_ahora();');

notify pgrst, 'reload schema';

-- Comprobar: tiene que salir una fila con flow-libres y 0 15,19,23 * * *
select jobname, schedule from cron.job where jobname = 'flow-libres';

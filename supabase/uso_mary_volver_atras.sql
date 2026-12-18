-- Deshace uso_mary.sql. OJO: borra el registro de cotizaciones y de lecturas de documentos (no toca reservas).
select cron.unschedule(jobname) from cron.job where jobname in ('equipo-cotizaciones', 'equipo-cotizaciones-historial');
begin;
drop function if exists public.equipo_gestion(date);
drop function if exists public.equipo_cotizaciones_cerrar();
drop function if exists public.equipo_cotizacion(uuid, text, date, date, text, text, numeric, text);
drop function if exists public._equipo_cotizacion_avisar(uuid);
drop function if exists public.lectura_empieza(uuid, text, text, text, text);
drop function if exists public.lectura_termina(uuid, boolean, text, integer, integer, numeric);
drop table if exists public.equipo_cotizaciones;
drop table if exists public.lecturas_documento;
delete from public.equipo_movimientos where tipo in ('cotizacion', 'cotizacion_dejada', 'cotizacion_sin_lugar', 'documento');
alter table public.equipo_movimientos drop constraint if exists equipo_movimientos_tipo_check;
alter table public.equipo_movimientos add constraint equipo_movimientos_tipo_check
  check (tipo in ('nueva', 'edicion', 'cancelacion', 'checkin', 'checkout', 'cobro', 'nota'));

-- El disparador de movimientos vuelve a como estaba (nota_equipo.sql)
create or replace function public.reservas_equipo_movimiento() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n jsonb := to_jsonb(new);
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else null end;
  t text;
  pag_n numeric := coalesce(nullif(n->>'monto_pagado', '')::numeric, 0);
  pag_o numeric := coalesce(nullif(o->>'monto_pagado', '')::numeric, 0);
  monto numeric := null;
  sin_firma text[] := array['modificado_por', 'actualizado_en'];
begin
  if auth.uid() is null or public.es_dueno() then return null; end if;
  if tg_op = 'INSERT' then t := 'nueva'; monto := nullif(n->>'monto', '')::numeric;
  elsif (n->>'estado') is distinct from (o->>'estado') and n->>'estado' = 'hospedado' then t := 'checkin';
  elsif (n->>'estado') is distinct from (o->>'estado') and n->>'estado' = 'finalizada' then t := 'checkout';
  elsif (n->>'estado') is distinct from (o->>'estado') and n->>'estado' in ('cancelada', 'eliminada') then t := 'cancelacion';
  elsif pag_n > pag_o then t := 'cobro'; monto := pag_n - pag_o;
  elsif coalesce(n->>'nota_equipo', '') is distinct from coalesce(o->>'nota_equipo', '')
        and (n - sin_firma - 'nota_equipo') is not distinct from (o - sin_firma - 'nota_equipo') then t := 'nota';
  elsif (n - sin_firma) is distinct from (o - sin_firma) then t := 'edicion';
  else return null;
  end if;
  insert into public.equipo_movimientos (propiedad, reserva_id, tipo, huesped, habitacion, fecha_ingreso, fecha_salida,
                                         canal, monto, pagado, forma_pago, por_nombre, por_usuario, nota)
  values (coalesce(nullif(n->>'propiedad', ''), 'hostel'), n->>'id', t, n->>'huesped', n->>'habitacion',
          left(n->>'fecha_ingreso', 10), left(n->>'fecha_salida', 10), n->>'canal', monto,
          case when t = 'nueva' then pag_n end, n->>'forma_pago', public.mi_nombre(), auth.uid(),
          case when t in ('nota', 'nueva') then nullif(n->>'nota_equipo', '') end);
  return null;
end $$;
revoke all on function public.reservas_equipo_movimiento() from public, anon, authenticated;
alter table public.equipo_movimientos drop column if exists con_checkin;
commit;
notify pgrst, 'reload schema';

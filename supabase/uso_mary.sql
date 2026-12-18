-- Itzé Flow · Qué está haciendo Mary: cotizaciones (hechas o a mitad) y documentos que lee Claude (17 dic 2026).
-- Correr DESPUÉS de publicar la app (la base llama a /api/push). Se puede correr más de una vez.
-- No toca reservas ni datos existentes. Volver atrás: supabase/uso_mary_volver_atras.sql.
--
-- · equipo_cotizaciones: una fila por cotización del equipo (hasta dónde llegó, si la terminó, si reservó).
-- · lecturas_documento: una fila por foto que lee Claude (de todos), con su costo. Sin datos del huésped.
-- · equipo_gestion(mes): check-ins, reservas y procesos completos del equipo (solo dueños).
-- · Los avisos salen por equipo_movimientos (disparador equipo_aviso_movimiento, que ya existe).
-- · Cada minuto se cierran las cotizaciones quietas (por si cerró la app a mitad de camino).

begin;

alter table public.equipo_movimientos drop constraint if exists equipo_movimientos_tipo_check;
alter table public.equipo_movimientos add constraint equipo_movimientos_tipo_check
  check (tipo in ('nueva', 'edicion', 'cancelacion', 'checkin', 'checkout', 'cobro', 'nota',
                  'cotizacion', 'cotizacion_dejada', 'cotizacion_sin_lugar', 'documento'));

-- 1) Cotizaciones del equipo
create table if not exists public.equipo_cotizaciones (
  id             uuid primary key,
  propiedad      text not null default 'hostel',
  por_usuario    uuid not null,
  por_nombre     text,
  estado         text not null default 'abierta' check (estado in ('abierta', 'terminada', 'dejada')),
  paso           text not null check (paso in ('personas', 'habitaciones', 'lugar', 'precio', 'lista')),
  desde          date not null,
  hasta          date not null,
  detalle        text,
  habitacion     text,
  monto          numeric,
  reservada      boolean not null default false,
  avisada        text,                            -- la última versión terminada que se avisó
  aviso_dejada   boolean not null default false,
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create index if not exists equipo_cotizaciones_creado_idx on public.equipo_cotizaciones (creado_en desc);
create index if not exists equipo_cotizaciones_abiertas_idx on public.equipo_cotizaciones (actualizado_en) where estado = 'abierta';
alter table public.equipo_cotizaciones enable row level security;
drop policy if exists "equipo_cotizaciones: dueños ven" on public.equipo_cotizaciones;
create policy "equipo_cotizaciones: dueños ven" on public.equipo_cotizaciones
  for select to authenticated using (public.es_dueno());

-- Cierra una cotización y avisa. Terminada: una vez por versión. A mitad: una vez por cotización.
create or replace function public._equipo_cotizacion_avisar(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c public.equipo_cotizaciones; v text; t text;
begin
  select * into c from public.equipo_cotizaciones where id = p_id for update;
  if not found or c.reservada then return; end if;
  if c.paso = 'lista' then
    v := concat_ws('|', c.habitacion, c.desde, c.hasta, c.detalle, c.monto);
    update public.equipo_cotizaciones set estado = 'terminada', avisada = v where id = p_id;
    if c.avisada is not distinct from v then return; end if;
    t := 'cotizacion';
  else
    update public.equipo_cotizaciones set estado = 'dejada', aviso_dejada = true where id = p_id;
    if c.aviso_dejada then return; end if;
    t := case when c.paso = 'lugar' then 'cotizacion_sin_lugar' else 'cotizacion_dejada' end;
  end if;
  insert into public.equipo_movimientos (propiedad, reserva_id, tipo, habitacion, fecha_ingreso, fecha_salida, monto, nota, por_nombre, por_usuario)
  values (c.propiedad, '', t, case when t = 'cotizacion' then c.habitacion end, c.desde::text, c.hasta::text,
          case when t = 'cotizacion' then c.monto end,
          case when t = 'cotizacion_dejada' then concat_ws(' · ', nullif(c.detalle, ''), case c.paso
                 when 'personas' then 'quedó en Personas' when 'precio' then 'falta el precio en Tarifas' else 'quedó en Habitaciones' end)
               else nullif(c.detalle, '') end,
          c.por_nombre, c.por_usuario);
end $$;
revoke all on function public._equipo_cotizacion_avisar(uuid) from public, anon, authenticated;

-- La app anota cada paso. p_fin: null (sigue) · 'avisar' (terminada y quieta) · 'cerrar' (cerró Cotizar) · 'reservada'
create or replace function public.equipo_cotizacion(
  p_id uuid, p_paso text, p_desde date, p_hasta date, p_detalle text default null,
  p_habitacion text default null, p_monto numeric default null, p_fin text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.es_dueno() then return; end if;
  if not public.tiene_permiso('cotizar') then raise exception 'Sin permiso.'; end if;
  insert into public.equipo_cotizaciones as c (id, por_usuario, por_nombre, paso, desde, hasta, detalle, habitacion, monto)
  values (p_id, auth.uid(), public.mi_nombre(), p_paso, p_desde, p_hasta, left(p_detalle, 120), left(p_habitacion, 80), p_monto)
  on conflict (id) do update set
    -- Si ya la había terminado y la vuelve a tocar, queda la última terminada
    paso       = case when c.paso = 'lista' and excluded.paso <> 'lista' then c.paso else excluded.paso end,
    desde      = case when c.paso = 'lista' and excluded.paso <> 'lista' then c.desde else excluded.desde end,
    hasta      = case when c.paso = 'lista' and excluded.paso <> 'lista' then c.hasta else excluded.hasta end,
    detalle    = case when c.paso = 'lista' and excluded.paso <> 'lista' then c.detalle else excluded.detalle end,
    habitacion = case when c.paso = 'lista' and excluded.paso <> 'lista' then c.habitacion else excluded.habitacion end,
    monto      = case when c.paso = 'lista' and excluded.paso <> 'lista' then c.monto else excluded.monto end,
    estado     = 'abierta',
    actualizado_en = now()
  where c.por_usuario = auth.uid();
  if not found then raise exception 'Esa cotización es de otra persona.'; end if;
  if p_fin = 'reservada' then
    update public.equipo_cotizaciones set reservada = true, estado = 'terminada' where id = p_id;
  elsif p_fin in ('avisar', 'cerrar') then
    perform public._equipo_cotizacion_avisar(p_id);
  end if;
end $$;
revoke all on function public.equipo_cotizacion(uuid, text, date, date, text, text, numeric, text) from public, anon;
grant execute on function public.equipo_cotizacion(uuid, text, date, date, text, text, numeric, text) to authenticated;

-- Cerró la app a mitad: a los 3 minutos sin tocar nada se da por dejada. Terminada con el formulario abierto: 10.
create or replace function public.equipo_cotizaciones_cerrar() returns void
language plpgsql security definer set search_path = public as $$
declare x uuid;
begin
  for x in select id from public.equipo_cotizaciones
           where estado = 'abierta' and actualizado_en < now() - case when paso = 'lista' then interval '10 minutes' else interval '3 minutes' end
  loop perform public._equipo_cotizacion_avisar(x); end loop;
end $$;
revoke all on function public.equipo_cotizaciones_cerrar() from public, anon, authenticated;

-- 2) Fotos de documentos que lee Claude
create table if not exists public.lecturas_documento (
  id             uuid primary key default gen_random_uuid(),
  propiedad      text not null default 'hostel',
  carga          uuid not null,                   -- la misma para las fotos repetidas de un formulario
  por_usuario    uuid not null,
  por_nombre     text,
  por_rol        text not null,                   -- dueno / equipo
  leido          boolean,                         -- null = no terminó
  modelo         text,
  tokens_entrada integer,
  tokens_salida  integer,
  costo_usd      numeric(10, 6),
  creado_en      timestamptz not null default now()
);
create index if not exists lecturas_documento_creado_idx on public.lecturas_documento (creado_en desc);
alter table public.lecturas_documento enable row level security;
drop policy if exists "lecturas_documento: dueños ven" on public.lecturas_documento;
create policy "lecturas_documento: dueños ven" on public.lecturas_documento
  for select to authenticated using (public.es_dueno());

-- Empieza a leer: anota y, si es el equipo, avisa (solo la primera foto de cada formulario)
create or replace function public.lectura_empieza(p_carga uuid, p_reserva text default '', p_habitacion text default null,
                                                  p_desde text default null, p_hasta text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare nuevo uuid; primera boolean;
begin
  if auth.uid() is null then raise exception 'Sin sesión.'; end if;
  if not (public.es_dueno() or public.tiene_permiso('checkin') or public.tiene_permiso('reservar')) then raise exception 'Sin permiso.'; end if;
  primera := not exists (select 1 from public.lecturas_documento where carga = p_carga);
  insert into public.lecturas_documento (carga, por_usuario, por_nombre, por_rol)
  values (p_carga, auth.uid(), public.mi_nombre(), case when public.es_dueno() then 'dueno' else 'equipo' end)
  returning id into nuevo;
  if primera and not public.es_dueno() then
    insert into public.equipo_movimientos (reserva_id, tipo, habitacion, fecha_ingreso, fecha_salida, por_nombre, por_usuario)
    values (coalesce(left(p_reserva, 60), ''), 'documento', nullif(left(p_habitacion, 20), ''),
            nullif(left(p_desde, 10), ''), nullif(left(p_hasta, 10), ''), public.mi_nombre(), auth.uid());
  end if;
  return nuevo;
end $$;
revoke all on function public.lectura_empieza(uuid, text, text, text, text) from public, anon;
grant execute on function public.lectura_empieza(uuid, text, text, text, text) to authenticated;

create or replace function public.lectura_termina(p_id uuid, p_leido boolean, p_modelo text, p_entrada integer, p_salida integer, p_costo numeric) returns void
language sql security definer set search_path = public as $$
  update public.lecturas_documento
     set leido = p_leido, modelo = left(p_modelo, 60), tokens_entrada = p_entrada, tokens_salida = p_salida, costo_usd = p_costo
   where id = p_id and por_usuario = auth.uid() and leido is null;
$$;
revoke all on function public.lectura_termina(uuid, boolean, text, integer, integer, numeric) from public, anon;
grant execute on function public.lectura_termina(uuid, boolean, text, integer, integer, numeric) to authenticated;

-- 3) Gestión del mes (para un bono o premio): check-ins, reservas y procesos completos de cada persona del equipo
--    Si carga a alguien que ya está en el hostel ("Hospedado"), esa reserva lleva el check-in incluido.
alter table public.equipo_movimientos add column if not exists con_checkin boolean not null default false;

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
                                         canal, monto, pagado, forma_pago, por_nombre, por_usuario, nota, con_checkin)
  values (coalesce(nullif(n->>'propiedad', ''), 'hostel'), n->>'id', t, n->>'huesped', n->>'habitacion',
          left(n->>'fecha_ingreso', 10), left(n->>'fecha_salida', 10), n->>'canal', monto,
          case when t = 'nueva' then pag_n end, n->>'forma_pago', public.mi_nombre(), auth.uid(),
          case when t in ('nota', 'nueva') then nullif(n->>'nota_equipo', '') end,
          t = 'nueva' and n->>'estado' = 'hospedado');
  return null;
end $$;
revoke all on function public.reservas_equipo_movimiento() from public, anon, authenticated;

-- Un grupo cuenta como uno (aunque sean varias habitaciones). Las canceladas o eliminadas no cuentan: van en "caidas".
-- Proceso completo = la cargó y también le hizo el check-in la misma persona; cuenta en el mes del check-in.
create or replace function public.equipo_gestion(p_mes date) returns jsonb
language sql stable security definer set search_path = public as $$
  with lim as (
    select (date_trunc('month', p_mes)::timestamp at time zone 'America/Merida') as desde,
           ((date_trunc('month', p_mes) + interval '1 month')::timestamp at time zone 'America/Merida') as hasta
  ), m as (
    select mv.por_usuario, mv.por_nombre, mv.tipo, mv.con_checkin, coalesce(r.grupo_id, r.id) as gestion,
           r.estado in ('cancelada', 'eliminada') as caida, coalesce(r.cargada_por = mv.por_usuario, false) as suya
    from public.equipo_movimientos mv
    join public.reservas r on r.id::text = mv.reserva_id
    cross join lim
    where public.es_dueno() and mv.tipo in ('nueva', 'checkin') and mv.por_usuario is not null
      and mv.creado_en >= lim.desde and mv.creado_en < lim.hasta
  ), p as (
    select por_usuario, max(por_nombre) as nombre,
           count(distinct gestion) filter (where not caida and (tipo = 'checkin' or con_checkin)) as checkins,
           count(distinct gestion) filter (where not caida and tipo = 'nueva') as reservas,
           count(distinct gestion) filter (where not caida and suya and (tipo = 'checkin' or con_checkin)) as completas,
           count(distinct gestion) filter (where caida and tipo = 'nueva') as caidas
    from m group by por_usuario
  )
  select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'checkins', checkins, 'reservas', reservas,
                                               'completas', completas, 'caidas', caidas) order by nombre), '[]'::jsonb) from p;
$$;
revoke all on function public.equipo_gestion(date) from public, anon;
grant execute on function public.equipo_gestion(date) to authenticated;

commit;

-- 4) El reloj: cada minuto cierra las quietas; una vez por día borra el historial viejo de ese reloj
select cron.schedule('equipo-cotizaciones', '* * * * *', 'select public.equipo_cotizaciones_cerrar();');
select cron.schedule('equipo-cotizaciones-historial', '20 9 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '2 days' and jobid in (select jobid from cron.job where jobname = 'equipo-cotizaciones')$$);

notify pgrst, 'reload schema';

-- Comprobar: 2 tablas, 6 funciones y 2 relojes.
select 'tabla' as que, tablename::text as nombre from pg_tables where schemaname = 'public' and tablename in ('equipo_cotizaciones', 'lecturas_documento')
union all select 'función', proname::text from pg_proc where proname in ('_equipo_cotizacion_avisar', 'equipo_cotizacion', 'equipo_cotizaciones_cerrar', 'lectura_empieza', 'lectura_termina', 'equipo_gestion')
union all select 'reloj', jobname::text from cron.job where jobname like 'equipo-cotizaciones%';

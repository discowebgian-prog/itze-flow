-- Itzé Flow · Recordatorios a Mary y cumplimiento del mes (27 dic 2026).
-- Se puede correr más de una vez y antes de publicar la app (la versión anterior de /api/push ignora estos avisos).
-- No toca reservas ni tareas. Volver atrás: supabase/recordatorios_mary_volver_atras.sql.
-- Antes: equipo.sql, equipo_avisos.sql y dia_libre.sql (ya están corridos).
--
-- · A Mary, solo si a esa hora ya tendría que haber avance y no lo hay:
--     11:30  salidas sin marcar, o nada marcado en todo el día
--     13:00  habitaciones que esperan gente hoy y no están listas, o nada marcado
--     13:45  lo que quede sin marcar, o el día sin cerrar
-- · A los dueños, 14:30: solo si no cerró el día y quedó algo sin marcar.
-- · Nada en su día libre ni después de cerrar. Si no empezó el día, a Mary no le llega nada (los dueños sí se enteran).
-- · 23:50: anota cuántas rutinas se hicieron (la tarea guarda solo la última fecha).

begin;

do $$
begin
  if to_regprocedure('public.equipo_es_libre(text, date)') is null or to_regprocedure('public.flow_url()') is null then
    raise exception 'Falta correr antes equipo_avisos.sql y dia_libre.sql.';
  end if;
end $$;

-- 1) Las habitaciones que quedaron sin marcar al cerrar el día (lo manda la app)
alter table public.equipo_dias add column if not exists habs_sin_marcar text[];

-- 2) Rutinas de cada día
create table if not exists public.equipo_rutina_dias (
  propiedad text not null default 'hostel',
  fecha     date not null,
  total     integer not null,
  hechas    integer not null,
  faltaron  text[] not null default '{}',
  primary key (propiedad, fecha)
);
alter table public.equipo_rutina_dias enable row level security;
drop policy if exists "equipo_rutina_dias: dueños ven" on public.equipo_rutina_dias;
create policy "equipo_rutina_dias: dueños ven" on public.equipo_rutina_dias
  for select to authenticated using (public.es_dueno());

create or replace function public.equipo_rutina_anotar() returns void
language sql security definer set search_path = public as $$
  insert into public.equipo_rutina_dias (propiedad, fecha, total, hechas, faltaron)
  select t.propiedad, public.equipo_hoy(), count(*), count(*) filter (where t.hecha_fecha = public.equipo_hoy()),
         coalesce(array_agg(t.texto order by t.orden) filter (where t.hecha_fecha is distinct from public.equipo_hoy()), '{}')
  from public.equipo_tareas t
  where t.tipo = 'rutina' and not public.equipo_es_libre(t.propiedad, public.equipo_hoy())
  group by t.propiedad
  on conflict (propiedad, fecha) do update set total = excluded.total, hechas = excluded.hechas, faltaron = excluded.faltaron;
$$;
revoke all on function public.equipo_rutina_anotar() from public, anon, authenticated;

-- 3) Habitaciones de un día desde las reservas (misma regla que roomsOfDay en src/lib/equipo.ts)
create or replace function public._equipo_habs(p_fecha date)
returns table (habitacion text, sale boolean, entra boolean, sale_hora time, ya_salio boolean, llega time, entra_cargada timestamptz)
language sql stable security definer set search_path = public as $$
  with r as (
    select q.habitacion::text as h, q.fecha_ingreso::date as i, q.fecha_salida::date as s, q.estado, q.creado_en,
           case when q.late_checkout_hora ~ '^\d{1,2}:\d{2}' then left(q.late_checkout_hora, 5)::time end as late,
           case when q.hora_llegada ~ '^\d{1,2}:\d{2}' then left(q.hora_llegada, 5)::time end as hl
    from public.reservas q
    where coalesce(q.estado, '') not in ('cancelada', 'eliminada') and coalesce(q.habitacion::text, '') <> ''
      and q.fecha_ingreso::date <= p_fecha and q.fecha_salida::date >= p_fecha
  )
  select h, bool_or(s = p_fecha), bool_or(i = p_fecha and s > p_fecha),
         coalesce(max(late) filter (where s = p_fecha), '11:00'::time),
         coalesce(bool_and(estado = 'finalizada') filter (where s = p_fecha), true),
         coalesce(min(hl) filter (where i = p_fecha and s > p_fecha), '14:00'::time),
         min(creado_en) filter (where i = p_fecha and s > p_fecha)
  from r group by h
$$;
revoke all on function public._equipo_habs(date) from public, anon, authenticated;

-- 4) Qué falta ahora. habs = las que ya tendrían que estar (no cuenta a quien todavía está por un late check-out)
create or replace function public._equipo_falta(p_propiedad text, p_ahora timestamp) returns jsonb
language sql stable security definer set search_path = public as $$
  with d as (select p_ahora::date as f, p_ahora::time as h),
  hab as (
    select x.*, m.salieron_en, m.lista_en
    from d cross join lateral public._equipo_habs(d.f) x
    left join public.equipo_habitaciones m on m.propiedad = p_propiedad and m.fecha = d.f and m.habitacion = x.habitacion
  ),
  tar as (
    select t.tipo, t.texto, case when t.tipo = 'rutina' then t.hecha_fecha is not distinct from d.f else t.hecha end as ok, t.hecha_en, d.f
    from public.equipo_tareas t cross join d
    where t.propiedad = p_propiedad
      and (t.tipo = 'rutina' or (t.tipo = 'hoy' and (t.fecha = d.f or (t.fecha < d.f and not t.hecha))))
  )
  select jsonb_build_object(
    'salidas', coalesce((select jsonb_agg(habitacion order by habitacion) from hab, d
                 where sale and not ya_salio and salieron_en is null and lista_en is null and d.h >= sale_hora + interval '30 minutes'), '[]'),
    'esperan', coalesce((select jsonb_agg(habitacion order by habitacion) from hab, d
                 where entra and lista_en is null and not (sale and sale_hora > '11:00' and salieron_en is null and d.h < sale_hora + interval '1 hour')), '[]'),
    'habs', coalesce((select jsonb_agg(habitacion order by habitacion) from hab, d
                 where lista_en is null and not (sale and sale_hora > '11:00' and salieron_en is null and d.h < sale_hora + interval '1 hour')), '[]'),
    'rutinas', (select count(*) from tar where tipo = 'rutina' and not ok),
    'tareas',  (select count(*) from tar where tipo = 'hoy' and not ok),
    'hechas',  (select count(*) from tar where ok) + (select count(*) from hab where salieron_en is not null or lista_en is not null))
$$;
revoke all on function public._equipo_falta(text, timestamp) from public, anon, authenticated;

-- 5) ¿Toca avisar? Devuelve lo que se manda, o null. (p_ahora: hora de Progreso, para poder probarla sin esperar)
create or replace function public._equipo_recordatorio(p_momento text, p_propiedad text, p_ahora timestamp) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  dia public.equipo_dias;
  f jsonb;
  algo boolean;
begin
  if public.equipo_es_libre(p_propiedad, p_ahora::date) then return null; end if;
  select * into dia from public.equipo_dias where propiedad = p_propiedad and fecha = p_ahora::date;
  if coalesce(dia.cerrado, false) then return null; end if;
  if p_momento <> 'duenos' and dia.empezo_en is null then return null; end if;
  f := public._equipo_falta(p_propiedad, p_ahora);
  algo := jsonb_array_length(f->'habs') > 0 or (f->>'rutinas')::int > 0 or (f->>'tareas')::int > 0;
  if p_momento = 'salidas' and not (jsonb_array_length(f->'salidas') > 0 or (algo and (f->>'hechas')::int = 0)) then return null; end if;
  if p_momento = 'listas' and not (jsonb_array_length(f->'esperan') > 0 or (algo and (f->>'hechas')::int = 0)) then return null; end if;
  if p_momento = 'duenos' and not algo then return null; end if;
  return f || jsonb_build_object('momento', p_momento, 'propiedad', p_propiedad, 'fecha', p_ahora::date, 'empezo', dia.empezo_en is not null);
end $$;
revoke all on function public._equipo_recordatorio(text, text, timestamp) from public, anon, authenticated;

create or replace function public.equipo_recordar(p_momento text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare j jsonb;
begin
  j := public._equipo_recordatorio(p_momento, 'hostel', now() at time zone 'America/Merida');
  if j is null then return; end if;
  perform net.http_post(
    url := public.flow_url() || '/api/push',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-flow-clave', (select clave from public.flow_secreto where id = 1)),
    body := jsonb_build_object('tipo', 'equipo', 'table', 'recordatorio', 'type', 'INSERT', 'record', j),
    timeout_milliseconds := 15000
  );
end $$;
revoke all on function public.equipo_recordar(text) from public, anon, authenticated;

-- 6) Cumplimiento del mes (solo dueños). Cuenta los días que Mary trabajó; el de hoy, recién desde las 14:30 o al cerrar.
--    Una reserva cargada ese mismo día después de las 13:00 no se le cuenta: no tuvo tiempo.
create or replace function public.equipo_cumplimiento(p_mes date) returns jsonb
language sql stable security definer set search_path = public as $$
  with lim as (select date_trunc('month', p_mes)::date as a, (date_trunc('month', p_mes) + interval '1 month')::date as b,
                      now() at time zone 'America/Merida' as ahora),
  dias as (
    select e.* from public.equipo_dias e, lim
    where public.es_dueno() and e.propiedad = 'hostel' and e.fecha >= lim.a and e.fecha < lim.b
      and e.empezo_en is not null and not e.libre
      and (e.fecha < lim.ahora::date or (e.fecha = lim.ahora::date and (e.cerrado or lim.ahora::time >= '14:30')))
  ),
  habs as (
    select x.*, m.lista_en, m.lista_por_rol = 'equipo' and m.lista_en is not null as mary,
           (x.entra and (m.lista_en at time zone 'America/Merida') <= dias.fecha + greatest(x.llega, '14:00'::time)) as a_tiempo
    from dias cross join lateral public._equipo_habs(dias.fecha) x
    left join public.equipo_habitaciones m on m.propiedad = 'hostel' and m.fecha = dias.fecha and m.habitacion = x.habitacion
    where not (x.entra and not x.sale and x.entra_cargada is not null
               and (x.entra_cargada at time zone 'America/Merida') > dias.fecha + time '13:00')
  ),
  rut as (select r.* from public.equipo_rutina_dias r join dias on dias.propiedad = r.propiedad and dias.fecha = r.fecha),
  olv as (select t as texto, count(*) as n from rut, unnest(rut.faltaron) t group by t order by count(*) desc, t limit 1)
  select case when public.es_dueno() then jsonb_build_object(
    'dias', (select count(*) from dias), 'cerrados', (select count(*) from dias where cerrado),
    'habs', (select count(*) from habs), 'marcadas', (select count(*) from habs where mary),
    'esperaban', (select count(*) from habs where entra), 'a_tiempo', (select count(*) from habs where mary and a_tiempo),
    'rutinas', (select coalesce(sum(total), 0) from rut), 'rutinas_hechas', (select coalesce(sum(hechas), 0) from rut),
    'rutinas_desde', (select min(fecha) from public.equipo_rutina_dias),
    'olvida', (select jsonb_build_object('texto', texto, 'veces', n) from olv)) end
$$;
revoke all on function public.equipo_cumplimiento(date) from public, anon;
grant execute on function public.equipo_cumplimiento(date) to authenticated;

commit;

-- 7) Los relojes (la base está en UTC; Progreso es UTC-6 todo el año)
select cron.schedule('recordar-salidas',    '30 17 * * *', $$select public.equipo_recordar('salidas');$$);
select cron.schedule('recordar-listas',     '0 19 * * *',  $$select public.equipo_recordar('listas');$$);
select cron.schedule('recordar-cierre',     '45 19 * * *', $$select public.equipo_recordar('cierre');$$);
select cron.schedule('recordar-duenos',     '30 20 * * *', $$select public.equipo_recordar('duenos');$$);
select cron.schedule('equipo-rutina-anota', '50 5 * * *',  $$select public.equipo_rutina_anotar();$$);

notify pgrst, 'reload schema';

-- Comprobar: 1 columna, 1 tabla, 6 funciones y 5 relojes.
select 'columna' as que, column_name::text as nombre from information_schema.columns where table_schema = 'public' and table_name = 'equipo_dias' and column_name = 'habs_sin_marcar'
union all select 'tabla', tablename::text from pg_tables where schemaname = 'public' and tablename = 'equipo_rutina_dias'
union all select 'función', proname::text from pg_proc where proname in ('equipo_rutina_anotar', '_equipo_habs', '_equipo_falta', '_equipo_recordatorio', 'equipo_recordar', 'equipo_cumplimiento')
union all select 'reloj', jobname::text from cron.job where jobname like 'recordar-%' or jobname = 'equipo-rutina-anota';

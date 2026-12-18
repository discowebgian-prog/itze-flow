-- Itzé Flow · Equipo: día libre de Mary (17 dic 2026).
-- Pegalo en Supabase › SQL Editor (consulta vacía) › Run. Se puede correr más de una vez.
-- Antes: equipo.sql y equipo_avisos.sql (ya están corridos). No cambia nada hasta que marquen un día libre.
-- Para volver atrás: supabase/dia_libre_volver_atras.sql. Para comprobar: supabase/dia_libre_comprobar.sql.
--
-- Un día marcado como libre:
--   · Las programadas que se repiten no se le cargan ese día (las de un solo día sí: las ve al volver).
--   · No le llegan avisos al celular. Los mensajes le quedan en la app para cuando vuelve.
--   · Solo los dueños lo pueden marcar o desmarcar.

begin;

do $$
begin
  if to_regclass('public.equipo_dias') is null or to_regprocedure('public.equipo_aviso()') is null then
    raise exception 'Falta correr antes equipo.sql y equipo_avisos.sql.';
  end if;
end $$;

-- 1) La marca, en el día
alter table public.equipo_dias add column if not exists libre boolean not null default false;

create or replace function public.equipo_dias_cuidar_libre() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.es_dueno() then return new; end if;
  if tg_op = 'INSERT' then
    if new.libre then raise exception 'Solo los dueños marcan el día libre.'; end if;
  elsif new.libre is distinct from old.libre then
    raise exception 'Solo los dueños marcan el día libre.';
  end if;
  return new;
end $$;
revoke all on function public.equipo_dias_cuidar_libre() from public, anon, authenticated;
drop trigger if exists equipo_dias_cuidar_libre on public.equipo_dias;
create trigger equipo_dias_cuidar_libre before insert or update on public.equipo_dias
  for each row execute function public.equipo_dias_cuidar_libre();

create or replace function public.equipo_es_libre(p_propiedad text, p_fecha date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.equipo_dias where propiedad = p_propiedad and fecha = p_fecha and libre)
$$;
revoke all on function public.equipo_es_libre(text, date) from public, anon, authenticated;

-- 2) Programadas: igual que antes, pero las que se repiten no se copian en un día libre
create or replace function public.equipo_programadas_hoy() returns integer
language plpgsql security definer set search_path = public as $$
declare
  hoy date := public.equipo_hoy();
  dow smallint := extract(dow from public.equipo_hoy())::smallint;
  n integer := 0;
  p record;
begin
  if auth.uid() is not null and not public.tiene_permiso('limpieza') then return 0; end if;
  for p in
    select * from public.equipo_tareas
    where tipo = 'programada'
      and ((coalesce(array_length(dias_semana, 1), 0) > 0 and dow = any(dias_semana) and fecha <= hoy
            and not public.equipo_es_libre(propiedad, hoy))
        or (coalesce(array_length(dias_semana, 1), 0) = 0 and fecha = hoy))
  loop
    insert into public.equipo_tareas (propiedad, texto, zona, tipo, fecha, de_rol, creada_por, creada_por_nombre, foto, plantilla_id)
    values (p.propiedad, p.texto, p.zona, 'hoy', hoy, 'dueno', p.creada_por, p.creada_por_nombre, p.foto, p.id)
    on conflict (plantilla_id, fecha) where plantilla_id is not null do nothing;
    if found then n := n + 1; end if;
    if coalesce(array_length(p.dias_semana, 1), 0) = 0 then
      delete from public.equipo_tareas where id = p.id;  -- un solo día: ya está copiada
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.equipo_programadas_hoy() from public, anon;
grant execute on function public.equipo_programadas_hoy() to authenticated;

-- 3) Marcar o desmarcar (solo dueños). Si el día ya tenía copiadas las que se repiten, quita las que no se hicieron;
--    al desmarcar hoy, las vuelve a cargar.
create or replace function public.equipo_dia_libre(p_fecha date, p_libre boolean, p_propiedad text default 'hostel') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not coalesce(public.es_dueno(), false) then raise exception 'Solo los dueños marcan el día libre.'; end if;
  if p_fecha is null or p_libre is null or p_fecha < public.equipo_hoy() - 7 or p_fecha > public.equipo_hoy() + 60 then
    raise exception 'Esa fecha no se puede marcar.';
  end if;
  insert into public.equipo_dias (propiedad, fecha, libre) values (p_propiedad, p_fecha, p_libre)
  on conflict (propiedad, fecha) do update set libre = excluded.libre;
  if p_libre then
    delete from public.equipo_tareas c using public.equipo_tareas p
    where c.plantilla_id = p.id and c.tipo = 'hoy' and c.fecha = p_fecha and not c.hecha and c.propiedad = p_propiedad
      and p.tipo = 'programada' and coalesce(array_length(p.dias_semana, 1), 0) > 0;
  elsif p_fecha = public.equipo_hoy() then
    perform public.equipo_programadas_hoy();
  end if;
end $$;
revoke all on function public.equipo_dia_libre(date, boolean, text) from public, anon;
grant execute on function public.equipo_dia_libre(date, boolean, text) to authenticated;

-- 4) Avisos: igual que antes, y además le dice a la app si el equipo está libre (hoy, o el día de esa tarea)
create or replace function public.equipo_aviso() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  extra jsonb := null;
  r record;
  j jsonb := to_jsonb(new);
  prop text := coalesce(j->>'propiedad', 'hostel');
  esta_libre boolean;
begin
  -- Habitaciones: quién sale, quién entra y desde cuándo está, desde las reservas (sin montos)
  if tg_table_name = 'equipo_habitaciones' then
    select
      max(huesped) filter (where fecha_salida = new.fecha) as sale,
      max(huesped) filter (where fecha_ingreso = new.fecha) as entra,
      max(huesped) filter (where fecha_ingreso < new.fecha and fecha_salida > new.fecha) as queda,
      max(fecha_ingreso::text) filter (where fecha_ingreso < new.fecha and fecha_salida > new.fecha) as desde,
      max(fecha_salida::text) filter (where fecha_ingreso < new.fecha and fecha_salida > new.fecha) as hasta
    into r
    from (
      select x.huesped, left(x.j->>'fecha_ingreso', 10)::date as fecha_ingreso, left(x.j->>'fecha_salida', 10)::date as fecha_salida
      from (select to_jsonb(q) as j, q.huesped from public.reservas q where q.habitacion::text = new.habitacion) x
      where coalesce(x.j->>'estado', '') not in ('cancelada', 'eliminada')
        and nullif(x.j->>'fecha_ingreso', '') is not null and nullif(x.j->>'fecha_salida', '') is not null
    ) t
    where fecha_ingreso <= new.fecha and fecha_salida >= new.fecha;
    extra := jsonb_build_object(
      'status', case when r.sale is not null and r.entra is not null then 'sale_entra'
                     when r.sale is not null then 'salida' when r.entra is not null then 'entrada'
                     when r.queda is not null then 'estancia' end,
      'guest', coalesce(r.sale, r.queda), 'guest_in', r.entra, 'checkin', r.desde, 'checkout', r.hasta);
  end if;
  esta_libre := public.equipo_es_libre(prop, public.equipo_hoy());
  if not esta_libre and tg_table_name = 'equipo_tareas' and j->>'tipo' = 'hoy' then
    esta_libre := public.equipo_es_libre(prop, (j->>'fecha')::date) and (j->>'fecha')::date > public.equipo_hoy();
  end if;
  perform net.http_post(
    url := public.flow_url() || '/api/push',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-flow-clave', (select clave from public.flow_secreto where id = 1)),
    body := jsonb_build_object('tipo', 'equipo', 'table', tg_table_name, 'type', tg_op,
                               'record', to_jsonb(new), 'old_record', case when tg_op = 'UPDATE' then to_jsonb(old) end,
                               'hab', extra, 'libre', esta_libre),
    timeout_milliseconds := 15000
  );
  return null;
end $$;
revoke all on function public.equipo_aviso() from public, anon, authenticated;

commit;

notify pgrst, 'reload schema';

-- Comprobar: tiene que salir la columna "libre" y la función "equipo_dia_libre".
select 'columna' as que, column_name::text as nombre from information_schema.columns where table_name = 'equipo_dias' and column_name = 'libre'
union all select 'función', proname::text from pg_proc where proname = 'equipo_dia_libre';

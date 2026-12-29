-- Tareas programadas que se acumulan: que no se repitan (Gian, 29 dic 2026).
-- Si la de antes quedó sin hacer y vuelve a tocar, queda una sola, la de hoy. Las hechas no se tocan.
-- Volver atrás: correr otra vez equipo_programadas_hoy() de dia_libre.sql.
begin;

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
    if found then
      n := n + 1;
      -- la misma tarea que quedó sin hacer de antes: queda solo la de hoy
      delete from public.equipo_tareas
      where plantilla_id = p.id and tipo = 'hoy' and fecha < hoy and not hecha;
    end if;
    if coalesce(array_length(p.dias_semana, 1), 0) = 0 then
      delete from public.equipo_tareas where id = p.id;  -- un solo día: ya está copiada
    end if;
  end loop;
  return n;
end $$;

-- Una sola vez: si ya hay repetidas sin hacer, queda la más nueva de cada una
delete from public.equipo_tareas a using public.equipo_tareas b
where a.tipo = 'hoy' and b.tipo = 'hoy' and a.plantilla_id = b.plantilla_id
  and not a.hecha and not b.hecha and a.fecha < b.fecha;

commit;

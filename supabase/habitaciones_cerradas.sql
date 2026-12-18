-- Itzé Flow · Cerrar habitación
-- Crea una tabla nueva. No toca reservas ni nada de lo que ya existe.
-- Se puede correr más de una vez sin problema.

create extension if not exists btree_gist with schema extensions;

create table if not exists public.habitaciones_cerradas (
  id          uuid primary key default gen_random_uuid(),
  habitacion  text not null check (habitacion <> ''),
  desde       date not null,          -- primera noche cerrada
  hasta       date,                   -- día en que se reabre (esa noche ya se vende); vacío = hasta nuevo aviso
  motivo      text not null default '',
  cerrada_por text,                   -- Gian / Marce
  creado_en   timestamptz not null default now(),
  constraint habitaciones_cerradas_fechas check (hasta is null or hasta > desde),
  -- la misma habitación no puede tener dos cierres encimados
  constraint habitaciones_cerradas_sin_encimar
    exclude using gist (habitacion with =, daterange(desde, hasta) with &&)
);

-- Permisos: los dueños hacen todo; el equipo solo ve
alter table public.habitaciones_cerradas enable row level security;
revoke all on public.habitaciones_cerradas from anon;
grant select, insert, update, delete on public.habitaciones_cerradas to authenticated;

drop policy if exists "cerradas: solo dueños" on public.habitaciones_cerradas;
create policy "cerradas: solo dueños" on public.habitaciones_cerradas
  for all to authenticated
  using (public.es_dueno()) with check (public.es_dueno());

drop policy if exists "cerradas: equipo ve" on public.habitaciones_cerradas;
create policy "cerradas: equipo ve" on public.habitaciones_cerradas
  for select to authenticated
  using (public.tiene_permiso('limpieza') or public.tiene_permiso('cotizar')
      or public.tiene_permiso('reservar') or public.tiene_permiso('checkin'));

-- Tiempo real: lo que cierra uno lo ven todos al instante
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public'
                   and tablename = 'habitaciones_cerradas') then
    alter publication supabase_realtime add table public.habitaciones_cerradas;
  end if;
end $$;

notify pgrst, 'reload schema';

-- Si salió bien, muestra: habitaciones_cerradas | true | 2
select c.relname as tabla, c.relrowsecurity as protegida,
       (select count(*) from pg_policies p
        where p.schemaname = 'public' and p.tablename = c.relname) as reglas
from pg_class c
where c.oid = 'public.habitaciones_cerradas'::regclass;

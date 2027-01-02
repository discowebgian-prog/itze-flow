-- Itzé Flow · Cambio de habitación: une los tramos de una misma estadía (ene 2027).
--   estadia_id → mismo valor en todos los tramos (vacío en las reservas comunes)
-- Solo suma una columna: no cambia ninguna reserva. Las reglas de acceso (RLS) de la tabla valen igual.
-- Se puede correr más de una vez. Vuelta atrás: estadia_volver_atras.sql
alter table public.reservas add column if not exists estadia_id uuid;
create index if not exists reservas_estadia_id_idx on public.reservas (estadia_id) where estadia_id is not null;
notify pgrst, 'reload schema';

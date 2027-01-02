-- Quita la unión entre tramos. Las reservas quedan todas, cada una por separado.
drop index if exists public.reservas_estadia_id_idx;
alter table public.reservas drop column if exists estadia_id;
notify pgrst, 'reload schema';

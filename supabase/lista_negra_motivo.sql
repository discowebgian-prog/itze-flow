-- Itzé Flow · Motivo de "no grato" (9 dic 2026).
-- Pegalo en Supabase › SQL Editor (consulta vacía) › Run. Se puede correr más de una vez.
-- Antes de probar la Preview y antes del merge (sin las columnas, marcar como no grato falla).
--
-- Al marcar a alguien como no grato se anota qué pasó, quién lo marcó y cuándo.
-- Así, quien cargue más adelante una reserva de esa persona sabe el motivo y se lo puede explicar.
-- Mary lo ve igual que los dueños (equipo_reservas_todas pasa todas las columnas menos montos y notas).

alter table public.reservas add column if not exists lista_negra_motivo text;
alter table public.reservas add column if not exists lista_negra_por text;
alter table public.reservas add column if not exists lista_negra_fecha timestamptz;

notify pgrst, 'reload schema';

-- Comprobar: tiene que aparecer 3 renglones con "ok"
select column_name as que, 'ok' as estado
from information_schema.columns
where table_schema = 'public' and table_name = 'reservas'
  and column_name in ('lista_negra_motivo', 'lista_negra_por', 'lista_negra_fecha');

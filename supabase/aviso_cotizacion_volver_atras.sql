-- Deshace aviso_cotizacion.sql. OJO: borra las cotizaciones anotadas en "Movimientos de Mary" (no toca reservas).
begin;
drop function if exists public.equipo_cotizo(text, date, date, text, numeric);
delete from public.equipo_movimientos where tipo = 'cotizacion';
alter table public.equipo_movimientos drop constraint if exists equipo_movimientos_tipo_check;
alter table public.equipo_movimientos add constraint equipo_movimientos_tipo_check
  check (tipo in ('nueva', 'edicion', 'cancelacion', 'checkin', 'checkout', 'cobro', 'nota'));
commit;
notify pgrst, 'reload schema';

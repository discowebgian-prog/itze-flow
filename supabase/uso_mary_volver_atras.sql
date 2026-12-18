-- Deshace uso_mary.sql. OJO: borra el registro de cotizaciones y de lecturas de documentos (no toca reservas).
select cron.unschedule(jobname) from cron.job where jobname in ('equipo-cotizaciones', 'equipo-cotizaciones-historial');
begin;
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
commit;
notify pgrst, 'reload schema';

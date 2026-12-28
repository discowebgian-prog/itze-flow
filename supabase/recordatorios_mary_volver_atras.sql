-- Itzé Flow · Vuelve atrás recordatorios_mary.sql. Se pierde el historial de rutinas; nada más.
-- La columna equipo_dias.habs_sin_marcar queda (la app publicada la usa al cerrar el día).
select cron.unschedule(jobname) from cron.job where jobname like 'recordar-%' or jobname = 'equipo-rutina-anota';
begin;
drop function if exists public.equipo_cumplimiento(date);
drop function if exists public.equipo_recordar(text);
drop function if exists public._equipo_recordatorio(text, text, timestamp);
drop function if exists public._equipo_falta(text, timestamp);
drop function if exists public._equipo_habs(date);
drop function if exists public.equipo_rutina_anotar();
drop table if exists public.equipo_rutina_dias;
commit;
notify pgrst, 'reload schema';

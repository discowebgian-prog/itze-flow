-- Apaga el aviso de habitaciones libres (9, 13 y 17 h) y borra sus funciones.
select cron.unschedule('flow-libres') where exists (select 1 from cron.job where jobname = 'flow-libres');
drop function if exists public.flow_libres_ahora();
drop function if exists public.flow_libres(text);
notify pgrst, 'reload schema';

-- Vuelta atrás de estadia_dia_a_dia.sql. No toca ninguna reserva.
-- Quita los dos avisos a Mary y la lista de cambios. Las otras 4 funciones (equipo_reservas_todas,
-- reservas_equipo_movimiento, equipo_aviso, flow_buen_dia) siguen dando todo lo que daban antes, así que pueden quedar;
-- si hace falta la versión anterior exacta, está en el archivo de supabase/ que la creó antes de enero de 2027.
select cron.unschedule('recordar-cambios-manana');
select cron.unschedule('recordar-cambios-hoy');
drop function if exists public.equipo_recordar_cambios(text);
drop function if exists public.equipo_cambios(date, date);
notify pgrst, 'reload schema';

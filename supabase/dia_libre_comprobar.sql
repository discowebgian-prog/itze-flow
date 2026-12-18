-- Itzé Flow · Día libre de Mary: comprobar (solo mira, no cambia nada).
select fecha, libre, empezo_en, cerrado from public.equipo_dias where libre order by fecha desc limit 20;

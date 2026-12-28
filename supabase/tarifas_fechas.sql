-- Tarifas: fechas especiales en días sueltos (ej. 3, 4 y 10 de febrero en un solo período).
-- Suma una columna vacía: los períodos cargados no cambian y siguen rigiendo de "desde" a "hasta".
-- Con `fechas`, el período rige SOLO esas noches; desde y hasta son la primera y la última.
-- Volver atrás: tarifas_fechas_volver_atras.sql
alter table public.tarifas add column if not exists fechas date[];

-- Que desde/hasta y la lista nunca se contradigan (ej. una app vieja abierta que cambie solo desde/hasta)
alter table public.tarifas drop constraint if exists tarifas_fechas_sueltas;
alter table public.tarifas add constraint tarifas_fechas_sueltas check (
  fechas is null
  or coalesce(
    cardinality(fechas) > 1 and array_position(fechas, null) is null
    and desde = fechas[1] and hasta = fechas[cardinality(fechas)],
    false)
);

notify pgrst, 'reload schema';

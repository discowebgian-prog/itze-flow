-- Vuelve atrás tarifas_fechas.sql. OJO: antes, revisar los períodos con días sueltos
-- (select nombre, fechas from public.tarifas where fechas is not null): sin la columna
-- pasarían a regir TODAS las noches de desde a hasta. Por eso, si queda alguno, no hace nada y avisa.
do $$
begin
  if exists (select 1 from public.tarifas where fechas is not null) then
    raise exception 'Hay períodos con días sueltos: eliminarlos o pasarlos a desde/hasta en Tarifas primero.';
  end if;
  alter table public.tarifas drop constraint if exists tarifas_fechas_sueltas;
  alter table public.tarifas drop column if exists fechas;
end $$;
notify pgrst, 'reload schema';

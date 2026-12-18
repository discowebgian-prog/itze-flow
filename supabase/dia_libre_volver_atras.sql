-- Itzé Flow · Día libre de Mary: volver atrás.
-- Sin ningún día marcado, las funciones nuevas hacen exactamente lo mismo que antes.
update public.equipo_dias set libre = false where libre;
-- Para que las programadas de hoy que no se cargaron vuelvan a aparecer:
select public.equipo_programadas_hoy();

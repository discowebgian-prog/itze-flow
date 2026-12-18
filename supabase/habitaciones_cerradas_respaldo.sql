-- Itzé Flow · Suma las habitaciones cerradas al respaldo automático (se puede correr más de una vez)
-- Cambia solo qué datos lee el respaldo. No toca ninguna tabla ni los respaldos ya guardados.
-- Necesita antes: respaldos.sql, gastos_fijos.sql y habitaciones_cerradas.sql.
-- OJO: si algún día se vuelve a correr gastos_fijos.sql o respaldos.sql, correr este después.

create or replace function public.flow_respaldo_datos(p_clave text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_res jsonb := '[]'; v_gas jsonb := '[]'; v_tar jsonb := '[]'; v_mov jsonb := '[]'; v_fij jsonb := '[]'; v_cer jsonb := '[]';
begin
  if not public.respaldo_permitido(p_clave) then return null; end if;
  select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_res from public.reservas r;
  begin select coalesce(jsonb_agg(to_jsonb(g)), '[]') into v_gas from public.gastos g; exception when undefined_table then null; end;
  begin select coalesce(jsonb_agg(to_jsonb(t)), '[]') into v_tar from public.tarifas t; exception when undefined_table then null; end;
  begin select coalesce(jsonb_agg(to_jsonb(m)), '[]') into v_mov from public.equipo_movimientos m; exception when undefined_table then null; end;
  begin select coalesce(jsonb_agg(to_jsonb(x)), '[]') into v_fij from public.gastos_fijos x; exception when undefined_table then null; end;
  begin select coalesce(jsonb_agg(to_jsonb(c)), '[]') into v_cer from public.habitaciones_cerradas c; exception when undefined_table then null; end;
  return jsonb_build_object('reservas', v_res, 'gastos', v_gas, 'tarifas', v_tar, 'movimientos', v_mov,
                            'gastos_fijos', v_fij, 'cierres', v_cer, 'hora', now());
end $$;
revoke all on function public.flow_respaldo_datos(text) from public;
grant execute on function public.flow_respaldo_datos(text) to anon, authenticated;

notify pgrst, 'reload schema';

-- Si salió bien, muestra: true
select pg_get_functiondef('public.flow_respaldo_datos(text)'::regprocedure) like '%habitaciones_cerradas%' as cierres_en_el_respaldo;

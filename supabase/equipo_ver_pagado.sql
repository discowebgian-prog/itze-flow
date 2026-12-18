-- Qué plata ve Mary en las reservas que no cargó ella (Gian, 18 dic 2026).
--   * Las que llegan (por llegar con entrada hoy o atrasadas) y las que entraron hoy, hasta la medianoche:
--     total, pagado, forma de pago y saldo, para cobrar igual que los dueños.
--   * Hospedadas de días anteriores: nada; solo "debe" (sí/no, sin monto) para avisar antes de que se vayan.
--   * Booking por llegar u hospedadas: solo "debe" (sí/no).
--   * Futuras, finalizadas y canceladas: nada.
-- Siguen ocultos siempre: tarifa, descuentos, costo del late check-out y notas internas.
-- No cambia datos: solo qué devuelve la función. Se puede correr más de una vez.
-- Si se vuelve a correr equipo_reservas_mary.sql o lista_negra_motivo.sql, correr después este.
-- Volver atrás: supabase/equipo_ver_pagado_volver_atras.sql
create or replace function public.equipo_reservas_todas() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare hoy text := to_char(now() at time zone 'America/Merida', 'YYYY-MM-DD');
begin
  if not (public.tiene_permiso('reservar') or public.tiene_permiso('checkin') or public.tiene_permiso('cotizar')) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(
      case when (j->>'cargada_por') = auth.uid()::text then j || jsonb_build_object('propia', true)
      else (j - 'monto' - 'monto_pagado' - 'tarifa_base' - 'descuento' - 'tipo_descuento' - 'motivo_descuento'
              - 'adicionales' - 'late_checkout_costo' - 'forma_pago' - 'notas')
           || jsonb_build_object('propia', false)
           || case
                when not booking and (
                       (estado = 'por_llegar' and ingreso <= hoy)
                    or (estado = 'hospedado' and (ingreso = hoy or exists (
                          -- entró atrasada (ej. de madrugada): cuenta el día en que Mary hizo el check-in
                          select 1 from public.equipo_movimientos m
                          where m.reserva_id = j->>'id' and (m.tipo = 'checkin' or m.con_checkin)
                            and to_char(m.creado_en at time zone 'America/Merida', 'YYYY-MM-DD') = hoy))))
                  then jsonb_build_object('monto', j->'monto', 'monto_pagado', j->'monto_pagado', 'forma_pago', j->'forma_pago')
                when estado = 'hospedado' or (booking and estado = 'por_llegar')
                  then jsonb_build_object('debe', coalesce(nullif(j->>'monto', '')::numeric, 0) > coalesce(nullif(j->>'monto_pagado', '')::numeric, 0))
                else '{}'::jsonb
              end
      end)
    from (
      select j, coalesce(j->>'estado', 'por_llegar') as estado, left(coalesce(j->>'fecha_ingreso', '9999'), 10) as ingreso,
             coalesce(j->>'canal', '') ilike '%booking%' as booking
      from (select to_jsonb(r) as j from public.reservas r) y
    ) x
    where estado <> 'eliminada'
  ), '[]'::jsonb);
end $$;

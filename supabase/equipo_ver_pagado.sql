-- Mary ve el total y lo pagado de las reservas que no cargó ella (Gian, 18 dic 2026), para cobrar igual que los dueños.
-- Solo en las que llegan: por llegar con entrada hoy (o de antes, sin check-in) y que no son de Booking.
-- Siguen ocultos: los montos de las futuras, hospedadas, finalizadas y canceladas (ahí solo ve el saldo, como antes),
-- la tarifa, los descuentos, el costo del late check-out y las notas internas.
-- No cambia datos: solo qué devuelve la función. Se puede correr más de una vez.
-- Si se vuelve a correr equipo_reservas_mary.sql o lista_negra_motivo.sql, correr después este.
-- Volver atrás: supabase/equipo_ver_pagado_volver_atras.sql
create or replace function public.equipo_reservas_todas() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.tiene_permiso('reservar') or public.tiene_permiso('checkin') or public.tiene_permiso('cotizar')) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(
      case when (j->>'cargada_por') = auth.uid()::text then j || jsonb_build_object('propia', true)
      else (j - 'monto' - 'monto_pagado' - 'tarifa_base' - 'descuento' - 'tipo_descuento' - 'motivo_descuento'
              - 'adicionales' - 'late_checkout_costo' - 'forma_pago' - 'notas')
           || jsonb_build_object('propia', false, 'saldo',
                case when coalesce(j->>'canal', '') ilike '%booking%' then null
                     else greatest(coalesce(nullif(j->>'monto', '')::numeric, 0) - coalesce(nullif(j->>'monto_pagado', '')::numeric, 0), 0) end)
           || case when coalesce(j->>'estado', 'por_llegar') = 'por_llegar'
                    and left(coalesce(j->>'fecha_ingreso', '9999'), 10) <= to_char(now() at time zone 'America/Merida', 'YYYY-MM-DD')
                    and coalesce(j->>'canal', '') not ilike '%booking%'
                   then jsonb_build_object('monto', j->'monto', 'monto_pagado', j->'monto_pagado', 'forma_pago', j->'forma_pago')
                   else '{}'::jsonb end
      end)
    from (select to_jsonb(r) as j from public.reservas r) x
    where coalesce(j->>'estado', '') <> 'eliminada'
  ), '[]'::jsonb);
end $$;

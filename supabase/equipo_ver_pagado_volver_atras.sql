-- Vuelve equipo_reservas_todas() a como estaba: en las reservas ajenas, solo el saldo.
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
      end)
    from (select to_jsonb(r) as j from public.reservas r) x
    where coalesce(j->>'estado', '') <> 'eliminada'
  ), '[]'::jsonb);
end $$;

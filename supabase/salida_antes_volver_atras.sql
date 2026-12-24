-- Vuelta atrás de salida_antes.sql. Las reservas quedan con la salida y los montos que tengan; solo se pierde la marca "se fue antes".
begin;
drop function if exists public.salida_antes(text, numeric, boolean, text);
drop function if exists public.salida_antes_devolucion(text, numeric, text);
drop function if exists public.salida_antes_deshacer(text, text);
alter table public.reservas drop column if exists salida_antes;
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

create or replace function public.equipo_aviso() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
declare
  extra jsonb := null;
  r record;
  j jsonb := to_jsonb(new);
  prop text := coalesce(j->>'propiedad', 'hostel');
  esta_libre boolean;
begin
  -- Habitaciones: quién sale, quién entra y desde cuándo está, desde las reservas (sin montos)
  if tg_table_name = 'equipo_habitaciones' then
    select
      max(huesped) filter (where fecha_salida = new.fecha) as sale,
      max(huesped) filter (where fecha_ingreso = new.fecha) as entra,
      max(huesped) filter (where fecha_ingreso < new.fecha and fecha_salida > new.fecha) as queda,
      max(fecha_ingreso::text) filter (where fecha_ingreso < new.fecha and fecha_salida > new.fecha) as desde,
      max(fecha_salida::text) filter (where fecha_ingreso < new.fecha and fecha_salida > new.fecha) as hasta
    into r
    from (
      select x.huesped, left(x.j->>'fecha_ingreso', 10)::date as fecha_ingreso, left(x.j->>'fecha_salida', 10)::date as fecha_salida
      from (select to_jsonb(q) as j, q.huesped from public.reservas q where q.habitacion::text = new.habitacion) x
      where coalesce(x.j->>'estado', '') not in ('cancelada', 'eliminada')
        and nullif(x.j->>'fecha_ingreso', '') is not null and nullif(x.j->>'fecha_salida', '') is not null
    ) t
    where fecha_ingreso <= new.fecha and fecha_salida >= new.fecha;
    extra := jsonb_build_object(
      'status', case when r.sale is not null and r.entra is not null then 'sale_entra'
                     when r.sale is not null then 'salida' when r.entra is not null then 'entrada'
                     when r.queda is not null then 'estancia' end,
      'guest', coalesce(r.sale, r.queda), 'guest_in', r.entra, 'checkin', r.desde, 'checkout', r.hasta);
  end if;
  esta_libre := public.equipo_es_libre(prop, public.equipo_hoy());
  if not esta_libre and tg_table_name = 'equipo_tareas' and j->>'tipo' = 'hoy' then
    esta_libre := public.equipo_es_libre(prop, (j->>'fecha')::date) and (j->>'fecha')::date > public.equipo_hoy();
  end if;
  perform net.http_post(
    url := public.flow_url() || '/api/push',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-flow-clave', (select clave from public.flow_secreto where id = 1)),
    body := jsonb_build_object('tipo', 'equipo', 'table', tg_table_name, 'type', tg_op,
                               'record', to_jsonb(new), 'old_record', case when tg_op = 'UPDATE' then to_jsonb(old) end,
                               'hab', extra, 'libre', esta_libre),
    timeout_milliseconds := 15000
  );
  return null;
end $$;

commit;
notify pgrst, 'reload schema';

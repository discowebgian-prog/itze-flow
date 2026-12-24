-- Itzé Flow · "Se van antes" (24 dic 2026): el huésped se va antes de la fecha de salida, incluso el mismo día que llegó.
-- La salida pasa a ser hoy, se hace el check-out, la habitación queda libre y se conserva la reserva con lo cobrado.
-- No cambia ninguna reserva existente: suma una columna vacía y tres funciones. Se puede correr más de una vez.
-- Vuelta atrás: salida_antes_volver_atras.sql.
-- Si se vuelve a correr equipo_ver_pagado.sql o dia_libre.sql, correr después este.

begin;

-- { original: salida que tenía, en: cuándo se registró, por: quién, devuelto: plata devuelta, perdonado: saldo que ya no pagan }
alter table public.reservas add column if not exists salida_antes jsonb;

-- 1) Registrar que se van antes. Dueños: con devolución y saldo. Equipo (permiso checkin): solo la salida, sin tocar plata.
create or replace function public.salida_antes(p_id text, p_devuelto numeric default 0, p_perdona boolean default false, p_quien text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.reservas;
  hoy date := public.equipo_hoy();
  dueno boolean := public.es_dueno();
  dev numeric := coalesce(p_devuelto, 0);
  total numeric; pagado numeric; perd numeric := 0;
  quien text;
begin
  if not dueno then
    perform public.equipo_puede_reserva(p_id, 'checkin');
    if dev <> 0 or coalesce(p_perdona, false) then raise exception 'La devolución la cargan Gian o Marce.'; end if;
  end if;
  select * into r from public.reservas where id::text = p_id for update;
  if not found or coalesce(r.estado, '') = 'eliminada' then raise exception 'No se encontró la reserva.'; end if;
  -- 'finalizada' con salida futura = ya le hicieron el check-out común, pero la habitación sigue figurando ocupada
  if coalesce(r.estado, '') not in ('hospedado', 'finalizada') then raise exception 'Solo se puede con alguien que ya está hospedado.'; end if;
  if r.fecha_salida <= hoy then raise exception 'Hoy ya es su día de salida: alcanza con el check-out.'; end if;
  if r.fecha_ingreso > hoy then raise exception 'Esta reserva todavía no empezó.'; end if;
  total := coalesce(nullif(r.monto, '')::numeric, 0);
  pagado := coalesce(nullif(r.monto_pagado, '')::numeric, 0);
  if dev < 0 or dev > pagado then raise exception 'La devolución no puede ser mayor que lo pagado.'; end if;
  if p_perdona then perd := greatest(total - pagado, 0); end if;
  quien := case when dueno then nullif(p_quien, '') else public.mi_nombre() end;

  update public.reservas set
    estado = 'finalizada',
    fecha_salida = hoy,
    monto = case when dev + perd > 0 then (total - dev - perd)::text else monto end,
    monto_pagado = case when dev > 0 then (pagado - dev)::text else monto_pagado end,
    modificado_por = quien,
    salida_antes = jsonb_build_object('original', r.fecha_salida, 'en', now(), 'por', quien, 'devuelto', dev, 'perdonado', perd)
  where id = r.id;

  -- En los movimientos de Mary: por qué fue ese check-out
  if not dueno then
    update public.equipo_movimientos set nota = 'Se fue antes: salía el ' || to_char(r.fecha_salida, 'DD/MM')
    where id = (select id from public.equipo_movimientos where reserva_id = p_id and tipo = 'checkout' order by creado_en desc limit 1);
  end if;

  -- Hay que volver a prepararla, aunque hoy ya se hubiera marcado lista por otra salida. Primero se limpia la marca
  -- y después se anota la salida: así también sale el aviso "ya salieron".
  if nullif(r.habitacion, '') is not null then
    update public.equipo_habitaciones set salieron_en = null, salieron_por_nombre = null, lista_en = null, lista_por_nombre = null
    where propiedad = 'hostel' and fecha = hoy and habitacion = r.habitacion;
    insert into public.equipo_habitaciones (propiedad, fecha, habitacion, salieron_en, salieron_por_nombre)
    values ('hostel', hoy, r.habitacion, now(), quien)
    on conflict (propiedad, fecha, habitacion) do update
      set salieron_en = excluded.salieron_en, salieron_por_nombre = excluded.salieron_por_nombre;
  end if;
end $$;

-- 2) Cambiar después la devolución (dueños): parte de lo que hay hoy más lo que se había descontado
create or replace function public.salida_antes_devolucion(p_id text, p_devuelto numeric, p_quien text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.reservas; dev numeric := coalesce(p_devuelto, 0); antes numeric; total numeric; pagado numeric;
begin
  if not public.es_dueno() then raise exception 'Sin permiso.'; end if;
  select * into r from public.reservas where id::text = p_id for update;
  if not found or r.salida_antes is null then raise exception 'No se encontró la salida anticipada.'; end if;
  antes := coalesce((r.salida_antes->>'devuelto')::numeric, 0);
  total := coalesce(nullif(r.monto, '')::numeric, 0) + antes;
  pagado := coalesce(nullif(r.monto_pagado, '')::numeric, 0) + antes;
  if dev < 0 or dev > pagado then raise exception 'La devolución no puede ser mayor que lo pagado.'; end if;
  update public.reservas set monto = greatest(total - dev, 0)::text, monto_pagado = (pagado - dev)::text,
    modificado_por = nullif(p_quien, ''), salida_antes = r.salida_antes || jsonb_build_object('devuelto', dev)
  where id = r.id;
end $$;

-- 3) Deshacer (dueños): vuelve a hospedado con su salida y sus montos, si la habitación sigue libre
create or replace function public.salida_antes_deshacer(p_id text, p_quien text default null)
returns void language plpgsql security definer set search_path = public as $$
declare r public.reservas; orig date; hoy date := public.equipo_hoy(); dev numeric; perd numeric;
begin
  if not public.es_dueno() then raise exception 'Sin permiso.'; end if;
  select * into r from public.reservas where id::text = p_id for update;
  if not found or r.salida_antes is null then raise exception 'No se encontró la salida anticipada.'; end if;
  orig := (r.salida_antes->>'original')::date;
  if orig <= hoy then raise exception 'La estadía original ya terminó.'; end if;
  if exists (select 1 from public.reservas x where x.id <> r.id and x.habitacion = r.habitacion
             and coalesce(x.estado, '') not in ('cancelada', 'eliminada')
             and x.fecha_ingreso < orig and x.fecha_salida > r.fecha_salida) then
    raise exception 'La habitación ya está ocupada por otra reserva.';
  end if;
  dev := coalesce((r.salida_antes->>'devuelto')::numeric, 0);
  perd := coalesce((r.salida_antes->>'perdonado')::numeric, 0);
  update public.reservas set
    estado = 'hospedado', fecha_salida = orig, salida_antes = null, modificado_por = nullif(p_quien, ''),
    monto = case when dev + perd > 0 then (coalesce(nullif(monto, '')::numeric, 0) + dev + perd)::text else monto end,
    monto_pagado = case when dev > 0 then (coalesce(nullif(monto_pagado, '')::numeric, 0) + dev)::text else monto_pagado end
  where id = r.id;
  update public.equipo_habitaciones set salieron_en = null, salieron_por_nombre = null
  where propiedad = 'hostel' and fecha = r.fecha_salida and habitacion = r.habitacion;
end $$;

revoke all on function public.salida_antes(text, numeric, boolean, text) from public, anon;
revoke all on function public.salida_antes_devolucion(text, numeric, text) from public, anon;
revoke all on function public.salida_antes_deshacer(text, text) from public, anon;
grant execute on function public.salida_antes(text, numeric, boolean, text) to authenticated;
grant execute on function public.salida_antes_devolucion(text, numeric, text) to authenticated;
grant execute on function public.salida_antes_deshacer(text, text) to authenticated;

-- 4) Lo que ve Mary: igual que equipo_ver_pagado.sql, con la salida anticipada sin montos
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
           -- Se fue antes: la fecha y quién lo registró, sin los montos
           || case when jsonb_typeof(j->'salida_antes') = 'object'
                then jsonb_build_object('salida_antes', (j->'salida_antes') - 'devuelto' - 'perdonado') else '{}'::jsonb end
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

-- 5) Aviso "ya salieron": igual que dia_libre.sql, pero quien llegó y se fue el mismo día solo cuenta como que sale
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
      (array_agg(huesped order by fecha_ingreso desc) filter (where fecha_salida = new.fecha))[1] as sale,
      max(huesped) filter (where fecha_ingreso = new.fecha and fecha_salida > new.fecha) as entra,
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

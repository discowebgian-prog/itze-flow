-- Itzé Flow · Cambio de habitación, parte 2: el día a día (ene 2027). Necesita estadia.sql.
-- No toca ninguna reserva: crea 2 funciones, 2 horarios y actualiza 4 funciones que ya existen.
-- Publicar primero la app (la base llama a /api/push con datos nuevos). Vuelta atrás: estadia_dia_a_dia_volver_atras.sql

-- 1. Qué reservas de esos días son tramos de una estadía (para Habitaciones de hoy; sin montos)
create or replace function public.equipo_cambios(p_desde date, p_hasta date)
returns table(id text, estadia_id text) language sql stable security definer set search_path to 'public' as $function$
  select r.id::text, r.estadia_id::text from public.reservas r
  where public.tiene_permiso('limpieza') and r.estadia_id is not null
    and coalesce(r.estado, '') not in ('cancelada', 'eliminada')
    and r.fecha_ingreso <= p_hasta and r.fecha_salida >= p_desde and p_hasta - p_desde <= 31;
$function$;
revoke all on function public.equipo_cambios(date, date) from public, anon;
grant execute on function public.equipo_cambios(date, date) to authenticated, service_role;

-- 2. Mary ve el saldo de TODA la estadía cuando le toca ver el de un tramo (el día que llega o que se cambia)
create or replace function public.equipo_reservas_todas()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare hoy text := to_char(now() at time zone 'America/Merida', 'YYYY-MM-DD');
begin
  if not (public.tiene_permiso('reservar') or public.tiene_permiso('checkin') or public.tiene_permiso('cotizar')) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    with x as (
      select j, coalesce(j->>'estado', 'por_llegar') as estado, left(coalesce(j->>'fecha_ingreso', '9999'), 10) as ingreso,
             coalesce(j->>'canal', '') ilike '%booking%' as booking, nullif(j->>'estadia_id', '') as estadia
      from (select to_jsonb(r) as j from public.reservas r) y
    ), v as (
      select x.*, (not booking and (
                 (estado = 'por_llegar' and ingreso <= hoy)
              or (estado = 'hospedado' and (ingreso = hoy or exists (
                    -- entró atrasada (ej. de madrugada): cuenta el día en que Mary hizo el check-in
                    select 1 from public.equipo_movimientos m
                    where m.reserva_id = j->>'id' and (m.tipo = 'checkin' or m.con_checkin)
                      and to_char(m.creado_en at time zone 'America/Merida', 'YYYY-MM-DD') = hoy))))) as ve
      from x
    )
    select jsonb_agg(
      case when (j->>'cargada_por') = auth.uid()::text then j || jsonb_build_object('propia', true)
      else (j - 'monto' - 'monto_pagado' - 'tarifa_base' - 'descuento' - 'tipo_descuento' - 'motivo_descuento'
              - 'adicionales' - 'late_checkout_costo' - 'forma_pago' - 'notas')
           || jsonb_build_object('propia', false)
           -- Se fue antes: la fecha y quién lo registró, sin los montos
           || case when jsonb_typeof(j->'salida_antes') = 'object'
                then jsonb_build_object('salida_antes', (j->'salida_antes') - 'devuelto' - 'perdonado') else '{}'::jsonb end
           || case
                when ve or (estadia is not null and not booking and estado <> 'cancelada'
                            and estadia in (select w.estadia from v w where w.ve and w.estadia is not null))
                  then jsonb_build_object('monto', j->'monto', 'monto_pagado', j->'monto_pagado', 'forma_pago', j->'forma_pago')
                when estado = 'hospedado' or (booking and estado = 'por_llegar')
                  then jsonb_build_object('debe', coalesce(nullif(j->>'monto', '')::numeric, 0) > coalesce(nullif(j->>'monto_pagado', '')::numeric, 0))
                else '{}'::jsonb
              end
      end)
    from v
    where estado <> 'eliminada'
  ), '[]'::jsonb);
end $function$;

-- 3. Movimientos de Mary: una estadía nueva es UN solo aviso (no uno por tramo), y el cambio se cuenta como cambio
create or replace function public.reservas_equipo_movimiento()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  n jsonb := to_jsonb(new);
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else null end;
  t text;
  pag_n numeric := coalesce(nullif(n->>'monto_pagado', '')::numeric, 0);
  pag_o numeric := coalesce(nullif(o->>'monto_pagado', '')::numeric, 0);
  monto numeric := null;
  hab text := n->>'habitacion';
  salida text := left(n->>'fecha_salida', 10);
  cambio text := null;
  sin_firma text[] := array['modificado_por', 'actualizado_en'];
begin
  if auth.uid() is null or public.es_dueno() then return null; end if;
  if tg_op = 'INSERT' then t := 'nueva'; monto := nullif(n->>'monto', '')::numeric;
  elsif (n->>'estado') is distinct from (o->>'estado') and n->>'estado' = 'hospedado' then t := 'checkin';
  elsif (n->>'estado') is distinct from (o->>'estado') and n->>'estado' = 'finalizada' then t := 'checkout';
  elsif (n->>'estado') is distinct from (o->>'estado') and n->>'estado' in ('cancelada', 'eliminada') then t := 'cancelacion';
  elsif pag_n > pag_o then t := 'cobro'; monto := pag_n - pag_o;
  elsif coalesce(n->>'nota_equipo', '') is distinct from coalesce(o->>'nota_equipo', '')
        and (n - sin_firma - 'nota_equipo') is not distinct from (o - sin_firma - 'nota_equipo') then t := 'nota';
  elsif (n - sin_firma) is distinct from (o - sin_firma) then t := 'edicion';
  else return null;
  end if;
  if new.estadia_id is not null then
    if t = 'nueva' then
      -- Los tramos entran juntos: avisa solo el primero, con toda la estadía
      if exists (select 1 from public.reservas s where s.estadia_id = new.estadia_id and s.id <> new.id
                   and s.fecha_ingreso < new.fecha_ingreso and s.xmin::text = (pg_current_xact_id()::xid)::text) then return null; end if;
      if exists (select 1 from public.reservas s where s.estadia_id = new.estadia_id and s.id <> new.id
                   and s.xmin::text = (pg_current_xact_id()::xid)::text) then
        select string_agg(s.habitacion::text, ' → ' order by s.fecha_ingreso), max(s.fecha_salida)::text,
               sum(coalesce(nullif(s.monto::text, '')::numeric, 0)), sum(coalesce(nullif(s.monto_pagado::text, '')::numeric, 0))
          into hab, salida, monto, pag_n
          from public.reservas s where s.estadia_id = new.estadia_id and coalesce(s.estado, '') not in ('cancelada', 'eliminada');
      end if;
    elsif t in ('edicion', 'cancelacion') then
      -- El mismo cambio guardado en todos los tramos: un solo aviso
      if exists (select 1 from public.equipo_movimientos m join public.reservas s on s.id::text = m.reserva_id
                 where s.estadia_id = new.estadia_id and s.id <> new.id and m.tipo = t and m.creado_en > now() - interval '15 seconds') then return null; end if;
    elsif t = 'checkin' then
      select 'Viene de la ' || ltrim(s.habitacion::text, 'Pp') into cambio from public.reservas s
        where s.estadia_id = new.estadia_id and s.fecha_salida = new.fecha_ingreso and coalesce(s.estado, '') not in ('cancelada', 'eliminada') limit 1;
    elsif t = 'checkout' then
      select 'Se cambia a la ' || ltrim(s.habitacion::text, 'Pp') into cambio from public.reservas s
        where s.estadia_id = new.estadia_id and s.fecha_ingreso = new.fecha_salida and coalesce(s.estado, '') not in ('cancelada', 'eliminada') limit 1;
    end if;
  end if;
  insert into public.equipo_movimientos (propiedad, reserva_id, tipo, huesped, habitacion, fecha_ingreso, fecha_salida,
                                         canal, monto, pagado, forma_pago, por_nombre, por_usuario, nota, con_checkin)
  values (coalesce(nullif(n->>'propiedad', ''), 'hostel'), n->>'id', t, n->>'huesped', hab,
          left(n->>'fecha_ingreso', 10), salida, n->>'canal', monto,
          case when t = 'nueva' then pag_n end, n->>'forma_pago', public.mi_nombre(), auth.uid(),
          coalesce(cambio, case when t in ('nota', 'nueva') then nullif(n->>'nota_equipo', '') end),
          t = 'nueva' and n->>'estado' = 'hospedado');
  return null;
end $function$;

-- 4. Avisos de habitaciones: suma a dónde se cambia, de dónde viene y si ya está esperando
create or replace function public.equipo_aviso()
returns trigger language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare
  extra jsonb := null;
  r record;
  c record;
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
    -- Cambio de habitación ese día
    select max(b.habitacion::text) filter (where a.habitacion::text = new.habitacion) as va_a,
           max(a.habitacion::text) filter (where b.habitacion::text = new.habitacion) as viene_de,
           coalesce(bool_or(a.estado = 'finalizada' and b.estado = 'por_llegar') filter (where b.habitacion::text = new.habitacion), false) as espera
    into c
    from public.reservas a join public.reservas b on b.estadia_id = a.estadia_id and b.fecha_ingreso = a.fecha_salida
    where a.fecha_salida = new.fecha and a.estadia_id is not null
      and coalesce(a.estado, '') not in ('cancelada', 'eliminada') and coalesce(b.estado, '') not in ('cancelada', 'eliminada');
    extra := jsonb_build_object(
      'status', case when r.sale is not null and r.entra is not null then 'sale_entra'
                     when r.sale is not null then 'salida' when r.entra is not null then 'entrada'
                     when r.queda is not null then 'estancia' end,
      'guest', coalesce(r.sale, r.queda), 'guest_in', r.entra, 'checkin', r.desde, 'checkout', r.hasta,
      'va_a', c.va_a, 'viene_de', c.viene_de, 'espera', c.espera);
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
end $function$;

-- 5. El "Buen día" de las 8:00 sabe cuáles son cambios de habitación
create or replace function public.flow_buen_dia(p_clave text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  hoy text := ((now() at time zone 'America/Merida')::date)::text;
begin
  if p_clave is null or p_clave <> (select clave from public.flow_secreto where id = 1) then
    return null;
  end if;
  return jsonb_build_object(
    'reservas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'huesped', r.huesped, 'habitacion', r.habitacion,
        'fecha_ingreso', r.fecha_ingreso, 'fecha_salida', r.fecha_salida, 'estado', r.estado,
        'monto', r.monto, 'monto_pagado', r.monto_pagado, 'cantidad_huespedes', r.cantidad_huespedes,
        'late_checkout_hora', r.late_checkout_hora, 'estadia_id', r.estadia_id,
        'grupo_id', r.grupo_id, 'grupo_titular', r.grupo_titular, 'grupo_reservante', r.grupo_reservante))
      from public.reservas r
      where r.fecha_ingreso::text = hoy or r.fecha_salida::text = hoy
    ), '[]'::jsonb),
    'subs', coalesce((
      select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth, 'quien', s.quien))
      from public.push_subs s
    ), '[]'::jsonb)
  );
end;
$function$;

-- 6. Aviso a Mary: el día anterior (12:15) y esa mañana (8:05). En su día libre no le llega.
create or replace function public.equipo_recordar_cambios(p_cuando text)
returns void language plpgsql security definer set search_path to 'public', 'extensions' as $function$
declare dia date := public.equipo_hoy() + case when p_cuando = 'manana' then 1 else 0 end; lista jsonb;
begin
  if public.equipo_es_libre('hostel', public.equipo_hoy()) then return; end if;
  select jsonb_agg(jsonb_build_object('huesped', b.huesped, 'de', a.habitacion, 'a', b.habitacion) order by b.habitacion) into lista
  from public.reservas a join public.reservas b on b.estadia_id = a.estadia_id and b.fecha_ingreso = a.fecha_salida
  where a.fecha_salida = dia and a.estadia_id is not null and b.estado = 'por_llegar'
    and coalesce(a.estado, '') not in ('cancelada', 'eliminada');
  if lista is null then return; end if;
  perform net.http_post(
    url := public.flow_url() || '/api/push',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-flow-clave', (select clave from public.flow_secreto where id = 1)),
    body := jsonb_build_object('tipo', 'equipo', 'table', 'recordatorio', 'type', 'INSERT',
                               'record', jsonb_build_object('momento', 'cambios', 'cuando', p_cuando, 'cambios', lista)),
    timeout_milliseconds := 15000
  );
end $function$;
revoke all on function public.equipo_recordar_cambios(text) from public, anon, authenticated;
select cron.schedule('recordar-cambios-manana', '15 18 * * *', $$select public.equipo_recordar_cambios('manana');$$);
select cron.schedule('recordar-cambios-hoy', '5 14 * * *', $$select public.equipo_recordar_cambios('hoy');$$);

notify pgrst, 'reload schema';

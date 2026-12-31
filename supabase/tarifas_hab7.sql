-- Precios de la Habitación 7 (corrido el 31 dic 2026 con el OK de Gian). Solo suma la clave "hab7" a cada período.
-- Entre la 6 y la 4; en la Normal, Lun–Mié igual que la 4. Se puede correr dos veces: no pisa precios ya cargados.
update public.tarifas t
set precios = t.precios || jsonb_build_object('hab7', jsonb_build_object('entre', v.e, 'finde', v.f, 'extra', 200))
from (values
  ('Normal', 990, 1090),
  ('Vacaciones invierno, Navidad y año nuevo', 1090, 1090),
  ('Carnaval intermedio', 1240, 1240),
  ('Pleno carnaval', 1340, 1340)
) v(n, e, f)
where t.nombre = v.n and not (t.precios ? 'hab7');
-- Volver atrás: update public.tarifas set precios = precios - 'hab7';

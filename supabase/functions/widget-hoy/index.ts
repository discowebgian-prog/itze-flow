// Datos para el widget de iPhone de Itzé Flow. Solo lectura y sin clave, a propósito:
// devuelve habitación, fechas, estado, tarifas y cierres (sin el motivo). Nunca huéspedes, contactos ni pagos.
// Se publica en Supabase (Edge Function `widget-hoy`, sin verificar JWT). Necesita antes supabase/tarifas_fechas.sql.
const BASE = Deno.env.get('SUPABASE_URL') + '/rest/v1/';
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const leer = async (ruta: string) => {
  const r = await fetch(BASE + ruta, { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
  if (!r.ok) throw new Error('lectura ' + r.status);
  return await r.json();
};
// Fecha de Mérida (UTC-6 todo el año), más n días: AAAA-MM-DD
const dia = (n: number) => new Date(Date.now() - 6 * 3600000 + n * 86400000).toISOString().slice(0, 10);

Deno.serve(async (req: Request) => {
  if (req.method !== 'GET') return new Response('Solo lectura', { status: 405 });
  try {
    const hoy = dia(0), hasta = dia(13);
    const [reservas, tarifas, cierres] = await Promise.all([
      leer(`reservas?select=habitacion,fecha_ingreso,fecha_salida,estado&estado=not.in.(eliminada,cancelada)&fecha_salida=gte.${hoy}&fecha_ingreso=lte.${hasta}&order=fecha_ingreso.asc&limit=200`),
      leer(`tarifas?select=desde,hasta,fechas,precios,creado_en&or=(hasta.is.null,hasta.gte.${hoy})&limit=50`),
      // Habitaciones cerradas: desde = primera noche cerrada, hasta = día en que se reabre (vacío = hasta nuevo aviso)
      leer(`habitaciones_cerradas?select=habitacion,desde,hasta&desde=lte.${hasta}&or=(hasta.is.null,hasta.gt.${hoy})&limit=50`),
    ]);
    // Primero el período con menos noches y, si empatan, el más nuevo (igual que lib/rates.ts)
    const largo = (t: any) => (t.fechas?.length ? t.fechas.length : t.desde && t.hasta ? (Date.parse(t.hasta) - Date.parse(t.desde)) / 86400000 + 1 : Infinity);
    tarifas.sort((a: any, b: any) => (largo(a) === largo(b) ? 0 : largo(a) - largo(b)) || String(b.creado_en).localeCompare(String(a.creado_en)));
    return Response.json({
      reservas: reservas.map((r: any) => ({ h: r.habitacion, i: r.fecha_ingreso, s: r.fecha_salida, e: r.estado })),
      // Días sueltos: van como un período de una noche cada uno, así el widget no cobra las del medio
      tarifas: tarifas.flatMap((t: any) =>
        t.fechas?.length
          ? t.fechas.filter((f: string) => f >= hoy && f <= hasta).map((f: string) => ({ d: f, a: f, p: t.precios }))
          : [{ d: t.desde, a: t.hasta, p: t.precios }]),
      cierres: cierres.map((c: any) => ({ h: c.habitacion, d: c.desde, r: c.hasta })),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error(e);
    return Response.json({ error: 'No se pudo leer' }, { status: 503 });
  }
});

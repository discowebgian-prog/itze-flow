/* eslint-disable */
// @ts-nocheck
import { useState, useEffect, useMemo, useRef } from 'react';
import { ResDrawer } from './components/reservations/ResDrawer';
import { ResForm } from './components/reservations/ResForm';
import { Quoter, QuoteButton } from './components/Quoter';
import { Icon } from './components/ui/Icon';
import { Modal } from './components/ui/Modal';
import { useW } from './hooks/useW';
import { PROPS, INIT_RES, COUNTRIES } from './lib/constants';
import { TODAY, fmt, diffDays } from './lib/dates';
import { supabase } from './lib/supabase';
import { findDuplicates } from './lib/duplicates';
import { checkoutTimePassed, lateCostOf, extensionDe, findConflicts } from './lib/reservations';
import { groupOf, groupBooker, bookerOf, newGroupId, PERSON_FIELDS } from './lib/groups';
import { Dashboard } from './pages/Dashboard';
import { FinancePage } from './pages/FinancePage';
import { GuestsPage } from './pages/GuestsPage';
import { Login } from './pages/Login';
import { RatesPage } from './pages/RatesPage';
import { ResList } from './pages/ResList';
import { Timeline } from './pages/Timeline';
import appLayoutCss from './styles/app-layout.css?raw';
import { AnimatePresence, motion } from 'motion/react';
import { Backdrop, PopCard, SPRING_POP, SPRING_SHEET } from './components/ui/Motion';
import { Toast, OfflineBanner, useOnline } from './components/ui/Toast';
import { toque } from './lib/toque';
import { ConToque } from './components/ui/ConToque';
import { estadiaOf, rutaText } from './lib/estadia';
import { roomNum } from './lib/availability';
import { notify, notifyError, humanError, SAVED, checkInText, checkOutText, deleteText, afterCheckIn, afterCheckOut, afterPay, describeChange, describeChanges, nowMerida as horaMerida } from './lib/voice';
import { WhoAmI } from './components/ui/WhoAmI';
import { getDeviceName, setDeviceName } from './lib/device';
import { syncPush, sendPush } from './lib/push';
import { anotarEstado, retoma } from './lib/actualizar';
import { ROLES, esDueno, puede, haySesionAbierta, haySesionDueno, recordarSesion, volverSesion } from './lib/roles';
import { autoGuardarLocal } from './lib/respaldos';
import { EquipoHome } from './pages/EquipoHome';
import { EquipoView } from './pages/equipo/EquipoView';
import { prepRes, soloContacto } from './lib/resDb';
import { useMovimientos } from './lib/movimientos';
import { rowToRes } from './lib/resMap';
import { cargarCierres, useCierres } from './lib/cierresDb';
import { CierreForm } from './components/CierreForm';


// ── APP ───────────────────────────────────────────────────────────────────────
export default function AppMejorada() {
  const [user, setUser] = useState(null);
  const [volviendo, setVolviendo] = useState(() => haySesionAbierta() || !!retoma); // recuperando la sesión (queda abierta, o recarga por versión nueva)
  const [sinRed, setSinRed] = useState(() => haySesionDueno() && !navigator.onLine); // dueños en el celular: hay sesión abierta pero falta conexión
  const [res, setRes] = useState(INIT_RES);
  // Decisiones de "misma persona / son distintas" sobre huéspedes (tabla huespedes_decisiones)
  const [guestDecisions, setGuestDecisions] = useState([]);
  const [decisionsOk, setDecisionsOk] = useState(false);
  // Tarifario (tabla tarifas): períodos Normal, promos y fechas especiales
  const [tarifas, setTarifas] = useState([]);
  const [tarifasOk, setTarifasOk] = useState(false);
  const [tarifasLoading, setTarifasLoading] = useState(true);
  // Habitaciones cerradas: al cambiar la lista se redibuja todo (la disponibilidad las lee de lib/cierres)
  const cierres = useCierres();
  const [cierreModal, setCierreModal] = useState(null); // { cierre } para editar · { inicio } para uno nuevo
  const [tab, setTab] = useState(retoma?.tab || 'dashboard');
  const [highlightStatus, setHighlightStatus] = useState(null);
  const winW = useW();
  const isMobile = winW < 769;
  // Igual que el CSS (app-layout.css): tablet/compu angosta de 769 a 1280 px inclusive (menú lateral angosto)
  const isTablet = winW >= 769 && winW <= 1280;

  // ── QUIÉN HIZO CADA CAMBIO (avisos entre Gian y Marce) ──
  // Todo lo que esta app escribe en reservas lleva modificado_por = quien usa este aparato
  // (supabase/modificado_por.sql). El check-out automático firma 'Flow' (no avisa).
  const whoRef = useRef('');
  const resRef = useRef(res);
  resRef.current = res;
  // Foto de las reservas justo antes de escribir: así el aviso al otro aparato puede decir qué cambió
  // (cuando vuelve el eco del tiempo real, la pantalla ya muestra el cambio)
  const writeRef = useRef({ at: 0, res: [] });
  const markWrite = () => {
    if (Date.now() - writeRef.current.at > 3000) writeRef.current = { at: Date.now(), res: resRef.current };
    else writeRef.current.at = Date.now();
  };
  // OJO: adentro va supabase.from('reservas') directo (si se llama a rdb, se llama a sí mismo y no guarda nada)
  const rdb = {
    update: (obj) => {
      if (obj.modificado_por !== 'Flow') markWrite();
      return supabase.from('reservas').update({ modificado_por: whoRef.current || null, ...obj });
    },
    insert: (rows) => {
      markWrite();
      return supabase.from('reservas').insert(rows.map((r) => ({ modificado_por: whoRef.current || null, ...r })));
    },
  };

  // Tarifas: si la tabla todavía no existe, la pestaña Tarifas avisa que falta el SQL
  const fetchTarifas = async () => {
    const { data, error } = await supabase.from('tarifas').select('*');
    setTarifasLoading(false);
    if (error) {
      console.error('Error al cargar tarifas:', error);
      setTarifasOk(false);
      return;
    }
    setTarifas(data || []);
    setTarifasOk(true);
  };

  // 1. CARGA DE DATOS Y VIGILANTE DE INICIO
  // Espera al login: con RLS activo, sin sesión la base no devuelve datos.
  useEffect(() => {
    // El equipo no carga reservas, tarifas ni decisiones: su vista llega aparte (EquipoHome)
    if (!user?.id || !esDueno(user)) return undefined;

    const fetchReservas = async () => {
      const { data, error } = await supabase
        .from('reservas')
        .select('*')
        .is('fecha_eliminacion', null);

      if (error) {
        console.error('Error al cargar reservas:', error);
        return;
      }

      // Hora actual estricta en Progreso, Yucatán
      const nowMerida = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Merida" }));
      const horaActual = nowMerida.getHours();
      const hoyFmt = fmt(nowMerida);

      const reservasCargadas = data.map((item) => {
        const nacionalidad = item.nacionalidad || 'MX';
        const pais = COUNTRIES.find((c) => c.code === nacionalidad);
        const prefijo = pais ? pais.prefix : '+52';

        let telefonoLimpio = item.telefono || '';
        if (telefonoLimpio.startsWith(prefijo)) {
          telefonoLimpio = telefonoLimpio.replace(prefijo, '').trim();
        }

        let estado = item.estado || 'por_llegar';
        let fechaCheckout = item.fecha_salida || '';

        // ── AUTO CHECK-OUT AL CARGAR LA APP (desde las 14:00, o la hora del late check-out) ──
        if (estado === 'hospedado' && checkoutTimePassed(fechaCheckout, item.late_checkout_hora, nowMerida, hoyFmt)) {
            estado = 'finalizada';
            rdb.update({ estado: 'finalizada', modificado_por: 'Flow' }).eq('id', item.id).then();
        }

        return {
          id: item.id,
          propertyId: item.propiedad || 'hostel',
          guestName: item.huesped || '',
          room: item.habitacion || '',
          checkIn: item.fecha_ingreso || '',
          checkOut: fechaCheckout,
          status: estado,
          totalAmount: Number(item.monto) || 0,
          paid: Number(item.monto_pagado) || 0,
          source: item.canal || 'Directo — Puerta',
          guestNationality: nacionalidad,
          guestDocType: item.tipo_doc || '',
          guestDoc: item.num_doc || '',
          guestPhonePrefix: prefijo,
          guestPhone: telefonoLimpio,
          guestEmail: item.email || '',
          company: item.empresa || '',
          birthDate: item.fecha_nacimiento || '',
          lateCheckout: item.late_checkout_hora || '',
          lateCost: item.late_checkout_costo ?? '',
          totalGuests: Number(item.cantidad_huespedes) || 1,
          companions: item.acompanantes || [],
          paymentMethod: item.forma_pago || 'Efectivo',
          pin_acceso: item.pin_acceso || '',
          url_ine_frente: item.url_ine_frente || null,
          url_ine_dorso: item.url_ine_dorso || null,
          pricing: {
                ratePerNight: Number(item.tarifa_base) || 0,
                discountType: item.tipo_descuento || (Number(item.descuento) > 0 ? 'monto_fijo' : 'ninguno'),
                discountValue: Number(item.descuento) || 0,
                discountReason: item.motivo_descuento || '',
                additionals: Array.isArray(item.adicionales) ? item.adicionales : []
              },
          notes: item.notas || '',
          notas: item.notas || '',
          requiresInvoice: item.solicita_factura === 'true' || item.solicita_factura === true,
          solicita_factura: item.solicita_factura === 'true' || item.solicita_factura === true, // <--- ¡AQUÍ ESTÁ LA COMA QUE FALTABA!
          lista_negra: item.lista_negra === true || item.lista_negra === 'true',
          // Por qué es no grato, quién y cuándo lo marcó (supabase/lista_negra_motivo.sql)
          listaNegraMotivo: item.lista_negra_motivo || '',
          listaNegraPor: item.lista_negra_por || '',
          listaNegraFecha: item.lista_negra_fecha || null,
          // Reserva de grupo (varias habitaciones de un mismo titular)
          grupoId: item.grupo_id || null,
          grupoTitular: item.grupo_titular === true,
          grupoReservante: item.grupo_reservante || null,
          // Cambio de habitación: tramos de una misma estadía (supabase/estadia.sql)
          estadiaId: item.estadia_id || null,
          // Paso 9: la cargó alguien del equipo ("Cargada por Mary" en el panel)
          cargadaPor: item.cargada_por || null,
          cargadaPorNombre: item.cargada_por_nombre || '',
          // Nota para el equipo (la ve Mary en Habitaciones de hoy); undefined si falta la columna
          notaEquipo: 'nota_equipo' in item ? item.nota_equipo || '' : undefined,
          // Hora de llegada que dijo el huésped (hora_llegada.sql); undefined si falta la columna
          horaLlegada: 'hora_llegada' in item ? String(item.hora_llegada || '').slice(0, 5) : undefined,
          // Extensión de estadía (mejoras_nov.sql): undefined si la columna todavía no existe
          extendidaNoches: 'extendida_noches' in item ? Number(item.extendida_noches) || 0 : undefined,
          checkoutOriginal: item.checkout_original || null,
          // Se fue antes (salida_antes.sql): undefined si la columna todavía no existe
          salidaAntes: 'salida_antes' in item ? item.salida_antes || null : undefined,
          // Cuándo se cargó (Asesor IA: anticipación de las reservas); null si la base no la tiene
          createdAt: item.created_at || null,
        };
      });

      setRes(reservasCargadas);
    };

    const fetchDecisiones = async () => {
      const { data, error } = await supabase.from('huespedes_decisiones').select('*');
      if (error) {
        // Si la tabla todavía no existe, la revisión de duplicados queda apagada
        console.error('Error al cargar decisiones de huéspedes:', error);
        setDecisionsOk(false);
        return;
      }
      setGuestDecisions(data || []);
      setDecisionsOk(true);
    };

    fetchReservas();
    fetchDecisiones();
    fetchTarifas();
    cargarCierres();

    // Aviso de lo que hizo la otra persona ("Marce hizo el check-in de Ana López (P2)").
    // Se juntan los cambios que llegan seguidos (un grupo son varias filas) y sale un solo cartelito.
    let pend = [];
    let pendTimer = null;
    // Lo que hizo ESTE aparato: aviso al celular de los demás (con la app cerrada), vía /api/push
    let mine = [];
    let mineTimer = null;
    const announce = (payload) => {
      const row = payload.new || {};
      const by = row.modificado_por;
      if (!by || by === 'Flow') return;
      if (by === whoRef.current) {
        const w = writeRef.current;
        if (Date.now() - w.at > 8000) return; // lo hizo otro aparato con el mismo nombre
        const prev = w.res.find((r) => String(r.id) === String(row.id));
        const dm = describeChange(by, payload.eventType, row, prev);
        if (!dm) return;
        mine.push(dm);
        clearTimeout(mineTimer);
        mineTimer = setTimeout(() => {
          sendPush(describeChanges(mine), by);
          mine = [];
        }, 1200);
        return;
      }
      const old = resRef.current.find((r) => String(r.id) === String(row.id));
      const d = describeChange(by, payload.eventType, row, old);
      if (!d) return;
      pend.push(d);
      clearTimeout(pendTimer);
      pendTimer = setTimeout(() => {
        notify(describeChanges(pend), 'info');
        pend = [];
      }, 1200);
    };

    const canalReservas = supabase
      .channel('cambios-en-vivo')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reservas' },
        (payload) => {
          announce(payload);
          setTimeout(() => {
            fetchReservas(); 
          }, 500);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'huespedes_decisiones' },
        () => fetchDecisiones()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tarifas' },
        () => fetchTarifas()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'habitaciones_cerradas' },
        () => cargarCierres()
      )
      .subscribe();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchReservas();
        fetchDecisiones();
        fetchTarifas();
        cargarCierres();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    // Al volver internet, se pone al día solo
    const handleOnline = () => {
      fetchReservas();
      fetchDecisiones();
      fetchTarifas();
      cargarCierres();
    };
    window.addEventListener('online', handleOnline);

    return () => {
      supabase.removeChannel(canalReservas);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
    };
  }, [user?.id]);

  // 2. VIGILANTE SILENCIOSO EN TIEMPO REAL (Por si la App queda abierta)
  useEffect(() => {
    const vigilante = setInterval(() => {
      const nowMerida = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Merida" }));
      
      {
        const hoyFmt = fmt(nowMerida);
        
        setRes((prevRes) => {
          // Desde las 14:00, o a la hora del late check-out si la reserva tiene
          const paraHacerCheckout = prevRes.filter(r => r.status === 'hospedado' && checkoutTimePassed(r.checkOut, r.lateCheckout, nowMerida, hoyFmt));
          
          if (paraHacerCheckout.length === 0) return prevRes; // Todo en orden
          
          console.log(`⏰ Check-out automático (Mérida) para ${paraHacerCheckout.length} reservas.`);
          
          // Actualiza en Supabase silenciosamente
          paraHacerCheckout.forEach(r => {
            rdb.update({ estado: 'finalizada', modificado_por: 'Flow' }).eq('id', r.id).then();
          });

          // Actualiza visualmente en tiempo real
          return prevRes.map(r => 
            paraHacerCheckout.some(pc => pc.id === r.id) 
              ? { ...r, status: 'finalizada', checkOutAt: nowMerida.toISOString() } 
              : r
          );
        });
      }
    }, 60000); // Revisa cada minuto

    return () => clearInterval(vigilante);
  }, []);

  // Estados restaurados: Las "memorias" que controlan tu interfaz
  const [drawer, setDrawer] = useState(null);
  const [modal, setModal] = useState(null);
  const [ciModal, setCiModal] = useState(null);
  const [coModal, setCoModal] = useState(null);
  const [propStatus, setPropStatus] = useState({});
  const [calView, setCalView] = useState('timeline');
  const [prefill, setPrefill] = useState({});
  const [calOffset, setCalOffset] = useState(-2);
  // Al salir del calendario, vuelve a quedar en hoy: la próxima vez que se abra arranca
  // en hoy (pedido de Gian). Dentro del calendario se puede navegar libre, y el salto a
  // una reserva recién guardada sigue funcionando porque ahí se entra al calendario.
  useEffect(() => {
    if (tab !== 'calendario') setCalOffset(-2);
  }, [tab]);

  // Cierra la sesión de este dispositivo; el resto del equipo sigue conectado.
  const handleLogout = async () => {
    recordarSesion(null);
    await supabase.auth.signOut({ scope: 'local' });
    setRes([]);
    setUser(null);
  };

  // Posibles huéspedes duplicados (se recalcula solo cuando cambian reservas o decisiones)
  const dupPairs = useMemo(
    () => (decisionsOk ? findDuplicates(res.filter((r) => !r.deleted), guestDecisions) : []),
    [res, guestDecisions, decisionsOk]
  );

  // El equipo (Mary) queda con la sesión abierta en su celular: antes, cada vez que el teléfono cerraba la app
  // había que escribir la clave de nuevo, y un aviso la llevaba al login. Los dueños también, solo en el celular;
  // si no hay conexión, esperan acá y entran solos al volver (sin volver a pedirles la clave).
  useEffect(() => {
    if (!volviendo) return;
    let vivo = true, reintento;
    const probar = () => volverSesion(supabase, !!retoma).then((u) => {
      if (!vivo) return;
      if (u === 'red' && haySesionDueno()) { setSinRed(true); reintento = setTimeout(probar, 4000); return; }
      if (u && u !== 'red') { recordarSesion(u); setUser(u); }
      setVolviendo(false);
    });
    probar();
    return () => { vivo = false; clearTimeout(reintento); };
  }, [volviendo]);
  // Para seguir adentro y en la misma pestaña si la app se actualiza sola
  anotarEstado(user ? { tab } : null);
  // 1. Verificación de Login
  // Cotizar (antes del "if (!user)": los useState no pueden ir después de un return)
  const [quoterOpen, setQuoterOpen] = useState(false);
  const [quoteDates, setQuoteDates] = useState(null); // { ci, co } al cotizar desde los días tocados del calendario
  // Sin conexión: franja ámbar arriba (y cartelito al volver)
  const online = useOnline();
  // Quién usa este aparato (Gian / Marce): se pregunta la primera vez y se recuerda acá
  const [deviceName, setDeviceNameState] = useState(getDeviceName);
  const [whoOpen, setWhoOpen] = useState(false);
  // El equipo firma con el nombre de su perfil (Mary), no con el del aparato
  whoRef.current = (esDueno(user) ? deviceName : '') || user?.name || '';
  // Avisos con la app cerrada: renueva la suscripción de este aparato con su nombre
  useEffect(() => {
    // Por ahora solo los dueños reciben avisos (los del equipo llegan en el paso 7)
    if (user?.id && esDueno(user) && deviceName) syncPush(deviceName);
  }, [user?.id, deviceName]);
  // Respaldo en la carpeta de la compu (si la eligieron en Finanzas › Respaldos): guarda el nuevo al abrir
  useEffect(() => {
    if (user?.id && esDueno(user)) autoGuardarLocal();
  }, [user?.id]);
  // Desde el aviso de cumpleaños de Inicio: qué huésped resaltar en Huéspedes › Cumpleaños
  const [guestFocus, setGuestFocus] = useState(null);
  const [ratesPrefill, setRatesPrefill] = useState(null); // período nuevo para Tarifas (desde un evento de Inicio)
  useEffect(() => {
    if (tab !== 'huespedes') setGuestFocus(null);
  }, [tab]);
  const pickWho = (name) => {
    setDeviceName(name);
    setDeviceNameState(name);
    setWhoOpen(false);
    notify(`Listo, ${name} · este aparato queda a tu nombre`);
  };
  // Animación al cambiar de pantalla: de qué lado entra la nueva (según el orden del menú)
  const prevTabRef = useRef(tab);
  const tabDirRef = useRef(0);
  // Movimientos de Mary con reservas (paso 9): solo dueños; lista para marcar "Visto" en Inicio y en Equipo
  const movs = useMovimientos(!!user && esDueno(user), tab === 'equipo');

  if (!user && volviendo) return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', fontFamily: 'var(--font)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, textAlign: 'center' }}>
      {sinRed && (
        <>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--ink)' }}>Sin conexión</div>
          <div style={{ fontSize: 14, color: 'var(--mut)', lineHeight: 1.4 }}>Apenas vuelva el internet, entrás solo.</div>
          <button className="tap" onClick={() => setVolviendo(false)} style={{ background: 'none', border: 'none', padding: '12px 16px', fontFamily: 'inherit', fontSize: 14, fontWeight: 600, color: 'var(--acc)', cursor: 'pointer' }}>Entrar con clave</button>
        </>
      )}
    </div>
  );
  if (!user) return <Login onLogin={(u) => { recordarSesion(u); setUser(u); }} />;
  // Equipo (y staff, sin uso todavía): no ve nada del resto de Flow.
  // Con el permiso "limpieza" (Mary) ve su sección Equipo, igual que hoy en Itzé Limpieza (paso 5).
  if (!esDueno(user)) return puede(user, 'limpieza')
    ? <EquipoView user={user} standalone onLogout={handleLogout} />
    : <EquipoHome user={user} onLogout={handleLogout} />;

  const isAdmin = esDueno(user);
  // Nombre para anotar quién cargó/eliminó/decidió algo
  const who = deviceName || user.name || 'Usuario desconocido';
  // Numerito rojo de "posibles duplicados" en el menú
  const dupDotStyle = {
    position: 'absolute',
    top: -6,
    right: -9,
    minWidth: 16,
    height: 16,
    padding: '0 4px',
    borderRadius: 8,
    background: 'var(--c-EF4444)',
    color: '#fff',
    fontSize: 10,
    fontWeight: 800,
    lineHeight: '16px',
    textAlign: 'center',
    boxSizing: 'border-box',
  };
  const dupCount = isAdmin ? dupPairs.length : 0;
  // Numeritos rojos del menú: Huéspedes = posibles duplicados; Equipo = movimientos de Mary sin ver
  // + otros avisos de Mary (notas, insumos, habitación lista…) que llegaron desde la última vez que entraron
  const navDots = { huespedes: dupCount, equipo: movs.pendientes.length + movs.otros };
  const navDotTitle = { huespedes: 'Posibles huéspedes duplicados para revisar', equipo: 'Novedades de Mary' };
  // Tocar un movimiento de Mary abre el panel de esa reserva
  const openMov = (m) => {
    // Una cotización no tiene reserva: abre Cotizar con esas fechas
    if (String(m.tipo).startsWith('cotizacion')) return openQuoteDates(m.fecha_ingreso, m.fecha_salida);
    const r = res.find((x) => String(x.id) === String(m.reserva_id));
    if (r) setDrawer(r);
    else if (m.tipo === 'documento') notify('Era una reserva nueva: si Mary la guardó, está en sus movimientos.', 'info');
    else notify('Esa reserva ya no está en Flow (puede que se haya eliminado).', 'info');
  };
  const marcarVisto = (ids) => movs.marcarVisto(ids, who);

  // Guarda la decisión de un admin sobre un par de huéspedes
  const decideGuests = async (pair, decision) => {
    const [clave_a, clave_b] = [pair.a.key, pair.b.key].sort();
    const { error } = await supabase
      .from('huespedes_decisiones')
      .upsert([{ clave_a, clave_b, decision, decidido_por: who }], {
        onConflict: 'clave_a,clave_b',
      });
    if (error) {
      notifyError(error, 'guardar la decisión');
      return false;
    }
    const { data } = await supabase.from('huespedes_decisiones').select('*');
    if (data) setGuestDecisions(data);
    return true;
  };

  const undoGuestDecision = async (id) => {
    const { error } = await supabase.from('huespedes_decisiones').delete().eq('id', id);
    if (error) {
      notifyError(error, 'deshacer');
      return;
    }
    setGuestDecisions((ds) => ds.filter((d) => d.id !== id));
  };

  // 2. Definición de permisos y datos
  const visProps = PROPS;
  const visRes = res.filter(
    (r) => visProps.some((p) => p.id === r.propertyId) && !r.deleted
  );
  const propsWS = visProps;
  const effectiveCalView = calView;
  const initProp = visProps[0]?.id;

  // 3. Pestañas permitidas
  const TABS_ALL = [
    { id: 'dashboard', label: 'Inicio', icon: 'home' },
    { id: 'calendario', label: 'Calendario', icon: 'calendar' },
    { id: 'reservas', label: 'Reservas', icon: 'list' },
    // Propiedades se sacó del menú (10 nov 2026): sus tareas y notas competían con Itzé Limpieza
    // y no se guardaban. Vuelve como ficha de cada propiedad cuando haya más de una (ver decisiones).
    { id: 'huespedes', label: 'Huéspedes', icon: 'users' },
    { id: 'finanzas', label: 'Finanzas', icon: 'finance' },
    { id: 'tarifas', label: 'Tarifas', icon: 'tag' },
    // Equipo (paso 5): la ex Itzé Limpieza, con "Ver como Mary". Mary la ve a pantalla completa.
    { id: 'equipo', label: 'Equipo', icon: 'sparkles' },
  ];
  if (prevTabRef.current !== tab) {
    const ix = (id) => TABS_ALL.findIndex((t) => t.id === id);
    tabDirRef.current = ix(tab) > ix(prevTabRef.current) ? 1 : -1;
    prevTabRef.current = tab;
  }
  // Solo los dueños llegan hasta acá (el equipo ve EquipoHome): menú completo
  const TABS = TABS_ALL;

  // Funciones operativas restauradas
  // queue: reservas que siguen después de guardar esta (cambio de habitación desde Cotizar)
  // chain: { i, total } para el título "2 de 3"
  const openAdd = (pid = '', date = '', initial = null, rooms = null, queue = [], chain = null, desdeCotizar = false) => {
    setPrefill({ pid, date, initial, rooms, queue, chain, desdeCotizar, key: Date.now() });
    setModal('new');
  };
  // Cotizar: ventana sin crear reserva; "Reservar" abre el formulario ya cargado
  const openQuote = () => {
    setQuoteDates(null);
    setQuoterOpen(true);
  };
  const openQuoteDates = (ci, co) => {
    setQuoteDates({ ci, co });
    setQuoterOpen(true);
  };
  const goTo = (newTab, data) => {
    if (newTab === 'abrir_reserva') {
      setDrawer(data);
    } else {
      setTab(newTab);
      // Desde el inicio ("En casa", "Ocupación de hoy") el calendario se abre en hoy,
      // igual que el botón "Hoy" del calendario
      if (newTab === 'calendario') setCalOffset(-2);
      if (typeof data === 'string') {
        setHighlightStatus(data);
        setTimeout(() => setHighlightStatus(null), 2700);
      }
      // { birthday: clave del huésped } → Huéspedes › Cumpleaños con su tarjeta resaltada
      if (data && typeof data === 'object' && 'birthday' in data) setGuestFocus({ key: data.birthday || null });
      // { nuevoPeriodo: { nombre, desde, hasta } } → Tarifas con el formulario de período nuevo ya lleno (radar de eventos)
      if (data && typeof data === 'object' && data.nuevoPeriodo) setRatesPrefill(data.nuevoPeriodo);
    }
  };
  // Convierte una reserva de la app al formato de la base (y al de la pantalla)
  // prepRes (fila de la base) vive en src/lib/resDb.ts: lo usan también Equipo (paso 9)

  // Guarda una reserva, o varias:
  // - input es un array → reserva de grupo nueva (todas las habitaciones en un solo pedido:
  //   si falla una, no se guarda ninguna)
  // - opts.also → otras habitaciones del grupo a actualizar junto con esta
  const saveRes = async (input, opts = {}) => {
    try {
      const lista = Array.isArray(input) ? input : [input];
      const first = lista[0];

      if (!Array.isArray(input) && input.id) {
        // 1. EDICIÓN (esta habitación y, si se eligió "todo el grupo", las demás)
        // Extensión de estadía: si a una hospedada se le corrió la salida más tarde, se anota
        const todas = [input, ...(opts.also || [])].map((r) => {
          const prev = res.find((x) => x.id === r.id);
          const ext = extensionDe(prev, r.checkOut);
          return ext ? { ...r, ...ext } : prev && prev.extendidaNoches !== undefined && r.extendidaNoches === undefined
            ? { ...r, extendidaNoches: prev.extendidaNoches, checkoutOriginal: prev.checkoutOriginal }
            : r;
        });
        const preparadas = todas.map((r) => ({ id: r.id, ...prepRes(r) }));
        for (const p of preparadas) {
          const { error } = await rdb.update(p.datosLimpios).eq('id', p.id);
          if (error) throw error;
        }
        setRes((prev) =>
          prev.map((r) => {
            const p = preparadas.find((x) => x.id === r.id);
            return p ? p.reservaParaEstado : r;
          })
        );

      } else {
        // 2. NUEVA RESERVA (una o varias habitaciones)
        const momentoExacto = new Date().toLocaleString('es-MX', {
          timeZone: 'America/Merida',
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit'
        });
        const responsable = who;

        const preparadas = lista.map((r) => {
          const p = prepRes(r);
          p.datosLimpios.fecha_carga = momentoExacto;
          p.datosLimpios.usuario_carga = responsable;
          p.reservaParaEstado.fecha_carga = momentoExacto;
          p.reservaParaEstado.usuario_carga = responsable;
          return p;
        });

        const { data, error } = await rdb.insert(preparadas.map((p) => p.datosLimpios))
          .select();

        if (error) {
          if (first.grupoId && /grupo_/.test(error.message || '')) {
            throw Object.assign(new Error('falta correr el SQL de grupos en Supabase (supabase/grupos_reservante.sql).'), { code: '42703' });
          }
          if (first.estadiaId && /estadia_id/.test(error.message || '')) {
            throw Object.assign(new Error('falta correr el SQL de cambio de habitación en Supabase (supabase/estadia.sql).'), { code: '42703' });
          }
          throw error;
        }

        const nuevas = preparadas.map((p, i) => ({
          ...p.reservaParaEstado,
          id: data && data[i] ? data[i].id : 'r' + Date.now() + i,
        }));
        setRes((prev) => [...prev, ...nuevas]);
      }

      setModal(null);

      // ¡LA MAGIA DEL SALTO! Calculamos la distancia en días y movemos el calendario
      const diasDistancia = diffDays(fmt(TODAY), first.checkIn);
      setCalOffset(diasDistancia - 2); // Lo centramos dejando 2 días de margen a la izquierda
      setTab('calendario'); // Forzamos ir a la pestaña del calendario para ver la reserva
      
      // Editar que hizo check-in, check-out o saldó la cuenta: mismo cartelito al centro que desde el panel
      if (!Array.isArray(input) && input.id) {
        const prev = res.find((r) => r.id === input.id);
        const touched = [input, ...(opts.also || [])];
        const after = res.map((r) => touched.find((t) => t.id === r.id) || r);
        const ids = touched.map((t) => t.id);
        const debt = (r) => (Number(r?.totalAmount) || 0) - (Number(r?.paid) || 0);
        if (prev && prev.status !== 'hospedado' && input.status === 'hospedado') {
          notify(afterCheckIn(touched, after), 'ok', { center: true, breve: true });
          return true;
        }
        if (prev && prev.status !== 'finalizada' && input.status === 'finalizada') {
          notify(afterCheckOut(touched, after), 'ok', { center: true });
          return true;
        }
        if (prev && Number(input.paid) > Number(prev.paid) && debt(prev) > 0) {
          notify(afterPay(ids, after), 'ok', { center: true });
          return true;
        }
      }
      // Cartelito que se va solo
      notify(
        Array.isArray(input) && input.length > 1
          ? input[0].estadiaId
            ? SAVED.estadia(input)
            : SAVED.grupo(input)
          : opts.also?.length && first.estadiaId
          ? SAVED.estadiaCambios(first)
          : opts.also?.length
          ? SAVED.grupoCambios(first)
          : !Array.isArray(input) && input.id
          ? SAVED.cambios(first)
          : SAVED.reserva(first)
      );
      return true;
    } catch (err) {
      // El formulario queda abierto con lo que se escribió
      notifyError(err, Array.isArray(input) && input.length > 1 ? 'guardar el grupo' : 'guardar la reserva', { keep: true });
      return false;
    }
  };
  // "Cargar" desde la reserva el día que llega: guarda solo los datos del huésped y vuelve a la reserva
  // (also: grupo, si se eligió pasar los datos del titular a las habitaciones que todavía los tienen)
  const saveContacto = async (input, opts = {}) => {
    const todas = [input, ...(opts.also || [])];
    const cambios = {};
    for (const r of todas) {
      const datos = soloContacto(prepRes(r).datosLimpios);
      if (opts.also?.length && r.grupoReservante) datos.grupo_reservante = r.grupoReservante;
      const { error } = await rdb.update(datos).eq('id', r.id);
      if (error) {
        notifyError(error, 'guardar los datos', { keep: true });
        return false;
      }
      const c = { companions: r.companions || [], ...(opts.also?.length ? { grupoReservante: r.grupoReservante } : {}) };
      PERSON_FIELDS.forEach((k) => (c[k] = r[k]));
      cambios[r.id] = c;
    }
    const base = res.find((r) => r.id === input.id) || modal?.data;
    setRes((prev) => prev.map((r) => (cambios[r.id] ? { ...r, ...cambios[r.id] } : r)));
    setModal(null);
    setDrawer({ ...base, ...cambios[input.id] });
    notify(opts.also?.length ? (input.estadiaId ? SAVED.estadiaCambios(input) : SAVED.grupoCambios(input)) : SAVED.cambios(input));
    return true;
  };
  const updateRes = async (id, changes) => {
    const before = res.find((r) => r.id === id);
    // Extensión de estadía (arrastrar la barra de una hospedada hacia más tarde)
    const ext = extensionDe(before, changes.checkOut);
    if (ext) changes = { ...changes, ...ext };
    // 1. Movemos la reserva visualmente al instante para que la app se sienta rápida
    setRes(res.map((r) => (r.id === id ? { ...r, ...changes } : r)));

    // 2. Le mandamos los datos a la nube para que las demás pantallas se enteren
      const { error } = await rdb.update({
          fecha_ingreso: changes.checkIn,
          fecha_salida: changes.checkOut,
          habitacion: changes.room,
          ...(ext ? { checkout_original: ext.checkoutOriginal, extendida_noches: ext.extendidaNoches } : {}),
        })
        .eq('id', id);

    if (error) {
      // Vuelve a donde estaba, para que la pantalla no muestre algo que no se guardó
      if (before) setRes((prev) => prev.map((r) => (r.id === id ? before : r)));
      notifyError(error, 'mover la reserva');
    }
  };
  const delRes = async (idOrIds) => {
    const ids = Array.isArray(idOrIds) ? idOrIds : [idOrIds];
    // Capturamos la fecha y hora exacta con la zona horaria de Progreso, Yucatán
    const momentoExacto = new Date().toLocaleString('es-MX', {
      timeZone: 'America/Merida',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit'
    });

    const responsable = who;

    // 1. Borrado Lógico en Supabase
    const { error } = await rdb.update({ 
        estado: 'eliminada',
        fecha_eliminacion: momentoExacto,
        usuario_eliminacion: responsable
      })
      .in('id', ids);

    if (error) {
      notifyError(error, 'eliminar la reserva');
      return;
    }

    // 2. La sacamos de la vista inmediatamente
    setRes((prev) => prev.filter((r) => !ids.includes(r.id)));
    setDrawer(null);
    notify(SAVED.eliminada(ids.length));
  };

  // Cobro desde el panel: cambia lo pagado (y la forma de pago) de una o varias habitaciones.
  // pagos: [{ id, paid, paymentMethod }]
  // ── SUMAR HABITACIÓN desde el panel ──
  // Si la reserva no era de un grupo, se arma uno: ella queda como la del titular.
  // La nueva habitación copia fechas, canal, factura, notas y PIN; queda por llegar, sin pagar
  // y con los datos de quien reservó hasta que llegue su contacto.
  const addRoomToGroup = async (base, extra) => {
    const members = groupOf(res, base);
    const isGroup = members.length > 1;
    const gid = isGroup ? base.grupoId : base.grupoId || newGroupId();
    const booker = isGroup ? groupBooker(members) : bookerOf(base);
    const momento = new Date().toLocaleString('es-MX', {
      timeZone: 'America/Merida',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit'
    });
    const nueva = {
      ...base,
      id: undefined,
      room: extra.room,
      totalGuests: extra.totalGuests,
      companions: [],
      pricing: extra.pricing,
      totalAmount: extra.totalAmount,
      paid: 0,
      status: 'por_llegar',
      checkInAt: undefined,
      checkOutAt: undefined,
      lateCheckout: '',
      lateCost: '',
      guestName: booker.name,
      guestDoc: booker.doc,
      guestDocType: booker.docType || base.guestDocType,
      guestNationality: booker.nationality || base.guestNationality,
      guestPhonePrefix: booker.phonePrefix || base.guestPhonePrefix,
      guestPhone: booker.phone,
      guestEmail: booker.email,
      url_ine_frente: null,
      url_ine_dorso: null,
      lista_negra: false,
      grupoId: gid,
      grupoTitular: false,
      grupoReservante: booker,
    };
    try {
      const pn = prepRes(nueva);
      pn.datosLimpios.fecha_carga = momento;
      pn.datosLimpios.usuario_carga = who;
      // Reserva común → pasa a ser la habitación del titular del nuevo grupo
      let baseAct = null;
      if (!isGroup) {
        baseAct = { ...base, grupoId: gid, grupoTitular: true, grupoReservante: booker };
        const { error: e1 } = await rdb.update({ grupo_id: gid, grupo_titular: true, grupo_reservante: booker })
          .eq('id', base.id);
        if (e1) throw e1;
      }
      const { data, error } = await rdb.insert([pn.datosLimpios]).select();
      if (error) throw error;
      const creada = {
        ...pn.reservaParaEstado,
        fecha_carga: momento,
        id: data && data[0] ? data[0].id : 'r' + Date.now(),
      };
      setRes((prev) => [...prev.map((r) => (baseAct && r.id === base.id ? baseAct : r)), creada]);
      if (baseAct) setDrawer(baseAct);
      notify(SAVED.sumada(extra.room));
      return true;
    } catch (err) {
      const e = /grupo_/.test(err?.message || '') ? Object.assign(err, { code: '42703' }) : err;
      notifyError(e, `sumar ${extra.room || 'la habitación'}`);
      return false;
    }
  };

  // ── SEPARAR DEL GRUPO ── (si quedan menos de 2, el grupo deja de existir)
  const ungroupRes = async (r) => {
    const members = groupOf(res, r);
    const ids = members.length <= 2 ? members.map((m) => m.id) : [r.id];
    const { error } = await rdb.update({ grupo_id: null, grupo_titular: false, grupo_reservante: null })
      .in('id', ids);
    if (error) {
      notifyError(error, `separar ${r.room} del grupo`);
      return false;
    }
    const clean = (x) => (ids.includes(x.id) ? { ...x, grupoId: null, grupoTitular: false, grupoReservante: null } : x);
    setRes((prev) => prev.map(clean));
    setDrawer((prev) => (prev ? clean(prev) : prev));
    notify(SAVED.separada(r.room));
    return true;
  };

  const payRes = async (pagos) => {
    for (const p of pagos) {
      const { error } = await rdb.update({ monto_pagado: String(p.paid), forma_pago: p.paymentMethod })
        .eq('id', p.id);
      if (error) {
        notifyError(error, 'guardar el cobro');
        return false;
      }
    }
    const apply = (r) => {
      const p = pagos.find((x) => x.id === r.id);
      return p ? { ...r, paid: Number(p.paid) || 0, paymentMethod: p.paymentMethod } : r;
    };
    setRes((prev) => prev.map(apply));
    setDrawer((prev) => (prev ? apply(prev) : prev));
    toque();
    notify(afterPay(pagos.map((p) => p.id), res.map(apply)), 'ok', { center: true });
    return true;
  };
  // Recuperar de la Papelera (Finanzas): vuelve según sus fechas (ya terminó → Finalizada;
  // empezó antes de hoy y sigue → Hospedado; si no → Por llegar). row = fila de la base.
  const restoreRes = async (row) => {
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Merida' });
    const ci = String(row.fecha_ingreso || '').slice(0, 10), co = String(row.fecha_salida || '').slice(0, 10);
    const estado = co && co < hoy ? 'finalizada' : ci && ci < hoy ? 'hospedado' : 'por_llegar';
    const { error } = await rdb.update({ estado, fecha_eliminacion: null, usuario_eliminacion: null }).eq('id', row.id);
    if (error) {
      notifyError(error, 'recuperar la reserva');
      return false;
    }
    notify(SAVED.restaurada);
    // Vuelve a la pantalla al instante (el tiempo real la recarga después con todos sus datos)
    const back = rowToRes({ ...row, estado, fecha_eliminacion: null, usuario_eliminacion: null });
    setRes((prev) => [...prev.filter((x) => x.id !== row.id), back]);
    return true;
  };
// Lista negra. Al marcar se guarda el motivo, quién y cuándo, para que quien cargue más adelante
  // una reserva de esa persona sepa qué pasó y se lo pueda explicar. Quitar borra todo eso.
  const toggleBlacklist = async (id, currentStatus, motivo = '') => {
    const on = !currentStatus;
    const cambios = on
      ? { lista_negra: true, lista_negra_motivo: motivo.trim() || null, lista_negra_por: who, lista_negra_fecha: new Date().toISOString() }
      : { lista_negra: false, lista_negra_motivo: null, lista_negra_por: null, lista_negra_fecha: null };
    const { error } = await rdb.update(cambios).eq('id', id);
    if (error) {
      notifyError(error, on ? 'marcar como no grato' : 'quitar de la lista negra');
      return false;
    }
    const local = {
      lista_negra: on,
      listaNegraMotivo: cambios.lista_negra_motivo || '',
      listaNegraPor: cambios.lista_negra_por || '',
      listaNegraFecha: cambios.lista_negra_fecha,
    };
    setRes((prev) => prev.map((r) => (r.id === id ? { ...r, ...local } : r)));
    setDrawer((prev) => (prev && prev.id === id ? { ...prev, ...local } : prev));
    notify(SAVED.listaNegra(on));
    return true;
  };
  // Cambiar solo el motivo (o cargarlo en una marcada antes de que existiera el campo)
  const saveBlacklistMotivo = async (id, motivo) => {
    const texto = String(motivo || '').trim();
    const { error } = await rdb.update({ lista_negra_motivo: texto || null }).eq('id', id);
    if (error) {
      notifyError(error, 'guardar el motivo');
      return false;
    }
    setRes((prev) => prev.map((r) => (r.id === id ? { ...r, listaNegraMotivo: texto } : r)));
    setDrawer((prev) => (prev && prev.id === id ? { ...prev, listaNegraMotivo: texto } : prev));
    notify(SAVED.motivoNoGrato);
    return true;
  };
  // Late check-out rápido desde el panel: guarda hora y costo y ajusta el total
  // (resta el costo anterior y suma el nuevo). hora vacía = quitar late check-out.
  const setLateCheckout = async (id, hora, costo) => {
    const r = res.find((x) => x.id === id);
    if (!r) return false;
    const newCost = hora ? Number(costo) || 0 : 0;
    const newTotal = Math.max(0, (Number(r.totalAmount) || 0) - lateCostOf(r) + newCost);
    const { error } = await rdb.update({
        late_checkout_hora: hora || null,
        late_checkout_costo: hora ? newCost : null,
        monto: String(newTotal),
      })
      .eq('id', id);
    if (error) {
      notifyError(error, 'guardar el late check-out');
      return false;
    }
    const changes = { lateCheckout: hora || '', lateCost: hora ? newCost : '', totalAmount: newTotal };
    setRes((prev) => prev.map((x) => (x.id === id ? { ...x, ...changes } : x)));
    setDrawer((prev) => (prev && prev.id === id ? { ...prev, ...changes } : prev));
    notify(SAVED.late(hora));
    return true;
  };
  // ── SE VAN ANTES ── (la base cambia todo junto: supabase/salida_antes.sql)
  const rpcSalida = async (fn, args, que) => {
    markWrite();
    const { error } = await supabase.rpc(fn, { ...args, p_quien: whoRef.current || null });
    if (error) notifyError(error, que);
    return !error;
  };
  const cambiarLocal = (id, changes) => {
    setRes((prev) => prev.map((x) => (x.id === id ? { ...x, ...changes } : x)));
    setDrawer((prev) => (prev && prev.id === id ? { ...prev, ...changes } : prev));
  };
  const seVanAntes = async (r, { devuelto = 0, perdona = false }) => {
    if (!(await rpcSalida('salida_antes', { p_id: String(r.id), p_devuelto: devuelto, p_perdona: perdona }, 'registrar la salida'))) return false;
    const total = Number(r.totalAmount) || 0, pagado = Number(r.paid) || 0;
    const perdonado = perdona ? Math.max(0, total - pagado) : 0;
    const changes = {
      status: 'finalizada', checkOut: fmt(horaMerida()), totalAmount: total - devuelto - perdonado, paid: pagado - devuelto,
      salidaAntes: { original: r.checkOut, en: new Date().toISOString(), por: whoRef.current || '', devuelto, perdonado },
    };
    cambiarLocal(r.id, changes);
    toque();
    notify(afterCheckOut({ ...r, ...changes }, res.map((x) => (x.id === r.id ? { ...x, ...changes } : x))), 'ok', { center: true });
    // Tenía más noches en otra habitación: ofrecer liberarlas (si están pagadas, primero hay que ver la plata)
    const despues = r.estadiaId ? res.filter((x) => x.estadiaId === r.estadiaId && x.id !== r.id && x.status === 'por_llegar' && x.checkIn >= r.checkOut) : [];
    if (despues.length) {
      const pagadas = despues.reduce((s, x) => s + (Number(x.paid) || 0), 0);
      setDrawer(null);
      setModal({ type: 'liberar', ids: despues.map((x) => x.id), rooms: despues.map((x) => roomNum(x.room)), quien: r.guestName || 'El huésped', pagadas, primera: despues[0] });
    }
    return true;
  };
  // ── CAMBIO DE HABITACIÓN, EL DÍA ── (dos pasos: la otra puede no estar lista todavía)
  // que: 'dejo' | 'entro' | 'directo'. "Esperando" = el tramo viejo finalizado y el nuevo por llegar.
  const mudar = async (que, { de, a }) => {
    const cambios = [...(que !== 'entro' ? [[de.id, 'finalizada']] : []), ...(que !== 'dejo' ? [[a.id, 'hospedado']] : [])];
    for (const [id, estado] of cambios) {
      const { error } = await rdb.update({ estado }).eq('id', id);
      if (error) {
        notifyError(error, 'guardar el cambio de habitación');
        return false;
      }
      cambiarLocal(id, { status: estado });
    }
    if (que !== 'entro') {
      // Mary ve que ya puede entrar a limpiarla
      const { error } = await supabase.from('equipo_habitaciones').upsert({ propiedad: 'hostel', fecha: fmt(horaMerida()), habitacion: de.room, salieron_en: new Date().toISOString(), salieron_por_nombre: whoRef.current || 'Dueños' });
      if (error) notifyError(error, `marcar que dejaron la ${roomNum(de.room)}`);
    }
    toque();
    const quien = String(a.guestName || 'El huésped').split(' ')[0];
    notify(que === 'dejo' ? `${quien} dejó la ${roomNum(de.room)} · espera la ${roomNum(a.room)}` : `${quien} ya está en la ${roomNum(a.room)}`, 'ok', { center: true });
    return true;
  };
  // Se queda más noches (ya alojado): sigue en la misma, en otra, o en las dos
  const extender = async (r, propio, nuevos) => {
    const estadiaId = nuevos.length ? r.estadiaId || newGroupId() : r.estadiaId;
    const base = { ...r, ...(propio || {}), ...(propio ? extensionDe(r, propio.checkOut) || {} : {}), ...(estadiaId ? { estadiaId } : {}) };
    if (nuevos.length) {
      const { id, salidaAntes, checkoutOriginal, extendidaNoches, checkInAt, checkOutAt, horaLlegada, ...datos } = r;
      const ok = await saveRes(nuevos.map((t) => ({
        ...datos, ...t, estadiaId, status: 'por_llegar', paid: 0, lateCheckout: '', lateCost: '', notes: '',
        source: r.source === 'Booking' ? 'Directo-Puerta' : r.source, paymentMethod: r.source === 'Booking' ? 'efectivo' : r.paymentMethod,
      })));
      if (!ok) return false;
    }
    if (propio || !r.estadiaId) {
      const ok = await saveRes(base);
      if (!ok) return false;
    }
    setDrawer(base);
    return true;
  };
  const devolucionSalida = async (r, devuelto) => {
    if (!(await rpcSalida('salida_antes_devolucion', { p_id: String(r.id), p_devuelto: devuelto }, 'guardar la devolución'))) return false;
    const dif = devuelto - (Number(r.salidaAntes.devuelto) || 0);
    cambiarLocal(r.id, { totalAmount: Math.max(0, r.totalAmount - dif), paid: r.paid - dif, salidaAntes: { ...r.salidaAntes, devuelto } });
    notify('Devolución guardada · ' + (r.guestName || ''));
    return true;
  };
  const deshacerSalida = async (r) => {
    const s = r.salidaAntes;
    const choques = findConflicts(res, r.propertyId, r.room, r.checkOut, s.original, r.id);
    if (choques.length) {
      notify(`${r.room} ya está ${choques[0].cerrada ? 'cerrada' : `ocupada por ${choques[0].guestName || 'otra reserva'}`} en esas fechas: no se puede deshacer.`, 'error');
      return false;
    }
    if (!(await rpcSalida('salida_antes_deshacer', { p_id: String(r.id) }, 'deshacer la salida'))) return false;
    const dev = Number(s.devuelto) || 0;
    cambiarLocal(r.id, { status: 'hospedado', checkOut: s.original, totalAmount: r.totalAmount + dev + (Number(s.perdonado) || 0), paid: r.paid + dev, salidaAntes: null });
    notify(`Listo, ${r.guestName || 'el huésped'} sigue en ${r.room}`);
    return true;
  };
  // Nota para el equipo desde el panel (sin abrir Editar)
  const saveNotaEquipo = async (r, texto) => {
    const { error } = await rdb.update({ nota_equipo: texto || null }).eq('id', r.id);
    if (error) {
      notifyError(error, 'guardar la nota para el equipo');
      return false;
    }
    const changes = { notaEquipo: texto || '' };
    setRes((prev) => prev.map((x) => (x.id === r.id ? { ...x, ...changes } : x)));
    setDrawer((prev) => (prev && prev.id === r.id ? { ...prev, ...changes } : prev));
    notify(texto ? 'Nota para el equipo guardada · ' + (r.guestName || '') : 'Nota para el equipo borrada');
    return true;
  };
  // Cerrar Editar. Si vino de "Cargar" (datos del huésped), vuelve a la reserva
  const cerrarEditar = () => {
    if (modal?.corto) setDrawer(res.find((r) => r.id === modal.data.id) || modal.data);
    setModal(null);
  };
  const handleCI = (r) => {
    setDrawer(null);
    setCiModal(r);
  };
  const handleCO = (r) => {
    setDrawer(null);
    setCoModal(r);
  };
  // ciModal / coModal: una reserva, o un array (check-in/out de todo el grupo)
  const modalIds = (m) => (Array.isArray(m) ? m.map((x) => x.id) : [m.id]);

  const confCI = async (time) => {
    if (!ciModal) return;
    const ids = modalIds(ciModal);

    const before = res.filter((x) => ids.includes(x.id));
    // 1. Actualizamos la vista local de inmediato para una experiencia fluida
    const after = res.map((x) =>
      ids.includes(x.id) ? { ...x, status: 'hospedado', checkInAt: time } : x
    );
    setRes(after);
    setCiModal(null);

    // 2. Impactamos en la base de datos de Supabase (si falla, vuelve a como estaba)
    const { error } = await rdb.update({ estado: 'hospedado' }).in('id', ids);
    if (error) {
      setRes((prev) => prev.map((x) => before.find((b) => b.id === x.id) || x));
      notifyError(error, 'hacer el check-in');
      return;
    }
    toque();
    notify(afterCheckIn(after.filter((x) => ids.includes(x.id)), after), 'ok', { center: true, breve: true });
  };

  const confCO = async (time) => {
    if (!coModal) return;
    const ids = modalIds(coModal);
    const before = res.filter((x) => ids.includes(x.id));

    // 1. Actualizamos la vista local
    setRes(
      res.map((x) =>
        ids.includes(x.id)
          ? {
              ...x,
              status: 'finalizada',
              checkOutAt: time,
            }
          : x
      )
    );
    setCoModal(null);

    // 2. Impactamos en la base de datos de Supabase (si falla, vuelve a como estaba)
    const { error } = await rdb.update({ estado: 'finalizada' }).in('id', ids);
    if (error) {
      setRes((prev) => prev.map((x) => before.find((b) => b.id === x.id) || x));
      notifyError(error, 'hacer el check-out');
      return;
    }
    toque();
    notify(afterCheckOut(before, res), 'ok', { center: true });
  };

  // 4. EL DISEÑO VISUAL (Ahora sí, adentro de la función principal)
  return (
    <motion.div
      // Al entrar (después del login o al abrir la app) aparece con un fundido
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.35, ease: [0.32, 0.72, 0, 1] }}
      style={{
        minHeight: '100vh',
        background: 'var(--bg)',
        fontFamily: 'var(--font)',
      }}
    >
      <style>{appLayoutCss}</style>

      {/* Navbar Superior */}
      <div
        className="top-nav"
        style={{
          background: 'var(--bar)',
          WebkitBackdropFilter: 'var(--blur)',
          backdropFilter: 'var(--blur)',
          borderBottom: '.5px solid var(--line)',
          padding: '0 16px',
          height: 54,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          position: 'sticky',
          top: 0,
          zIndex: 100,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <img src="https://i.postimg.cc/3NDCCVdT/gecko2.png" alt="Itzé" style={{ width: 36, height: 36, objectFit: 'contain' }} />
          </div>
          <div>
            <span style={{ fontWeight: 'var(--w-title)', fontSize: 16, color: 'var(--ink)', letterSpacing: '-.01em' }}>
              Itzé Flow Pro
            </span>
            {isMobile && (
              <div
                style={{
                  fontSize: 10,
                  color: 'var(--mut)',
                  lineHeight: 1,
                  marginTop: 1,
                }}
              >
                Itzé Hostel Boutique
              </div>
            )}
          </div>
          {!isMobile && (
            <>
              <span
                style={{
                  fontSize: 11,
                  background: 'var(--c-DBEAFE)',
                  color: 'var(--c-1E40AF)',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 6,
                }}
              >
                {ROLES[user.role] || ''}
              </span>
            </>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {isMobile ? (
            <>
            <QuoteButton onClick={openQuote} />
            <button
              onClick={() => openAdd()}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: '7px 13px',
                background: 'var(--acc)',
                border: 'none',
                borderRadius: 20,
                color: '#fff',
                fontFamily: 'inherit',
                fontWeight: 700,
                fontSize: 13,
                cursor: 'pointer',
              }}
            >
              <Icon name="plus" size={16} strokeWidth={2.5} />Nueva
            </button>
            </>
          ) : (
            <>
              <button
                onClick={() => setWhoOpen(true)}
                title="Cambiar quién usa este aparato"
                style={{ background: 'none', border: 'none', fontSize: 13, fontWeight: 600, color: 'var(--ink-2)', cursor: 'pointer', fontFamily: 'inherit', padding: '4px 6px', borderRadius: 6 }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Icon name="user" size={16} />{deviceName || user.name}</span>
              </button>
              <button
                onClick={handleLogout}
                style={{
                  background: 'var(--fill)',
                  border: 'none',
                  borderRadius: 20,
                  padding: '6px 13px',
                  fontFamily: 'inherit',
                  fontSize: 12,
                  fontWeight: 700,
                  color: 'var(--ink-2)',
                  cursor: 'pointer',
                }}
              >
                Salir
              </button>
            </>
          )}
        </div>
      </div>
      <OfflineBanner show={!online} />

      <div className="app-layout">
        {/* Sidebar Lateral */}
        <div className="sidebar">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                title={isTablet ? t.label : ''}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: isTablet ? '10px' : '9px 12px',
                  borderRadius: 12,
                  border: 'none',
                  fontFamily: 'inherit',
                  fontWeight: 600,
                  fontSize: 14,
                  cursor: 'pointer',
                  background: 'transparent',
                  color: tab === t.id ? 'var(--acc)' : 'var(--ink-2)',
                  textAlign: 'left',
                  justifyContent: isTablet ? 'center' : 'flex-start',
                  position: 'relative',
                  isolation: 'isolate',
                }}
              >
                {/* Resaltado de la pestaña elegida: se desliza de una a otra */}
                {tab === t.id && (
                  <motion.span
                    layoutId="sb-ind"
                    transition={SPRING_SHEET}
                    style={{ position: 'absolute', inset: 0, background: 'var(--acc-soft)', borderRadius: 12, zIndex: -1 }}
                  />
                )}
                <span style={{ display: 'flex', flexShrink: 0, position: 'relative' }}>
                  <Icon name={t.icon} size={20} />
                  {navDots[t.id] > 0 && isTablet && (
                    <span style={dupDotStyle}>{navDots[t.id]}</span>
                  )}
                </span>
                <span
                  className="sl"
                  style={{ display: isTablet ? 'none' : 'inline', flex: 1 }}
                >
                  {t.label}
                </span>
                {navDots[t.id] > 0 && !isTablet && (
                  <span
                    title={navDotTitle[t.id]}
                    style={{ ...dupDotStyle, position: 'static' }}
                  >
                    {navDots[t.id]}
                  </span>
                )}
              </button>
            ))}
            <div
              style={{
                borderTop: '.5px solid var(--line)',
                margin: '12px 0',
                paddingTop: 12,
              }}
            >
              <button
                onClick={() => openAdd()}
                title={isTablet ? 'Nueva reserva' : ''}
                style={{
                  width: '100%',
                  padding: isTablet ? '10px' : '10px 12px',
                  background: 'var(--acc)',
                  border: 'none',
                  borderRadius: 12,
                  color: '#fff',
                  fontFamily: 'inherit',
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Icon name="plus" size={16} strokeWidth={2.5} />
                <span
                  className="sa"
                  style={{ display: isTablet ? 'none' : 'inline' }}
                >
                  Nueva reserva
                </span>
              </button>
              <QuoteButton
                onClick={openQuote}
                compact={isTablet}
                style={{ width: '100%', marginTop: 8, borderRadius: 12, padding: isTablet ? '9px' : '9px 12px' }}
              />
            </div>
            {!isTablet && (
              <button
                onClick={handleLogout}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  background: 'transparent',
                  border: 'none',
                  borderRadius: 12,
                  fontFamily: 'inherit',
                  fontWeight: 600,
                  fontSize: 12,
                  color: 'var(--mut)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <Icon name="checkOut" size={15} />Cerrar sesión
              </button>
            )}
          </div>
        </div>

        {/* Contenido Principal Dinámico */}
        {/* Cambio de pantalla: la nueva entra deslizándose desde el lado hacia donde vas en el menú */}
        <motion.div
          className="main-content"
          key={tab}
          initial={{ opacity: 0, x: tabDirRef.current * 26 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ x: SPRING_SHEET, opacity: { duration: 0.22 } }}
        >
          {tab === 'dashboard' && (
            <Dashboard
              user={user}
              reservations={visRes}
              properties={propsWS}
              propStatus={propStatus}
              setPropStatus={setPropStatus}
              onGoTo={goTo}
              deviceName={deviceName}
              onWho={() => setWhoOpen(true)}
              decisions={guestDecisions}
              movs={movs.pendientes}
              onOpenMov={openMov}
              onVisto={marcarVisto}
            />
          )}
          {tab === 'calendario' && (
            <Timeline
              reservations={visRes}
              properties={propsWS}
              onClickRes={(r) => setDrawer(r)}
              onAddRes={openAdd}
              onQuote={openQuote}
              onQuoteDates={openQuoteDates}
              onUpdateRes={updateRes}
              isMobile={isMobile}
              calView={effectiveCalView}
              setCalView={setCalView}
              offset={calOffset}
              setOffset={setCalOffset}
              highlightStatus={highlightStatus}
              cierres={cierres}
              onCierre={setCierreModal}
              tarifas={tarifas}
            />
          )}
          {tab === 'reservas' && (
            <ResList
              reservations={visRes}
              properties={visProps}
              onView={(r) => setDrawer(r)}
              onAdd={openAdd}
              onQuote={openQuote}
            />
          )}
          {tab === 'huespedes' && (
            <GuestsPage
              reservations={visRes}
              properties={visProps}
              onView={(r) => setDrawer(r)}
              decisions={guestDecisions}
              dupPairs={isAdmin ? dupPairs : []}
              canReview={isAdmin && decisionsOk}
              onDecide={decideGuests}
              onUndo={undoGuestDecision}
              focusBirthday={guestFocus}
            />
          )}
          {tab === 'equipo' && <EquipoView user={user} who={who} resDuenos={res} movs={movs.movs} onOpenMov={openMov} onVisto={marcarVisto} />}
          {tab === 'tarifas' && (
            <RatesPage
              periods={tarifas}
              ok={tarifasOk}
              loading={tarifasLoading}
              canEdit={isAdmin}
              user={user}
              onReload={fetchTarifas}
              isMobile={isMobile}
              prefill={ratesPrefill}
              onPrefillUsed={() => setRatesPrefill(null)}
            />
          )}
          {tab === 'finanzas' && (
            <FinancePage
              reservations={visRes}
              allRes={res}
              properties={visProps}
              user={user}
              restoreRes={restoreRes}
              onGoTo={goTo}
              tarifas={tarifas}
              who={who}
            />
          )}
        </motion.div>
      </div>

      {/* Menú inferior Mobile DESLIZABLE con filtro de seguridad */}
      <div
        className="bn"
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          background: 'var(--bar)',
          WebkitBackdropFilter: 'var(--blur)',
          backdropFilter: 'var(--blur)',
          borderTop: '.5px solid var(--line)',
          zIndex: 99,
          // Más aire abajo para que los íconos no queden pegados al borde del teléfono (pedido de Gian).
          // Si se cambia, ajustar también el espacio final de .main-content (app-layout.css) y el cartelito verde.
          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 34px)',
          // Sin display acá: lo maneja el CSS (.bn), así en compu/tablet no aparece (está el menú lateral)
          overflowX: 'auto',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              flex: 1, // Ahora se distribuyen equitativamente sin salirse
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 1,
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              fontFamily: 'inherit',
              padding: '8px 2px 4px',
              minHeight: 52,
            }}
          >
            <motion.span
              // Rebote chiquito del ícono al elegir la pestaña
              animate={{ scale: tab === t.id ? [1, 1.18, 1] : 1 }}
              transition={{ duration: 0.32, ease: 'easeOut' }}
              style={{
                display: 'flex',
                color: tab === t.id ? 'var(--acc)' : 'var(--mut)',
                position: 'relative',
                transition: 'color .2s ease',
              }}
            >
              <Icon name={t.icon} size={22} />
              {navDots[t.id] > 0 && (
                <span style={dupDotStyle}>{navDots[t.id]}</span>
              )}
            </motion.span>
            <span
              style={{
                fontSize: 10,
                fontWeight: 600,
                color: tab === t.id ? 'var(--acc)' : 'var(--mut)',
                marginTop: 1,
              }}
            >
              {t.label}
            </span>
            {/* Rayita azul: se desliza hasta la pestaña elegida (lugar fijo para que nada salte) */}
            <span style={{ height: 2.5, marginTop: 2, display: 'flex', justifyContent: 'center', width: 20 }}>
              {tab === t.id && (
                <motion.span
                  layoutId="bn-ind"
                  className="nav-indicator"
                  transition={SPRING_SHEET}
                  style={{ width: 20, height: 2.5, background: 'var(--acc)', borderRadius: 4 }}
                />
              )}
            </span>
          </button>
        ))}
      </div>

     {/* Modales y Paneles flotantes */}
      <AnimatePresence>{drawer && (
        <ResDrawer
          key="drawer"
          res={drawer}
          onClose={() => setDrawer(null)}
          onEdit={(r, extra = {}) => {
            setModal({ type: 'edit', data: r, focusDoc: !!extra.focusDoc, corto: !!extra.corto });
            setDrawer(null);
          }}
          onDelete={(id) => {
            const r = res.find((x) => x.id === id);
            const members = groupOf(res, r);
            const tramos = estadiaOf(res, r).filter((m) => m.status !== 'cancelada');
            setModal({ type: 'confirmDel', id, groupIds: members.length > 1 ? members.map((m) => m.id) : tramos.length > 1 ? tramos.map((m) => m.id) : null, ruta: members.length > 1 ? '' : tramos.length > 1 ? rutaText(tramos) : '' });
          }}
          onOpenRes={(r) => setDrawer(r)}
          onPay={payRes}
          onAddRoom={addRoomToGroup}
          onUngroup={ungroupRes}
          tarifas={tarifas}
          onToggleBlacklist={toggleBlacklist}
          onBlacklistMotivo={saveBlacklistMotivo}
          properties={visProps}
          allRes={res}
          guestDecisions={guestDecisions}
          isMobile={isMobile}
          onCheckIn={handleCI}
          onCheckOut={handleCO}
          onSetLate={setLateCheckout}
          onNotaEquipo={saveNotaEquipo}
          onMudar={mudar}
          onExtender={extender}
          onSalidaAntes={seVanAntes}
          salidaAcciones={{ onDevolucion: devolucionSalida, onDeshacer: deshacerSalida }}
        />
      )}</AnimatePresence>
      <AnimatePresence>{modal?.type === 'liberar' && (
        <Backdrop key="liberar" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <PopCard style={{ background: 'var(--card)', borderRadius: 22, maxWidth: 360, width: '100%', padding: 22, boxSizing: 'border-box', textAlign: 'center', boxShadow: '0 24px 64px rgba(0,0,0,.25)' }}>
            <div style={{ fontSize: 17, fontWeight: 'var(--w-title)', color: 'var(--ink)' }}>{modal.quien} tenía más noches en la {modal.rooms.join(' y la ')}</div>
            <p style={{ fontSize: 14, color: 'var(--ink-2)', lineHeight: 1.45, margin: '8px 0 16px' }}>
              {modal.pagadas > 0 ? `Ya pagó $${modal.pagadas.toLocaleString('es-MX')} por esas noches. Abrí la reserva para decidir la devolución antes de cancelarla.` : '¿Las liberamos, así se pueden vender?'}
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                onClick={async () => {
                  const m = modal;
                  setModal(null);
                  if (m.pagadas > 0) return setDrawer(res.find((x) => x.id === m.primera.id) || m.primera);
                  const { error } = await rdb.update({ estado: 'cancelada' }).in('id', m.ids);
                  if (error) return notifyError(error, 'liberar las noches');
                  setRes((prev) => prev.map((x) => (m.ids.includes(x.id) ? { ...x, status: 'cancelada' } : x)));
                  notify('Listo, esas noches quedaron libres');
                }}
                style={{ padding: 13, border: 'none', borderRadius: 13, background: 'var(--acc)', color: '#fff', fontFamily: 'inherit', fontSize: 15, fontWeight: 700, cursor: 'pointer' }}>
                {modal.pagadas > 0 ? 'Ver esa reserva' : 'Sí, liberarlas'}
              </button>
              <button onClick={() => setModal(null)} style={{ padding: 13, border: 'none', borderRadius: 13, background: 'var(--fill)', color: 'var(--ink)', fontFamily: 'inherit', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Dejarlas reservadas</button>
            </div>
          </PopCard>
        </Backdrop>
      )}</AnimatePresence>
      <AnimatePresence>{modal?.type === 'confirmDel' && (
        <Backdrop key="confirmDel"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,.5)',
            zIndex: 400,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <PopCard
            style={{
              background: 'var(--card)',
              borderRadius: 16,
              maxWidth: 360,
              width: '100%',
              overflow: 'hidden',
              boxShadow: '0 24px 64px rgba(0,0,0,.25)',
            }}
          >
            <div
              style={{
                background: 'var(--c-FEF2F2)',
                padding: '18px 22px',
                borderBottom: '1px solid var(--c-FECACA)',
              }}
            >
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--c-991B1B)' }}>
                🗑 {deleteText(res.find((x) => x.id === modal.id)).title}
              </div>
              {deleteText(res.find((x) => x.id === modal.id)).where && (
                <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--c-B91C1C)', marginTop: 3 }}>
                  {deleteText(res.find((x) => x.id === modal.id)).where}
                </div>
              )}
            </div>
            <div style={{ padding: '18px 22px' }}>
              <p style={{ margin: '0 0 20px', fontSize: 13, color: 'var(--c-374151)' }}>
                {deleteText(res.find((x) => x.id === modal.id)).detail}
              </p>
              {modal.groupIds && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--c-374151)' }}>
                    {modal.ruta ? `🔀 Es una estadía con cambio de habitación: ${modal.ruta}.` : `🔗 Esta habitación es parte de un grupo de ${modal.groupIds.length}.`}
                  </div>
                  <button
                    onClick={() => {
                      delRes(modal.id);
                      setModal(null);
                    }}
                    style={{ padding: '10px', background: 'var(--c-FEF2F2)', border: '1.5px solid var(--c-FECACA)', borderRadius: 8, fontFamily: 'inherit', fontWeight: 700, cursor: 'pointer', color: 'var(--c-DC2626)' }}
                  >
                    {modal.ruta ? 'Solo estas noches' : 'Solo esta habitación'}
                  </button>
                  <button
                    onClick={() => {
                      delRes(modal.groupIds);
                      setModal(null);
                    }}
                    style={{ padding: '10px', background: 'var(--c-FEF2F2)', border: '1.5px solid var(--c-FECACA)', borderRadius: 8, fontFamily: 'inherit', fontWeight: 700, cursor: 'pointer', color: 'var(--c-DC2626)' }}
                  >
                    {modal.ruta ? 'Toda la estadía' : `Todo el grupo (${modal.groupIds.length} habitaciones)`}
                  </button>
                </div>
              )}
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  onClick={() => setModal(null)}
                  style={{
                    flex: 1,
                    padding: '10px',
                    background: 'var(--c-F3F4F6)',
                    border: 'none',
                    borderRadius: 8,
                    fontFamily: 'inherit',
                    fontWeight: 600,
                    cursor: 'pointer',
                    color: 'var(--c-374151)',
                  }}
                >
                  Cancelar
                </button>
                {!modal.groupIds && <button
                  onClick={() => {
                    delRes(modal.id);
                    setModal(null);
                  }}
                  style={{
                    flex: 1,
                    padding: '10px',
                    background: 'var(--c-FEF2F2)',
                    border: '1.5px solid var(--c-FECACA)',
                    borderRadius: 8,
                    fontFamily: 'inherit',
                    fontWeight: 700,
                    cursor: 'pointer',
                    color: 'var(--c-DC2626)',
                  }}
                >
                  Mover a papelera
                </button>}
              </div>
            </div>
          </PopCard>
        </Backdrop>
      )}</AnimatePresence>
      <AnimatePresence>{cierreModal && (
        <Modal key="cierre" title={cierreModal.cierre ? 'Habitación cerrada' : 'Cerrar habitación'} icon="lock" onClose={() => setCierreModal(null)} isMobile={isMobile}>
          <CierreForm cierre={cierreModal.cierre} inicio={cierreModal.inicio} allRes={res} who={who} onClose={() => setCierreModal(null)} />
        </Modal>
      )}</AnimatePresence>
      <AnimatePresence>{quoterOpen && (
        <Modal key="quoter" title="Cotizar" icon="calculator" onClose={() => setQuoterOpen(false)} isMobile={isMobile} tall altoFijo>
          <Quoter
            allRes={res}
            tarifas={tarifas}
            initialIn={quoteDates?.ci || ''}
            initialOut={quoteDates?.co || ''}
            onClose={() => setQuoterOpen(false)}
            onReserve={({ queue }) => {
              setQuoterOpen(false);
              const [first, ...rest] = queue;
              openAdd('hostel', first.initial.checkIn, first.initial, first.rooms, rest, queue.length > 1 ? { i: 1, total: queue.length } : null, true);
            }}
          />
        </Modal>
      )}</AnimatePresence>
      <AnimatePresence>{modal === 'new' && (
        <Modal key="new"
          title={prefill.chain ? `Nueva reserva · ${prefill.chain.i} de ${prefill.chain.total}` : 'Nueva reserva'}
          onClose={() => setModal(null)}
          isMobile={isMobile}
          tall
        >
          <ResForm
            contame={isAdmin}
            key={prefill.key}
            visibleProps={visProps}
            onSave={async (p, o) => {
              const ok = await saveRes(p, o);
              const q = prefill.queue || [];
              if (!ok || !q.length) return;
              // Cambio de habitación: abre la siguiente con los mismos datos del huésped
              const g = Array.isArray(p) ? p[0] : p;
              const carry = {};
              [...PERSON_FIELDS, 'source', 'requiresInvoice', 'company', 'status'].forEach((k) => {
                if (g && g[k] !== undefined) carry[k] = g[k];
              });
              const [next, ...rest] = q;
              const ch = prefill.chain || { i: 1, total: q.length + 1 };
              openAdd('hostel', next.initial.checkIn, { ...next.initial, ...carry }, next.rooms, rest, { i: ch.i + 1, total: ch.total }, true);
            }}
            onClose={() => setModal(null)}
            desdeCotizar={!!prefill.desdeCotizar}
            prefillProp={prefill.pid}
            prefillDate={prefill.date}
            initial={prefill.initial || undefined}
            initialRooms={prefill.rooms || null}
            allRes={res}
            guestDecisions={guestDecisions}
            tarifas={tarifas}
          />
        </Modal>
      )}</AnimatePresence>
      <AnimatePresence>{modal?.type === 'edit' && (
        <Modal key="edit"
          title={modal.corto ? 'Datos del huésped' : 'Editar reserva'}
          onClose={cerrarEditar}
          isMobile={isMobile}
        >
          <ResForm
            key={modal.data.id}
            contame={isAdmin}
            initial={modal.data}
            focusDoc={modal.focusDoc}
            onSwitchRoom={(r, extra = {}) => setModal({ type: 'edit', data: r, focusDoc: !!extra.focusDoc })}
            visibleProps={visProps}
            soloDatos={!!modal.corto}
            personasFijas={!!modal.corto}
            onSave={modal.corto ? saveContacto : saveRes}
            onClose={cerrarEditar}
            allRes={res}
            guestDecisions={guestDecisions}
            tarifas={tarifas}
          />
        </Modal>
      )}</AnimatePresence>
     {/* MODAL DE CONFIRMACIÓN CHECK-IN */}
      <AnimatePresence>{ciModal && (
        <Backdrop key="ciModal"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,.5)',
            zIndex: 400,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <PopCard
            style={{
              background: 'var(--card)',
              borderRadius: 16,
              maxWidth: 380,
              width: '100%',
              overflow: 'hidden',
              boxShadow: '0 24px 64px rgba(0,0,0,.25)',
            }}
          >
            <div
              style={{
                background: 'var(--c-10B981)',
                padding: '16px 22px',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 16, fontWeight: 800, color: '#fff' }}>
                Confirmar Check-in
              </div>
            </div>
            <div style={{ padding: '20px 22px' }}>
              {(() => {
                const t = checkInText(ciModal);
                return (
                  <>
                    <p style={{ fontSize: 14, color: 'var(--c-374151)', marginBottom: 6 }}>
                      ¿Confirmás el ingreso de <b>{t.who}</b>{t.where}?
                    </p>
                    <p style={{ fontSize: 12, color: 'var(--c-6B7280)', marginBottom: t.warn ? 10 : 20 }}>{t.detail}</p>
                    {t.warn && (
                      <p style={{ fontSize: 12, color: 'var(--c-92400E)', background: 'var(--c-FEF3C7)', border: '1px solid var(--c-FDE68A)', borderRadius: 8, padding: '7px 10px', margin: '0 0 18px', fontWeight: 600 }}>
                        💰 {t.warn}
                      </p>
                    )}
                  </>
                );
              })()}
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  onClick={() => setCiModal(null)}
                  style={{
                    flex: 1,
                    padding: '10px',
                    background: 'var(--c-F3F4F6)',
                    border: 'none',
                    borderRadius: 8,
                    fontFamily: 'inherit',
                    fontWeight: 600,
                    cursor: 'pointer',
                    color: 'var(--c-4B5563)',
                  }}
                >
                  Cancelar
                </button>
                <ConToque style={{ flex: 1 }} onTap={() => confCI(new Date().toISOString())}>
                  <button
                    onClick={() => confCI(new Date().toISOString())}
                    style={{
                      flex: 1,
                      padding: '10px',
                      background: 'var(--c-10B981)',
                      border: 'none',
                      borderRadius: 8,
                      fontFamily: 'inherit',
                      fontWeight: 600,
                      cursor: 'pointer',
                      color: '#fff',
                    }}
                  >
                    ✓ Check-in
                  </button>
                </ConToque>
              </div>
            </div>
          </PopCard>
        </Backdrop>
      )}</AnimatePresence>

      {/* MODAL DE CONFIRMACIÓN CHECK-OUT */}
      <AnimatePresence>{coModal && (
        <Backdrop key="coModal"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,.5)',
            zIndex: 400,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <PopCard
            style={{
              background: 'var(--card)',
              borderRadius: 16,
              maxWidth: 380,
              width: '100%',
              overflow: 'hidden',
              boxShadow: '0 24px 64px rgba(0,0,0,.25)',
            }}
          >
            <div
              style={{
                background: 'var(--c-F59E0B)',
                padding: '16px 22px',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 16, fontWeight: 800, color: '#fff' }}>
                Confirmar Check-out
              </div>
            </div>
            <div style={{ padding: '20px 22px' }}>
              {(() => {
                const t = checkOutText(coModal);
                return (
                  <>
                    <p style={{ fontSize: 14, color: 'var(--c-374151)', marginBottom: 6 }}>
                      ¿Confirmás la salida de <b>{t.who}</b>{t.where}?
                    </p>
                    <p style={{ fontSize: 12, color: 'var(--c-6B7280)', marginBottom: t.warn ? 10 : 20 }}>{t.detail}</p>
                    {t.warn && (
                      <p style={{ fontSize: 12, color: 'var(--c-92400E)', background: 'var(--c-FEF3C7)', border: '1px solid var(--c-FDE68A)', borderRadius: 8, padding: '7px 10px', margin: '0 0 18px', fontWeight: 600 }}>
                        💰 {t.warn}
                      </p>
                    )}
                  </>
                );
              })()}
              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  onClick={() => setCoModal(null)}
                  style={{
                    flex: 1,
                    padding: '10px',
                    background: 'var(--c-F3F4F6)',
                    border: 'none',
                    borderRadius: 8,
                    fontFamily: 'inherit',
                    fontWeight: 600,
                    cursor: 'pointer',
                    color: 'var(--c-4B5563)',
                  }}
                >
                  Cancelar
                </button>
                <ConToque style={{ flex: 1 }} onTap={() => confCO(new Date().toISOString())}>
                  <button
                    onClick={() => confCO(new Date().toISOString())}
                    style={{
                      flex: 1,
                      padding: '10px',
                      background: 'var(--c-F59E0B)',
                      border: 'none',
                      borderRadius: 8,
                      fontFamily: 'inherit',
                      fontWeight: 600,
                      cursor: 'pointer',
                      color: '#fff',
                    }}
                  >
                    📤 Check-out
                  </button>
                </ConToque>
              </div>
            </div>
          </PopCard>
        </Backdrop>
      )}</AnimatePresence>
      {/* ¿Quién usa este dispositivo? (la primera vez, o al tocar el nombre) */}
      <AnimatePresence>{(whoOpen || !deviceName) && (
        <WhoAmI key="who" current={deviceName} onPick={pickWho} onClose={deviceName ? () => setWhoOpen(false) : null}
          onLogout={isMobile ? () => { setWhoOpen(false); handleLogout(); } : null} />
      )}</AnimatePresence>
      {/* CARTELITO: aparece abajo y se va solo (src/components/ui/Toast.tsx) */}
      <Toast isMobile={isMobile} />

    </motion.div>
  );
}

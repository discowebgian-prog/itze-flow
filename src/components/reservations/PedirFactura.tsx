import { Icon } from '../ui/Icon';
import { waLink } from '../../lib/guests';
import { invoiceRequest } from '../../lib/guestMessages';

// "Pedir datos por WhatsApp": abre el chat del huésped con el pedido ya escrito; falta tocar enviar.
// (Que salga solo, sin tocar nada, necesita la API de WhatsApp Business.)
export function PedirFactura({ phone, prefix, nationality }) {
  if (!String(phone || '').replace(/\D/g, ''))
    return <div style={{ fontSize: 12.5, color: 'var(--mut)' }}>Para pedirle los datos por WhatsApp, carga su teléfono.</div>;
  return (
    <a
      className="tap"
      href={`${waLink(phone, prefix, nationality)}?text=${encodeURIComponent(invoiceRequest())}`}
      target="_blank"
      rel="noreferrer"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, borderRadius: 'var(--r-field)', background: 'var(--c-22C55E)', color: '#fff', textDecoration: 'none', fontWeight: 700, fontSize: 14 }}
    >
      <Icon name="whatsapp" size={17} />Pedir datos por WhatsApp
    </a>
  );
}

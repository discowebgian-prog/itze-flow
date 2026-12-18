// Función segura de Vercel: es la única parte de Itzé Flow que conoce la clave
// de Claude. El navegador le habla a /api/claude y nunca ve la clave.
//
// Protecciones:
// - Solo responde a usuarios con sesión válida de Supabase.
// - El modelo y los límites los decide este archivo, no el navegador.
// - No registra el contenido de los pedidos (pueden llevar fotos de INE).

import { waitUntil } from '@vercel/functions';

const MODEL = 'claude-sonnet-5-5';
// Precio de ese modelo en dólares por millón de tokens (si cambia MODEL, cambiarlo acá)
const PRECIO = { entrada: 2, salida: 10 };
const MAX_TOKENS_LIMIT = 40000;
const ALLOWED_EFFORT = ['low', 'medium', 'high'];
const UPSTREAM_TIMEOUT_MS = 285000; // Un poco menos que el maxDuration de vercel.json

async function hasValidSession(token) {
  const url = process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return false;

  const resp = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
  });
  return resp.ok;
}

// Registro de lecturas de documentos (supabase/uso_mary.sql): quién, cuándo y cuánto costó, sin datos del
// huésped. Si falla, el escáner sigue igual.
async function rpc(fn, token, body) {
  try {
    const r = await fetch(`${process.env.VITE_SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: process.env.VITE_SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) { console.error('Registro de lectura', fn, r.status); return null; }
    return r.status === 204 ? null : await r.json().catch(() => null);
  } catch (e) {
    console.error('Registro de lectura', fn, e?.name);
    return null;
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método no permitido.' });
  }

  const apiKey = process.env.CLAUDE_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Falta CLAUDE_API_KEY en Vercel.' });
  }

  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  let authorized = false;
  if (token) {
    try {
      authorized = await hasValidSession(token);
    } catch {
      return res.status(502).json({ error: 'No se pudo verificar la sesión.' });
    }
  }
  if (!authorized) {
    return res.status(401).json({ error: 'Sesión no válida. Volvé a iniciar sesión.' });
  }

  const { messages, maxTokens, effort, documento } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'Pedido inválido.' });
  }

  const requested = Number(maxTokens);
  const payload = {
    model: MODEL,
    max_tokens: requested > 0 ? Math.min(requested, MAX_TOKENS_LIMIT) : 4000,
    messages,
  };
  if (ALLOWED_EFFORT.includes(effort)) payload.output_config = { effort };

  // Empieza junto con Claude (no lo demora) y avisa a los dueños si es Mary
  const lectura = documento?.carga
    ? rpc('lectura_empieza', token, {
        p_carga: documento.carga, p_reserva: String(documento.reserva || ''), p_habitacion: String(documento.habitacion || ''),
        p_desde: String(documento.desde || ''), p_hasta: String(documento.hasta || ''),
      })
    : null;
  const cerrarLectura = async (leido, uso = {}) => {
    const id = await lectura;
    if (!id) return;
    const entrada = (uso.input_tokens || 0) + (uso.cache_creation_input_tokens || 0) + (uso.cache_read_input_tokens || 0);
    const salida = uso.output_tokens || 0;
    await rpc('lectura_termina', token, {
      p_id: id, p_leido: leido, p_modelo: MODEL, p_entrada: entrada, p_salida: salida,
      p_costo: (entrada * PRECIO.entrada + salida * PRECIO.salida) / 1e6,
    });
  };

  try {
    const upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    const data = await upstream.json().catch(() => null);
    if (!upstream.ok) {
      if (lectura) waitUntil(cerrarLectura(false));
      console.error('Claude respondió con error', upstream.status, data?.error?.type);
      return res.status(upstream.status).json({
        error: data?.error?.message || `Claude respondió con error ${upstream.status}.`,
      });
    }

    // Con pensamiento adaptativo el primer bloque puede no ser de texto.
    const text = (data?.content || [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('');

    if (lectura) waitUntil(cerrarLectura(/"(docNumber|firstName|fullName)"\s*:\s*"[^"]+"/.test(text), data?.usage));

    return res.status(200).json({ text, stopReason: data?.stop_reason });
  } catch (err) {
    if (lectura) waitUntil(cerrarLectura(false));
    const timedOut = err?.name === 'TimeoutError';
    console.error('Fallo al conectar con Claude:', err?.name);
    return res.status(timedOut ? 504 : 502).json({
      error: timedOut ? 'Claude tardó demasiado. Probá de nuevo.' : 'No se pudo conectar con Claude.',
    });
  }
}

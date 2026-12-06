import { getInventory, InputError, mutateInventory } from './inventory.js';

const SESSION = 'cc_inventario';
const validSession = /^[a-f0-9]{32}$/;

function readSession(request) {
  const pair = (request.headers.get('Cookie') || '').split(';')
    .map(value => value.trim()).find(value => value.startsWith(SESSION + '='));
  const id = pair?.slice(SESSION.length + 1);
  return validSession.test(id ?? '') ? id : null;
}

function json(data, status = 200, extras = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extras,
    },
  });
}

async function inventory(request, env, url) {
  const space = readSession(request);
  if (!env.DB) return json({ error: 'La base de datos no está disponible.' }, 503);
  try {
    if (request.method === 'GET') {
      const session = space ?? crypto.randomUUID().replaceAll('-', '');
      const data = await getInventory(env.DB, session);
      const headers = !space ? {
        'Set-Cookie': `${SESSION}=${session}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${url.protocol === 'https:' ? '; Secure' : ''}`,
      } : {};
      return json(data, 200, headers);
    }
    if (request.method !== 'POST') return json({ error: 'Método no permitido.' }, 405, { Allow: 'GET, POST' });
    if (request.headers.get('Origin') !== url.origin) {
      return json({ error: 'Abre el inventario directamente desde su página.' }, 403);
    }
    if (!space) return json({ error: 'Actualiza la página para iniciar tu inventario.' }, 403);
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) {
      return json({ error: 'Formato de solicitud no válido.' }, 415);
    }
    const raw = await request.text();
    if (raw.length > 16000) return json({ error: 'La solicitud es demasiado grande.' }, 413);
    let data;
    try { data = JSON.parse(raw); }
    catch { return json({ error: 'La solicitud no se pudo leer.' }, 400); }
    return json({ message: await mutateInventory(env.DB, space, data) });
  } catch (error) {
    if (error instanceof InputError) return json({ error: error.message }, error.status);
    console.error('Error de inventario', error.message);
    return json({ error: 'Ocurrió un error en la base. Vuelve a intentarlo.' }, 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/inventory') return inventory(request, env, url);
    if (url.pathname.startsWith('/api/')) return json({ error: 'Ruta no encontrada.' }, 404);
    return env.ASSETS.fetch(request);
  },
};

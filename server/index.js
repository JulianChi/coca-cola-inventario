import { getInventory, InputError, mutateInventory } from './inventory.js';

const SESSION = 'cc_inventario';
const PAGES_ORIGIN = 'https://julianchi.github.io';
const validSession = /^[a-f0-9]{32}$/;

function readCookieSession(request) {
  const pair = (request.headers.get('Cookie') || '').split(';')
    .map(value => value.trim()).find(value => value.startsWith(SESSION + '='));
  const id = pair?.slice(SESSION.length + 1);
  return validSession.test(id ?? '') ? id : null;
}

function readPagesSession(request) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{32})$/i)?.[1];
  return token && validSession.test(token) ? token : null;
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

function issueSession(token, pages, url) {
  if (pages) return { 'X-Inventory-Session': token };
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return {
    'Set-Cookie': `${SESSION}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secure}`,
  };
}

async function inventory(request, env, url, pages = false) {
  const session = pages ? readPagesSession(request) : readCookieSession(request);
  const spaceFor = token => pages ? 'pages-' + token : token;
  if (!env.DB) return json({ error: 'La base de datos no está disponible.' }, 503);

  try {
    if (request.method === 'GET') {
      const current = session ?? crypto.randomUUID().replaceAll('-', '');
      const data = await getInventory(env.DB, spaceFor(current));
      return json(data, 200, session ? {} : issueSession(current, pages, url));
    }
    if (request.method !== 'POST') return json({ error: 'Método no permitido.' }, 405, { Allow: 'GET, POST' });
    if (request.headers.get('Origin') !== (pages ? PAGES_ORIGIN : url.origin)) {
      return json({ error: 'Abre el inventario directamente desde su página.' }, 403);
    }
    if (!session) return json({ error: 'Actualiza la página para iniciar tu inventario.' }, 403);
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) {
      return json({ error: 'Formato de solicitud no válido.' }, 415);
    }
    const raw = await request.text();
    if (raw.length > 16000) return json({ error: 'La solicitud es demasiado grande.' }, 413);
    let data;
    try { data = JSON.parse(raw); }
    catch { return json({ error: 'La solicitud no se pudo leer.' }, 400); }
    return json({ message: await mutateInventory(env.DB, spaceFor(session), data) });
  } catch (error) {
    if (error instanceof InputError) return json({ error: error.message }, error.status);
    console.error('Error de inventario', error.message);
    return json({ error: 'Ocurrió un error en la base. Vuelve a intentarlo.' }, 500);
  }
}

async function pagesInventory(request, env, url) {
  if (request.headers.get('Origin') !== PAGES_ORIGIN) {
    return json({ error: 'Origen no autorizado.' }, 403, { Vary: 'Origin' });
  }

  const cors = {
    'Access-Control-Allow-Origin': PAGES_ORIGIN,
    'Access-Control-Expose-Headers': 'X-Inventory-Session',
    Vary: 'Origin',
  };
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...cors,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '600',
      },
    });
  }

  const response = await inventory(request, env, url, true);
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(cors)) headers.set(key, value);
  return new Response(response.body, { status: response.status, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/inventory') return inventory(request, env, url);
    if (url.pathname === '/api/pages/inventory') return pagesInventory(request, env, url);
    if (url.pathname.startsWith('/api/')) return json({ error: 'Ruta no encontrada.' }, 404);
    return env.ASSETS.fetch(request);
  },
};

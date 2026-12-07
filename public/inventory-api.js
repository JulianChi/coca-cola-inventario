const pagesHost = 'julianchi.github.io';
const pagesBase = '/coca-cola-inventario';
const pagesApi = 'https://coca-cola-inventario-io.workspace-352677.chatgpt.site/api/pages/inventory';
const sessionKey = 'coca-cola-inventario:sesion';
const isPages = location.hostname === pagesHost &&
  (location.pathname === pagesBase || location.pathname.startsWith(pagesBase + '/'));
let session = null;

if (isPages) {
  try { session = localStorage.getItem(sessionKey); }
  catch { /* La sesión se conserva en memoria si el navegador restringe el almacenamiento. */ }
}

export async function inventoryRequest(data) {
  const headers = new Headers();
  if (isPages && session) headers.set('Authorization', 'Bearer ' + session);
  if (data) headers.set('Content-Type', 'application/json');

  const result = await fetch(isPages ? pagesApi : '/api/inventory', {
    method: data ? 'POST' : 'GET',
    headers,
    body: data ? JSON.stringify(data) : undefined,
    credentials: isPages ? 'omit' : 'same-origin',
    cache: 'no-store',
  });
  const reply = await result.json();
  if (!result.ok) throw new Error(reply.error || 'No se pudo consultar el inventario.');
  const issued = result.headers.get('X-Inventory-Session');
  if (isPages && issued) {
    session = issued;
    try { localStorage.setItem(sessionKey, session); }
    catch { /* La sesión en memoria sigue activa. */ }
  }
  return reply;
}

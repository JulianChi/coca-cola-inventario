import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import worker from '../server/index.js';
import { localDatabase } from './sqlite-adapter.mjs';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const portOption = process.argv.indexOf('--port');
const port = Number((portOption>=0 && process.argv[portOption+1]) || process.env.PORT || 3000);
mkdirSync('.data', { recursive: true });
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.pdf': 'application/pdf', '.svg': 'image/svg+xml' };
const env = {
  DB: localDatabase('.data/inventario.sqlite'),
  ASSETS: { async fetch(request) {
    const path = new URL(request.url).pathname;
    const file = resolve(join(publicDir, path === '/' ? 'index.html' : path));
    if (!file.startsWith(resolve(publicDir) + sep) || !existsSync(file) || !statSync(file).isFile()) {
      return new Response('No encontrado', { status: 404 });
    }
    const extension = file.slice(file.lastIndexOf('.'));
    return new Response(request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(file)), {
      headers: { 'Content-Type': types[extension] || 'application/octet-stream' },
    });
  } },
};
createServer(async (req, res) => {
  try {
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Readable.toWeb(req);
    const protocol = req.headers['x-forwarded-proto']?.split(',')[0] || 'http';
    const host = req.headers['x-forwarded-host']?.split(',')[0] || req.headers.host;
    const request = new Request(`${protocol}://${host}${req.url}`, {
      method: req.method, headers: req.headers, body, ...(body ? { duplex: 'half' } : {}),
    });
    const response = await worker.fetch(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(res);
    else res.end();
  } catch {
    if (!res.headersSent) res.writeHead(500);
    res.end('Error interno');
  }
}).listen(port, '0.0.0.0', () => console.log(`Inventario en http://localhost:${port}`));

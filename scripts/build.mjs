import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
await mkdir('dist/.openai', { recursive: true });
await cp('server', 'dist/server', { recursive: true });
await cp('public', 'dist/client', { recursive: true });
await cp('.openai/hosting.json', 'dist/.openai/hosting.json');
await cp('drizzle', 'dist/.openai/drizzle', { recursive: true });
const manifest = JSON.parse(await readFile('.openai/hosting.json', 'utf8'));
const workerConfig = {
  name: 'coca-cola-inventario',
  main: './index.js',
  compatibility_date: '2026-01-01',
  assets: { directory: '../client', binding: 'ASSETS' },
  d1_databases: [
    { binding: manifest.d1, database_name: 'inventario', database_id: '00000000-0000-4000-8000-000000000000' },
  ],
};
await writeFile('dist/server/wrangler.json', JSON.stringify(workerConfig, null, 2) + '\n');
console.log('Aplicación, Worker y migración preparados en dist/.');

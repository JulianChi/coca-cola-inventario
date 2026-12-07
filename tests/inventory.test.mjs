import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/index.js';
import { localDatabase } from '../scripts/sqlite-adapter.mjs';
import { csv, eoq, needsRestock, reorderPoint } from '../public/calculations.js';

const origin = 'https://pruebas.example';

function setup(t) {
  const DB = localDatabase(':memory:');
  const env = { DB };
  t.after(() => DB.close());
  return async function session() {
    const url = origin + '/api/inventory';
    const response = await worker.fetch(new Request(url), env);
    const cookie = response.headers.get('Set-Cookie')?.split(';')[0];
    assert.ok(cookie);
    return {
      async get() { return (await worker.fetch(new Request(url, {headers:{Cookie:cookie}}),env)).json(); },
      async post(data, from = origin) {
        const response = await worker.fetch(new Request(url, {
          method:'POST', headers:{Cookie:cookie, Origin:from, 'Content-Type':'application/json'}, body:JSON.stringify(data),
        }),env);
        return {status:response.status, data:await response.json()};
      },
    };
  };
}

test('Catálogo de ejemplo, alertas y separación entre visitantes', async t => {
  const session = setup(t);
  const one = await session();
  const two = await session();
  assert.equal((await one.get()).products.length,0);
  const attempts = await Promise.all([one.post({action:'seed'}),one.post({action:'seed'})]);
  assert.deepEqual(attempts.map(x=>x.status).sort(),[200,409]);
  const data = await one.get();
  assert.equal(data.products.length,8);
  assert.equal(data.movementCount,7);
  assert.equal(data.products.reduce((sum,p)=>sum+p.stock,0),200);
  assert.equal(data.products.reduce((sum,p)=>sum+p.stock*p.unit_cost_cents,0),442200);
  assert.equal(data.products.filter(needsRestock).length,3);
  assert.equal(reorderPoint(data.products.find(p=>p.sku==='CC-600')),24);
  assert.equal((await two.get()).products.length,0);
  assert.equal((await two.post({action:'seed'},'https://otra.example')).status,403);
});

test('Alta, edición, validación, movimientos concurrentes y archivo con historial', async t => {
  const session = setup(t);
  const app = await session();
  assert.equal((await app.post({action:'catalog',kind:'category',name:'Bebidas'})).status,200);
  assert.equal((await app.post({action:'catalog',kind:'supplier',name:'Proveedor de prueba',contact:'Contacto ficticio'})).status,200);
  let data = await app.get();
  const category = data.categories[0];
  const supplier = data.suppliers[0];
  assert.equal((await app.post({action:'catalog',kind:'category',id:category.id,name:'Bebidas de prueba'})).status,200);
  assert.equal((await app.post({action:'catalog',kind:'supplier',id:supplier.id,name:supplier.name,contact:'Contacto actualizado'})).status,200);
  assert.equal((await app.post({action:'catalog',kind:'category',name:'bebidas de prueba'})).status,409);
  const product = {action:'product',sku:'t-001',name:'Coca-Cola Original',presentation:'PET 600 ml',category_id:category.id,
    supplier_id:supplier.id,unit_cost:16,sale_price:22,stock:18,daily_demand:8,lead_days:2,safety_stock:8};
  assert.equal((await app.post({...product,unit_cost:16.555})).status,400);
  assert.equal((await app.post({...product,category_id:'inexistente'})).status,400);
  assert.equal((await app.post(product)).status,200);
  assert.equal((await app.post(product)).status,409);
  data = await app.get();
  const item = data.products[0];
  assert.equal(item.sku,'T-001');
  assert.equal(item.stock,18);
  assert.equal(data.movements[0].type,'opening');
  assert.equal((await app.post({...product,id:item.id,stock:999,sale_price:23})).status,200);
  assert.equal((await app.get()).products[0].stock,18);
  const move = (type,quantity,note='')=>app.post({action:'movement',product_id:item.id,type,quantity,note});
  assert.equal((await move('in',24,'Recepción')).status,200);
  assert.equal((await move('out',5,'Venta')).status,200);
  assert.equal((await move('adjustment',35)).status,400);
  assert.equal((await move('adjustment',35,'Conteo')).status,200);
  assert.equal((await move('adjustment',35,'Sin cambio')).status,409);
  assert.equal((await move('out',999)).status,409);
  assert.equal((await app.post({action:'archive',id:item.id})).status,409);
  const withdrawals = await Promise.all([move('out',20),move('out',20)]);
  assert.deepEqual(withdrawals.map(x=>x.status).sort(),[200,409]);
  assert.equal((await app.get()).products[0].stock,15);
  assert.equal((await move('adjustment',0,'Conteo final')).status,200);
  assert.equal((await app.post({action:'archive',id:item.id})).status,200);
  assert.equal((await move('in',1)).status,404);
  data = await app.get();
  assert.equal(data.products[0].active,0);
  assert.equal(data.movements.length,6);
  assert.equal(data.movements.reduce((sum,m)=>sum+m.delta,0),data.products[0].stock);
});

test('EOQ monetario, punto de reorden y datos CSV', () => {
  const data = {D:2880,K:60,C:16,i:20,days:360};
  const result = eoq(data);
  assert.equal(result.quantity.toFixed(2),'328.63');
  assert.equal(result.interval.toFixed(2),'41.08');
  assert.equal(result.cost.toFixed(2),'1051.63');
  assert.equal(eoq({...data,days:0}),null);
  assert.equal(eoq({...data,C:0}),null);
  assert.equal(reorderPoint({daily_demand:2.5,lead_days:3,safety_stock:1}),9);
  const exported = csv([['Código','Motivo'],[20,' =FÓRMULA()'],[-2,'Comilla " interna']]);
  assert.ok(exported.startsWith('\uFEFF'));
  assert.ok(exported.includes('"\' =FÓRMULA()"'));
  assert.ok(exported.includes('"-2","Comilla "" interna"'));
});

test('GitHub Pages guarda operaciones con su sesión y acepta solo su origen', async t => {
  const DB = localDatabase(':memory:');
  t.after(() => DB.close());
  const env = { DB };
  const pagesOrigin = 'https://julianchi.github.io';
  const url = origin + '/api/pages/inventory';
  const get = headers => worker.fetch(new Request(url, { headers }), env);
  const preflight = await worker.fetch(new Request(url, {
    method: 'OPTIONS',
    headers: { Origin: pagesOrigin, 'Access-Control-Request-Method': 'POST' },
  }), env);
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), pagesOrigin);
  assert.equal((await get({Origin:'https://otra.example'})).status, 403);
  const first = await get({Origin:pagesOrigin});
  assert.equal(first.status, 200);
  const token = first.headers.get('X-Inventory-Session');
  assert.match(token, /^[a-f0-9]{32}$/);
  assert.equal(first.headers.get('Set-Cookie'), null);
  assert.equal(first.headers.get('Access-Control-Expose-Headers'), 'X-Inventory-Session');
  const session = {Origin:pagesOrigin, Authorization:'Bearer ' + token};
  const seed = await worker.fetch(new Request(url, {
    method:'POST', headers:{...session, 'Content-Type':'application/json'},
    body:JSON.stringify({action:'seed'}),
  }),env);
  assert.equal(seed.status, 200);
  const next = await get(session);
  assert.equal(next.headers.get('X-Inventory-Session'), null);
  assert.equal((await next.json()).products.length, 8);
  assert.equal((await (await get({Origin:pagesOrigin})).json()).products.length, 0);
  const direct = await worker.fetch(new Request(origin + '/api/inventory', { headers: { Cookie:'cc_inventario=' + token } }), env);
  assert.equal((await direct.json()).products.length, 0);
});

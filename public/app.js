import { csv, eoq, INACTIVE_MESSAGE, needsRestock, reorderPoint } from './calculations.js';

const modules = {
  resumen: ['Resumen', 'dashboard'], productos: ['Productos', 'box'], movimientos: ['Movimientos', 'moves'],
  reponer: ['Reabastecimiento', 'refresh'], catalogos: ['Catálogos', 'layers'], manual: ['Manual y modelo MER', 'book'],
};
const typeLabel = { opening: 'Inicial', in: 'Entrada', out: 'Salida', adjustment: 'Ajuste' };
const iconPaths = {
  dashboard: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4V7zm0 0 9 5 9-5m-9 5v9',
  moves: 'M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4',
  refresh: 'M20 7v5h-5M4 17v-5h5m-4-4a8 8 0 0 1 13-3l2 2M4 17l2 2a8 8 0 0 0 13-3',
  layers: 'm12 3 9 5-9 5-9-5 9-5zm9 9-9 5-9-5m18 4-9 5-9-5',
  book: 'M12 21V5m0 16c-3-3-6-4-10-3V3c4-1 7 0 10 2 3-2 6-3 10-2v15c-4-1-7 0-10 3z',
  plus: 'M12 5v14M5 12h14',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  search: 'M21 21l-5-5m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0z',
  edit: 'm4 20 5-1L20 8l-4-4L5 15l-1 5zm10-14 4 4',
  alert: 'M12 4 2 21h20L12 4zm0 6v4m0 3v.1',
  basket: 'M3 10h18l-2 9H5l-2-9zm4 0 4-6m6 6-4-6m-4 9 1 3m4-3-1 3',
  close: 'm6 6 12 12m0-12L6 18',
  truck: 'M3 6h12v10H3zM15 9h3l3 3v4h-6M7 19h.1m10 0h.1',
  archive: 'M3 4h18v5H3zm2 5v11h14V9m-10 4h6',
  database: 'M3 6c0-5 18-5 18 0s-18 5-18 0zm0 0v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${iconPaths[name] || iconPaths.box}"/></svg>`;
const $ = id => document.getElementById(id);
const root = $('contenido');
const dialog = $('form-dialog');
const safe = value => String(value ?? '').replace(/[&<>"']/g, symbol => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[symbol]));
const mxn = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const units = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 });
const localDate = new Intl.DateTimeFormat('es-MX', { timeZone:'America/Cancun', day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });
const format = value => units.format(value);
const price = value => mxn.format(value);
const fold = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('es-MX');
const state = {
  page: readPage(), loading: true, error: '', data: {products:[], movements:[], categories:[], suppliers:[], movementCount:0},
  products: {query:'', filter:'todos'}, movements: {query:'', filter:'todos'}, tab:'manual',
  eoq: {D:3600, K:60, C:16, i:20, days:360}, eoqProduct: null,
};
let modal = null;
let lastControl = null;
let toastTimer;
let saving = false;
let refreshing = null;

function readPage() {
  const hash = location.hash.slice(1);
  return Object.hasOwn(modules, hash) ? hash : 'resumen';
}

const active = () => state.data.products.filter(item => item.active);
const priorities = () => active().filter(needsRestock);
const productById = id => state.data.products.find(product => product.id === id);
const dash = (text, action, id = '', extra = '') => `<button type="button" class="button ${extra}" data-action="${action}" data-id="${safe(id)}">${text}</button>`;
const empty = message => `<p class="empty-inline">${message}</p>`;
const act = (label, symbol, action, id) => `<button type="button" class="icon-button" title="${safe(label)}" aria-label="${safe(label)}" data-action="${action}" data-id="${safe(id)}">${icon(symbol)}</button>`;

function go(page) {
  if (!Object.hasOwn(modules, page)) return;
  if (readPage() !== page) history.pushState(null, '', '#' + page);
  state.page = page;
  $('sidebar').classList.remove('is-open');
  $('menu-toggle').setAttribute('aria-expanded', 'false');
  render();
  window.scrollTo({top:0, behavior:'instant'});
}

function showToast(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 5500);
}

function loadData(announce = false) {
  if (!refreshing) refreshing = refreshInventory(announce).finally(() => { refreshing = null; });
  return refreshing;
}

async function refreshInventory(announce) {
  $('refresh').disabled = true;
  $('connection').classList.remove('offline');
  try {
    const response = await fetch('/api/inventory', {cache:'no-store'});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    state.data = data;
    if (state.products.filter !== 'todos' && state.products.filter !== 'bajo' &&
      !data.categories.some(record => record.id === state.products.filter)) state.products.filter = 'todos';
    state.error = '';
    if (announce) showToast('Datos actualizados.');
  } catch (error) {
    state.error = error.message || 'No se pudo consultar el inventario.';
    $('connection').classList.add('offline');
  } finally {
    state.loading = false;
    $('refresh').disabled = false;
    render();
  }
}

function heading(title, summary, actions = '') {
  return `<div class="page-head"><div><p class="eyebrow">Control de inventarios</p><h1>${title}</h1><p>${summary}</p></div>${actions && `<div class="page-actions">${actions}</div>`}</div>`;
}

function metric(label, value, detail, symbol, warning = false) {
  return `<div class="metric ${warning ? 'attention' : ''}">
    <div><span>${label}</span>${icon(symbol)}</div><strong>${value}</strong><small>${detail}</small></div>`;
}

function productPicture(product) {
  return `<span class="product-picture ${product.name.includes('Sin Azúcar') ? 'zero' : ''}" aria-hidden="true"><span class="bottle ${product.presentation.includes('Lata') ? 'can' : ''}"><small>Cola</small></span></span>`;
}

function productState(product) {
  if (!product.stock) return '<span class="badge danger">Agotado</span>';
  if (needsRestock(product)) return '<span class="badge warn">Por reponer</span>';
  return '<span class="badge good">Disponible</span>';
}

function productTable(products, compact = false) {
  if (!products.length) return empty('No hay productos que coincidan con la búsqueda.');
  return `<div class="table-scroll"><table class="product-table"><thead><tr><th>Producto</th><th>Existencia</th><th>Estado</th>
    ${compact ? '' : '<th>Costo / venta</th><th>Reorden</th>'}<th><span class="sr-only">Acciones</span></th></tr></thead>
    <tbody>${products.map(product => `<tr>
      <td><div class="product-ident">${productPicture(product)}<div><strong>${safe(product.name)}</strong>
        <small>${safe(product.presentation)} · ${safe(product.sku)}</small></div></div></td>
      <td><strong class="stock-number">${format(product.stock)}</strong><small>unidades</small></td>
      <td>${productState(product)}</td>
      ${compact ? '' : `<td><strong>${price(product.unit_cost_cents/100)}</strong><small>Venta ${price(product.sale_price_cents/100)}</small></td>
        <td>${format(reorderPoint(product))}<small>unidades</small></td>`}
      <td><div class="row-actions">${act('Movimiento de ' + product.sku,'moves','movement',product.id)}
      ${compact ? '' : act('Editar ' + product.sku,'edit','product',product.id)}</div></td></tr>`).join('')}</tbody></table></div>`;
}

function panel(title, subtitle, content, button = '') {
  return `<section class="panel"><div class="panel-head"><div><h2>${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ''}</div>${button}</div>${content}</section>`;
}

function summary() {
  const products = active();
  const alertCount = priorities().length;
  const movementButton = products.length ? dash(icon('plus') + ' Registrar movimiento','movement','','primary') :
    `<button type="button" class="button primary" disabled>${icon('plus')} Registrar movimiento</button>`;
  const stats = `<div class="metric-grid">
    ${metric('Productos activos',String(products.length).padStart(2,'0'),'Presentaciones en tu catálogo','box')}
    ${metric('Unidades disponibles',format(products.reduce((sum,item)=>sum+item.stock,0)),'Existencia física total','layers')}
    ${metric('Valor del inventario',price(products.reduce((sum,item)=>sum+item.stock*item.unit_cost_cents,0)/100),'Valuado al costo registrado','basket')}
    ${metric('Por reabastecer',String(alertCount).padStart(2,'0'),'En o debajo del punto de reorden','alert',true)}
    </div>`;
  const starter = `<section class="panel start-panel"><div class="soda-art">${productPicture({name:'Original',presentation:'PET'})}
    ${productPicture({name:'Sin Azúcar',presentation:'PET'})}${productPicture({name:'Original',presentation:'Lata'})}</div>
    <p class="eyebrow">Empieza aquí</p><h2>Un buen inventario empieza<br>con un catálogo claro.</h2>
    <p>${state.data.products.length ? 'Registra una presentación para volver a operar el catálogo.' :
    'Carga 8 presentaciones de Coca-Cola con precios y existencias ficticios para practicar, o registra tus propios productos.'}</p>
    <div class="start-buttons">${state.data.products.length ? '' : dash(icon('plus') + ' Cargar catálogo de ejemplo','seed','','primary')}
    ${dash('Empezar desde cero','navigate','catalogos')}</div></section>`;
  const latest = state.data.movements.slice(0,4).map(m => `<div class="recent-row"><span class="movement-icon ${m.delta<0?'negative':'positive'}">${icon('moves')}</span>
    <div><strong>${safe(m.product_name)} ${safe(m.presentation)}</strong><small>${typeLabel[m.type]} · ${localDate.format(new Date(m.created_at))}</small></div>
    <strong class="${m.delta<0?'negative':'positive'}">${signed(m.delta)} <small>ud.</small></strong></div>`).join('');
  return heading('Tu tienda, en orden.','Una vista clara de tus productos, existencias y próximos pedidos.',movementButton) + stats +
    (!products.length ? starter : `<div class="summary-grid"><div>${panel('Inventario de productos',
      'Las presentaciones de tu tienda, de un vistazo.',productTable(products.slice(0,5),true),dash('Ver catálogo','navigate','productos','text-button'))}
      <div class="shortcuts"><div class="restock-card">${icon('refresh')}<p class="eyebrow">Planea tu próxima compra</p>
      <h2>${alertCount ? `Hay ${alertCount} ${alertCount===1?'producto que necesita':'productos que necesitan'} atención.` : 'Tu inventario está al día.'}</h2>
      <p>Revisa las alertas y calcula cuánto conviene pedir.</p>${dash('Ver reabastecimiento','navigate','reponer')}</div>
      <div class="manual-card">${icon('book')}<div><strong>Del modelo a la práctica</strong><p>EOQ, punto de reorden y diseño de la base de datos.</p>
      ${dash('Abrir manual','navigate','manual','text-button')}</div></div></div></div>
      <div class="recent-panel">${panel('Últimos movimientos','La trazabilidad de tu inventario.',
      latest || empty('Aún no hay movimientos.'),dash('Ver historial','navigate','movimientos','text-button'))}</div></div>`);
}

const signed = value => value > 0 ? '+' + format(value) : format(value);
const productOptions = () => [['todos','Todas las categorías'],['bajo','Por reabastecer'],
  ...state.data.categories.map(record => [record.id,record.name])];
const moveOptions = () => [['todos','Todos los tipos'], ...Object.entries(typeLabel)];

function selectOptions(options, current) {
  return options.map(([value,label]) => `<option value="${safe(value)}" ${value===current?'selected':''}>${safe(label)}</option>`).join('');
}

function toolbar(name, placeholder, options, exportDisabled) {
  const view = state[name];
  const label = name==='products' ? 'productos' : 'movimientos';
  return `<div class="toolbar">
    <label class="search">${icon('search')}<input aria-label="Buscar ${label}" type="search" value="${safe(view.query)}" placeholder="${placeholder}" data-query="${name}"></label>
    <select aria-label="Filtrar ${label}" data-filter="${name}">${selectOptions(options,view.filter)}</select>
    <button type="button" class="button" data-action="export" data-id="${name}" ${exportDisabled?'disabled':''}>${icon('download')} Exportar CSV</button></div>`;
}

function rowsForProducts() {
  const view = state.products;
  const chosen = active().filter(p => fold([p.name,p.presentation,p.sku].join(' ')).includes(fold(view.query)) &&
    (view.filter==='todos' || (view.filter==='bajo' ? needsRestock(p) : p.category_id===view.filter)));
  return productTable(chosen) + `<div class="table-foot">${chosen.length} ${chosen.length===1?'producto activo visible':'productos activos visibles'}
    <span>Los cambios de existencia se registran en Movimientos.</span></div>`;
}

function productsPage() {
  return heading('Productos','Cada presentación, su existencia y la información que necesitas.',dash(icon('plus')+' Nuevo producto','product','','primary')) +
    `<section class="panel">${toolbar('products','Buscar producto, presentación o código…',productOptions(),!active().length)}
    <div id="data-rows">${rowsForProducts()}</div></section>`;
}

function rowsForMovements() {
  const view = state.movements;
  const chosen = state.data.movements.filter(m => (view.filter==='todos'||m.type===view.filter) &&
    fold([m.product_name,m.presentation,m.sku,m.note].join(' ')).includes(fold(view.query)));
  const rows = chosen.map(m => `<tr><td>${safe(localDate.format(new Date(m.created_at)))}</td>
      <td><strong>${safe(m.product_name)}</strong><small>${safe(m.presentation)} · ${safe(m.sku)}</small></td>
      <td><span class="badge ${m.type==='in'?'good':m.type==='out'?'danger':m.type==='adjustment'?'warn':'neutral'}">${typeLabel[m.type]}</span></td>
      <td class="${m.delta>0?'positive':'negative'}"><strong>${signed(m.delta)}</strong></td><td>${safe(m.note)||'—'}</td></tr>`).join('');
  return (rows ? `<div class="table-scroll"><table><thead><tr><th>Fecha y hora</th><th>Producto</th><th>Tipo</th><th>Cambio</th><th>Motivo</th></tr></thead><tbody>${rows}</tbody></table></div>` :
    empty('No hay movimientos para mostrar.')) +
    `<div class="table-foot">${chosen.length} visibles de ${state.data.movementCount} movimientos<span>Se muestran y exportan los 300 más recientes. Hora de Quintana Roo.</span></div>`;
}

function movementsPage() {
  return heading('Movimientos','El historial de lo que entra, sale y se ajusta en tu tienda.',
    `<button type="button" class="button primary" data-action="movement" ${active().length?'':'disabled'}>${icon('plus')} Registrar movimiento</button>`) +
    `<section class="panel">${toolbar('movements','Buscar por producto, código o motivo…',moveOptions(),!state.data.movements.length)}
    <div id="data-rows">${rowsForMovements()}</div></section>`;
}

const fieldsEOQ = [
  ['D','Demanda anual (D)','unidades/año'],['K','Costo por pedido (K)','MXN/pedido'],
  ['C','Costo unitario (C)','MXN/unidad'],['i','Mantenimiento anual (i)','% del costo'],
  ['days','Días de operación al año','días/año'],
];

function eoqResult() {
  const result = eoq(state.eoq);
  return `<span>Lote económico EOQ</span><strong>${result ? format(result.quantity) : '—'} <small>unidades</small></strong>
    <div class="result-rows"><div>Mantenimiento H <b>${result ? price(result.H)+'/año' : '—'}</b></div>
    <div>Pedidos promedio al año <b>${result ? format(result.orders) : '—'}</b></div>
    <div>Intervalo entre pedidos <b>${result ? format(result.interval)+' días' : '—'}</b></div>
    <div>Costo relevante anual <b>${result ? price(result.cost) : '—'}</b></div></div>
    ${result ? '' : `<p class="validation">${INACTIVE_MESSAGE}</p>`}`;
}

function restockPage() {
  const products = priorities();
  return heading('Reabastecimiento','Anticípate a los faltantes con el punto de reorden y el modelo EOQ.') +
    `<div class="notice">${icon('refresh')}<div><strong>Punto de reorden = demanda diaria × plazo de entrega + reserva de seguridad.</strong>
      <p>Se redondea hacia arriba. La alerta usa la existencia física y supone que no hay pedidos en tránsito ni unidades comprometidas.</p></div></div>` +
    panel('Prioridades de compra', `${products.length} ${products.length===1?'producto en su umbral o por debajo':'productos en su umbral o por debajo'} de reposición.`,
      products.length ? `<div class="table-scroll"><table><thead><tr><th>Producto</th><th>Existencia</th><th>Punto de reorden</th><th>Reserva</th><th>Proveedor</th><th></th></tr></thead><tbody>
      ${products.map(p=>`<tr><td><strong>${safe(p.name)}</strong><small>${safe(p.presentation)}</small></td><td class="negative">${format(p.stock)} ud.</td>
      <td>${format(reorderPoint(p))} ud.</td><td>${format(p.safety_stock)} ud.</td><td>${safe(p.supplier_name)}</td>
      <td>${dash('Calcular EOQ','apply-eoq',p.id,'text-button')}</td></tr>`).join('')}</tbody></table></div>` :
      empty('No hay productos por reabastecer.')) +
    `<section class="panel calculator" id="calculadora"><div class="calc-head"><div><p class="eyebrow">Teoría de inventarios</p>
      <h2>Calculadora de cantidad económica</h2><p>Encuentra el lote que equilibra pedir y mantener inventario.</p></div>
      <div class="formula">Q* = √(2DK/H)</div></div><div class="calc-layout"><div class="eoq-fields">
      ${fieldsEOQ.map(([key,label,hint]) => `<label class="field"><span>${label}</span>
      <input type="number" data-eoq="${key}" min="${key==='days'?1:0.01}" ${key==='days'?'max="366"':''}
      step="${key==='days'?1:'any'}" value="${Number.isFinite(state.eoq[key])?state.eoq[key]:''}"><small>${hint}</small></label>`).join('')}
      </div><div id="eoq-result" class="eoq-result" aria-live="polite">${eoqResult()}</div></div>
      <p class="calc-note">Modelo con demanda constante, recepción completa, precio fijo y sin faltantes. H = C × i/100. Ajusta el lote a empaques, presupuesto y capacidad. El cálculo orienta la compra sin modificar existencias.</p></section>`;
}

function catalogRows(kind) {
  const group = kind==='category' ? state.data.categories : state.data.suppliers;
  const category = kind==='category';
  if (!group.length) return empty(category ? 'Agrega tu primer grupo de productos.' : 'Agrega tu primer proveedor.');
  return group.map(record => `<div class="catalog-row"><span class="catalog-icon">${icon(category?'layers':'truck')}</span><div>
    <strong>${safe(record.name)}</strong><small>${category ? active().filter(p=>p.category_id===record.id).length+' productos activos' : safe(record.contact)||'Sin contacto'}</small>
    </div>${act('Editar '+record.name,'edit',kind,record.id)}</div>`).join('');
}

function catalogsPage() {
  return heading('Catálogos','Organiza las categorías y los proveedores de tu catálogo.') +
    `<div class="catalog-grid">
    ${panel('Categorías','Agrupa tus presentaciones.',catalogRows('category'),dash(icon('plus')+' Agregar','category'))}
    ${panel('Proveedores','Registra a quién compras.',catalogRows('supplier'),dash(icon('plus')+' Agregar','supplier'))}
    </div>`;
}

const guide = [
  ['Preparar el catálogo','En Resumen, pulsa <b>Cargar catálogo de ejemplo</b> para practicar con 8 presentaciones ficticias. Para usar datos propios, abre Catálogos y agrega una categoría y un proveedor. Cada navegador inicia su propio inventario y lo conserva al recargar.'],
  ['Registrar un producto','En Productos, pulsa <b>Nuevo producto</b>. Completa código único, nombre, presentación, categoría, proveedor, costo, precio y existencia inicial. Indica también demanda diaria, plazo y reserva para calcular el punto de reorden.'],
  ['Registrar entradas y salidas','Pulsa <b>Registrar movimiento</b>. Selecciona un producto y Entrada para mercancía recibida o Salida para ventas o retiros. Captura una cantidad positiva en unidades individuales. Una caja de 24 botellas se registra como 24 unidades.'],
  ['Ajustar después de un conteo','Elige <b>Ajuste por conteo</b> y escribe el total contado y el motivo. Si hay 20 registradas y cuentas 18, escribe 18. El sistema registra −2. Para corregir un movimiento guardado, registra otro con el motivo.'],
  ['Revisar alertas y calcular EOQ','En Reabastecimiento, los productos cuya existencia está en el umbral o por debajo aparecen como prioridad. <b>Calcular EOQ</b> carga la demanda y el costo del producto. Revisa D, K, C, i y días de operación.'],
  ['Consultar, exportar y conservar historial','Usa búsquedas y filtros. <b>Exportar CSV</b> descarga el catálogo activo o hasta 300 movimientos recientes. En Productos, abrir <b>Editar</b> permite archivar una presentación con existencia cero. Los movimientos se conservan.'],
];

function entity(title, data) {
  return `<section class="entity"><h3>${title}</h3><ul>${data.map(field => `<li ${field.startsWith('PK')||field.startsWith('FK')?'class="key"':''}>${field}</li>`).join('')}</ul></section>`;
}

function mer() {
  return `<div class="manual-body"><p class="eyebrow">Diseño de la base de datos</p><h2>Cuatro entidades, un inventario trazable.</h2>
  <p>Cada producto pertenece a una categoría y a un proveedor. Cada movimiento corresponde a un producto.</p>
  <div class="er-scroll"><div class="er-diagram" aria-label="Diagrama de categorías, proveedores, productos y movimientos">
   <div class="er-parents">${entity('Categoría · categories',['PK id','name (único)'])}
   ${entity('Proveedor · suppliers',['PK id','name (único)','contact'])}</div>
   <div class="er-arms"><span>1 ── 0..N</span><span>0..N ── 1</span></div>
   <div class="er-child">${entity('Producto · products',['PK id','sku (único), name, presentation','FK category_id → categories.id','FK supplier_id → suppliers.id','unit_cost_cents, sale_price_cents','stock, daily_demand','lead_days, safety_stock','active, created_at'])}</div>
   <div class="er-line">1<br><span></span>0..N</div>
   <div class="er-child">${entity('Movimiento · movements',['PK id','FK product_id → products.id','type, delta','note, created_at'])}</div>
   <p class="er-legend">PK: clave primaria · FK: clave foránea · 1 a 0..N: uno a cero o muchos.</p>
  </div></div>
  <div class="integrity"><div><strong>Integridad</strong><p>Códigos y nombres únicos por inventario, existencias no negativas y claves foráneas. Un cambio de existencia y su movimiento se registran en la misma transacción.</p></div>
  <div><strong>Regla de control</strong><p>La existencia equivale a la suma de movimientos del producto. Los importes se almacenan en centavos. El historial se conserva al archivar.</p></div></div></div>`;
}

function manualPage() {
  return heading('Manual y modelo MER','Aprende a usar el sistema y conoce cómo se relacionan sus datos.',
    `<a class="button primary" href="./Manual_y_MER_CocaCola.pdf" target="_blank" rel="noopener">${icon('download')} Descargar manual y MER</a>`) +
    `<div class="manual-tabs" aria-label="Documentación">
    <button type="button" data-action="manual-tab" data-id="manual" aria-pressed="${state.tab==='manual'}">${icon('book')} Manual de usuario</button>
    <button type="button" data-action="manual-tab" data-id="mer" aria-pressed="${state.tab==='mer'}">${icon('database')} Modelo entidad-relación</button>
    </div><section class="panel">${state.tab==='mer' ? mer() : `<div class="manual-body"><p class="eyebrow">Guía paso a paso</p><h2>De la primera carga al próximo pedido.</h2>
      <ol class="guide">${guide.map(([title,explanation])=>`<li><h3>${title}</h3><p>${explanation}</p></li>`).join('')}</ol>
      <div class="notice">${icon('database')}<div>Los registros de cada inventario se guardan en línea. Puedes retomar tu trabajo desde el mismo navegador mientras conserves sus cookies.</div></div></div>`}</section>`;
}

const views = {resumen:summary, productos:productsPage, movimientos:movementsPage, reponer:restockPage, catalogos:catalogsPage, manual:manualPage};
function render() {
  const count = priorities().length;
  $('navigation').innerHTML = Object.entries(modules).map(([key,[label,symbol]]) =>
    `<a href="#${key}" ${key===state.page?'aria-current="page"':''}>${icon(symbol)} <span>${label}</span>${key==='reponer'&&count?`<b>${count}</b>`:''}</a>`).join('');
  $('module-name').textContent = modules[state.page][0];
  document.title = state.page==='resumen' ? 'Coca-Cola · Inventario de tienda' : modules[state.page][0]+' · Coca-Cola';
  const failure = state.error ? `<div class="error-banner" role="alert">${icon('alert')} <span>${safe(state.error)}</span>${dash('Reintentar','reload')}</div>`:'';
  root.innerHTML = state.loading ? '<div class="loading" role="status">Consultando tu inventario…</div>' : failure+views[state.page]();
}

function resetFilterRows(kind) {
  const target = $('data-rows');
  if (target) target.innerHTML = kind==='products' ? rowsForProducts() : rowsForMovements();
}

function exportFile(kind) {
  let rows;
  let name;
  if (kind==='products') {
    name = 'Inventario_CocaCola.csv';
    rows = [['Código','Producto','Presentación','Categoría','Proveedor','Existencia','Costo MXN','Precio MXN','Punto de reorden'],
      ...active().map(p=>[p.sku,p.name,p.presentation,p.category_name,p.supplier_name,p.stock,p.unit_cost_cents/100,p.sale_price_cents/100,reorderPoint(p)])];
  } else {
    name = 'Movimientos_CocaCola_ultimos_300.csv';
    rows = [['Fecha','Código','Producto','Tipo','Cambio en unidades','Motivo'],
      ...state.data.movements.map(m=>[m.created_at,m.sku,m.product_name+' '+m.presentation,typeLabel[m.type],m.delta,m.note])];
  }
  const url = URL.createObjectURL(new Blob([csv(rows)],{type:'text/csv;charset=utf-8;'}));
  const link = document.createElement('a');
  link.href = url; link.download = name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function field(label, name, value = '', options = {}) {
  const { required = true, type = 'text', min, max, step, maxlength, placeholder, hint, select, textarea } = options;
  const attributes = `name="${name}" ${required?'required':''} ${maxlength?`maxlength="${maxlength}"`:''}
    ${placeholder?`placeholder="${safe(placeholder)}"`:''}`;
  const input = select ? `<select ${attributes}>${selectOptions(select,value)}</select>` :
    textarea ? `<textarea ${attributes} rows="3">${safe(value)}</textarea>` :
    `<input ${attributes} type="${type}" value="${safe(value)}"
      ${min!==undefined?`min="${min}"`:''} ${max!==undefined?`max="${max}"`:''} ${step?`step="${step}"`:''}>`;
  return `<label class="field"><span>${label}</span>${input}${hint?`<small>${hint}</small>`:''}</label>`;
}

function productFields(record) {
  const choice = (items,label) => [['',label],...items.map(r=>[r.id,r.name])];
  return `<div class="form-grid">
    ${field('Código único (SKU)','sku',record?.sku,{maxlength:40,placeholder:'CC-600'})}
    ${field('Nombre del producto','name',record?.name??'Coca-Cola Original',{maxlength:100})}
    ${field('Presentación','presentation',record?.presentation,{maxlength:60,placeholder:'PET 600 ml'})}
    ${field('Categoría','category_id',record?.category_id??'',{select:choice(state.data.categories,'Selecciona una categoría')})}
    ${field('Proveedor','supplier_id',record?.supplier_id??'',{select:choice(state.data.suppliers,'Selecciona un proveedor')})}
    ${field('Costo unitario (MXN)','unit_cost',record ? record.unit_cost_cents/100 : '',{type:'number',min:0,max:10_000_000,step:'0.01'})}
    ${field('Precio de venta (MXN)','sale_price',record ? record.sale_price_cents/100 : '',{type:'number',min:0,max:10_000_000,step:'0.01'})}
    ${record?'':field('Existencia inicial (unidades)','stock',0,{type:'number',min:0,max:1_000_000,step:'1'})}
    </div><h3 class="form-section">Parámetros de reabastecimiento</h3><div class="form-grid three">
    ${field('Demanda diaria (ud.)','daily_demand',record?.daily_demand??0,{type:'number',min:0,max:100_000,step:'any'})}
    ${field('Plazo de entrega (días)','lead_days',record?.lead_days??2,{type:'number',min:0,max:365,step:'1'})}
    ${field('Reserva de seguridad (ud.)','safety_stock',record?.safety_stock??0,{type:'number',min:0,max:1_000_000,step:'1'})}
    </div><p class="form-hint">Punto de reorden = demanda diaria × plazo + reserva. La existencia de un producto existente se modifica desde Movimientos.</p>`;
}

function movementFields() {
  const adjust = modal.type==='adjustment';
  const label = adjust ? 'Existencia total contada' : 'Cantidad de unidades';
  const hint = adjust ? 'Escribe el total físico encontrado.' : 'Registra botellas o latas individuales y convierte las cajas a unidades.';
  const ph = adjust ? 'Conteo físico, merma o corrección…' : modal.type==='in' ? 'Compra recibida, remisión…' : 'Venta, retiro, devolución al proveedor…';
  const options = [['','Selecciona una presentación'],...active().map(p=>[p.id,`${p.name} · ${p.presentation} (${format(p.stock)} ud.)`])];
  return `<div class="movement-tabs" aria-label="Tipo de movimiento">${[['in','Entrada'],['out','Salida'],['adjustment','Ajuste por conteo']]
    .map(([id,tag])=>`<button type="button" data-action="move-type" data-id="${id}" aria-pressed="${modal.type===id}">${tag}</button>`).join('')}</div>
    ${field('Producto','product_id',modal.values?.product_id??modal.id??'',{select:options})}
    ${field(label,'quantity',modal.values?.quantity??'',{type:'number',min:adjust?0:1,max:1_000_000,step:'1',hint})}
    ${field(adjust?'Motivo del ajuste (obligatorio)':'Motivo / referencia','note',modal.values?.note??'',{textarea:true,required:adjust,maxlength:250,placeholder:ph})}`;
}

function renderModal() {
  const { kind, id } = modal;
  const record = kind==='category' ? state.data.categories.find(r=>r.id===id) : kind==='supplier' ?
    state.data.suppliers.find(r=>r.id===id) : productById(id);
  const title = {
    product: record ? 'Editar producto' : 'Nuevo producto',
    movement: 'Registrar movimiento',
    archive: 'Archivar producto',
    category: record ? 'Editar registro' : 'Nueva categoría',
    supplier: record ? 'Editar registro' : 'Nuevo proveedor',
  }[kind];
  const body = kind==='product' ? productFields(record) :
    kind==='movement' ? movementFields() :
    kind==='archive' ? `<p>Se archivará <b>${safe(record.name)} ${safe(record.presentation)}</b>. Su historial se conserva.</p>` :
    field('Nombre','name',record?.name,{maxlength:100}) +
      (kind==='supplier'?field('Contacto (opcional)','contact',record?.contact,{maxlength:150,required:false,placeholder:'Teléfono o correo de contacto'}):'');
  const submit = {product:'Guardar producto',movement:'Guardar movimiento',archive:'Archivar producto'}[kind]||'Guardar registro';
  dialog.innerHTML = `<div class="modal-head"><div><p class="eyebrow">Inventario de tienda</p><h2 id="dialog-title">${title}</h2></div>
    ${act('Cerrar','close','close','')}</div><form id="inventory-form"><div class="modal-error" role="alert" hidden></div>${body}
    <div class="modal-footer">${kind==='product'&&record?
      `<button type="button" class="button text-button danger-button" data-action="archive" data-id="${safe(id)}"
      ${record.stock?'disabled title="Primero deja la existencia en cero."':''}>${icon('archive')} Archivar</button>`:''}
    <div>${dash('Cancelar','close')} <button type="submit" class="button primary">${submit}</button></div></div></form>`;
}

function openModal(kind,id='') {
  if (saving) return;
  if (kind==='product'&&!id&&(!state.data.categories.length||!state.data.suppliers.length)) {
    go('catalogos');
    showToast('Agrega una categoría y un proveedor para registrar tu primer producto.');
    return;
  }
  if (kind==='movement'&&!active().length) return;
  if (!dialog.open) lastControl = document.activeElement;
  modal = {kind,id,type:'in'};
  renderModal();
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('input,select,button[type="submit"]')?.focus();
}

function closeModal() {
  if (saving) return;
  dialog.close();
}
dialog.addEventListener('close', () => {
  modal = null;
  if (lastControl?.isConnected) lastControl.focus();
  else root.focus({preventScroll:true});
});
dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });

async function save(data) {
  if (saving) return;
  saving = true;
  const form = $('inventory-form');
  const failure = form?.querySelector('.modal-error');
  const submit = form?.querySelector('[type="submit"]');
  const seedButton = root.querySelector('[data-action="seed"]');
  const label = submit?.textContent;
  const seedLabel = seedButton?.innerHTML;
  if (failure) failure.hidden = true;
  if (submit) { submit.disabled = true; submit.textContent = 'Guardando…'; }
  if (seedButton && !form) { seedButton.disabled = true; seedButton.textContent = 'Cargando…'; }
  try {
    const response = await fetch('/api/inventory',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const reply = await response.json();
    if (!response.ok) throw new Error(reply.error);
    if (dialog.open) dialog.close();
    if (refreshing) await refreshing;
    await loadData();
    showToast(reply.message);
  } catch (error) {
    const message = error.message || 'No se pudo guardar el registro.';
    if (failure) {
      failure.textContent = message;
      failure.hidden = false;
      failure.scrollIntoView({block:'nearest'});
    } else {
      state.error = message;
      render();
    }
  } finally {
    saving = false;
    if (submit) { submit.disabled = false; submit.textContent = label; }
    if (seedButton && !form) { seedButton.disabled = false; seedButton.innerHTML = seedLabel; }
  }
}

dialog.addEventListener('submit', event => {
  event.preventDefault();
  if (!modal) return;
  const data = Object.fromEntries(new FormData(event.target));
  const catalog = ['supplier','category'].includes(modal.kind);
  const action = catalog ? 'catalog' : modal.kind;
  save({...data, action, kind:modal.kind, id:modal.id, type:modal.type});
});

$('navigation').addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (link && !event.ctrlKey && !event.metaKey) { event.preventDefault(); go(link.hash.slice(1)); }
});
document.querySelector('.brand').addEventListener('click', event => { event.preventDefault(); go('resumen'); });
document.querySelector('.skip').addEventListener('click', event => { event.preventDefault(); root.focus(); });
window.addEventListener('popstate', () => { state.page = readPage(); render(); });
window.addEventListener('hashchange', () => { state.page = readPage(); render(); });
$('menu-toggle').addEventListener('click', () => {
  const open = $('sidebar').classList.toggle('is-open');
  $('menu-toggle').setAttribute('aria-expanded', String(open));
});
$('refresh').innerHTML = icon('refresh');
$('refresh').addEventListener('click', () => loadData(true));

function takeAction(event) {
  const control = event.target.closest('[data-action]');
  if (!control || control.disabled) return;
  const {action,id} = control.dataset;
  if (['product','movement','category','supplier','archive'].includes(action)) openModal(action,id);
  if (action==='navigate') go(id);
  if (action==='close') closeModal();
  if (action==='reload') loadData();
  if (action==='seed') save({action:'seed'});
  if (action==='export') exportFile(id);
  if (action==='manual-tab') {
    state.tab = id;
    render();
    root.querySelector(`[data-action="manual-tab"][data-id="${id}"]`)?.focus({preventScroll:true});
  }
  if (action==='move-type'&&modal&&!saving) {
    modal.values = Object.fromEntries(new FormData($('inventory-form')));
    modal.type = id;
    renderModal();
    dialog.querySelector('[aria-pressed="true"]')?.focus();
  }
  if (action==='apply-eoq') {
    const item = productById(id);
    if (!item) return;
    state.eoqProduct = item;
    state.eoq.C = item.unit_cost_cents/100;
    state.eoq.D = item.daily_demand * state.eoq.days;
    render();
    $('calculadora').scrollIntoView({behavior:'smooth',block:'start'});
    root.querySelector('[data-eoq="D"]')?.focus({preventScroll:true});
  }
}
root.addEventListener('click', takeAction);
dialog.addEventListener('click', takeAction);

root.addEventListener('input', event => {
  const {query,eoq:key} = event.target.dataset;
  if (query) {
    state[query].query = event.target.value;
    resetFilterRows(query);
  }
  if (key) {
    state.eoq[key] = event.target.valueAsNumber;
    if (key==='D') state.eoqProduct = null;
    if (key==='days'&&state.eoqProduct) {
      state.eoq.D = state.eoqProduct.daily_demand * state.eoq.days;
      root.querySelector('[data-eoq="D"]').value = Number.isFinite(state.eoq.D)?state.eoq.D:'';
    }
    $('eoq-result').innerHTML = eoqResult();
  }
});

root.addEventListener('change', event => {
  const key = event.target.dataset.filter;
  if (key) {
    state[key].filter = event.target.value;
    resetFilterRows(key);
  }
});

render();
loadData();

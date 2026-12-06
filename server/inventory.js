const MAX_STOCK = 1_000_000_000;
const MAX_QUANTITY = 1_000_000;
const seedSupplier = 'Distribuidor de bebidas (ejemplo)';
const demo = [
  ['CC-355', 'Lata 355 ml', 1200, 1800, 72, 12, 12],
  ['CC-2000', 'PET 2 L', 2800, 3800, 36, 6, 6],
  ['CC-2500', 'PET 2.5 L', 3300, 4500, 8, 4, 4],
  ['CC-3000', 'PET 3 L', 3800, 5200, 24, 3, 6],
  ['CC-600', 'PET 600 ml', 1600, 2200, 18, 8, 8],
  ['CC-RET', 'Retornable 2.5 L', 2500, 3500, 30, 2, 6],
  ['CZ-2000', 'PET 2 L', 2800, 3800, 12, 3, 4],
  ['CZ-600', 'PET 600 ml', 1600, 2200, 0, 4, 6],
];

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function text(value, label, limit, required = true) {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if ((required && !normalized) || normalized.length > limit) {
    throw new InputError(`${label} debe tener ${required ? 'entre 1 y' : 'hasta'} ${limit} caracteres.`);
  }
  return normalized;
}

function number(value, label, min, max, integer = false) {
  if (!['number', 'string'].includes(typeof value) || String(value).trim() === '') {
    throw new InputError(`Captura ${label}.`);
  }
  const result = Number(value);
  if (!Number.isFinite(result) || result < min || result > max || (integer && !Number.isInteger(result))) {
    throw new InputError(`${label} debe ${integer ? 'ser un entero' : 'estar'} entre ${min} y ${max}.`);
  }
  return result;
}

function cents(value, label) {
  const valueInCents = number(value, label, 0, 10_000_000) * 100;
  const rounded = Math.round(valueInCents);
  if (Math.abs(rounded - valueInCents) > 0.0001) {
    throw new InputError(`${label} admite hasta dos decimales.`);
  }
  return rounded;
}

function statement(db, sql, ...params) {
  return db.prepare(sql).bind(...params);
}

function identifier(value, name) {
  return text(value, name, 44);
}

function resultChanges(result) {
  return result.meta.changes;
}

export async function getInventory(db, space) {
  const [categories, suppliers, products, movements, count] = await db.batch([
    statement(db, `SELECT id, name FROM categories WHERE space_id = ? ORDER BY name`, space),
    statement(db, `SELECT id, name, contact FROM suppliers WHERE space_id = ? ORDER BY name`, space),
    statement(db, `SELECT p.id, p.sku, p.name, p.presentation, p.category_id, p.supplier_id,
      p.unit_cost_cents, p.sale_price_cents, p.stock, p.daily_demand, p.lead_days, p.safety_stock,
      p.active, p.created_at, c.name AS category_name, s.name AS supplier_name
      FROM products p JOIN categories c ON c.id = p.category_id AND c.space_id = p.space_id
      JOIN suppliers s ON s.id = p.supplier_id AND s.space_id = p.space_id
      WHERE p.space_id = ? ORDER BY p.name, p.presentation, p.sku`, space),
    statement(db, `SELECT m.id, m.product_id, m.type, m.delta, m.note, m.created_at,
      p.sku, p.name AS product_name, p.presentation
      FROM movements m JOIN products p ON p.id = m.product_id AND p.space_id = m.space_id
      WHERE m.space_id = ? ORDER BY m.created_at DESC, m.rowid DESC LIMIT 300`, space),
    statement(db, 'SELECT count(*) AS total FROM movements WHERE space_id = ?', space),
  ]);
  return {
    categories: categories.results, suppliers: suppliers.results, products: products.results,
    movements: movements.results, movementCount: count.results[0].total,
  };
}

async function saveCatalog(db, space, input) {
  const name = text(input.name, 'Nombre', 100);
  const id = input.id ? identifier(input.id, 'Registro') : null;
  let query;
  if (input.kind === 'category') {
    query = id
      ? statement(db, 'UPDATE categories SET name = ? WHERE id = ? AND space_id = ?', name, id, space)
      : statement(db, 'INSERT INTO categories(id, space_id, name) VALUES (?, ?, ?)', crypto.randomUUID(), space, name);
  } else if (input.kind === 'supplier') {
    const contact = text(input.contact, 'Contacto', 150, false);
    query = id
      ? statement(db, 'UPDATE suppliers SET name = ?, contact = ? WHERE id = ? AND space_id = ?', name, contact, id, space)
      : statement(db, 'INSERT INTO suppliers(id, space_id, name, contact) VALUES (?, ?, ?, ?)', crypto.randomUUID(), space, name, contact);
  } else {
    throw new InputError('Selecciona un catálogo válido.');
  }
  if (!resultChanges(await query.run())) throw new InputError('El registro ya no está disponible.', 404);
  return 'Registro guardado.';
}

async function saveProduct(db, space, input) {
  const fields = [
    text(input.sku, 'Código', 40).toUpperCase(),
    text(input.name, 'Nombre', 100),
    text(input.presentation, 'Presentación', 60),
    identifier(input.category_id, 'Categoría'),
    identifier(input.supplier_id, 'Proveedor'),
    cents(input.unit_cost, 'Costo unitario'),
    cents(input.sale_price, 'Precio de venta'),
    number(input.daily_demand, 'Demanda diaria', 0, 100_000),
    number(input.lead_days, 'Plazo', 0, 365, true),
    number(input.safety_stock, 'Reserva', 0, MAX_QUANTITY, true),
  ];
  if (input.id) {
    const result = await statement(db, `UPDATE products
      SET sku = ?, name = ?, presentation = ?, category_id = ?, supplier_id = ?,
        unit_cost_cents = ?, sale_price_cents = ?, daily_demand = ?, lead_days = ?, safety_stock = ?
      WHERE id = ? AND space_id = ? AND active = 1`, ...fields, identifier(input.id, 'Producto'), space).run();
    if (!resultChanges(result)) throw new InputError('El producto activo ya no está disponible.', 404);
    return 'Producto actualizado.';
  }
  const id = crypto.randomUUID();
  const stock = number(input.stock, 'Existencia inicial', 0, MAX_QUANTITY, true);
  const time = new Date().toISOString();
  const writes = [statement(db, `INSERT INTO products
    (id, space_id, sku, name, presentation, category_id, supplier_id, unit_cost_cents,
    sale_price_cents, daily_demand, lead_days, safety_stock, stock, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, space, ...fields, stock, time)];
  if (stock) {
    writes.push(statement(db, `INSERT INTO movements(id, space_id, product_id, type, delta, note, created_at)
      VALUES (?, ?, ?, 'opening', ?, ?, ?)`, crypto.randomUUID(), space, id, stock, 'Existencia inicial', time));
  }
  await db.batch(writes);
  return 'Producto agregado al inventario.';
}

async function archive(db, space, input) {
  const id = identifier(input.id, 'Producto');
  const result = await statement(db,
    'UPDATE products SET active = 0 WHERE space_id = ? AND id = ? AND active = 1 AND stock = 0', space, id).run();
  if (!resultChanges(result)) throw new InputError('Solo se puede archivar un producto activo con existencia cero.', 409);
  return 'Producto archivado. Su historial se conserva.';
}

async function addMovement(db, space, input) {
  if (!['in', 'out', 'adjustment'].includes(input.type)) throw new InputError('Selecciona un tipo de movimiento.');
  const type = input.type;
  const product = identifier(input.product_id, 'Producto');
  const adjustment = type === 'adjustment';
  const note = text(input.note, 'Motivo', 250, adjustment);
  const quantity = number(input.quantity, adjustment ? 'Existencia contada' : 'Cantidad', adjustment ? 0 : 1, MAX_QUANTITY, true);
  const deltaQuery = type === 'in' ? '?' : type === 'out' ? '-?' : '? - stock';
  const id = crypto.randomUUID();
  const time = new Date().toISOString();
  // D1 ejecuta las dos instrucciones en un lote atómico. La diferencia se calcula con el stock vigente.
  const [insert] = await db.batch([
    statement(db, `INSERT INTO movements(id, space_id, product_id, type, delta, note, created_at)
      SELECT ?, space_id, id, ?, delta, ?, ? FROM (
        SELECT id, space_id, stock, ${deltaQuery} AS delta
        FROM products WHERE space_id = ? AND id = ? AND active = 1
      ) WHERE delta != 0 AND stock + delta BETWEEN 0 AND ?`,
      id, type, note, time, quantity, space, product, MAX_STOCK),
    statement(db, `UPDATE products
      SET stock = stock + (SELECT delta FROM movements WHERE id = ? AND space_id = ?)
      WHERE id = ? AND space_id = ?
      AND EXISTS (SELECT 1 FROM movements WHERE id = ? AND space_id = ?)`, id, space, product, space, id, space),
  ]);
  if (resultChanges(insert)) return 'Movimiento registrado.';
  const row = await statement(db, 'SELECT stock FROM products WHERE space_id = ? AND id = ? AND active = 1', space, product).first();
  if (!row) throw new InputError('El producto activo ya no está disponible.', 404);
  if (adjustment) throw new InputError('El conteo coincide con la existencia. No hay cambio por guardar.', 409);
  if (type === 'out') throw new InputError('La salida supera la existencia disponible.', 409);
  throw new InputError('La entrada supera el máximo de existencia permitido.', 409);
}

async function seed(db, space) {
  const claim = crypto.randomUUID();
  const time = new Date().toISOString();
  const original = 'Sabor original';
  const sugarFree = 'Sin azúcar';
  const claimCheck = 'EXISTS (SELECT 1 FROM inventory_spaces WHERE id = ? AND seed_claim = ?)';
  const writes = [statement(db, `UPDATE inventory_spaces SET seed_claim = ?
    WHERE id = ? AND seed_claim IS NULL AND NOT EXISTS (SELECT 1 FROM products WHERE space_id = ?)`,
    claim, space, space)];
  for (const name of [original, sugarFree]) {
    writes.push(statement(db, `INSERT INTO categories(id, space_id, name)
      SELECT ?, ?, ? WHERE ${claimCheck} ON CONFLICT(space_id, name) DO NOTHING`,
      crypto.randomUUID(), space, name, space, claim));
  }
  writes.push(statement(db, `INSERT INTO suppliers(id, space_id, name, contact)
    SELECT ?, ?, ?, 'Contacto de demostración' WHERE ${claimCheck} ON CONFLICT(space_id, name) DO NOTHING`,
    crypto.randomUUID(), space, seedSupplier, space, claim));
  for (const [sku, format, cost, price, stock, demand, reserve] of demo) {
    const id = crypto.randomUUID();
    const zero = sku.startsWith('CZ-');
    writes.push(statement(db, `INSERT INTO products
      (id, space_id, sku, name, presentation, category_id, supplier_id, unit_cost_cents, sale_price_cents,
        stock, daily_demand, lead_days, safety_stock, created_at)
      SELECT ?, ?, ?, ?, ?, c.id, s.id, ?, ?, ?, ?, 2, ?, ?
      FROM categories c JOIN suppliers s ON s.space_id = c.space_id
      WHERE c.space_id = ? AND c.name = ? AND s.name = ? AND ${claimCheck}`,
      id, space, sku, zero ? 'Coca-Cola Sin Azúcar' : 'Coca-Cola Original', format,
      cost, price, stock, demand, reserve, time, space, zero ? sugarFree : original, seedSupplier, space, claim));
    if (stock) {
      writes.push(statement(db, `INSERT INTO movements(id, space_id, product_id, type, delta, note, created_at)
        SELECT ?, ?, ?, 'opening', ?, 'Existencia inicial de ejemplo', ? WHERE ${claimCheck}`,
        crypto.randomUUID(), space, id, stock, time, space, claim));
    }
  }
  const [claimed] = await db.batch(writes);
  if (!resultChanges(claimed)) throw new InputError('El catálogo ya contiene productos o ya se cargó el ejemplo.', 409);
  return 'Se cargaron 8 presentaciones de ejemplo.';
}

const operations = new Map([
  ['catalog', saveCatalog], ['product', saveProduct], ['archive', archive],
  ['movement', addMovement], ['seed', seed],
]);

export async function mutateInventory(db, space, data) {
  const operation = data && typeof data === 'object' && operations.get(data.action);
  if (!operation) throw new InputError('Operación no reconocida.');
  await statement(db, 'INSERT INTO inventory_spaces(id) VALUES (?) ON CONFLICT(id) DO NOTHING', space).run();
  try {
    return await operation(db, space, data);
  } catch (error) {
    if (/UNIQUE constraint failed/i.test(error.message)) {
      throw new InputError('Ya existe un registro con ese código o nombre.', 409);
    }
    if (/FOREIGN KEY constraint failed/i.test(error.message)) {
      throw new InputError('Selecciona una categoría y un proveedor disponibles.');
    }
    throw error;
  }
}

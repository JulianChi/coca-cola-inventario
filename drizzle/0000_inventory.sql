CREATE TABLE inventory_spaces (
  id TEXT PRIMARY KEY NOT NULL,
  seed_claim TEXT
);
--> statement-breakpoint
CREATE TABLE categories (
  id TEXT PRIMARY KEY NOT NULL,
  space_id TEXT NOT NULL REFERENCES inventory_spaces(id),
  name TEXT NOT NULL COLLATE NOCASE,
  UNIQUE (space_id, name),
  UNIQUE (space_id, id)
);
--> statement-breakpoint
CREATE TABLE suppliers (
  id TEXT PRIMARY KEY NOT NULL,
  space_id TEXT NOT NULL REFERENCES inventory_spaces(id),
  name TEXT NOT NULL COLLATE NOCASE,
  contact TEXT NOT NULL DEFAULT '',
  UNIQUE (space_id, name),
  UNIQUE (space_id, id)
);
--> statement-breakpoint
CREATE TABLE products (
  id TEXT PRIMARY KEY NOT NULL,
  space_id TEXT NOT NULL REFERENCES inventory_spaces(id),
  sku TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  presentation TEXT NOT NULL,
  category_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  unit_cost_cents INTEGER NOT NULL CHECK (unit_cost_cents >= 0),
  sale_price_cents INTEGER NOT NULL CHECK (sale_price_cents >= 0),
  stock INTEGER NOT NULL CHECK (stock BETWEEN 0 AND 1000000000),
  daily_demand REAL NOT NULL CHECK (daily_demand >= 0),
  lead_days INTEGER NOT NULL CHECK (lead_days BETWEEN 0 AND 365),
  safety_stock INTEGER NOT NULL CHECK (safety_stock >= 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  UNIQUE (space_id, sku),
  UNIQUE (space_id, id),
  FOREIGN KEY (space_id, category_id) REFERENCES categories(space_id, id),
  FOREIGN KEY (space_id, supplier_id) REFERENCES suppliers(space_id, id)
);
--> statement-breakpoint
CREATE TABLE movements (
  id TEXT PRIMARY KEY NOT NULL,
  space_id TEXT NOT NULL REFERENCES inventory_spaces(id),
  product_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('opening', 'in', 'out', 'adjustment')),
  delta INTEGER NOT NULL CHECK (delta != 0),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  CHECK ((type IN ('opening', 'in') AND delta > 0) OR (type = 'out' AND delta < 0) OR type = 'adjustment'),
  FOREIGN KEY (space_id, product_id) REFERENCES products(space_id, id)
);
--> statement-breakpoint
CREATE INDEX movements_scope_recent ON movements(space_id, created_at DESC);

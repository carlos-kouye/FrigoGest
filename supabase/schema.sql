-- ============================================================================
-- FrigoGest — Schéma complet PostgreSQL pour Supabase
-- Comment l'utiliser :
--   1. Connectez-vous sur https://supabase.com -> Votre Projet
--   2. Ouvrez "SQL Editor" dans le menu de gauche -> "+ New query"
--   3. Copiez tout ce fichier, collez-le et cliquez sur "Run"
--   4. Vos tables apparaîtront aussitôt dans "Table Editor" (comme phpMyAdmin)
-- ============================================================================

CREATE TABLE IF NOT EXISTS organizations (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'decouverte' CHECK (plan IN ('decouverte', 'croissance', 'entreprise')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'annual')),
  plan_expires_at TEXT NOT NULL DEFAULT '',
  onboarding_completed INTEGER NOT NULL DEFAULT 0,
  business_type TEXT NOT NULL DEFAULT 'Poissonnerie & produits congelés',
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS stores (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL DEFAULT 1 REFERENCES organizations(id),
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  address TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'FCFA',
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL DEFAULT 1,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'cashier', 'warehouse')),
  permissions TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  name TEXT NOT NULL,
  parent_id INTEGER,
  description TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS units (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  conversion_to_kg DOUBLE PRECISION,
  is_custom INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  name TEXT NOT NULL,
  sku TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id),
  description TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  variety TEXT DEFAULT '',
  base_unit TEXT NOT NULL DEFAULT 'kg',
  default_packaging TEXT NOT NULL DEFAULT 'Carton',
  kg_per_carton DOUBLE PRECISION NOT NULL DEFAULT 20,
  purchase_price_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  sale_price_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  sale_price_carton DOUBLE PRECISION NOT NULL DEFAULT 0,
  stock_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  alert_threshold_kg DOUBLE PRECISION NOT NULL DEFAULT 40,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS product_packagings (
  id SERIAL PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  unit_type TEXT NOT NULL,
  weight_kg DOUBLE PRECISION NOT NULL DEFAULT 1,
  sale_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  purchase_price DOUBLE PRECISION NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS suppliers (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  order_number TEXT NOT NULL,
  supplier_id INTEGER,
  supplier_name TEXT NOT NULL DEFAULT '',
  order_date TEXT NOT NULL,
  expected_date TEXT DEFAULT '',
  received_date TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'received', 'cancelled')),
  total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  balance_due DOUBLE PRECISION NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partial', 'credit')),
  notes TEXT DEFAULT '',
  user_id INTEGER,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS supplier_payments (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
  order_id INTEGER,
  payment_date TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Espèces',
  notes TEXT DEFAULT '',
  user_id INTEGER,
  user_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  packaging_label TEXT NOT NULL DEFAULT 'Carton',
  cartons_ordered DOUBLE PRECISION NOT NULL DEFAULT 0,
  kg_per_carton DOUBLE PRECISION NOT NULL DEFAULT 20,
  extra_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  sachets_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_kg_ordered DOUBLE PRECISION NOT NULL DEFAULT 0,
  purchase_price_carton DOUBLE PRECISION NOT NULL DEFAULT 0,
  purchase_cost_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  sale_price_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  sale_price_carton DOUBLE PRECISION NOT NULL DEFAULT 0,
  line_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  qty_kg_received DOUBLE PRECISION NOT NULL DEFAULT 0,
  variance_kg DOUBLE PRECISION NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  movement_date TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id),
  movement_type TEXT NOT NULL CHECK (movement_type IN ('entry', 'exit', 'sale', 'return', 'loss', 'damaged', 'correction', 'inventory')),
  quantity_input DOUBLE PRECISION NOT NULL DEFAULT 0,
  unit_label TEXT NOT NULL DEFAULT 'kg',
  quantity_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  signed_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  unit_cost_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  unit_price_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_revenue DOUBLE PRECISION NOT NULL DEFAULT 0,
  stock_before_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  stock_after_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  physical_stock_kg DOUBLE PRECISION,
  variance_kg DOUBLE PRECISION,
  motif TEXT NOT NULL DEFAULT '',
  reference_id TEXT DEFAULT '',
  user_id INTEGER,
  user_name TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  address TEXT DEFAULT '',
  credit_limit DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
  loyalty_tier TEXT NOT NULL DEFAULT 'Standard',
  notes TEXT DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS sales (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  receipt_number TEXT NOT NULL,
  sale_date TEXT NOT NULL,
  customer_id INTEGER,
  customer_name TEXT NOT NULL DEFAULT 'Client comptoir',
  payment_method TEXT NOT NULL DEFAULT 'Espèces',
  subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  balance_due DOUBLE PRECISION NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partial', 'credit')),
  notes TEXT DEFAULT '',
  user_id INTEGER,
  user_name TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS sale_items (
  id SERIAL PRIMARY KEY,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  quantity_input DOUBLE PRECISION NOT NULL DEFAULT 0,
  unit_label TEXT NOT NULL DEFAULT 'kg',
  quantity_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  unit_price_sold DOUBLE PRECISION NOT NULL DEFAULT 0,
  unit_cost_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  line_total DOUBLE PRECISION NOT NULL DEFAULT 0,
  line_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
  line_profit DOUBLE PRECISION NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS customer_payments (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  sale_id INTEGER,
  payment_date TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  payment_method TEXT NOT NULL DEFAULT 'Espèces',
  notes TEXT DEFAULT '',
  user_id INTEGER,
  user_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS cash_variances (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  variance_date TEXT NOT NULL,
  expected_revenue DOUBLE PRECISION NOT NULL DEFAULT 0,
  collected_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  variance_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  motif TEXT NOT NULL DEFAULT '',
  resolution_status TEXT NOT NULL DEFAULT 'open' CHECK (resolution_status IN ('open', 'resolved', 'justified')),
  correction_notes TEXT DEFAULT '',
  user_id INTEGER,
  user_name TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  name TEXT NOT NULL,
  description TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS expenses (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  expense_date TEXT NOT NULL,
  category_id INTEGER,
  category_name TEXT NOT NULL,
  label TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  comment TEXT DEFAULT '',
  user_id INTEGER,
  user_name TEXT NOT NULL DEFAULT '',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS payment_methods (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1 REFERENCES stores(id),
  name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT NOT NULL,
  store_id INTEGER NOT NULL DEFAULT 1,
  value TEXT NOT NULL,
  PRIMARY KEY (key, store_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL DEFAULT 1,
  user_id INTEGER,
  user_name TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT DEFAULT '',
  details TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id SERIAL PRIMARY KEY,
  full_name TEXT NOT NULL,
  business_name TEXT DEFAULT '',
  email TEXT NOT NULL,
  phone TEXT DEFAULT '',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'replied')),
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS platform_owner (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  email TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT 'Propriétaire FrigoGest',
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')
);

CREATE TABLE IF NOT EXISTS subscription_payments (
  id SERIAL PRIMARY KEY,
  organization_id INTEGER NOT NULL REFERENCES organizations(id),
  plan TEXT NOT NULL CHECK (plan IN ('decouverte', 'croissance', 'entreprise')),
  billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'annual')),
  amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'FCFA',
  payment_channel TEXT NOT NULL DEFAULT 'feexpay',
  provider_reference TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_validation' CHECK (status IN ('pending_validation', 'paid', 'rejected', 'cancelled')),
  notes TEXT DEFAULT '',
  period_start TEXT DEFAULT '',
  period_end TEXT DEFAULT '',
  created_by_name TEXT NOT NULL DEFAULT '',
  validated_by TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS'),
  validated_at TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 0,
  first_attempt_at BIGINT NOT NULL DEFAULT 0,
  locked_until BIGINT NOT NULL DEFAULT 0
);

-- Organisation & Dépôt par défaut
INSERT INTO organizations (id, name, plan, status, onboarding_completed)
VALUES (1, 'Espace Principal FrigoGest', 'decouverte', 'active', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO stores (id, organization_id, name, code, address, phone, currency)
VALUES (1, 1, 'Poissonnerie Centrale FrigoGest', 'CENTRAL-01', '', '', 'FCFA')
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('organizations', 'id'), COALESCE((SELECT MAX(id) FROM organizations), 1), true);
SELECT setval(pg_get_serial_sequence('stores', 'id'), COALESCE((SELECT MAX(id) FROM stores), 1), true);

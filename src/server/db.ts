import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'aquagest.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS organizations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'FCFA',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL DEFAULT 1,
      store_id INTEGER NOT NULL DEFAULT 1,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'cashier', 'warehouse')),
      permissions TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (store_id) REFERENCES stores(id)
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      parent_id INTEGER,
      description TEXT DEFAULT '',
      FOREIGN KEY (store_id) REFERENCES stores(id)
    );

    CREATE TABLE IF NOT EXISTS units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      conversion_to_kg REAL,
      is_custom INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (store_id) REFERENCES stores(id)
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      sku TEXT NOT NULL,
      category_id INTEGER,
      description TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      variety TEXT DEFAULT '',
      base_unit TEXT NOT NULL DEFAULT 'kg',
      default_packaging TEXT NOT NULL DEFAULT 'Carton',
      kg_per_carton REAL NOT NULL DEFAULT 20,
      purchase_price_kg REAL NOT NULL DEFAULT 0,
      sale_price_kg REAL NOT NULL DEFAULT 0,
      sale_price_carton REAL NOT NULL DEFAULT 0,
      stock_kg REAL NOT NULL DEFAULT 0,
      alert_threshold_kg REAL NOT NULL DEFAULT 40,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (store_id) REFERENCES stores(id),
      FOREIGN KEY (category_id) REFERENCES categories(id)
    );

    CREATE TABLE IF NOT EXISTS product_packagings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      unit_type TEXT NOT NULL,
      weight_kg REAL NOT NULL DEFAULT 1,
      sale_price REAL NOT NULL DEFAULT 0,
      purchase_price REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      FOREIGN KEY (store_id) REFERENCES stores(id)
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      order_number TEXT NOT NULL,
      supplier_id INTEGER,
      supplier_name TEXT NOT NULL DEFAULT '',
      order_date TEXT NOT NULL,
      expected_date TEXT DEFAULT '',
      received_date TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'received', 'cancelled')),
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      balance_due REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partial', 'credit')),
      notes TEXT DEFAULT '',
      user_id INTEGER,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (store_id) REFERENCES stores(id)
    );

    CREATE TABLE IF NOT EXISTS supplier_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      supplier_id INTEGER NOT NULL,
      order_id INTEGER,
      payment_date TEXT NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Espèces',
      notes TEXT DEFAULT '',
      user_id INTEGER,
      user_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (store_id) REFERENCES stores(id),
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      packaging_label TEXT NOT NULL DEFAULT 'Carton',
      cartons_ordered REAL NOT NULL DEFAULT 0,
      kg_per_carton REAL NOT NULL DEFAULT 20,
      extra_kg REAL NOT NULL DEFAULT 0,
      sachets_qty REAL NOT NULL DEFAULT 0,
      total_kg_ordered REAL NOT NULL DEFAULT 0,
      purchase_price_carton REAL NOT NULL DEFAULT 0,
      purchase_cost_kg REAL NOT NULL DEFAULT 0,
      sale_price_kg REAL NOT NULL DEFAULT 0,
      sale_price_carton REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      qty_kg_received REAL NOT NULL DEFAULT 0,
      variance_kg REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      movement_date TEXT NOT NULL,
      product_id INTEGER NOT NULL,
      movement_type TEXT NOT NULL CHECK (movement_type IN ('entry', 'exit', 'sale', 'return', 'loss', 'damaged', 'correction', 'inventory')),
      quantity_input REAL NOT NULL DEFAULT 0,
      unit_label TEXT NOT NULL DEFAULT 'kg',
      quantity_kg REAL NOT NULL DEFAULT 0,
      signed_kg REAL NOT NULL DEFAULT 0,
      unit_cost_kg REAL NOT NULL DEFAULT 0,
      unit_price_kg REAL NOT NULL DEFAULT 0,
      total_cost REAL NOT NULL DEFAULT 0,
      total_revenue REAL NOT NULL DEFAULT 0,
      stock_before_kg REAL NOT NULL DEFAULT 0,
      stock_after_kg REAL NOT NULL DEFAULT 0,
      physical_stock_kg REAL,
      variance_kg REAL,
      motif TEXT NOT NULL DEFAULT '',
      reference_id TEXT DEFAULT '',
      user_id INTEGER,
      user_name TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (store_id) REFERENCES stores(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      address TEXT DEFAULT '',
      credit_limit REAL NOT NULL DEFAULT 0,
      discount_percent REAL NOT NULL DEFAULT 0,
      loyalty_tier TEXT NOT NULL DEFAULT 'Standard',
      notes TEXT DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (store_id) REFERENCES stores(id)
    );

    CREATE TABLE IF NOT EXISTS sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      receipt_number TEXT NOT NULL,
      sale_date TEXT NOT NULL,
      customer_id INTEGER,
      customer_name TEXT NOT NULL DEFAULT 'Client comptoir',
      payment_method TEXT NOT NULL DEFAULT 'Espèces',
      subtotal REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      balance_due REAL NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'paid' CHECK (payment_status IN ('paid', 'partial', 'credit')),
      notes TEXT DEFAULT '',
      user_id INTEGER,
      user_name TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (store_id) REFERENCES stores(id)
    );

    CREATE TABLE IF NOT EXISTS sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      quantity_input REAL NOT NULL DEFAULT 0,
      unit_label TEXT NOT NULL DEFAULT 'kg',
      quantity_kg REAL NOT NULL DEFAULT 0,
      unit_price_sold REAL NOT NULL DEFAULT 0,
      unit_cost_kg REAL NOT NULL DEFAULT 0,
      line_total REAL NOT NULL DEFAULT 0,
      line_cost REAL NOT NULL DEFAULT 0,
      line_profit REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS customer_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      customer_id INTEGER NOT NULL,
      sale_id INTEGER,
      payment_date TEXT NOT NULL,
      amount REAL NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Espèces',
      notes TEXT DEFAULT '',
      user_id INTEGER,
      user_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (store_id) REFERENCES stores(id),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );

    CREATE TABLE IF NOT EXISTS cash_variances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      variance_date TEXT NOT NULL,
      expected_revenue REAL NOT NULL DEFAULT 0,
      collected_amount REAL NOT NULL DEFAULT 0,
      variance_amount REAL NOT NULL DEFAULT 0,
      motif TEXT NOT NULL DEFAULT '',
      resolution_status TEXT NOT NULL DEFAULT 'open' CHECK (resolution_status IN ('open', 'resolved', 'justified')),
      correction_notes TEXT DEFAULT '',
      user_id INTEGER,
      user_name TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (store_id) REFERENCES stores(id)
    );

    CREATE TABLE IF NOT EXISTS expense_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      FOREIGN KEY (store_id) REFERENCES stores(id)
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      expense_date TEXT NOT NULL,
      category_id INTEGER,
      category_name TEXT NOT NULL,
      label TEXT NOT NULL,
      amount REAL NOT NULL DEFAULT 0,
      comment TEXT DEFAULT '',
      user_id INTEGER,
      user_name TEXT NOT NULL DEFAULT '',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (store_id) REFERENCES stores(id)
    );

    CREATE TABLE IF NOT EXISTS payment_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (store_id) REFERENCES stores(id)
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT NOT NULL,
      store_id INTEGER NOT NULL DEFAULT 1,
      value TEXT NOT NULL,
      PRIMARY KEY (key, store_id)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store_id INTEGER NOT NULL DEFAULT 1,
      user_id INTEGER,
      user_name TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      business_name TEXT DEFAULT '',
      email TEXT NOT NULL,
      phone TEXT DEFAULT '',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'replied')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS platform_owner (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      email TEXT NOT NULL,
      full_name TEXT NOT NULL DEFAULT 'Propriétaire FrigoGest',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subscription_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id INTEGER NOT NULL,
      plan TEXT NOT NULL CHECK (plan IN ('decouverte', 'croissance', 'entreprise')),
      billing_cycle TEXT NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'annual')),
      amount REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'FCFA',
      payment_channel TEXT NOT NULL DEFAULT 'mtn_momo',
      provider_reference TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending_validation' CHECK (status IN ('pending_validation', 'paid', 'rejected', 'cancelled')),
      notes TEXT DEFAULT '',
      period_start TEXT DEFAULT '',
      period_end TEXT DEFAULT '',
      created_by_name TEXT NOT NULL DEFAULT '',
      validated_by TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      validated_at TEXT DEFAULT '',
      FOREIGN KEY (organization_id) REFERENCES organizations(id)
    );
  `);

  // Safe migration for existing databases
  const orgCols = db.prepare('PRAGMA table_info(organizations)').all() as { name: string }[];
  if (!orgCols.some((c) => c.name === 'plan')) {
    db.exec("ALTER TABLE organizations ADD COLUMN plan TEXT NOT NULL DEFAULT 'decouverte';");
  }
  if (!orgCols.some((c) => c.name === 'status')) {
    db.exec("ALTER TABLE organizations ADD COLUMN status TEXT NOT NULL DEFAULT 'active';");
  }
  if (!orgCols.some((c) => c.name === 'billing_cycle')) {
    db.exec("ALTER TABLE organizations ADD COLUMN billing_cycle TEXT NOT NULL DEFAULT 'monthly';");
  }
  if (!orgCols.some((c) => c.name === 'plan_expires_at')) {
    db.exec("ALTER TABLE organizations ADD COLUMN plan_expires_at TEXT NOT NULL DEFAULT '';");
  }
  if (!orgCols.some((c) => c.name === 'onboarding_completed')) {
    db.exec('ALTER TABLE organizations ADD COLUMN onboarding_completed INTEGER NOT NULL DEFAULT 0;');
  }
  if (!orgCols.some((c) => c.name === 'business_type')) {
    db.exec("ALTER TABLE organizations ADD COLUMN business_type TEXT NOT NULL DEFAULT 'Poissonnerie & produits congelés';");
  }
  const msgCols = db.prepare('PRAGMA table_info(contact_messages)').all() as { name: string }[];
  if (!msgCols.some((c) => c.name === 'status')) {
    db.exec("ALTER TABLE contact_messages ADD COLUMN status TEXT NOT NULL DEFAULT 'new';");
  }
  const storeCols = db.prepare('PRAGMA table_info(stores)').all() as { name: string }[];
  if (!storeCols.some((c) => c.name === 'organization_id')) {
    db.exec('ALTER TABLE stores ADD COLUMN organization_id INTEGER NOT NULL DEFAULT 1;');
  }
  const userCols = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
  if (!userCols.some((c) => c.name === 'organization_id')) {
    db.exec('ALTER TABLE users ADD COLUMN organization_id INTEGER NOT NULL DEFAULT 1;');
  }
  const custCols = db.prepare('PRAGMA table_info(customers)').all() as { name: string }[];
  if (!custCols.some((c) => c.name === 'discount_percent')) {
    db.exec('ALTER TABLE customers ADD COLUMN discount_percent REAL NOT NULL DEFAULT 0;');
  }
  if (!custCols.some((c) => c.name === 'loyalty_tier')) {
    db.exec("ALTER TABLE customers ADD COLUMN loyalty_tier TEXT NOT NULL DEFAULT 'Standard';");
  }
  const orderCols = db.prepare('PRAGMA table_info(orders)').all() as { name: string }[];
  if (!orderCols.some((c) => c.name === 'paid_amount')) {
    db.exec('ALTER TABLE orders ADD COLUMN paid_amount REAL NOT NULL DEFAULT 0;');
    db.exec('UPDATE orders SET paid_amount = total_amount;');
  }
  if (!orderCols.some((c) => c.name === 'balance_due')) {
    db.exec('ALTER TABLE orders ADD COLUMN balance_due REAL NOT NULL DEFAULT 0;');
  }
  if (!orderCols.some((c) => c.name === 'payment_status')) {
    db.exec("ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'paid';");
  }

  // Ensure default organization and store exist
  const orgCount = db.prepare('SELECT COUNT(*) as c FROM organizations').get() as { c: number };
  if (orgCount.c === 0) {
    db.prepare(
      "INSERT INTO organizations (id, name, plan, status, onboarding_completed) VALUES (1, 'Espace Principal FrigoGest', 'decouverte', 'active', 1)"
    ).run();
  }
  const storeCount = db.prepare('SELECT COUNT(*) as c FROM stores').get() as { c: number };
  if (storeCount.c === 0) {
    db.prepare(`
      INSERT INTO stores (id, organization_id, name, code, address, phone, currency)
      VALUES (1, 1, 'Poissonnerie Centrale FrigoGest', 'CENTRAL-01', '', '', 'FCFA')
    `).run();
    ensureStoreDefaults(1);
  }
}

export function ensureStoreDefaults(storeId: number): void {
  const catCount = db.prepare('SELECT COUNT(*) as c FROM categories WHERE store_id = ?').get(storeId) as { c: number };
  if (catCount.c === 0) {
    const insertCat = db.prepare('INSERT INTO categories (store_id, name, description) VALUES (?, ?, ?)');
    insertCat.run(storeId, 'Poissons pélagiques congelés', 'Chinchards, sardinelles, maquereaux');
    insertCat.run(storeId, 'Poissons nobles & filets', 'Tilapia, saumon, dorade, bar');
    insertCat.run(storeId, 'Poissons côtiers & spécialités', 'Guessou, MTN, CPR, AD, Pointe');
    insertCat.run(storeId, 'Viandes & charcuteries congelées', 'Saucisses, volailles et découpes');
  }

  const unitCount = db.prepare('SELECT COUNT(*) as c FROM units WHERE store_id = ?').get(storeId) as { c: number };
  if (unitCount.c === 0) {
    const insertUnit = db.prepare('INSERT INTO units (store_id, name, symbol, conversion_to_kg, is_custom) VALUES (?, ?, ?, ?, ?)');
    insertUnit.run(storeId, 'Kilogramme', 'kg', 1, 0);
    insertUnit.run(storeId, 'Carton', 'ctn', 20, 0);
    insertUnit.run(storeId, 'Paquet', 'pqt', 5, 0);
    insertUnit.run(storeId, 'Sachet', 'sach', 1, 0);
    insertUnit.run(storeId, 'Pièce', 'pce', null, 0);
  }

  const expCatCount = db.prepare('SELECT COUNT(*) as c FROM expense_categories WHERE store_id = ?').get(storeId) as { c: number };
  if (expCatCount.c === 0) {
    const insertExpCat = db.prepare('INSERT INTO expense_categories (store_id, name, description) VALUES (?, ?, ?)');
    insertExpCat.run(storeId, 'Traitement des agents', 'Rémunérations, primes et traitements journaliers du personnel');
    insertExpCat.run(storeId, 'Sachets', 'Emballages, sachets plastiques et consommables de vente');
    insertExpCat.run(storeId, 'Transport', 'Frais de livraison, carburant et manutention');
    insertExpCat.run(storeId, 'Autres dépenses', 'Glace, électricité chambre froide et frais divers');
  }

  const pmCount = db.prepare('SELECT COUNT(*) as c FROM payment_methods WHERE store_id = ?').get(storeId) as { c: number };
  if (pmCount.c === 0) {
    const insertPm = db.prepare('INSERT INTO payment_methods (store_id, name) VALUES (?, ?)');
    insertPm.run(storeId, 'Espèces');
    insertPm.run(storeId, 'Mobile Money');
    insertPm.run(storeId, 'Virement bancaire');
    insertPm.run(storeId, 'Carte bancaire');
  }

  const settingsCount = db.prepare('SELECT COUNT(*) as c FROM app_settings WHERE store_id = ?').get(storeId) as { c: number };
  if (settingsCount.c === 0) {
    const insertSet = db.prepare('INSERT INTO app_settings (key, store_id, value) VALUES (?, ?, ?)');
    insertSet.run('variance_sign_convention', storeId, 'physical_minus_theoretical');
    insertSet.run('valuation_method', storeId, 'weighted_avg');
    insertSet.run('currency', storeId, 'FCFA');
    insertSet.run('tax_rate', storeId, '0');
  }
}

export function seedDemoDataset(storeId: number, adminUserId: number, adminName: string): void {
  const existingProducts = db.prepare('SELECT COUNT(*) as c FROM products WHERE store_id = ?').get(storeId) as { c: number };
  if (existingProducts.c > 0) return;

  ensureStoreDefaults(storeId);

  const cats = db.prepare('SELECT id, name FROM categories WHERE store_id = ?').all(storeId) as { id: number; name: string }[];
  const catMap = new Map(cats.map(c => [c.name, c.id]));
  const catPelagic = catMap.get('Poissons pélagiques congelés') ?? cats[0]?.id ?? null;
  const catNoble = catMap.get('Poissons nobles & filets') ?? cats[0]?.id ?? null;
  const catCoastal = catMap.get('Poissons côtiers & spécialités') ?? cats[0]?.id ?? null;
  const catMeat = catMap.get('Viandes & charcuteries congelées') ?? cats[0]?.id ?? null;

  const insertProd = db.prepare(`
    INSERT INTO products (
      store_id, name, sku, category_id, description, image_url, variety, base_unit,
      default_packaging, kg_per_carton, purchase_price_kg, sale_price_kg, sale_price_carton,
      stock_kg, alert_threshold_kg, status, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'kg', ?, ?, ?, ?, ?, ?, ?, 'active', 1)
  `);

  const insertPkg = db.prepare(`
    INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const demoProducts = [
    {
      name: 'Chinchard 14+ (CCH 14+)', sku: 'CCH-14', cat: catPelagic,
      desc: 'Chinchard calibre 14+ congelé en carton de 20 kg.',
      img: '/src/assets/images/fish_chinchard_product_1795555573479.jpg',
      variety: 'Calibre 14+', pkg: 'Carton 20 kg', kgCtn: 20, buyKg: 1150, sellKg: 1450, sellCtn: 28000, stock: 340, alert: 80
    },
    {
      name: 'Chinchard 16+ (CCH 16+)', sku: 'CCH-16', cat: catPelagic,
      desc: 'Chinchard calibre 16+ congelé, forte rotation.',
      img: '/src/assets/images/fish_chinchard_product_1795555573479.jpg',
      variety: 'Calibre 16+', pkg: 'Carton 20 kg', kgCtn: 20, buyKg: 1220, sellKg: 1550, sellCtn: 30000, stock: 260, alert: 80
    },
    {
      name: 'Chinchard 20+ (CCH 20+)', sku: 'CCH-20', cat: catPelagic,
      desc: 'Chinchard calibre 20+ sélectionné pour vente au détail et gros.',
      img: '/src/assets/images/fish_chinchard_product_1795555573479.jpg',
      variety: 'Calibre 20+', pkg: 'Carton 20 kg', kgCtn: 20, buyKg: 1320, sellKg: 1700, sellCtn: 33000, stock: 185, alert: 60
    },
    {
      name: 'Chinchard 25+ (CCH 25+)', sku: 'CCH-25', cat: catPelagic,
      desc: 'Gros chinchard calibre 25+, carton de 30 kg.',
      img: '/src/assets/images/fish_chinchard_product_1795555573479.jpg',
      variety: 'Calibre 25+', pkg: 'Carton 30 kg', kgCtn: 30, buyKg: 1400, sellKg: 1800, sellCtn: 52500, stock: 90, alert: 60
    },
    {
      name: 'Guessou', sku: 'GUE-01', cat: catCoastal,
      desc: 'Poisson Guessou congelé, conditionnement 20 kg.',
      img: '/src/assets/images/fish_sardinelle_product_1795555574367.jpg',
      variety: 'Standard', pkg: 'Carton 20 kg', kgCtn: 20, buyKg: 1650, sellKg: 2100, sellCtn: 41000, stock: 120, alert: 40
    },
    {
      name: 'Sardinelle', sku: 'SAR-01', cat: catPelagic,
      desc: 'Sardinelle argentée congelée, carton de 20 kg.',
      img: '/src/assets/images/fish_sardinelle_product_1795555574367.jpg',
      variety: 'Entière', pkg: 'Carton 20 kg', kgCtn: 20, buyKg: 850, sellKg: 1150, sellCtn: 22000, stock: 42, alert: 60
    },
    {
      name: 'MTN', sku: 'MTN-01', cat: catCoastal,
      desc: 'Poisson référence MTN, suivi par carton et au kilo.',
      img: '/src/assets/images/fish_chinchard_product_1795555573479.jpg',
      variety: 'Standard', pkg: 'Carton 20 kg', kgCtn: 20, buyKg: 1500, sellKg: 1900, sellCtn: 37000, stock: 140, alert: 40
    },
    {
      name: 'CPR', sku: 'CPR-01', cat: catCoastal,
      desc: 'Carpe / CPR congelée, carton 20 kg.',
      img: '/src/assets/images/fish_tilapia_product_1795555573369.jpg',
      variety: 'Standard', pkg: 'Carton 20 kg', kgCtn: 20, buyKg: 1750, sellKg: 2200, sellCtn: 43000, stock: 95, alert: 40
    },
    {
      name: 'AD', sku: 'AD-01', cat: catCoastal,
      desc: 'Poisson référence AD, vente en gros et détail.',
      img: '/src/assets/images/fish_sardinelle_product_1795555574367.jpg',
      variety: 'Standard', pkg: 'Carton 20 kg', kgCtn: 20, buyKg: 1450, sellKg: 1850, sellCtn: 36000, stock: 64, alert: 40
    },
    {
      name: 'Pointe', sku: 'PNT-01', cat: catCoastal,
      desc: 'Poisson Pointe congelé, carton de 25 kg.',
      img: '/src/assets/images/fish_chinchard_product_1795555573479.jpg',
      variety: 'Standard', pkg: 'Carton 25 kg', kgCtn: 25, buyKg: 1300, sellKg: 1650, sellCtn: 40000, stock: 0, alert: 50
    },
    {
      name: 'Saucisse congelée', sku: 'SAU-01', cat: catMeat,
      desc: 'Saucisse surgelée vendue au carton de 10 kg, au paquet de 1 kg ou au sachet.',
      img: '',
      variety: 'Volaille / Mixte', pkg: 'Carton 10 kg', kgCtn: 10, buyKg: 1900, sellKg: 2400, sellCtn: 23500, stock: 75, alert: 30
    },
    {
      name: 'Tilapia', sku: 'TIL-01', cat: catNoble,
      desc: 'Tilapia entier calibré congelé, carton de 10 kg.',
      img: '/src/assets/images/fish_tilapia_product_1795555573369.jpg',
      variety: 'Entier 400-600g', pkg: 'Carton 10 kg', kgCtn: 10, buyKg: 2100, sellKg: 2650, sellCtn: 26000, stock: 130, alert: 40
    },
    {
      name: 'Saloumon', sku: 'SAL-01', cat: catNoble,
      desc: 'Saumon / Saloumon en darnes et filets surgelés, carton de 10 kg.',
      img: '/src/assets/images/fish_saumon_product_1795555573859.jpg',
      variety: 'Darnes & Filets', pkg: 'Carton 10 kg', kgCtn: 10, buyKg: 4800, sellKg: 6000, sellCtn: 59000, stock: 48, alert: 20
    }
  ];

  const productIds: Record<string, number> = {};
  for (const p of demoProducts) {
    const res = insertProd.run(
      storeId, p.name, p.sku, p.cat, p.desc, p.img, p.variety, p.pkg,
      p.kgCtn, p.buyKg, p.sellKg, p.sellCtn, p.stock, p.alert
    );
    const pid = Number(res.lastInsertRowid);
    productIds[p.sku] = pid;
    insertPkg.run(pid, 'Kilogramme', 'kg', 1, p.sellKg, p.buyKg);
    insertPkg.run(pid, p.pkg, 'Carton', p.kgCtn, p.sellCtn, p.buyKg * p.kgCtn);
    if (p.sku === 'SAU-01') {
      insertPkg.run(pid, 'Sachet 500g', 'Sachet', 0.5, 1250, 950);
    } else {
      insertPkg.run(pid, 'Paquet 5 kg', 'Paquet', 5, p.sellKg * 5, p.buyKg * 5);
    }
  }

  // Suppliers
  const sup1 = Number(db.prepare('INSERT INTO suppliers (store_id, name, phone, email, notes) VALUES (?, ?, ?, ?, ?)').run(
    storeId, 'Atlantique Froid Import', '+229 01 90 11 22', 'commandes@atlantiquefroid.example', 'Fournisseur principal pélagiques'
  ).lastInsertRowid);
  const sup2 = Number(db.prepare('INSERT INTO suppliers (store_id, name, phone, email, notes) VALUES (?, ?, ?, ?, ?)').run(
    storeId, 'Océan Distribution SA', '+229 01 95 44 88', 'logistique@oceandistrib.example', 'Tilapia, saumon et charcuterie'
  ).lastInsertRowid);

  // Customers (new improvement module)
  const cust1 = Number(db.prepare('INSERT INTO customers (store_id, name, phone, email, address, credit_limit, notes, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, 1)').run(
    storeId, 'Restaurant Le Rivage', '+229 01 97 33 10', 'achats@lerivage.example', 'Boulevard de la Marina', 250000, 'Client régulier paiement à 7 jours'
  ).lastInsertRowid);
  const cust2 = Number(db.prepare('INSERT INTO customers (store_id, name, phone, email, address, credit_limit, notes, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, 1)').run(
    storeId, 'Maquis Chez Mama Rose', '+229 01 66 45 12', '', 'Marché Dantokpa', 100000, 'Achats en cartons CCH 16+ et Tilapia'
  ).lastInsertRowid);

  const daysAgo = (n: number): string => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d.toISOString().slice(0, 10);
  };

  // Seed sample historical movements
  const insertMove = db.prepare(`
    INSERT INTO stock_movements (
      store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
      quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
      stock_before_kg, stock_after_kg, physical_stock_kg, variance_kg, motif, reference_id,
      user_id, user_name, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  insertMove.run(storeId, daysAgo(12), productIds['CCH-14'], 'entry', 20, 'Carton', 400, 400, 1150, 1450, 460000, 0, 100, 500, null, null, 'Réception fournisseur exemple', 'CMD-EX-101', adminUserId, adminName);
  insertMove.run(storeId, daysAgo(9), productIds['CCH-14'], 'inventory', 340, 'kg', 340, 0, 1150, 1450, 0, 0, 342, 340, 340, -2, 'Inventaire physique exemple', 'INV-EX-01', adminUserId, adminName);
  insertMove.run(storeId, daysAgo(6), productIds['CCH-16'], 'entry', 15, 'Carton', 300, 300, 1220, 1550, 366000, 0, 60, 360, null, null, 'Approvisionnement exemple', 'CMD-EX-110', adminUserId, adminName);
  insertMove.run(storeId, daysAgo(4), productIds['SAR-01'], 'loss', 8, 'kg', 8, -8, 850, 1150, 6800, 0, 50, 42, null, null, 'Décongélation partielle bac B', 'PERTE-EX', adminUserId, adminName);

  // Sample Orders
  const ord1 = Number(db.prepare(`
    INSERT INTO orders (store_id, order_number, supplier_id, supplier_name, order_date, expected_date, received_date, status, total_amount, notes, user_id, is_demo)
    VALUES (?, ?, ?, 'Atlantique Froid Import', ?, ?, ?, 'received', 826000, 'Arrivage exemple conforme', ?, 1)
  `).run(storeId, `CMD-${storeId}-101`, sup1, daysAgo(7), daysAgo(6), daysAgo(6), adminUserId).lastInsertRowid);
  db.prepare(`
    INSERT INTO order_items (order_id, product_id, product_name, packaging_label, cartons_ordered, kg_per_carton, extra_kg, sachets_qty, total_kg_ordered, purchase_price_carton, purchase_cost_kg, sale_price_kg, sale_price_carton, line_total, qty_kg_received, variance_kg)
    VALUES (?, ?, 'Chinchard 16+ (CCH 16+)', 'Carton 20 kg', 15, 20, 0, 0, 300, 24400, 1220, 1550, 30000, 366000, 300, 0)
  `).run(ord1, productIds['CCH-16']);
  db.prepare(`
    INSERT INTO order_items (order_id, product_id, product_name, packaging_label, cartons_ordered, kg_per_carton, extra_kg, sachets_qty, total_kg_ordered, purchase_price_carton, purchase_cost_kg, sale_price_kg, sale_price_carton, line_total, qty_kg_received, variance_kg)
    VALUES (?, ?, 'Chinchard 14+ (CCH 14+)', 'Carton 20 kg', 20, 20, 0, 0, 400, 23000, 1150, 1450, 28000, 460000, 400, 0)
  `).run(ord1, productIds['CCH-14']);

  const ord2 = Number(db.prepare(`
    INSERT INTO orders (store_id, order_number, supplier_id, supplier_name, order_date, expected_date, status, total_amount, notes, user_id, is_demo)
    VALUES (?, ?, ?, 'Océan Distribution SA', ?, ?, 'pending', 313000, 'Réapprovisionnement Pointe & Sardinelle', ?, 1)
  `).run(storeId, `CMD-${storeId}-102`, sup2, daysAgo(1), daysAgo(-2), adminUserId).lastInsertRowid);
  db.prepare(`
    INSERT INTO order_items (order_id, product_id, product_name, packaging_label, cartons_ordered, kg_per_carton, extra_kg, sachets_qty, total_kg_ordered, purchase_price_carton, purchase_cost_kg, sale_price_kg, sale_price_carton, line_total, qty_kg_received, variance_kg)
    VALUES (?, ?, 'Pointe', 'Carton 25 kg', 6, 25, 0, 0, 150, 32500, 1300, 1650, 40000, 195000, 0, 0)
  `).run(ord2, productIds['PNT-01']);
  db.prepare(`
    INSERT INTO order_items (order_id, product_id, product_name, packaging_label, cartons_ordered, kg_per_carton, extra_kg, sachets_qty, total_kg_ordered, purchase_price_carton, purchase_cost_kg, sale_price_kg, sale_price_carton, line_total, qty_kg_received, variance_kg)
    VALUES (?, ?, 'Sardinelle', 'Carton 20 kg', 7, 20, 0, 20, 140, 16857, 843, 1150, 22000, 118000, 0, 0)
  `).run(ord2, productIds['SAR-01']);

  // Sample Sales
  const insertSale = db.prepare(`
    INSERT INTO sales (store_id, receipt_number, sale_date, customer_id, customer_name, payment_method, subtotal, discount_amount, total_amount, paid_amount, balance_due, payment_status, notes, user_id, user_name, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, '', ?, ?, 1)
  `);
  const insertSaleItem = db.prepare(`
    INSERT INTO sale_items (sale_id, product_id, product_name, quantity_input, unit_label, quantity_kg, unit_price_sold, unit_cost_kg, line_total, line_cost, line_profit)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const s1 = Number(insertSale.run(storeId, `VNT-${storeId}-001`, daysAgo(4), cust1, 'Restaurant Le Rivage', 'Mobile Money', 142500, 142500, 100000, 42500, 'partial', adminUserId, adminName).lastInsertRowid);
  insertSaleItem.run(s1, productIds['TIL-01'], 'Tilapia', 3, 'Carton 10 kg', 30, 26000, 2100, 78000, 63000, 15000);
  insertSaleItem.run(s1, productIds['SAL-01'], 'Saloumon', 1, 'Carton 10 kg', 10, 59000, 4800, 59000, 48000, 11000);
  insertSaleItem.run(s1, productIds['SAR-01'], 'Sardinelle', 5, 'kg', 5, 1100, 850, 5500, 4250, 1250);

  const s2 = Number(insertSale.run(storeId, `VNT-${storeId}-002`, daysAgo(2), cust2, 'Maquis Chez Mama Rose', 'Espèces', 90000, 90000, 90000, 0, 'paid', adminUserId, adminName).lastInsertRowid);
  insertSaleItem.run(s2, productIds['CCH-16'], 'Chinchard 16+ (CCH 16+)', 3, 'Carton 20 kg', 60, 30000, 1220, 90000, 73200, 16800);

  const s3 = Number(insertSale.run(storeId, `VNT-${storeId}-003`, daysAgo(0), null, 'Client comptoir', 'Espèces', 54400, 54400, 54400, 0, 'paid', adminUserId, adminName).lastInsertRowid);
  insertSaleItem.run(s3, productIds['CCH-14'], 'Chinchard 14+ (CCH 14+)', 1, 'Carton 20 kg', 20, 28000, 1150, 28000, 23000, 5000);
  insertSaleItem.run(s3, productIds['GUE-01'], 'Guessou', 8, 'kg', 8, 2100, 1650, 16800, 13200, 3600);
  insertSaleItem.run(s3, productIds['SAU-01'], 'Saucisse congelée', 4, 'kg', 4, 2400, 1900, 9600, 7600, 2000);

  // Sample Cash Variances
  db.prepare(`
    INSERT INTO cash_variances (store_id, variance_date, expected_revenue, collected_amount, variance_amount, motif, resolution_status, correction_notes, user_id, user_name, is_demo)
    VALUES (?, ?, 90000, 89500, -500, 'Erreur de rendu monnaie fin de journée', 'justified', 'Validé par le gestionnaire à la clôture', ?, ?, 1)
  `).run(storeId, daysAgo(2), adminUserId, adminName);

  // Sample Expenses
  const expCats = db.prepare('SELECT id, name FROM expense_categories WHERE store_id = ?').all(storeId) as { id: number; name: string }[];
  const expMap = new Map(expCats.map(c => [c.name, c.id]));
  const insertExp = db.prepare(`
    INSERT INTO expenses (store_id, expense_date, category_id, category_name, label, amount, comment, user_id, user_name, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  insertExp.run(storeId, daysAgo(4), expMap.get('Traitement des agents') ?? null, 'Traitement des agents', 'Traitement journalier équipe caisse & chambre froide', 18000, '2 agents x 9 000 FCFA', adminUserId, adminName);
  insertExp.run(storeId, daysAgo(3), expMap.get('Sachets') ?? null, 'Sachets', 'Achat 5 paquets de sachets renforcés', 6500, 'Emballages vente au détail', adminUserId, adminName);
  insertExp.run(storeId, daysAgo(1), expMap.get('Transport') ?? null, 'Transport', 'Transport livraison port -> boutique', 12000, 'Tricycle frigorifique', adminUserId, adminName);
  insertExp.run(storeId, daysAgo(0), expMap.get('Autres dépenses') ?? null, 'Autres dépenses', 'Achat barres de glace complémentaire', 4500, 'Maintien chaîne du froid', adminUserId, adminName);
}

initSchema();

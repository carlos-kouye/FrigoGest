import fs from 'node:fs';
import path from 'node:path';
import { Pool, types as pgTypes, type PoolClient } from 'pg';

// Ensure PostgreSQL COUNT(*) / BIGINT (OID 20) & NUMERIC (OID 1700) return JS numbers like SQLite
pgTypes.setTypeParser(20, (val: string) => Number(val));
pgTypes.setTypeParser(1700, (val: string) => Number(val));

function resolvePostgresUrl(): string {
  const candidates = [
    process.env.DATABASE_URL,
    process.env.POSTGRES_URL,
    process.env.POSTGRES_PRISMA_URL,
    process.env.SUPABASE_DB_URL,
    process.env.SUPABASE_POSTGRES_URL,
    process.env.POSTGRES_URL_NON_POOLING,
  ];
  for (const val of candidates) {
    const trimmed = (val || '').trim();
    if (trimmed.startsWith('postgres://') || trimmed.startsWith('postgresql://')) {
      return trimmed;
    }
  }
  return '';
}

const PG_URL = resolvePostgresUrl();
export const isPostgres = PG_URL.length > 0;

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface DbRunner {
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<RunResult>;
  exec(sql: string): Promise<void>;
}

declare global {
  var _frigogestPgPool: Pool | undefined;
  var _frigogestSqliteDb: unknown | undefined;
  var _frigogestInitPromise: Promise<void> | undefined;
}

function adaptSqlForPostgres(sql: string, forInsertId = false): string {
  // Replace SQLite datetime('now') calls with UTC string expression matching existing schema
  let out = sql.replace(
    /datetime\(\s*'now'\s*\)/gi,
    "to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD HH24:MI:SS')"
  );

  // Convert ? positional placeholders outside single-quoted string literals to $1, $2, ...
  let idx = 0;
  let inSingleQuote = false;
  let converted = '';
  for (let i = 0; i < out.length; i++) {
    const ch = out[i];
    if (ch === "'") {
      if (inSingleQuote && out[i + 1] === "'") {
        converted += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      converted += ch;
      continue;
    }
    if (!inSingleQuote && ch === '?') {
      idx += 1;
      converted += `$${idx}`;
      continue;
    }
    converted += ch;
  }
  out = converted;

  if (
    forInsertId &&
    /^\s*INSERT\s+INTO\s+/i.test(out) &&
    !/\bRETURNING\b/i.test(out) &&
    !/^\s*INSERT\s+INTO\s+(app_settings|platform_owner|login_attempts)\b/i.test(out)
  ) {
    out = `${out.trim().replace(/;+$/, '')} RETURNING id`;
  }

  return out;
}

function sanitizeRemotePgUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    u.searchParams.delete('sslmode');
    return u.toString();
  } catch {
    return rawUrl;
  }
}

function getPgPool(): Pool {
  if (!globalThis._frigogestPgPool) {
    const isLocal = PG_URL.includes('localhost') || PG_URL.includes('127.0.0.1');
    globalThis._frigogestPgPool = new Pool({
      connectionString: isLocal ? PG_URL : sanitizeRemotePgUrl(PG_URL),
      max: 10,
      connectionTimeoutMillis: 15000,
      ssl: isLocal ? false : { rejectUnauthorized: false },
    });
    globalThis._frigogestPgPool.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err);
    });
  }
  return globalThis._frigogestPgPool;
}

type SqliteDbLike = {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  };
};

async function getSqliteDb(): Promise<SqliteDbLike> {
  if (process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV)) {
    throw new Error(
      'Base de données PostgreSQL non détectée sur Vercel : ajoutez DATABASE_URL ou POSTGRES_URL (Supabase) dans Vercel → Settings → Environment Variables (cochez Production & Preview), puis redéployez.'
    );
  }
  if (!globalThis._frigogestSqliteDb) {
    const { DatabaseSync } = await import('node:sqlite');
    const DATA_DIR = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const DB_PATH = path.join(DATA_DIR, 'aquagest.db');
    const sqlite = new DatabaseSync(DB_PATH);
    sqlite.exec('PRAGMA journal_mode = WAL;');
    sqlite.exec('PRAGMA foreign_keys = ON;');
    globalThis._frigogestSqliteDb = sqlite;
  }
  return globalThis._frigogestSqliteDb as SqliteDbLike;
}

function makePgRunner(client: Pool | PoolClient): DbRunner {
  return {
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      const res = await client.query(adaptSqlForPostgres(sql, false), params);
      return (res.rows[0] as T | undefined) ?? undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      const res = await client.query(adaptSqlForPostgres(sql, false), params);
      return res.rows as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<RunResult> {
      const adapted = adaptSqlForPostgres(sql, true);
      const res = await client.query(adapted, params);
      const insertedId = res.rows?.[0]?.id;
      return {
        changes: Number(res.rowCount ?? 0),
        lastInsertRowid: insertedId !== undefined ? Number(insertedId) : 0,
      };
    },
    async exec(sql: string): Promise<void> {
      await client.query(sql);
    },
  };
}

function makeSqliteRunner(sqlite: SqliteDbLike): DbRunner {
  return {
    async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
      return sqlite.prepare(sql).get(...params) as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
      return sqlite.prepare(sql).all(...params) as T[];
    },
    async run(sql: string, ...params: unknown[]): Promise<RunResult> {
      const r = sqlite.prepare(sql).run(...params);
      return {
        changes: Number(r.changes ?? 0),
        lastInsertRowid: Number(r.lastInsertRowid ?? 0),
      };
    },
    async exec(sql: string): Promise<void> {
      sqlite.exec(sql);
    },
  };
}

export const db = {
  async get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined> {
    await ensureDbReady();
    if (isPostgres) {
      return makePgRunner(getPgPool()).get<T>(sql, ...params);
    }
    const sqlite = await getSqliteDb();
    return makeSqliteRunner(sqlite).get<T>(sql, ...params);
  },

  async all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]> {
    await ensureDbReady();
    if (isPostgres) {
      return makePgRunner(getPgPool()).all<T>(sql, ...params);
    }
    const sqlite = await getSqliteDb();
    return makeSqliteRunner(sqlite).all<T>(sql, ...params);
  },

  async run(sql: string, ...params: unknown[]): Promise<RunResult> {
    await ensureDbReady();
    if (isPostgres) {
      return makePgRunner(getPgPool()).run(sql, ...params);
    }
    const sqlite = await getSqliteDb();
    return makeSqliteRunner(sqlite).run(sql, ...params);
  },

  async exec(sql: string): Promise<void> {
    await ensureDbReady();
    if (isPostgres) {
      return makePgRunner(getPgPool()).exec(sql);
    }
    const sqlite = await getSqliteDb();
    return makeSqliteRunner(sqlite).exec(sql);
  },

  async transaction<T>(fn: (tx: DbRunner) => Promise<T>): Promise<T> {
    await ensureDbReady();
    if (isPostgres) {
      const client = await getPgPool().connect();
      const txRunner = makePgRunner(client);
      try {
        await client.query('BEGIN');
        const result = await fn(txRunner);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      } finally {
        client.release();
      }
    } else {
      const sqlite = await getSqliteDb();
      const txRunner = makeSqliteRunner(sqlite);
      sqlite.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(txRunner);
        sqlite.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          sqlite.exec('ROLLBACK');
        } catch {
          // ignore rollback error
        }
        throw err;
      }
    }
  },
};

async function initPostgresSchema(): Promise<void> {
  const pool = getPgPool();
  const runner = makePgRunner(pool);
  await runner.exec(`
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
  `);

  const orgCount = (await runner.get<{ c: number }>('SELECT COUNT(*) as c FROM organizations')) ?? { c: 0 };
  if (orgCount.c === 0) {
    await runner.exec(
      "INSERT INTO organizations (id, name, plan, status, onboarding_completed) VALUES (1, 'Espace Principal FrigoGest', 'decouverte', 'active', 1) ON CONFLICT (id) DO NOTHING"
    );
    await runner.exec(
      "SELECT setval(pg_get_serial_sequence('organizations', 'id'), COALESCE((SELECT MAX(id) FROM organizations), 1), true)"
    );
  }
  const storeCount = (await runner.get<{ c: number }>('SELECT COUNT(*) as c FROM stores')) ?? { c: 0 };
  if (storeCount.c === 0) {
    await runner.exec(
      "INSERT INTO stores (id, organization_id, name, code, address, phone, currency) VALUES (1, 1, 'Poissonnerie Centrale FrigoGest', 'CENTRAL-01', '', '', 'FCFA') ON CONFLICT (id) DO NOTHING"
    );
    await runner.exec(
      "SELECT setval(pg_get_serial_sequence('stores', 'id'), COALESCE((SELECT MAX(id) FROM stores), 1), true)"
    );
    await ensureStoreDefaultsRunner(runner, 1);
  }
}

async function initSqliteSchema(): Promise<void> {
  const sqlite = await getSqliteDb();
  const runner = makeSqliteRunner(sqlite);

  await runner.exec(`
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
      payment_channel TEXT NOT NULL DEFAULT 'feexpay',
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

    CREATE TABLE IF NOT EXISTS login_attempts (
      attempt_key TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL DEFAULT 0,
      first_attempt_at INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NOT NULL DEFAULT 0
    );
  `);

  const orgCols = await runner.all<{ name: string }>('PRAGMA table_info(organizations)');
  if (!orgCols.some((c) => c.name === 'plan')) {
    await runner.exec("ALTER TABLE organizations ADD COLUMN plan TEXT NOT NULL DEFAULT 'decouverte';");
  }
  if (!orgCols.some((c) => c.name === 'status')) {
    await runner.exec("ALTER TABLE organizations ADD COLUMN status TEXT NOT NULL DEFAULT 'active';");
  }
  if (!orgCols.some((c) => c.name === 'billing_cycle')) {
    await runner.exec("ALTER TABLE organizations ADD COLUMN billing_cycle TEXT NOT NULL DEFAULT 'monthly';");
  }
  if (!orgCols.some((c) => c.name === 'plan_expires_at')) {
    await runner.exec("ALTER TABLE organizations ADD COLUMN plan_expires_at TEXT NOT NULL DEFAULT '';");
  }
  if (!orgCols.some((c) => c.name === 'onboarding_completed')) {
    await runner.exec('ALTER TABLE organizations ADD COLUMN onboarding_completed INTEGER NOT NULL DEFAULT 0;');
  }
  if (!orgCols.some((c) => c.name === 'business_type')) {
    await runner.exec("ALTER TABLE organizations ADD COLUMN business_type TEXT NOT NULL DEFAULT 'Poissonnerie & produits congelés';");
  }
  const msgCols = await runner.all<{ name: string }>('PRAGMA table_info(contact_messages)');
  if (!msgCols.some((c) => c.name === 'status')) {
    await runner.exec("ALTER TABLE contact_messages ADD COLUMN status TEXT NOT NULL DEFAULT 'new';");
  }
  const storeCols = await runner.all<{ name: string }>('PRAGMA table_info(stores)');
  if (!storeCols.some((c) => c.name === 'organization_id')) {
    await runner.exec('ALTER TABLE stores ADD COLUMN organization_id INTEGER NOT NULL DEFAULT 1;');
  }
  const userCols = await runner.all<{ name: string }>('PRAGMA table_info(users)');
  if (!userCols.some((c) => c.name === 'organization_id')) {
    await runner.exec('ALTER TABLE users ADD COLUMN organization_id INTEGER NOT NULL DEFAULT 1;');
  }
  const custCols = await runner.all<{ name: string }>('PRAGMA table_info(customers)');
  if (!custCols.some((c) => c.name === 'discount_percent')) {
    await runner.exec('ALTER TABLE customers ADD COLUMN discount_percent REAL NOT NULL DEFAULT 0;');
  }
  if (!custCols.some((c) => c.name === 'loyalty_tier')) {
    await runner.exec("ALTER TABLE customers ADD COLUMN loyalty_tier TEXT NOT NULL DEFAULT 'Standard';");
  }
  const orderCols = await runner.all<{ name: string }>('PRAGMA table_info(orders)');
  if (!orderCols.some((c) => c.name === 'paid_amount')) {
    await runner.exec('ALTER TABLE orders ADD COLUMN paid_amount REAL NOT NULL DEFAULT 0;');
    await runner.exec('UPDATE orders SET paid_amount = total_amount;');
  }
  if (!orderCols.some((c) => c.name === 'balance_due')) {
    await runner.exec('ALTER TABLE orders ADD COLUMN balance_due REAL NOT NULL DEFAULT 0;');
  }
  if (!orderCols.some((c) => c.name === 'payment_status')) {
    await runner.exec("ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'paid';");
  }

  const orgCount = (await runner.get<{ c: number }>('SELECT COUNT(*) as c FROM organizations')) ?? { c: 0 };
  if (orgCount.c === 0) {
    await runner.run(
      "INSERT INTO organizations (id, name, plan, status, onboarding_completed) VALUES (1, 'Espace Principal FrigoGest', 'decouverte', 'active', 1)"
    );
  }
  const storeCount = (await runner.get<{ c: number }>('SELECT COUNT(*) as c FROM stores')) ?? { c: 0 };
  if (storeCount.c === 0) {
    await runner.run(
      "INSERT INTO stores (id, organization_id, name, code, address, phone, currency) VALUES (1, 1, 'Poissonnerie Centrale FrigoGest', 'CENTRAL-01', '', '', 'FCFA')"
    );
    await ensureStoreDefaultsRunner(runner, 1);
  }
}

export function ensureDbReady(): Promise<void> {
  if (!globalThis._frigogestInitPromise) {
    globalThis._frigogestInitPromise = (isPostgres ? initPostgresSchema() : initSqliteSchema()).catch((err) => {
      globalThis._frigogestInitPromise = undefined;
      throw err;
    });
  }
  return globalThis._frigogestInitPromise;
}

async function ensureStoreDefaultsRunner(runner: DbRunner, storeId: number): Promise<void> {
  const catCount = (await runner.get<{ c: number }>('SELECT COUNT(*) as c FROM categories WHERE store_id = ?', storeId)) ?? { c: 0 };
  if (catCount.c === 0) {
    const cats = [
      ['Poissons pélagiques congelés', 'Chinchards, sardinelles, maquereaux'],
      ['Poissons nobles & filets', 'Tilapia, saumon, dorade, bar'],
      ['Poissons côtiers & spécialités', 'Guessou, MTN, CPR, AD, Pointe'],
      ['Viandes & charcuteries congelées', 'Saucisses, volailles et découpes'],
    ];
    for (const [name, desc] of cats) {
      await runner.run('INSERT INTO categories (store_id, name, description) VALUES (?, ?, ?)', storeId, name, desc);
    }
  }

  const unitCount = (await runner.get<{ c: number }>('SELECT COUNT(*) as c FROM units WHERE store_id = ?', storeId)) ?? { c: 0 };
  if (unitCount.c === 0) {
    const units: [string, string, number | null, number][] = [
      ['Kilogramme', 'kg', 1, 0],
      ['Carton', 'ctn', 20, 0],
      ['Paquet', 'pqt', 5, 0],
      ['Sachet', 'sach', 1, 0],
      ['Pièce', 'pce', null, 0],
    ];
    for (const [name, symbol, conv, custom] of units) {
      await runner.run('INSERT INTO units (store_id, name, symbol, conversion_to_kg, is_custom) VALUES (?, ?, ?, ?, ?)', storeId, name, symbol, conv, custom);
    }
  }

  const expCatCount = (await runner.get<{ c: number }>('SELECT COUNT(*) as c FROM expense_categories WHERE store_id = ?', storeId)) ?? { c: 0 };
  if (expCatCount.c === 0) {
    const expCats = [
      ['Traitement des agents', 'Rémunérations, primes et traitements journaliers du personnel'],
      ['Sachets', 'Emballages, sachets plastiques et consommables de vente'],
      ['Transport', 'Frais de livraison, carburant et manutention'],
      ['Autres dépenses', 'Glace, électricité chambre froide et frais divers'],
    ];
    for (const [name, desc] of expCats) {
      await runner.run('INSERT INTO expense_categories (store_id, name, description) VALUES (?, ?, ?)', storeId, name, desc);
    }
  }

  const pmCount = (await runner.get<{ c: number }>('SELECT COUNT(*) as c FROM payment_methods WHERE store_id = ?', storeId)) ?? { c: 0 };
  if (pmCount.c === 0) {
    for (const name of ['Espèces', 'Mobile Money', 'Virement bancaire', 'Carte bancaire']) {
      await runner.run('INSERT INTO payment_methods (store_id, name) VALUES (?, ?)', storeId, name);
    }
  }

  const settingsCount = (await runner.get<{ c: number }>('SELECT COUNT(*) as c FROM app_settings WHERE store_id = ?', storeId)) ?? { c: 0 };
  if (settingsCount.c === 0) {
    const defaults: [string, string][] = [
      ['variance_sign_convention', 'physical_minus_theoretical'],
      ['valuation_method', 'weighted_avg'],
      ['currency', 'FCFA'],
      ['tax_rate', '0'],
    ];
    for (const [k, v] of defaults) {
      await runner.run('INSERT INTO app_settings (key, store_id, value) VALUES (?, ?, ?)', k, storeId, v);
    }
  }
}

export async function ensureStoreDefaults(storeId: number, runner?: DbRunner): Promise<void> {
  if (runner) {
    await ensureStoreDefaultsRunner(runner, storeId);
    return;
  }
  await ensureDbReady();
  const r = isPostgres ? makePgRunner(getPgPool()) : makeSqliteRunner(await getSqliteDb());
  await ensureStoreDefaultsRunner(r, storeId);
}

export async function seedDemoDataset(storeId: number, adminUserId: number, adminName: string): Promise<void> {
  const existingProducts = (await db.get<{ c: number }>('SELECT COUNT(*) as c FROM products WHERE store_id = ?', storeId)) ?? { c: 0 };
  if (existingProducts.c > 0) return;

  await ensureStoreDefaults(storeId);

  const cats = await db.all<{ id: number; name: string }>('SELECT id, name FROM categories WHERE store_id = ?', storeId);
  const catMap = new Map(cats.map((c) => [c.name, c.id]));
  const catPelagic = catMap.get('Poissons pélagiques congelés') ?? cats[0]?.id ?? null;
  const catNoble = catMap.get('Poissons nobles & filets') ?? cats[0]?.id ?? null;
  const catCoastal = catMap.get('Poissons côtiers & spécialités') ?? cats[0]?.id ?? null;
  const catMeat = catMap.get('Viandes & charcuteries congelées') ?? cats[0]?.id ?? null;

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
    },
  ];

  const productIds: Record<string, number> = {};
  for (const p of demoProducts) {
    const res = await db.run(
      `INSERT INTO products (
        store_id, name, sku, category_id, description, image_url, variety, base_unit,
        default_packaging, kg_per_carton, purchase_price_kg, sale_price_kg, sale_price_carton,
        stock_kg, alert_threshold_kg, status, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'kg', ?, ?, ?, ?, ?, ?, ?, 'active', 1)`,
      storeId, p.name, p.sku, p.cat, p.desc, p.img, p.variety, p.pkg,
      p.kgCtn, p.buyKg, p.sellKg, p.sellCtn, p.stock, p.alert
    );
    const pid = res.lastInsertRowid;
    productIds[p.sku] = pid;
    await db.run(
      'INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price) VALUES (?, ?, ?, ?, ?, ?)',
      pid, 'Kilogramme', 'kg', 1, p.sellKg, p.buyKg
    );
    await db.run(
      'INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price) VALUES (?, ?, ?, ?, ?, ?)',
      pid, p.pkg, 'Carton', p.kgCtn, p.sellCtn, p.buyKg * p.kgCtn
    );
    if (p.sku === 'SAU-01') {
      await db.run(
        'INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price) VALUES (?, ?, ?, ?, ?, ?)',
        pid, 'Sachet 500g', 'Sachet', 0.5, 1250, 950
      );
    } else {
      await db.run(
        'INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price) VALUES (?, ?, ?, ?, ?, ?)',
        pid, 'Paquet 5 kg', 'Paquet', 5, p.sellKg * 5, p.buyKg * 5
      );
    }
  }

  const sup1 = (
    await db.run(
      'INSERT INTO suppliers (store_id, name, phone, email, notes) VALUES (?, ?, ?, ?, ?)',
      storeId, 'Atlantique Froid Import', '+229 01 90 11 22', 'commandes@atlantiquefroid.example', 'Fournisseur principal pélagiques'
    )
  ).lastInsertRowid;
  const sup2 = (
    await db.run(
      'INSERT INTO suppliers (store_id, name, phone, email, notes) VALUES (?, ?, ?, ?, ?)',
      storeId, 'Océan Distribution SA', '+229 01 95 44 88', 'logistique@oceandistrib.example', 'Tilapia, saumon et charcuterie'
    )
  ).lastInsertRowid;

  const cust1 = (
    await db.run(
      'INSERT INTO customers (store_id, name, phone, email, address, credit_limit, notes, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
      storeId, 'Restaurant Le Rivage', '+229 01 97 33 10', 'achats@lerivage.example', 'Boulevard de la Marina', 250000, 'Client régulier paiement à 7 jours'
    )
  ).lastInsertRowid;
  const cust2 = (
    await db.run(
      'INSERT INTO customers (store_id, name, phone, email, address, credit_limit, notes, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
      storeId, 'Maquis Chez Mama Rose', '+229 01 66 45 12', '', 'Marché Dantokpa', 100000, 'Achats en cartons CCH 16+ et Tilapia'
    )
  ).lastInsertRowid;

  const daysAgo = (n: number): string => {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return d.toISOString().slice(0, 10);
  };

  const moveSql = `
    INSERT INTO stock_movements (
      store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
      quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
      stock_before_kg, stock_after_kg, physical_stock_kg, variance_kg, motif, reference_id,
      user_id, user_name, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `;

  await db.run(moveSql, storeId, daysAgo(12), productIds['CCH-14'], 'entry', 20, 'Carton', 400, 400, 1150, 1450, 460000, 0, 100, 500, null, null, 'Réception fournisseur exemple', 'CMD-EX-101', adminUserId, adminName);
  await db.run(moveSql, storeId, daysAgo(9), productIds['CCH-14'], 'inventory', 340, 'kg', 340, 0, 1150, 1450, 0, 0, 342, 340, 340, -2, 'Inventaire physique exemple', 'INV-EX-01', adminUserId, adminName);
  await db.run(moveSql, storeId, daysAgo(6), productIds['CCH-16'], 'entry', 15, 'Carton', 300, 300, 1220, 1550, 366000, 0, 60, 360, null, null, 'Approvisionnement exemple', 'CMD-EX-110', adminUserId, adminName);
  await db.run(moveSql, storeId, daysAgo(4), productIds['SAR-01'], 'loss', 8, 'kg', 8, -8, 850, 1150, 6800, 0, 50, 42, null, null, 'Décongélation partielle bac B', 'PERTE-EX', adminUserId, adminName);

  const ord1 = (
    await db.run(
      `INSERT INTO orders (store_id, order_number, supplier_id, supplier_name, order_date, expected_date, received_date, status, total_amount, notes, user_id, is_demo)
       VALUES (?, ?, ?, 'Atlantique Froid Import', ?, ?, ?, 'received', 826000, 'Arrivage exemple conforme', ?, 1)`,
      storeId, `CMD-${storeId}-101`, sup1, daysAgo(7), daysAgo(6), daysAgo(6), adminUserId
    )
  ).lastInsertRowid;
  await db.run(
    `INSERT INTO order_items (order_id, product_id, product_name, packaging_label, cartons_ordered, kg_per_carton, extra_kg, sachets_qty, total_kg_ordered, purchase_price_carton, purchase_cost_kg, sale_price_kg, sale_price_carton, line_total, qty_kg_received, variance_kg)
     VALUES (?, ?, 'Chinchard 16+ (CCH 16+)', 'Carton 20 kg', 15, 20, 0, 0, 300, 24400, 1220, 1550, 30000, 366000, 300, 0)`,
    ord1, productIds['CCH-16']
  );
  await db.run(
    `INSERT INTO order_items (order_id, product_id, product_name, packaging_label, cartons_ordered, kg_per_carton, extra_kg, sachets_qty, total_kg_ordered, purchase_price_carton, purchase_cost_kg, sale_price_kg, sale_price_carton, line_total, qty_kg_received, variance_kg)
     VALUES (?, ?, 'Chinchard 14+ (CCH 14+)', 'Carton 20 kg', 20, 20, 0, 0, 400, 23000, 1150, 1450, 28000, 460000, 400, 0)`,
    ord1, productIds['CCH-14']
  );

  const ord2 = (
    await db.run(
      `INSERT INTO orders (store_id, order_number, supplier_id, supplier_name, order_date, expected_date, status, total_amount, notes, user_id, is_demo)
       VALUES (?, ?, ?, 'Océan Distribution SA', ?, ?, 'pending', 313000, 'Réapprovisionnement Pointe & Sardinelle', ?, 1)`,
      storeId, `CMD-${storeId}-102`, sup2, daysAgo(1), daysAgo(-2), adminUserId
    )
  ).lastInsertRowid;
  await db.run(
    `INSERT INTO order_items (order_id, product_id, product_name, packaging_label, cartons_ordered, kg_per_carton, extra_kg, sachets_qty, total_kg_ordered, purchase_price_carton, purchase_cost_kg, sale_price_kg, sale_price_carton, line_total, qty_kg_received, variance_kg)
     VALUES (?, ?, 'Pointe', 'Carton 25 kg', 6, 25, 0, 0, 150, 32500, 1300, 1650, 40000, 195000, 0, 0)`,
    ord2, productIds['PNT-01']
  );
  await db.run(
    `INSERT INTO order_items (order_id, product_id, product_name, packaging_label, cartons_ordered, kg_per_carton, extra_kg, sachets_qty, total_kg_ordered, purchase_price_carton, purchase_cost_kg, sale_price_kg, sale_price_carton, line_total, qty_kg_received, variance_kg)
     VALUES (?, ?, 'Sardinelle', 'Carton 20 kg', 7, 20, 0, 20, 140, 16857, 843, 1150, 22000, 118000, 0, 0)`,
    ord2, productIds['SAR-01']
  );

  const saleSql = `
    INSERT INTO sales (store_id, receipt_number, sale_date, customer_id, customer_name, payment_method, subtotal, discount_amount, total_amount, paid_amount, balance_due, payment_status, notes, user_id, user_name, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, '', ?, ?, 1)
  `;
  const saleItemSql = `
    INSERT INTO sale_items (sale_id, product_id, product_name, quantity_input, unit_label, quantity_kg, unit_price_sold, unit_cost_kg, line_total, line_cost, line_profit)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const s1 = (await db.run(saleSql, storeId, `VNT-${storeId}-001`, daysAgo(4), cust1, 'Restaurant Le Rivage', 'Mobile Money', 142500, 142500, 100000, 42500, 'partial', adminUserId, adminName)).lastInsertRowid;
  await db.run(saleItemSql, s1, productIds['TIL-01'], 'Tilapia', 3, 'Carton 10 kg', 30, 26000, 2100, 78000, 63000, 15000);
  await db.run(saleItemSql, s1, productIds['SAL-01'], 'Saloumon', 1, 'Carton 10 kg', 10, 59000, 4800, 59000, 48000, 11000);
  await db.run(saleItemSql, s1, productIds['SAR-01'], 'Sardinelle', 5, 'kg', 5, 1100, 850, 5500, 4250, 1250);

  const s2 = (await db.run(saleSql, storeId, `VNT-${storeId}-002`, daysAgo(2), cust2, 'Maquis Chez Mama Rose', 'Espèces', 90000, 90000, 90000, 0, 'paid', adminUserId, adminName)).lastInsertRowid;
  await db.run(saleItemSql, s2, productIds['CCH-16'], 'Chinchard 16+ (CCH 16+)', 3, 'Carton 20 kg', 60, 30000, 1220, 90000, 73200, 16800);

  const s3 = (await db.run(saleSql, storeId, `VNT-${storeId}-003`, daysAgo(0), null, 'Client comptoir', 'Espèces', 54400, 54400, 54400, 0, 'paid', adminUserId, adminName)).lastInsertRowid;
  await db.run(saleItemSql, s3, productIds['CCH-14'], 'Chinchard 14+ (CCH 14+)', 1, 'Carton 20 kg', 20, 28000, 1150, 28000, 23000, 5000);
  await db.run(saleItemSql, s3, productIds['GUE-01'], 'Guessou', 8, 'kg', 8, 2100, 1650, 16800, 13200, 3600);
  await db.run(saleItemSql, s3, productIds['SAU-01'], 'Saucisse congelée', 4, 'kg', 4, 2400, 1900, 9600, 7600, 2000);

  await db.run(
    `INSERT INTO cash_variances (store_id, variance_date, expected_revenue, collected_amount, variance_amount, motif, resolution_status, correction_notes, user_id, user_name, is_demo)
     VALUES (?, ?, 90000, 89500, -500, 'Erreur de rendu monnaie fin de journée', 'justified', 'Validé par le gestionnaire à la clôture', ?, ?, 1)`,
    storeId, daysAgo(2), adminUserId, adminName
  );

  const expCats = await db.all<{ id: number; name: string }>('SELECT id, name FROM expense_categories WHERE store_id = ?', storeId);
  const expMap = new Map(expCats.map((c) => [c.name, c.id]));
  const expSql = `
    INSERT INTO expenses (store_id, expense_date, category_id, category_name, label, amount, comment, user_id, user_name, is_demo)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `;
  await db.run(expSql, storeId, daysAgo(4), expMap.get('Traitement des agents') ?? null, 'Traitement des agents', 'Traitement journalier équipe caisse & chambre froide', 18000, '2 agents x 9 000 FCFA', adminUserId, adminName);
  await db.run(expSql, storeId, daysAgo(3), expMap.get('Sachets') ?? null, 'Sachets', 'Achat 5 paquets de sachets renforcés', 6500, 'Emballages vente au détail', adminUserId, adminName);
  await db.run(expSql, storeId, daysAgo(1), expMap.get('Transport') ?? null, 'Transport', 'Transport livraison port -> boutique', 12000, 'Tricycle frigorifique', adminUserId, adminName);
  await db.run(expSql, storeId, daysAgo(0), expMap.get('Autres dépenses') ?? null, 'Autres dépenses', 'Achat barres de glace complémentaire', 4500, 'Maintien chaîne du froid', adminUserId, adminName);
}

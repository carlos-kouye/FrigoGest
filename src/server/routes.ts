import express, { type Request, type Response } from 'express';
import ExcelJS from 'exceljs';
import { db, ensureStoreDefaults, seedDemoDataset } from './db.ts';
import {
  type AuthedRequest,
  DEFAULT_ROLE_PERMISSIONS,
  type SuperAdminRequest,
  type UserRole,
  hashPassword,
  isSuperAdminEnvKeyConfigured,
  logAudit,
  requireAuth,
  requirePermission,
  requireSuperAdmin,
  revokeToken,
  signSuperAdminToken,
  signToken,
  verifyPassword,
  verifySuperAdminEnvKey,
} from './auth.ts';

export const apiRouter = express.Router();

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function asPositiveNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function asNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function cleanStr(val: unknown, maxLen = 300): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

type PlanId = 'decouverte' | 'croissance' | 'entreprise';

const PLAN_LIMITS: Record<PlanId, { maxStores: number | null; maxProducts: number | null; maxUsers: number | null }> = {
  decouverte: { maxStores: 1, maxProducts: 25, maxUsers: 2 },
  croissance: { maxStores: 3, maxProducts: null, maxUsers: 10 },
  entreprise: { maxStores: null, maxProducts: null, maxUsers: null },
};

const PLAN_PRICING: Record<PlanId, { label: string; monthly: number; annual: number; currency: string }> = {
  decouverte: { label: 'Découverte', monthly: 0, annual: 0, currency: 'FCFA' },
  croissance: { label: 'Croissance', monthly: 15000, annual: 150000, currency: 'FCFA' },
  entreprise: { label: 'Entreprise', monthly: 35000, annual: 350000, currency: 'FCFA' },
};

const BILLING_GATEWAYS = [
  {
    id: 'mtn_momo',
    label: 'MTN MoMo',
    region: 'Bénin & Afrique de l’Ouest',
    mode: 'ready_for_api',
    liveAutomated: false,
    description: 'Prêt pour intégration API MTN Collection — Validation manuelle propriétaire par référence de transfert.',
  },
  {
    id: 'moov_money',
    label: 'Moov Money',
    region: 'Bénin & UEMOA',
    mode: 'ready_for_api',
    liveAutomated: false,
    description: 'Prêt pour intégration API Moov Flooz — Validation manuelle propriétaire par référence.',
  },
  {
    id: 'celtiis_cash',
    label: 'Celtiis Cash',
    region: 'Bénin',
    mode: 'ready_for_api',
    liveAutomated: false,
    description: 'Prêt pour intégration Celtiis Cash — Validation manuelle propriétaire.',
  },
  {
    id: 'fedapay',
    label: 'Fedapay',
    region: 'Agrégateur Multi-Mobile Money & Cartes',
    mode: 'ready_for_api',
    liveAutomated: false,
    description: 'Connecteur prêt à recevoir les clés API Fedapay Live/Sandbox côté serveur.',
  },
  {
    id: 'kkiapay',
    label: 'Kkiapay',
    region: 'Agrégateur Bénin / Afrique',
    mode: 'ready_for_api',
    liveAutomated: false,
    description: 'Connecteur prêt à recevoir les clés publiques/privées Kkiapay côté serveur.',
  },
  {
    id: 'bank_transfer',
    label: 'Virement / Dépôt bancaire',
    region: 'Toutes zones',
    mode: 'ready_for_api',
    liveAutomated: false,
    description: 'Saisie du bordereau ou référence de virement validée par le propriétaire FrigoGest.',
  },
] as const;

function addDaysISO(baseISO: string, days: number): string {
  const d = baseISO ? new Date(baseISO) : new Date();
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + days);
    return fallback.toISOString().slice(0, 10);
  }
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function getOrgPlanAndUsage(orgId: number) {
  const org = db
    .prepare(
      'SELECT id, name, plan, status, billing_cycle, plan_expires_at, onboarding_completed, business_type FROM organizations WHERE id = ?'
    )
    .get(orgId) as
    | {
        id: number;
        name: string;
        plan: PlanId;
        status: 'active' | 'suspended';
        billing_cycle: 'monthly' | 'annual';
        plan_expires_at: string;
        onboarding_completed: number;
        business_type: string;
      }
    | undefined;

  const plan: PlanId = org?.plan && PLAN_LIMITS[org.plan] ? org.plan : 'decouverte';
  const limits = PLAN_LIMITS[plan];

  const storesCount = (
    db.prepare('SELECT COUNT(*) as c FROM stores WHERE organization_id = ?').get(orgId) as { c: number }
  ).c;
  const activeProductsCount = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM products p JOIN stores s ON s.id = p.store_id WHERE s.organization_id = ? AND p.status = 'active'"
      )
      .get(orgId) as { c: number }
  ).c;
  const usersCount = (
    db.prepare('SELECT COUNT(*) as c FROM users WHERE organization_id = ? AND is_active = 1').get(orgId) as { c: number }
  ).c;

  return {
    org: org ?? {
      id: orgId,
      name: 'Espace FrigoGest',
      plan,
      status: 'active' as const,
      billing_cycle: 'monthly' as const,
      plan_expires_at: '',
      onboarding_completed: 0,
      business_type: 'Poissonnerie & produits congelés',
    },
    limits,
    usage: { storesCount, activeProductsCount, usersCount },
  };
}

function checkOrgQuota(orgId: number, resource: 'stores' | 'products' | 'users'): string | null {
  const { org, limits, usage } = getOrgPlanAndUsage(orgId);
  const label = PLAN_PRICING[org.plan].label;
  if (resource === 'stores' && limits.maxStores !== null && usage.storesCount >= limits.maxStores) {
    return `Limite du plan ${label} atteinte (${limits.maxStores} point de vente max). Passez à un plan supérieur dans Administration > Abonnement.`;
  }
  if (resource === 'products' && limits.maxProducts !== null && usage.activeProductsCount >= limits.maxProducts) {
    return `Limite du plan ${label} atteinte (${limits.maxProducts} articles actifs max). Archivez un article ou passez au plan Croissance dans Administration > Abonnement.`;
  }
  if (resource === 'users' && limits.maxUsers !== null && usage.usersCount >= limits.maxUsers) {
    return `Limite du plan ${label} atteinte (${limits.maxUsers} utilisateurs actifs max). Passez à un plan supérieur dans Administration > Abonnement.`;
  }
  return null;
}

// ============================================================================
// PUBLIC ROUTES (AUTH STATUS, BOOTSTRAP, LOGIN, VITRINE CONTACT)
// ============================================================================

apiRouter.get('/auth/status', (_req: Request, res: Response) => {
  const countRow = db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
  res.json({
    allowRegistration: true,
    initialized: countRow.c > 0,
    defaultStoreName: 'Ma Poissonnerie',
    currency: 'FCFA',
  });
});

function handleRegisterAccount(req: Request, res: Response): void {
  const fullName = cleanStr(req.body?.fullName, 120);
  const email = cleanStr(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const storeName = cleanStr(req.body?.storeName, 140) || `Poissonnerie ${fullName || 'FrigoGest'}`;
  const currency = cleanStr(req.body?.currency, 10).toUpperCase() || 'FCFA';
  const seedDemo = Boolean(req.body?.seedDemo);
  const rawPlan = cleanStr(req.body?.plan, 30).toLowerCase();
  const requestedPlan: PlanId = rawPlan === 'croissance' || rawPlan === 'entreprise' ? rawPlan : 'decouverte';
  const billingCycle = req.body?.billingCycle === 'annual' ? 'annual' : 'monthly';

  if (!fullName || !email || !email.includes('@') || password.length < 6) {
    res.status(400).json({ error: 'Veuillez saisir votre nom complet, un email valide et un mot de passe (6 caractères minimum).' });
    return;
  }

  try {
    db.exec('BEGIN IMMEDIATE');
    const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existingEmail) {
      db.exec('ROLLBACK');
      res.status(409).json({ error: 'Un compte avec cet email existe déjà. Veuillez vous connecter.' });
      return;
    }

    // All new accounts start actively on 'decouverte'; paid plan requests are logged cleanly for owner validation
    const orgRes = db
      .prepare("INSERT INTO organizations (name, plan, status, billing_cycle, onboarding_completed) VALUES (?, 'decouverte', 'active', ?, 0)")
      .run(storeName, billingCycle);
    const orgId = Number(orgRes.lastInsertRowid);
    const storeCode = `ORG-${orgId}-${Math.floor(100 + Math.random() * 899)}`;

    const storeRes = db
      .prepare('INSERT INTO stores (organization_id, name, code, address, phone, currency) VALUES (?, ?, ?, ?, ?, ?)')
      .run(orgId, storeName, storeCode, '', '', currency);
    const storeId = Number(storeRes.lastInsertRowid);

    const hash = hashPassword(password);
    const perms = JSON.stringify(DEFAULT_ROLE_PERMISSIONS.admin);
    const result = db
      .prepare('INSERT INTO users (organization_id, store_id, full_name, email, password_hash, role, permissions, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)')
      .run(orgId, storeId, fullName, email, hash, 'admin', perms);

    const adminId = Number(result.lastInsertRowid);
    if (seedDemo) {
      seedDemoDataset(storeId, adminId, fullName);
    } else {
      ensureStoreDefaults(storeId);
    }

    db.prepare(
      "INSERT INTO app_settings (key, store_id, value) VALUES ('currency', ?, ?) ON CONFLICT(key, store_id) DO UPDATE SET value = excluded.value"
    ).run(storeId, currency);

    if (requestedPlan !== 'decouverte') {
      const expectedAmount = billingCycle === 'annual' ? PLAN_PRICING[requestedPlan].annual : PLAN_PRICING[requestedPlan].monthly;
      db.prepare(`
        INSERT INTO subscription_payments (
          organization_id, plan, billing_cycle, amount, currency, payment_channel,
          provider_reference, status, notes, created_by_name
        ) VALUES (?, ?, ?, ?, 'FCFA', 'manual', '', 'pending_validation', ?, ?)
      `).run(
        orgId,
        requestedPlan,
        billingCycle,
        expectedAmount,
        `Formule ${PLAN_PRICING[requestedPlan].label} choisie à l’inscription (en attente de règlement/validation)`,
        fullName
      );
    }

    logAudit(storeId, { id: adminId, full_name: fullName }, 'REGISTER_ORG_ADMIN', 'user', adminId, `Création espace commercial "${storeName}" (${email})`);
    db.exec('COMMIT');

    const token = signToken({ id: adminId, email, role: 'admin', store_id: storeId, organization_id: orgId });
    res.status(201).json({
      token,
      user: {
        id: adminId,
        organization_id: orgId,
        store_id: storeId,
        activeStoreId: storeId,
        full_name: fullName,
        email,
        role: 'admin',
        permissions: DEFAULT_ROLE_PERMISSIONS.admin,
        plan: 'decouverte',
        onboarding_completed: 0,
      },
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur lors de la création du compte.' });
  }
}

apiRouter.post('/auth/register', handleRegisterAccount);
apiRouter.post('/auth/bootstrap', handleRegisterAccount);

apiRouter.post('/auth/login', (req: Request, res: Response) => {
  const email = cleanStr(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Email et mot de passe requis.' });
    return;
  }

  const user = db
    .prepare('SELECT id, organization_id, store_id, full_name, email, password_hash, role, permissions, is_active FROM users WHERE email = ?')
    .get(email) as
    | {
        id: number;
        organization_id: number;
        store_id: number;
        full_name: string;
        email: string;
        password_hash: string;
        role: UserRole;
        permissions: string;
        is_active: number;
      }
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'Identifiants incorrects.' });
    return;
  }

  if (user.is_active !== 1) {
    res.status(403).json({ error: 'Ce compte utilisateur est désactivé.' });
    return;
  }

  const orgRow = db
    .prepare('SELECT status, plan, onboarding_completed FROM organizations WHERE id = ?')
    .get(user.organization_id) as
    | { status: string; plan: PlanId; onboarding_completed: number }
    | undefined;
  if (orgRow && orgRow.status === 'suspended') {
    res.status(403).json({ error: 'L’accès de votre espace commercial est temporairement suspendu par l’administration FrigoGest.' });
    return;
  }

  let permissions = DEFAULT_ROLE_PERMISSIONS[user.role];
  try {
    const parsed = JSON.parse(user.permissions);
    if (Array.isArray(parsed) && parsed.length > 0) permissions = parsed;
  } catch {
    // default
  }

  const token = signToken({
    id: user.id,
    email: user.email,
    role: user.role,
    store_id: user.store_id,
    organization_id: user.organization_id,
  });
  logAudit(user.store_id, { id: user.id, full_name: user.full_name }, 'LOGIN', 'session', user.id, 'Connexion réussie');

  res.json({
    token,
    user: {
      id: user.id,
      organization_id: user.organization_id,
      store_id: user.store_id,
      activeStoreId: user.store_id,
      full_name: user.full_name,
      email: user.email,
      role: user.role,
      permissions,
      plan: orgRow?.plan ?? 'decouverte',
      onboarding_completed: orgRow?.onboarding_completed ?? 0,
    },
  });
});

apiRouter.post('/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
  if (req.authToken) revokeToken(req.authToken);
  res.json({ ok: true });
});

apiRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ user: req.user });
});

apiRouter.post('/contact', (req: Request, res: Response) => {
  const fullName = cleanStr(req.body?.fullName, 120);
  const businessName = cleanStr(req.body?.businessName, 140);
  const email = cleanStr(req.body?.email, 160);
  const phone = cleanStr(req.body?.phone, 60);
  const message = cleanStr(req.body?.message, 1500);

  if (!fullName || !email || !email.includes('@') || !message) {
    res.status(400).json({ error: 'Veuillez renseigner votre nom, un email valide et votre message.' });
    return;
  }

  db.prepare('INSERT INTO contact_messages (full_name, business_name, email, phone, message) VALUES (?, ?, ?, ?, ?)').run(
    fullName,
    businessName,
    email,
    phone,
    message
  );

  res.status(201).json({ ok: true, message: 'Votre demande a bien été enregistrée. Notre équipe vous répondra sous 24h ouvrées.' });
});

// ============================================================================
// STORES (MULTI-ÉTABLISSEMENT)
// ============================================================================

apiRouter.get('/stores', requireAuth, (req: AuthedRequest, res: Response) => {
  if (req.user!.role === 'admin') {
    const stores = db
      .prepare('SELECT * FROM stores WHERE organization_id = ? ORDER BY id ASC')
      .all(req.user!.organization_id);
    res.json({ stores });
    return;
  }
  const store = db
    .prepare('SELECT * FROM stores WHERE id = ? AND organization_id = ?')
    .all(req.user!.store_id, req.user!.organization_id);
  res.json({ stores: store });
});

apiRouter.patch('/organization/setup', requireAuth, requirePermission('admin.manage'), (req: AuthedRequest, res: Response) => {
  const orgId = req.user!.organization_id;
  const storeId = req.user!.activeStoreId;
  const storeName = cleanStr(req.body?.storeName, 140);
  const address = cleanStr(req.body?.address, 220);
  const phone = cleanStr(req.body?.phone, 60);
  const currency = cleanStr(req.body?.currency, 10).toUpperCase() || 'FCFA';
  const businessType = cleanStr(req.body?.businessType, 120) || 'Poissonnerie & produits congelés';

  try {
    db.exec('BEGIN IMMEDIATE');
    if (storeName) {
      db.prepare('UPDATE organizations SET name = ?, business_type = ?, onboarding_completed = 1 WHERE id = ?').run(
        storeName,
        businessType,
        orgId
      );
      db.prepare('UPDATE stores SET name = ?, address = ?, phone = ?, currency = ? WHERE id = ? AND organization_id = ?').run(
        storeName,
        address,
        phone,
        currency,
        storeId,
        orgId
      );
    } else {
      db.prepare('UPDATE organizations SET business_type = ?, onboarding_completed = 1 WHERE id = ?').run(businessType, orgId);
      db.prepare('UPDATE stores SET address = ?, phone = ?, currency = ? WHERE id = ? AND organization_id = ?').run(
        address,
        phone,
        currency,
        storeId,
        orgId
      );
    }
    db.prepare(
      "INSERT INTO app_settings (key, store_id, value) VALUES ('currency', ?, ?) ON CONFLICT(key, store_id) DO UPDATE SET value = excluded.value"
    ).run(storeId, currency);
    logAudit(storeId, req.user, 'ORG_ONBOARDING_SETUP', 'organization', orgId, 'Configuration initiale de l’entreprise complétée');
    db.exec('COMMIT');

    const store = db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId);
    res.json({ ok: true, onboarding_completed: 1, store });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur lors de la configuration.' });
  }
});

apiRouter.get('/billing/subscription', requireAuth, (req: AuthedRequest, res: Response) => {
  const orgId = req.user!.organization_id;
  const info = getOrgPlanAndUsage(orgId);
  const payments = db
    .prepare('SELECT * FROM subscription_payments WHERE organization_id = ? ORDER BY id DESC LIMIT 50')
    .all(orgId);

  res.json({
    organization: info.org,
    limits: info.limits,
    usage: info.usage,
    pricing: PLAN_PRICING,
    gateways: BILLING_GATEWAYS,
    payments,
  });
});

apiRouter.post('/billing/requests', requireAuth, requirePermission('admin.manage'), (req: AuthedRequest, res: Response) => {
  const orgId = req.user!.organization_id;
  const rawPlan = cleanStr(req.body?.plan, 30).toLowerCase();
  const billingCycle = req.body?.billingCycle === 'annual' ? 'annual' : 'monthly';
  const rawChannel = cleanStr(req.body?.paymentChannel, 40).toLowerCase();
  const providerReference = cleanStr(req.body?.providerReference, 120);
  const notes = cleanStr(req.body?.notes, 400);

  if (rawPlan !== 'croissance' && rawPlan !== 'entreprise') {
    res.status(400).json({ error: 'Choisissez un plan payant valide (Croissance ou Entreprise).' });
    return;
  }

  const allowedChannels = ['mtn_momo', 'moov_money', 'celtiis_cash', 'fedapay', 'kkiapay', 'bank_transfer', 'manual'];
  const paymentChannel = allowedChannels.includes(rawChannel) ? rawChannel : 'mtn_momo';
  const planId = rawPlan as 'croissance' | 'entreprise';
  const amount = billingCycle === 'annual' ? PLAN_PRICING[planId].annual : PLAN_PRICING[planId].monthly;

  const result = db
    .prepare(`
      INSERT INTO subscription_payments (
        organization_id, plan, billing_cycle, amount, currency,
        payment_channel, provider_reference, status, notes, created_by_name
      ) VALUES (?, ?, ?, ?, 'FCFA', ?, ?, 'pending_validation', ?, ?)
    `)
    .run(orgId, planId, billingCycle, amount, paymentChannel, providerReference, notes, req.user!.full_name);

  const created = db.prepare('SELECT * FROM subscription_payments WHERE id = ?').get(Number(result.lastInsertRowid));
  logAudit(
    req.user!.activeStoreId,
    req.user,
    'BILLING_REQUEST',
    'subscription_payment',
    Number(result.lastInsertRowid),
    `Demande plan ${PLAN_PRICING[planId].label} (${billingCycle}) · ${amount} FCFA via ${paymentChannel}`
  );

  res.status(201).json({
    payment: created,
    message:
      'Demande enregistrée. Les passerelles Mobile Money étant en attente de clés API marchandes, le propriétaire FrigoGest activera votre plan après vérification de votre référence.',
  });
});

apiRouter.post('/stores', requireAuth, requirePermission('admin.manage'), (req: AuthedRequest, res: Response) => {
  const quotaErr = checkOrgQuota(req.user!.organization_id, 'stores');
  if (quotaErr) {
    res.status(403).json({ error: quotaErr });
    return;
  }

  const name = cleanStr(req.body?.name, 120);
  const code = cleanStr(req.body?.code, 30).toUpperCase();
  const address = cleanStr(req.body?.address, 200);
  const phone = cleanStr(req.body?.phone, 50);
  const currency = cleanStr(req.body?.currency, 12) || 'FCFA';

  if (!name || !code) {
    res.status(400).json({ error: 'Le nom et le code de l’établissement sont requis.' });
    return;
  }

  try {
    const result = db
      .prepare('INSERT INTO stores (organization_id, name, code, address, phone, currency) VALUES (?, ?, ?, ?, ?, ?)')
      .run(req.user!.organization_id, name, code, address, phone, currency);
    const newId = Number(result.lastInsertRowid);
    ensureStoreDefaults(newId);
    logAudit(req.user!.activeStoreId, req.user, 'CREATE_STORE', 'store', newId, `Nouvel établissement : ${name}`);
    const created = db.prepare('SELECT * FROM stores WHERE id = ?').get(newId);
    res.status(201).json({ store: created });
  } catch {
    res.status(409).json({ error: 'Un établissement avec ce code existe déjà.' });
  }
});

// ============================================================================
// DASHBOARD
// ============================================================================

apiRouter.get('/dashboard', requireAuth, requirePermission('dashboard.view'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const today = todayISO();
  const monthPrefix = today.slice(0, 7);

  const salesTotals = db
    .prepare(`
      SELECT
        COALESCE(SUM(total_amount), 0) as total_revenue,
        COALESCE(SUM(paid_amount), 0) as total_paid_sales,
        COALESCE(SUM(CASE WHEN sale_date = ? THEN total_amount ELSE 0 END), 0) as today_revenue,
        COALESCE(SUM(CASE WHEN substr(sale_date, 1, 7) = ? THEN total_amount ELSE 0 END), 0) as month_revenue
      FROM sales WHERE store_id = ?
    `)
    .get(today, monthPrefix, storeId) as {
    total_revenue: number;
    total_paid_sales: number;
    today_revenue: number;
    month_revenue: number;
  };

  const paymentsRow = db
    .prepare('SELECT COALESCE(SUM(amount), 0) as extra_collected FROM customer_payments WHERE store_id = ?')
    .get(storeId) as { extra_collected: number };

  const profitRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(si.line_cost), 0) as total_cogs,
        COALESCE(SUM(si.line_profit), 0) as gross_margin
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      WHERE s.store_id = ?
    `)
    .get(storeId) as { total_cogs: number; gross_margin: number };

  const expensesRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(amount), 0) as total_expenses,
        COALESCE(SUM(CASE WHEN substr(expense_date, 1, 7) = ? THEN amount ELSE 0 END), 0) as month_expenses
      FROM expenses WHERE store_id = ?
    `)
    .get(monthPrefix, storeId) as { total_expenses: number; month_expenses: number };

  const stockStats = db
    .prepare(`
      SELECT
        COALESCE(SUM(stock_kg * purchase_price_kg), 0) as stock_value,
        COALESCE(SUM(stock_kg), 0) as total_stock_kg,
        COALESCE(SUM(CASE WHEN status = 'active' AND stock_kg <= 0 THEN 1 ELSE 0 END), 0) as out_of_stock_count,
        COALESCE(SUM(CASE WHEN status = 'active' AND stock_kg > 0 AND stock_kg <= alert_threshold_kg THEN 1 ELSE 0 END), 0) as low_stock_count,
        COUNT(*) as product_count
      FROM products WHERE store_id = ? AND status = 'active'
    `)
    .get(storeId) as {
    stock_value: number;
    total_stock_kg: number;
    out_of_stock_count: number;
    low_stock_count: number;
    product_count: number;
  };

  const pendingOrders = db
    .prepare("SELECT COUNT(*) as c FROM orders WHERE store_id = ? AND status IN ('pending', 'partial')")
    .get(storeId) as { c: number };

  const stockVarRow = db
    .prepare('SELECT COALESCE(SUM(variance_kg), 0) as total_stock_variance_kg FROM stock_movements WHERE store_id = ? AND variance_kg IS NOT NULL')
    .get(storeId) as { total_stock_variance_kg: number };

  const cashVarRow = db
    .prepare('SELECT COALESCE(SUM(variance_amount), 0) as total_cash_variance FROM cash_variances WHERE store_id = ?')
    .get(storeId) as { total_cash_variance: number };

  const lossesRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(quantity_kg), 0) as total_losses_kg,
        COALESCE(SUM(total_cost), 0) as total_losses_value
      FROM stock_movements
      WHERE store_id = ? AND movement_type IN ('loss', 'damaged')
    `)
    .get(storeId) as { total_losses_kg: number; total_losses_value: number };

  const receivablesRow = db
    .prepare('SELECT COALESCE(SUM(balance_due), 0) as customer_receivables FROM sales WHERE store_id = ?')
    .get(storeId) as { customer_receivables: number };

  const lowStockProducts = db
    .prepare(`
      SELECT p.id, p.name, p.sku, p.stock_kg, p.alert_threshold_kg, p.kg_per_carton, p.sale_price_kg, c.name as category_name
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.store_id = ? AND p.status = 'active' AND p.stock_kg <= p.alert_threshold_kg
      ORDER BY p.stock_kg ASC
      LIMIT 8
    `)
    .all(storeId);

  const recentMovements = db
    .prepare(`
      SELECT m.*, p.name as product_name, p.sku as product_sku
      FROM stock_movements m
      JOIN products p ON p.id = m.product_id
      WHERE m.store_id = ?
      ORDER BY m.movement_date DESC, m.id DESC
      LIMIT 10
    `)
    .all(storeId);

  const dailySales = db
    .prepare(`
      SELECT
        s.sale_date as day,
        COALESCE(SUM(s.total_amount), 0) as revenue,
        COALESCE((
          SELECT SUM(si.line_profit)
          FROM sale_items si
          JOIN sales s2 ON s2.id = si.sale_id
          WHERE s2.store_id = s.store_id AND s2.sale_date = s.sale_date
        ), 0) as profit
      FROM sales s WHERE s.store_id = ?
      GROUP BY s.sale_date
      ORDER BY s.sale_date DESC
      LIMIT 14
    `)
    .all(storeId) as { day: string; revenue: number; profit: number }[];

  const dailyExpenses = db
    .prepare(`
      SELECT expense_date as day, COALESCE(SUM(amount), 0) as expenses
      FROM expenses WHERE store_id = ?
      GROUP BY expense_date
      ORDER BY expense_date DESC
      LIMIT 14
    `)
    .all(storeId) as { day: string; expenses: number }[];

  const dayMap = new Map<string, { day: string; revenue: number; profit: number; expenses: number }>();
  for (const r of dailySales) {
    dayMap.set(r.day, { day: r.day, revenue: r.revenue, profit: r.profit, expenses: 0 });
  }
  for (const e of dailyExpenses) {
    const entry = dayMap.get(e.day) ?? { day: e.day, revenue: 0, profit: 0, expenses: 0 };
    entry.expenses = e.expenses;
    dayMap.set(e.day, entry);
  }
  const dailySeries = Array.from(dayMap.values()).sort((a, b) => a.day.localeCompare(b.day));

  res.json({
    kpis: {
      totalRevenue: salesTotals.total_revenue,
      todayRevenue: salesTotals.today_revenue,
      monthRevenue: salesTotals.month_revenue,
      totalCollected: salesTotals.total_paid_sales + paymentsRow.extra_collected,
      totalCogs: profitRow.total_cogs,
      grossMargin: profitRow.gross_margin,
      totalExpenses: expensesRow.total_expenses,
      monthExpenses: expensesRow.month_expenses,
      netProfit: profitRow.gross_margin - expensesRow.total_expenses,
      stockValue: stockStats.stock_value,
      totalStockKg: stockStats.total_stock_kg,
      outOfStockCount: stockStats.out_of_stock_count,
      lowStockCount: stockStats.low_stock_count,
      productCount: stockStats.product_count,
      pendingOrdersCount: pendingOrders.c,
      totalStockVarianceKg: stockVarRow.total_stock_variance_kg,
      totalCashVariance: cashVarRow.total_cash_variance,
      totalLossesKg: lossesRow.total_losses_kg,
      totalLossesValue: lossesRow.total_losses_value,
      customerReceivables: receivablesRow.customer_receivables,
    },
    lowStockProducts,
    recentMovements,
    dailySeries,
  });
});

// ============================================================================
// CATALOGUE PRODUITS, CATÉGORIES, UNITÉS & CONDITIONNEMENTS
// ============================================================================

apiRouter.get('/categories', requireAuth, (req: AuthedRequest, res: Response) => {
  const categories = db
    .prepare('SELECT * FROM categories WHERE store_id = ? ORDER BY name ASC')
    .all(req.user!.activeStoreId);
  res.json({ categories });
});

apiRouter.post('/categories', requireAuth, requirePermission('products.manage'), (req: AuthedRequest, res: Response) => {
  const name = cleanStr(req.body?.name, 100);
  const parentId = req.body?.parentId ? Number(req.body.parentId) : null;
  const description = cleanStr(req.body?.description, 250);
  if (!name) {
    res.status(400).json({ error: 'Nom de catégorie requis.' });
    return;
  }
  const resInsert = db
    .prepare('INSERT INTO categories (store_id, name, parent_id, description) VALUES (?, ?, ?, ?)')
    .run(req.user!.activeStoreId, name, parentId, description);
  const created = db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(resInsert.lastInsertRowid));
  res.status(201).json({ category: created });
});

apiRouter.delete('/categories/:id', requireAuth, requirePermission('products.manage'), (req: AuthedRequest, res: Response) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE products SET category_id = NULL WHERE category_id = ? AND store_id = ?').run(id, req.user!.activeStoreId);
  db.prepare('DELETE FROM categories WHERE id = ? AND store_id = ?').run(id, req.user!.activeStoreId);
  res.json({ ok: true });
});

apiRouter.get('/units', requireAuth, (req: AuthedRequest, res: Response) => {
  const units = db
    .prepare('SELECT * FROM units WHERE store_id = ? ORDER BY is_custom ASC, name ASC')
    .all(req.user!.activeStoreId);
  res.json({ units });
});

apiRouter.post('/units', requireAuth, requirePermission('products.manage'), (req: AuthedRequest, res: Response) => {
  const name = cleanStr(req.body?.name, 60);
  const symbol = cleanStr(req.body?.symbol, 20);
  const conversionToKg = req.body?.conversionToKg !== null && req.body?.conversionToKg !== '' ? asPositiveNum(req.body?.conversionToKg, 1) : null;
  if (!name || !symbol) {
    res.status(400).json({ error: 'Nom et symbole requis.' });
    return;
  }
  const result = db
    .prepare('INSERT INTO units (store_id, name, symbol, conversion_to_kg, is_custom) VALUES (?, ?, ?, ?, 1)')
    .run(req.user!.activeStoreId, name, symbol, conversionToKg);
  const created = db.prepare('SELECT * FROM units WHERE id = ?').get(Number(result.lastInsertRowid));
  res.status(201).json({ unit: created });
});

apiRouter.delete('/units/:id', requireAuth, requirePermission('products.manage'), (req: AuthedRequest, res: Response) => {
  db.prepare('DELETE FROM units WHERE id = ? AND store_id = ? AND is_custom = 1').run(
    Number(req.params.id),
    req.user!.activeStoreId
  );
  res.json({ ok: true });
});

apiRouter.get('/products', requireAuth, requirePermission('products.view'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const products = db
    .prepare(`
      SELECT p.*, c.name as category_name
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.store_id = ?
      ORDER BY p.status ASC, p.name ASC
    `)
    .all(storeId) as Record<string, unknown>[];

  const pkgStmt = db.prepare('SELECT * FROM product_packagings WHERE product_id = ? ORDER BY weight_kg ASC');
  const enriched = products.map((p) => ({
    ...p,
    packagings: pkgStmt.all(Number(p.id)),
  }));
  res.json({ products: enriched });
});

apiRouter.post('/products', requireAuth, requirePermission('products.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const status = req.body?.status === 'archived' ? 'archived' : 'active';
  if (status === 'active') {
    const quotaErr = checkOrgQuota(req.user!.organization_id, 'products');
    if (quotaErr) {
      res.status(403).json({ error: quotaErr });
      return;
    }
  }
  const name = cleanStr(req.body?.name, 140);
  const sku = cleanStr(req.body?.sku, 40).toUpperCase() || `PRD-${Date.now().toString().slice(-5)}`;
  const categoryId = req.body?.category_id ? Number(req.body.category_id) : null;
  const description = cleanStr(req.body?.description, 500);
  const imageUrl = cleanStr(req.body?.image_url, 400);
  const variety = cleanStr(req.body?.variety, 80);
  const baseUnit = cleanStr(req.body?.base_unit, 30) || 'kg';
  const defaultPackaging = cleanStr(req.body?.default_packaging, 80) || 'Carton';
  const kgPerCarton = asPositiveNum(req.body?.kg_per_carton, 20) || 20;
  const purchasePriceKg = asPositiveNum(req.body?.purchase_price_kg, 0);
  const salePriceKg = asPositiveNum(req.body?.sale_price_kg, 0);
  const salePriceCarton = asPositiveNum(req.body?.sale_price_carton, salePriceKg * kgPerCarton);
  const initialStockKg = asPositiveNum(req.body?.stock_kg, 0);
  const alertThresholdKg = asPositiveNum(req.body?.alert_threshold_kg, 40);

  if (!name) {
    res.status(400).json({ error: 'Le nom du produit est obligatoire.' });
    return;
  }

  try {
    db.exec('BEGIN IMMEDIATE');
    const result = db
      .prepare(`
        INSERT INTO products (
          store_id, name, sku, category_id, description, image_url, variety,
          base_unit, default_packaging, kg_per_carton, purchase_price_kg,
          sale_price_kg, sale_price_carton, stock_kg, alert_threshold_kg, status, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
      `)
      .run(
        storeId, name, sku, categoryId, description, imageUrl, variety,
        baseUnit, defaultPackaging, kgPerCarton, purchasePriceKg,
        salePriceKg, salePriceCarton, initialStockKg, alertThresholdKg, status
      );
    const productId = Number(result.lastInsertRowid);

    const insertPkg = db.prepare(
      'INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price) VALUES (?, ?, ?, ?, ?, ?)'
    );

    const customPackagings = Array.isArray(req.body?.packagings) ? req.body.packagings : [];
    if (customPackagings.length > 0) {
      for (const pkg of customPackagings) {
        const lbl = cleanStr(pkg?.label, 80);
        const unitType = cleanStr(pkg?.unit_type, 40) || 'Unité';
        const weightKg = asPositiveNum(pkg?.weight_kg, 1) || 1;
        const sPrice = asPositiveNum(pkg?.sale_price, salePriceKg * weightKg);
        const pPrice = asPositiveNum(pkg?.purchase_price, purchasePriceKg * weightKg);
        if (lbl) insertPkg.run(productId, lbl, unitType, weightKg, sPrice, pPrice);
      }
    } else {
      insertPkg.run(productId, 'Kilogramme', 'kg', 1, salePriceKg, purchasePriceKg);
      insertPkg.run(productId, `${defaultPackaging} ${kgPerCarton} kg`, defaultPackaging, kgPerCarton, salePriceCarton, purchasePriceKg * kgPerCarton);
    }

    if (initialStockKg > 0) {
      db.prepare(`
        INSERT INTO stock_movements (
          store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
          quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
          stock_before_kg, stock_after_kg, motif, reference_id, user_id, user_name, is_demo
        ) VALUES (?, ?, ?, 'entry', ?, 'kg', ?, ?, ?, ?, ?, 0, 0, ?, 'Stock initial à la création', 'INIT', ?, ?, 0)
      `).run(
        storeId, todayISO(), productId, initialStockKg, initialStockKg, initialStockKg,
        purchasePriceKg, salePriceKg, initialStockKg * purchasePriceKg, initialStockKg,
        req.user!.id, req.user!.full_name
      );
    }

    logAudit(storeId, req.user, 'CREATE_PRODUCT', 'product', productId, `Création produit ${name} (${sku})`);
    db.exec('COMMIT');

    const created = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as Record<string, unknown>;
    const packagings = db.prepare('SELECT * FROM product_packagings WHERE product_id = ?').all(productId);
    res.status(201).json({ product: { ...created, packagings } });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur création produit.' });
  }
});

apiRouter.put('/products/:id', requireAuth, requirePermission('products.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ? AND store_id = ?').get(id, storeId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Produit introuvable.' });
    return;
  }

  const name = cleanStr(req.body?.name, 140) || String(existing.name);
  const sku = cleanStr(req.body?.sku, 40).toUpperCase() || String(existing.sku);
  const categoryId: number | null =
    req.body?.category_id !== undefined
      ? req.body.category_id
        ? Number(req.body.category_id)
        : null
      : existing.category_id !== null && existing.category_id !== undefined
      ? Number(existing.category_id)
      : null;
  const description = req.body?.description !== undefined ? cleanStr(req.body.description, 500) : String(existing.description ?? '');
  const imageUrl = req.body?.image_url !== undefined ? cleanStr(req.body.image_url, 400) : String(existing.image_url ?? '');
  const variety = req.body?.variety !== undefined ? cleanStr(req.body.variety, 80) : String(existing.variety ?? '');
  const defaultPackaging = cleanStr(req.body?.default_packaging, 80) || String(existing.default_packaging);
  const kgPerCarton = req.body?.kg_per_carton !== undefined ? asPositiveNum(req.body.kg_per_carton, 20) || 20 : Number(existing.kg_per_carton);
  const purchasePriceKg = req.body?.purchase_price_kg !== undefined ? asPositiveNum(req.body.purchase_price_kg, 0) : Number(existing.purchase_price_kg);
  const salePriceKg = req.body?.sale_price_kg !== undefined ? asPositiveNum(req.body.sale_price_kg, 0) : Number(existing.sale_price_kg);
  const salePriceCarton = req.body?.sale_price_carton !== undefined ? asPositiveNum(req.body.sale_price_carton, 0) : Number(existing.sale_price_carton);
  const alertThresholdKg = req.body?.alert_threshold_kg !== undefined ? asPositiveNum(req.body.alert_threshold_kg, 40) : Number(existing.alert_threshold_kg);
  const status = req.body?.status === 'archived' ? 'archived' : 'active';

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`
      UPDATE products SET
        name = ?, sku = ?, category_id = ?, description = ?, image_url = ?, variety = ?,
        default_packaging = ?, kg_per_carton = ?, purchase_price_kg = ?, sale_price_kg = ?,
        sale_price_carton = ?, alert_threshold_kg = ?, status = ?
      WHERE id = ? AND store_id = ?
    `).run(
      name, sku, categoryId, description, imageUrl, variety,
      defaultPackaging, kgPerCarton, purchasePriceKg, salePriceKg,
      salePriceCarton, alertThresholdKg, status, id, storeId
    );

    if (Array.isArray(req.body?.packagings)) {
      db.prepare('DELETE FROM product_packagings WHERE product_id = ?').run(id);
      const insertPkg = db.prepare(
        'INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price) VALUES (?, ?, ?, ?, ?, ?)'
      );
      for (const pkg of req.body.packagings) {
        const lbl = cleanStr(pkg?.label, 80);
        const unitType = cleanStr(pkg?.unit_type, 40) || 'Unité';
        const weightKg = asPositiveNum(pkg?.weight_kg, 1) || 1;
        const sPrice = asPositiveNum(pkg?.sale_price, salePriceKg * weightKg);
        const pPrice = asPositiveNum(pkg?.purchase_price, purchasePriceKg * weightKg);
        if (lbl) insertPkg.run(id, lbl, unitType, weightKg, sPrice, pPrice);
      }
    }

    logAudit(storeId, req.user, 'UPDATE_PRODUCT', 'product', id, `Mise à jour produit ${name}`);
    db.exec('COMMIT');

    const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown>;
    const packagings = db.prepare('SELECT * FROM product_packagings WHERE product_id = ?').all(id);
    res.json({ product: { ...updated, packagings } });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour produit.' });
  }
});

// ============================================================================
// STOCKS & MOUVEMENTS + INVENTAIRE PHYSIQUE
// ============================================================================

apiRouter.get('/stocks/movements', requireAuth, requirePermission('stocks.view'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const productId = req.query.productId ? Number(req.query.productId) : null;
  const type = typeof req.query.type === 'string' && req.query.type !== 'all' ? req.query.type : null;
  const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : null;
  const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : null;

  let sql = `
    SELECT m.*, p.name as product_name, p.sku as product_sku, p.kg_per_carton
    FROM stock_movements m
    JOIN products p ON p.id = m.product_id
    WHERE m.store_id = ?
  `;
  const params: (string | number)[] = [storeId];

  if (productId) {
    sql += ' AND m.product_id = ?';
    params.push(productId);
  }
  if (type) {
    sql += ' AND m.movement_type = ?';
    params.push(type);
  }
  if (startDate) {
    sql += ' AND m.movement_date >= ?';
    params.push(startDate);
  }
  if (endDate) {
    sql += ' AND m.movement_date <= ?';
    params.push(endDate);
  }
  sql += ' ORDER BY m.movement_date DESC, m.id DESC LIMIT 500';

  const movements = db.prepare(sql).all(...params);
  res.json({ movements });
});

apiRouter.post('/stocks/movements', requireAuth, requirePermission('stocks.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const productId = Number(req.body?.productId);
  const movementType = cleanStr(req.body?.movementType, 30);
  const movementDate = cleanStr(req.body?.movementDate, 20) || todayISO();
  const quantityInput = asNum(req.body?.quantityInput, 0);
  const unitLabel = cleanStr(req.body?.unitLabel, 40) || 'kg';
  const conversionFactor = asPositiveNum(req.body?.conversionFactor, 1) || 1;
  const unitCostKgInput = req.body?.unitCostKg !== undefined && req.body?.unitCostKg !== '' ? asPositiveNum(req.body.unitCostKg, 0) : null;
  const motif = cleanStr(req.body?.motif, 250);

  const allowedTypes = ['entry', 'exit', 'return', 'loss', 'damaged', 'correction'];
  if (!allowedTypes.includes(movementType)) {
    res.status(400).json({ error: 'Type de mouvement invalide.' });
    return;
  }
  if (!motif) {
    res.status(400).json({ error: 'Veuillez indiquer un motif pour ce mouvement.' });
    return;
  }

  const product = db.prepare('SELECT * FROM products WHERE id = ? AND store_id = ?').get(productId, storeId) as
    | {
        id: number;
        name: string;
        stock_kg: number;
        purchase_price_kg: number;
        sale_price_kg: number;
      }
    | undefined;
  if (!product) {
    res.status(404).json({ error: 'Produit introuvable.' });
    return;
  }

  const rawKg = Math.abs(quantityInput) * conversionFactor;
  if (rawKg <= 0) {
    res.status(400).json({ error: 'La quantité doit être supérieure à zéro.' });
    return;
  }

  let signedKg = rawKg;
  if (movementType === 'exit' || movementType === 'loss' || movementType === 'damaged') {
    signedKg = -rawKg;
  } else if (movementType === 'correction') {
    signedKg = quantityInput >= 0 ? rawKg : -rawKg;
  }

  const stockBefore = product.stock_kg;
  const stockAfter = stockBefore + signedKg;

  if (stockAfter < 0) {
    res.status(400).json({
      error: `Stock insuffisant pour ${product.name} (disponible : ${stockBefore.toFixed(2)} kg, demandé : ${Math.abs(signedKg).toFixed(2)} kg).`,
    });
    return;
  }

  const unitCostKg = unitCostKgInput !== null ? unitCostKgInput : product.purchase_price_kg;

  db.exec('BEGIN IMMEDIATE');
  try {
    // Weighted average cost update on stock entry
    let nextPurchaseCost = product.purchase_price_kg;
    if (movementType === 'entry' && unitCostKg > 0) {
      if (stockBefore > 0) {
        nextPurchaseCost = Math.round(((stockBefore * product.purchase_price_kg) + (rawKg * unitCostKg)) / stockAfter);
      } else {
        nextPurchaseCost = unitCostKg;
      }
    }

    db.prepare('UPDATE products SET stock_kg = ?, purchase_price_kg = ? WHERE id = ? AND store_id = ?').run(
      stockAfter,
      nextPurchaseCost,
      productId,
      storeId
    );

    const insertRes = db
      .prepare(`
        INSERT INTO stock_movements (
          store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
          quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
          stock_before_kg, stock_after_kg, motif, reference_id, user_id, user_name, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, '', ?, ?, 0)
      `)
      .run(
        storeId, movementDate, productId, movementType, quantityInput, unitLabel,
        rawKg, signedKg, unitCostKg, product.sale_price_kg, rawKg * unitCostKg,
        stockBefore, stockAfter, motif, req.user!.id, req.user!.full_name
      );

    logAudit(storeId, req.user, `STOCK_${movementType.toUpperCase()}`, 'product', productId, `${signedKg >= 0 ? '+' : ''}${signedKg} kg (${motif})`);
    db.exec('COMMIT');

    const movement = db.prepare('SELECT * FROM stock_movements WHERE id = ?').get(Number(insertRes.lastInsertRowid));
    res.status(201).json({ movement, stockAfter });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur mouvement de stock.' });
  }
});

apiRouter.post('/stocks/inventory', requireAuth, requirePermission('stocks.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const productId = Number(req.body?.productId);
  const physicalStockKg = asPositiveNum(req.body?.physicalStockKg, -1);
  const inventoryDate = cleanStr(req.body?.inventoryDate, 20) || todayISO();
  const motif = cleanStr(req.body?.motif, 250) || 'Inventaire physique contradictoire';
  const applyAdjustment = req.body?.applyAdjustment !== false;

  if (physicalStockKg < 0) {
    res.status(400).json({ error: 'Le stock physique doit être supérieur ou égal à zéro.' });
    return;
  }

  const product = db.prepare('SELECT * FROM products WHERE id = ? AND store_id = ?').get(productId, storeId) as
    | { id: number; name: string; stock_kg: number; purchase_price_kg: number; sale_price_kg: number }
    | undefined;
  if (!product) {
    res.status(404).json({ error: 'Produit introuvable.' });
    return;
  }

  // Convention claire : Écart = Stock Physique - Stock Théorique (négatif = manquant, positif = surplus)
  const theoretical = product.stock_kg;
  const variance = Number((physicalStockKg - theoretical).toFixed(3));
  const stockAfter = applyAdjustment ? physicalStockKg : theoretical;

  db.exec('BEGIN IMMEDIATE');
  try {
    if (applyAdjustment) {
      db.prepare('UPDATE products SET stock_kg = ? WHERE id = ? AND store_id = ?').run(stockAfter, productId, storeId);
    }

    const resMove = db
      .prepare(`
        INSERT INTO stock_movements (
          store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
          quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
          stock_before_kg, stock_after_kg, physical_stock_kg, variance_kg, motif, reference_id,
          user_id, user_name, is_demo
        ) VALUES (?, ?, ?, 'inventory', ?, 'kg', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'INV', ?, ?, 0)
      `)
      .run(
        storeId, inventoryDate, productId, physicalStockKg, Math.abs(variance),
        applyAdjustment ? variance : 0, product.purchase_price_kg, product.sale_price_kg,
        Math.abs(variance) * product.purchase_price_kg, theoretical, stockAfter,
        physicalStockKg, variance, motif, req.user!.id, req.user!.full_name
      );

    logAudit(storeId, req.user, 'PHYSICAL_INVENTORY', 'product', productId, `Théorique: ${theoretical} kg, Physique: ${physicalStockKg} kg, Écart: ${variance} kg`);
    db.exec('COMMIT');

    const movement = db.prepare('SELECT * FROM stock_movements WHERE id = ?').get(Number(resMove.lastInsertRowid));
    res.status(201).json({ movement, theoretical, physicalStockKg, variance, stockAfter });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur inventaire.' });
  }
});

// ============================================================================
// FOURNISSEURS & COMMANDES / APPROVISIONNEMENTS
// ============================================================================

apiRouter.get('/suppliers', requireAuth, (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const suppliers = db
    .prepare(`
      SELECT s.*,
        COALESCE((SELECT COUNT(*) FROM orders o WHERE o.supplier_id = s.id AND o.store_id = s.store_id), 0) as orders_count,
        COALESCE((SELECT SUM(o.total_amount) FROM orders o WHERE o.supplier_id = s.id AND o.store_id = s.store_id), 0) as total_ordered_amount,
        COALESCE((SELECT SUM(o.paid_amount) FROM orders o WHERE o.supplier_id = s.id AND o.store_id = s.store_id), 0) as total_paid,
        COALESCE((SELECT SUM(o.balance_due) FROM orders o WHERE o.supplier_id = s.id AND o.store_id = s.store_id), 0) as balance_due,
        COALESCE((SELECT SUM(oi.total_kg_ordered) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.supplier_id = s.id AND o.store_id = s.store_id), 0) as total_kg_ordered,
        COALESCE((SELECT SUM(oi.qty_kg_received) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.supplier_id = s.id AND o.store_id = s.store_id), 0) as total_kg_received,
        (SELECT MAX(o.order_date) FROM orders o WHERE o.supplier_id = s.id AND o.store_id = s.store_id) as last_order_date
      FROM suppliers s
      WHERE s.store_id = ?
      ORDER BY s.name ASC
    `)
    .all(storeId);
  const payments = db
    .prepare(`
      SELECT sp.*, s.name as supplier_name
      FROM supplier_payments sp
      JOIN suppliers s ON s.id = sp.supplier_id
      WHERE sp.store_id = ?
      ORDER BY sp.payment_date DESC, sp.id DESC
      LIMIT 100
    `)
    .all(storeId);
  res.json({ suppliers, payments });
});

apiRouter.post('/suppliers', requireAuth, requirePermission('orders.manage'), (req: AuthedRequest, res: Response) => {
  const name = cleanStr(req.body?.name, 140);
  const phone = cleanStr(req.body?.phone, 50);
  const email = cleanStr(req.body?.email, 140);
  const notes = cleanStr(req.body?.notes, 300);
  if (!name) {
    res.status(400).json({ error: 'Nom du fournisseur requis.' });
    return;
  }
  const result = db
    .prepare('INSERT INTO suppliers (store_id, name, phone, email, notes) VALUES (?, ?, ?, ?, ?)')
    .run(req.user!.activeStoreId, name, phone, email, notes);
  const created = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(Number(result.lastInsertRowid));
  res.status(201).json({ supplier: created });
});

apiRouter.put('/suppliers/:id', requireAuth, requirePermission('orders.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM suppliers WHERE id = ? AND store_id = ?').get(id, storeId);
  if (!existing) {
    res.status(404).json({ error: 'Fournisseur introuvable.' });
    return;
  }
  const name = cleanStr(req.body?.name, 140);
  const phone = cleanStr(req.body?.phone, 50);
  const email = cleanStr(req.body?.email, 140);
  const notes = cleanStr(req.body?.notes, 300);
  if (!name) {
    res.status(400).json({ error: 'Nom du fournisseur requis.' });
    return;
  }
  db.prepare('UPDATE suppliers SET name = ?, phone = ?, email = ?, notes = ? WHERE id = ? AND store_id = ?').run(
    name, phone, email, notes, id, storeId
  );
  const updated = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
  res.json({ supplier: updated });
});

apiRouter.get('/suppliers/:id/ledger', requireAuth, requirePermission('orders.view'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const supplierId = Number(req.params.id);
  const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ? AND store_id = ?').get(supplierId, storeId);
  if (!supplier) {
    res.status(404).json({ error: 'Fournisseur introuvable.' });
    return;
  }
  const orders = db
    .prepare('SELECT * FROM orders WHERE store_id = ? AND supplier_id = ? ORDER BY order_date DESC, id DESC')
    .all(storeId, supplierId) as Record<string, unknown>[];
  const itemStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
  const payments = db
    .prepare('SELECT * FROM supplier_payments WHERE store_id = ? AND supplier_id = ? ORDER BY payment_date DESC, id DESC')
    .all(storeId, supplierId);
  res.json({
    supplier,
    orders: orders.map((o) => ({ ...o, items: itemStmt.all(Number(o.id)) })),
    payments,
  });
});

apiRouter.post('/suppliers/:id/payments', requireAuth, requirePermission('orders.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const supplierId = Number(req.params.id);
  const amount = asPositiveNum(req.body?.amount, 0);
  const paymentMethod = cleanStr(req.body?.paymentMethod, 60) || 'Virement bancaire';
  const paymentDate = cleanStr(req.body?.paymentDate, 20) || todayISO();
  const notes = cleanStr(req.body?.notes, 250) || 'Règlement fournisseur';

  if (amount <= 0) {
    res.status(400).json({ error: 'Montant de règlement invalide.' });
    return;
  }
  const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ? AND store_id = ?').get(supplierId, storeId) as
    | { id: number; name: string }
    | undefined;
  if (!supplier) {
    res.status(404).json({ error: 'Fournisseur introuvable.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    let remaining = amount;
    const unpaidOrders = db
      .prepare('SELECT id, paid_amount, balance_due FROM orders WHERE supplier_id = ? AND store_id = ? AND balance_due > 0 ORDER BY order_date ASC, id ASC')
      .all(supplierId, storeId) as { id: number; paid_amount: number; balance_due: number }[];

    for (const o of unpaidOrders) {
      if (remaining <= 0) break;
      const applied = Math.min(remaining, o.balance_due);
      const nextPaid = o.paid_amount + applied;
      const nextDue = o.balance_due - applied;
      const nextStatus = nextDue === 0 ? 'paid' : 'partial';
      db.prepare('UPDATE orders SET paid_amount = ?, balance_due = ?, payment_status = ? WHERE id = ?').run(
        nextPaid, nextDue, nextStatus, o.id
      );
      remaining -= applied;
    }

    const resPay = db
      .prepare(`
        INSERT INTO supplier_payments (store_id, supplier_id, payment_date, amount, payment_method, notes, user_id, user_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(storeId, supplierId, paymentDate, amount, paymentMethod, notes, req.user!.id, req.user!.full_name);

    logAudit(storeId, req.user, 'SUPPLIER_PAYMENT', 'supplier', supplierId, `Règlement ${amount} à ${supplier.name}`);
    db.exec('COMMIT');
    const payment = db.prepare('SELECT * FROM supplier_payments WHERE id = ?').get(Number(resPay.lastInsertRowid));
    res.status(201).json({ payment });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur règlement fournisseur.' });
  }
});

apiRouter.get('/orders', requireAuth, requirePermission('orders.view'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const orders = db
    .prepare('SELECT * FROM orders WHERE store_id = ? ORDER BY order_date DESC, id DESC')
    .all(storeId) as Record<string, unknown>[];
  const itemStmt = db.prepare('SELECT * FROM order_items WHERE order_id = ?');
  res.json({
    orders: orders.map((o) => ({
      ...o,
      items: itemStmt.all(Number(o.id)),
    })),
  });
});

apiRouter.post('/orders', requireAuth, requirePermission('orders.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const supplierId = req.body?.supplierId ? Number(req.body.supplierId) : null;
  let supplierName = cleanStr(req.body?.supplierName, 140);
  const orderDate = cleanStr(req.body?.orderDate, 20) || todayISO();
  const expectedDate = cleanStr(req.body?.expectedDate, 20);
  const notes = cleanStr(req.body?.notes, 300);
  const items = Array.isArray(req.body?.items) ? req.body.items : [];

  if (supplierId && !supplierName) {
    const s = db.prepare('SELECT name FROM suppliers WHERE id = ? AND store_id = ?').get(supplierId, storeId) as { name: string } | undefined;
    if (s) supplierName = s.name;
  }
  if (!supplierName) supplierName = 'Fournisseur standard';

  if (items.length === 0) {
    res.status(400).json({ error: 'Ajoutez au moins un produit à la commande.' });
    return;
  }

  const orderNumber = `CMD-${orderDate.slice(0, 4)}-${Math.floor(100 + Math.random() * 900)}${Date.now().toString().slice(-2)}`;

  db.exec('BEGIN IMMEDIATE');
  try {
    const orderRes = db
      .prepare(`
        INSERT INTO orders (store_id, order_number, supplier_id, supplier_name, order_date, expected_date, status, total_amount, paid_amount, balance_due, payment_status, notes, user_id, is_demo)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 0, 0, 'paid', ?, ?, 0)
      `)
      .run(storeId, orderNumber, supplierId, supplierName, orderDate, expectedDate, notes, req.user!.id);

    const orderId = Number(orderRes.lastInsertRowid);
    let totalAmount = 0;

    const insertItem = db.prepare(`
      INSERT INTO order_items (
        order_id, product_id, product_name, packaging_label, cartons_ordered, kg_per_carton,
        extra_kg, sachets_qty, total_kg_ordered, purchase_price_carton, purchase_cost_kg,
        sale_price_kg, sale_price_carton, line_total, qty_kg_received, variance_kg
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
    `);

    for (const raw of items) {
      const productId = Number(raw.productId);
      const prod = db.prepare('SELECT * FROM products WHERE id = ? AND store_id = ?').get(productId, storeId) as
        | { id: number; name: string; default_packaging: string; kg_per_carton: number; sale_price_kg: number; sale_price_carton: number }
        | undefined;
      if (!prod) {
        throw new Error(`Produit #${productId} introuvable.`);
      }

      const cartonsOrdered = asPositiveNum(raw.cartonsOrdered, 0);
      const kgPerCarton = asPositiveNum(raw.kgPerCarton, prod.kg_per_carton) || prod.kg_per_carton || 20;
      const extraKg = asPositiveNum(raw.extraKg, 0);
      const sachetsQty = asPositiveNum(raw.sachetsQty, 0);
      const totalKgOrdered = Number((cartonsOrdered * kgPerCarton + extraKg).toFixed(3));
      if (totalKgOrdered <= 0) {
        throw new Error(`Quantité invalide pour ${prod.name}.`);
      }

      const purchasePriceCarton = asPositiveNum(raw.purchasePriceCarton, 0);
      const lineTotal = raw.lineTotal !== undefined && Number(raw.lineTotal) > 0
        ? asPositiveNum(raw.lineTotal, 0)
        : Math.round(cartonsOrdered * purchasePriceCarton + (extraKg * (purchasePriceCarton / kgPerCarton)));
      const purchaseCostKg = totalKgOrdered > 0 ? Math.round(lineTotal / totalKgOrdered) : 0;
      const salePriceKg = asPositiveNum(raw.salePriceKg, prod.sale_price_kg);
      const salePriceCarton = asPositiveNum(raw.salePriceCarton, prod.sale_price_carton);

      totalAmount += lineTotal;
      insertItem.run(
        orderId, prod.id, prod.name, cleanStr(raw.packagingLabel, 60) || prod.default_packaging,
        cartonsOrdered, kgPerCarton, extraKg, sachetsQty, totalKgOrdered,
        purchasePriceCarton, purchaseCostKg, salePriceKg, salePriceCarton, lineTotal
      );
    }

    const paidAmount = req.body?.paidAmount !== undefined && req.body?.paidAmount !== ''
      ? Math.min(totalAmount, asPositiveNum(req.body.paidAmount, totalAmount))
      : totalAmount;
    const balanceDue = Math.max(0, totalAmount - paidAmount);
    const paymentStatus = balanceDue === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'credit';

    db.prepare('UPDATE orders SET total_amount = ?, paid_amount = ?, balance_due = ?, payment_status = ? WHERE id = ?').run(
      totalAmount, paidAmount, balanceDue, paymentStatus, orderId
    );
    logAudit(storeId, req.user, 'CREATE_ORDER', 'order', orderId, `Commande ${orderNumber} (${totalAmount})`);
    db.exec('COMMIT');

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown>;
    const savedItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
    res.status(201).json({ order: { ...order, items: savedItems } });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur création commande.' });
  }
});

apiRouter.post('/orders/:id/receive', requireAuth, requirePermission('orders.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const orderId = Number(req.params.id);
  const receivedDate = cleanStr(req.body?.receivedDate, 20) || todayISO();
  const receivedItems = Array.isArray(req.body?.items) ? req.body.items : [];

  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND store_id = ?').get(orderId, storeId) as
    | { id: number; order_number: string; status: string }
    | undefined;
  if (!order) {
    res.status(404).json({ error: 'Commande introuvable.' });
    return;
  }
  if (order.status === 'received' || order.status === 'cancelled') {
    res.status(400).json({ error: 'Cette commande a déjà été clôturée.' });
    return;
  }

  const dbItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId) as {
    id: number;
    product_id: number;
    product_name: string;
    total_kg_ordered: number;
    purchase_cost_kg: number;
    sale_price_kg: number;
    sale_price_carton: number;
    qty_kg_received: number;
  }[];

  const qtyMap = new Map<number, number>();
  for (const ri of receivedItems) {
    qtyMap.set(Number(ri.itemId), asPositiveNum(ri.qtyKgReceived, 0));
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    let anyPartial = false;

    for (const item of dbItems) {
      const qtyReceivedNow = qtyMap.has(item.id) ? qtyMap.get(item.id)! : Math.max(0, item.total_kg_ordered - item.qty_kg_received);
      const totalReceived = item.qty_kg_received + qtyReceivedNow;
      const variance = Number((totalReceived - item.total_kg_ordered).toFixed(3));
      if (totalReceived < item.total_kg_ordered) anyPartial = true;

      db.prepare('UPDATE order_items SET qty_kg_received = ?, variance_kg = ? WHERE id = ?').run(
        totalReceived,
        variance,
        item.id
      );

      if (qtyReceivedNow > 0) {
        const prod = db.prepare('SELECT * FROM products WHERE id = ? AND store_id = ?').get(item.product_id, storeId) as {
          id: number;
          stock_kg: number;
          purchase_price_kg: number;
          sale_price_kg: number;
        };

        const beforeKg = prod.stock_kg;
        const afterKg = beforeKg + qtyReceivedNow;
        const nextCost =
          item.purchase_cost_kg > 0
            ? beforeKg > 0
              ? Math.round(((beforeKg * prod.purchase_price_kg) + (qtyReceivedNow * item.purchase_cost_kg)) / afterKg)
              : item.purchase_cost_kg
            : prod.purchase_price_kg;

        db.prepare('UPDATE products SET stock_kg = ?, purchase_price_kg = ?, sale_price_kg = ?, sale_price_carton = ? WHERE id = ?').run(
          afterKg,
          nextCost,
          item.sale_price_kg > 0 ? item.sale_price_kg : prod.sale_price_kg,
          item.sale_price_carton > 0 ? item.sale_price_carton : 0,
          prod.id
        );

        db.prepare(`
          INSERT INTO stock_movements (
            store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
            quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
            stock_before_kg, stock_after_kg, motif, reference_id, user_id, user_name, is_demo
          ) VALUES (?, ?, ?, 'entry', ?, 'kg', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 0)
        `).run(
          storeId, receivedDate, prod.id, qtyReceivedNow, qtyReceivedNow, qtyReceivedNow,
          item.purchase_cost_kg || nextCost, item.sale_price_kg || prod.sale_price_kg,
          qtyReceivedNow * (item.purchase_cost_kg || nextCost), beforeKg, afterKg,
          `Réception commande ${order.order_number}${variance !== 0 ? ` (écart ${variance > 0 ? '+' : ''}${variance} kg)` : ''}`,
          order.order_number, req.user!.id, req.user!.full_name
        );
      }
    }

    const nextStatus = anyPartial ? 'partial' : 'received';
    db.prepare('UPDATE orders SET status = ?, received_date = ? WHERE id = ?').run(nextStatus, receivedDate, orderId);
    logAudit(storeId, req.user, 'RECEIVE_ORDER', 'order', orderId, `Réception commande ${order.order_number} -> ${nextStatus}`);
    db.exec('COMMIT');

    const updatedOrder = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown>;
    const updatedItems = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId);
    res.json({ order: { ...updatedOrder, items: updatedItems } });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur réception commande.' });
  }
});

// ============================================================================
// CAISSE & VENTES (POS)
// ============================================================================

apiRouter.get('/payment-methods', requireAuth, (req: AuthedRequest, res: Response) => {
  const methods = db
    .prepare('SELECT * FROM payment_methods WHERE store_id = ? AND is_active = 1 ORDER BY id ASC')
    .all(req.user!.activeStoreId);
  res.json({ paymentMethods: methods });
});

apiRouter.get('/sales', requireAuth, requirePermission('sales.view'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const sales = db
    .prepare('SELECT * FROM sales WHERE store_id = ? ORDER BY sale_date DESC, id DESC LIMIT 200')
    .all(storeId) as Record<string, unknown>[];
  const itemStmt = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?');
  res.json({
    sales: sales.map((s) => ({
      ...s,
      items: itemStmt.all(Number(s.id)),
    })),
  });
});

apiRouter.post('/sales', requireAuth, requirePermission('sales.pos'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const saleDate = cleanStr(req.body?.saleDate, 20) || todayISO();
  const customerId = req.body?.customerId ? Number(req.body.customerId) : null;
  let customerName = cleanStr(req.body?.customerName, 140) || 'Client comptoir';
  const paymentMethod = cleanStr(req.body?.paymentMethod, 60) || 'Espèces';
  const discountAmount = asPositiveNum(req.body?.discountAmount, 0);
  const notes = cleanStr(req.body?.notes, 300);
  const items = Array.isArray(req.body?.items) ? req.body.items : [];

  if (items.length === 0) {
    res.status(400).json({ error: 'Le panier de vente est vide.' });
    return;
  }

  if (customerId) {
    const cust = db.prepare('SELECT name FROM customers WHERE id = ? AND store_id = ?').get(customerId, storeId) as
      | { name: string }
      | undefined;
    if (cust) customerName = cust.name;
  }

  const receiptNumber = `VNT-${saleDate.replace(/-/g, '').slice(2)}-${Date.now().toString().slice(-4)}`;

  db.exec('BEGIN IMMEDIATE');
  try {
    let subtotal = 0;
    const preparedLines: {
      productId: number;
      productName: string;
      qtyInput: number;
      unitLabel: string;
      qtyKg: number;
      unitPriceSold: number;
      unitCostKg: number;
      lineTotal: number;
      lineCost: number;
      lineProfit: number;
      stockBefore: number;
      stockAfter: number;
    }[] = [];

    for (const raw of items) {
      const productId = Number(raw.productId);
      const prod = db.prepare('SELECT * FROM products WHERE id = ? AND store_id = ?').get(productId, storeId) as
        | { id: number; name: string; stock_kg: number; purchase_price_kg: number; sale_price_kg: number }
        | undefined;
      if (!prod) throw new Error(`Produit #${productId} introuvable.`);

      const qtyInput = asPositiveNum(raw.quantityInput, 0);
      const unitLabel = cleanStr(raw.unitLabel, 60) || 'kg';
      const weightPerUnitKg = asPositiveNum(raw.weightPerUnitKg, 1) || 1;
      const qtyKg = Number((qtyInput * weightPerUnitKg).toFixed(3));
      if (qtyKg <= 0) throw new Error(`Quantité invalide pour ${prod.name}.`);

      if (prod.stock_kg < qtyKg) {
        throw new Error(`Stock insuffisant pour ${prod.name} (disponible : ${prod.stock_kg.toFixed(2)} kg).`);
      }

      const unitPriceSold = asPositiveNum(raw.unitPrice, prod.sale_price_kg * weightPerUnitKg);
      const lineTotal = Math.round(qtyInput * unitPriceSold);
      const lineCost = Math.round(qtyKg * prod.purchase_price_kg);
      const lineProfit = lineTotal - lineCost;

      subtotal += lineTotal;
      preparedLines.push({
        productId: prod.id,
        productName: prod.name,
        qtyInput,
        unitLabel,
        qtyKg,
        unitPriceSold,
        unitCostKg: prod.purchase_price_kg,
        lineTotal,
        lineCost,
        lineProfit,
        stockBefore: prod.stock_kg,
        stockAfter: Number((prod.stock_kg - qtyKg).toFixed(3)),
      });
    }

    const totalAmount = Math.max(0, subtotal - discountAmount);
    const paidAmountRaw = req.body?.paidAmount !== undefined ? asPositiveNum(req.body.paidAmount, totalAmount) : totalAmount;
    const paidAmount = Math.min(totalAmount, paidAmountRaw);
    const balanceDue = Math.max(0, totalAmount - paidAmount);
    const paymentStatus = balanceDue === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'credit';

    if (balanceDue > 0 && !customerId) {
      throw new Error('Veuillez sélectionner un client enregistré pour valider une vente à crédit ou paiement partiel.');
    }

    const saleRes = db
      .prepare(`
        INSERT INTO sales (
          store_id, receipt_number, sale_date, customer_id, customer_name, payment_method,
          subtotal, discount_amount, total_amount, paid_amount, balance_due, payment_status,
          notes, user_id, user_name, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
      `)
      .run(
        storeId, receiptNumber, saleDate, customerId, customerName, paymentMethod,
        subtotal, discountAmount, totalAmount, paidAmount, balanceDue, paymentStatus,
        notes, req.user!.id, req.user!.full_name
      );
    const saleId = Number(saleRes.lastInsertRowid);

    const insertItem = db.prepare(`
      INSERT INTO sale_items (sale_id, product_id, product_name, quantity_input, unit_label, quantity_kg, unit_price_sold, unit_cost_kg, line_total, line_cost, line_profit)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateStock = db.prepare('UPDATE products SET stock_kg = ? WHERE id = ? AND store_id = ?');
    const insertMove = db.prepare(`
      INSERT INTO stock_movements (
        store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
        quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
        stock_before_kg, stock_after_kg, motif, reference_id, user_id, user_name, is_demo
      ) VALUES (?, ?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `);

    for (const line of preparedLines) {
      insertItem.run(
        saleId, line.productId, line.productName, line.qtyInput, line.unitLabel,
        line.qtyKg, line.unitPriceSold, line.unitCostKg, line.lineTotal, line.lineCost, line.lineProfit
      );
      updateStock.run(line.stockAfter, line.productId, storeId);
      insertMove.run(
        storeId, saleDate, line.productId, line.qtyInput, line.unitLabel,
        line.qtyKg, -line.qtyKg, line.unitCostKg, Math.round(line.lineTotal / line.qtyKg),
        line.lineCost, line.lineTotal, line.stockBefore, line.stockAfter,
        `Vente ${receiptNumber} (${customerName})`, receiptNumber, req.user!.id, req.user!.full_name
      );
    }

    logAudit(storeId, req.user, 'CREATE_SALE', 'sale', saleId, `Vente ${receiptNumber} : ${totalAmount} FCFA (${paymentStatus})`);
    db.exec('COMMIT');

    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(saleId) as Record<string, unknown>;
    const savedItems = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?').all(saleId);
    res.status(201).json({ sale: { ...sale, items: savedItems } });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur lors de la vente.' });
  }
});

// ============================================================================
// CLIENTS & CRÉDITS (MODULE AMÉLIORATION)
// ============================================================================

apiRouter.get('/customers', requireAuth, requirePermission('customers.view'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const customers = db
    .prepare(`
      SELECT c.*,
        COALESCE((SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id AND s.store_id = c.store_id), 0) as sales_count,
        COALESCE((SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id AND s.store_id = c.store_id AND s.balance_due > 0), 0) as credit_sales_count,
        COALESCE((SELECT SUM(s.total_amount) FROM sales s WHERE s.customer_id = c.id AND s.store_id = c.store_id), 0) as total_purchases,
        COALESCE((SELECT SUM(s.paid_amount) FROM sales s WHERE s.customer_id = c.id AND s.store_id = c.store_id), 0) as paid_on_sales,
        COALESCE((SELECT SUM(s.balance_due) FROM sales s WHERE s.customer_id = c.id AND s.store_id = c.store_id), 0) as balance_due
      FROM customers c
      WHERE c.store_id = ?
      ORDER BY balance_due DESC, c.name ASC
    `)
    .all(storeId);

  const payments = db
    .prepare(`
      SELECT cp.*, c.name as customer_name
      FROM customer_payments cp
      JOIN customers c ON c.id = cp.customer_id
      WHERE cp.store_id = ?
      ORDER BY cp.payment_date DESC, cp.id DESC
      LIMIT 100
    `)
    .all(storeId);

  res.json({ customers, payments });
});

apiRouter.post('/customers', requireAuth, requirePermission('customers.manage'), (req: AuthedRequest, res: Response) => {
  const name = cleanStr(req.body?.name, 140);
  const phone = cleanStr(req.body?.phone, 50);
  const email = cleanStr(req.body?.email, 140);
  const address = cleanStr(req.body?.address, 200);
  const creditLimit = asPositiveNum(req.body?.creditLimit, 0);
  const discountPercent = Math.min(50, asPositiveNum(req.body?.discountPercent, 0));
  const loyaltyTier = cleanStr(req.body?.loyaltyTier, 40) || 'Standard';
  const notes = cleanStr(req.body?.notes, 300);

  if (!name) {
    res.status(400).json({ error: 'Le nom du client est requis.' });
    return;
  }

  const result = db
    .prepare('INSERT INTO customers (store_id, name, phone, email, address, credit_limit, discount_percent, loyalty_tier, notes, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)')
    .run(req.user!.activeStoreId, name, phone, email, address, creditLimit, discountPercent, loyaltyTier, notes);
  const created = db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(result.lastInsertRowid));
  res.status(201).json({ customer: created });
});

apiRouter.put('/customers/:id', requireAuth, requirePermission('customers.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const customerId = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM customers WHERE id = ? AND store_id = ?').get(customerId, storeId);
  if (!existing) {
    res.status(404).json({ error: 'Client introuvable.' });
    return;
  }

  const name = cleanStr(req.body?.name, 140);
  const phone = cleanStr(req.body?.phone, 50);
  const email = cleanStr(req.body?.email, 140);
  const address = cleanStr(req.body?.address, 200);
  const creditLimit = asPositiveNum(req.body?.creditLimit, 0);
  const discountPercent = Math.min(50, asPositiveNum(req.body?.discountPercent, 0));
  const loyaltyTier = cleanStr(req.body?.loyaltyTier, 40) || 'Standard';
  const notes = cleanStr(req.body?.notes, 300);

  if (!name) {
    res.status(400).json({ error: 'Le nom du client est requis.' });
    return;
  }

  db.prepare(`
    UPDATE customers
    SET name = ?, phone = ?, email = ?, address = ?, credit_limit = ?, discount_percent = ?, loyalty_tier = ?, notes = ?
    WHERE id = ? AND store_id = ?
  `).run(name, phone, email, address, creditLimit, discountPercent, loyaltyTier, notes, customerId, storeId);

  const updated = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  res.json({ customer: updated });
});

apiRouter.get('/customers/:id/ledger', requireAuth, requirePermission('customers.view'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const customerId = Number(req.params.id);
  const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND store_id = ?').get(customerId, storeId);
  if (!customer) {
    res.status(404).json({ error: 'Client introuvable.' });
    return;
  }

  const sales = db
    .prepare('SELECT * FROM sales WHERE store_id = ? AND customer_id = ? ORDER BY sale_date DESC, id DESC')
    .all(storeId, customerId) as Record<string, unknown>[];
  const itemStmt = db.prepare('SELECT * FROM sale_items WHERE sale_id = ?');
  const payments = db
    .prepare('SELECT * FROM customer_payments WHERE store_id = ? AND customer_id = ? ORDER BY payment_date DESC, id DESC')
    .all(storeId, customerId);

  res.json({
    customer,
    sales: sales.map((s) => ({ ...s, items: itemStmt.all(Number(s.id)) })),
    payments,
  });
});

apiRouter.post('/customers/:id/payments', requireAuth, requirePermission('customers.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const customerId = Number(req.params.id);
  const amount = asPositiveNum(req.body?.amount, 0);
  const paymentMethod = cleanStr(req.body?.paymentMethod, 60) || 'Espèces';
  const paymentDate = cleanStr(req.body?.paymentDate, 20) || todayISO();
  const notes = cleanStr(req.body?.notes, 250) || 'Règlement créance client';

  if (amount <= 0) {
    res.status(400).json({ error: 'Montant de règlement invalide.' });
    return;
  }

  const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND store_id = ?').get(customerId, storeId) as
    | { id: number; name: string }
    | undefined;
  if (!customer) {
    res.status(404).json({ error: 'Client introuvable.' });
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    let remainingToAllocate = amount;
    const unpaidSales = db
      .prepare("SELECT id, paid_amount, balance_due FROM sales WHERE customer_id = ? AND store_id = ? AND balance_due > 0 ORDER BY sale_date ASC, id ASC")
      .all(customerId, storeId) as { id: number; paid_amount: number; balance_due: number }[];

    for (const s of unpaidSales) {
      if (remainingToAllocate <= 0) break;
      const applied = Math.min(remainingToAllocate, s.balance_due);
      const nextPaid = s.paid_amount + applied;
      const nextDue = s.balance_due - applied;
      const nextStatus = nextDue === 0 ? 'paid' : 'partial';
      db.prepare('UPDATE sales SET paid_amount = ?, balance_due = ?, payment_status = ? WHERE id = ?').run(
        nextPaid,
        nextDue,
        nextStatus,
        s.id
      );
      remainingToAllocate -= applied;
    }

    const resPay = db
      .prepare(`
        INSERT INTO customer_payments (store_id, customer_id, payment_date, amount, payment_method, notes, user_id, user_name)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(storeId, customerId, paymentDate, amount, paymentMethod, notes, req.user!.id, req.user!.full_name);

    logAudit(storeId, req.user, 'CUSTOMER_PAYMENT', 'customer', customerId, `Règlement ${amount} FCFA par ${customer.name}`);
    db.exec('COMMIT');

    const payment = db.prepare('SELECT * FROM customer_payments WHERE id = ?').get(Number(resPay.lastInsertRowid));
    res.status(201).json({ payment });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur règlement client.' });
  }
});

// ============================================================================
// ÉCARTS SUR RECETTES & DÉPENSES / TRAITEMENTS
// ============================================================================

apiRouter.get('/variances', requireAuth, requirePermission('variances.view'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const variances = db
    .prepare('SELECT * FROM cash_variances WHERE store_id = ? ORDER BY variance_date DESC, id DESC')
    .all(storeId);
  const dailyExpected = db
    .prepare('SELECT sale_date as date, COALESCE(SUM(paid_amount), 0) as collected_sales, COALESCE(SUM(total_amount), 0) as total_sales FROM sales WHERE store_id = ? GROUP BY sale_date ORDER BY sale_date DESC LIMIT 30')
    .all(storeId);
  res.json({ variances, dailyExpected });
});

apiRouter.post('/variances', requireAuth, requirePermission('variances.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const varianceDate = cleanStr(req.body?.varianceDate, 20) || todayISO();
  const collectedAmount = asPositiveNum(req.body?.collectedAmount, 0);
  let expectedRevenue = req.body?.expectedRevenue !== undefined && req.body?.expectedRevenue !== ''
    ? asPositiveNum(req.body.expectedRevenue, 0)
    : null;

  if (expectedRevenue === null) {
    const row = db
      .prepare('SELECT COALESCE(SUM(paid_amount), 0) as s FROM sales WHERE store_id = ? AND sale_date = ?')
      .get(storeId, varianceDate) as { s: number };
    expectedRevenue = row.s;
  }

  const varianceAmount = Number((collectedAmount - expectedRevenue).toFixed(2));
  const motif = cleanStr(req.body?.motif, 300);
  if (!motif) {
    res.status(400).json({ error: 'Veuillez renseigner le motif de cet écart sur recette.' });
    return;
  }

  const result = db
    .prepare(`
      INSERT INTO cash_variances (store_id, variance_date, expected_revenue, collected_amount, variance_amount, motif, resolution_status, user_id, user_name, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, 0)
    `)
    .run(storeId, varianceDate, expectedRevenue, collectedAmount, varianceAmount, motif, req.user!.id, req.user!.full_name);

  logAudit(storeId, req.user, 'CREATE_CASH_VARIANCE', 'cash_variance', Number(result.lastInsertRowid), `Écart ${varianceAmount} FCFA le ${varianceDate}`);
  const created = db.prepare('SELECT * FROM cash_variances WHERE id = ?').get(Number(result.lastInsertRowid));
  res.status(201).json({ variance: created });
});

apiRouter.patch('/variances/:id', requireAuth, requirePermission('variances.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const id = Number(req.params.id);
  const status = ['open', 'resolved', 'justified'].includes(req.body?.resolutionStatus) ? req.body.resolutionStatus : 'justified';
  const correctionNotes = cleanStr(req.body?.correctionNotes, 300);

  db.prepare('UPDATE cash_variances SET resolution_status = ?, correction_notes = ? WHERE id = ? AND store_id = ?').run(
    status,
    correctionNotes,
    id,
    storeId
  );
  logAudit(storeId, req.user, 'UPDATE_CASH_VARIANCE', 'cash_variance', id, `Statut -> ${status}`);
  const updated = db.prepare('SELECT * FROM cash_variances WHERE id = ?').get(id);
  res.json({ variance: updated });
});

apiRouter.get('/expense-categories', requireAuth, (req: AuthedRequest, res: Response) => {
  const categories = db
    .prepare('SELECT * FROM expense_categories WHERE store_id = ? ORDER BY id ASC')
    .all(req.user!.activeStoreId);
  res.json({ categories });
});

apiRouter.post('/expense-categories', requireAuth, requirePermission('expenses.manage'), (req: AuthedRequest, res: Response) => {
  const name = cleanStr(req.body?.name, 100);
  const description = cleanStr(req.body?.description, 250);
  if (!name) {
    res.status(400).json({ error: 'Nom de catégorie de dépense requis.' });
    return;
  }
  const resIns = db
    .prepare('INSERT INTO expense_categories (store_id, name, description) VALUES (?, ?, ?)')
    .run(req.user!.activeStoreId, name, description);
  const created = db.prepare('SELECT * FROM expense_categories WHERE id = ?').get(Number(resIns.lastInsertRowid));
  res.status(201).json({ category: created });
});

apiRouter.get('/expenses', requireAuth, requirePermission('expenses.view'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const category = typeof req.query.category === 'string' && req.query.category !== 'all' ? req.query.category : null;
  const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : null;
  const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : null;

  let sql = 'SELECT * FROM expenses WHERE store_id = ?';
  const params: (string | number)[] = [storeId];
  if (category) {
    sql += ' AND category_name = ?';
    params.push(category);
  }
  if (startDate) {
    sql += ' AND expense_date >= ?';
    params.push(startDate);
  }
  if (endDate) {
    sql += ' AND expense_date <= ?';
    params.push(endDate);
  }
  sql += ' ORDER BY expense_date DESC, id DESC';

  const expenses = db.prepare(sql).all(...params);
  res.json({ expenses });
});

apiRouter.post('/expenses', requireAuth, requirePermission('expenses.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const expenseDate = cleanStr(req.body?.expenseDate, 20) || todayISO();
  const categoryId = req.body?.categoryId ? Number(req.body.categoryId) : null;
  let categoryName = cleanStr(req.body?.categoryName, 100);
  const label = cleanStr(req.body?.label, 200);
  const amount = asPositiveNum(req.body?.amount, 0);
  const comment = cleanStr(req.body?.comment, 350);

  if (categoryId && !categoryName) {
    const c = db.prepare('SELECT name FROM expense_categories WHERE id = ? AND store_id = ?').get(categoryId, storeId) as
      | { name: string }
      | undefined;
    if (c) categoryName = c.name;
  }

  if (!categoryName || !label || amount <= 0) {
    res.status(400).json({ error: 'Catégorie, libellé et montant positif sont requis.' });
    return;
  }

  const resIns = db
    .prepare(`
      INSERT INTO expenses (store_id, expense_date, category_id, category_name, label, amount, comment, user_id, user_name, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
    `)
    .run(storeId, expenseDate, categoryId, categoryName, label, amount, comment, req.user!.id, req.user!.full_name);

  logAudit(storeId, req.user, 'CREATE_EXPENSE', 'expense', Number(resIns.lastInsertRowid), `${categoryName} : ${label} (${amount})`);
  const created = db.prepare('SELECT * FROM expenses WHERE id = ?').get(Number(resIns.lastInsertRowid));
  res.status(201).json({ expense: created });
});

apiRouter.delete('/expenses/:id', requireAuth, requirePermission('expenses.manage'), (req: AuthedRequest, res: Response) => {
  db.prepare('DELETE FROM expenses WHERE id = ? AND store_id = ?').run(Number(req.params.id), req.user!.activeStoreId);
  res.json({ ok: true });
});

// ============================================================================
// RAPPORTS DÉTAILLÉS
// ============================================================================

apiRouter.get('/reports', requireAuth, requirePermission('reports.view'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : '2000-01-01';
  const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : '2099-12-31';
  const productId = req.query.productId ? Number(req.query.productId) : null;
  const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
  const movementType = typeof req.query.movementType === 'string' && req.query.movementType !== 'all' ? req.query.movementType : null;
  const userId = req.query.userId ? Number(req.query.userId) : null;

  let moveSql = `
    SELECT m.*, p.name as product_name, p.sku as product_sku, c.name as category_name
    FROM stock_movements m
    JOIN products p ON p.id = m.product_id
    LEFT JOIN categories c ON c.id = p.category_id
    WHERE m.store_id = ? AND m.movement_date >= ? AND m.movement_date <= ?
  `;
  const moveParams: (string | number)[] = [storeId, startDate, endDate];
  if (productId) {
    moveSql += ' AND m.product_id = ?';
    moveParams.push(productId);
  }
  if (categoryId) {
    moveSql += ' AND p.category_id = ?';
    moveParams.push(categoryId);
  }
  if (movementType) {
    moveSql += ' AND m.movement_type = ?';
    moveParams.push(movementType);
  }
  if (userId) {
    moveSql += ' AND m.user_id = ?';
    moveParams.push(userId);
  }
  moveSql += ' ORDER BY m.movement_date DESC, m.id DESC';
  const movements = db.prepare(moveSql).all(...moveParams);

  const salesSummary = db
    .prepare(`
      SELECT
        COALESCE(SUM(total_amount), 0) as revenue,
        COALESCE(SUM(paid_amount), 0) as collected,
        COUNT(*) as count
      FROM sales WHERE store_id = ? AND sale_date >= ? AND sale_date <= ?
    `)
    .get(storeId, startDate, endDate) as { revenue: number; collected: number; count: number };

  const cogsSummary = db
    .prepare(`
      SELECT COALESCE(SUM(si.line_cost), 0) as cogs, COALESCE(SUM(si.line_profit), 0) as margin
      FROM sale_items si JOIN sales s ON s.id = si.sale_id
      WHERE s.store_id = ? AND s.sale_date >= ? AND s.sale_date <= ?
    `)
    .get(storeId, startDate, endDate) as { cogs: number; margin: number };

  const expenseSummary = db
    .prepare('SELECT category_name, COALESCE(SUM(amount), 0) as total FROM expenses WHERE store_id = ? AND expense_date >= ? AND expense_date <= ? GROUP BY category_name')
    .all(storeId, startDate, endDate) as { category_name: string; total: number }[];

  const totalExpenses = expenseSummary.reduce((acc, r) => acc + r.total, 0);

  const varianceSummary = db
    .prepare('SELECT COALESCE(SUM(variance_amount), 0) as total_cash_variance FROM cash_variances WHERE store_id = ? AND variance_date >= ? AND variance_date <= ?')
    .get(storeId, startDate, endDate) as { total_cash_variance: number };

  res.json({
    summary: {
      revenue: salesSummary.revenue,
      collected: salesSummary.collected,
      salesCount: salesSummary.count,
      cogs: cogsSummary.cogs,
      grossMargin: cogsSummary.margin,
      totalExpenses,
      netProfit: cogsSummary.margin - totalExpenses,
      cashVariance: varianceSummary.total_cash_variance,
    },
    expenseBreakdown: expenseSummary,
    movements,
  });
});

// ============================================================================
// IMPORTATION & EXPORTATION EXCEL (.xlsx)
// ============================================================================

function extractExcelCellValue(val: ExcelJS.CellValue): string | number | Date {
  if (val === null || val === undefined) return '';
  if (val instanceof Date || typeof val === 'number' || typeof val === 'string') return val;
  if (typeof val === 'boolean') return val ? 'Oui' : 'Non';
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined) {
      return extractExcelCellValue(val.result as ExcelJS.CellValue);
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((t) => t.text).join('');
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text;
    }
  }
  return String(val);
}

apiRouter.post('/excel/parse', requireAuth, requirePermission('excel.manage'), async (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const base64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : '';
  const fileName = cleanStr(req.body?.fileName, 160) || 'classeur.xlsx';

  if (!base64) {
    res.status(400).json({ error: 'Aucun fichier Excel fourni.' });
    return;
  }

  try {
    const cleanB64 = base64.includes(',') ? base64.split(',')[1] : base64;
    const buffer = Buffer.from(cleanB64, 'base64');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);

    const existingDatesRow = db
      .prepare('SELECT MIN(movement_date) as minDate, MAX(movement_date) as maxDate, COUNT(*) as count FROM stock_movements WHERE store_id = ?')
      .get(storeId) as { minDate: string | null; maxDate: string | null; count: number };

    const existingProducts = db
      .prepare('SELECT id, name, sku FROM products WHERE store_id = ?')
      .all(storeId) as { id: number; name: string; sku: string }[];

    const sheets = workbook.worksheets.map((ws) => {
      const sheetName = ws.name;
      const rowsMatrix: (string | number | Date)[][] = [];
      ws.eachRow({ includeEmpty: false }, (row) => {
        const vals: (string | number | Date)[] = [];
        const colCount = row.cellCount;
        for (let c = 1; c <= colCount; c++) {
          vals.push(extractExcelCellValue(row.getCell(c).value));
        }
        rowsMatrix.push(vals);
      });

      let headerIdx = 0;
      for (let i = 0; i < Math.min(rowsMatrix.length, 15); i++) {
        const nonEmpty = rowsMatrix[i].filter((c) => String(c ?? '').trim() !== '').length;
        if (nonEmpty >= 2) {
          headerIdx = i;
          break;
        }
      }
      const headers = (rowsMatrix[headerIdx] ?? []).map((h, idx) => String(h ?? '').trim() || `Colonne_${idx + 1}`);
      const dataRows = rowsMatrix.slice(headerIdx + 1).filter((r) => r.some((c) => String(c ?? '').trim() !== ''));

      const parsedRows = dataRows.slice(0, 150).map((r, rIdx) => {
        const obj: Record<string, string | number> = { _rowNumber: headerIdx + rIdx + 2 };
        headers.forEach((h, cIdx) => {
          const cellVal = r[cIdx];
          if (cellVal instanceof Date) {
            obj[h] = cellVal.toISOString().slice(0, 10);
          } else if (typeof cellVal === 'number') {
            obj[h] = Number(cellVal.toFixed(3));
          } else {
            obj[h] = String(cellVal ?? '').trim();
          }
        });
        return obj;
      });

      const upper = sheetName.toUpperCase();
      let suggestedType: 'product_movements' | 'orders' | 'expenses_variances' | 'stock_summary' = 'product_movements';
      if (upper.includes('COMMANDE')) suggestedType = 'orders';
      else if (upper.includes('ECART') || upper.includes('TRAITEMENT')) suggestedType = 'expenses_variances';
      else if (upper.includes('GESTION DE STOCK')) suggestedType = 'stock_summary';

      return {
        sheetName,
        suggestedType,
        headers,
        totalRows: dataRows.length,
        previewRows: parsedRows,
      };
    });

    res.json({
      fileName,
      sheetCount: sheets.length,
      continuityInfo: {
        existingMinDate: existingDatesRow.minDate,
        existingMaxDate: existingDatesRow.maxDate,
        existingMovementsCount: existingDatesRow.count,
        existingProductsCount: existingProducts.length,
      },
      sheets,
    });
  } catch (err) {
    res.status(400).json({ error: `Impossible de lire le fichier Excel : ${err instanceof Error ? err.message : 'format invalide'}` });
  }
});

apiRouter.post('/excel/import', requireAuth, requirePermission('excel.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const sheetName = cleanStr(req.body?.sheetName, 120) || 'Import Excel';
  const importTarget = cleanStr(req.body?.importTarget, 40) || 'movements';
  const mapping = (req.body?.mapping ?? {}) as Record<string, string>;
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const skipDuplicates = req.body?.skipDuplicates !== false;

  if (rows.length === 0) {
    res.status(400).json({ error: 'Aucune ligne à importer.' });
    return;
  }

  let imported = 0;
  let skipped = 0;
  const warnings: string[] = [];

  db.exec('BEGIN IMMEDIATE');
  try {
    if (importTarget === 'expenses') {
      const insertExp = db.prepare(`
        INSERT INTO expenses (store_id, expense_date, category_name, label, amount, comment, user_id, user_name, is_demo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
      `);
      for (const row of rows) {
        const expDate = cleanStr(String(row[mapping.date] ?? ''), 20) || todayISO();
        const cat = cleanStr(String(row[mapping.category] ?? ''), 100) || 'Autres dépenses';
        const label = cleanStr(String(row[mapping.label] ?? ''), 200) || `Import ${sheetName}`;
        const amount = asPositiveNum(row[mapping.amount], 0);
        if (amount <= 0) {
          skipped++;
          warnings.push(`Ligne ${row._rowNumber ?? '?'}: montant nul ou négatif ignoré.`);
          continue;
        }
        if (skipDuplicates) {
          const dup = db
            .prepare('SELECT id FROM expenses WHERE store_id = ? AND expense_date = ? AND label = ? AND amount = ?')
            .get(storeId, expDate, label, amount);
          if (dup) {
            skipped++;
            continue;
          }
        }
        insertExp.run(storeId, expDate, cat, label, amount, `Import Excel (${sheetName})`, req.user!.id, req.user!.full_name);
        imported++;
      }
    } else {
      // Import into products + stock_movements
      for (const row of rows) {
        const moveDate = cleanStr(String(row[mapping.date] ?? ''), 20) || todayISO();
        const prodName = cleanStr(String(row[mapping.product] ?? ''), 140) || sheetName;
        const qtyIn = asPositiveNum(row[mapping.qtyIn], 0);
        const qtyOut = asPositiveNum(row[mapping.qtyOut], 0);
        const unitCost = asPositiveNum(row[mapping.unitCost], 0);
        const unitPrice = asPositiveNum(row[mapping.unitPrice], 0);
        const physicalStock = mapping.physicalStock && row[mapping.physicalStock] !== '' && row[mapping.physicalStock] !== undefined
          ? asPositiveNum(row[mapping.physicalStock], -1)
          : null;

        if (qtyIn === 0 && qtyOut === 0 && physicalStock === null) {
          skipped++;
          continue;
        }

        let prod = db
          .prepare('SELECT id, stock_kg, purchase_price_kg, sale_price_kg FROM products WHERE store_id = ? AND LOWER(name) = LOWER(?)')
          .get(storeId, prodName) as { id: number; stock_kg: number; purchase_price_kg: number; sale_price_kg: number } | undefined;

        if (!prod) {
          const sku = prodName.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() + '-' + Math.floor(10 + Math.random() * 89);
          const pRes = db
            .prepare(`
              INSERT INTO products (store_id, name, sku, default_packaging, kg_per_carton, purchase_price_kg, sale_price_kg, sale_price_carton, stock_kg, alert_threshold_kg, status, is_demo)
              VALUES (?, ?, ?, 'Carton 20 kg', 20, ?, ?, ?, 0, 40, 'active', 0)
            `)
            .run(storeId, prodName, sku, unitCost, unitPrice, unitPrice * 20);
          const pid = Number(pRes.lastInsertRowid);
          prod = { id: pid, stock_kg: 0, purchase_price_kg: unitCost, sale_price_kg: unitPrice };
        }

        if (qtyIn > 0) {
          if (skipDuplicates) {
            const dup = db
              .prepare("SELECT id FROM stock_movements WHERE store_id = ? AND product_id = ? AND movement_date = ? AND movement_type = 'entry' AND quantity_kg = ?")
              .get(storeId, prod.id, moveDate, qtyIn);
            if (dup) {
              skipped++;
              continue;
            }
          }
          const before = prod.stock_kg;
          const after = before + qtyIn;
          db.prepare('UPDATE products SET stock_kg = ?, purchase_price_kg = CASE WHEN ? > 0 THEN ? ELSE purchase_price_kg END WHERE id = ?').run(
            after, unitCost, unitCost, prod.id
          );
          db.prepare(`
            INSERT INTO stock_movements (
              store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
              quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
              stock_before_kg, stock_after_kg, motif, reference_id, user_id, user_name, is_demo
            ) VALUES (?, ?, ?, 'entry', ?, 'kg', ?, ?, ?, ?, ?, 0, ?, ?, ?, 'EXCEL-IMPORT', ?, ?, 0)
          `).run(
            storeId, moveDate, prod.id, qtyIn, qtyIn, qtyIn,
            unitCost || prod.purchase_price_kg, unitPrice || prod.sale_price_kg,
            qtyIn * (unitCost || prod.purchase_price_kg), before, after,
            `Import Excel (${sheetName})`, req.user!.id, req.user!.full_name
          );
          prod.stock_kg = after;
          imported++;
        }

        if (qtyOut > 0) {
          if (skipDuplicates) {
            const dup = db
              .prepare("SELECT id FROM stock_movements WHERE store_id = ? AND product_id = ? AND movement_date = ? AND movement_type = 'exit' AND quantity_kg = ?")
              .get(storeId, prod.id, moveDate, qtyOut);
            if (dup) {
              skipped++;
              continue;
            }
          }
          const before = prod.stock_kg;
          const after = Math.max(0, before - qtyOut);
          if (before < qtyOut) {
            warnings.push(`Ligne ${row._rowNumber ?? '?'} (${prodName}): sortie ${qtyOut} kg supérieure au stock (${before} kg).`);
          }
          db.prepare('UPDATE products SET stock_kg = ? WHERE id = ?').run(after, prod.id);
          db.prepare(`
            INSERT INTO stock_movements (
              store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
              quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
              stock_before_kg, stock_after_kg, motif, reference_id, user_id, user_name, is_demo
            ) VALUES (?, ?, ?, 'exit', ?, 'kg', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'EXCEL-IMPORT', ?, ?, 0)
          `).run(
            storeId, moveDate, prod.id, qtyOut, qtyOut, -qtyOut,
            unitCost || prod.purchase_price_kg, unitPrice || prod.sale_price_kg,
            qtyOut * (unitCost || prod.purchase_price_kg), qtyOut * (unitPrice || prod.sale_price_kg),
            before, after, `Sortie importée (${sheetName})`, req.user!.id, req.user!.full_name
          );
          prod.stock_kg = after;
          imported++;
        }
      }
    }

    logAudit(storeId, req.user, 'EXCEL_IMPORT', 'excel', sheetName, `${imported} lignes importées, ${skipped} ignorées`);
    db.exec('COMMIT');
    res.json({ imported, skipped, warnings });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur import Excel.' });
  }
});

function appendSheetRows(wb: ExcelJS.Workbook, sheetName: string, rows: Record<string, unknown>[]): void {
  const ws = wb.addWorksheet(sheetName);
  if (rows.length === 0) return;
  const cols = Object.keys(rows[0]);
  ws.columns = cols.map((k) => ({ header: k, key: k, width: 18 }));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    ws.addRow(r);
  }
}

apiRouter.get('/excel/export', requireAuth, requirePermission('excel.manage'), async (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FrigoGest';

  const products = db
    .prepare('SELECT * FROM products WHERE store_id = ? ORDER BY name ASC')
    .all(storeId) as Record<string, unknown>[];

  const stockRows = products.map((p) => ({
    Référence: p.sku,
    Désignation: p.name,
    Variété: p.variety,
    Conditionnement: p.default_packaging,
    'Kg / Carton': p.kg_per_carton,
    'Stock Restant (kg)': p.stock_kg,
    'Prix Achat / kg': p.purchase_price_kg,
    'Prix Vente / kg': p.sale_price_kg,
    'Prix Vente / Carton': p.sale_price_carton,
    'Valeur Stock': Math.round(Number(p.stock_kg) * Number(p.purchase_price_kg)),
    'Seuil Alerte (kg)': p.alert_threshold_kg,
    Statut: p.status === 'active' ? 'Actif' : 'Archivé',
  }));
  appendSheetRows(wb, 'GESTION DE STOCKS', stockRows);

  const orders = db.prepare(`
    SELECT o.order_number, o.order_date, o.supplier_name, o.status, oi.product_name,
           oi.cartons_ordered, oi.kg_per_carton, oi.total_kg_ordered, oi.purchase_cost_kg,
           oi.sale_price_kg, oi.sale_price_carton, oi.line_total, oi.qty_kg_received, oi.variance_kg
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    WHERE o.store_id = ?
    ORDER BY o.order_date DESC
  `).all(storeId) as Record<string, unknown>[];
  appendSheetRows(wb, 'COMMANDE', orders);

  const variances = db.prepare('SELECT variance_date as Date, expected_revenue as Recette_Attendue, collected_amount as Montant_Encaisse, variance_amount as Ecart, motif as Motif, resolution_status as Statut, user_name as Responsable FROM cash_variances WHERE store_id = ? ORDER BY variance_date DESC').all(storeId) as Record<string, unknown>[];
  const expenses = db.prepare('SELECT expense_date as Date, category_name as Categorie, label as Libelle, amount as Montant, comment as Commentaire, user_name as Responsable FROM expenses WHERE store_id = ? ORDER BY expense_date DESC').all(storeId) as Record<string, unknown>[];
  appendSheetRows(wb, 'ECARTS SUR RECETTE', variances);
  appendSheetRows(wb, 'DEPENSES ET TRAITEMENT', expenses);

  const moveStmt = db.prepare('SELECT movement_date as Date, movement_type as Type, quantity_input as Qte_Saisie, unit_label as Unite, signed_kg as Variation_Kg, unit_cost_kg as Prix_Entree, unit_price_kg as Prix_Sortie, stock_before_kg as Stock_Avant, stock_after_kg as Stock_Apres, physical_stock_kg as Stock_Physique, variance_kg as Ecart, motif as Motif, user_name as Responsable FROM stock_movements WHERE store_id = ? AND product_id = ? ORDER BY movement_date ASC, id ASC');
  for (const p of products.slice(0, 15)) {
    const safeSheet = String(p.sku || p.name).replace(/[\\/*?:[\]]/g, '').slice(0, 30) || `PRD_${p.id}`;
    const moves = moveStmt.all(storeId, Number(p.id)) as Record<string, unknown>[];
    if (moves.length > 0) {
      appendSheetRows(wb, safeSheet, moves);
    }
  }

  const outBuf = await wb.xlsx.writeBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="FrigoGest_Export_${todayISO()}.xlsx"`);
  res.send(Buffer.from(outBuf));
});

// ============================================================================
// ADMINISTRATION, UTILISATEURS, AUDIT, PARAMÈTRES & SAUVEGARDES
// ============================================================================

apiRouter.get('/admin/users', requireAuth, requirePermission('admin.manage'), (req: AuthedRequest, res: Response) => {
  const users = db
    .prepare('SELECT id, organization_id, store_id, full_name, email, role, permissions, is_active, created_at FROM users WHERE store_id = ? AND organization_id = ? ORDER BY id ASC')
    .all(req.user!.activeStoreId, req.user!.organization_id);
  res.json({ users });
});

apiRouter.post('/admin/users', requireAuth, requirePermission('admin.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const orgId = req.user!.organization_id;
  const quotaErr = checkOrgQuota(orgId, 'users');
  if (quotaErr) {
    res.status(403).json({ error: quotaErr });
    return;
  }
  const fullName = cleanStr(req.body?.fullName, 120);
  const email = cleanStr(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const role: UserRole = ['admin', 'manager', 'cashier', 'warehouse'].includes(req.body?.role) ? req.body.role : 'cashier';
  const permissions = Array.isArray(req.body?.permissions) && req.body.permissions.length > 0
    ? req.body.permissions
    : DEFAULT_ROLE_PERMISSIONS[role];

  if (!fullName || !email || !email.includes('@') || password.length < 6) {
    res.status(400).json({ error: 'Nom, email valide et mot de passe (min 6 caractères) requis.' });
    return;
  }

  try {
    const hash = hashPassword(password);
    const result = db
      .prepare('INSERT INTO users (organization_id, store_id, full_name, email, password_hash, role, permissions, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)')
      .run(orgId, storeId, fullName, email, hash, role, JSON.stringify(permissions));
    const newId = Number(result.lastInsertRowid);
    logAudit(storeId, req.user, 'CREATE_USER', 'user', newId, `Nouvel utilisateur ${fullName} (${role})`);
    const user = db.prepare('SELECT id, organization_id, store_id, full_name, email, role, permissions, is_active, created_at FROM users WHERE id = ?').get(newId);
    res.status(201).json({ user });
  } catch {
    res.status(409).json({ error: 'Un utilisateur avec cet email existe déjà.' });
  }
});

apiRouter.patch('/admin/users/:id', requireAuth, requirePermission('admin.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const orgId = req.user!.organization_id;
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM users WHERE id = ? AND store_id = ? AND organization_id = ?').get(id, storeId, orgId) as
    | { id: number; role: UserRole; permissions: string; is_active: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }

  const nextRole: UserRole = ['admin', 'manager', 'cashier', 'warehouse'].includes(req.body?.role) ? req.body.role : existing.role;
  const nextActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active;
  const nextPerms = Array.isArray(req.body?.permissions) ? JSON.stringify(req.body.permissions) : existing.permissions;

  if (id === req.user!.id && nextActive === 0) {
    res.status(400).json({ error: 'Vous ne pouvez pas désactiver votre propre compte administrateur.' });
    return;
  }

  db.prepare('UPDATE users SET role = ?, permissions = ?, is_active = ? WHERE id = ? AND organization_id = ?').run(nextRole, nextPerms, nextActive, id, orgId);
  if (typeof req.body?.newPassword === 'string' && req.body.newPassword.length >= 6) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND organization_id = ?').run(hashPassword(req.body.newPassword), id, orgId);
  }
  logAudit(storeId, req.user, 'UPDATE_USER', 'user', id, `Rôle: ${nextRole}, Actif: ${nextActive}`);
  const updated = db.prepare('SELECT id, organization_id, store_id, full_name, email, role, permissions, is_active, created_at FROM users WHERE id = ?').get(id);
  res.json({ user: updated });
});

apiRouter.get('/admin/audit', requireAuth, requirePermission('admin.manage'), (req: AuthedRequest, res: Response) => {
  const logs = db
    .prepare('SELECT * FROM audit_logs WHERE store_id = ? ORDER BY id DESC LIMIT 200')
    .all(req.user!.activeStoreId);
  res.json({ logs });
});

apiRouter.get('/admin/settings', requireAuth, requirePermission('admin.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const rows = db.prepare('SELECT key, value FROM app_settings WHERE store_id = ?').all(storeId) as { key: string; value: string }[];
  const settings: Record<string, string> = {};
  for (const r of rows) settings[r.key] = r.value;
  const paymentMethods = db.prepare('SELECT * FROM payment_methods WHERE store_id = ?').all(storeId);
  res.json({ settings, paymentMethods });
});

apiRouter.put('/admin/settings', requireAuth, requirePermission('admin.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const entries = Object.entries(req.body?.settings ?? {});
  const upsert = db.prepare('INSERT INTO app_settings (key, store_id, value) VALUES (?, ?, ?) ON CONFLICT(key, store_id) DO UPDATE SET value = excluded.value');
  for (const [k, v] of entries) {
    upsert.run(cleanStr(k, 80), storeId, cleanStr(String(v), 200));
  }
  logAudit(storeId, req.user, 'UPDATE_SETTINGS', 'settings', storeId, 'Mise à jour paramètres de calcul');
  res.json({ ok: true });
});

apiRouter.post('/admin/payment-methods', requireAuth, requirePermission('admin.manage'), (req: AuthedRequest, res: Response) => {
  const name = cleanStr(req.body?.name, 60);
  if (!name) {
    res.status(400).json({ error: 'Nom requis.' });
    return;
  }
  const r = db.prepare('INSERT INTO payment_methods (store_id, name, is_active) VALUES (?, ?, 1)').run(req.user!.activeStoreId, name);
  const created = db.prepare('SELECT * FROM payment_methods WHERE id = ?').get(Number(r.lastInsertRowid));
  res.status(201).json({ paymentMethod: created });
});

apiRouter.get('/admin/backup', requireAuth, requirePermission('admin.manage'), (req: AuthedRequest, res: Response) => {
  const storeId = req.user!.activeStoreId;
  const snapshot = {
    version: '1.0',
    exportedAt: new Date().toISOString(),
    storeId,
    store: db.prepare('SELECT * FROM stores WHERE id = ?').get(storeId),
    categories: db.prepare('SELECT * FROM categories WHERE store_id = ?').all(storeId),
    units: db.prepare('SELECT * FROM units WHERE store_id = ?').all(storeId),
    products: db.prepare('SELECT * FROM products WHERE store_id = ?').all(storeId),
    suppliers: db.prepare('SELECT * FROM suppliers WHERE store_id = ?').all(storeId),
    orders: db.prepare('SELECT * FROM orders WHERE store_id = ?').all(storeId),
    stock_movements: db.prepare('SELECT * FROM stock_movements WHERE store_id = ?').all(storeId),
    customers: db.prepare('SELECT * FROM customers WHERE store_id = ?').all(storeId),
    sales: db.prepare('SELECT * FROM sales WHERE store_id = ?').all(storeId),
    cash_variances: db.prepare('SELECT * FROM cash_variances WHERE store_id = ?').all(storeId),
    expenses: db.prepare('SELECT * FROM expenses WHERE store_id = ?').all(storeId),
    app_settings: db.prepare('SELECT * FROM app_settings WHERE store_id = ?').all(storeId),
  };
  logAudit(storeId, req.user, 'EXPORT_BACKUP', 'backup', storeId, 'Téléchargement sauvegarde complète JSON');
  res.setHeader('Content-Disposition', `attachment; filename="FrigoGest_Backup_Store${storeId}_${todayISO()}.json"`);
  res.json(snapshot);
});

// ============================================================================
// PLATFORM OWNER / SUPER-ADMIN ROUTES
// ============================================================================

apiRouter.get('/super-admin/status', (_req: Request, res: Response) => {
  const ownerRow = db
    .prepare('SELECT email, full_name FROM platform_owner WHERE id = 1')
    .get() as { email: string; full_name: string } | undefined;
  const envPasscodeConfigured = isSuperAdminEnvKeyConfigured();
  res.json({
    claimed: Boolean(ownerRow),
    envPasscodeConfigured,
    ownerEmail: ownerRow?.email ?? null,
  });
});

apiRouter.post('/super-admin/claim', (req: Request, res: Response) => {
  if (isSuperAdminEnvKeyConfigured()) {
    res.status(409).json({ error: 'Une clé propriétaire serveur est déjà configurée. Utilisez la connexion directe.' });
    return;
  }

  const fullName = cleanStr(req.body?.fullName, 120) || 'Propriétaire FrigoGest';
  const email = cleanStr(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !email.includes('@') || password.length < 8) {
    res.status(400).json({ error: 'Renseignez un email valide et un mot de passe d’au moins 8 caractères.' });
    return;
  }

  try {
    db.exec('BEGIN IMMEDIATE');
    const existing = db.prepare('SELECT COUNT(*) as c FROM platform_owner').get() as { c: number };
    if (existing.c > 0) {
      db.exec('ROLLBACK');
      res.status(409).json({ error: 'Le compte propriétaire plateforme est déjà initialisé.' });
      return;
    }

    const hash = hashPassword(password);
    db.prepare('INSERT INTO platform_owner (id, email, full_name, password_hash) VALUES (1, ?, ?, ?)').run(
      email,
      fullName,
      hash
    );
    db.exec('COMMIT');

    const token = signSuperAdminToken(email, fullName);
    res.status(201).json({
      token,
      owner: { email, fullName },
    });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Impossible d’initialiser le compte propriétaire.' });
  }
});

apiRouter.post('/super-admin/login', (req: Request, res: Response) => {
  const emailInput = cleanStr(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!password) {
    res.status(400).json({ error: 'Mot de passe ou clé propriétaire requis.' });
    return;
  }

  if (isSuperAdminEnvKeyConfigured()) {
    if (!verifySuperAdminEnvKey(password)) {
      res.status(401).json({ error: 'Clé propriétaire invalide.' });
      return;
    }
    const ownerEmail = emailInput || 'proprietaire@frigogest.app';
    const fullName = 'Propriétaire FrigoGest';
    const token = signSuperAdminToken(ownerEmail, fullName);
    res.json({ token, owner: { email: ownerEmail, fullName } });
    return;
  }

  const ownerRow = db
    .prepare('SELECT email, full_name, password_hash FROM platform_owner WHERE id = 1')
    .get() as { email: string; full_name: string; password_hash: string } | undefined;

  if (!ownerRow) {
    res.status(400).json({ error: 'Aucun compte propriétaire n’est encore configuré. Créez votre accès ci-dessous.' });
    return;
  }

  if (emailInput && emailInput !== ownerRow.email.toLowerCase()) {
    res.status(401).json({ error: 'Identifiants propriétaire incorrects.' });
    return;
  }

  if (!verifyPassword(password, ownerRow.password_hash)) {
    res.status(401).json({ error: 'Identifiants propriétaire incorrects.' });
    return;
  }

  const token = signSuperAdminToken(ownerRow.email, ownerRow.full_name);
  res.json({ token, owner: { email: ownerRow.email, fullName: ownerRow.full_name } });
});

apiRouter.post('/super-admin/logout', requireSuperAdmin, (req: SuperAdminRequest, res: Response) => {
  if (req.authToken) revokeToken(req.authToken);
  res.json({ ok: true });
});

apiRouter.get('/super-admin/overview', requireSuperAdmin, (_req: SuperAdminRequest, res: Response) => {
  const orgRows = db
    .prepare(`
      SELECT
        o.id,
        o.name,
        o.plan,
        o.status,
        o.billing_cycle,
        o.plan_expires_at,
        o.business_type,
        o.created_at,
        (SELECT COUNT(*) FROM stores s WHERE s.organization_id = o.id) AS stores_count,
        (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id) AS users_count,
        (SELECT COUNT(*) FROM products p JOIN stores s ON s.id = p.store_id WHERE s.organization_id = o.id) AS products_count,
        (SELECT COUNT(*) FROM sales sa JOIN stores s ON s.id = sa.store_id WHERE s.organization_id = o.id) AS sales_count,
        (SELECT COALESCE(SUM(sa.total_amount), 0) FROM sales sa JOIN stores s ON s.id = sa.store_id WHERE s.organization_id = o.id) AS revenue_total,
        (SELECT u.full_name FROM users u WHERE u.organization_id = o.id AND u.role = 'admin' ORDER BY u.id ASC LIMIT 1) AS owner_name,
        (SELECT u.email FROM users u WHERE u.organization_id = o.id AND u.role = 'admin' ORDER BY u.id ASC LIMIT 1) AS owner_email,
        (SELECT s.phone FROM stores s WHERE s.organization_id = o.id ORDER BY s.id ASC LIMIT 1) AS owner_phone,
        (SELECT MAX(al.created_at) FROM audit_logs al JOIN stores s ON s.id = al.store_id WHERE s.organization_id = o.id) AS last_activity
      FROM organizations o
      WHERE EXISTS (SELECT 1 FROM users u WHERE u.organization_id = o.id)
      ORDER BY o.id DESC
    `)
    .all() as Array<{
      id: number;
      name: string;
      plan: PlanId;
      status: 'active' | 'suspended';
      billing_cycle: 'monthly' | 'annual';
      plan_expires_at: string;
      business_type: string;
      created_at: string;
      stores_count: number;
      users_count: number;
      products_count: number;
      sales_count: number;
      revenue_total: number;
      owner_name: string | null;
      owner_email: string | null;
      owner_phone: string | null;
      last_activity: string | null;
    }>;

  const messages = db
    .prepare('SELECT id, full_name, business_name, email, phone, message, status, created_at FROM contact_messages ORDER BY id DESC')
    .all();

  const subscriptionPayments = db
    .prepare(`
      SELECT
        sp.*,
        o.name AS organization_name,
        (SELECT u.email FROM users u WHERE u.organization_id = o.id AND u.role = 'admin' ORDER BY u.id ASC LIMIT 1) AS owner_email
      FROM subscription_payments sp
      JOIN organizations o ON o.id = sp.organization_id
      ORDER BY sp.id DESC
      LIMIT 150
    `)
    .all() as Array<{ status: string; amount: number }>;

  const unreadLeadsRow = db
    .prepare("SELECT COUNT(*) as c FROM contact_messages WHERE status = 'new'")
    .get() as { c: number };

  const stats = {
    totalOrgs: orgRows.length,
    activeOrgs: orgRows.filter((o) => o.status === 'active').length,
    suspendedOrgs: orgRows.filter((o) => o.status === 'suspended').length,
    paidOrgs: orgRows.filter((o) => o.plan === 'croissance' || o.plan === 'entreprise').length,
    totalStores: orgRows.reduce((sum, o) => sum + o.stores_count, 0),
    totalUsers: orgRows.reduce((sum, o) => sum + o.users_count, 0),
    totalProducts: orgRows.reduce((sum, o) => sum + o.products_count, 0),
    totalSales: orgRows.reduce((sum, o) => sum + o.sales_count, 0),
    unreadLeads: unreadLeadsRow.c,
    pendingPaymentRequests: subscriptionPayments.filter((p) => p.status === 'pending_validation').length,
    verifiedBillingRevenue: subscriptionPayments
      .filter((p) => p.status === 'paid')
      .reduce((sum, p) => sum + Number(p.amount || 0), 0),
  };

  res.json({ stats, organizations: orgRows, messages, subscriptionPayments });
});

apiRouter.patch('/super-admin/organizations/:id', requireSuperAdmin, (req: SuperAdminRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant commerce invalide.' });
    return;
  }

  const existing = db
    .prepare('SELECT id, plan, status, billing_cycle, plan_expires_at FROM organizations WHERE id = ?')
    .get(id) as
    | { id: number; plan: string; status: string; billing_cycle: string; plan_expires_at: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Commerce introuvable.' });
    return;
  }

  const rawPlan = cleanStr(req.body?.plan, 30).toLowerCase();
  const rawStatus = cleanStr(req.body?.status, 30).toLowerCase();
  const rawCycle = cleanStr(req.body?.billing_cycle, 20).toLowerCase();
  const rawExpires = cleanStr(req.body?.plan_expires_at, 30);
  const extendDays = Number(req.body?.extend_days) || 0;

  const nextPlan =
    rawPlan === 'decouverte' || rawPlan === 'croissance' || rawPlan === 'entreprise'
      ? rawPlan
      : existing.plan;
  const nextStatus =
    rawStatus === 'active' || rawStatus === 'suspended'
      ? rawStatus
      : existing.status;
  const nextCycle = rawCycle === 'annual' || rawCycle === 'monthly' ? rawCycle : existing.billing_cycle || 'monthly';
  let nextExpires = rawExpires || existing.plan_expires_at || '';
  if (extendDays > 0 && extendDays <= 730) {
    const baseDate = nextExpires && nextExpires >= todayISO() ? nextExpires.slice(0, 10) : todayISO();
    nextExpires = addDaysISO(baseDate, extendDays);
  }

  db.prepare('UPDATE organizations SET plan = ?, status = ?, billing_cycle = ?, plan_expires_at = ? WHERE id = ?').run(
    nextPlan,
    nextStatus,
    nextCycle,
    nextExpires,
    id
  );
  const updated = db
    .prepare('SELECT id, name, plan, status, billing_cycle, plan_expires_at, created_at FROM organizations WHERE id = ?')
    .get(id);
  res.json({ organization: updated });
});

apiRouter.get('/super-admin/organizations/:id', requireSuperAdmin, (req: SuperAdminRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant commerce invalide.' });
    return;
  }

  const org = db
    .prepare(`
      SELECT
        o.id, o.name, o.plan, o.status, o.billing_cycle, o.plan_expires_at, o.business_type, o.created_at,
        (SELECT COUNT(*) FROM stores s WHERE s.organization_id = o.id) AS stores_count,
        (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id) AS users_count,
        (SELECT COUNT(*) FROM products p JOIN stores s ON s.id = p.store_id WHERE s.organization_id = o.id) AS products_count,
        (SELECT COUNT(*) FROM sales sa JOIN stores s ON s.id = sa.store_id WHERE s.organization_id = o.id) AS sales_count,
        (SELECT COALESCE(SUM(sa.total_amount), 0) FROM sales sa JOIN stores s ON s.id = sa.store_id WHERE s.organization_id = o.id) AS revenue_total,
        (SELECT u.full_name FROM users u WHERE u.organization_id = o.id AND u.role = 'admin' ORDER BY u.id ASC LIMIT 1) AS owner_name,
        (SELECT u.email FROM users u WHERE u.organization_id = o.id AND u.role = 'admin' ORDER BY u.id ASC LIMIT 1) AS owner_email,
        (SELECT s.phone FROM stores s WHERE s.organization_id = o.id ORDER BY s.id ASC LIMIT 1) AS owner_phone,
        (SELECT MAX(al.created_at) FROM audit_logs al JOIN stores s ON s.id = al.store_id WHERE s.organization_id = o.id) AS last_activity
      FROM organizations o
      WHERE o.id = ?
    `)
    .get(id);

  if (!org) {
    res.status(404).json({ error: 'Commerce introuvable.' });
    return;
  }

  const stores = db
    .prepare('SELECT id, name, code, address, phone, currency, created_at FROM stores WHERE organization_id = ? ORDER BY id ASC')
    .all(id);
  const users = db
    .prepare('SELECT id, store_id, full_name, email, role, is_active, created_at FROM users WHERE organization_id = ? ORDER BY id ASC')
    .all(id);
  const payments = db
    .prepare('SELECT * FROM subscription_payments WHERE organization_id = ? ORDER BY id DESC LIMIT 20')
    .all(id);
  const recentLogs = db
    .prepare(`
      SELECT al.id, al.user_name, al.action, al.entity_type, al.details, al.created_at
      FROM audit_logs al
      JOIN stores s ON s.id = al.store_id
      WHERE s.organization_id = ?
      ORDER BY al.id DESC
      LIMIT 15
    `)
    .all(id);

  res.json({ organization: org, stores, users, payments, recentLogs });
});

apiRouter.delete('/super-admin/organizations/:id', requireSuperAdmin, (req: SuperAdminRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant commerce invalide.' });
    return;
  }

  const existing = db.prepare('SELECT id, name FROM organizations WHERE id = ?').get(id) as
    | { id: number; name: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Commerce introuvable.' });
    return;
  }

  try {
    db.exec('BEGIN IMMEDIATE');
    const storeRows = db.prepare('SELECT id FROM stores WHERE organization_id = ?').all(id) as { id: number }[];
    const storeIds = storeRows.map((s) => s.id);

    if (storeIds.length > 0) {
      const ph = storeIds.map(() => '?').join(',');
      db.prepare(`DELETE FROM sale_items WHERE sale_id IN (SELECT id FROM sales WHERE store_id IN (${ph}))`).run(...storeIds);
      db.prepare(`DELETE FROM sales WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM customer_payments WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM customers WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM stock_movements WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE store_id IN (${ph}))`).run(...storeIds);
      db.prepare(`DELETE FROM supplier_payments WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM orders WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM suppliers WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM product_packagings WHERE product_id IN (SELECT id FROM products WHERE store_id IN (${ph}))`).run(...storeIds);
      db.prepare(`DELETE FROM products WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM categories WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM units WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM cash_variances WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM expense_categories WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM expenses WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM payment_methods WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM app_settings WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM audit_logs WHERE store_id IN (${ph})`).run(...storeIds);
      db.prepare(`DELETE FROM users WHERE organization_id = ? OR store_id IN (${ph})`).run(id, ...storeIds);
      db.prepare('DELETE FROM stores WHERE organization_id = ?').run(id);
    } else {
      db.prepare('DELETE FROM users WHERE organization_id = ?').run(id);
    }

    db.prepare('DELETE FROM subscription_payments WHERE organization_id = ?').run(id);
    db.prepare('DELETE FROM organizations WHERE id = ?').run(id);
    db.exec('COMMIT');

    res.json({ ok: true, deletedId: id, deletedName: existing.name });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Suppression du commerce impossible.' });
  }
});

apiRouter.post('/super-admin/users/:id/reset-password', requireSuperAdmin, (req: SuperAdminRequest, res: Response) => {
  const id = Number(req.params.id);
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!Number.isInteger(id) || id <= 0 || newPassword.length < 6) {
    res.status(400).json({ error: 'Mot de passe provisoire requis (6 caractères minimum).' });
    return;
  }

  const user = db.prepare('SELECT id, email, full_name FROM users WHERE id = ?').get(id) as
    | { id: number; email: string; full_name: string }
    | undefined;
  if (!user) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), id);
  res.json({ ok: true, userId: id, email: user.email });
});

apiRouter.patch('/super-admin/subscription-payments/:id', requireSuperAdmin, (req: SuperAdminRequest, res: Response) => {
  const id = Number(req.params.id);
  const action = cleanStr(req.body?.action, 20).toLowerCase();
  const noteOverride = cleanStr(req.body?.notes, 300);

  if (!Number.isInteger(id) || id <= 0 || (action !== 'approve' && action !== 'reject')) {
    res.status(400).json({ error: 'Action de validation invalide (approve ou reject).' });
    return;
  }

  const row = db.prepare('SELECT * FROM subscription_payments WHERE id = ?').get(id) as
    | {
        id: number;
        organization_id: number;
        plan: PlanId;
        billing_cycle: 'monthly' | 'annual';
        status: string;
        notes: string;
      }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Demande de paiement introuvable.' });
    return;
  }
  if (row.status !== 'pending_validation') {
    res.status(400).json({ error: 'Cette demande a déjà été traitée.' });
    return;
  }

  const nowDate = todayISO();
  const validator = req.superAdmin?.fullName || 'Propriétaire FrigoGest';

  try {
    db.exec('BEGIN IMMEDIATE');
    if (action === 'approve') {
      const durationDays = row.billing_cycle === 'annual' ? 365 : 30;
      const periodEnd = addDaysISO(nowDate, durationDays);
      db.prepare(`
        UPDATE subscription_payments
        SET status = 'paid', period_start = ?, period_end = ?, validated_by = ?, validated_at = datetime('now'),
            notes = CASE WHEN ? != '' THEN ? ELSE notes END
        WHERE id = ?
      `).run(nowDate, periodEnd, validator, noteOverride, noteOverride, id);

      db.prepare(`
        UPDATE organizations
        SET plan = ?, billing_cycle = ?, plan_expires_at = ?, status = 'active'
        WHERE id = ?
      `).run(row.plan, row.billing_cycle, periodEnd, row.organization_id);
    } else {
      db.prepare(`
        UPDATE subscription_payments
        SET status = 'rejected', validated_by = ?, validated_at = datetime('now'),
            notes = CASE WHEN ? != '' THEN ? ELSE notes END
        WHERE id = ?
      `).run(validator, noteOverride, noteOverride, id);
    }
    db.exec('COMMIT');

    const updatedPayment = db.prepare('SELECT * FROM subscription_payments WHERE id = ?').get(id);
    const updatedOrg = db
      .prepare('SELECT id, name, plan, status, billing_cycle, plan_expires_at FROM organizations WHERE id = ?')
      .get(row.organization_id);
    res.json({ payment: updatedPayment, organization: updatedOrg });
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur lors de la validation.' });
  }
});

apiRouter.patch('/super-admin/messages/:id', requireSuperAdmin, (req: SuperAdminRequest, res: Response) => {
  const id = Number(req.params.id);
  const status = cleanStr(req.body?.status, 20).toLowerCase();
  if (!Number.isInteger(id) || id <= 0 || !['new', 'read', 'replied'].includes(status)) {
    res.status(400).json({ error: 'Paramètres de statut invalides.' });
    return;
  }

  const result = db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run(status, id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Message introuvable.' });
    return;
  }
  res.json({ ok: true, id, status });
});

apiRouter.delete('/super-admin/messages/:id', requireSuperAdmin, (req: SuperAdminRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Identifiant invalide.' });
    return;
  }

  const result = db.prepare('DELETE FROM contact_messages WHERE id = ?').run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Message introuvable.' });
    return;
  }
  res.json({ ok: true });
});


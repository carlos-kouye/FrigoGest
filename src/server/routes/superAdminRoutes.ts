import express, { type Request, type Response } from 'express';
import { db } from '../db.ts';
import {
  type SuperAdminRequest,
  checkRateLimit,
  clearRateLimit,
  formatLockoutMessage,
  getClientIp,
  hashPassword,
  isSuperAdminEnvKeyConfigured,
  recordFailedAttempt,
  requireSuperAdmin,
  revokeToken,
  signSuperAdminToken,
  verifyPassword,
  verifySuperAdminEnvKey,
} from '../auth.ts';
import {
  type PlanId,
  addDaysISO,
  asyncHandler,
  cleanStr,
  getFeexPayConfig,
  getStripeConfig,
  todayISO,
  verifyAndSyncFeexPayReference,
  verifyAndSyncStripeSession,
} from '../lib/helpers.ts';

export const superAdminRouter = express.Router();

// ============================================================================
// PLATFORM OWNER / SUPER-ADMIN ROUTES
// ============================================================================

superAdminRouter.get(
  '/super-admin/status',
  asyncHandler(async (_req: Request, res: Response) => {
    const ownerRow = await db.get<{ email: string; full_name: string }>(
      'SELECT email, full_name FROM platform_owner WHERE id = 1'
    );
    const envPasscodeConfigured = isSuperAdminEnvKeyConfigured();
    res.json({
      claimed: Boolean(ownerRow),
      envPasscodeConfigured,
      ownerEmail: ownerRow?.email ?? null,
    });
  })
);

superAdminRouter.post(
  '/super-admin/claim',
  asyncHandler(async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const claimKey = `sa-claim:${ip}`;
    const rl = await checkRateLimit(claimKey, 10);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      res.status(429).json({ error: formatLockoutMessage(rl.retryAfterSeconds), retryAfterSeconds: rl.retryAfterSeconds });
      return;
    }

    if (isSuperAdminEnvKeyConfigured()) {
      await recordFailedAttempt(claimKey, 10);
      res.status(409).json({ error: 'Une clé propriétaire serveur est déjà configurée. Utilisez la connexion directe.' });
      return;
    }

    const fullName = cleanStr(req.body?.fullName, 120) || 'Propriétaire FrigoGest';
    const email = cleanStr(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !email.includes('@') || password.length < 8) {
      await recordFailedAttempt(claimKey, 10);
      res.status(400).json({ error: 'Renseignez un email valide et un mot de passe d’au moins 8 caractères.' });
      return;
    }

    try {
      const result = await db.transaction(async (tx) => {
        const existing = (await tx.get<{ c: number }>('SELECT COUNT(*) as c FROM platform_owner')) ?? { c: 0 };
        if (existing.c > 0) {
          return { conflict: true as const };
        }
        const hash = hashPassword(password);
        await tx.run('INSERT INTO platform_owner (id, email, full_name, password_hash) VALUES (1, ?, ?, ?)', email, fullName, hash);
        return { conflict: false as const };
      });

      if (result.conflict) {
        await recordFailedAttempt(claimKey, 10);
        res.status(409).json({ error: 'Le compte propriétaire plateforme est déjà initialisé.' });
        return;
      }

      await clearRateLimit(claimKey);
      const token = signSuperAdminToken(email, fullName);
      res.status(201).json({
        token,
        owner: { email, fullName },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Impossible d’initialiser le compte propriétaire.' });
    }
  })
);

superAdminRouter.post(
  '/super-admin/login',
  asyncHandler(async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const rateKey = `sa-login:${ip}`;
    const rl = await checkRateLimit(rateKey);
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      res.status(429).json({
        error: formatLockoutMessage(rl.retryAfterSeconds),
        retryAfterSeconds: rl.retryAfterSeconds,
      });
      return;
    }

    const emailInput = cleanStr(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!password) {
      res.status(400).json({ error: 'Mot de passe ou clé propriétaire requis.' });
      return;
    }

    const rejectInvalid = async (baseMsg: string) => {
      const state = await recordFailedAttempt(rateKey);
      if (state.locked) {
        res.setHeader('Retry-After', String(state.retryAfterSeconds));
        res.status(429).json({
          error: formatLockoutMessage(state.retryAfterSeconds),
          retryAfterSeconds: state.retryAfterSeconds,
        });
        return;
      }
      res.status(401).json({
        error: `${baseMsg} (${state.remainingAttempts} tentative${state.remainingAttempts > 1 ? 's' : ''} restante${state.remainingAttempts > 1 ? 's' : ''} avant blocage).`,
        remainingAttempts: state.remainingAttempts,
      });
    };

    if (isSuperAdminEnvKeyConfigured()) {
      if (!verifySuperAdminEnvKey(password)) {
        await rejectInvalid('Clé propriétaire invalide.');
        return;
      }
      await clearRateLimit(rateKey);
      const ownerEmail = emailInput || 'proprietaire@frigogest.app';
      const fullName = 'Propriétaire FrigoGest';
      const token = signSuperAdminToken(ownerEmail, fullName);
      res.json({ token, owner: { email: ownerEmail, fullName } });
      return;
    }

    const ownerRow = await db.get<{ email: string; full_name: string; password_hash: string }>(
      'SELECT email, full_name, password_hash FROM platform_owner WHERE id = 1'
    );

    if (!ownerRow) {
      res.status(400).json({ error: 'Aucun compte propriétaire n’est encore configuré. Créez votre accès ci-dessous.' });
      return;
    }

    if (emailInput && emailInput !== ownerRow.email.toLowerCase()) {
      await rejectInvalid('Identifiants propriétaire incorrects.');
      return;
    }

    if (!verifyPassword(password, ownerRow.password_hash)) {
      await rejectInvalid('Identifiants propriétaire incorrects.');
      return;
    }

    await clearRateLimit(rateKey);
    const token = signSuperAdminToken(ownerRow.email, ownerRow.full_name);
    res.json({ token, owner: { email: ownerRow.email, fullName: ownerRow.full_name } });
  })
);

superAdminRouter.post('/super-admin/logout', requireSuperAdmin, (req: SuperAdminRequest, res: Response) => {
  if (req.authToken) revokeToken(req.authToken);
  res.json({ ok: true });
});

superAdminRouter.get(
  '/super-admin/overview',
  requireSuperAdmin,
  asyncHandler(async (_req: SuperAdminRequest, res: Response) => {
    const orgRows = await db.all<{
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
    }>(
      `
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
      `
    );

    const messages = await db.all(
      'SELECT id, full_name, business_name, email, phone, message, status, created_at FROM contact_messages ORDER BY id DESC'
    );

    const subscriptionPayments = await db.all<{ status: string; amount: number }>(
      `
      SELECT
        sp.*,
        o.name AS organization_name,
        (SELECT u.email FROM users u WHERE u.organization_id = o.id AND u.role = 'admin' ORDER BY u.id ASC LIMIT 1) AS owner_email
      FROM subscription_payments sp
      JOIN organizations o ON o.id = sp.organization_id
      ORDER BY sp.id DESC
      LIMIT 150
      `
    );

    const unreadLeadsRow = (await db.get<{ c: number }>("SELECT COUNT(*) as c FROM contact_messages WHERE status = 'new'")) ?? { c: 0 };
    const feex = getFeexPayConfig();
    const stripe = getStripeConfig();

    const stats = {
      totalOrgs: orgRows.length,
      activeOrgs: orgRows.filter((o) => o.status === 'active').length,
      suspendedOrgs: orgRows.filter((o) => o.status === 'suspended').length,
      paidOrgs: orgRows.filter((o) => o.plan === 'croissance' || o.plan === 'entreprise').length,
      totalStores: orgRows.reduce((sum, o) => sum + Number(o.stores_count || 0), 0),
      totalUsers: orgRows.reduce((sum, o) => sum + Number(o.users_count || 0), 0),
      totalProducts: orgRows.reduce((sum, o) => sum + Number(o.products_count || 0), 0),
      totalSales: orgRows.reduce((sum, o) => sum + Number(o.sales_count || 0), 0),
      unreadLeads: unreadLeadsRow.c,
      pendingPaymentRequests: subscriptionPayments.filter((p) => p.status === 'pending_validation').length,
      verifiedBillingRevenue: subscriptionPayments
        .filter((p) => p.status === 'paid')
        .reduce((sum, p) => sum + Number(p.amount || 0), 0),
    };

    res.json({
      stats,
      feexpay: { configured: feex.configured, mode: feex.mode },
      stripe: { configured: stripe.configured, mode: stripe.mode, currency: stripe.currency },
      organizations: orgRows,
      messages,
      subscriptionPayments,
    });
  })
);

superAdminRouter.patch(
  '/super-admin/organizations/:id',
  requireSuperAdmin,
  asyncHandler(async (req: SuperAdminRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant commerce invalide.' });
      return;
    }

    const existing = await db.get<{ id: number; plan: string; status: string; billing_cycle: string; plan_expires_at: string }>(
      'SELECT id, plan, status, billing_cycle, plan_expires_at FROM organizations WHERE id = ?',
      id
    );
    if (!existing) {
      res.status(404).json({ error: 'Commerce introuvable.' });
      return;
    }

    const rawPlan = cleanStr(req.body?.plan, 30).toLowerCase();
    const rawStatus = cleanStr(req.body?.status, 30).toLowerCase();
    const rawCycle = cleanStr(req.body?.billing_cycle, 20).toLowerCase();
    const rawExpires = cleanStr(req.body?.plan_expires_at, 30);
    const extendDays = Number(req.body?.extend_days) || 0;

    const nextPlan = rawPlan === 'decouverte' || rawPlan === 'croissance' || rawPlan === 'entreprise' ? rawPlan : existing.plan;
    const nextStatus = rawStatus === 'active' || rawStatus === 'suspended' ? rawStatus : existing.status;
    const nextCycle = rawCycle === 'annual' || rawCycle === 'monthly' ? rawCycle : existing.billing_cycle || 'monthly';
    let nextExpires = rawExpires || existing.plan_expires_at || '';
    if (extendDays > 0 && extendDays <= 730) {
      const baseDate = nextExpires && nextExpires >= todayISO() ? nextExpires.slice(0, 10) : todayISO();
      nextExpires = addDaysISO(baseDate, extendDays);
    }

    await db.run(
      'UPDATE organizations SET plan = ?, status = ?, billing_cycle = ?, plan_expires_at = ? WHERE id = ?',
      nextPlan,
      nextStatus,
      nextCycle,
      nextExpires,
      id
    );
    const updated = await db.get('SELECT id, name, plan, status, billing_cycle, plan_expires_at, created_at FROM organizations WHERE id = ?', id);
    res.json({ organization: updated });
  })
);

superAdminRouter.get(
  '/super-admin/organizations/:id',
  requireSuperAdmin,
  asyncHandler(async (req: SuperAdminRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant commerce invalide.' });
      return;
    }

    const org = await db.get(
      `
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
      `,
      id
    );

    if (!org) {
      res.status(404).json({ error: 'Commerce introuvable.' });
      return;
    }

    const [stores, users, payments, recentLogs] = await Promise.all([
      db.all('SELECT id, name, code, address, phone, currency, created_at FROM stores WHERE organization_id = ? ORDER BY id ASC', id),
      db.all('SELECT id, store_id, full_name, email, role, is_active, created_at FROM users WHERE organization_id = ? ORDER BY id ASC', id),
      db.all('SELECT * FROM subscription_payments WHERE organization_id = ? ORDER BY id DESC LIMIT 20', id),
      db.all(
        `
        SELECT al.id, al.user_name, al.action, al.entity_type, al.details, al.created_at
        FROM audit_logs al
        JOIN stores s ON s.id = al.store_id
        WHERE s.organization_id = ?
        ORDER BY al.id DESC
        LIMIT 15
        `,
        id
      ),
    ]);

    res.json({ organization: org, stores, users, payments, recentLogs });
  })
);

superAdminRouter.delete(
  '/super-admin/organizations/:id',
  requireSuperAdmin,
  asyncHandler(async (req: SuperAdminRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant commerce invalide.' });
      return;
    }

    const existing = await db.get<{ id: number; name: string }>('SELECT id, name FROM organizations WHERE id = ?', id);
    if (!existing) {
      res.status(404).json({ error: 'Commerce introuvable.' });
      return;
    }

    try {
      await db.transaction(async (tx) => {
        const storeRows = await tx.all<{ id: number }>('SELECT id FROM stores WHERE organization_id = ?', id);
        const storeIds = storeRows.map((s) => s.id);

        if (storeIds.length > 0) {
          const ph = storeIds.map(() => '?').join(',');
          await tx.run(`DELETE FROM sale_items WHERE sale_id IN (SELECT id FROM sales WHERE store_id IN (${ph}))`, ...storeIds);
          await tx.run(`DELETE FROM sales WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM customer_payments WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM customers WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM stock_movements WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE store_id IN (${ph}))`, ...storeIds);
          await tx.run(`DELETE FROM supplier_payments WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM orders WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM suppliers WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM product_packagings WHERE product_id IN (SELECT id FROM products WHERE store_id IN (${ph}))`, ...storeIds);
          await tx.run(`DELETE FROM products WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM categories WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM units WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM cash_variances WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM expense_categories WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM expenses WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM payment_methods WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM app_settings WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM audit_logs WHERE store_id IN (${ph})`, ...storeIds);
          await tx.run(`DELETE FROM users WHERE organization_id = ? OR store_id IN (${ph})`, id, ...storeIds);
          await tx.run('DELETE FROM stores WHERE organization_id = ?', id);
        } else {
          await tx.run('DELETE FROM users WHERE organization_id = ?', id);
        }

        await tx.run('DELETE FROM subscription_payments WHERE organization_id = ?', id);
        await tx.run('DELETE FROM organizations WHERE id = ?', id);
      });

      res.json({ ok: true, deletedId: id, deletedName: existing.name });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Suppression du commerce impossible.' });
    }
  })
);

superAdminRouter.post(
  '/super-admin/users/:id/reset-password',
  requireSuperAdmin,
  asyncHandler(async (req: SuperAdminRequest, res: Response) => {
    const id = Number(req.params.id);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!Number.isInteger(id) || id <= 0 || newPassword.length < 6) {
      res.status(400).json({ error: 'Mot de passe provisoire requis (6 caractères minimum).' });
      return;
    }

    const user = await db.get<{ id: number; email: string; full_name: string }>('SELECT id, email, full_name FROM users WHERE id = ?', id);
    if (!user) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }

    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(newPassword), id);
    res.json({ ok: true, userId: id, email: user.email });
  })
);

superAdminRouter.patch(
  '/super-admin/subscription-payments/:id',
  requireSuperAdmin,
  asyncHandler(async (req: SuperAdminRequest, res: Response) => {
    const id = Number(req.params.id);
    const action = cleanStr(req.body?.action, 20).toLowerCase();
    const noteOverride = cleanStr(req.body?.notes, 300);

    if (!Number.isInteger(id) || id <= 0 || (action !== 'approve' && action !== 'reject')) {
      res.status(400).json({ error: 'Action de validation invalide (approve ou reject).' });
      return;
    }

    const row = await db.get<{
      id: number;
      organization_id: number;
      plan: PlanId;
      billing_cycle: 'monthly' | 'annual';
      status: string;
      notes: string;
    }>('SELECT * FROM subscription_payments WHERE id = ?', id);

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
      await db.transaction(async (tx) => {
        if (action === 'approve') {
          const durationDays = row.billing_cycle === 'annual' ? 365 : 30;
          const periodEnd = addDaysISO(nowDate, durationDays);
          await tx.run(
            `
            UPDATE subscription_payments
            SET status = 'paid', period_start = ?, period_end = ?, validated_by = ?, validated_at = datetime('now'),
                notes = CASE WHEN ? != '' THEN ? ELSE notes END
            WHERE id = ?
            `,
            nowDate,
            periodEnd,
            validator,
            noteOverride,
            noteOverride,
            id
          );

          await tx.run(
            `
            UPDATE organizations
            SET plan = ?, billing_cycle = ?, plan_expires_at = ?, status = 'active'
            WHERE id = ?
            `,
            row.plan,
            row.billing_cycle,
            periodEnd,
            row.organization_id
          );
        } else {
          await tx.run(
            `
            UPDATE subscription_payments
            SET status = 'rejected', validated_by = ?, validated_at = datetime('now'),
                notes = CASE WHEN ? != '' THEN ? ELSE notes END
            WHERE id = ?
            `,
            validator,
            noteOverride,
            noteOverride,
            id
          );
        }
      });

      const updatedPayment = await db.get('SELECT * FROM subscription_payments WHERE id = ?', id);
      const updatedOrg = await db.get(
        'SELECT id, name, plan, status, billing_cycle, plan_expires_at FROM organizations WHERE id = ?',
        row.organization_id
      );
      res.json({ payment: updatedPayment, organization: updatedOrg });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur lors de la validation.' });
    }
  })
);

superAdminRouter.post(
  '/super-admin/subscription-payments/:id/verify-feexpay',
  requireSuperAdmin,
  asyncHandler(async (req: SuperAdminRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant paiement invalide.' });
      return;
    }
    const row = await db.get<{ provider_reference: string; payment_channel: string }>(
      'SELECT provider_reference, payment_channel FROM subscription_payments WHERE id = ?',
      id
    );
    if (!row || !row.provider_reference) {
      res.status(400).json({ error: 'Aucune référence FeexPay associée à ce paiement.' });
      return;
    }
    try {
      const result = await verifyAndSyncFeexPayReference(row.provider_reference);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Vérification FeexPay impossible.' });
    }
  })
);

superAdminRouter.post(
  '/super-admin/subscription-payments/:id/verify-stripe',
  requireSuperAdmin,
  asyncHandler(async (req: SuperAdminRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant paiement invalide.' });
      return;
    }
    const row = await db.get<{ provider_reference: string; payment_channel: string }>(
      'SELECT provider_reference, payment_channel FROM subscription_payments WHERE id = ?',
      id
    );
    if (!row || !row.provider_reference) {
      res.status(400).json({ error: 'Aucune session Stripe associée à ce paiement.' });
      return;
    }
    try {
      const result = await verifyAndSyncStripeSession(row.provider_reference);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Vérification Stripe impossible.' });
    }
  })
);

superAdminRouter.patch(
  '/super-admin/messages/:id',
  requireSuperAdmin,
  asyncHandler(async (req: SuperAdminRequest, res: Response) => {
    const id = Number(req.params.id);
    const status = cleanStr(req.body?.status, 20).toLowerCase();
    if (!Number.isInteger(id) || id <= 0 || !['new', 'read', 'replied'].includes(status)) {
      res.status(400).json({ error: 'Paramètres de statut invalides.' });
      return;
    }

    const result = await db.run('UPDATE contact_messages SET status = ? WHERE id = ?', status, id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Message introuvable.' });
      return;
    }
    res.json({ ok: true, id, status });
  })
);

superAdminRouter.delete(
  '/super-admin/messages/:id',
  requireSuperAdmin,
  asyncHandler(async (req: SuperAdminRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identifiant invalide.' });
      return;
    }

    const result = await db.run('DELETE FROM contact_messages WHERE id = ?', id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Message introuvable.' });
      return;
    }
    res.json({ ok: true });
  })
);

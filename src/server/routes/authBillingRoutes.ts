import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import { db, ensureStoreDefaults, seedDemoDataset } from '../db.ts';
import {
  type AuthedRequest,
  DEFAULT_ROLE_PERMISSIONS,
  type UserRole,
  hashPassword,
  logAudit,
  requireAuth,
  requirePermission,
  revokeToken,
  signToken,
  verifyPassword,
} from '../auth.ts';
import {
  PLAN_PRICING,
  type PlanId,
  asyncHandler,
  checkOrgQuota,
  cleanStr,
  getBillingGateways,
  getFeexPayConfig,
  getOrgPlanAndUsage,
  verifyAndSyncFeexPayReference,
} from '../lib/helpers.ts';

export const authBillingRouter = express.Router();

authBillingRouter.get(
  '/auth/status',
  asyncHandler(async (_req: Request, res: Response) => {
    const countRow = (await db.get<{ c: number }>('SELECT COUNT(*) as c FROM users')) ?? { c: 0 };
    res.json({
      allowRegistration: true,
      initialized: countRow.c > 0,
      defaultStoreName: 'Ma Poissonnerie',
      currency: 'FCFA',
    });
  })
);

const handleRegisterAccount = asyncHandler(async (req: Request, res: Response) => {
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
    const created = await db.transaction(async (tx) => {
      const existingEmail = await tx.get('SELECT id FROM users WHERE email = ?', email);
      if (existingEmail) {
        return { conflict: true as const };
      }

      const orgRes = await tx.run(
        "INSERT INTO organizations (name, plan, status, billing_cycle, onboarding_completed) VALUES (?, 'decouverte', 'active', ?, 0)",
        storeName,
        billingCycle
      );
      const orgId = orgRes.lastInsertRowid;
      const storeCode = `ORG-${orgId}-${Math.floor(100 + Math.random() * 899)}`;

      const storeRes = await tx.run(
        'INSERT INTO stores (organization_id, name, code, address, phone, currency) VALUES (?, ?, ?, ?, ?, ?)',
        orgId,
        storeName,
        storeCode,
        '',
        '',
        currency
      );
      const storeId = storeRes.lastInsertRowid;

      const hash = hashPassword(password);
      const perms = JSON.stringify(DEFAULT_ROLE_PERMISSIONS.admin);
      const userRes = await tx.run(
        'INSERT INTO users (organization_id, store_id, full_name, email, password_hash, role, permissions, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
        orgId,
        storeId,
        fullName,
        email,
        hash,
        'admin',
        perms
      );
      const adminId = userRes.lastInsertRowid;

      await ensureStoreDefaults(storeId, tx);

      await tx.run(
        "INSERT INTO app_settings (key, store_id, value) VALUES ('currency', ?, ?) ON CONFLICT(key, store_id) DO UPDATE SET value = excluded.value",
        storeId,
        currency
      );

      if (requestedPlan !== 'decouverte') {
        const expectedAmount =
          billingCycle === 'annual' ? PLAN_PRICING[requestedPlan].annual : PLAN_PRICING[requestedPlan].monthly;
        await tx.run(
          `INSERT INTO subscription_payments (
            organization_id, plan, billing_cycle, amount, currency, payment_channel,
            provider_reference, status, notes, created_by_name
          ) VALUES (?, ?, ?, ?, 'FCFA', 'manual', '', 'pending_validation', ?, ?)`,
          orgId,
          requestedPlan,
          billingCycle,
          expectedAmount,
          `Formule ${PLAN_PRICING[requestedPlan].label} choisie à l’inscription (en attente de règlement/validation)`,
          fullName
        );
      }

      await tx.run(
        'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
        storeId,
        adminId,
        fullName,
        'REGISTER_ORG_ADMIN',
        'user',
        String(adminId),
        `Création espace commercial "${storeName}" (${email})`
      );

      return { conflict: false as const, orgId, storeId, adminId };
    });

    if (created.conflict) {
      res.status(409).json({ error: 'Un compte avec cet email existe déjà. Veuillez vous connecter.' });
      return;
    }

    if (seedDemo) {
      await seedDemoDataset(created.storeId, created.adminId, fullName);
    }

    const token = signToken({
      id: created.adminId,
      email,
      role: 'admin',
      store_id: created.storeId,
      organization_id: created.orgId,
    });
    res.status(201).json({
      token,
      user: {
        id: created.adminId,
        organization_id: created.orgId,
        store_id: created.storeId,
        activeStoreId: created.storeId,
        full_name: fullName,
        email,
        role: 'admin',
        permissions: DEFAULT_ROLE_PERMISSIONS.admin,
        plan: 'decouverte',
        onboarding_completed: 0,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur lors de la création du compte.' });
  }
});

authBillingRouter.post('/auth/register', handleRegisterAccount);
authBillingRouter.post('/auth/bootstrap', handleRegisterAccount);

authBillingRouter.post(
  '/auth/login',
  asyncHandler(async (req: Request, res: Response) => {
    const email = cleanStr(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email et mot de passe requis.' });
      return;
    }

    const user = await db.get<{
      id: number;
      organization_id: number;
      store_id: number;
      full_name: string;
      email: string;
      password_hash: string;
      role: UserRole;
      permissions: string;
      is_active: number;
    }>(
      'SELECT id, organization_id, store_id, full_name, email, password_hash, role, permissions, is_active FROM users WHERE email = ?',
      email
    );

    if (!user || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Identifiants incorrects.' });
      return;
    }
    if (user.is_active !== 1) {
      res.status(403).json({ error: 'Ce compte utilisateur est désactivé.' });
      return;
    }

    const orgRow = await db.get<{ status: string; plan: PlanId; onboarding_completed: number }>(
      'SELECT status, plan, onboarding_completed FROM organizations WHERE id = ?',
      user.organization_id
    );
    if (orgRow && orgRow.status === 'suspended') {
      res.status(403).json({
        error: 'L’accès de votre espace commercial est temporairement suspendu par l’administration FrigoGest.',
      });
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
    await logAudit(user.store_id, { id: user.id, full_name: user.full_name }, 'LOGIN', 'session', user.id, 'Connexion réussie');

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
  })
);

authBillingRouter.post('/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
  if (req.authToken) revokeToken(req.authToken);
  res.json({ ok: true });
});

authBillingRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ user: req.user });
});

authBillingRouter.post(
  '/contact',
  asyncHandler(async (req: Request, res: Response) => {
    const fullName = cleanStr(req.body?.fullName, 120);
    const businessName = cleanStr(req.body?.businessName, 140);
    const email = cleanStr(req.body?.email, 160);
    const phone = cleanStr(req.body?.phone, 60);
    const message = cleanStr(req.body?.message, 1500);

    if (!fullName || !email || !email.includes('@') || !message) {
      res.status(400).json({ error: 'Veuillez renseigner votre nom, un email valide et votre message.' });
      return;
    }

    await db.run(
      'INSERT INTO contact_messages (full_name, business_name, email, phone, message) VALUES (?, ?, ?, ?, ?)',
      fullName,
      businessName,
      email,
      phone,
      message
    );

    res.status(201).json({
      ok: true,
      message: 'Votre demande a bien été enregistrée. Notre équipe vous répondra sous 24h ouvrées.',
    });
  })
);

authBillingRouter.get(
  '/stores',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    if (req.user!.role === 'admin') {
      const stores = await db.all('SELECT * FROM stores WHERE organization_id = ? ORDER BY id ASC', req.user!.organization_id);
      res.json({ stores });
      return;
    }
    const store = await db.all(
      'SELECT * FROM stores WHERE id = ? AND organization_id = ?',
      req.user!.store_id,
      req.user!.organization_id
    );
    res.json({ stores: store });
  })
);

authBillingRouter.post(
  '/stores',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const quotaErr = await checkOrgQuota(req.user!.organization_id, 'stores');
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
      const result = await db.run(
        'INSERT INTO stores (organization_id, name, code, address, phone, currency) VALUES (?, ?, ?, ?, ?, ?)',
        req.user!.organization_id,
        name,
        code,
        address,
        phone,
        currency
      );
      const newId = result.lastInsertRowid;
      await ensureStoreDefaults(newId);
      await logAudit(req.user!.activeStoreId, req.user, 'CREATE_STORE', 'store', newId, `Nouvel établissement : ${name}`);
      const created = await db.get('SELECT * FROM stores WHERE id = ?', newId);
      res.status(201).json({ store: created });
    } catch {
      res.status(409).json({ error: 'Un établissement avec ce code existe déjà.' });
    }
  })
);

authBillingRouter.patch(
  '/organization/setup',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const orgId = req.user!.organization_id;
    const storeId = req.user!.activeStoreId;
    const storeName = cleanStr(req.body?.storeName, 140);
    const address = cleanStr(req.body?.address, 220);
    const phone = cleanStr(req.body?.phone, 60);
    const currency = cleanStr(req.body?.currency, 10).toUpperCase() || 'FCFA';
    const businessType = cleanStr(req.body?.businessType, 120) || 'Poissonnerie & produits congelés';

    await db.transaction(async (tx) => {
      if (storeName) {
        await tx.run(
          'UPDATE organizations SET name = ?, business_type = ?, onboarding_completed = 1 WHERE id = ?',
          storeName,
          businessType,
          orgId
        );
        await tx.run(
          'UPDATE stores SET name = ?, address = ?, phone = ?, currency = ? WHERE id = ? AND organization_id = ?',
          storeName,
          address,
          phone,
          currency,
          storeId,
          orgId
        );
      } else {
        await tx.run('UPDATE organizations SET business_type = ?, onboarding_completed = 1 WHERE id = ?', businessType, orgId);
        await tx.run(
          'UPDATE stores SET address = ?, phone = ?, currency = ? WHERE id = ? AND organization_id = ?',
          address,
          phone,
          currency,
          storeId,
          orgId
        );
      }
      await tx.run(
        "INSERT INTO app_settings (key, store_id, value) VALUES ('currency', ?, ?) ON CONFLICT(key, store_id) DO UPDATE SET value = excluded.value",
        storeId,
        currency
      );
      await tx.run(
        'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
        storeId,
        req.user!.id,
        req.user!.full_name,
        'ORG_ONBOARDING_SETUP',
        'organization',
        String(orgId),
        'Configuration initiale de l’entreprise complétée'
      );
    });

    const store = await db.get('SELECT * FROM stores WHERE id = ?', storeId);
    res.json({ ok: true, onboarding_completed: 1, store });
  })
);

authBillingRouter.get(
  '/billing/subscription',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const orgId = req.user!.organization_id;
    const info = await getOrgPlanAndUsage(orgId);
    const payments = await db.all('SELECT * FROM subscription_payments WHERE organization_id = ? ORDER BY id DESC LIMIT 50', orgId);
    const feex = getFeexPayConfig();

    res.json({
      organization: info.org,
      limits: info.limits,
      usage: info.usage,
      pricing: PLAN_PRICING,
      gateways: getBillingGateways(),
      feexpay: { configured: feex.configured, mode: feex.mode },
      payments,
    });
  })
);

authBillingRouter.post(
  '/billing/requests',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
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

    const allowedChannels = ['feexpay', 'mtn_momo', 'moov_money', 'celtiis_cash', 'bank_transfer', 'manual'];
    const paymentChannel = allowedChannels.includes(rawChannel) ? rawChannel : 'mtn_momo';
    const planId = rawPlan as 'croissance' | 'entreprise';
    const amount = billingCycle === 'annual' ? PLAN_PRICING[planId].annual : PLAN_PRICING[planId].monthly;

    const result = await db.run(
      `INSERT INTO subscription_payments (
        organization_id, plan, billing_cycle, amount, currency,
        payment_channel, provider_reference, status, notes, created_by_name
      ) VALUES (?, ?, ?, ?, 'FCFA', ?, ?, 'pending_validation', ?, ?)`,
      orgId,
      planId,
      billingCycle,
      amount,
      paymentChannel,
      providerReference,
      notes,
      req.user!.full_name
    );

    const created = await db.get('SELECT * FROM subscription_payments WHERE id = ?', result.lastInsertRowid);
    await logAudit(
      req.user!.activeStoreId,
      req.user,
      'BILLING_REQUEST',
      'subscription_payment',
      result.lastInsertRowid,
      `Demande plan ${PLAN_PRICING[planId].label} (${billingCycle}) · ${amount} FCFA via ${paymentChannel}`
    );

    res.status(201).json({
      payment: created,
      message: 'Demande enregistrée. Le propriétaire FrigoGest activera votre plan après vérification de votre référence.',
    });
  })
);

authBillingRouter.post(
  '/billing/feexpay/initiate',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const feex = getFeexPayConfig();
    if (!feex.configured) {
      res.status(400).json({
        error:
          'FeexPay n’est pas encore configuré sur le serveur (ajoutez FEEXPAY_SHOP_ID et FEEXPAY_API_KEY dans votre .env ou sur Vercel). Vous pouvez utiliser le transfert manuel ci-dessous en attendant.',
      });
      return;
    }

    const orgId = req.user!.organization_id;
    const rawPlan = cleanStr(req.body?.plan, 30).toLowerCase();
    const billingCycle = req.body?.billingCycle === 'annual' ? 'annual' : 'monthly';
    const phoneNumber = cleanStr(req.body?.phoneNumber, 30).replace(/[^\d]/g, '');
    const network = cleanStr(req.body?.network, 20).toUpperCase() || 'MTN';
    const email = cleanStr(req.body?.email, 160) || req.user!.email;

    if (rawPlan !== 'croissance' && rawPlan !== 'entreprise') {
      res.status(400).json({ error: 'Choisissez un plan payant valide (Croissance ou Entreprise).' });
      return;
    }
    if (phoneNumber.length < 8) {
      res.status(400).json({ error: 'Indiquez le numéro Mobile Money avec indicatif (ex: 2290197000000).' });
      return;
    }

    const planId = rawPlan as 'croissance' | 'entreprise';
    const amount = billingCycle === 'annual' ? PLAN_PRICING[planId].annual : PLAN_PRICING[planId].monthly;
    const endpoint =
      feex.mode === 'live'
        ? `${feex.baseUrl}/api/transactions/requesttopay/integration`
        : `${feex.baseUrl}/api/transactions/public/requesttopay/init`;

    const feexResp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${feex.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        shop: feex.shopId,
        amount,
        phoneNumber,
        network,
        email,
        first_name: req.user!.full_name.split(' ')[0] || 'Client',
        last_name: req.user!.full_name.split(' ').slice(1).join(' ') || 'FrigoGest',
        description: `Abonnement FrigoGest ${PLAN_PRICING[planId].label} (${billingCycle})`,
        callback_info: `org_${orgId}_${planId}_${billingCycle}`,
      }),
    });

    const data = (await feexResp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!feexResp.ok) {
      res.status(feexResp.status).json({
        error: String(data?.message || data?.error || 'FeexPay n’a pas pu initier la transaction.'),
      });
      return;
    }

    const reference = cleanStr(
      String(data?.reference || (data?.data as Record<string, unknown> | undefined)?.reference || data?.order_id || ''),
      140
    );
    if (!reference) {
      res.status(502).json({ error: 'Référence de transaction non renvoyée par FeexPay.' });
      return;
    }

    const insertRes = await db.run(
      `INSERT INTO subscription_payments (
        organization_id, plan, billing_cycle, amount, currency,
        payment_channel, provider_reference, status, notes, created_by_name
      ) VALUES (?, ?, ?, ?, 'FCFA', 'feexpay', ?, 'pending_validation', ?, ?)`,
      orgId,
      planId,
      billingCycle,
      amount,
      reference,
      `Paiement FeexPay (${feex.mode}) · ${network} · ${phoneNumber}`,
      req.user!.full_name
    );

    const payment = await db.get('SELECT * FROM subscription_payments WHERE id = ?', insertRes.lastInsertRowid);
    await logAudit(
      req.user!.activeStoreId,
      req.user,
      'FEEXPAY_INITIATE',
      'subscription_payment',
      insertRes.lastInsertRowid,
      `FeexPay ${feex.mode} · Réf ${reference} (${amount} FCFA)`
    );

    res.status(201).json({
      ok: true,
      mode: feex.mode,
      reference,
      paymentUrl: data?.payment_url || (data?.data as Record<string, unknown> | undefined)?.payment_url || null,
      payment,
      message: 'Demande envoyée sur le téléphone du payeur. Validez le code PIN Mobile Money puis vérifiez le statut.',
    });
  })
);

authBillingRouter.post(
  '/billing/feexpay/verify/:reference',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const reference = cleanStr(req.params.reference, 140);
    if (!reference) {
      res.status(400).json({ error: 'Référence FeexPay manquante.' });
      return;
    }
    try {
      const result = await verifyAndSyncFeexPayReference(reference, req.user!.organization_id);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Vérification FeexPay impossible.' });
    }
  })
);

authBillingRouter.post(
  '/webhooks/feexpay',
  asyncHandler(async (req: Request, res: Response) => {
    const feex = getFeexPayConfig();
    if (feex.webhookSecret) {
      const supplied = String(req.headers['x-feexpay-token'] || req.query.token || '');
      const a = Buffer.from(supplied, 'utf8');
      const b = Buffer.from(feex.webhookSecret, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        res.status(401).json({ error: 'Signature webhook invalide.' });
        return;
      }
    }

    const reference = cleanStr(String(req.body?.reference || req.body?.order_id || ''), 140);
    if (!reference) {
      res.status(400).json({ error: 'Référence manquante.' });
      return;
    }

    try {
      const result = await verifyAndSyncFeexPayReference(reference);
      res.status(200).json({ received: true, status: result.remoteStatus });
    } catch (err) {
      console.error('FeexPay Webhook Error:', err);
      res.status(200).json({ received: true, warning: err instanceof Error ? err.message : 'Verification skipped' });
    }
  })
);

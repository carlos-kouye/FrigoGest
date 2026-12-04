import type { NextFunction, Request, Response } from 'express';
import { db } from '../db.ts';

export type PlanId = 'decouverte' | 'croissance' | 'entreprise';

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<void> | void) =>
  (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysISO(baseISO: string, days: number): string {
  const d = baseISO ? new Date(baseISO) : new Date();
  if (Number.isNaN(d.getTime())) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + days);
    return fallback.toISOString().slice(0, 10);
  }
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function asPositiveNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function asNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function cleanStr(val: unknown, maxLen = 300): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export const PLAN_LIMITS: Record<PlanId, { maxStores: number | null; maxProducts: number | null; maxUsers: number | null }> = {
  decouverte: { maxStores: 1, maxProducts: 25, maxUsers: 2 },
  croissance: { maxStores: 3, maxProducts: null, maxUsers: 10 },
  entreprise: { maxStores: null, maxProducts: null, maxUsers: null },
};

export const PLAN_PRICING: Record<PlanId, { label: string; monthly: number; annual: number; currency: string }> = {
  decouverte: { label: 'Découverte', monthly: 0, annual: 0, currency: 'FCFA' },
  croissance: { label: 'Croissance', monthly: 15000, annual: 150000, currency: 'FCFA' },
  entreprise: { label: 'Entreprise', monthly: 35000, annual: 350000, currency: 'FCFA' },
};

export function getFeexPayConfig() {
  const apiKey = (process.env.FEEXPAY_API_KEY || '').trim();
  const shopId = (process.env.FEEXPAY_SHOP_ID || '').trim();
  const mode: 'sandbox' | 'live' =
    (process.env.FEEXPAY_MODE || 'sandbox').trim().toLowerCase() === 'live' ? 'live' : 'sandbox';
  const baseUrl = mode === 'live' ? 'https://api-v2.feexpay.me' : 'https://sandbox-api.feexpay.me';
  const webhookSecret = (process.env.FEEXPAY_WEBHOOK_SECRET || '').trim();
  return {
    configured: Boolean(apiKey && shopId),
    apiKey,
    shopId,
    mode,
    baseUrl,
    webhookSecret,
  };
}

export function getBillingGateways() {
  const feex = getFeexPayConfig();
  return [
    {
      id: 'feexpay',
      label: 'FeexPay (Mobile Money & Cartes)',
      region: 'Bénin, Côte d’Ivoire, Togo, Sénégal, UEMOA',
      mode: feex.configured ? (feex.mode === 'live' ? 'live_api' : 'sandbox_api') : 'ready_for_api',
      liveAutomated: feex.configured,
      description: feex.configured
        ? `Passerelle FeexPay connectée en mode ${feex.mode === 'live' ? 'Production (Live)' : 'Sandbox (Test gratuit)'}. Validation automatique par API et Webhook.`
        : 'Agrégateur officiel MTN MoMo, Moov Money, Celtiis, Orange Money & Cartes. Ajoutez FEEXPAY_SHOP_ID et FEEXPAY_API_KEY pour activer le paiement direct.',
    },
    {
      id: 'mtn_momo',
      label: 'MTN MoMo (Dépôt direct)',
      region: 'Bénin & Afrique de l’Ouest',
      mode: 'ready_for_api',
      liveAutomated: false,
      description: 'Transfert direct sur numéro marchand avec validation par référence.',
    },
    {
      id: 'moov_money',
      label: 'Moov Money (Dépôt direct)',
      region: 'Bénin & UEMOA',
      mode: 'ready_for_api',
      liveAutomated: false,
      description: 'Transfert direct Moov Flooz avec validation par référence.',
    },
    {
      id: 'celtiis_cash',
      label: 'Celtiis Cash',
      region: 'Bénin',
      mode: 'ready_for_api',
      liveAutomated: false,
      description: 'Transfert direct Celtiis Cash avec validation propriétaire.',
    },
    {
      id: 'bank_transfer',
      label: 'Virement / Dépôt bancaire',
      region: 'Toutes zones',
      mode: 'ready_for_api',
      liveAutomated: false,
      description: 'Saisie du bordereau ou référence de virement validée par le propriétaire FrigoGest.',
    },
  ];
}

export async function getOrgPlanAndUsage(orgId: number) {
  const org = await db.get<{
    id: number;
    name: string;
    plan: PlanId;
    status: 'active' | 'suspended';
    billing_cycle: 'monthly' | 'annual';
    plan_expires_at: string;
    onboarding_completed: number;
    business_type: string;
  }>(
    'SELECT id, name, plan, status, billing_cycle, plan_expires_at, onboarding_completed, business_type FROM organizations WHERE id = ?',
    orgId
  );

  const plan: PlanId = org?.plan && PLAN_LIMITS[org.plan] ? org.plan : 'decouverte';
  const limits = PLAN_LIMITS[plan];

  const storesCount = (
    (await db.get<{ c: number }>('SELECT COUNT(*) as c FROM stores WHERE organization_id = ?', orgId)) ?? { c: 0 }
  ).c;
  const activeProductsCount = (
    (await db.get<{ c: number }>(
      "SELECT COUNT(*) as c FROM products p JOIN stores s ON s.id = p.store_id WHERE s.organization_id = ? AND p.status = 'active'",
      orgId
    )) ?? { c: 0 }
  ).c;
  const usersCount = (
    (await db.get<{ c: number }>('SELECT COUNT(*) as c FROM users WHERE organization_id = ? AND is_active = 1', orgId)) ?? { c: 0 }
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

export async function checkOrgQuota(orgId: number, resource: 'stores' | 'products' | 'users'): Promise<string | null> {
  const { org, limits, usage } = await getOrgPlanAndUsage(orgId);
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

export async function verifyAndSyncFeexPayReference(reference: string, expectedOrgId?: number) {
  const feex = getFeexPayConfig();
  if (!feex.configured) {
    throw new Error('Passerelle FeexPay non configurée sur le serveur.');
  }

  const paymentRow = await db.get<{
    id: number;
    organization_id: number;
    plan: PlanId;
    billing_cycle: 'monthly' | 'annual';
    amount: number;
    status: string;
    provider_reference: string;
  }>('SELECT * FROM subscription_payments WHERE provider_reference = ? ORDER BY id DESC LIMIT 1', reference);

  if (!paymentRow) {
    throw new Error('Transaction FeexPay introuvable dans le journal des souscriptions.');
  }
  if (expectedOrgId !== undefined && paymentRow.organization_id !== expectedOrgId) {
    throw new Error('Transaction non autorisée pour cette organisation.');
  }

  const statusUrl = `${feex.baseUrl}/api/transactions/public/single/status/${encodeURIComponent(reference)}`;
  const resp = await fetch(statusUrl, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${feex.apiKey}`,
      'Content-Type': 'application/json',
    },
  });
  const payload = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    throw new Error(String(payload?.message || payload?.error || 'Impossible de vérifier le statut auprès de FeexPay.'));
  }

  const remoteStatus = String(payload?.status || (payload?.data as Record<string, unknown> | undefined)?.status || '').toUpperCase();
  const remoteAmount = Number(payload?.amount ?? (payload?.data as Record<string, unknown> | undefined)?.amount ?? paymentRow.amount);

  if ((remoteStatus === 'SUCCESSFUL' || remoteStatus === 'SUCCESS' || remoteStatus === 'PAID') && paymentRow.status === 'pending_validation') {
    if (Number.isFinite(remoteAmount) && remoteAmount < paymentRow.amount) {
      throw new Error(`Montant reçu (${remoteAmount} FCFA) inférieur au montant attendu (${paymentRow.amount} FCFA).`);
    }
    const nowDate = todayISO();
    const durationDays = paymentRow.billing_cycle === 'annual' ? 365 : 30;
    const periodEnd = addDaysISO(nowDate, durationDays);

    await db.transaction(async (tx) => {
      await tx.run(
        `UPDATE subscription_payments
         SET status = 'paid', period_start = ?, period_end = ?, validated_by = 'FeexPay Auto',
             validated_at = datetime('now')
         WHERE id = ? AND status = 'pending_validation'`,
        nowDate,
        periodEnd,
        paymentRow.id
      );
      await tx.run(
        `UPDATE organizations
         SET plan = ?, billing_cycle = ?, plan_expires_at = ?, status = 'active'
         WHERE id = ?`,
        paymentRow.plan,
        paymentRow.billing_cycle,
        periodEnd,
        paymentRow.organization_id
      );
    });
  } else if ((remoteStatus === 'FAILED' || remoteStatus === 'CANCELLED' || remoteStatus === 'CANCELED') && paymentRow.status === 'pending_validation') {
    const reason = cleanStr(String(payload?.reason || payload?.message || 'Paiement refusé ou expiré sur FeexPay'), 240);
    await db.run(
      `UPDATE subscription_payments
       SET status = 'rejected', validated_by = 'FeexPay Auto', validated_at = datetime('now'), notes = ?
       WHERE id = ?`,
      reason,
      paymentRow.id
    );
  }

  const updatedPayment = await db.get('SELECT * FROM subscription_payments WHERE id = ?', paymentRow.id);
  const updatedOrg = await db.get('SELECT id, name, plan, status, billing_cycle, plan_expires_at FROM organizations WHERE id = ?', paymentRow.organization_id);

  return {
    remoteStatus: remoteStatus || 'PENDING',
    payment: updatedPayment,
    organization: updatedOrg,
    raw: payload,
  };
}

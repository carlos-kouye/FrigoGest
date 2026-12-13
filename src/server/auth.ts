import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

export type UserRole = 'admin' | 'manager' | 'cashier' | 'warehouse';

export type Permission =
  | 'dashboard.view'
  | 'products.view'
  | 'products.manage'
  | 'stocks.view'
  | 'stocks.manage'
  | 'orders.view'
  | 'orders.manage'
  | 'sales.pos'
  | 'sales.view'
  | 'variances.view'
  | 'variances.manage'
  | 'expenses.view'
  | 'expenses.manage'
  | 'customers.view'
  | 'customers.manage'
  | 'reports.view'
  | 'excel.manage'
  | 'admin.manage';

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  admin: [
    'dashboard.view', 'products.view', 'products.manage', 'stocks.view', 'stocks.manage',
    'orders.view', 'orders.manage', 'sales.pos', 'sales.view', 'variances.view',
    'variances.manage', 'expenses.view', 'expenses.manage', 'customers.view',
    'customers.manage', 'reports.view', 'excel.manage', 'admin.manage',
  ],
  manager: [
    'dashboard.view', 'products.view', 'products.manage', 'stocks.view', 'stocks.manage',
    'orders.view', 'orders.manage', 'sales.pos', 'sales.view', 'variances.view',
    'variances.manage', 'expenses.view', 'expenses.manage', 'customers.view',
    'customers.manage', 'reports.view', 'excel.manage',
  ],
  cashier: [
    'dashboard.view', 'products.view', 'sales.pos', 'sales.view',
    'variances.view', 'variances.manage', 'customers.view', 'customers.manage',
  ],
  warehouse: [
    'dashboard.view', 'products.view', 'stocks.view', 'stocks.manage',
    'orders.view', 'orders.manage',
  ],
};

function resolveSessionSecret(): string {
  const configured = (process.env.FRIGOGEST_SESSION_SECRET || process.env.AQUAGEST_SESSION_SECRET || '').trim();
  if (configured.length >= 16) {
    return configured;
  }
  if (configured.length > 0) {
    // Stretch shorter user-supplied secrets deterministically so every Serverless instance produces the same key
    return crypto.createHmac('sha256', 'frigogest-session-stretch-v1').update(configured).digest('hex');
  }

  // Deterministic fallback derived from shared deployment env vars so Vercel Serverless Lambdas stay in sync
  const seedParts = [
    process.env.DATABASE_URL,
    process.env.POSTGRES_URL,
    process.env.POSTGRES_PRISMA_URL,
    process.env.SUPABASE_DB_URL,
    process.env.SUPABASE_POSTGRES_URL,
    process.env.POSTGRES_URL_NON_POOLING,
    process.env.FRIGOGEST_SUPER_ADMIN_KEY,
    process.env.AQUAGEST_SUPER_ADMIN_KEY,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_URL,
    process.cwd(),
  ]
    .map((v) => (v || '').trim())
    .filter(Boolean);

  const seedMaterial = seedParts.join('|') || 'frigogest-local-session-seed';
  return crypto.createHmac('sha256', 'frigogest-serverless-session-v1').update(seedMaterial).digest('hex');
}

const SESSION_SECRET = resolveSessionSecret();

const revokedTokens = new Set<string>();

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export interface TokenPayload {
  uid: number;
  email: string;
  role: UserRole;
  storeId: number;
  orgId: number;
  exp: number;
  jti: string;
}

export function signToken(user: { id: number; email: string; role: UserRole; store_id: number; organization_id: number }): string {
  const payload: TokenPayload = {
    uid: user.id,
    email: user.email,
    role: user.role,
    storeId: user.store_id,
    orgId: user.organization_id,
    exp: Date.now() + 1000 * 60 * 60 * 12,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  if (!token || revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export interface SuperAdminPayload {
  scope: 'super_admin';
  email: string;
  fullName: string;
  exp: number;
  jti: string;
}

export function signSuperAdminToken(email: string, fullName: string): string {
  const payload: SuperAdminPayload = {
    scope: 'super_admin',
    email,
    fullName,
    exp: Date.now() + 1000 * 60 * 60 * 8,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySuperAdminToken(token: string): SuperAdminPayload | null {
  if (!token || revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SuperAdminPayload;
    if (payload.scope !== 'super_admin') return null;
    if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function revokeToken(token: string): void {
  revokedTokens.add(token);
}

const PUBLIC_INVOICE_SECRET = crypto
  .createHmac('sha256', SESSION_SECRET)
  .update('frigogest-public-invoice-v1')
  .digest('hex');

export function signPublicInvoiceToken(saleId: number, storeId: number, receiptNumber: string): string {
  const payload = `${saleId}:${storeId}:${receiptNumber}`;
  const sig = crypto.createHmac('sha256', PUBLIC_INVOICE_SECRET).update(payload).digest('base64url');
  return `${saleId}.${storeId}.${sig}`;
}

export function parsePublicInvoiceToken(
  token: string
): { saleId: number; storeId: number; sig: string } | null {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3) return null;
  const [saleIdRaw, storeIdRaw, sig] = parts;
  if (!/^\d+$/.test(saleIdRaw) || !/^\d+$/.test(storeIdRaw) || !sig) return null;
  const saleId = Number(saleIdRaw);
  const storeId = Number(storeIdRaw);
  if (!Number.isSafeInteger(saleId) || saleId <= 0 || !Number.isSafeInteger(storeId) || storeId <= 0) {
    return null;
  }
  return { saleId, storeId, sig };
}

export function verifyPublicInvoiceToken(token: string, receiptNumber: string): boolean {
  const parsed = parsePublicInvoiceToken(token);
  if (!parsed) return false;
  const expectedSig = crypto
    .createHmac('sha256', PUBLIC_INVOICE_SECRET)
    .update(`${parsed.saleId}:${parsed.storeId}:${receiptNumber}`)
    .digest('base64url');
  const sigBuf = Buffer.from(parsed.sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function isSuperAdminEnvKeyConfigured(): boolean {
  const key = process.env.FRIGOGEST_SUPER_ADMIN_KEY || process.env.AQUAGEST_SUPER_ADMIN_KEY;
  return typeof key === 'string' && key.trim().length >= 8;
}

export function verifySuperAdminEnvKey(candidate: string): boolean {
  const configured = (process.env.FRIGOGEST_SUPER_ADMIN_KEY || process.env.AQUAGEST_SUPER_ADMIN_KEY)?.trim();
  if (!configured || configured.length < 8 || !candidate) return false;
  const candBuf = Buffer.from(candidate, 'utf8');
  const confBuf = Buffer.from(configured, 'utf8');
  if (candBuf.length !== confBuf.length) return false;
  return crypto.timingSafeEqual(candBuf, confBuf);
}

export interface AuthUser {
  id: number;
  organization_id: number;
  store_id: number;
  activeStoreId: number;
  full_name: string;
  email: string;
  role: UserRole;
  permissions: Permission[];
  plan: 'decouverte' | 'croissance' | 'entreprise';
  onboarding_completed: number;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  authToken?: string;
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Session expirée ou invalide.' });
      return;
    }

    const row = await db.get<{
      id: number;
      organization_id: number;
      store_id: number;
      full_name: string;
      email: string;
      role: UserRole;
      permissions: string;
      is_active: number;
    }>(
      'SELECT id, organization_id, store_id, full_name, email, role, permissions, is_active FROM users WHERE id = ?',
      payload.uid
    );

    if (!row || row.is_active !== 1) {
      res.status(401).json({ error: 'Compte utilisateur inactif ou introuvable.' });
      return;
    }

    const orgRow = await db.get<{
      status: string;
      plan: 'decouverte' | 'croissance' | 'entreprise';
      onboarding_completed: number;
    }>('SELECT status, plan, onboarding_completed FROM organizations WHERE id = ?', row.organization_id);

    if (orgRow && orgRow.status === 'suspended') {
      res.status(403).json({
        error: 'L’accès de votre espace commercial est temporairement suspendu par l’administration FrigoGest.',
      });
      return;
    }

    let parsedPermissions: Permission[];
    try {
      const arr = JSON.parse(row.permissions);
      parsedPermissions = Array.isArray(arr) && arr.length > 0 ? arr : DEFAULT_ROLE_PERMISSIONS[row.role];
    } catch {
      parsedPermissions = DEFAULT_ROLE_PERMISSIONS[row.role];
    }

    let activeStoreId = row.store_id;
    const requestedStoreHeader = req.headers['x-store-id'];
    if (row.role === 'admin' && typeof requestedStoreHeader === 'string' && /^\d+$/.test(requestedStoreHeader)) {
      const reqStoreId = Number(requestedStoreHeader);
      const exists = await db.get('SELECT id FROM stores WHERE id = ? AND organization_id = ?', reqStoreId, row.organization_id);
      if (exists) {
        activeStoreId = reqStoreId;
      }
    }

    req.user = {
      id: row.id,
      organization_id: row.organization_id,
      store_id: row.store_id,
      activeStoreId,
      full_name: row.full_name,
      email: row.email,
      role: row.role,
      permissions: parsedPermissions,
      plan: orgRow?.plan ?? 'decouverte',
      onboarding_completed: orgRow?.onboarding_completed ?? 0,
    };
    req.authToken = token;
    next();
  } catch (err) {
    next(err);
  }
}

export interface SuperAdminRequest extends Request {
  superAdmin?: { email: string; fullName: string };
  authToken?: string;
}

export function requireSuperAdmin(req: SuperAdminRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentification propriétaire requise.' });
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifySuperAdminToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session propriétaire expirée ou invalide.' });
    return;
  }
  req.superAdmin = { email: payload.email, fullName: payload.fullName };
  req.authToken = token;
  next();
}

export function requirePermission(perm: Permission) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    if (req.user.role === 'admin' || req.user.permissions.includes(perm)) {
      next();
      return;
    }
    res.status(403).json({ error: 'Permissions insuffisantes pour cette action.' });
  };
}

export async function logAudit(
  storeId: number,
  user: { id?: number; full_name?: string } | undefined,
  action: string,
  entityType: string,
  entityId: string | number,
  details: string
): Promise<void> {
  await db.run(
    'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
    storeId, user?.id ?? null, user?.full_name ?? 'Système', action, entityType, String(entityId), details
  );
}

const DEFAULT_MAX_ATTEMPTS = 5;
const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_LOCK_MS = 15 * 60 * 1000;

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  const raw = Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : req.socket?.remoteAddress || '';
  return raw.trim().slice(0, 64) || 'unknown';
}

export async function checkRateLimit(
  attemptKey: string,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  windowMs = DEFAULT_WINDOW_MS
): Promise<{ allowed: boolean; retryAfterSeconds: number; remainingAttempts: number }> {
  const row = await db.get<{ attempts: number; first_attempt_at: number; locked_until: number }>(
    'SELECT attempts, first_attempt_at, locked_until FROM login_attempts WHERE attempt_key = ?',
    attemptKey
  );
  if (!row) {
    return { allowed: true, retryAfterSeconds: 0, remainingAttempts: maxAttempts };
  }
  const now = Date.now();
  if (row.locked_until > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((row.locked_until - now) / 1000)),
      remainingAttempts: 0,
    };
  }
  if (now - Number(row.first_attempt_at) > windowMs || (row.locked_until > 0 && row.locked_until <= now)) {
    await db.run('DELETE FROM login_attempts WHERE attempt_key = ?', attemptKey);
    return { allowed: true, retryAfterSeconds: 0, remainingAttempts: maxAttempts };
  }
  const remaining = Math.max(0, maxAttempts - Number(row.attempts));
  return { allowed: remaining > 0, retryAfterSeconds: 0, remainingAttempts: remaining };
}

export async function recordFailedAttempt(
  attemptKey: string,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  windowMs = DEFAULT_WINDOW_MS,
  lockMs = DEFAULT_LOCK_MS
): Promise<{ locked: boolean; retryAfterSeconds: number; remainingAttempts: number }> {
  const now = Date.now();
  const existing = await db.get<{ attempts: number; first_attempt_at: number; locked_until: number }>(
    'SELECT attempts, first_attempt_at, locked_until FROM login_attempts WHERE attempt_key = ?',
    attemptKey
  );

  let attempts = 1;
  let firstAttemptAt = now;
  let lockedUntil = 0;

  if (existing && now - Number(existing.first_attempt_at) <= windowMs && !(existing.locked_until > 0 && existing.locked_until <= now)) {
    attempts = Number(existing.attempts) + 1;
    firstAttemptAt = Number(existing.first_attempt_at);
  }

  if (attempts >= maxAttempts) {
    lockedUntil = now + lockMs;
  }

  await db.run(
    `INSERT INTO login_attempts (attempt_key, attempts, first_attempt_at, locked_until)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(attempt_key) DO UPDATE SET
       attempts = excluded.attempts,
       first_attempt_at = excluded.first_attempt_at,
       locked_until = excluded.locked_until`,
    attemptKey,
    attempts,
    firstAttemptAt,
    lockedUntil
  );

  return {
    locked: lockedUntil > now,
    retryAfterSeconds: lockedUntil > now ? Math.ceil((lockedUntil - now) / 1000) : 0,
    remainingAttempts: Math.max(0, maxAttempts - attempts),
  };
}

export async function clearRateLimit(attemptKey: string): Promise<void> {
  await db.run('DELETE FROM login_attempts WHERE attempt_key = ?', attemptKey);
}

export function formatLockoutMessage(retryAfterSeconds: number): string {
  const mins = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return `Trop de tentatives échouées. Par sécurité, l’accès est bloqué temporairement. Réessayez dans ${mins} minute${mins > 1 ? 's' : ''}.`;
}


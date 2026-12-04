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

const ENV_SESSION_SECRET = process.env.FRIGOGEST_SESSION_SECRET || process.env.AQUAGEST_SESSION_SECRET;
const SESSION_SECRET =
  ENV_SESSION_SECRET && ENV_SESSION_SECRET.length >= 16
    ? ENV_SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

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

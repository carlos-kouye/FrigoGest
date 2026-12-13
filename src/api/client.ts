import {
  executeOfflineMutation,
  getCachedData,
  isCacheableGetPath,
  isOfflineOrNetworkError,
  isQueueableMutation,
  setCachedData,
} from '../lib/offlineSync.ts';

const STORAGE_TOKEN_KEY = 'frigogest_auth_token';
const STORAGE_STORE_KEY = 'frigogest_active_store_id';

function readSessionStorage(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeSessionStorage(key: string, value: string | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (value === null) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, value);
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

let authToken: string | null = readSessionStorage(STORAGE_TOKEN_KEY);
let activeStoreId: number = Number(readSessionStorage(STORAGE_STORE_KEY)) || 1;
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
  writeSessionStorage(STORAGE_TOKEN_KEY, token);
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setActiveStoreId(storeId: number): void {
  activeStoreId = storeId;
  writeSessionStorage(STORAGE_STORE_KEY, String(storeId));
}

export function getActiveStoreId(): number {
  return activeStoreId;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

function shouldTriggerUnauthorized(path: string, hadToken: boolean, status: number): boolean {
  if (status !== 401 || !hadToken) return false;
  if (
    path === '/auth/me' ||
    path.startsWith('/auth/login') ||
    path.startsWith('/auth/register') ||
    path.startsWith('/auth/bootstrap') ||
    path.startsWith('/super-admin/')
  ) {
    return false;
  }
  return true;
}

function parseJsonBody(body: BodyInit | null | undefined): Record<string, unknown> {
  if (typeof body !== 'string') return {};
  try {
    const parsed = JSON.parse(body);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});
  const hadToken = Boolean(authToken);
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  headers.set('x-store-id', String(activeStoreId));
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  // Fast offline short-circuit when browser explicitly reports offline
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (method === 'GET' && isCacheableGetPath(path)) {
      const cached = getCachedData<T>(activeStoreId, path);
      if (cached !== null) return cached;
      throw new Error('Connexion coupée et aucune donnée locale en cache pour cet écran.');
    }
    if (hadToken && isQueueableMutation(path, method)) {
      return executeOfflineMutation<T>(activeStoreId, path, parseJsonBody(options.body));
    }
  }

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...options,
      headers,
    });
  } catch (err) {
    if (isOfflineOrNetworkError(err)) {
      if (method === 'GET' && isCacheableGetPath(path)) {
        const cached = getCachedData<T>(activeStoreId, path);
        if (cached !== null) return cached;
        throw new Error('Connexion Internet coupée. Aucune copie locale disponible pour cet écran.');
      }
      if (hadToken && isQueueableMutation(path, method)) {
        return executeOfflineMutation<T>(activeStoreId, path, parseJsonBody(options.body));
      }
    }
    throw err instanceof Error
      ? err
      : new Error('Connexion impossible au serveur. Vérifiez votre réseau.');
  }

  if (!res.ok) {
    let errMsg =
      res.status === 413
        ? 'Fichier ou requête trop volumineuse pour le serveur (max 3 Mo).'
        : `Erreur serveur (${res.status})`;
    try {
      const payload = await res.json();
      if (payload?.error) errMsg = payload.error;
    } catch {
      // ignore non-JSON body
    }
    if (shouldTriggerUnauthorized(path, hadToken, res.status)) {
      setAuthToken(null);
      unauthorizedHandler?.();
    }
    throw new Error(errMsg);
  }

  const data = (await res.json()) as T;
  if (method === 'GET' && isCacheableGetPath(path)) {
    setCachedData(activeStoreId, path, data);
  }
  return data;
}

export async function downloadAuthorizedFile(path: string, filename: string): Promise<void> {
  const headers = new Headers();
  const hadToken = Boolean(authToken);
  if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
  headers.set('x-store-id', String(activeStoreId));

  const res = await fetch(`/api${path}`, { headers });
  if (!res.ok) {
    let errMsg = 'Échec du téléchargement.';
    try {
      const payload = await res.json();
      if (payload?.error) errMsg = payload.error;
    } catch {
      // ignore
    }
    if (shouldTriggerUnauthorized(path, hadToken, res.status)) {
      setAuthToken(null);
      unauthorizedHandler?.();
    }
    throw new Error(errMsg);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function formatMoney(amount: number, currency = 'FCFA'): string {
  const rounded = Math.round(Number(amount) || 0);
  return `${rounded.toLocaleString('fr-FR')} ${currency}`;
}

export function formatKg(kg: number): string {
  const val = Number(kg) || 0;
  return `${val.toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} kg`;
}

export function formatDateFr(isoDate: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export const MOVEMENT_LABELS: Record<string, string> = {
  entry: 'Entrée stock',
  exit: 'Sortie manuelle',
  sale: 'Vente caisse',
  return: 'Retour client',
  loss: 'Perte / Démarque',
  damaged: 'Produit endommagé',
  correction: 'Correction',
  inventory: 'Inventaire physique',
};

export const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrateur',
  manager: 'Gestionnaire',
  cashier: 'Caissier',
  warehouse: 'Magasinier',
};

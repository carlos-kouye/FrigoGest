let authToken: string | null = null;
let activeStoreId: number = 1;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setActiveStoreId(storeId: number): void {
  activeStoreId = storeId;
}

export function getActiveStoreId(): number {
  return activeStoreId;
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  headers.set('x-store-id', String(activeStoreId));
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let errMsg = `Erreur serveur (${res.status})`;
    try {
      const payload = await res.json();
      if (payload?.error) errMsg = payload.error;
    } catch {
      // ignore
    }
    throw new Error(errMsg);
  }

  return (await res.json()) as T;
}

export async function downloadAuthorizedFile(path: string, filename: string): Promise<void> {
  const headers = new Headers();
  if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
  headers.set('x-store-id', String(activeStoreId));

  const res = await fetch(`/api${path}`, { headers });
  if (!res.ok) {
    throw new Error('Échec du téléchargement.');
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

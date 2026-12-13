import type {
  CashVariance,
  Customer,
  CustomerPayment,
  DashboardData,
  Expense,
  ExpenseCategory,
  Product,
  Sale,
  StockMovement,
  Store,
  User,
} from '../types.ts';

export interface OfflineQueueItem {
  id: string;
  storeId: number;
  path: string;
  method: 'POST';
  body: Record<string, unknown>;
  label: string;
  createdAt: string;
  status: 'pending' | 'failed';
  lastError?: string;
}

const QUEUE_KEY = 'frigogest_offline_queue_v1';
const CACHE_PREFIX = 'frigogest_cache_v1';
const PROFILE_KEY = 'frigogest_cached_profile_v1';

export const OFFLINE_QUEUE_EVENT = 'frigogest:offline-queue-changed';
export const SYNC_COMPLETED_EVENT = 'frigogest:sync-completed';

const CACHEABLE_GET_PATHS = new Set([
  '/dashboard',
  '/products',
  '/customers',
  '/payment-methods',
  '/sales',
  '/stocks/movements',
  '/variances',
  '/expenses',
  '/expense-categories',
  '/categories',
  '/units',
  '/suppliers',
  '/orders',
  '/stores',
]);

export function isCacheableGetPath(path: string): boolean {
  return CACHEABLE_GET_PATHS.has(path);
}

function cacheKey(storeId: number, path: string): string {
  const scope = path === '/stores' ? 'global' : String(storeId || 1);
  return `${CACHE_PREFIX}:${scope}:${path}`;
}

export function getCachedData<T>(storeId: number, path: string): T | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(cacheKey(storeId, path));
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function setCachedData<T>(storeId: number, path: string, data: T): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(cacheKey(storeId, path), JSON.stringify(data));
  } catch {
    // ignore storage quota exceeded
  }
}

export function cacheAuthProfile(user: User, stores: Store[]): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify({ user, stores, savedAt: Date.now() }));
  } catch {
    // ignore
  }
}

export function getCachedAuthProfile(): { user: User; stores: Store[] } | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as { user: User; stores: Store[] };
  } catch {
    return null;
  }
}

export function clearCachedAuthProfile(): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.removeItem(PROFILE_KEY);
  } catch {
    // ignore
  }
}

export function getOfflineQueue(): OfflineQueueItem[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineQueueItem[]) : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(items: OfflineQueueItem[]): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_EVENT));
  } catch {
    // ignore
  }
}

export function enqueueOfflineItem(item: Omit<OfflineQueueItem, 'id' | 'createdAt' | 'status'>): OfflineQueueItem {
  const created: OfflineQueueItem = {
    ...item,
    id: `off_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    status: 'pending',
  };
  const next = [...getOfflineQueue(), created];
  saveOfflineQueue(next);
  return created;
}

export function removeOfflineQueueItem(id: string): void {
  const next = getOfflineQueue().filter((item) => item.id !== id);
  saveOfflineQueue(next);
}

export function retryFailedOfflineItems(): void {
  const next = getOfflineQueue().map((item) =>
    item.status === 'failed' ? { ...item, status: 'pending' as const, lastError: undefined } : item
  );
  saveOfflineQueue(next);
}

export function clearOfflineQueue(): void {
  saveOfflineQueue([]);
}

export function isOfflineOrNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    return (
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('network request failed') ||
      msg.includes('load failed') ||
      msg.includes('err_internet_disconnected')
    );
  }
  return false;
}

export function isQueueableMutation(path: string, method?: string): boolean {
  const upper = (method || 'GET').toUpperCase();
  if (upper !== 'POST') return false;
  if (
    path === '/sales' ||
    path === '/stocks/movements' ||
    path === '/stocks/inventory' ||
    path === '/expenses' ||
    path === '/variances' ||
    path === '/customers'
  ) {
    return true;
  }
  return /^\/customers\/\d+\/payments$/.test(path);
}

function asNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function formatShortMoney(n: number): string {
  return Math.round(n).toLocaleString('fr-FR');
}

export function executeOfflineMutation<T>(
  storeId: number,
  path: string,
  body: Record<string, unknown>
): T {
  const today = new Date().toISOString().slice(0, 10);

  if (path === '/sales') {
    const rawItems = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
    if (rawItems.length === 0) {
      throw new Error('Le panier de vente est vide.');
    }

    const customerId = body.customerId ? Number(body.customerId) : null;
    if (customerId !== null && customerId < 0) {
      throw new Error('Ce client a été créé hors ligne : connectez-vous pour lui accorder un crédit.');
    }

    const cachedProductsRes = getCachedData<{ products: Product[] }>(storeId, '/products');
    const cachedCustomersRes = getCachedData<{ customers: Customer[]; payments?: CustomerPayment[] }>(
      storeId,
      '/customers'
    );
    const productsList = cachedProductsRes?.products ?? [];
    const customersList = cachedCustomersRes?.customers ?? [];

    const customer = customerId ? customersList.find((c) => c.id === customerId) : null;
    const customerName = customer?.name || String(body.customerName || 'Client comptoir');

    let subtotal = 0;
    const saleItems: Sale['items'] = [];
    const productDeductions = new Map<number, number>();

    for (let idx = 0; idx < rawItems.length; idx++) {
      const raw = rawItems[idx];
      const productId = Number(raw.productId);
      const prod = productsList.find((p) => p.id === productId);
      const qtyInput = Math.max(0, asNum(raw.quantityInput, 0));
      const unitLabel = String(raw.unitLabel || 'kg');
      const weightPerUnitKg = Math.max(0.01, asNum(raw.weightPerUnitKg, 1));
      const qtyKg = Number((qtyInput * weightPerUnitKg).toFixed(3));
      if (qtyKg <= 0) {
        throw new Error('Quantité invalide dans le panier.');
      }

      if (prod) {
        const alreadyPlanned = productDeductions.get(prod.id) ?? 0;
        if (prod.stock_kg < alreadyPlanned + qtyKg) {
          throw new Error(
            `Stock insuffisant hors ligne pour ${prod.name} (disponible : ${prod.stock_kg.toFixed(2)} kg).`
          );
        }
        productDeductions.set(prod.id, alreadyPlanned + qtyKg);
      }

      const unitPriceSold = Math.max(
        0,
        asNum(raw.unitPrice, prod ? prod.sale_price_kg * weightPerUnitKg : 0)
      );
      const lineTotal = Math.round(qtyInput * unitPriceSold);
      const unitCostKg = prod ? prod.purchase_price_kg : 0;
      const lineCost = Math.round(qtyKg * unitCostKg);

      subtotal += lineTotal;
      saleItems.push({
        id: -(Date.now() + idx),
        sale_id: -Date.now(),
        product_id: productId,
        product_name: prod?.name || `Article #${productId}`,
        quantity_input: qtyInput,
        unit_label: unitLabel,
        quantity_kg: qtyKg,
        unit_price_sold: unitPriceSold,
        unit_cost_kg: unitCostKg,
        line_total: lineTotal,
        line_cost: lineCost,
        line_profit: lineTotal - lineCost,
      });
    }

    const discountAmount = Math.max(0, asNum(body.discountAmount, 0));
    const totalAmount = Math.max(0, subtotal - discountAmount);
    const paidAmount =
      body.paidAmount !== undefined
        ? Math.min(totalAmount, Math.max(0, asNum(body.paidAmount, totalAmount)))
        : totalAmount;
    const balanceDue = Math.max(0, totalAmount - paidAmount);
    const paymentStatus: Sale['payment_status'] =
      balanceDue === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'credit';

    if (balanceDue > 0 && !customerId) {
      throw new Error(
        'Veuillez sélectionner un client enregistré pour valider une vente à crédit ou paiement partiel.'
      );
    }

    const saleDate = String(body.saleDate || today);
    const receiptNumber = `VNT-HL-${Date.now().toString().slice(-4)}`;
    const syntheticSale: Sale = {
      id: -Date.now(),
      receipt_number: receiptNumber,
      sale_date: saleDate,
      customer_id: customerId,
      customer_name: customerName,
      payment_method: String(body.paymentMethod || 'Espèces'),
      subtotal,
      discount_amount: discountAmount,
      total_amount: totalAmount,
      paid_amount: paidAmount,
      balance_due: balanceDue,
      payment_status: paymentStatus,
      notes: String(body.notes || ''),
      user_name: 'Hors ligne',
      is_demo: 0,
      queuedOffline: true,
      items: saleItems,
    };

    if (cachedProductsRes) {
      const updatedProducts = cachedProductsRes.products.map((p) => {
        const deduct = productDeductions.get(p.id);
        return deduct ? { ...p, stock_kg: Math.max(0, Number((p.stock_kg - deduct).toFixed(3))) } : p;
      });
      setCachedData(storeId, '/products', { ...cachedProductsRes, products: updatedProducts });
    }

    const cachedSalesRes = getCachedData<{ sales: Sale[] }>(storeId, '/sales');
    if (cachedSalesRes) {
      setCachedData(storeId, '/sales', {
        sales: [syntheticSale, ...cachedSalesRes.sales],
      });
    }

    if (cachedCustomersRes && customerId && balanceDue > 0) {
      const updatedCustomers = cachedCustomersRes.customers.map((c) =>
        c.id === customerId
          ? {
              ...c,
              total_purchases: (c.total_purchases || 0) + totalAmount,
              paid_on_sales: (c.paid_on_sales || 0) + paidAmount,
              balance_due: (c.balance_due || 0) + balanceDue,
            }
          : c
      );
      setCachedData(storeId, '/customers', { ...cachedCustomersRes, customers: updatedCustomers });
    }

    const cachedDash = getCachedData<DashboardData>(storeId, '/dashboard');
    if (cachedDash) {
      setCachedData(storeId, '/dashboard', {
        ...cachedDash,
        kpis: {
          ...cachedDash.kpis,
          todayRevenue: cachedDash.kpis.todayRevenue + totalAmount,
          totalRevenue: cachedDash.kpis.totalRevenue + totalAmount,
          monthRevenue: cachedDash.kpis.monthRevenue + totalAmount,
          totalCollected: cachedDash.kpis.totalCollected + paidAmount,
          customerReceivables: cachedDash.kpis.customerReceivables + balanceDue,
        },
      });
    }

    enqueueOfflineItem({
      storeId,
      path,
      method: 'POST',
      body,
      label: `Vente ${receiptNumber} (${customerName}) · ${formatShortMoney(totalAmount)}`,
    });

    return { sale: syntheticSale, queuedOffline: true } as T;
  }

  if (path === '/stocks/movements') {
    const productId = Number(body.productId);
    const movementType = String(body.movementType || 'entry') as StockMovement['movement_type'];
    const qtyInput = Math.max(0, asNum(body.quantityInput, 0));
    const factor = Math.max(0.01, asNum(body.conversionFactor, 1));
    const qtyKg = Number((qtyInput * factor).toFixed(3));
    const isIncoming = movementType === 'entry' || movementType === 'return';
    const signedKg = isIncoming ? qtyKg : -qtyKg;

    const cachedProductsRes = getCachedData<{ products: Product[] }>(storeId, '/products');
    const prod = cachedProductsRes?.products.find((p) => p.id === productId);
    const beforeKg = prod ? prod.stock_kg : 0;
    if (prod && signedKg < 0 && beforeKg < Math.abs(signedKg)) {
      throw new Error(`Stock insuffisant hors ligne pour ${prod.name} (${beforeKg.toFixed(2)} kg dispo).`);
    }
    const afterKg = Math.max(0, Number((beforeKg + signedKg).toFixed(3)));

    if (cachedProductsRes && prod) {
      setCachedData(storeId, '/products', {
        ...cachedProductsRes,
        products: cachedProductsRes.products.map((p) =>
          p.id === productId ? { ...p, stock_kg: afterKg } : p
        ),
      });
    }

    const syntheticMove: StockMovement = {
      id: -Date.now(),
      store_id: storeId,
      movement_date: String(body.movementDate || today),
      product_id: productId,
      product_name: prod?.name || `Produit #${productId}`,
      movement_type: movementType,
      quantity_input: qtyInput,
      unit_label: String(body.unitLabel || 'kg'),
      quantity_kg: qtyKg,
      signed_kg: signedKg,
      unit_cost_kg: asNum(body.unitCostKg, prod?.purchase_price_kg ?? 0),
      unit_price_kg: prod?.sale_price_kg ?? 0,
      total_cost: Math.round(qtyKg * asNum(body.unitCostKg, prod?.purchase_price_kg ?? 0)),
      total_revenue: 0,
      stock_before_kg: beforeKg,
      stock_after_kg: afterKg,
      physical_stock_kg: null,
      variance_kg: null,
      motif: `${String(body.motif || 'Mouvement')} (En attente synchro)`,
      reference_id: 'HORS-LIGNE',
      user_id: null,
      user_name: 'Hors ligne',
      is_demo: 0,
    };

    const cachedMoves = getCachedData<{ movements: StockMovement[] }>(storeId, '/stocks/movements');
    if (cachedMoves) {
      setCachedData(storeId, '/stocks/movements', {
        movements: [syntheticMove, ...cachedMoves.movements],
      });
    }

    enqueueOfflineItem({
      storeId,
      path,
      method: 'POST',
      body,
      label: `Stock (${movementType}) · ${prod?.name || `#${productId}`} (${signedKg > 0 ? '+' : ''}${signedKg} kg)`,
    });

    return { movement: syntheticMove, queuedOffline: true } as T;
  }

  if (path === '/stocks/inventory') {
    const productId = Number(body.productId);
    const physicalStockKg = Math.max(0, asNum(body.physicalStockKg, 0));
    const cachedProductsRes = getCachedData<{ products: Product[] }>(storeId, '/products');
    const prod = cachedProductsRes?.products.find((p) => p.id === productId);
    const theoretical = prod ? prod.stock_kg : physicalStockKg;
    const variance = Number((physicalStockKg - theoretical).toFixed(3));

    if (cachedProductsRes && prod && body.applyAdjustment) {
      setCachedData(storeId, '/products', {
        ...cachedProductsRes,
        products: cachedProductsRes.products.map((p) =>
          p.id === productId ? { ...p, stock_kg: physicalStockKg } : p
        ),
      });
    }

    enqueueOfflineItem({
      storeId,
      path,
      method: 'POST',
      body,
      label: `Inventaire physique · ${prod?.name || `#${productId}`} (${physicalStockKg} kg)`,
    });

    return { theoretical, physicalStockKg, variance, queuedOffline: true } as T;
  }

  if (path === '/expenses') {
    const amount = Math.max(0, asNum(body.amount, 0));
    const label = String(body.label || 'Dépense');
    const categoryId = body.categoryId ? Number(body.categoryId) : null;
    const cachedCats = getCachedData<{ categories: ExpenseCategory[] }>(storeId, '/expense-categories');
    const catName =
      cachedCats?.categories.find((c) => c.id === categoryId)?.name || 'Charge';

    const syntheticExpense: Expense = {
      id: -Date.now(),
      expense_date: String(body.expenseDate || today),
      category_id: categoryId,
      category_name: catName,
      label: `${label} (hors ligne)`,
      amount,
      comment: String(body.comment || ''),
      user_name: 'Hors ligne',
      is_demo: 0,
    };

    const cachedExp = getCachedData<{ expenses: Expense[] }>(storeId, '/expenses');
    if (cachedExp) {
      setCachedData(storeId, '/expenses', {
        expenses: [syntheticExpense, ...cachedExp.expenses],
      });
    }

    enqueueOfflineItem({
      storeId,
      path,
      method: 'POST',
      body,
      label: `Dépense : ${label} · ${formatShortMoney(amount)}`,
    });

    return { expense: syntheticExpense, queuedOffline: true } as T;
  }

  if (path === '/variances') {
    const collectedAmount = Math.max(0, asNum(body.collectedAmount, 0));
    const expectedRevenue = Math.max(0, asNum(body.expectedRevenue, collectedAmount));
    const syntheticVariance: CashVariance = {
      id: -Date.now(),
      variance_date: String(body.varianceDate || today),
      expected_revenue: expectedRevenue,
      collected_amount: collectedAmount,
      variance_amount: collectedAmount - expectedRevenue,
      motif: `${String(body.motif || 'Contrôle caisse')} (hors ligne)`,
      resolution_status: 'open',
      correction_notes: '',
      user_name: 'Hors ligne',
      is_demo: 0,
    };

    const cachedVars = getCachedData<{
      variances: CashVariance[];
      dailyExpected: { date: string; collected_sales: number; total_sales: number }[];
    }>(storeId, '/variances');
    if (cachedVars) {
      setCachedData(storeId, '/variances', {
        ...cachedVars,
        variances: [syntheticVariance, ...cachedVars.variances],
      });
    }

    enqueueOfflineItem({
      storeId,
      path,
      method: 'POST',
      body,
      label: `Contrôle caisse · Encaissé ${formatShortMoney(collectedAmount)}`,
    });

    return { variance: syntheticVariance, queuedOffline: true } as T;
  }

  if (path === '/customers') {
    const name = String(body.name || 'Nouveau client');
    const syntheticCustomer: Customer = {
      id: -Date.now(),
      name,
      phone: String(body.phone || ''),
      email: String(body.email || ''),
      address: String(body.address || ''),
      credit_limit: asNum(body.creditLimit, 0),
      discount_percent: asNum(body.discountPercent, 0),
      loyalty_tier: String(body.loyaltyTier || 'Standard'),
      notes: String(body.notes || ''),
      total_purchases: 0,
      paid_on_sales: 0,
      balance_due: 0,
      is_demo: 0,
    };

    const cachedCustomersRes = getCachedData<{ customers: Customer[]; payments: CustomerPayment[] }>(
      storeId,
      '/customers'
    );
    if (cachedCustomersRes) {
      setCachedData(storeId, '/customers', {
        ...cachedCustomersRes,
        customers: [syntheticCustomer, ...cachedCustomersRes.customers],
      });
    }

    enqueueOfflineItem({
      storeId,
      path,
      method: 'POST',
      body,
      label: `Nouveau client : ${name}`,
    });

    return { customer: syntheticCustomer, queuedOffline: true } as T;
  }

  const payMatch = path.match(/^\/customers\/(-?\d+)\/payments$/);
  if (payMatch) {
    const customerId = Number(payMatch[1]);
    if (customerId < 0) {
      throw new Error('Ce client n’est pas encore synchronisé sur le serveur.');
    }
    const amount = Math.max(0, asNum(body.amount, 0));
    const cachedCustomersRes = getCachedData<{ customers: Customer[]; payments: CustomerPayment[] }>(
      storeId,
      '/customers'
    );
    const targetCustomer = cachedCustomersRes?.customers.find((c) => c.id === customerId);

    const syntheticPayment: CustomerPayment = {
      id: -Date.now(),
      customer_id: customerId,
      customer_name: targetCustomer?.name || `Client #${customerId}`,
      payment_date: String(body.paymentDate || today),
      amount,
      payment_method: String(body.paymentMethod || 'Espèces'),
      notes: `${String(body.notes || 'Règlement créance')} (hors ligne)`,
      user_name: 'Hors ligne',
    };

    if (cachedCustomersRes) {
      setCachedData(storeId, '/customers', {
        customers: cachedCustomersRes.customers.map((c) =>
          c.id === customerId
            ? {
                ...c,
                paid_on_sales: (c.paid_on_sales || 0) + amount,
                balance_due: Math.max(0, (c.balance_due || 0) - amount),
              }
            : c
        ),
        payments: [syntheticPayment, ...(cachedCustomersRes.payments || [])],
      });
    }

    enqueueOfflineItem({
      storeId,
      path,
      method: 'POST',
      body,
      label: `Règlement ${targetCustomer?.name || 'client'} · ${formatShortMoney(amount)}`,
    });

    return { payment: syntheticPayment, queuedOffline: true } as T;
  }

  throw new Error('Cette action nécessite une connexion Internet.');
}

let syncInProgress = false;

export async function syncOfflineQueue(
  authToken: string | null
): Promise<{ synced: number; failed: number; remaining: number; abortedAuth: boolean }> {
  if (syncInProgress) {
    const current = getOfflineQueue();
    return {
      synced: 0,
      failed: current.filter((i) => i.status === 'failed').length,
      remaining: current.filter((i) => i.status === 'pending').length,
      abortedAuth: false,
    };
  }
  if (!authToken || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    const current = getOfflineQueue();
    return {
      synced: 0,
      failed: current.filter((i) => i.status === 'failed').length,
      remaining: current.filter((i) => i.status === 'pending').length,
      abortedAuth: false,
    };
  }

  syncInProgress = true;
  let synced = 0;
  let failed = 0;
  let abortedAuth = false;

  try {
    const queue = getOfflineQueue();
    for (const item of queue) {
      if (item.status !== 'pending') continue;

      try {
        const res = await fetch(`/api${item.path}`, {
          method: item.method,
          headers: {
            Authorization: `Bearer ${authToken}`,
            'x-store-id': String(item.storeId || 1),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(item.body),
        });

        if (res.status === 401) {
          abortedAuth = true;
          break;
        }

        if (res.ok) {
          removeOfflineQueueItem(item.id);
          synced += 1;
          continue;
        }

        if (res.status >= 400 && res.status < 500) {
          const payload = await res.json().catch(() => null);
          const errText = payload?.error || `Erreur de validation (${res.status})`;
          const nextQueue = getOfflineQueue().map((q) =>
            q.id === item.id ? { ...q, status: 'failed' as const, lastError: errText } : q
          );
          saveOfflineQueue(nextQueue);
          failed += 1;
          continue;
        }

        // 5xx transient server error -> pause sync for retry later
        break;
      } catch {
        // Network still offline or dropped mid-sync -> stop cleanly
        break;
      }
    }

    if (synced > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SYNC_COMPLETED_EVENT, { detail: { synced, failed } }));
    }

    const updated = getOfflineQueue();
    return {
      synced,
      failed,
      remaining: updated.filter((i) => i.status === 'pending').length,
      abortedAuth,
    };
  } finally {
    syncInProgress = false;
  }
}

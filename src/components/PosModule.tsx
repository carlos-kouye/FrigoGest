import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Boxes,
  Copy,
  ExternalLink,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  Receipt,
  Search,
  ShoppingCart,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, formatDateFr, formatKg, formatMoney } from '../api/client.ts';
import { SYNC_COMPLETED_EVENT } from '../lib/offlineSync.ts';
import { buildSaleWhatsAppMessage, buildWhatsAppUrl, getPublicInvoiceUrl } from '../lib/whatsapp.ts';
import type { Customer, Product, Sale } from '../types.ts';
import { FrigoGestLogo } from './AquaGestLogo.tsx';
import { useToast } from './Toast.tsx';

interface PosModuleProps {
  currency: string;
  storeName?: string;
  canSell: boolean;
  onNavigate?: (tab: string) => void;
}

interface CartItem {
  productId: number;
  productName: string;
  unitLabel: string;
  weightPerUnitKg: number;
  quantityInput: number;
  unitPrice: number;
  maxStockKg: number;
}

export function PosModule({ currency, storeName, canSell, onNavigate }: PosModuleProps) {
  const toast = useToast();
  const ticketRef = useRef<HTMLFormElement>(null);
  const [tab, setTab] = useState<'pos' | 'history'>('pos');
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<{ id: number; name: string }[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [search, setSearch] = useState('');

  const [selectedPkgByProduct, setSelectedPkgByProduct] = useState<Record<number, number>>({});
  const [cart, setCart] = useState<CartItem[]>([]);
  const [saleDate, setSaleDate] = useState(new Date().toISOString().slice(0, 10));
  const [customerId, setCustomerId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Espèces');
  const [discount, setDiscount] = useState('0');
  const [discountManual, setDiscountManual] = useState(false);
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [saleError, setSaleError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);

  async function loadAll() {
    const [pRes, cRes, pmRes, sRes] = await Promise.allSettled([
      apiFetch<{ products: Product[] }>('/products'),
      apiFetch<{ customers: Customer[] }>('/customers'),
      apiFetch<{ paymentMethods: { id: number; name: string }[] }>('/payment-methods'),
      apiFetch<{ sales: Sale[] }>('/sales'),
    ]);
    if (pRes.status === 'fulfilled') {
      setProducts(pRes.value.products.filter((p) => p.status === 'active'));
    }
    if (cRes.status === 'fulfilled') {
      setCustomers(cRes.value.customers);
    }
    if (pmRes.status === 'fulfilled') {
      setPaymentMethods(pmRes.value.paymentMethods);
      if (pmRes.value.paymentMethods.length > 0 && !paymentMethod) {
        setPaymentMethod(pmRes.value.paymentMethods[0].name);
      }
    }
    if (sRes.status === 'fulfilled') {
      setSales(sRes.value.sales);
    }
    if (pRes.status === 'rejected') {
      toast.error(pRes.reason instanceof Error ? pRes.reason.message : 'Chargement catalogue impossible.');
    }
  }

  useEffect(() => {
    loadAll();
    const onSynced = () => {
      loadAll();
    };
    window.addEventListener(SYNC_COMPLETED_EVENT, onSynced);
    return () => window.removeEventListener(SYNC_COMPLETED_EVENT, onSynced);
  }, []);

  const selectedCustomer = customers.find((c) => String(c.id) === customerId) ?? null;
  const subtotal = cart.reduce((s, item) => s + Math.round(item.quantityInput * item.unitPrice), 0);

  useEffect(() => {
    if (discountManual) return;
    if (selectedCustomer && selectedCustomer.discount_percent > 0 && subtotal > 0) {
      setDiscount(String(Math.round(subtotal * (selectedCustomer.discount_percent / 100))));
    } else if (!selectedCustomer || selectedCustomer.discount_percent <= 0) {
      setDiscount('0');
    }
  }, [customerId, subtotal, selectedCustomer, discountManual]);

  function getPackagings(p: Product) {
    if (p.packagings && p.packagings.length > 0) return p.packagings;
    return [
      { label: 'Kilogramme', unit_type: 'kg', weight_kg: 1, sale_price: p.sale_price_kg, purchase_price: p.purchase_price_kg },
      { label: `${p.default_packaging} ${p.kg_per_carton} kg`, unit_type: p.default_packaging, weight_kg: p.kg_per_carton, sale_price: p.sale_price_carton, purchase_price: p.purchase_price_kg * p.kg_per_carton },
    ];
  }

  function addToCart(p: Product) {
    setSaleError('');
    const pkgs = getPackagings(p);
    const pkgIdx = selectedPkgByProduct[p.id] ?? 0;
    const pkg = pkgs[pkgIdx] ?? pkgs[0];

    const existingIdx = cart.findIndex(
      (c) => c.productId === p.id && c.unitLabel === pkg.label
    );

    if (existingIdx >= 0) {
      const next = [...cart];
      next[existingIdx] = { ...next[existingIdx], quantityInput: next[existingIdx].quantityInput + 1 };
      setCart(next);
    } else {
      setCart([
        ...cart,
        {
          productId: p.id,
          productName: p.name,
          unitLabel: pkg.label,
          weightPerUnitKg: pkg.weight_kg || 1,
          quantityInput: 1,
          unitPrice: pkg.sale_price || p.sale_price_kg * (pkg.weight_kg || 1),
          maxStockKg: p.stock_kg,
        },
      ]);
    }
    toast.info(`${p.name} ajouté (${pkg.label})`);
  }

  function stepCartQty(idx: number, delta: number) {
    const next = [...cart];
    const current = next[idx].quantityInput;
    const updated = Math.max(0.5, Number((current + delta).toFixed(2)));
    next[idx] = { ...next[idx], quantityInput: updated };
    setCart(next);
  }

  const discountVal = Math.max(0, Number(discount) || 0);
  const totalAmount = Math.max(0, subtotal - discountVal);
  const effectivePaid = paidAmountInput === '' ? totalAmount : Math.max(0, Math.min(totalAmount, Number(paidAmountInput) || 0));
  const currentBalanceDue = Math.max(0, totalAmount - effectivePaid);
  const exceedsCreditLimit =
    selectedCustomer &&
    selectedCustomer.credit_limit > 0 &&
    currentBalanceDue > 0 &&
    selectedCustomer.balance_due + currentBalanceDue > selectedCustomer.credit_limit;

  async function handleCheckout(e: React.FormEvent) {
    e.preventDefault();
    setSaleError('');
    if (cart.length === 0) {
      setSaleError('Ajoutez au moins un produit au panier.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ sale: Sale; queuedOffline?: boolean }>('/sales', {
        method: 'POST',
        body: JSON.stringify({
          saleDate,
          customerId: customerId ? Number(customerId) : null,
          paymentMethod,
          discountAmount: discountVal,
          paidAmount: effectivePaid,
          items: cart.map((c) => ({
            productId: c.productId,
            quantityInput: c.quantityInput,
            unitLabel: c.unitLabel,
            weightPerUnitKg: c.weightPerUnitKg,
            unitPrice: c.unitPrice,
          })),
        }),
      });
      setCart([]);
      setDiscount('0');
      setDiscountManual(false);
      setPaidAmountInput('');
      setReceiptSale(res.sale);
      if (res.queuedOffline || res.sale.queuedOffline) {
        toast.info(
          `Vente ${res.sale.receipt_number} enregistrée hors ligne. Envoi automatique dès le retour du réseau.`
        );
      } else {
        toast.success(`Vente ${res.sale.receipt_number} enregistrée (${formatMoney(res.sale.total_amount, currency)})`);
      }
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur validation vente.';
      setSaleError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  }

  const filteredProducts = products.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.sku.toLowerCase().includes(search.toLowerCase())
  );
  const inStockCount = products.filter((p) => Number(p.stock_kg) > 0).length;
  const zeroStockCount = products.length - inStockCount;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">Caisse & Ventes</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Vente multi-unités (kg, carton, paquet, sachet), remises fidélité automatiques et reçus imprimables
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('pos')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'pos'
                ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Interface caisse
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'history'
                ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Historique ({sales.length})
          </button>
        </div>
      </div>

      {tab === 'pos' && (
        <>
          {cart.length > 0 && (
            <div className="lg:hidden bg-[#0B1F3A] text-white rounded-xl p-3.5 flex items-center justify-between gap-3 no-print shadow-md">
              <div>
                <span className="text-[11px] text-teal-300 block">{cart.length} article(s) au panier</span>
                <span className="font-mono text-base font-bold tabular-nums">{formatMoney(totalAmount, currency)}</span>
              </div>
              <button
                type="button"
                onClick={() => ticketRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                className="px-4 py-2.5 text-xs font-semibold bg-[#F97316] rounded-lg text-white cursor-pointer min-h-[44px]"
              >
                Voir ticket & Encaisser ↓
              </button>
            </div>
          )}

          <div className="grid lg:grid-cols-12 gap-6 no-print">
            {/* Product Selection */}
            <div className="lg:col-span-7 space-y-4">
              {!canSell && (
                <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-800 dark:text-red-200 flex items-center gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Votre rôle actuel ne dispose pas de la permission d’encaisser des ventes.</span>
                </div>
              )}

              {products.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1A2D] p-6 text-center space-y-3">
                  <p className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
                    Aucun produit actif dans ce dépôt.
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Créez vos poissons dans le catalogue ou importez votre fichier Excel avec leur stock disponible.
                  </p>
                  {onNavigate && (
                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onNavigate('catalog')}
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F3A] dark:bg-teal-600 rounded-lg cursor-pointer"
                      >
                        Aller au Catalogue produits
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('reports')}
                        className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                      >
                        Importer depuis Excel
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                inStockCount === 0 && (
                  <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3.5 text-xs text-amber-950 dark:text-amber-100 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                      <div>
                        <p className="font-semibold">
                          Tous vos produits ({zeroStockCount}) ont actuellement un stock à 0 kg.
                        </p>
                        <p className="mt-0.5 opacity-90">
                          Pour activer le bouton « + Ajouter », enregistrez une entrée de stock dans{' '}
                          <strong>Stocks &amp; Inventaires</strong> (ou réimportez votre colonne « Stock actuel / physique » dans Rapports &amp; Excel).
                        </p>
                      </div>
                    </div>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() => onNavigate('stocks')}
                        className="px-3 py-2 text-xs font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <Boxes className="w-3.5 h-3.5" />
                        <span>Approvisionner le stock</span>
                      </button>
                    )}
                  </div>
                )
              )}

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Rechercher un poisson, calibre ou référence (ex : CCH 14+, Tilapia)..."
                  className="w-full pl-10 pr-4 py-3 text-sm bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                {filteredProducts.map((p) => {
                  const pkgs = getPackagings(p);
                  const selectedIdx = selectedPkgByProduct[p.id] ?? 0;
                  const activePkg = pkgs[selectedIdx] ?? pkgs[0];
                  const out = Number(p.stock_kg) <= 0;
                  return (
                    <div
                      key={p.id}
                      className={`bg-white dark:bg-[#0D1A2D] border rounded-xl p-4 flex flex-col justify-between transition-colors ${
                        out
                          ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/25 dark:bg-[#0D1A2D]'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{p.sku}</span>
                            <h3 className="font-display text-sm font-bold text-[#0B1F3A] dark:text-white">{p.name}</h3>
                          </div>
                          <span
                            className={`font-mono text-xs font-semibold tabular-nums shrink-0 ${
                              out ? 'text-red-700 dark:text-red-400' : 'text-teal-700 dark:text-teal-400'
                            }`}
                          >
                            {out ? '0 kg (épuisé)' : formatKg(p.stock_kg)}
                          </span>
                        </div>

                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {pkgs.map((pk, idx) => (
                            <button
                              key={pk.label}
                              type="button"
                              onClick={() => setSelectedPkgByProduct({ ...selectedPkgByProduct, [p.id]: idx })}
                              className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md border cursor-pointer ${
                                selectedIdx === idx
                                  ? 'border-teal-600 dark:border-teal-400 bg-teal-50 dark:bg-teal-900/40 text-teal-900 dark:text-teal-200'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                              }`}
                            >
                              {pk.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-bold text-[#0B1F3A] dark:text-white tabular-nums">
                          {formatMoney(activePkg.sale_price, currency)}
                        </span>
                        <button
                          type="button"
                          disabled={!canSell || out}
                          onClick={() => addToCart(p)}
                          title={
                            !canSell
                              ? 'Permission de vente requise'
                              : out
                              ? 'Stock à 0 kg — Enregistrez une entrée de stock dans Stocks & Inventaires'
                              : 'Ajouter au ticket de caisse'
                          }
                          className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F3A] dark:bg-teal-600 rounded-lg hover:bg-[#132d52] dark:hover:bg-teal-500 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {out ? 'Stock à 0' : '+ Ajouter'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Checkout Cart */}
            <div className="lg:col-span-5">
              <form
                ref={ticketRef}
                onSubmit={handleCheckout}
                className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5 lg:sticky lg:top-4 space-y-4"
              >
                <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white flex items-center gap-2">
                    <ShoppingCart className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                    <span>Ticket de caisse</span>
                  </h2>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400">{cart.length} article(s)</span>
                </div>

                {cart.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Sélectionnez un produit pour démarrer la vente.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                    {cart.map((item, idx) => (
                      <div key={`${item.productId}-${item.unitLabel}`} className="py-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-slate-900 dark:text-white">{item.productName}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {item.unitLabel} ({item.weightPerUnitKg} kg) · {formatMoney(item.unitPrice, currency)}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setCart(cart.filter((_, i) => i !== idx))}
                            aria-label="Retirer l'article"
                            className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => stepCartQty(idx, -1)}
                              aria-label="Diminuer la quantité"
                              className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B172A] text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              type="number"
                              step="0.5"
                              min="0.1"
                              value={item.quantityInput}
                              onChange={(e) => {
                                const next = [...cart];
                                next[idx] = { ...item, quantityInput: Math.max(0.1, Number(e.target.value) || 0.1) };
                                setCart(next);
                              }}
                              className="w-16 h-9 px-2 text-xs text-center bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => stepCartQty(idx, 1)}
                              aria-label="Augmenter la quantité"
                              className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B172A] text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums ml-1">
                              ({(item.quantityInput * item.weightPerUnitKg).toFixed(1)} kg)
                            </span>
                          </div>
                          <span className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatMoney(item.quantityInput * item.unitPrice, currency)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-600 dark:text-slate-300 mb-1">Date vente</label>
                      <input
                        type="date"
                        value={saleDate}
                        onChange={(e) => setSaleDate(e.target.value)}
                        className="w-full px-2.5 py-2 bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 dark:text-slate-300 mb-1">Mode de paiement</label>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        className="w-full px-2.5 py-2 bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                      >
                        {paymentMethods.map((pm) => (
                          <option key={pm.id} value={pm.name}>
                            {pm.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-600 dark:text-slate-300 mb-1">Client (fidélité / crédit)</label>
                      <select
                        value={customerId}
                        onChange={(e) => {
                          setCustomerId(e.target.value);
                          setDiscountManual(false);
                        }}
                        className="w-full px-2.5 py-2 bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                      >
                        <option value="">Client comptoir</option>
                        {customers.map((c) => (
                          <option key={c.id} value={String(c.id)}>
                            {c.name}
                            {c.discount_percent > 0 ? ` (-${c.discount_percent}%)` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-600 dark:text-slate-300 mb-1">Remise ({currency})</label>
                      <input
                        type="number"
                        min="0"
                        value={discount}
                        onChange={(e) => {
                          setDiscountManual(true);
                          setDiscount(e.target.value);
                        }}
                        className="w-full px-2.5 py-2 bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                      />
                    </div>
                  </div>

                  {selectedCustomer && (
                    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[#0B1F3A] dark:text-teal-300 inline-flex items-center gap-1">
                          <Award className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                          Palier {selectedCustomer.loyalty_tier || 'Standard'}
                          {selectedCustomer.discount_percent > 0 && ` (-${selectedCustomer.discount_percent}% auto)`}
                        </span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          Solde dû : {formatMoney(selectedCustomer.balance_due, currency)}
                        </span>
                      </div>
                      {exceedsCreditLimit && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                          Attention : ce crédit dépasse le plafond autorisé ({formatMoney(selectedCustomer.credit_limit, currency)}).
                        </p>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-slate-600 dark:text-slate-300 mb-1">
                      Montant encaissé (vide = paiement intégral {formatMoney(totalAmount, currency)})
                    </label>
                    <input
                      type="number"
                      min="0"
                      max={totalAmount}
                      placeholder={String(totalAmount)}
                      value={paidAmountInput}
                      onChange={(e) => setPaidAmountInput(e.target.value)}
                      className="w-full px-2.5 py-2 bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-600 dark:text-slate-300">Total à payer</span>
                  <span className="font-mono text-xl font-bold text-[#0B1F3A] dark:text-white tabular-nums">
                    {formatMoney(totalAmount, currency)}
                  </span>
                </div>

                {saleError && (
                  <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg p-2.5">
                    {saleError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={!canSell || submitting || cart.length === 0}
                  title={
                    !canSell
                      ? 'Permission de vente requise'
                      : cart.length === 0
                      ? 'Ajoutez au moins un produit en stock dans le panier'
                      : 'Valider la vente et imprimer le reçu'
                  }
                  className="w-full min-h-[46px] py-3 text-sm font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-xl disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-sm"
                >
                  {submitting
                    ? 'Validation...'
                    : cart.length === 0
                    ? 'Ajoutez un produit au panier pour valider'
                    : 'Valider la vente et imprimer le reçu'}
                </button>
              </form>
            </div>
          </div>
        </>
      )}

      {tab === 'history' && (
        <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden no-print">
          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {sales.map((s) => (
              <div key={s.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-bold text-[#0B1F3A] dark:text-white">{s.receipt_number}</span>
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{s.customer_name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatDateFr(s.sale_date)} · {s.payment_method}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <span className="text-sm font-bold text-[#0B1F3A] dark:text-white block">
                      {formatMoney(s.total_amount, currency)}
                    </span>
                    <span
                      className={`text-[11px] font-semibold ${
                        s.payment_status === 'paid'
                          ? 'text-teal-700 dark:text-teal-400'
                          : s.payment_status === 'partial'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {s.payment_status === 'paid' ? 'Payée' : s.payment_status === 'partial' ? 'Partielle' : 'Crédit'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1 gap-2">
                  <span className="text-xs font-mono text-red-600 dark:text-red-400">
                    {s.balance_due > 0 ? `Reste dû : ${formatMoney(s.balance_due, currency)}` : 'Soldée'}
                  </span>
                  <div className="flex items-center gap-2">
                    <a
                      href={buildWhatsAppUrl(
                        customers.find((c) => c.id === s.customer_id)?.phone,
                        buildSaleWhatsAppMessage(s, currency, storeName)
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg inline-flex items-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => setReceiptSale(s)}
                      className="px-3 py-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/30 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>Ticket</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {sales.length === 0 && (
              <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Aucune vente enregistrée.</p>
            )}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">Reçu</th>
                  <th className="text-left px-3 py-3 font-medium">Date</th>
                  <th className="text-left px-3 py-3 font-medium">Client</th>
                  <th className="text-left px-3 py-3 font-medium">Paiement</th>
                  <th className="text-right px-3 py-3 font-medium">Total</th>
                  <th className="text-right px-3 py-3 font-medium">Encaissé</th>
                  <th className="text-right px-3 py-3 font-medium">Reste dû</th>
                  <th className="text-left px-3 py-3 font-medium">Statut</th>
                  <th className="text-right px-5 py-3 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {sales.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3 font-mono font-semibold text-[#0B1F3A] dark:text-white">
                      {s.receipt_number}
                      {(s.queuedOffline || s.id < 0) && (
                        <span className="ml-1.5 text-[10px] font-sans text-amber-700 dark:text-amber-400">(Hors ligne)</span>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">{formatDateFr(s.sale_date)}</td>
                    <td className="px-3 py-3 text-slate-800 dark:text-slate-200">{s.customer_name}</td>
                    <td className="px-3 py-3 text-slate-600 dark:text-slate-400">{s.payment_method}</td>
                    <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">{formatMoney(s.total_amount, currency)}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{formatMoney(s.paid_amount, currency)}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-red-700 dark:text-red-400">{s.balance_due > 0 ? formatMoney(s.balance_due, currency) : '—'}</td>
                    <td className="px-3 py-3 font-semibold">
                      {s.payment_status === 'paid' ? (
                        <span className="text-teal-700 dark:text-teal-400">Payée</span>
                      ) : s.payment_status === 'partial' ? (
                        <span className="text-amber-700 dark:text-amber-400">Partielle</span>
                      ) : (
                        <span className="text-red-700 dark:text-red-400">Crédit</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3">
                        <a
                          href={buildWhatsAppUrl(
                            customers.find((c) => c.id === s.customer_id)?.phone,
                            buildSaleWhatsAppMessage(s, currency, storeName)
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                          title="Envoyer reçu / facture sur WhatsApp"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => setReceiptSale(s)}
                          className="text-teal-700 dark:text-teal-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>Voir</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Printable Receipt Modal */}
      {receiptSale && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 no-print">
              <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">Reçu de vente</h2>
              <button
                type="button"
                onClick={() => setReceiptSale(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="py-4 space-y-3 text-xs">
              <div className="text-center border-b border-dashed border-slate-300 dark:border-slate-700 pb-3">
                <FrigoGestLogo size="sm" className="justify-center mb-1" />
                <p className="text-slate-500 dark:text-slate-400">Reçu N° {receiptSale.receipt_number}</p>
                <p className="text-slate-500 dark:text-slate-400">
                  {formatDateFr(receiptSale.sale_date)} · Client : {receiptSale.customer_name}
                </p>
              </div>

              <div className="space-y-1.5 border-b border-dashed border-slate-300 dark:border-slate-700 pb-3">
                {receiptSale.items.map((it) => (
                  <div key={it.id} className="flex justify-between gap-2 text-slate-800 dark:text-slate-200">
                    <span>
                      {it.product_name} ({it.quantity_input} {it.unit_label})
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatMoney(it.line_total, currency)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-1 font-mono tabular-nums">
                {receiptSale.discount_amount > 0 && (
                  <div className="flex justify-between text-teal-700 dark:text-teal-400">
                    <span>Remise appliquée</span>
                    <span>-{formatMoney(receiptSale.discount_amount, currency)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm text-[#0B1F3A] dark:text-white">
                  <span>TOTAL</span>
                  <span>{formatMoney(receiptSale.total_amount, currency)}</span>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Encaissé ({receiptSale.payment_method})</span>
                  <span>{formatMoney(receiptSale.paid_amount, currency)}</span>
                </div>
                {receiptSale.balance_due > 0 && (
                  <div className="flex justify-between text-red-700 dark:text-red-400 font-semibold">
                    <span>Reste à payer</span>
                    <span>{formatMoney(receiptSale.balance_due, currency)}</span>
                  </div>
                )}
              </div>
            </div>

            {receiptSale.queuedOffline && (
              <div className="mt-3 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 no-print">
                Ticket enregistré hors connexion : le lien de facture en ligne sera généré automatiquement dès le retour du réseau.
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-end gap-2 no-print">
              {receiptSale.invoice_token && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const url = getPublicInvoiceUrl(receiptSale.invoice_token);
                      if (url && navigator.clipboard) {
                        navigator.clipboard.writeText(url);
                        toast.success('Lien de facture en ligne copié !');
                      }
                    }}
                    className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copier lien</span>
                  </button>
                  <a
                    href={getPublicInvoiceUrl(receiptSale.invoice_token)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 text-xs font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-900/30 border border-sky-200 dark:border-sky-800 rounded-lg inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Facture web</span>
                  </a>
                </>
              )}
              <a
                href={buildWhatsAppUrl(
                  customers.find((c) => c.id === receiptSale.customer_id)?.phone,
                  buildSaleWhatsAppMessage(receiptSale, currency, storeName)
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] dark:bg-teal-600 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimer</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

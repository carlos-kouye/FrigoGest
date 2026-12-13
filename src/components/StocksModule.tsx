import { useEffect, useState } from 'react';
import { ClipboardCheck, Plus, Search } from 'lucide-react';
import { MOVEMENT_LABELS, apiFetch, formatDateFr, formatKg, formatMoney } from '../api/client.ts';
import { SYNC_COMPLETED_EVENT } from '../lib/offlineSync.ts';
import type { Product, StockMovement } from '../types.ts';
import { useToast } from './Toast.tsx';

interface StocksModuleProps {
  currency: string;
  canManage: boolean;
}

export function StocksModule({ currency, canManage }: StocksModuleProps) {
  const toast = useToast();
  const [tab, setTab] = useState<'summary' | 'movements' | 'inventory'>('summary');
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');

  const [showMoveForm, setShowMoveForm] = useState(false);
  const [moveForm, setMoveForm] = useState({
    productId: '',
    movementType: 'entry',
    movementDate: new Date().toISOString().slice(0, 10),
    quantityInput: '',
    unitLabel: 'kg',
    conversionFactor: '1',
    unitCostKg: '',
    motif: '',
  });
  const [moveError, setMoveError] = useState('');
  const [submittingMove, setSubmittingMove] = useState(false);

  const [invForm, setInvForm] = useState({
    productId: '',
    inventoryDate: new Date().toISOString().slice(0, 10),
    physicalStockKg: '',
    motif: 'Inventaire physique chambre froide',
    applyAdjustment: true,
  });
  const [invFeedback, setInvFeedback] = useState('');
  const [invError, setInvError] = useState('');
  const [submittingInv, setSubmittingInv] = useState(false);

  async function loadData() {
    setLoading(true);
    try {
      const [pRes, mRes] = await Promise.allSettled([
        apiFetch<{ products: Product[] }>('/products'),
        apiFetch<{ movements: StockMovement[] }>('/stocks/movements'),
      ]);
      if (pRes.status === 'fulfilled') {
        const active = pRes.value.products.filter((p) => p.status === 'active');
        setProducts(active);
        if (pRes.value.products.length > 0 && !moveForm.productId) {
          setMoveForm((f) => ({ ...f, productId: String(pRes.value.products[0].id) }));
          setInvForm((f) => ({ ...f, productId: String(pRes.value.products[0].id) }));
        }
      }
      if (mRes.status === 'fulfilled') {
        setMovements(mRes.value.movements);
      }
      if (pRes.status === 'rejected') {
        toast.error(pRes.reason instanceof Error ? pRes.reason.message : 'Chargement stocks impossible.');
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
    const onSynced = () => {
      loadData();
    };
    window.addEventListener(SYNC_COMPLETED_EVENT, onSynced);
    return () => window.removeEventListener(SYNC_COMPLETED_EVENT, onSynced);
  }, []);

  const selectedMoveProduct = products.find((p) => String(p.id) === moveForm.productId);
  const selectedInvProduct = products.find((p) => String(p.id) === invForm.productId);

  async function handleSubmitMovement(e: React.FormEvent) {
    e.preventDefault();
    setMoveError('');
    setSubmittingMove(true);
    try {
      const res = await apiFetch<{ queuedOffline?: boolean }>('/stocks/movements', {
        method: 'POST',
        body: JSON.stringify({
          productId: Number(moveForm.productId),
          movementType: moveForm.movementType,
          movementDate: moveForm.movementDate,
          quantityInput: Number(moveForm.quantityInput),
          unitLabel: moveForm.unitLabel,
          conversionFactor: Number(moveForm.conversionFactor) || 1,
          unitCostKg: moveForm.unitCostKg !== '' ? Number(moveForm.unitCostKg) : undefined,
          motif: moveForm.motif,
        }),
      });
      setShowMoveForm(false);
      setMoveForm((f) => ({ ...f, quantityInput: '', motif: '', unitCostKg: '' }));
      toast.success(
        res.queuedOffline
          ? 'Mouvement sauvegardé hors ligne (envoi dès le retour du réseau).'
          : 'Mouvement de stock enregistré.'
      );
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur enregistrement mouvement.';
      setMoveError(msg);
      toast.error(msg);
    } finally {
      setSubmittingMove(false);
    }
  }

  async function handleSubmitInventory(e: React.FormEvent) {
    e.preventDefault();
    setInvError('');
    setInvFeedback('');
    setSubmittingInv(true);
    try {
      const res = await apiFetch<{
        theoretical: number;
        physicalStockKg: number;
        variance: number;
        queuedOffline?: boolean;
      }>(
        '/stocks/inventory',
        {
          method: 'POST',
          body: JSON.stringify({
            productId: Number(invForm.productId),
            inventoryDate: invForm.inventoryDate,
            physicalStockKg: Number(invForm.physicalStockKg),
            motif: invForm.motif,
            applyAdjustment: invForm.applyAdjustment,
          }),
        }
      );
      const fb = `Inventaire enregistré : théorique ${res.theoretical} kg, physique ${res.physicalStockKg} kg, écart ${res.variance > 0 ? '+' : ''}${res.variance} kg.`;
      setInvFeedback(fb);
      toast.success(
        res.queuedOffline
          ? 'Inventaire sauvegardé hors ligne (envoi dès le retour du réseau).'
          : 'Inventaire physique validé.'
      );
      setInvForm((f) => ({ ...f, physicalStockKg: '' }));
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur inventaire.';
      setInvError(msg);
      toast.error(msg);
    } finally {
      setSubmittingInv(false);
    }
  }

  const totalStockKg = products.reduce((s, p) => s + p.stock_kg, 0);
  const totalStockValue = products.reduce((s, p) => s + p.stock_kg * p.purchase_price_kg, 0);

  const filteredProducts = products.filter(
    (p) =>
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.sku.toLowerCase().includes(search.toLowerCase())
  );

  const filteredMovements = movements.filter((m) => {
    const matchesType = typeFilter === 'all' || m.movement_type === typeFilter;
    const matchesSearch =
      !search ||
      (m.product_name ?? '').toLowerCase().includes(search.toLowerCase()) ||
      m.motif.toLowerCase().includes(search.toLowerCase());
    return matchesType && matchesSearch;
  });

  const inputCls =
    'w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">Gestion des stocks</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Synthèse générale, mouvements détaillés et inventaires physiques
          </p>
        </div>
        {canManage && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setTab('inventory')}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer"
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>Inventaire physique</span>
            </button>
            <button
              type="button"
              onClick={() => setShowMoveForm(true)}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] inline-flex items-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nouveau mouvement</span>
            </button>
          </div>
        )}
      </div>

      {/* Tabs & Search */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('summary')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'summary' ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Synthèse générale
          </button>
          <button
            type="button"
            onClick={() => setTab('movements')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'movements' ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Journal des mouvements ({movements.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('inventory')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              tab === 'inventory' ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Inventaire physique
          </button>
        </div>

        <div className="flex items-center gap-3 flex-1 max-w-md">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrer par produit ou motif..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
            />
          </div>
          {tab === 'movements' && (
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
            >
              <option value="all">Tous types</option>
              {Object.entries(MOVEMENT_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {tab === 'summary' && (
        <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 bg-slate-50/50 dark:bg-[#11223B]">
            <span className="text-sm font-semibold text-[#0B1F3A] dark:text-white">
              Synthèse des stocks congelés & frais
            </span>
            <div className="flex items-center gap-6 text-xs text-slate-600 dark:text-slate-300">
              <span>
                Volume global : <strong className="font-mono tabular-nums text-slate-900 dark:text-white">{formatKg(totalStockKg)}</strong>
              </span>
              <span>
                Valorisation coût d’achat : <strong className="font-mono text-sky-700 dark:text-sky-400 tabular-nums">{formatMoney(totalStockValue, currency)}</strong>
              </span>
            </div>
          </div>
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {loading ? (
              <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">Chargement...</p>
            ) : filteredProducts.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">Aucun article trouvé.</p>
            ) : (
              filteredProducts.map((p) => {
                const isOut = p.stock_kg <= 0;
                const isLow = !isOut && p.stock_kg <= p.alert_threshold_kg;
                const val = p.stock_kg * p.purchase_price_kg;
                return (
                  <div key={p.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm text-[#0B1F3A] dark:text-white">{p.name}</p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {p.sku} · {p.default_packaging} ({p.kg_per_carton} kg)
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          isOut
                            ? 'text-red-700 dark:text-red-400'
                            : isLow
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {isOut ? 'Rupture' : isLow ? 'Sous seuil' : 'Nominal'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Stock</span>
                        <strong className="font-mono text-slate-900 dark:text-white tabular-nums">{formatKg(p.stock_kg)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Valeur</span>
                        <strong className="font-mono text-[#0B1F3A] dark:text-teal-300 tabular-nums">{formatMoney(val, currency)}</strong>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500 dark:text-slate-400 block">Vente/kg</span>
                        <strong className="font-mono text-teal-700 dark:text-teal-400 tabular-nums">{formatMoney(p.sale_price_kg, currency)}</strong>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 dark:bg-[#11223B] text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-6 py-3 font-medium">Désignation</th>
                  <th className="text-left px-4 py-3 font-medium">Conditionnement</th>
                  <th className="text-right px-4 py-3 font-medium">Stock théorique</th>
                  <th className="text-right px-4 py-3 font-medium">Équiv. cartons</th>
                  <th className="text-right px-4 py-3 font-medium">Coût achat / kg</th>
                  <th className="text-right px-4 py-3 font-medium">Valeur stock</th>
                  <th className="text-right px-4 py-3 font-medium">Prix vente / kg</th>
                  <th className="text-left px-6 py-3 font-medium">État</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-6 py-8 text-center text-slate-500 dark:text-slate-400">Chargement...</td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => {
                    const isOut = p.stock_kg <= 0;
                    const isLow = !isOut && p.stock_kg <= p.alert_threshold_kg;
                    const val = p.stock_kg * p.purchase_price_kg;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-6 py-3">
                          <div className="font-medium text-slate-900 dark:text-white">{p.name}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">{p.sku}</div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{p.default_packaging} ({p.kg_per_carton} kg)</td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                          {formatKg(p.stock_kg)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                          {p.kg_per_carton > 0 ? (p.stock_kg / p.kg_per_carton).toFixed(1) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                          {formatMoney(p.purchase_price_kg, currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold text-[#0B1F3A] dark:text-white tabular-nums">
                          {formatMoney(val, currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-sky-700 dark:text-sky-400 tabular-nums">
                          {formatMoney(p.sale_price_kg, currency)}
                        </td>
                        <td className="px-6 py-3 text-xs font-semibold">
                          {isOut ? (
                            <span className="text-red-700 dark:text-red-400">Rupture</span>
                          ) : isLow ? (
                            <span className="text-amber-700 dark:text-amber-400">Sous seuil ({p.alert_threshold_kg} kg)</span>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-400">Nominal</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'movements' && (
        <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {filteredMovements.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">Aucun mouvement trouvé.</p>
            ) : (
              filteredMovements.map((m) => (
                <div key={m.id} className="p-4 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-slate-900 dark:text-white">{m.product_name}</span>
                    <span className={`font-mono font-bold tabular-nums ${m.signed_kg >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                      {m.signed_kg >= 0 ? `+${m.signed_kg}` : m.signed_kg} kg
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                    <span>{MOVEMENT_LABELS[m.movement_type] ?? m.movement_type} · {m.quantity_input} {m.unit_label}</span>
                    <span className="font-mono">{formatDateFr(m.movement_date)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                    <span className="truncate">{m.motif}</span>
                    <span className="font-mono shrink-0">{m.stock_before_kg} → {m.stock_after_kg} kg</span>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="text-left px-5 py-3 font-medium">Date</th>
                  <th className="text-left px-3 py-3 font-medium">Produit</th>
                  <th className="text-left px-3 py-3 font-medium">Mouvement</th>
                  <th className="text-right px-3 py-3 font-medium">Saisie</th>
                  <th className="text-right px-3 py-3 font-medium">Variation kg</th>
                  <th className="text-right px-3 py-3 font-medium">Avant → Après</th>
                  <th className="text-right px-3 py-3 font-medium">Écart inv.</th>
                  <th className="text-left px-4 py-3 font-medium">Motif</th>
                  <th className="text-left px-5 py-3 font-medium">Utilisateur</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredMovements.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">{formatDateFr(m.movement_date)}</td>
                    <td className="px-3 py-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">{m.product_name}</td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-700 dark:text-slate-300">{MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">{m.quantity_input} {m.unit_label}</td>
                    <td className={`px-3 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${m.signed_kg >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                      {m.signed_kg >= 0 ? `+${m.signed_kg}` : m.signed_kg} kg
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                      {m.stock_before_kg} → <strong className="text-slate-900 dark:text-white">{m.stock_after_kg} kg</strong>
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {m.variance_kg !== null ? (
                        <span className={m.variance_kg < 0 ? 'text-red-700 dark:text-red-400 font-semibold' : 'text-emerald-700 dark:text-emerald-400 font-semibold'}>
                          {m.variance_kg > 0 ? `+${m.variance_kg}` : m.variance_kg} kg
                        </span>
                      ) : '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400 max-w-xs truncate">{m.motif}</td>
                    <td className="px-5 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">{m.user_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'inventory' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">Saisie d’inventaire physique</h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Convention appliquée : <strong>Écart = Stock Physique − Stock Théorique</strong>. Un écart négatif signale un manquant ; un écart positif signale un surplus.
            </p>

            {canManage ? (
              <form onSubmit={handleSubmitInventory} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Produit contrôlé *</label>
                  <select
                    required
                    value={invForm.productId}
                    onChange={(e) => setInvForm({ ...invForm, productId: e.target.value })}
                    className={inputCls}
                  >
                    {products.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.name} (théorique : {p.stock_kg} kg)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Date d’inventaire</label>
                    <input
                      type="date"
                      required
                      value={invForm.inventoryDate}
                      onChange={(e) => setInvForm({ ...invForm, inventoryDate: e.target.value })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Stock physique mesuré (kg) *</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      required
                      value={invForm.physicalStockKg}
                      onChange={(e) => setInvForm({ ...invForm, physicalStockKg: e.target.value })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                </div>

                {selectedInvProduct && invForm.physicalStockKg !== '' && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700 text-xs flex justify-between text-slate-700 dark:text-slate-200">
                    <span>Écart prévisionnel :</span>
                    <span className="font-mono font-bold tabular-nums">
                      {(() => {
                        const diff = Number(invForm.physicalStockKg) - selectedInvProduct.stock_kg;
                        return `${diff > 0 ? '+' : ''}${diff.toFixed(2)} kg`;
                      })()}
                    </span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Commentaire / Motif</label>
                  <input
                    type="text"
                    required
                    value={invForm.motif}
                    onChange={(e) => setInvForm({ ...invForm, motif: e.target.value })}
                    className={inputCls}
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invForm.applyAdjustment}
                    onChange={(e) => setInvForm({ ...invForm, applyAdjustment: e.target.checked })}
                  />
                  <span>Aligner le stock théorique sur le stock physique compté</span>
                </label>

                {invError && <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg p-2.5">{invError}</p>}
                {invFeedback && <p className="text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-lg p-2.5">{invFeedback}</p>}

                <button
                  type="submit"
                  disabled={submittingInv}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#0D9488] rounded-lg hover:bg-teal-700 disabled:opacity-60 cursor-pointer"
                >
                  {submittingInv ? 'Validation...' : 'Valider l’inventaire'}
                </button>
              </form>
            ) : (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">Vous disposez d’un accès en lecture seule sur les inventaires.</p>
            )}
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 font-display text-base font-semibold text-[#0B1F3A] dark:text-white">
              Historique des inventaires physiques
            </div>
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {movements
                .filter((m) => m.movement_type === 'inventory')
                .map((m) => (
                  <div key={m.id} className="p-4 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white">{m.product_name}</span>
                      <span className={`font-mono font-bold tabular-nums ${(m.variance_kg ?? 0) < 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                        {m.variance_kg !== null ? `${m.variance_kg > 0 ? '+' : ''}${m.variance_kg} kg` : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                      <span>Théo : {formatKg(m.stock_before_kg)} · Phys : {m.physical_stock_kg !== null ? formatKg(m.physical_stock_kg) : '—'}</span>
                      <span className="font-mono">{formatDateFr(m.movement_date)}</span>
                    </div>
                  </div>
                ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium">Date</th>
                    <th className="text-left px-3 py-3 font-medium">Produit</th>
                    <th className="text-right px-3 py-3 font-medium">Théorique</th>
                    <th className="text-right px-3 py-3 font-medium">Physique</th>
                    <th className="text-right px-3 py-3 font-medium">Écart</th>
                    <th className="text-left px-4 py-3 font-medium">Responsable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {movements
                    .filter((m) => m.movement_type === 'inventory')
                    .map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">{formatDateFr(m.movement_date)}</td>
                        <td className="px-3 py-3 font-medium text-slate-900 dark:text-white">{m.product_name}</td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{formatKg(m.stock_before_kg)}</td>
                        <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{m.physical_stock_kg !== null ? formatKg(m.physical_stock_kg) : '—'}</td>
                        <td className={`px-3 py-3 text-right font-mono font-bold tabular-nums ${(m.variance_kg ?? 0) < 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                          {m.variance_kg !== null ? `${m.variance_kg > 0 ? '+' : ''}${m.variance_kg} kg` : '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{m.user_name}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal New Movement */}
      {showMoveForm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6">
            <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white mb-4">Enregistrer un mouvement de stock</h2>
            <form onSubmit={handleSubmitMovement} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Produit *</label>
                <select
                  required
                  value={moveForm.productId}
                  onChange={(e) => {
                    const p = products.find((x) => String(x.id) === e.target.value);
                    setMoveForm({
                      ...moveForm,
                      productId: e.target.value,
                      conversionFactor: moveForm.unitLabel === 'Carton' && p ? String(p.kg_per_carton) : moveForm.conversionFactor,
                    });
                  }}
                  className={inputCls}
                >
                  {products.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.name} (dispo : {p.stock_kg} kg)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Type de mouvement *</label>
                  <select
                    value={moveForm.movementType}
                    onChange={(e) => setMoveForm({ ...moveForm, movementType: e.target.value })}
                    className={inputCls}
                  >
                    <option value="entry">Entrée stock</option>
                    <option value="exit">Sortie manuelle</option>
                    <option value="return">Retour client (+)</option>
                    <option value="loss">Perte / Démarque (-)</option>
                    <option value="damaged">Produit endommagé (-)</option>
                    <option value="correction">Correction (+/-)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={moveForm.movementDate}
                    onChange={(e) => setMoveForm({ ...moveForm, movementDate: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Quantité *</label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={moveForm.quantityInput}
                    onChange={(e) => setMoveForm({ ...moveForm, quantityInput: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Unité</label>
                  <select
                    value={moveForm.unitLabel}
                    onChange={(e) => {
                      const u = e.target.value;
                      const factor =
                        u === 'Carton' ? String(selectedMoveProduct?.kg_per_carton ?? 20) : u === 'Paquet' ? '5' : '1';
                      setMoveForm({ ...moveForm, unitLabel: u, conversionFactor: factor });
                    }}
                    className={inputCls}
                  >
                    <option value="kg">Kilogramme (1 kg)</option>
                    <option value="Carton">Carton ({selectedMoveProduct?.kg_per_carton ?? 20} kg)</option>
                    <option value="Paquet">Paquet (5 kg)</option>
                    <option value="Sachet">Sachet</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kg / unité</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={moveForm.conversionFactor}
                    onChange={(e) => setMoveForm({ ...moveForm, conversionFactor: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              {moveForm.movementType === 'entry' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Prix d’achat par kg (optionnel, défaut : {selectedMoveProduct?.purchase_price_kg ?? 0} {currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={moveForm.unitCostKg}
                    onChange={(e) => setMoveForm({ ...moveForm, unitCostKg: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Motif obligatoire *</label>
                <input
                  type="text"
                  required
                  value={moveForm.motif}
                  onChange={(e) => setMoveForm({ ...moveForm, motif: e.target.value })}
                  placeholder="Ex : Arrivage fournisseur, casse chambre froide, retour client..."
                  className={inputCls}
                />
              </div>

              {moveError && <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg p-2.5">{moveError}</p>}

              <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowMoveForm(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submittingMove}
                  className="px-5 py-2 text-sm font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] disabled:opacity-60 cursor-pointer"
                >
                  {submittingMove ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

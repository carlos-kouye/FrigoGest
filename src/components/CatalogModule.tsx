import { useEffect, useState } from 'react';
import { Archive, Edit3, Fish, History, Image as ImageIcon, Layers, Plus, Search, X } from 'lucide-react';
import { MOVEMENT_LABELS, apiFetch, formatDateFr, formatKg, formatMoney } from '../api/client.ts';
import type { Category, Product, ProductPackaging, StockMovement, Unit } from '../types.ts';
import { useToast } from './Toast.tsx';

const PRESET_PRODUCT_IMAGES = [
  { label: 'Chinchard', url: '/src/assets/images/fish_chinchard_product_1795555573479.jpg' },
  { label: 'Tilapia', url: '/src/assets/images/fish_tilapia_product_1795555573369.jpg' },
  { label: 'Sardinelle', url: '/src/assets/images/fish_sardinelle_product_1795555574367.jpg' },
  { label: 'Saumon / Filets', url: '/src/assets/images/fish_saumon_product_1795555573859.jpg' },
  { label: 'Étal glacé', url: '/src/assets/images/seafood_ice_display_1795557574891.jpg' },
];

interface CatalogModuleProps {
  currency: string;
  canManage: boolean;
}

export function CatalogModule({ currency, canManage }: CatalogModuleProps) {
  const toast = useToast();
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>('active');

  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    sku: '',
    category_id: '',
    variety: '',
    description: '',
    image_url: '',
    default_packaging: 'Carton',
    kg_per_carton: '20',
    purchase_price_kg: '0',
    sale_price_kg: '0',
    sale_price_carton: '0',
    stock_kg: '0',
    alert_threshold_kg: '40',
    status: 'active' as 'active' | 'archived',
  });
  const [packagings, setPackagings] = useState<ProductPackaging[]>([
    { label: 'Kilogramme', unit_type: 'kg', weight_kg: 1, sale_price: 0, purchase_price: 0 },
    { label: 'Carton 20 kg', unit_type: 'Carton', weight_kg: 20, sale_price: 0, purchase_price: 0 },
  ]);

  const [showMetaModal, setShowMetaModal] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newUnitName, setNewUnitName] = useState('');
  const [newUnitSymbol, setNewUnitSymbol] = useState('');
  const [newUnitKg, setNewUnitKg] = useState('');

  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);
  const [productMovements, setProductMovements] = useState<StockMovement[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const [pRes, cRes, uRes] = await Promise.all([
        apiFetch<{ products: Product[] }>('/products'),
        apiFetch<{ categories: Category[] }>('/categories'),
        apiFetch<{ units: Unit[] }>('/units'),
      ]);
      setProducts(pRes.products);
      setCategories(cRes.categories);
      setUnits(uRes.units);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openNewProduct() {
    setEditingId(null);
    setFormError('');
    setForm({
      name: '',
      sku: '',
      category_id: categories[0]?.id ? String(categories[0].id) : '',
      variety: '',
      description: '',
      image_url: '',
      default_packaging: 'Carton',
      kg_per_carton: '20',
      purchase_price_kg: '0',
      sale_price_kg: '0',
      sale_price_carton: '0',
      stock_kg: '0',
      alert_threshold_kg: '40',
      status: 'active',
    });
    setPackagings([
      { label: 'Kilogramme', unit_type: 'kg', weight_kg: 1, sale_price: 0, purchase_price: 0 },
      { label: 'Carton 20 kg', unit_type: 'Carton', weight_kg: 20, sale_price: 0, purchase_price: 0 },
    ]);
    setShowModal(true);
  }

  function openEditProduct(p: Product) {
    setEditingId(p.id);
    setFormError('');
    setForm({
      name: p.name,
      sku: p.sku,
      category_id: p.category_id ? String(p.category_id) : '',
      variety: p.variety || '',
      description: p.description || '',
      image_url: p.image_url || '',
      default_packaging: p.default_packaging || 'Carton',
      kg_per_carton: String(p.kg_per_carton),
      purchase_price_kg: String(p.purchase_price_kg),
      sale_price_kg: String(p.sale_price_kg),
      sale_price_carton: String(p.sale_price_carton),
      stock_kg: String(p.stock_kg),
      alert_threshold_kg: String(p.alert_threshold_kg),
      status: p.status,
    });
    setPackagings(
      p.packagings.length > 0
        ? p.packagings
        : [
            { label: 'Kilogramme', unit_type: 'kg', weight_kg: 1, sale_price: p.sale_price_kg, purchase_price: p.purchase_price_kg },
            { label: `${p.default_packaging} ${p.kg_per_carton} kg`, unit_type: p.default_packaging, weight_kg: p.kg_per_carton, sale_price: p.sale_price_carton, purchase_price: p.purchase_price_kg * p.kg_per_carton },
          ]
    );
    setShowModal(true);
  }

  async function openHistory(p: Product) {
    setHistoryProduct(p);
    setHistoryLoading(true);
    try {
      const res = await apiFetch<{ movements: StockMovement[] }>(`/stocks/movements?productId=${p.id}`);
      setProductMovements(res.movements);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      const payload = {
        ...form,
        category_id: form.category_id ? Number(form.category_id) : null,
        kg_per_carton: Number(form.kg_per_carton) || 20,
        purchase_price_kg: Number(form.purchase_price_kg) || 0,
        sale_price_kg: Number(form.sale_price_kg) || 0,
        sale_price_carton: Number(form.sale_price_carton) || 0,
        stock_kg: Number(form.stock_kg) || 0,
        alert_threshold_kg: Number(form.alert_threshold_kg) || 40,
        packagings,
      };
      if (editingId) {
        await apiFetch(`/products/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
        toast.success('Produit mis à jour.');
      } else {
        await apiFetch('/products', { method: 'POST', body: JSON.stringify(payload) });
        toast.success('Nouveau produit ajouté au catalogue.');
      }
      setShowModal(false);
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      await apiFetch('/categories', { method: 'POST', body: JSON.stringify({ name: newCatName }) });
      setNewCatName('');
      toast.success('Catégorie ajoutée.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur ajout catégorie.');
    }
  }

  async function handleAddUnit(e: React.FormEvent) {
    e.preventDefault();
    if (!newUnitName.trim() || !newUnitSymbol.trim()) return;
    try {
      await apiFetch('/units', {
        method: 'POST',
        body: JSON.stringify({
          name: newUnitName,
          symbol: newUnitSymbol,
          conversionToKg: newUnitKg ? Number(newUnitKg) : null,
        }),
      });
      setNewUnitName('');
      setNewUnitSymbol('');
      setNewUnitKg('');
      toast.success('Unité de mesure ajoutée.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur ajout unité.');
    }
  }

  const filtered = products.filter((p) => {
    const matchesStatus = statusFilter === 'all' || p.status === statusFilter;
    const matchesCat = catFilter === 'all' || String(p.category_id) === catFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.variety.toLowerCase().includes(q);
    return matchesStatus && matchesCat && matchesSearch;
  });

  const inputCls =
    'w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">Catalogue dynamique</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Créez librement vos produits, conditionnements multiples et consultez la fiche historique individuelle
          </p>
        </div>
        {canManage && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowMetaModal(true)}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer"
            >
              <Layers className="w-4 h-4" />
              <span>Catégories & Unités</span>
            </button>
            <button
              type="button"
              onClick={openNewProduct}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Nouveau produit</span>
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom, référence ou calibre..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
        >
          <option value="all">Toutes catégories</option>
          {categories.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(['active', 'archived', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                statusFilter === st
                  ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {st === 'active' ? 'Actifs' : st === 'archived' ? 'Archivés' : 'Tous'}
            </button>
          ))}
        </div>
      </div>

      {/* Product Grid */}
      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-64 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <p className="text-sm text-slate-600 dark:text-slate-400">Aucun produit ne correspond à votre recherche.</p>
          {canManage && (
            <button
              type="button"
              onClick={openNewProduct}
              className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-sky-600 rounded-lg hover:bg-sky-700 cursor-pointer"
            >
              Créer un produit
            </button>
          )}
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((p) => {
            const isOut = p.stock_kg <= 0;
            const isLow = !isOut && p.stock_kg <= p.alert_threshold_kg;
            const cartonsApprox = p.kg_per_carton > 0 ? (p.stock_kg / p.kg_per_carton).toFixed(1) : '0';
            return (
              <div
                key={p.id}
                className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <div className="h-36 bg-slate-100 dark:bg-slate-900 relative overflow-hidden border-b border-slate-100 dark:border-slate-800">
                    {p.image_url ? (
                      <img
                        src={p.image_url}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-sky-50 dark:from-[#0B172A] dark:to-[#11223B] text-slate-400">
                        <Fish className="w-8 h-8 mb-1 text-sky-700/40 dark:text-sky-400/50" />
                        <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{p.sku}</span>
                      </div>
                    )}
                  </div>
                  <div className="p-5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {p.sku} · {p.category_name || 'Sans catégorie'}
                        </p>
                        <h3 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white mt-0.5">
                          {p.name}
                        </h3>
                      </div>
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          p.status === 'archived'
                            ? 'text-slate-400'
                            : isOut
                            ? 'text-red-700 dark:text-red-400'
                            : isLow
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {p.status === 'archived'
                          ? 'Archivé'
                          : isOut
                          ? 'Rupture'
                          : isLow
                          ? 'Seuil bas'
                          : 'En stock'}
                      </span>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">Stock disponible</span>
                        <span className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                          {formatKg(p.stock_kg)}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 block tabular-nums">≈ {cartonsApprox} cartons</span>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-500 dark:text-slate-400 block">Tarifs vente</span>
                        <span className="font-mono text-sm font-bold text-sky-700 dark:text-sky-400 tabular-nums">
                          {formatMoney(p.sale_price_kg, currency)}/kg
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 block tabular-nums">
                          {formatMoney(p.sale_price_carton, currency)} / {p.kg_per_carton}kg
                        </span>
                      </div>
                    </div>

                    {p.packagings.length > 0 && (
                      <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">
                        Unités : {p.packagings.map((pk) => pk.label).join(' · ')}
                      </p>
                    )}
                  </div>
                </div>

                <div className="px-5 py-3 bg-slate-50 dark:bg-[#11223B] border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => openHistory(p)}
                    className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>Fiche mouvements</span>
                  </button>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => openEditProduct(p)}
                      className="text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Modifier</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Product Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                {editingId ? 'Modifier le produit' : 'Ajouter un nouveau produit'}
              </h2>
              <button type="button" onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="mt-5 space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nom du produit *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Ex : Chinchard 18+, Dorade rose..."
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Référence (SKU)</label>
                  <input
                    type="text"
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    placeholder="Ex : CCH-18"
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Catégorie</label>
                  <select
                    value={form.category_id}
                    onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">Aucune</option>
                    {categories.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Variété / Calibre</label>
                  <input
                    type="text"
                    value={form.variety}
                    onChange={(e) => setForm({ ...form, variety: e.target.value })}
                    placeholder="Ex : Calibre 16+"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Statut</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as 'active' | 'archived' })}
                    className={inputCls}
                  >
                    <option value="active">Actif</option>
                    <option value="archived">Archivé</option>
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Kg par carton</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={form.kg_per_carton}
                    onChange={(e) => setForm({ ...form, kg_per_carton: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Prix achat / kg</label>
                  <input
                    type="number"
                    min="0"
                    value={form.purchase_price_kg}
                    onChange={(e) => setForm({ ...form, purchase_price_kg: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Prix vente / kg</label>
                  <input
                    type="number"
                    min="0"
                    value={form.sale_price_kg}
                    onChange={(e) => setForm({ ...form, sale_price_kg: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Prix vente / ctn</label>
                  <input
                    type="number"
                    min="0"
                    value={form.sale_price_carton}
                    onChange={(e) => setForm({ ...form, sale_price_carton: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                {!editingId ? (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Stock initial (kg)</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={form.stock_kg}
                      onChange={(e) => setForm({ ...form, stock_kg: e.target.value })}
                      className={`${inputCls} font-mono`}
                    />
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Doit être supérieur à 0 kg pour pouvoir vendre ce produit immédiatement en caisse.
                    </p>
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Stock actuel en base</label>
                    <div className="px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-[#0B172A] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-lg">
                      {form.stock_kg} kg
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Pour modifier ce stock, utilisez l’onglet <strong>Stocks &amp; Inventaires</strong>.
                    </p>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Seuil d’alerte (kg)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={form.alert_threshold_kg}
                    onChange={(e) => setForm({ ...form, alert_threshold_kg: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>

              {/* Live margin preview */}
              {(() => {
                const purchase = Number(form.purchase_price_kg) || 0;
                const sale = Number(form.sale_price_kg) || 0;
                const margin = sale - purchase;
                const pct = sale > 0 ? Math.round((margin / sale) * 100) : 0;
                return (
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0B172A] border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600 dark:text-slate-300 font-medium">
                      Marge brute unitaire estimée (au kg) :
                    </span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        margin >= 0 ? 'text-teal-700 dark:text-teal-400' : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {margin >= 0 ? '+' : ''}
                      {formatMoney(margin, currency)} / kg ({pct}%)
                    </span>
                  </div>
                );
              })()}

              {/* Preset Fish Image Gallery + URL */}
              <div className="pt-2 space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <ImageIcon className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span>Visuel produit (galerie FrigoGest ou URL personnalisée)</span>
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, image_url: '' })}
                    className={`h-12 rounded-lg border text-[11px] font-medium cursor-pointer flex items-center justify-center ${
                      !form.image_url
                        ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Aucun
                  </button>
                  {PRESET_PRODUCT_IMAGES.map((img) => {
                    const selected = form.image_url === img.url;
                    return (
                      <button
                        key={img.url}
                        type="button"
                        onClick={() => setForm({ ...form, image_url: img.url })}
                        title={img.label}
                        className={`relative h-12 rounded-lg overflow-hidden border-2 cursor-pointer transition-all ${
                          selected
                            ? 'border-teal-500 ring-2 ring-teal-500/30'
                            : 'border-slate-200 dark:border-slate-700 opacity-80 hover:opacity-100'
                        }`}
                      >
                        <img src={img.url} alt={img.label} className="w-full h-full object-cover" />
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={form.image_url}
                  onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                  placeholder="Ou collez une URL d’image (/src/assets/... ou https://...)"
                  className={`${inputCls} text-xs`}
                />
              </div>

              {/* Dynamic Multi-Packagings */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Conditionnements de vente autorisés (kg, carton, paquet, sachet...)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setPackagings([
                        ...packagings,
                        { label: 'Sachet 1 kg', unit_type: 'Sachet', weight_kg: 1, sale_price: Number(form.sale_price_kg) || 0, purchase_price: 0 },
                      ])
                    }
                    className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:text-sky-800 cursor-pointer"
                  >
                    + Ajouter conditionnement
                  </button>
                </div>
                <div className="space-y-2">
                  {packagings.map((pk, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={pk.label}
                        onChange={(e) => {
                          const next = [...packagings];
                          next[idx] = { ...pk, label: e.target.value };
                          setPackagings(next);
                        }}
                        placeholder="Libellé"
                        className="col-span-4 px-2.5 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                      />
                      <input
                        type="text"
                        value={pk.unit_type}
                        onChange={(e) => {
                          const next = [...packagings];
                          next[idx] = { ...pk, unit_type: e.target.value };
                          setPackagings(next);
                        }}
                        placeholder="Unité"
                        className="col-span-3 px-2.5 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                      />
                      <input
                        type="number"
                        step="0.1"
                        value={pk.weight_kg}
                        onChange={(e) => {
                          const next = [...packagings];
                          next[idx] = { ...pk, weight_kg: Number(e.target.value) || 1 };
                          setPackagings(next);
                        }}
                        placeholder="Kg"
                        className="col-span-2 px-2.5 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                      />
                      <input
                        type="number"
                        value={pk.sale_price}
                        onChange={(e) => {
                          const next = [...packagings];
                          next[idx] = { ...pk, sale_price: Number(e.target.value) || 0 };
                          setPackagings(next);
                        }}
                        placeholder="Prix vente"
                        className="col-span-2 px-2.5 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setPackagings(packagings.filter((_, i) => i !== idx))}
                        className="col-span-1 text-slate-400 hover:text-red-600 flex justify-center cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {formError && (
                <p className="text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg px-3 py-2">
                  {formError}
                </p>
              )}

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-semibold text-white bg-[#0B1F3A] dark:bg-sky-600 rounded-lg hover:bg-[#132d52] dark:hover:bg-sky-500 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Categories & Units Modal */}
      {showMetaModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-xl w-full p-6 space-y-6 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">Catégories & Unités personnalisées</h2>
              <button type="button" onClick={() => setShowMetaModal(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">Catégories de produits</h3>
              <form onSubmit={handleAddCategory} className="flex gap-2 mb-3">
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="Nouvelle catégorie (ex : Crustacés)"
                  className={`flex-1 ${inputCls}`}
                />
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 rounded-lg cursor-pointer">
                  Ajouter
                </button>
              </form>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {categories.map((c) => (
                  <div key={c.id} className="px-3.5 py-2 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
                    <span>{c.name}</span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">Unités de mesure & conversions</h3>
              <form onSubmit={handleAddUnit} className="grid grid-cols-12 gap-2 mb-3">
                <input
                  type="text"
                  value={newUnitName}
                  onChange={(e) => setNewUnitName(e.target.value)}
                  placeholder="Nom (ex : Bassine)"
                  className={`col-span-5 ${inputCls}`}
                />
                <input
                  type="text"
                  value={newUnitSymbol}
                  onChange={(e) => setNewUnitSymbol(e.target.value)}
                  placeholder="Symbole"
                  className={`col-span-3 ${inputCls}`}
                />
                <input
                  type="number"
                  step="0.1"
                  value={newUnitKg}
                  onChange={(e) => setNewUnitKg(e.target.value)}
                  placeholder="Kg"
                  className={`col-span-2 ${inputCls} font-mono`}
                />
                <button type="submit" className="col-span-2 px-3 py-2 text-xs font-semibold text-white bg-sky-600 rounded-lg cursor-pointer">
                  +
                </button>
              </form>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {units.map((u) => (
                  <div key={u.id} className="px-3.5 py-2 flex items-center justify-between text-sm text-slate-800 dark:text-slate-200">
                    <span>
                      {u.name} <span className="font-mono text-xs text-slate-500 dark:text-slate-400">({u.symbol})</span>
                    </span>
                    <span className="font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                      {u.conversion_to_kg ? `${u.conversion_to_kg} kg` : 'Variable'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Individual Product History Modal */}
      {historyProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-5xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                  Fiche de suivi : {historyProduct.name} ({historyProduct.sku})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  Stock théorique actuel : {formatKg(historyProduct.stock_kg)} · Valeur :{' '}
                  {formatMoney(historyProduct.stock_kg * historyProduct.purchase_price_kg, currency)}
                </p>
              </div>
              <button type="button" onClick={() => setHistoryProduct(null)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="overflow-auto flex-1">
              {historyLoading ? (
                <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Chargement de l’historique...</p>
              ) : productMovements.length === 0 ? (
                <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Aucun mouvement enregistré pour ce produit.</p>
              ) : (
                <>
                  <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                    {productMovements.map((m) => (
                      <div key={m.id} className="p-4 space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-slate-500 dark:text-slate-400">{formatDateFr(m.movement_date)}</span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              m.signed_kg >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {m.signed_kg >= 0 ? `+${m.signed_kg}` : m.signed_kg} kg
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {MOVEMENT_LABELS[m.movement_type] ?? m.movement_type} · {m.quantity_input} {m.unit_label}
                          </span>
                          <span className="font-mono font-semibold text-[#0B1F3A] dark:text-teal-300 tabular-nums">
                            Après : {formatKg(m.stock_after_kg)}
                          </span>
                        </div>
                        <p className="text-slate-500 dark:text-slate-400">{m.motif} · {m.user_name}</p>
                      </div>
                    ))}
                  </div>
                  <div className="hidden md:block">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="text-left px-4 py-3 font-medium">Date</th>
                          <th className="text-left px-3 py-3 font-medium">Type</th>
                          <th className="text-right px-3 py-3 font-medium">Qté saisie</th>
                          <th className="text-right px-3 py-3 font-medium">Variation kg</th>
                          <th className="text-right px-3 py-3 font-medium">Prix entrée</th>
                          <th className="text-right px-3 py-3 font-medium">Prix sortie</th>
                          <th className="text-right px-3 py-3 font-medium">Stock après</th>
                          <th className="text-right px-3 py-3 font-medium">Physique / Écart</th>
                          <th className="text-left px-4 py-3 font-medium">Motif / Opérateur</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {productMovements.map((m) => (
                          <tr key={m.id}>
                            <td className="px-4 py-2.5 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                              {formatDateFr(m.movement_date)}
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap text-slate-800 dark:text-slate-200">
                              {MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {m.quantity_input} {m.unit_label}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${
                                m.signed_kg >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                              }`}
                            >
                              {m.signed_kg >= 0 ? `+${m.signed_kg}` : m.signed_kg} kg
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {formatMoney(m.unit_cost_kg, currency)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {formatMoney(m.unit_price_kg, currency)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                              {formatKg(m.stock_after_kg)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {m.physical_stock_kg !== null ? `${formatKg(m.physical_stock_kg)} (${m.variance_kg && m.variance_kg > 0 ? '+' : ''}${m.variance_kg} kg)` : '—'}
                            </td>
                            <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{m.motif} · {m.user_name}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

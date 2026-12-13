import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Filter, Upload } from 'lucide-react';
import { MOVEMENT_LABELS, apiFetch, downloadAuthorizedFile, formatDateFr, formatKg, formatMoney } from '../api/client.ts';
import type { Category, Product, StockMovement } from '../types.ts';
import { useToast } from './Toast.tsx';

interface ReportsExcelModuleProps {
  currency: string;
  canManageExcel: boolean;
}

interface ParsedSheet {
  sheetName: string;
  suggestedType: string;
  headers: string[];
  totalRows: number;
  previewRows: Record<string, string | number>[];
}

interface ParseResponse {
  fileName: string;
  sheetCount: number;
  continuityInfo: {
    existingMinDate: string | null;
    existingMaxDate: string | null;
    existingMovementsCount: number;
    existingProductsCount: number;
  };
  sheets: ParsedSheet[];
}

export function ReportsExcelModule({ currency, canManageExcel }: ReportsExcelModuleProps) {
  const toast = useToast();
  const [tab, setTab] = useState<'reports' | 'excel'>('reports');
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  const [filters, setFilters] = useState({
    startDate: '',
    endDate: '',
    productId: '',
    categoryId: '',
    movementType: 'all',
  });
  const [reportData, setReportData] = useState<{
    summary: {
      revenue: number;
      collected: number;
      salesCount: number;
      cogs: number;
      grossMargin: number;
      totalExpenses: number;
      netProfit: number;
      cashVariance: number;
    };
    expenseBreakdown: { category_name: string; total: number }[];
    movements: StockMovement[];
  } | null>(null);

  const [parsed, setParsed] = useState<ParseResponse | null>(null);
  const [selectedSheetIdx, setSelectedSheetIdx] = useState(0);
  const [importTarget, setImportTarget] = useState<'movements' | 'expenses'>('movements');
  const [mapping, setMapping] = useState<Record<string, string>>({
    date: '',
    product: '',
    qtyIn: '',
    qtyOut: '',
    unitCost: '',
    unitPrice: '',
    physicalStock: '',
    category: '',
    label: '',
    amount: '',
  });
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importResult, setImportResult] = useState<{ imported: number; skipped: number; warnings: string[] } | null>(null);
  const [excelError, setExcelError] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadMetaAndReport() {
    try {
      const [pRes, cRes] = await Promise.all([
        apiFetch<{ products: Product[] }>('/products'),
        apiFetch<{ categories: Category[] }>('/categories'),
      ]);
      setProducts(pRes.products);
      setCategories(cRes.categories);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur chargement catalogue.');
    }
    await runReport();
  }

  async function runReport(notify = false) {
    const qs = new URLSearchParams();
    if (filters.startDate) qs.set('startDate', filters.startDate);
    if (filters.endDate) qs.set('endDate', filters.endDate);
    if (filters.productId) qs.set('productId', filters.productId);
    if (filters.categoryId) qs.set('categoryId', filters.categoryId);
    if (filters.movementType !== 'all') qs.set('movementType', filters.movementType);
    try {
      const res = await apiFetch<typeof reportData>(`/reports?${qs.toString()}`);
      setReportData(res);
      if (notify) toast.info('Rapport actualisé selon vos filtres.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur chargement du rapport.');
    }
  }

  useEffect(() => {
    loadMetaAndReport();
  }, []);

  function autoSuggestMapping(sheet: ParsedSheet) {
    const findHeader = (candidates: string[], exclude: string[] = []) =>
      sheet.headers.find((h) => {
        const low = h.toLowerCase();
        return candidates.some((c) => low.includes(c)) && !exclude.some((ex) => low.includes(ex));
      }) || '';
    setMapping({
      date: findHeader(['date']),
      product: findHeader(['désignation', 'designation', 'produit', 'article', 'poisson']),
      qtyIn: findHeader(['entrée', 'entree', 'qté e', 'qte e', 'appro']),
      qtyOut: findHeader(['sortie', 'vente', 'qté s', 'qte s']),
      unitCost: findHeader(["prix d'entrée", 'prix achat', 'cout', 'coût', 'pu achat', 'achat / kg']),
      unitPrice: findHeader(['prix de sortie', 'prix vente', 'pu vente', 'vente / kg']),
      physicalStock:
        findHeader(['stock restant', 'stock physique', 'stock actuel', 'stock initial', 'physique', 'stock (kg)', 'en stock']) ||
        findHeader(['stock'], ['valeur', 'seuil', 'alerte']),
      category: findHeader(['catégorie', 'categorie', 'type']),
      label: findHeader(['libellé', 'libelle', 'motif', 'désignation', 'traitement']),
      amount: findHeader(['montant', 'somme', 'dépense', 'depense']),
    });
    setImportTarget(sheet.suggestedType === 'expenses_variances' ? 'expenses' : 'movements');
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.xls') && !lowerName.endsWith('.xlsx')) {
      const msg = 'Format .xls (Excel 97-2003) non pris en charge : ouvrez votre fichier dans Excel puis faites « Enregistrer sous → Classeur Excel (.xlsx) ».';
      setExcelError(msg);
      toast.error(msg);
      return;
    }

    if (file.size > 3.2 * 1024 * 1024) {
      const msg = 'Fichier trop volumineux (max 3,2 Mo). Divisez votre classeur ou supprimez les feuilles/images inutiles.';
      setExcelError(msg);
      toast.error(msg);
      return;
    }

    setExcelError('');
    setImportResult(null);
    setBusy(true);
    try {
      const reader = new FileReader();
      reader.onerror = () => {
        setBusy(false);
        setExcelError('Impossible de lire ce fichier local.');
        toast.error('Impossible de lire ce fichier local.');
      };
      reader.onload = async () => {
        try {
          const base64 = String(reader.result || '');
          const res = await apiFetch<ParseResponse>('/excel/parse', {
            method: 'POST',
            body: JSON.stringify({ fileName: file.name, fileBase64: base64 }),
          });
          setParsed(res);
          setSelectedSheetIdx(0);
          if (res.sheets[0]) autoSuggestMapping(res.sheets[0]);
          toast.success(`Classeur « ${res.fileName} » analysé (${res.sheetCount} feuille(s)).`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Erreur analyse Excel.';
          setExcelError(msg);
          toast.error(msg);
        } finally {
          setBusy(false);
        }
      };
      reader.readAsDataURL(file);
    } catch {
      setBusy(false);
    }
  }

  async function handleCommitImport() {
    if (!parsed) return;
    const sheet = parsed.sheets[selectedSheetIdx];
    if (!sheet) return;
    setBusy(true);
    setExcelError('');
    try {
      const res = await apiFetch<{ imported: number; skipped: number; warnings: string[] }>('/excel/import', {
        method: 'POST',
        body: JSON.stringify({
          sheetName: sheet.sheetName,
          importTarget,
          mapping,
          rows: sheet.previewRows,
          skipDuplicates,
        }),
      });
      setImportResult(res);
      toast.success(`Import terminé : ${res.imported} ligne(s) intégrée(s).`);
      await loadMetaAndReport();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur importation.';
      setExcelError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  const activeSheet = parsed?.sheets[selectedSheetIdx];
  const smallSelectCls =
    'w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">Rapports & Import / Export Excel</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Analyses filtrées par période, produit ou catégorie et reprise contrôlée de vos classeurs Excel (.xlsx)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canManageExcel && (
            <button
              type="button"
              onClick={async () => {
                try {
                  await downloadAuthorizedFile('/excel/export', `FrigoGest_Export_${new Date().toISOString().slice(0, 10)}.xlsx`);
                  toast.success('Export Excel (.xlsx) téléchargé.');
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Erreur export Excel.');
                }
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#0D9488] hover:bg-[#0F766E] rounded-lg inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Exporter en Excel (.xlsx)</span>
            </button>
          )}
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('reports')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                tab === 'reports' ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Rapports filtrés
            </button>
            <button
              type="button"
              onClick={() => setTab('excel')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                tab === 'excel' ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Importer un classeur Excel
            </button>
          </div>
        </div>
      </div>

      {tab === 'reports' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid sm:grid-cols-6 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Du</label>
              <input type="date" value={filters.startDate} onChange={(e) => setFilters({ ...filters, startDate: e.target.value })} className={`${smallSelectCls} font-mono`} />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Au</label>
              <input type="date" value={filters.endDate} onChange={(e) => setFilters({ ...filters, endDate: e.target.value })} className={`${smallSelectCls} font-mono`} />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Produit</label>
              <select value={filters.productId} onChange={(e) => setFilters({ ...filters, productId: e.target.value })} className={smallSelectCls}>
                <option value="">Tous</option>
                {products.map((p) => <option key={p.id} value={String(p.id)}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Catégorie</label>
              <select value={filters.categoryId} onChange={(e) => setFilters({ ...filters, categoryId: e.target.value })} className={smallSelectCls}>
                <option value="">Toutes</option>
                {categories.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Mouvement</label>
              <select value={filters.movementType} onChange={(e) => setFilters({ ...filters, movementType: e.target.value })} className={smallSelectCls}>
                <option value="all">Tous</option>
                {Object.entries(MOVEMENT_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <button type="button" onClick={() => runReport(true)} className="px-4 py-2 text-xs font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors">
              <Filter className="w-3.5 h-3.5" />
              <span>Appliquer</span>
            </button>
          </div>

          {reportData && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Chiffre d’affaires</span>
                  <span className="mt-1 font-mono text-lg font-bold text-[#0B1F3A] dark:text-white tabular-nums">{formatMoney(reportData.summary.revenue, currency)}</span>
                </div>
                <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Recettes encaissées</span>
                  <span className="mt-1 font-mono text-lg font-bold text-teal-700 dark:text-teal-400 tabular-nums">{formatMoney(reportData.summary.collected, currency)}</span>
                </div>
                <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Marge commerciale</span>
                  <span className="mt-1 font-mono text-lg font-bold text-sky-700 dark:text-sky-400 tabular-nums">{formatMoney(reportData.summary.grossMargin, currency)}</span>
                </div>
                <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Dépenses période</span>
                  <span className="mt-1 font-mono text-lg font-bold text-amber-700 dark:text-amber-400 tabular-nums">{formatMoney(reportData.summary.totalExpenses, currency)}</span>
                </div>
                <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">Bénéfice net estimé</span>
                  <span className={`mt-1 font-mono text-lg font-bold tabular-nums ${reportData.summary.netProfit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                    {formatMoney(reportData.summary.netProfit, currency)}
                  </span>
                </div>
              </div>

              <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                  Détail des mouvements filtrés ({reportData.movements.length})
                </div>

                {/* Mobile cards */}
                <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
                  {reportData.movements.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      Aucun mouvement trouvé pour ces critères.
                    </div>
                  ) : (
                    reportData.movements.map((m) => (
                      <div key={m.id} className="p-4 space-y-1.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-white">{m.product_name}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                              {formatDateFr(m.movement_date)} · {MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}
                            </div>
                          </div>
                          <span className={`font-mono font-bold tabular-nums ${m.signed_kg >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                            {m.signed_kg >= 0 ? `+${m.signed_kg}` : m.signed_kg} kg
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                          <span className="truncate max-w-[65%]">{m.motif || '—'}</span>
                          <span className="font-mono tabular-nums">Après : {formatKg(m.stock_after_kg)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Desktop table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="text-left px-5 py-3 font-medium">Date</th>
                        <th className="text-left px-3 py-3 font-medium">Produit</th>
                        <th className="text-left px-3 py-3 font-medium">Type</th>
                        <th className="text-right px-3 py-3 font-medium">Variation</th>
                        <th className="text-right px-3 py-3 font-medium">Stock après</th>
                        <th className="text-left px-3 py-3 font-medium">Motif</th>
                        <th className="text-left px-5 py-3 font-medium">Utilisateur</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {reportData.movements.map((m) => (
                        <tr key={m.id}>
                          <td className="px-5 py-2.5 font-mono tabular-nums text-slate-700 dark:text-slate-300">{formatDateFr(m.movement_date)}</td>
                          <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-white">{m.product_name}</td>
                          <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">{MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}</td>
                          <td className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${m.signed_kg >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
                            {m.signed_kg >= 0 ? `+${m.signed_kg}` : m.signed_kg} kg
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{formatKg(m.stock_after_kg)}</td>
                          <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">{m.motif}</td>
                          <td className="px-5 py-2.5 text-slate-500 dark:text-slate-400">{m.user_name}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'excel' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-teal-600 dark:text-teal-400" />
                  <span>Assistant d’importation de classeurs Excel (.xlsx)</span>
                </h2>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                  Importez librement vos classeurs mensuels de stocks, commandes ou dépenses (.xlsx). FrigoGest vérifie la continuité des dates, repère les doublons et vous laisse mapper chaque colonne avant validation.
                </p>
              </div>
              {canManageExcel ? (
                <label className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0B1F3A] dark:bg-sky-600 rounded-lg hover:bg-[#132d52] dark:hover:bg-sky-500 inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>{busy ? 'Analyse en cours...' : 'Choisir un fichier .xlsx'}</span>
                  <input type="file" accept=".xlsx" onChange={handleFileUpload} className="hidden" />
                </label>
              ) : (
                <div className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
                  Permission « Import / Export Excel » requise (rôle Administrateur ou Gestionnaire).
                </div>
              )}
            </div>

            {excelError && (
              <div className="mt-4 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg p-3 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{excelError}</span>
              </div>
            )}

            {parsed && (
              <div className="mt-6 space-y-5">
                <div className="p-4 bg-sky-50/70 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800 rounded-lg text-xs text-slate-700 dark:text-slate-300 space-y-1">
                  <div className="font-semibold text-[#0B1F3A] dark:text-white">
                    Fichier analysé : {parsed.fileName} ({parsed.sheetCount} feuille(s))
                  </div>
                  <div>
                    Continuité base actuelle : {parsed.continuityInfo.existingMovementsCount} mouvements enregistrés
                    {parsed.continuityInfo.existingMinDate
                      ? ` du ${formatDateFr(parsed.continuityInfo.existingMinDate)} au ${formatDateFr(parsed.continuityInfo.existingMaxDate || '')}`
                      : ' (base vierge)'}.
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {parsed.sheets.map((s, idx) => (
                    <button
                      key={s.sheetName}
                      type="button"
                      onClick={() => {
                        setSelectedSheetIdx(idx);
                        autoSuggestMapping(s);
                        setImportResult(null);
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                        selectedSheetIdx === idx
                          ? 'border-sky-600 dark:border-sky-400 bg-sky-50 dark:bg-sky-900/30 text-[#0B1F3A] dark:text-white'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#11223B] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {s.sheetName} ({s.totalRows})
                    </button>
                  ))}
                </div>

                {activeSheet && (
                  <div className="space-y-4">
                    <div className="grid sm:grid-cols-4 gap-3 bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700 rounded-lg p-4">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Destination</label>
                        <select value={importTarget} onChange={(e) => setImportTarget(e.target.value as 'movements' | 'expenses')} className={smallSelectCls}>
                          <option value="movements">Produits & Mouvements de stock</option>
                          <option value="expenses">Dépenses & Traitements</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Colonne Date</label>
                        <select value={mapping.date} onChange={(e) => setMapping({ ...mapping, date: e.target.value })} className={smallSelectCls}>
                          <option value="">(Date du jour)</option>
                          {activeSheet.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                        </select>
                      </div>

                      {importTarget === 'movements' ? (
                        <>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Colonne Produit</label>
                            <select value={mapping.product} onChange={(e) => setMapping({ ...mapping, product: e.target.value })} className={smallSelectCls}>
                              <option value="">(Nom de feuille : {activeSheet.sheetName})</option>
                              {activeSheet.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Quantité entrée (kg)</label>
                            <select value={mapping.qtyIn} onChange={(e) => setMapping({ ...mapping, qtyIn: e.target.value })} className={smallSelectCls}>
                              <option value="">Aucune</option>
                              {activeSheet.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Quantité sortie (kg)</label>
                            <select value={mapping.qtyOut} onChange={(e) => setMapping({ ...mapping, qtyOut: e.target.value })} className={smallSelectCls}>
                              <option value="">Aucune</option>
                              {activeSheet.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Prix d’entrée</label>
                            <select value={mapping.unitCost} onChange={(e) => setMapping({ ...mapping, unitCost: e.target.value })} className={smallSelectCls}>
                              <option value="">Aucun</option>
                              {activeSheet.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Prix de sortie</label>
                            <select value={mapping.unitPrice} onChange={(e) => setMapping({ ...mapping, unitPrice: e.target.value })} className={smallSelectCls}>
                              <option value="">Aucun</option>
                              {activeSheet.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Stock actuel / physique (kg)</label>
                            <select value={mapping.physicalStock} onChange={(e) => setMapping({ ...mapping, physicalStock: e.target.value })} className={smallSelectCls}>
                              <option value="">Aucun</option>
                              {activeSheet.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                            </select>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Colonne Catégorie</label>
                            <select value={mapping.category} onChange={(e) => setMapping({ ...mapping, category: e.target.value })} className={smallSelectCls}>
                              <option value="">Autres dépenses</option>
                              {activeSheet.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Colonne Libellé</label>
                            <select value={mapping.label} onChange={(e) => setMapping({ ...mapping, label: e.target.value })} className={smallSelectCls}>
                              <option value="">Aucun</option>
                              {activeSheet.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">Colonne Montant</label>
                            <select value={mapping.amount} onChange={(e) => setMapping({ ...mapping, amount: e.target.value })} className={smallSelectCls}>
                              <option value="">Aucun</option>
                              {activeSheet.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                            </select>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto max-h-64">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                          <tr>
                            <th className="px-3 py-2 text-left font-mono">#</th>
                            {activeSheet.headers.map((h) => (
                              <th key={h} className="px-3 py-2 text-left font-medium whitespace-nowrap">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {activeSheet.previewRows.slice(0, 20).map((r, i) => (
                            <tr key={i}>
                              <td className="px-3 py-1.5 font-mono text-slate-400">{r._rowNumber}</td>
                              {activeSheet.headers.map((h) => (
                                <td key={h} className="px-3 py-1.5 whitespace-nowrap font-mono text-slate-800 dark:text-slate-200">{String(r[h] ?? '')}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input type="checkbox" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} />
                        <span>Ignorer automatiquement les doublons déjà enregistrés (sans écraser l’existant)</span>
                      </label>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleCommitImport}
                        className="px-5 py-2.5 text-xs font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg cursor-pointer transition-colors disabled:opacity-60"
                      >
                        Valider et importer cette feuille ({activeSheet.previewRows.length} lignes)
                      </button>
                    </div>

                    {importResult && (
                      <div className="p-4 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-lg text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                        <div className="font-semibold flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Import terminé : {importResult.imported} ligne(s) intégrée(s), {importResult.skipped} ignorée(s).</span>
                        </div>
                        {importResult.warnings.length > 0 && (
                          <ul className="list-disc pl-5 text-amber-800 dark:text-amber-300 pt-1">
                            {importResult.warnings.slice(0, 6).map((w, i) => <li key={i}>{w}</li>)}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiFetch, formatDateFr, formatMoney } from '../api/client.ts';
import { SYNC_COMPLETED_EVENT } from '../lib/offlineSync.ts';
import type { CashVariance, Expense, ExpenseCategory } from '../types.ts';
import { useToast } from './Toast.tsx';

interface FinanceModuleProps {
  currency: string;
  canManageVariances: boolean;
  canManageExpenses: boolean;
}

export function FinanceModule({ currency, canManageVariances, canManageExpenses }: FinanceModuleProps) {
  const toast = useToast();
  const [tab, setTab] = useState<'variances' | 'expenses'>('variances');

  const [variances, setVariances] = useState<CashVariance[]>([]);
  const [dailyExpected, setDailyExpected] = useState<{ date: string; collected_sales: number; total_sales: number }[]>([]);
  const [varForm, setVarForm] = useState({
    varianceDate: new Date().toISOString().slice(0, 10),
    expectedRevenue: '',
    collectedAmount: '',
    motif: '',
  });
  const [varError, setVarError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expCategories, setExpCategories] = useState<ExpenseCategory[]>([]);
  const [expCatFilter, setExpCatFilter] = useState('all');
  const [expForm, setExpForm] = useState({
    expenseDate: new Date().toISOString().slice(0, 10),
    categoryId: '',
    label: '',
    amount: '',
    comment: '',
  });
  const [newCatName, setNewCatName] = useState('');
  const [expError, setExpError] = useState('');

  async function loadAll() {
    const [vRes, eRes, ecRes] = await Promise.allSettled([
      apiFetch<{ variances: CashVariance[]; dailyExpected: { date: string; collected_sales: number; total_sales: number }[] }>('/variances'),
      apiFetch<{ expenses: Expense[] }>('/expenses'),
      apiFetch<{ categories: ExpenseCategory[] }>('/expense-categories'),
    ]);
    if (vRes.status === 'fulfilled') {
      setVariances(vRes.value.variances);
      setDailyExpected(vRes.value.dailyExpected);
    }
    if (eRes.status === 'fulfilled') {
      setExpenses(eRes.value.expenses);
    }
    if (ecRes.status === 'fulfilled') {
      setExpCategories(ecRes.value.categories);
      if (ecRes.value.categories.length > 0 && !expForm.categoryId) {
        setExpForm((f) => ({ ...f, categoryId: String(ecRes.value.categories[0].id) }));
      }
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

  const matchedExpectedDay = dailyExpected.find((d) => d.date === varForm.varianceDate);

  async function handleCreateVariance(e: React.FormEvent) {
    e.preventDefault();
    setVarError('');
    try {
      const res = await apiFetch<{ queuedOffline?: boolean }>('/variances', {
        method: 'POST',
        body: JSON.stringify({
          varianceDate: varForm.varianceDate,
          expectedRevenue: varForm.expectedRevenue !== '' ? Number(varForm.expectedRevenue) : undefined,
          collectedAmount: Number(varForm.collectedAmount),
          motif: varForm.motif,
        }),
      });
      setVarForm((f) => ({ ...f, expectedRevenue: '', collectedAmount: '', motif: '' }));
      toast.success(
        res.queuedOffline
          ? 'Contrôle de caisse sauvegardé hors ligne.'
          : 'Contrôle de caisse enregistré.'
      );
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur enregistrement écart.';
      setVarError(msg);
      toast.error(msg);
    }
  }

  async function handleResolveVariance(id: number, status: 'resolved' | 'justified') {
    try {
      await apiFetch(`/variances/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          resolutionStatus: status,
          correctionNotes: status === 'resolved' ? 'Régularisé en caisse' : 'Justifié par le responsable',
        }),
      });
      toast.success('Écart marqué comme justifié.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action impossible.');
    }
  }

  async function handleCreateExpense(e: React.FormEvent) {
    e.preventDefault();
    setExpError('');
    try {
      const res = await apiFetch<{ queuedOffline?: boolean }>('/expenses', {
        method: 'POST',
        body: JSON.stringify({
          expenseDate: expForm.expenseDate,
          categoryId: Number(expForm.categoryId),
          label: expForm.label,
          amount: Number(expForm.amount),
          comment: expForm.comment,
        }),
      });
      setExpForm((f) => ({ ...f, label: '', amount: '', comment: '' }));
      toast.success(
        res.queuedOffline
          ? 'Dépense sauvegardée hors ligne (envoi dès le retour du réseau).'
          : 'Dépense enregistrée.'
      );
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur enregistrement dépense.';
      setExpError(msg);
      toast.error(msg);
    }
  }

  async function handleAddExpCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      const res = await apiFetch<{ category: ExpenseCategory }>('/expense-categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCatName }),
      });
      setNewCatName('');
      toast.success('Catégorie de dépense créée.');
      await loadAll();
      setExpForm((f) => ({ ...f, categoryId: String(res.category.id) }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur création catégorie.');
    }
  }

  async function handleDeleteExpense(id: number) {
    try {
      await apiFetch(`/expenses/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      toast.success('Dépense supprimée.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  }

  const filteredExpenses = expenses.filter((e) => expCatFilter === 'all' || e.category_name === expCatFilter);
  const totalExpenses = filteredExpenses.reduce((s, e) => s + e.amount, 0);

  const inputCls =
    'w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">Recettes, Écarts & Dépenses</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Les écarts sur recettes et les charges (traitement agents, sachets, transport) sont suivis dans des registres distincts
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('variances')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'variances' ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Écarts sur recettes
          </button>
          <button
            type="button"
            onClick={() => setTab('expenses')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'expenses' ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Dépenses & Traitements
          </button>
        </div>
      </div>

      {tab === 'variances' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">Contrôle caisse & écart</h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Comparez les ventes encaissées théoriques au montant réellement compté en caisse. Un écart n’est ni une dépense, ni un bénéfice.
            </p>
            {canManageVariances ? (
              <form onSubmit={handleCreateVariance} className="mt-4 space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Date de caisse</label>
                  <input
                    type="date"
                    required
                    value={varForm.varianceDate}
                    onChange={(e) => setVarForm({ ...varForm, varianceDate: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                  {matchedExpectedDay && (
                    <p className="mt-1 text-[11px] text-sky-700 dark:text-sky-400 font-mono tabular-nums">
                      Encaissements enregistrés ce jour : {formatMoney(matchedExpectedDay.collected_sales, currency)}
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Recette attendue (laisser vide = ventes du jour)
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder={matchedExpectedDay ? String(matchedExpectedDay.collected_sales) : '0'}
                    value={varForm.expectedRevenue}
                    onChange={(e) => setVarForm({ ...varForm, expectedRevenue: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Montant réellement encaissé *</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={varForm.collectedAmount}
                    onChange={(e) => setVarForm({ ...varForm, collectedAmount: e.target.value })}
                    className={`${inputCls} font-mono`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Motif constaté *</label>
                  <input
                    type="text"
                    required
                    value={varForm.motif}
                    onChange={(e) => setVarForm({ ...varForm, motif: e.target.value })}
                    placeholder="Ex : Erreur rendu monnaie, billet manquant..."
                    className={inputCls}
                  />
                </div>

                {varError && <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg p-2">{varError}</p>}

                <button type="submit" className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B1F3A] dark:bg-sky-600 rounded-lg hover:bg-[#132d52] dark:hover:bg-sky-500 cursor-pointer">
                  Enregistrer le contrôle
                </button>
              </form>
            ) : (
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">Lecture seule.</p>
            )}
          </div>

          <div className="lg:col-span-8 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 font-display text-base font-semibold text-[#0B1F3A] dark:text-white">
              Historique des écarts sur recettes
            </div>
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {variances.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">Aucun écart enregistré.</p>
              ) : (
                variances.map((v) => (
                  <div key={v.id} className="p-4 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-slate-500 dark:text-slate-400">{formatDateFr(v.variance_date)}</span>
                      <span className={`font-mono font-bold tabular-nums ${v.variance_amount < 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                        {v.variance_amount > 0 ? '+' : ''}{formatMoney(v.variance_amount, currency)}
                      </span>
                    </div>
                    <p className="font-medium text-slate-900 dark:text-white">{v.motif}</p>
                    <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span>Attendu : {formatMoney(v.expected_revenue, currency)} · Enc. : {formatMoney(v.collected_amount, currency)}</span>
                      {canManageVariances && v.resolution_status === 'open' ? (
                        <button
                          type="button"
                          onClick={() => handleResolveVariance(v.id, 'justified')}
                          className="text-sky-700 dark:text-sky-400 font-semibold cursor-pointer"
                        >
                          Justifier
                        </button>
                      ) : (
                        <span>{v.resolution_status === 'resolved' ? 'Régularisé' : v.resolution_status === 'justified' ? 'Justifié' : 'À vérifier'}</span>
                      )}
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
                    <th className="text-right px-3 py-3 font-medium">Attendu</th>
                    <th className="text-right px-3 py-3 font-medium">Encaissé</th>
                    <th className="text-right px-3 py-3 font-medium">Écart</th>
                    <th className="text-left px-3 py-3 font-medium">Motif</th>
                    <th className="text-left px-3 py-3 font-medium">Statut</th>
                    <th className="text-right px-5 py-3 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {variances.map((v) => (
                    <tr key={v.id}>
                      <td className="px-5 py-3 font-mono tabular-nums text-slate-700 dark:text-slate-300">{formatDateFr(v.variance_date)}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{formatMoney(v.expected_revenue, currency)}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{formatMoney(v.collected_amount, currency)}</td>
                      <td className={`px-3 py-3 text-right font-mono font-bold tabular-nums ${v.variance_amount < 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                        {v.variance_amount > 0 ? '+' : ''}{formatMoney(v.variance_amount, currency)}
                      </td>
                      <td className="px-3 py-3 text-slate-600 dark:text-slate-300">{v.motif}</td>
                      <td className="px-3 py-3 font-semibold">
                        {v.resolution_status === 'open' ? (
                          <span className="text-amber-700 dark:text-amber-400">À vérifier</span>
                        ) : v.resolution_status === 'resolved' ? (
                          <span className="text-emerald-700 dark:text-emerald-400">Régularisé</span>
                        ) : (
                          <span className="text-sky-700 dark:text-sky-400">Justifié</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {canManageVariances && v.resolution_status === 'open' && (
                          <button
                            type="button"
                            onClick={() => handleResolveVariance(v.id, 'justified')}
                            className="text-sky-700 dark:text-sky-400 hover:underline font-semibold cursor-pointer"
                          >
                            Justifier
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {variances.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-slate-500 dark:text-slate-400">Aucun écart enregistré.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'expenses' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-5">
            <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
              <h2 className="font-display text-base font-bold text-[#0B1F3A] dark:text-white">Nouvelle dépense</h2>
              {canManageExpenses ? (
                <form onSubmit={handleCreateExpense} className="mt-4 space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Date *</label>
                    <input
                      type="date"
                      required
                      value={expForm.expenseDate}
                      onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Catégorie *</label>
                    <select
                      value={expForm.categoryId}
                      onChange={(e) => setExpForm({ ...expForm, categoryId: e.target.value })}
                      className={inputCls}
                    >
                      {expCategories.map((c) => (
                        <option key={c.id} value={String(c.id)}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Libellé *</label>
                    <input
                      type="text"
                      required
                      value={expForm.label}
                      onChange={(e) => setExpForm({ ...expForm, label: e.target.value })}
                      placeholder="Ex : Traitement agent matin, Transport, Sachets..."
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Montant ({currency}) *</label>
                    <input
                      type="number"
                      min="1"
                      required
                      value={expForm.amount}
                      onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Commentaire</label>
                    <input
                      type="text"
                      value={expForm.comment}
                      onChange={(e) => setExpForm({ ...expForm, comment: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                  {expError && <p className="text-xs text-red-700 dark:text-red-400">{expError}</p>}
                  <button type="submit" className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B1F3A] dark:bg-sky-600 rounded-lg cursor-pointer">
                    Enregistrer la dépense
                  </button>
                </form>
              ) : (
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Lecture seule.</p>
              )}
            </div>

            {canManageExpenses && (
              <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">Créer une catégorie de dépense</h3>
                <form onSubmit={handleAddExpCategory} className="flex gap-2">
                  <input
                    type="text"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    placeholder="Ex : Électricité chambre froide"
                    className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                  />
                  <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 rounded-lg inline-flex items-center cursor-pointer">
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            )}
          </div>

          <div className="lg:col-span-8 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#0B1F3A] dark:text-white">Registre des dépenses & traitements</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">Total affiché : {formatMoney(totalExpenses, currency)}</p>
              </div>
              <select
                value={expCatFilter}
                onChange={(e) => setExpCatFilter(e.target.value)}
                className="px-3 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
              >
                <option value="all">Toutes catégories</option>
                {expCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredExpenses.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">Aucune dépense enregistrée.</p>
              ) : (
                filteredExpenses.map((e) => (
                  <div key={e.id} className="p-4 space-y-1.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm text-slate-900 dark:text-white">{e.label}</p>
                        <p className="text-slate-500 dark:text-slate-400">{e.category_name} · {formatDateFr(e.expense_date)}</p>
                      </div>
                      <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatMoney(e.amount, currency)}
                      </span>
                    </div>
                    {e.comment && <p className="text-slate-600 dark:text-slate-300">{e.comment}</p>}
                    {canManageExpenses && (
                      <div className="flex items-center justify-end gap-2 pt-1">
                        {confirmDeleteId === e.id ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleDeleteExpense(e.id)}
                              className="px-2.5 py-1 text-xs font-semibold text-white bg-red-600 rounded-md cursor-pointer"
                            >
                              Confirmer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1 text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-md cursor-pointer"
                            >
                              Annuler
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(e.id)}
                            className="text-xs text-red-600 dark:text-red-400 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Supprimer</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="text-left px-5 py-3 font-medium">Date</th>
                    <th className="text-left px-3 py-3 font-medium">Catégorie</th>
                    <th className="text-left px-3 py-3 font-medium">Libellé & commentaire</th>
                    <th className="text-right px-3 py-3 font-medium">Montant</th>
                    <th className="text-left px-3 py-3 font-medium">Responsable</th>
                    <th className="text-right px-5 py-3 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredExpenses.map((e) => (
                    <tr key={e.id}>
                      <td className="px-5 py-3 font-mono tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">{formatDateFr(e.expense_date)}</td>
                      <td className="px-3 py-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">{e.category_name}</td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-900 dark:text-white">{e.label}</div>
                        {e.comment && <div className="text-slate-500 dark:text-slate-400">{e.comment}</div>}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                        {formatMoney(e.amount, currency)}
                      </td>
                      <td className="px-3 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">{e.user_name}</td>
                      <td className="px-5 py-3 text-right">
                        {canManageExpenses &&
                          (confirmDeleteId === e.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteExpense(e.id)}
                                className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 rounded cursor-pointer"
                              >
                                Confirmer ?
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded cursor-pointer"
                              >
                                Annuler
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(e.id)}
                              className="text-slate-400 hover:text-red-600 cursor-pointer"
                              title="Supprimer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}
                      </td>
                    </tr>
                  ))}
                  {filteredExpenses.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-8 text-center text-slate-500 dark:text-slate-400">Aucune dépense enregistrée.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

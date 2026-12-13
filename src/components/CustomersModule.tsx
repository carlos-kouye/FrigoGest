import { useEffect, useState } from 'react';
import { Award, CreditCard, Edit3, ExternalLink, FileText, MessageCircle, Plus, Search, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch, formatDateFr, formatMoney } from '../api/client.ts';
import { SYNC_COMPLETED_EVENT } from '../lib/offlineSync.ts';
import {
  buildCustomerReminderWhatsAppMessage,
  buildSaleWhatsAppMessage,
  buildWhatsAppUrl,
  getPublicInvoiceUrl,
} from '../lib/whatsapp.ts';
import type { Customer, CustomerPayment, Sale } from '../types.ts';
import { useToast } from './Toast.tsx';

interface CustomersModuleProps {
  currency: string;
  storeName?: string;
  canManage: boolean;
}

const LOYALTY_TIERS = [
  { value: 'Standard', label: 'Standard (0% par défaut)' },
  { value: 'Fidèle', label: 'Fidèle (Client régulier)' },
  { value: 'VIP', label: 'VIP (Tarif préférentiel)' },
  { value: 'Grossiste', label: 'Grossiste / Restaurateur' },
];

export function CustomersModule({ currency, storeName, canManage }: CustomersModuleProps) {
  const toast = useToast();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [filterTab, setFilterTab] = useState<'all' | 'credit' | 'loyalty'>('all');
  const [search, setSearch] = useState('');

  // Create / Edit modal
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [form, setForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    creditLimit: '0',
    loyaltyTier: 'Standard',
    discountPercent: '0',
    notes: '',
  });

  // Payment modal
  const [payTarget, setPayTarget] = useState<Customer | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Espèces');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payNotes, setPayNotes] = useState('');

  // Customer Ledger modal
  const [ledgerTarget, setLedgerTarget] = useState<Customer | null>(null);
  const [ledgerData, setLedgerData] = useState<{
    customer: Customer;
    sales: Sale[];
    payments: CustomerPayment[];
  } | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  const [error, setError] = useState('');

  async function loadAll() {
    try {
      const res = await apiFetch<{ customers: Customer[]; payments: CustomerPayment[] }>('/customers');
      setCustomers(res.customers);
      setPayments(res.payments);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Chargement clients impossible.');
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

  function openNewCustomer() {
    setEditingCustomer(null);
    setError('');
    setForm({
      name: '',
      phone: '',
      email: '',
      address: '',
      creditLimit: '0',
      loyaltyTier: 'Standard',
      discountPercent: '0',
      notes: '',
    });
    setShowFormModal(true);
  }

  function openEditCustomer(c: Customer) {
    setEditingCustomer(c);
    setError('');
    setForm({
      name: c.name,
      phone: c.phone || '',
      email: c.email || '',
      address: c.address || '',
      creditLimit: String(c.credit_limit || 0),
      loyaltyTier: c.loyalty_tier || 'Standard',
      discountPercent: String(c.discount_percent || 0),
      notes: c.notes || '',
    });
    setShowFormModal(true);
  }

  async function openLedger(c: Customer) {
    setLedgerTarget(c);
    setLedgerLoading(true);
    setLedgerData(null);
    try {
      const res = await apiFetch<{
        customer: Customer;
        sales: Sale[];
        payments: CustomerPayment[];
      }>(`/customers/${c.id}/ledger`);
      setLedgerData(res);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Dossier client indisponible hors ligne.');
      setLedgerTarget(null);
    } finally {
      setLedgerLoading(false);
    }
  }

  async function handleSaveCustomer(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const payload = {
        name: form.name,
        phone: form.phone,
        email: form.email,
        address: form.address,
        creditLimit: Number(form.creditLimit) || 0,
        loyaltyTier: form.loyaltyTier,
        discountPercent: Number(form.discountPercent) || 0,
        notes: form.notes,
      };
      if (editingCustomer) {
        await apiFetch(`/customers/${editingCustomer.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        toast.success('Fiche client mise à jour.');
      } else {
        const res = await apiFetch<{ queuedOffline?: boolean }>('/customers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast.success(
          res.queuedOffline
            ? 'Client sauvegardé hors ligne (envoi dès le retour du réseau).'
            : 'Nouveau client créé.'
        );
      }
      setShowFormModal(false);
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur enregistrement client.';
      setError(msg);
      toast.error(msg);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payTarget) return;
    setError('');
    try {
      const res = await apiFetch<{ queuedOffline?: boolean }>(`/customers/${payTarget.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payAmount),
          paymentMethod: payMethod,
          paymentDate: payDate,
          notes: payNotes || 'Règlement créance',
        }),
      });
      const targetId = payTarget.id;
      setPayTarget(null);
      setPayAmount('');
      setPayNotes('');
      toast.success(
        res.queuedOffline
          ? 'Règlement sauvegardé hors ligne (envoi dès le retour du réseau).'
          : 'Règlement client encaissé.'
      );
      await loadAll();
      if (ledgerTarget && ledgerTarget.id === targetId) {
        await openLedger(ledgerTarget);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur règlement.';
      setError(msg);
      toast.error(msg);
    }
  }

  const totalDebt = customers.reduce((s, c) => s + (c.balance_due || 0), 0);
  const creditClientsCount = customers.filter((c) => (c.balance_due || 0) > 0).length;
  const loyaltyClientsCount = customers.filter(
    (c) => (c.discount_percent || 0) > 0 || (c.loyalty_tier && c.loyalty_tier !== 'Standard')
  ).length;

  const filteredCustomers = customers.filter((c) => {
    const matchesTab =
      filterTab === 'all'
        ? true
        : filterTab === 'credit'
        ? (c.balance_due || 0) > 0
        : (c.discount_percent || 0) > 0 || (c.loyalty_tier && c.loyalty_tier !== 'Standard');
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      c.name.toLowerCase().includes(q) ||
      (c.phone || '').toLowerCase().includes(q) ||
      (c.address || '').toLowerCase().includes(q);
    return matchesTab && matchesSearch;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Clients, Crédits & Avantages
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Suivi détaillé des achats à crédit, plafonds autorisés, paliers de fidélité, remises automatiques en caisse et règlements
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openNewCustomer}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] inline-flex items-center gap-2 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nouveau client</span>
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">Clients enregistrés</span>
          <span className="mt-1 font-mono text-2xl font-bold text-[#0B1F3A] dark:text-white tabular-nums block">
            {customers.length}
          </span>
          <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">Répertoire actif</span>
        </div>
        <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">Clients avec solde dû</span>
          <span className="mt-1 font-mono text-2xl font-bold text-red-700 dark:text-red-400 tabular-nums block">
            {formatMoney(totalDebt, currency)}
          </span>
          <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {creditClientsCount} client(s) à crédit
          </span>
        </div>
        <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">Clients avec avantages</span>
          <span className="mt-1 font-mono text-2xl font-bold text-sky-700 dark:text-sky-400 tabular-nums block">
            {loyaltyClientsCount}
          </span>
          <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Remise & palier appliqués en caisse
          </span>
        </div>
        <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">Règlements encaissés</span>
          <span className="mt-1 font-mono text-2xl font-bold text-teal-700 dark:text-teal-400 tabular-nums block">
            {payments.length}
          </span>
          <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">Historique de recouvrement</span>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg">
          {[
            { id: 'all', label: `Tous (${customers.length})` },
            { id: 'credit', label: `À crédit (${creditClientsCount})` },
            { id: 'loyalty', label: `Fidélité & Avantages (${loyaltyClientsCount})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterTab(t.id as typeof filterTab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                filterTab === t.id
                  ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un client, téléphone, quartier..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>
      </div>

      {/* Customers Cards (Mobile) + Table (Desktop) */}
      <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {filteredCustomers.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Aucun client ne correspond à ces critères.
            </p>
          ) : (
            filteredCustomers.map((c) => {
              const limit = c.credit_limit || 0;
              const pct = limit > 0 ? Math.min(100, Math.round(((c.balance_due || 0) / limit) * 100)) : 0;
              const overLimit = limit > 0 && (c.balance_due || 0) > limit;
              return (
                <div key={c.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm text-[#0B1F3A] dark:text-white">{c.name}</p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {c.loyalty_tier || 'Standard'}
                        {c.discount_percent > 0 ? ` · -${c.discount_percent}%` : ''}
                        {c.phone ? ` · ${c.phone}` : ''}
                      </p>
                    </div>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        c.balance_due > 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      Dû : {formatMoney(c.balance_due, currency)}
                    </span>
                  </div>
                  {limit > 0 && (
                    <div>
                      <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1">
                        <span>Crédit utilisé : {pct}%</span>
                        <span>Plafond : {formatMoney(limit, currency)}</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded-full transition-all ${
                            overLimit ? 'bg-red-600' : pct >= 75 ? 'bg-[#F97316]' : 'bg-teal-600'
                          }`}
                        />
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href={buildWhatsAppUrl(
                        c.phone,
                        buildCustomerReminderWhatsAppMessage(c, currency, storeName)
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-2 px-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg inline-flex items-center justify-center gap-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => openLedger(c)}
                      className="flex-1 py-2 text-xs font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-900/30 border border-sky-200 dark:border-sky-800 rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Suivi</span>
                    </button>
                    {canManage && c.balance_due > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayTarget(c);
                          setPayAmount(String(c.balance_due));
                          setPayDate(new Date().toISOString().slice(0, 10));
                          setError('');
                        }}
                        className="flex-1 py-2 text-xs font-semibold text-white bg-teal-600 rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>Régler</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 dark:bg-[#11223B] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="text-left px-6 py-3 font-medium">Client & Contact</th>
                <th className="text-left px-4 py-3 font-medium">Fidélité & Avantages</th>
                <th className="text-right px-4 py-3 font-medium">Achats totaux</th>
                <th className="text-right px-4 py-3 font-medium">Déjà réglé</th>
                <th className="text-right px-4 py-3 font-medium">Solde dû</th>
                <th className="text-left px-4 py-3 font-medium min-w-[150px]">Plafond crédit</th>
                <th className="text-right px-6 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredCustomers.map((c) => {
                const limit = c.credit_limit || 0;
                const pct = limit > 0 ? Math.min(100, Math.round(((c.balance_due || 0) / limit) * 100)) : 0;
                const overLimit = limit > 0 && (c.balance_due || 0) > limit;
                return (
                  <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-6 py-3.5">
                      <div className="font-semibold text-slate-900 dark:text-white">{c.name}</div>
                      <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                        {c.phone || 'Sans tél.'}
                        {c.address ? ` · ${c.address}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-[#0B1F3A] dark:text-sky-300 flex items-center gap-1.5">
                        <Award className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                        <span>{c.loyalty_tier || 'Standard'}</span>
                        {c.discount_percent > 0 && (
                          <span className="font-mono text-emerald-700 dark:text-emerald-400">
                            · -{c.discount_percent}% remise
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {c.sales_count ?? 0} facture(s) · {c.credit_sales_count ?? 0} impayée(s)
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {formatMoney(c.total_purchases, currency)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatMoney(c.paid_on_sales, currency)}
                    </td>
                    <td
                      className={`px-4 py-3.5 text-right font-mono font-bold tabular-nums ${
                        c.balance_due > 0
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {formatMoney(c.balance_due, currency)}
                    </td>
                    <td className="px-4 py-3.5">
                      {limit > 0 ? (
                        <div>
                          <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 mb-1">
                            <span>{pct}%</span>
                            <span>{formatMoney(limit, currency)}</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className={`h-full rounded-full transition-all ${
                                overLimit
                                  ? 'bg-red-600'
                                  : pct >= 75
                                  ? 'bg-[#F97316]'
                                  : 'bg-teal-600'
                              }`}
                            />
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-slate-500">Aucun plafond</span>
                      )}
                    </td>
                    <td className="px-6 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <a
                          href={buildWhatsAppUrl(
                            c.phone,
                            buildCustomerReminderWhatsAppMessage(c, currency, storeName)
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/50 inline-flex items-center gap-1"
                          title={c.balance_due > 0 ? 'Relancer ce client sur WhatsApp' : 'Contacter sur WhatsApp'}
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => openLedger(c)}
                          className="px-2.5 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-900/30 border border-sky-200 dark:border-sky-800 rounded-lg hover:bg-sky-100 dark:hover:bg-sky-900/50 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Suivi</span>
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openEditCustomer(c)}
                            className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
                            title="Modifier client & avantages"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canManage && c.balance_due > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayTarget(c);
                              setPayAmount(String(c.balance_due));
                              setPayDate(new Date().toISOString().slice(0, 10));
                              setError('');
                            }}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-600 rounded-lg hover:bg-teal-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Régler</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredCustomers.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-6 py-8 text-center text-slate-500 dark:text-slate-400">
                    Aucun client ne correspond à ces critères.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Customer Repayments */}
      {payments.length > 0 && (
        <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
            Derniers règlements de créances clients
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {payments.map((p) => (
              <div key={p.id} className="px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-mono text-slate-500 dark:text-slate-400">{formatDateFr(p.payment_date)}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="font-semibold text-[#0B1F3A] dark:text-white">{p.customer_name || 'Client'}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="text-slate-600 dark:text-slate-300">{p.notes}</span>
                  <span className="text-slate-500 dark:text-slate-400"> ({p.payment_method})</span>
                </div>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  +{formatMoney(p.amount, currency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Create / Edit Customer Modal */}
      <AnimatePresence>
        {showFormModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 10 }}
              transition={{ duration: 0.2 }}
              className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                  {editingCustomer ? `Modifier ${editingCustomer.name}` : 'Ajouter un client'}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleSaveCustomer} className="mt-4 space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nom ou raison sociale *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex : Restaurant Le Marin, Mme Sarr..."
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Téléphone
                    </label>
                    <input
                      type="text"
                      placeholder="Téléphone"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Email
                    </label>
                    <input
                      type="email"
                      placeholder="Email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Adresse / Quartier
                  </label>
                  <input
                    type="text"
                    placeholder="Adresse / Quartier"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                  />
                </div>

                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Plafond crédit ({currency})
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={form.creditLimit}
                      onChange={(e) => setForm({ ...form, creditLimit: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Palier fidélité
                    </label>
                    <select
                      value={form.loyaltyTier}
                      onChange={(e) => setForm({ ...form, loyaltyTier: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                    >
                      {LOYALTY_TIERS.map((tier) => (
                        <option key={tier.value} value={tier.value}>
                          {tier.value}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Remise auto (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="50"
                      step="0.5"
                      value={form.discountPercent}
                      onChange={(e) => setForm({ ...form, discountPercent: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Notes & conditions convenues
                  </label>
                  <input
                    type="text"
                    placeholder="Ex : Règlement tous les vendredis, remise grossiste..."
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                  />
                </div>

                {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
                <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowFormModal(false)}
                    className="px-4 py-2 text-sm bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-semibold text-white bg-[#0B1F3A] dark:bg-sky-600 rounded-lg cursor-pointer"
                  >
                    {editingCustomer ? 'Enregistrer' : 'Créer le client'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Customer Payment Modal */}
      <AnimatePresence>
        {payTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 10 }}
              transition={{ duration: 0.2 }}
              className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                  Règlement client : {payTarget.name}
                </h2>
                <button
                  type="button"
                  onClick={() => setPayTarget(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleRecordPayment} className="mt-4 space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                  Solde dû actuel : <strong className="text-red-700 dark:text-red-400">{formatMoney(payTarget.balance_due, currency)}</strong>
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">
                      Montant versé ({currency}) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      max={payTarget.balance_due}
                      required
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">
                      Date règlement
                    </label>
                    <input
                      type="date"
                      required
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">
                    Mode de règlement
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                  >
                    <option value="Espèces">Espèces</option>
                    <option value="Mobile Money">Mobile Money</option>
                    <option value="Virement bancaire">Virement bancaire</option>
                  </select>
                </div>
                <input
                  type="text"
                  placeholder="Note / référence (ex : Acompte sur facture VNT-...)"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
                {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPayTarget(null)}
                    className="px-4 py-2 text-sm bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-semibold text-white bg-teal-600 rounded-lg hover:bg-teal-700 cursor-pointer"
                  >
                    Enregistrer
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Customer Ledger Drawer/Modal */}
      <AnimatePresence>
        {ledgerTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 10 }}
              transition={{ duration: 0.2 }}
              className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                    Grand livre client : {ledgerTarget.name}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Palier {ledgerTarget.loyalty_tier || 'Standard'}
                    {ledgerTarget.discount_percent > 0 ? ` · Remise automatique ${ledgerTarget.discount_percent}%` : ''}
                    {ledgerTarget.phone ? ` · ${ledgerTarget.phone}` : ''}
                    {ledgerTarget.notes ? ` · ${ledgerTarget.notes}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <a
                    href={buildWhatsAppUrl(
                      ledgerTarget.phone,
                      buildCustomerReminderWhatsAppMessage(ledgerTarget, currency, storeName)
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg inline-flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{ledgerTarget.balance_due > 0 ? 'Relancer WhatsApp' : 'Contacter WhatsApp'}</span>
                  </a>
                  {canManage && ledgerTarget.balance_due > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPayTarget(ledgerTarget);
                        setPayAmount(String(ledgerTarget.balance_due));
                        setError('');
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-600 rounded-lg hover:bg-teal-700 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Encaisser un règlement</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLedgerTarget(null)}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="overflow-y-auto p-6 space-y-6">
                {ledgerLoading || !ledgerData ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
                    Chargement du dossier client...
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-4">
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700">
                        <span className="text-xs text-slate-500 dark:text-slate-400 block">Total acheté</span>
                        <span className="font-mono text-base font-bold text-[#0B1F3A] dark:text-white tabular-nums">
                          {formatMoney(ledgerTarget.total_purchases, currency)}
                        </span>
                      </div>
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700">
                        <span className="text-xs text-slate-500 dark:text-slate-400 block">Total réglé</span>
                        <span className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatMoney(ledgerTarget.paid_on_sales, currency)}
                        </span>
                      </div>
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700">
                        <span className="text-xs text-slate-500 dark:text-slate-400 block">Reste dû</span>
                        <span className="font-mono text-base font-bold text-red-700 dark:text-red-400 tabular-nums">
                          {formatMoney(ledgerTarget.balance_due, currency)}
                        </span>
                      </div>
                    </div>

                    <div>
                      <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white mb-2">
                        Historique des achats & crédits ({ledgerData.sales.length})
                      </h3>
                      {ledgerData.sales.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">Aucune facture enregistrée.</p>
                      ) : (
                        <div className="space-y-3">
                          {ledgerData.sales.map((s) => (
                            <div
                              key={s.id}
                              className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-xs bg-slate-50/50 dark:bg-[#11223B]/60"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700/80">
                                <div>
                                  <span className="font-mono font-bold text-[#0B1F3A] dark:text-white">{s.receipt_number}</span>
                                  <span className="mx-1.5 text-slate-400">·</span>
                                  <span className="font-mono text-slate-500 dark:text-slate-400">{formatDateFr(s.sale_date)}</span>
                                  <span className="mx-1.5 text-slate-400">·</span>
                                  <span className="text-slate-600 dark:text-slate-300">{s.payment_method}</span>
                                </div>
                                <div className="font-mono tabular-nums flex items-center gap-3">
                                  {s.discount_amount > 0 && (
                                    <span className="text-teal-700 dark:text-teal-400">
                                      Remise : -{formatMoney(s.discount_amount, currency)}
                                    </span>
                                  )}
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    Total : {formatMoney(s.total_amount, currency)}
                                  </span>
                                  {s.balance_due > 0 ? (
                                    <span className="font-bold text-red-700 dark:text-red-400">
                                      Dû : {formatMoney(s.balance_due, currency)}
                                    </span>
                                  ) : (
                                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">Soldée</span>
                                  )}
                                </div>
                              </div>
                              <div className="mt-2 space-y-1 text-slate-600 dark:text-slate-300">
                                {s.items.map((it) => (
                                  <div key={it.id} className="flex justify-between">
                                    <span>
                                      {it.product_name} · {it.quantity_input} {it.unit_label} ({it.quantity_kg} kg)
                                    </span>
                                    <span className="font-mono tabular-nums">{formatMoney(it.line_total, currency)}</span>
                                  </div>
                                ))}
                              </div>
                              <div className="mt-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-700/60 flex flex-wrap items-center justify-end gap-3">
                                {s.invoice_token && (
                                  <a
                                    href={getPublicInvoiceUrl(s.invoice_token)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[11px] font-semibold text-sky-700 dark:text-sky-400 hover:underline inline-flex items-center gap-1"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    <span>Facture en ligne</span>
                                  </a>
                                )}
                                <a
                                  href={buildWhatsAppUrl(
                                    ledgerTarget.phone,
                                    buildSaleWhatsAppMessage(s, currency, storeName)
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  <span>Envoyer par WhatsApp</span>
                                </a>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white mb-2">
                        Historique des remboursements ({ledgerData.payments.length})
                      </h3>
                      {ledgerData.payments.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">Aucun règlement enregistré pour ce client.</p>
                      ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                          {ledgerData.payments.map((p) => (
                            <div key={p.id} className="px-4 py-2.5 flex items-center justify-between text-xs">
                              <div>
                                <span className="font-mono text-slate-500 dark:text-slate-400">{formatDateFr(p.payment_date)}</span>
                                <span className="mx-1.5 text-slate-400">·</span>
                                <span className="text-slate-800 dark:text-slate-200">{p.notes}</span>
                                <span className="text-slate-500 dark:text-slate-400"> ({p.payment_method})</span>
                              </div>
                              <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                +{formatMoney(p.amount, currency)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

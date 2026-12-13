import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ClipboardCheck,
  ClipboardList,
  MessageCircle,
  PackagePlus,
  Plus,
  RefreshCw,
  ShoppingCart,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { motion } from 'motion/react';
import { MOVEMENT_LABELS, apiFetch, formatDateFr, formatKg, formatMoney } from '../api/client.ts';
import { SYNC_COMPLETED_EVENT } from '../lib/offlineSync.ts';
import { buildDailySummaryWhatsAppMessage, buildWhatsAppUrl } from '../lib/whatsapp.ts';
import type { DashboardData } from '../types.ts';

interface DashboardModuleProps {
  currency: string;
  storeName?: string;
  onNavigate: (tab: string) => void;
}

export function DashboardModule({ currency, storeName, onNavigate }: DashboardModuleProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [chartMode, setChartMode] = useState<'profit' | 'expenses'>('profit');
  const [periodDays, setPeriodDays] = useState<7 | 14 | 30>(14);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<DashboardData>('/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement tableau de bord.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    const onSynced = () => {
      load();
    };
    window.addEventListener(SYNC_COMPLETED_EVENT, onSynced);
    return () => window.removeEventListener(SYNC_COMPLETED_EVENT, onSynced);
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-44 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-2xl animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse p-5" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-white dark:bg-[#0D1A2D] border border-red-200 dark:border-red-900 rounded-xl p-6 text-sm text-red-700 dark:text-red-300 flex flex-wrap items-center justify-between gap-4">
        <span>{error || 'Données indisponibles.'}</span>
        <button
          type="button"
          onClick={load}
          className="px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F3A] dark:bg-sky-600 rounded-lg hover:opacity-90 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Réessayer</span>
        </button>
      </div>
    );
  }

  const { kpis, lowStockProducts, recentMovements, dailySeries } = data;
  const visibleSeries = dailySeries.slice(-periodDays);
  const maxSeriesVal = Math.max(
    1000,
    ...visibleSeries.map((d) => Math.max(d.revenue, d.profit, d.expenses))
  );
  const activeBarItem =
    visibleSeries.find((d) => d.day === hoveredDay) ??
    (visibleSeries.length > 0 ? visibleSeries[visibleSeries.length - 1] : null);

  const healthyRatio =
    kpis.productCount > 0
      ? Math.max(0, Math.round(((kpis.productCount - kpis.lowStockCount - kpis.outOfStockCount) / kpis.productCount) * 100))
      : 100;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">Tableau de bord</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Ventes, bénéfices nets, pertes en cours, chambres froides et créances en direct
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={buildWhatsAppUrl('', buildDailySummaryWhatsAppMessage(kpis, currency, storeName))}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg inline-flex items-center gap-1.5"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Bilan WhatsApp</span>
          </a>
          <button
            type="button"
            onClick={() => onNavigate('catalog')}
            className="px-3.5 py-2 text-xs font-semibold text-white bg-[#F97316] hover:bg-[#EA580C] rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Ajouter un article</span>
          </button>
          <button
            type="button"
            onClick={load}
            className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Actualiser</span>
          </button>
        </div>
      </div>

      {/* Fintech-Inspired Summary Card + 4 Quick Actions */}
      <div className="grid lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 rounded-2xl bg-gradient-to-br from-[#0B1F3A] via-[#0E3152] to-[#0D9488] text-white p-6 shadow-lg shadow-teal-950/15 flex flex-col justify-between">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-teal-200/90 uppercase tracking-wider">
                Bénéfice net estimé
              </p>
              <p className="mt-1.5 font-mono text-3xl sm:text-4xl font-bold tabular-nums tracking-tight">
                {formatMoney(kpis.netProfit, currency)}
              </p>
              <p className="mt-1.5 text-xs text-teal-100/85 font-mono tabular-nums">
                CA total : {formatMoney(kpis.totalRevenue, currency)} · Aujourd’hui : {formatMoney(kpis.todayRevenue, currency)}
              </p>
            </div>
            <div className="text-right">
              <span className="text-[11px] text-teal-100/80 block">Valeur chambre froide</span>
              <span className="font-mono text-lg font-bold tabular-nums text-white">
                {formatMoney(kpis.stockValue, currency)}
              </span>
              <span className="text-[11px] text-teal-200/80 font-mono block tabular-nums">
                {formatKg(kpis.totalStockKg)} · {kpis.productCount} articles
              </span>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-white/15">
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-teal-100/90">Disponibilité catalogue ({kpis.productCount} actifs)</span>
              <span className="font-mono font-semibold tabular-nums">{healthyRatio} % conformes</span>
            </div>
            <div className="h-2 rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-teal-300 to-[#F97316] transition-all duration-500"
                style={{ width: `${healthyRatio}%` }}
              />
            </div>
          </div>
        </div>

        {/* 4 Squircle Quick Actions (Finora mobile rhythm) */}
        <div className="lg:col-span-5 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-bold text-[#0B1F3A] dark:text-white">
              Actions rapides terrain
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Accès direct</span>
          </div>
          <div className="grid grid-cols-4 gap-2.5">
            {[
              {
                label: 'Caisse',
                icon: ShoppingCart,
                tab: 'pos',
                bg: 'bg-orange-50 dark:bg-orange-950/50 text-[#F97316]',
              },
              {
                label: 'Entrée stock',
                icon: PackagePlus,
                tab: 'stocks',
                bg: 'bg-teal-50 dark:bg-teal-950/50 text-teal-600 dark:text-teal-400',
              },
              {
                label: 'Dépenses',
                icon: Wallet,
                tab: 'finance',
                bg: 'bg-sky-50 dark:bg-sky-950/50 text-sky-600 dark:text-sky-400',
              },
              {
                label: 'Inventaire',
                icon: ClipboardCheck,
                tab: 'stocks',
                bg: 'bg-slate-100 dark:bg-slate-800 text-[#0B1F3A] dark:text-slate-200',
              },
            ].map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.label}
                  type="button"
                  onClick={() => onNavigate(act.tab)}
                  className="flex flex-col items-center gap-2 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer min-h-[44px]"
                >
                  <span className={`w-12 h-12 rounded-2xl flex items-center justify-center ${act.bg}`}>
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 text-center leading-tight">
                    {act.label}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Encaissé cumulé</span>
            <span className="font-mono font-bold text-[#0B1F3A] dark:text-white tabular-nums">
              {formatMoney(kpis.totalCollected, currency)}
            </span>
          </div>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          {
            label: 'Chiffre d’affaires mois',
            icon: TrendingUp,
            iconColor: 'text-teal-600 dark:text-teal-400',
            val: formatMoney(kpis.monthRevenue, currency),
            valColor: 'text-[#0B1F3A] dark:text-white',
            sub: `Marge brute : ${formatMoney(kpis.grossMargin, currency)}`,
          },
          {
            label: 'Dépenses d’exploitation',
            icon: Wallet,
            iconColor: 'text-[#F97316]',
            val: formatMoney(kpis.totalExpenses, currency),
            valColor: 'text-[#0B1F3A] dark:text-white',
            sub: `Mois en cours : ${formatMoney(kpis.monthExpenses, currency)}`,
          },
          {
            label: 'Pertes & avaries en cours',
            icon: TrendingDown,
            iconColor: kpis.totalLossesValue > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400',
            val: formatMoney(kpis.totalLossesValue, currency),
            valColor: kpis.totalLossesValue > 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-white',
            sub: `Volume : ${formatKg(kpis.totalLossesKg)} · Écart stock : ${formatKg(kpis.totalStockVarianceKg)}`,
          },
          {
            label: 'Créances clients & achats',
            icon: Users,
            iconColor: 'text-teal-600 dark:text-teal-400',
            val: formatMoney(kpis.customerReceivables, currency),
            valColor: 'text-[#0B1F3A] dark:text-white',
            sub: `${kpis.pendingOrdersCount} cmd en attente · Écart caisse : ${formatMoney(kpis.totalCashVariance, currency)}`,
          },
        ].map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <motion.div
              key={kpi.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>{kpi.label}</span>
                <Icon className={`w-4 h-4 ${kpi.iconColor}`} />
              </div>
              <p className={`mt-2 font-mono text-2xl font-bold tabular-nums ${kpi.valColor}`}>
                {kpi.val}
              </p>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">{kpi.sub}</p>
            </motion.div>
          );
        })}
      </div>

      {/* Operational Alerts Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('stocks')}
          className="text-left bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4 hover:border-teal-400 dark:hover:border-teal-700 transition-colors cursor-pointer"
        >
          <span className="text-xs text-slate-500 dark:text-slate-400 block">Produits en rupture</span>
          <span
            className={`mt-1 font-mono text-xl font-bold tabular-nums block ${
              kpis.outOfStockCount > 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-white'
            }`}
          >
            {kpis.outOfStockCount}
          </span>
          <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">Stock à 0 kg</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('stocks')}
          className="text-left bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4 hover:border-teal-400 dark:hover:border-teal-700 transition-colors cursor-pointer"
        >
          <span className="text-xs text-slate-500 dark:text-slate-400 block">Sous le seuil d’alerte</span>
          <span
            className={`mt-1 font-mono text-xl font-bold tabular-nums block ${
              kpis.lowStockCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-white'
            }`}
          >
            {kpis.lowStockCount}
          </span>
          <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">À réapprovisionner</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('customers')}
          className="text-left bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4 hover:border-teal-400 dark:hover:border-teal-700 transition-colors cursor-pointer"
        >
          <span className="text-xs text-slate-500 dark:text-slate-400 block">Suivi crédits clients</span>
          <span className="mt-1 font-mono text-xl font-bold text-[#0B1F3A] dark:text-white tabular-nums block">
            {formatMoney(kpis.customerReceivables, currency)}
          </span>
          <span className="mt-1 text-xs text-teal-700 dark:text-teal-400">Ouvrir clients →</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className="text-left bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-4 hover:border-teal-400 dark:hover:border-teal-700 transition-colors cursor-pointer"
        >
          <span className="text-xs text-slate-500 dark:text-slate-400 block">Réceptions attendues</span>
          <span className="mt-1 font-mono text-xl font-bold text-[#0B1F3A] dark:text-white tabular-nums block">
            {kpis.pendingOrdersCount}
          </span>
          <span className="mt-1 text-xs text-teal-700 dark:text-teal-400">Ouvrir commandes →</span>
        </button>
      </div>

      {/* Interactive Sales & Profit Graph + Low Stock */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#0B1F3A] dark:text-white">
                Graphe de ventes, bénéfices & dépenses
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Touchez ou survolez une colonne pour lire les montants
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {([7, 14, 30] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setPeriodDays(days)}
                    className={`px-2 py-1 text-[11px] font-mono font-semibold rounded-md cursor-pointer ${
                      periodDays === days
                        ? 'bg-[#0B1F3A] dark:bg-teal-600 text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {days}j
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setChartMode('profit')}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                    chartMode === 'profit'
                      ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Bénéfices
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('expenses')}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                    chartMode === 'expenses'
                      ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Dépenses
                </button>
              </div>
            </div>
          </div>

          {activeBarItem && (
            <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                {formatDateFr(activeBarItem.day)}
              </span>
              <div className="flex flex-wrap items-center gap-4 tabular-nums font-mono">
                <span className="text-teal-700 dark:text-teal-400 font-semibold">
                  Ventes : {formatMoney(activeBarItem.revenue, currency)}
                </span>
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  Bénéfice : {formatMoney(activeBarItem.profit, currency)}
                </span>
                <span className="text-[#F97316] font-semibold">
                  Dépenses : {formatMoney(activeBarItem.expenses, currency)}
                </span>
              </div>
            </div>
          )}

          {visibleSeries.length === 0 ? (
            <div className="h-52 flex flex-col items-center justify-center text-center gap-3 px-4">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Aucune vente ni dépense enregistrée pour le moment. Commencez par créer vos articles puis passez en caisse.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('catalog')}
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-600 rounded-lg hover:bg-teal-700 cursor-pointer"
                >
                  Ajouter mon premier article
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('pos')}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Ouvrir la caisse
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className="min-w-[420px] relative">
                <div className="h-48 flex items-end gap-2.5 pt-4 pb-2 border-b border-slate-200 dark:border-slate-800">
                  {visibleSeries.map((item, idx) => {
                    const revH = Math.max(6, Math.round((item.revenue / maxSeriesVal) * 165));
                    const secondaryVal = chartMode === 'profit' ? Math.max(0, item.profit) : item.expenses;
                    const secH = secondaryVal > 0 ? Math.max(6, Math.round((secondaryVal / maxSeriesVal) * 165)) : 0;
                    const isActive = activeBarItem?.day === item.day;
                    return (
                      <div
                        key={item.day}
                        onMouseEnter={() => setHoveredDay(item.day)}
                        onClick={() => setHoveredDay(item.day)}
                        className={`flex-1 flex flex-col items-center gap-1.5 cursor-pointer rounded-lg py-1 transition-colors ${
                          isActive ? 'bg-teal-50/80 dark:bg-teal-900/20' : ''
                        }`}
                      >
                        <div className="w-full flex items-end justify-center gap-1 h-44">
                          <motion.div
                            initial={{ scaleY: 0 }}
                            animate={{ scaleY: 1 }}
                            transition={{ duration: 0.4, delay: idx * 0.02, ease: [0.16, 1, 0.3, 1] }}
                            style={{ height: `${revH}px`, transformOrigin: 'bottom' }}
                            className="w-3 sm:w-4 bg-[#0D9488] dark:bg-teal-500 rounded-t"
                          />
                          {secH > 0 && (
                            <motion.div
                              initial={{ scaleY: 0 }}
                              animate={{ scaleY: 1 }}
                              transition={{ duration: 0.4, delay: idx * 0.02 + 0.04, ease: [0.16, 1, 0.3, 1] }}
                              style={{ height: `${secH}px`, transformOrigin: 'bottom' }}
                              className={`w-2.5 sm:w-3 rounded-t ${
                                chartMode === 'profit' ? 'bg-[#0B1F3A] dark:bg-sky-400' : 'bg-[#F97316]'
                              }`}
                            />
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                          {item.day.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-3 flex items-center gap-5 text-xs text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#0D9488] inline-block" /> Ventes
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`w-2.5 h-2.5 rounded-sm inline-block ${
                        chartMode === 'profit' ? 'bg-[#0B1F3A] dark:bg-sky-400' : 'bg-[#F97316]'
                      }`}
                    />
                    {chartMode === 'profit' ? 'Bénéfice brut' : 'Dépenses'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-base font-semibold text-[#0B1F3A] dark:text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#F97316]" />
              <span>Alertes de stock</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
            >
              Commander →
            </button>
          </div>

          {lowStockProducts.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
              Tous les articles actifs sont au-dessus de leur seuil d’alerte.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {lowStockProducts.map((p) => {
                const isOut = p.stock_kg <= 0;
                return (
                  <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{p.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {p.sku} · Seuil : {formatKg(p.alert_threshold_kg)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`font-mono text-sm font-semibold tabular-nums block ${
                          isOut ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {formatKg(p.stock_kg)}
                      </span>
                      <span className={`text-[11px] font-medium ${isOut ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}>
                        {isOut ? 'Rupture' : 'Stock bas'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Movements: Mobile Cards + Desktop Table */}
      <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <h2 className="font-display text-base font-semibold text-[#0B1F3A] dark:text-white">
              Derniers mouvements de stock
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('stocks')}
            className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer whitespace-nowrap"
          >
            Tout voir →
          </button>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
          {recentMovements.map((m) => (
            <div key={m.id} className="p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{m.product_name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {formatDateFr(m.movement_date)} · {MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}
                </p>
                {m.motif && <p className="text-[11px] text-slate-400 truncate mt-0.5">{m.motif}</p>}
              </div>
              <div className="text-right shrink-0 font-mono tabular-nums">
                <span
                  className={`text-xs font-bold inline-flex items-center gap-0.5 ${
                    m.signed_kg >= 0 ? 'text-teal-700 dark:text-teal-400' : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {m.signed_kg >= 0 ? `+${m.signed_kg}` : m.signed_kg} kg
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Reste : {formatKg(m.stock_after_kg)}
                </span>
              </div>
            </div>
          ))}
          {recentMovements.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Aucun mouvement enregistré pour le moment.
            </p>
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-[#11223B] text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="text-left font-medium px-6 py-3">Date</th>
                <th className="text-left font-medium px-4 py-3">Produit</th>
                <th className="text-left font-medium px-4 py-3">Type</th>
                <th className="text-right font-medium px-4 py-3">Variation</th>
                <th className="text-right font-medium px-4 py-3">Stock après</th>
                <th className="text-left font-medium px-4 py-3">Motif</th>
                <th className="text-left font-medium px-6 py-3">Responsable</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {recentMovements.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-6 py-3 font-mono text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                    {formatDateFr(m.movement_date)}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                    {m.product_name}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-semibold whitespace-nowrap tabular-nums">
                    <span
                      className={`inline-flex items-center gap-0.5 ${
                        m.signed_kg >= 0 ? 'text-teal-700 dark:text-teal-400' : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {m.signed_kg >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                      {m.signed_kg >= 0 ? `+${m.signed_kg}` : m.signed_kg} kg
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-800 dark:text-slate-200 whitespace-nowrap tabular-nums">
                    {formatKg(m.stock_after_kg)}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400 max-w-xs truncate">{m.motif}</td>
                  <td className="px-6 py-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{m.user_name}</td>
                </tr>
              ))}
              {recentMovements.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-6 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Aucun mouvement enregistré pour le moment.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

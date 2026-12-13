import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  Printer,
} from 'lucide-react';
import { formatDateFr, formatKg, formatMoney } from '../api/client.ts';
import { ThemeToggle } from '../theme.tsx';
import type { PublicInvoiceData } from '../types.ts';
import { FrigoGestLogo } from './AquaGestLogo.tsx';

interface PublicInvoicePageProps {
  token: string;
  onBackToHome: () => void;
}

export function PublicInvoicePage({ token, onBackToHome }: PublicInvoicePageProps) {
  const [data, setData] = useState<PublicInvoiceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetch(`/api/public/invoices/${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (!res.ok) {
          const payload = await res.json().catch(() => null);
          throw new Error(payload?.error || 'Facture introuvable ou lien invalide.');
        }
        return (await res.json()) as PublicInvoiceData;
      })
      .then((json) => {
        if (active) setData(json);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Impossible de charger cette facture.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="min-h-screen bg-[#F4F7FB] dark:bg-[#060E1B] text-slate-900 dark:text-slate-100 py-6 px-4 sm:py-10">
      <div className="max-w-2xl mx-auto space-y-5">
        {/* Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <button
            type="button"
            onClick={onBackToHome}
            className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>FrigoGest</span>
          </button>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            {data && (
              <button
                type="button"
                onClick={() => window.print()}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] dark:bg-teal-600 hover:bg-[#132d52] dark:hover:bg-teal-500 rounded-lg inline-flex items-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimer / PDF</span>
              </button>
            )}
          </div>
        </div>

        {/* Loading State */}
        {loading && (
          <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-5 animate-pulse">
            <div className="h-8 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
            <div className="h-20 bg-slate-100 dark:bg-slate-800/70 rounded-xl" />
            <div className="space-y-3">
              <div className="h-10 bg-slate-100 dark:bg-slate-800/60 rounded" />
              <div className="h-10 bg-slate-100 dark:bg-slate-800/60 rounded" />
              <div className="h-10 bg-slate-100 dark:bg-slate-800/60 rounded" />
            </div>
          </div>
        )}

        {/* Error State */}
        {!loading && (error || !data) && (
          <div className="bg-white dark:bg-[#0D1A2D] border border-red-200 dark:border-red-900 rounded-2xl p-8 text-center space-y-4">
            <AlertCircle className="w-10 h-10 text-red-600 dark:text-red-400 mx-auto" />
            <div>
              <h1 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                Facture inaccessible
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {error || 'Ce lien de facture est invalide ou incomplet.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onBackToHome}
              className="px-4 py-2.5 text-xs font-semibold text-white bg-[#0B1F3A] dark:bg-teal-600 rounded-lg cursor-pointer"
            >
              Retour à l’accueil FrigoGest
            </button>
          </div>
        )}

        {/* Printable Invoice Ledger */}
        {!loading && data && (
          <article className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden print:border-none print:rounded-none print:bg-white print:text-slate-900">
            {/* Store & Invoice Header */}
            <div className="p-6 sm:p-8 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5">
                <FrigoGestLogo size="sm" />
                <h1 className="font-display text-xl font-bold text-[#0B1F3A] dark:text-white print:text-slate-900 pt-1">
                  {data.store.name}
                </h1>
                {data.store.address && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span>{data.store.address}</span>
                  </p>
                )}
                {data.store.phone && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5 font-mono">
                    <Phone className="w-3.5 h-3.5 shrink-0" />
                    <span>{data.store.phone}</span>
                  </p>
                )}
              </div>

              <div className="text-left sm:text-right space-y-1">
                <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400 block">
                  Facture client
                </span>
                <p className="font-mono text-lg font-bold text-[#0B1F3A] dark:text-white print:text-slate-900 tabular-nums">
                  {data.invoice.receipt_number}
                </p>
                <p className="font-mono text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                  Émise le {formatDateFr(data.invoice.sale_date)}
                </p>
                <div className="pt-1 inline-flex items-center gap-1.5 text-xs font-semibold">
                  {data.invoice.payment_status === 'paid' ? (
                    <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Facture soldée</span>
                    </span>
                  ) : data.invoice.payment_status === 'partial' ? (
                    <span className="text-amber-700 dark:text-amber-400 inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Paiement partiel</span>
                    </span>
                  ) : (
                    <span className="text-red-700 dark:text-red-400 inline-flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>À crédit</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Customer & Payment Metadata */}
            <div className="px-6 sm:px-8 py-4 bg-slate-50/70 dark:bg-[#11223B]/60 border-b border-slate-200 dark:border-slate-800 grid sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Client</span>
                <strong className="text-slate-900 dark:text-white font-semibold">
                  {data.invoice.customer_name}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Mode de règlement</span>
                <strong className="text-slate-900 dark:text-white font-semibold">
                  {data.invoice.payment_method}
                </strong>
              </div>
              {data.invoice.cashier_name && (
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Établi par</span>
                  <strong className="text-slate-900 dark:text-white font-semibold">
                    {data.invoice.cashier_name}
                  </strong>
                </div>
              )}
            </div>

            {/* Line Items */}
            <div className="p-6 sm:p-8 space-y-6">
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-xs">
                      <th className="text-left pb-3 font-medium">Article</th>
                      <th className="text-right pb-3 font-medium">Qté</th>
                      <th className="text-right pb-3 font-medium hidden sm:table-cell">Poids</th>
                      <th className="text-right pb-3 font-medium">P.U.</th>
                      <th className="text-right pb-3 font-medium">Montant</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {data.items.map((it) => (
                      <tr key={it.id}>
                        <td className="py-3 pr-2">
                          <span className="font-medium text-slate-900 dark:text-white block">
                            {it.product_name}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 sm:hidden">
                            {formatKg(it.quantity_kg)}
                          </span>
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {it.quantity_input} {it.unit_label}
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 hidden sm:table-cell whitespace-nowrap">
                          {formatKg(it.quantity_kg)}
                        </td>
                        <td className="py-3 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {formatMoney(it.unit_price_sold, data.store.currency)}
                        </td>
                        <td className="py-3 pl-2 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                          {formatMoney(it.line_total, data.store.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals Summary */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col items-end">
                <div className="w-full sm:w-72 space-y-2 text-xs sm:text-sm font-mono tabular-nums">
                  {data.invoice.discount_amount > 0 && (
                    <>
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                        <span>Sous-total</span>
                        <span>{formatMoney(data.invoice.subtotal, data.store.currency)}</span>
                      </div>
                      <div className="flex justify-between text-teal-700 dark:text-teal-400">
                        <span>Remise fidélité</span>
                        <span>-{formatMoney(data.invoice.discount_amount, data.store.currency)}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between items-baseline pt-1 text-base font-bold text-[#0B1F3A] dark:text-white print:text-slate-900">
                    <span className="font-sans">Total facture</span>
                    <span>{formatMoney(data.invoice.total_amount, data.store.currency)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span className="font-sans">Montant réglé</span>
                    <span>{formatMoney(data.invoice.paid_amount, data.store.currency)}</span>
                  </div>
                  <div
                    className={`flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 font-bold ${
                      data.invoice.balance_due > 0
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    <span className="font-sans">Reste à payer</span>
                    <span>{formatMoney(data.invoice.balance_due, data.store.currency)}</span>
                  </div>
                </div>
              </div>

              {data.invoice.notes && (
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                  <strong className="text-slate-800 dark:text-slate-100">Observation : </strong>
                  {data.invoice.notes}
                </div>
              )}

              <p className="pt-4 border-t border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                Merci pour votre confiance · Document généré par {data.store.name}
              </p>
            </div>
          </article>
        )}
      </div>
    </div>
  );
}

import { formatDateFr, formatKg, formatMoney } from '../api/client.ts';
import type { Customer, DashboardData, Sale } from '../types.ts';

export function getPublicInvoiceUrl(invoiceToken?: string): string {
  if (!invoiceToken || typeof window === 'undefined') return '';
  const url = new URL(window.location.origin + '/');
  url.searchParams.set('facture', invoiceToken);
  return url.toString();
}

export function normalizeWhatsAppPhone(phone?: string | null): string {
  const digits = String(phone || '')
    .replace(/[^\d]/g, '')
    .replace(/^00/, '');
  return digits.length >= 8 ? digits : '';
}

export function buildWhatsAppUrl(phone: string | null | undefined, message: string): string {
  const cleanPhone = normalizeWhatsAppPhone(phone);
  const encoded = encodeURIComponent(message);
  return cleanPhone ? `https://wa.me/${cleanPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildSaleWhatsAppMessage(
  sale: Sale,
  currency: string,
  storeName?: string
): string {
  const lines = sale.items.map(
    (it) => `• ${it.product_name} (${it.quantity_input} ${it.unit_label}) : ${formatMoney(it.line_total, currency)}`
  );
  const invoiceUrl = getPublicInvoiceUrl(sale.invoice_token);

  const parts = [
    `*${storeName || 'FrigoGest'} — Reçu ${sale.receipt_number}*`,
    `Date : ${formatDateFr(sale.sale_date)}`,
    `Client : ${sale.customer_name || 'Client comptoir'}`,
    '',
    ...lines,
    '',
    sale.discount_amount > 0 ? `Remise : -${formatMoney(sale.discount_amount, currency)}` : '',
    `*Total : ${formatMoney(sale.total_amount, currency)}*`,
    `Réglé (${sale.payment_method}) : ${formatMoney(sale.paid_amount, currency)}`,
    sale.balance_due > 0
      ? `*Reste à payer : ${formatMoney(sale.balance_due, currency)}*`
      : 'Statut : Soldée — Merci pour votre confiance !',
    invoiceUrl ? `\nConsulter / imprimer la facture en ligne :\n${invoiceUrl}` : '',
  ].filter((x) => x !== '');

  return parts.join('\n');
}

export function buildCustomerReminderWhatsAppMessage(
  customer: Customer,
  currency: string,
  storeName?: string
): string {
  const shop = storeName || 'notre poissonnerie';
  if ((customer.balance_due || 0) > 0) {
    return [
      `Bonjour ${customer.name},`,
      `Petit rappel amical de *${shop}* concernant votre solde en cours de *${formatMoney(customer.balance_due, currency)}*.`,
      `N'hésitez pas à nous confirmer votre passage ou règlement (Espèces / Mobile Money).`,
      `Merci pour votre fidélité !`,
    ].join('\n');
  }
  return [
    `Bonjour ${customer.name},`,
    `L'équipe de *${shop}* espère que tout va bien !`,
    `Nos chambres froides sont approvisionnées — contactez-nous si vous souhaitez passer une commande aujourd'hui.`,
  ].join('\n');
}

export function buildDailySummaryWhatsAppMessage(
  kpis: DashboardData['kpis'],
  currency: string,
  storeName?: string
): string {
  const todayStr = formatDateFr(new Date().toISOString().slice(0, 10));
  return [
    `*Bilan ${storeName || 'FrigoGest'} — ${todayStr}*`,
    `• Ventes du jour : ${formatMoney(kpis.todayRevenue, currency)}`,
    `• CA du mois : ${formatMoney(kpis.monthRevenue, currency)}`,
    `• Bénéfice net estimé : ${formatMoney(kpis.netProfit, currency)}`,
    `• Stock chambre froide : ${formatKg(kpis.totalStockKg)} (${formatMoney(kpis.stockValue, currency)})`,
    `• Créances clients à recouvrer : ${formatMoney(kpis.customerReceivables, currency)}`,
    `• Alertes stock : ${kpis.outOfStockCount} rupture(s), ${kpis.lowStockCount} sous seuil`,
  ].join('\n');
}

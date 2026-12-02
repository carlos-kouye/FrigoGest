import { useEffect, useState } from 'react';
import { CheckSquare, CreditCard, Edit3, FileText, Plus, Truck, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch, formatDateFr, formatKg, formatMoney } from '../api/client.ts';
import type { Order, Product, Supplier, SupplierPayment } from '../types.ts';
import { useToast } from './Toast.tsx';

interface OrdersModuleProps {
  currency: string;
  canManage: boolean;
}

interface OrderLineDraft {
  productId: number;
  cartonsOrdered: number;
  kgPerCarton: number;
  extraKg: number;
  sachetsQty: number;
  purchasePriceCarton: number;
  salePriceKg: number;
  salePriceCarton: number;
}

export function OrdersModule({ currency, canManage }: OrdersModuleProps) {
  const toast = useToast();
  const [tab, setTab] = useState<'orders' | 'suppliers'>('orders');
  const [orders, setOrders] = useState<Order[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<SupplierPayment[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  // Order creation modal
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [orderDate, setOrderDate] = useState(new Date().toISOString().slice(0, 10));
  const [expectedDate, setExpectedDate] = useState('');
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<OrderLineDraft[]>([]);
  const [orderError, setOrderError] = useState('');

  // Supplier create / edit modal
  const [showSupModal, setShowSupModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supForm, setSupForm] = useState({ name: '', phone: '', email: '', notes: '' });
  const [supError, setSupError] = useState('');

  // Supplier Payment modal
  const [paySupplier, setPaySupplier] = useState<Supplier | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Virement bancaire');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payNotes, setPayNotes] = useState('');
  const [payError, setPayError] = useState('');

  // Supplier Ledger modal
  const [ledgerSupplier, setLedgerSupplier] = useState<Supplier | null>(null);
  const [ledgerData, setLedgerData] = useState<{
    supplier: Supplier;
    orders: Order[];
    payments: SupplierPayment[];
  } | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(false);

  // Receive modal
  const [receivingOrder, setReceivingOrder] = useState<Order | null>(null);
  const [receiveDate, setReceiveDate] = useState(new Date().toISOString().slice(0, 10));
  const [receivedQtys, setReceivedQtys] = useState<Record<number, string>>({});
  const [receiveError, setReceiveError] = useState('');

  async function loadAll() {
    setLoading(true);
    try {
      const [oRes, sRes, pRes] = await Promise.all([
        apiFetch<{ orders: Order[] }>('/orders'),
        apiFetch<{ suppliers: Supplier[]; payments: SupplierPayment[] }>('/suppliers'),
        apiFetch<{ products: Product[] }>('/products'),
      ]);
      setOrders(oRes.orders);
      setSuppliers(sRes.suppliers);
      setSupplierPayments(sRes.payments || []);
      const active = pRes.products.filter((p) => p.status === 'active');
      setProducts(active);
      if (sRes.suppliers.length > 0 && !supplierId) {
        setSupplierId(String(sRes.suppliers[0].id));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function openNewOrder() {
    setOrderError('');
    setPaidAmountInput('');
    setNotes('');
    if (products.length > 0) {
      const p = products[0];
      setLines([
        {
          productId: p.id,
          cartonsOrdered: 5,
          kgPerCarton: p.kg_per_carton || 20,
          extraKg: 0,
          sachetsQty: 0,
          purchasePriceCarton: Math.round(p.purchase_price_kg * (p.kg_per_carton || 20)),
          salePriceKg: p.sale_price_kg,
          salePriceCarton: p.sale_price_carton,
        },
      ]);
    }
    setShowOrderModal(true);
  }

  function addLine() {
    if (products.length === 0) return;
    const p = products[0];
    setLines([
      ...lines,
      {
        productId: p.id,
        cartonsOrdered: 1,
        kgPerCarton: p.kg_per_carton || 20,
        extraKg: 0,
        sachetsQty: 0,
        purchasePriceCarton: Math.round(p.purchase_price_kg * (p.kg_per_carton || 20)),
        salePriceKg: p.sale_price_kg,
        salePriceCarton: p.sale_price_carton,
      },
    ]);
  }

  function updateLineProduct(idx: number, prodId: number) {
    const p = products.find((x) => x.id === prodId);
    if (!p) return;
    const next = [...lines];
    next[idx] = {
      ...next[idx],
      productId: prodId,
      kgPerCarton: p.kg_per_carton || 20,
      purchasePriceCarton: Math.round(p.purchase_price_kg * (p.kg_per_carton || 20)),
      salePriceKg: p.sale_price_kg,
      salePriceCarton: p.sale_price_carton,
    };
    setLines(next);
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setOrderError('');
    try {
      await apiFetch('/orders', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: supplierId ? Number(supplierId) : null,
          orderDate,
          expectedDate,
          paidAmount: paidAmountInput !== '' ? Number(paidAmountInput) : undefined,
          notes,
          items: lines,
        }),
      });
      setShowOrderModal(false);
      toast.success('Commande fournisseur enregistrée.');
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur création commande.';
      setOrderError(msg);
      toast.error(msg);
    }
  }

  function openNewSupplier() {
    setEditingSupplier(null);
    setSupError('');
    setSupForm({ name: '', phone: '', email: '', notes: '' });
    setShowSupModal(true);
  }

  function openEditSupplier(s: Supplier) {
    setEditingSupplier(s);
    setSupError('');
    setSupForm({ name: s.name, phone: s.phone || '', email: s.email || '', notes: s.notes || '' });
    setShowSupModal(true);
  }

  async function handleSaveSupplier(e: React.FormEvent) {
    e.preventDefault();
    setSupError('');
    if (!supForm.name.trim()) return;
    try {
      if (editingSupplier) {
        await apiFetch(`/suppliers/${editingSupplier.id}`, {
          method: 'PUT',
          body: JSON.stringify(supForm),
        });
        toast.success('Fournisseur mis à jour.');
      } else {
        const res = await apiFetch<{ supplier: Supplier }>('/suppliers', {
          method: 'POST',
          body: JSON.stringify(supForm),
        });
        setSupplierId(String(res.supplier.id));
        toast.success('Nouveau fournisseur ajouté.');
      }
      setShowSupModal(false);
      setSupForm({ name: '', phone: '', email: '', notes: '' });
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur enregistrement fournisseur.';
      setSupError(msg);
      toast.error(msg);
    }
  }

  async function openSupplierLedger(s: Supplier) {
    setLedgerSupplier(s);
    setLedgerLoading(true);
    setLedgerData(null);
    try {
      const res = await apiFetch<{
        supplier: Supplier;
        orders: Order[];
        payments: SupplierPayment[];
      }>(`/suppliers/${s.id}/ledger`);
      setLedgerData(res);
    } finally {
      setLedgerLoading(false);
    }
  }

  async function handleRecordSupplierPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!paySupplier) return;
    setPayError('');
    try {
      await apiFetch(`/suppliers/${paySupplier.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(payAmount),
          paymentMethod: payMethod,
          paymentDate: payDate,
          notes: payNotes || 'Règlement fournisseur',
        }),
      });
      const targetId = paySupplier.id;
      setPaySupplier(null);
      setPayAmount('');
      setPayNotes('');
      toast.success('Règlement fournisseur enregistré.');
      await loadAll();
      if (ledgerSupplier && ledgerSupplier.id === targetId) {
        await openSupplierLedger(ledgerSupplier);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur règlement fournisseur.';
      setPayError(msg);
      toast.error(msg);
    }
  }

  function openReceiveModal(order: Order) {
    setReceivingOrder(order);
    setReceiveError('');
    setReceiveDate(new Date().toISOString().slice(0, 10));
    const map: Record<number, string> = {};
    for (const item of order.items) {
      const remaining = Math.max(0, item.total_kg_ordered - item.qty_kg_received);
      map[item.id] = String(remaining);
    }
    setReceivedQtys(map);
  }

  async function handleReceiveOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!receivingOrder) return;
    setReceiveError('');
    try {
      await apiFetch(`/orders/${receivingOrder.id}/receive`, {
        method: 'POST',
        body: JSON.stringify({
          receivedDate: receiveDate,
          items: receivingOrder.items.map((item) => ({
            itemId: item.id,
            qtyKgReceived: Number(receivedQtys[item.id] ?? 0),
          })),
        }),
      });
      setReceivingOrder(null);
      toast.success('Réception validée et stock mis à jour.');
      await loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur réception.';
      setReceiveError(msg);
      toast.error(msg);
    }
  }

  const draftTotal = lines.reduce((sum, l) => {
    const lineCost = l.cartonsOrdered * l.purchasePriceCarton + l.extraKg * (l.purchasePriceCarton / (l.kgPerCarton || 1));
    return sum + Math.round(lineCost);
  }, 0);

  const totalSupOrdered = suppliers.reduce((s, x) => s + (x.total_ordered_amount || 0), 0);
  const totalSupPaid = suppliers.reduce((s, x) => s + (x.total_paid || 0), 0);
  const totalSupDue = suppliers.reduce((s, x) => s + (x.balance_due || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Commandes & Fournisseurs
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Approvisionnements, contrôle commandé vs reçu en kg, grands livres fournisseurs et suivi des règlements
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('orders')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                tab === 'orders'
                  ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Commandes ({orders.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('suppliers')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                tab === 'suppliers'
                  ? 'bg-white dark:bg-[#0B1F3A] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Fournisseurs & Règlements ({suppliers.length})
            </button>
          </div>

          {canManage && (
            <>
              <button
                type="button"
                onClick={openNewSupplier}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nouveau fournisseur</span>
              </button>
              <button
                type="button"
                onClick={openNewOrder}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#F97316] rounded-lg hover:bg-[#EA580C] inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Nouvelle commande</span>
              </button>
            </>
          )}
        </div>
      </div>

      {tab === 'orders' && (
        <>
          {loading ? (
            <div className="h-48 bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
          ) : orders.length === 0 ? (
            <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Aucune commande d’approvisionnement enregistrée.
            </div>
          ) : (
            <div className="space-y-4">
              {orders.map((order) => (
                <div
                  key={order.id}
                  className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                >
                  <div className="px-6 py-4 bg-slate-50/70 dark:bg-[#11223B] border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#0B1F3A] dark:text-white">
                          {order.order_number}
                        </span>
                        <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                          · {order.supplier_name}
                        </span>
                        <span
                          className={`text-xs font-semibold ${
                            order.status === 'received'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : order.status === 'partial'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-sky-700 dark:text-sky-400'
                          }`}
                        >
                          · {order.status === 'received' ? 'Reçue et stockée' : order.status === 'partial' ? 'Réception partielle' : 'En attente'}
                        </span>
                        {(order.balance_due ?? 0) > 0 && (
                          <span className="text-xs font-semibold text-red-700 dark:text-red-400 font-mono tabular-nums">
                            · Reste dû : {formatMoney(order.balance_due || 0, currency)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        Commandée le {formatDateFr(order.order_date)}
                        {order.expected_date ? ` · Prévue le ${formatDateFr(order.expected_date)}` : ''}
                        {order.received_date ? ` · Reçue le ${formatDateFr(order.received_date)}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <span className="text-xs text-slate-500 dark:text-slate-400 block">Montant total</span>
                        <span className="font-mono text-base font-bold text-[#0B1F3A] dark:text-white tabular-nums">
                          {formatMoney(order.total_amount, currency)}
                        </span>
                      </div>
                      {canManage && (order.status === 'pending' || order.status === 'partial') && (
                        <button
                          type="button"
                          onClick={() => openReceiveModal(order)}
                          className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-600 rounded-lg hover:bg-teal-700 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          <span>Valider réception</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
                    {order.items.map((item) => (
                      <div key={item.id} className="p-4 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">{item.product_name}</span>
                          <span className="font-mono font-bold text-[#0B1F3A] dark:text-white tabular-nums">
                            {formatMoney(item.line_total, currency)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          <span>Cmd : {formatKg(item.total_kg_ordered)} ({item.cartons_ordered} ctn)</span>
                          <span>Reçu : {formatKg(item.qty_kg_received)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                        <tr>
                          <th className="text-left px-6 py-2.5 font-medium">Produit</th>
                          <th className="text-right px-3 py-2.5 font-medium">Cartons × Kg/ctn</th>
                          <th className="text-right px-3 py-2.5 font-medium">Compl. / Sachets</th>
                          <th className="text-right px-3 py-2.5 font-medium">Total commandé</th>
                          <th className="text-right px-3 py-2.5 font-medium">Coût achat / kg</th>
                          <th className="text-right px-3 py-2.5 font-medium">Reçu (kg)</th>
                          <th className="text-right px-3 py-2.5 font-medium">Écart</th>
                          <th className="text-right px-6 py-2.5 font-medium">Montant</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {order.items.map((item) => (
                          <tr key={item.id}>
                            <td className="px-6 py-2.5 font-medium text-slate-900 dark:text-white">{item.product_name}</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {item.cartons_ordered} × {item.kg_per_carton} kg
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                              {item.extra_kg > 0 ? `${item.extra_kg} kg` : '—'} / {item.sachets_qty > 0 ? `${item.sachets_qty} sach.` : '—'}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                              {formatKg(item.total_kg_ordered)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {formatMoney(item.purchase_cost_kg, currency)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {formatKg(item.qty_kg_received)}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                                item.variance_kg < 0
                                  ? 'text-red-700 dark:text-red-400 font-semibold'
                                  : item.variance_kg > 0
                                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {order.status === 'pending' ? '—' : `${item.variance_kg > 0 ? '+' : ''}${item.variance_kg} kg`}
                            </td>
                            <td className="px-6 py-2.5 text-right font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                              {formatMoney(item.line_total, currency)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'suppliers' && (
        <div className="space-y-6">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Fournisseurs actifs</span>
              <span className="mt-1 font-mono text-2xl font-bold text-[#0B1F3A] dark:text-white tabular-nums block">
                {suppliers.length}
              </span>
            </div>
            <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Total achats commandés</span>
              <span className="mt-1 font-mono text-2xl font-bold text-[#0B1F3A] dark:text-white tabular-nums block">
                {formatMoney(totalSupOrdered, currency)}
              </span>
            </div>
            <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Total réglé aux fournisseurs</span>
              <span className="mt-1 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums block">
                {formatMoney(totalSupPaid, currency)}
              </span>
            </div>
            <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Solde restant à régler</span>
              <span className="mt-1 font-mono text-2xl font-bold text-red-700 dark:text-red-400 tabular-nums block">
                {formatMoney(totalSupDue, currency)}
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {suppliers.length === 0 ? (
                <p className="p-6 text-center text-sm text-slate-500 dark:text-slate-400">Aucun fournisseur enregistré.</p>
              ) : (
                suppliers.map((s) => (
                  <div key={s.id} className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm text-[#0B1F3A] dark:text-white">{s.name}</p>
                        <p className="text-slate-500 dark:text-slate-400">{s.phone || 'Sans tél.'}</p>
                      </div>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          (s.balance_due || 0) > 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        Dû : {formatMoney(s.balance_due || 0, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                      <span>{s.orders_count ?? 0} cmd · {formatKg(s.total_kg_received || 0)} reçus</span>
                      <span>Total : {formatMoney(s.total_ordered_amount || 0, currency)}</span>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openSupplierLedger(s)}
                        className="flex-1 py-2 text-xs font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-900/30 border border-sky-200 dark:border-sky-800 rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Suivi</span>
                      </button>
                      {canManage && (s.balance_due || 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPaySupplier(s);
                            setPayAmount(String(s.balance_due || 0));
                            setPayDate(new Date().toISOString().slice(0, 10));
                            setPayError('');
                          }}
                          className="flex-1 py-2 text-xs font-semibold text-white bg-teal-600 rounded-lg inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>Régler</span>
                        </button>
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
                    <th className="text-left px-6 py-3 font-medium">Fournisseur & Contact</th>
                    <th className="text-right px-4 py-3 font-medium">Commandes</th>
                    <th className="text-right px-4 py-3 font-medium">Volume cmd / reçu</th>
                    <th className="text-right px-4 py-3 font-medium">Total acheté</th>
                    <th className="text-right px-4 py-3 font-medium">Réglé</th>
                    <th className="text-right px-4 py-3 font-medium">Solde dû</th>
                    <th className="text-right px-6 py-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {suppliers.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-6 py-3.5">
                        <div className="font-semibold text-slate-900 dark:text-white">{s.name}</div>
                        <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                          {s.phone || 'Sans téléphone'}
                          {s.email ? ` · ${s.email}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        <div>{s.orders_count ?? 0}</div>
                        {s.last_order_date && (
                          <div className="text-[11px] text-slate-400">{formatDateFr(s.last_order_date)}</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatKg(s.total_kg_ordered || 0)} / <strong className="text-slate-900 dark:text-white">{formatKg(s.total_kg_received || 0)}</strong>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {formatMoney(s.total_ordered_amount || 0, currency)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatMoney(s.total_paid || 0, currency)}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right font-mono font-bold tabular-nums ${
                          (s.balance_due || 0) > 0
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {formatMoney(s.balance_due || 0, currency)}
                      </td>
                      <td className="px-6 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openSupplierLedger(s)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-900/30 border border-sky-200 dark:border-sky-800 rounded-lg hover:bg-sky-100 dark:hover:bg-sky-900/50 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Suivi</span>
                          </button>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openEditSupplier(s)}
                              className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-[#0B1F3A] dark:hover:text-white border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
                              title="Modifier fournisseur"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canManage && (s.balance_due || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setPaySupplier(s);
                                setPayAmount(String(s.balance_due || 0));
                                setPayDate(new Date().toISOString().slice(0, 10));
                                setPayError('');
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
                  ))}
                  {suppliers.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-6 py-8 text-center text-slate-500 dark:text-slate-400">
                        Aucun fournisseur enregistré.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {supplierPayments.length > 0 && (
            <div className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 font-display text-sm font-semibold text-[#0B1F3A] dark:text-white">
                Derniers règlements fournisseurs
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {supplierPayments.map((p) => (
                  <div key={p.id} className="px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-mono text-slate-500 dark:text-slate-400">{formatDateFr(p.payment_date)}</span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="font-semibold text-[#0B1F3A] dark:text-white">{p.supplier_name || 'Fournisseur'}</span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="text-slate-600 dark:text-slate-300">{p.notes}</span>
                      <span className="text-slate-500 dark:text-slate-400"> ({p.payment_method})</span>
                    </div>
                    <span className="font-mono font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                      {formatMoney(p.amount, currency)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* New Order Modal */}
      <AnimatePresence>
        {showOrderModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 10 }}
              className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                  Préparer une commande fournisseur
                </h2>
                <button
                  type="button"
                  onClick={() => setShowOrderModal(false)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateOrder} className="mt-4 space-y-5">
                <div className="grid sm:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Fournisseur *</label>
                    <select
                      value={supplierId}
                      onChange={(e) => setSupplierId(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                    >
                      {suppliers.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Date commande</label>
                    <input
                      type="date"
                      value={orderDate}
                      onChange={(e) => setOrderDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Réception prévue</label>
                    <input
                      type="date"
                      value={expectedDate}
                      onChange={(e) => setExpectedDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Montant réglé ({currency})
                    </label>
                    <input
                      type="number"
                      min="0"
                      max={draftTotal}
                      placeholder={`Intégral (${draftTotal})`}
                      value={paidAmountInput}
                      onChange={(e) => setPaidAmountInput(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">Lignes de commande</span>
                    <button
                      type="button"
                      onClick={addLine}
                      className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:text-sky-800 cursor-pointer"
                    >
                      + Ajouter un produit
                    </button>
                  </div>

                  <div className="space-y-3">
                    {lines.map((l, idx) => {
                      const totalKg = l.cartonsOrdered * l.kgPerCarton + l.extraKg;
                      const lineTotal = Math.round(
                        l.cartonsOrdered * l.purchasePriceCarton + l.extraKg * (l.purchasePriceCarton / (l.kgPerCarton || 1))
                      );
                      const costKg = totalKg > 0 ? Math.round(lineTotal / totalKg) : 0;
                      return (
                        <div
                          key={idx}
                          className="p-3.5 bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700 rounded-lg space-y-2"
                        >
                          <div className="grid sm:grid-cols-6 gap-2.5 items-end">
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Produit</label>
                              <select
                                value={l.productId}
                                onChange={(e) => updateLineProduct(idx, Number(e.target.value))}
                                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                              >
                                {products.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Nb cartons</label>
                              <input
                                type="number"
                                min="0"
                                step="0.5"
                                value={l.cartonsOrdered}
                                onChange={(e) => {
                                  const next = [...lines];
                                  next[idx] = { ...l, cartonsOrdered: Number(e.target.value) || 0 };
                                  setLines(next);
                                }}
                                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Kg / carton</label>
                              <input
                                type="number"
                                min="1"
                                step="0.5"
                                value={l.kgPerCarton}
                                onChange={(e) => {
                                  const next = [...lines];
                                  next[idx] = { ...l, kgPerCarton: Number(e.target.value) || 1 };
                                  setLines(next);
                                }}
                                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Prix achat / ctn</label>
                              <input
                                type="number"
                                min="0"
                                value={l.purchasePriceCarton}
                                onChange={(e) => {
                                  const next = [...lines];
                                  next[idx] = { ...l, purchasePriceCarton: Number(e.target.value) || 0 };
                                  setLines(next);
                                }}
                                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Kg compl. / Sach.</label>
                              <div className="flex gap-1">
                                <input
                                  type="number"
                                  min="0"
                                  placeholder="Kg"
                                  value={l.extraKg}
                                  onChange={(e) => {
                                    const next = [...lines];
                                    next[idx] = { ...l, extraKg: Number(e.target.value) || 0 };
                                    setLines(next);
                                  }}
                                  className="w-1/2 px-2 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                                />
                                <input
                                  type="number"
                                  min="0"
                                  placeholder="Sach."
                                  value={l.sachetsQty}
                                  onChange={(e) => {
                                    const next = [...lines];
                                    next[idx] = { ...l, sachetsQty: Number(e.target.value) || 0 };
                                    setLines(next);
                                  }}
                                  className="w-1/2 px-2 py-1.5 text-xs bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                                />
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                            <span className="font-mono tabular-nums">
                              Total : <strong>{totalKg} kg</strong> · Coût calculé : <strong>{formatMoney(costKg, currency)}/kg</strong> · Montant : <strong>{formatMoney(lineTotal, currency)}</strong>
                            </span>
                            {lines.length > 1 && (
                              <button
                                type="button"
                                onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                                className="text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                              >
                                Retirer
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <div className="text-sm font-semibold text-[#0B1F3A] dark:text-white font-mono tabular-nums">
                    Total commande : {formatMoney(draftTotal, currency)}
                  </div>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setShowOrderModal(false)}
                      className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 text-sm font-semibold text-white bg-[#0B1F3A] dark:bg-sky-600 rounded-lg cursor-pointer"
                    >
                      Enregistrer la commande
                    </button>
                  </div>
                </div>
                {orderError && <p className="text-xs text-red-700 dark:text-red-400">{orderError}</p>}
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Receive Order Modal */}
      <AnimatePresence>
        {receivingOrder && (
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
              className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-6"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white flex items-center gap-2">
                  <CheckSquare className="w-5 h-5 text-teal-600 dark:text-teal-400" />
                  <span>Réceptionner {receivingOrder.order_number}</span>
                </h2>
                <button
                  type="button"
                  onClick={() => setReceivingOrder(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                Saisissez les quantités réellement reçues en kilogrammes. Les entrées en stock et les écarts éventuels seront enregistrés automatiquement.
              </p>
              <form onSubmit={handleReceiveOrder} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Date de réception</label>
                  <input
                    type="date"
                    required
                    value={receiveDate}
                    onChange={(e) => setReceiveDate(e.target.value)}
                    className="px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                  />
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {receivingOrder.items.map((item) => (
                    <div key={item.id} className="p-3.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-white">{item.product_name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          Commandé : {item.total_kg_ordered} kg · Déjà reçu : {item.qty_kg_received} kg
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <label className="text-xs text-slate-600 dark:text-slate-300">Reçu (kg) :</label>
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          value={receivedQtys[item.id] ?? '0'}
                          onChange={(e) => setReceivedQtys({ ...receivedQtys, [item.id]: e.target.value })}
                          className="w-24 px-2.5 py-1.5 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono text-right"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {receiveError && (
                  <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg p-2.5">
                    {receiveError}
                  </p>
                )}

                <div className="flex justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setReceivingOrder(null)}
                    className="px-4 py-2 text-sm text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 text-sm font-semibold text-white bg-teal-600 rounded-lg hover:bg-teal-700 cursor-pointer"
                  >
                    Valider et entrer en stock
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Supplier Create/Edit Modal */}
      <AnimatePresence>
        {showSupModal && (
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
              className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                  {editingSupplier ? `Modifier ${editingSupplier.name}` : 'Ajouter un fournisseur'}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowSupModal(false)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleSaveSupplier} className="space-y-3">
                <input
                  type="text"
                  required
                  placeholder="Nom du fournisseur ou armateur *"
                  value={supForm.name}
                  onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    placeholder="Téléphone"
                    value={supForm.phone}
                    onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                    className="px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                  />
                  <input
                    type="email"
                    placeholder="Email"
                    value={supForm.email}
                    onChange={(e) => setSupForm({ ...supForm, email: e.target.value })}
                    className="px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                  />
                </div>
                <input
                  type="text"
                  placeholder="Notes (délais de livraison, port, conditions de paiement...)"
                  value={supForm.notes}
                  onChange={(e) => setSupForm({ ...supForm, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
                {supError && <p className="text-xs text-red-700 dark:text-red-400">{supError}</p>}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowSupModal(false)}
                    className="px-4 py-2 text-sm bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 rounded-lg hover:bg-sky-700 cursor-pointer"
                  >
                    {editingSupplier ? 'Enregistrer' : 'Ajouter fournisseur'}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Supplier Payment Modal */}
      <AnimatePresence>
        {paySupplier && (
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
              className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                  Régler fournisseur : {paySupplier.name}
                </h2>
                <button
                  type="button"
                  onClick={() => setPaySupplier(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleRecordSupplierPayment} className="mt-4 space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                  Solde dû actuel :{' '}
                  <strong className="text-red-700 dark:text-red-400">
                    {formatMoney(paySupplier.balance_due || 0, currency)}
                  </strong>
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">
                      Montant versé ({currency}) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      max={paySupplier.balance_due || 0}
                      required
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">Date règlement</label>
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
                  <label className="block text-xs text-slate-700 dark:text-slate-300 mb-1">Mode de paiement</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                  >
                    <option value="Virement bancaire">Virement bancaire</option>
                    <option value="Espèces">Espèces</option>
                    <option value="Mobile Money">Mobile Money</option>
                    <option value="Chèque">Chèque</option>
                  </select>
                </div>
                <input
                  type="text"
                  placeholder="Note / référence bordereau"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white dark:bg-[#0B172A] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-lg"
                />
                {payError && <p className="text-xs text-red-700 dark:text-red-400">{payError}</p>}
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPaySupplier(null)}
                    className="px-4 py-2 text-sm bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-semibold text-white bg-teal-600 rounded-lg hover:bg-teal-700 cursor-pointer"
                  >
                    Enregistrer règlement
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Supplier Ledger Modal */}
      <AnimatePresence>
        {ledgerSupplier && (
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
              className="bg-white dark:bg-[#0D1A2D] border border-slate-200 dark:border-slate-800 rounded-xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-[#0B1F3A] dark:text-white">
                    Grand livre fournisseur : {ledgerSupplier.name}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {ledgerSupplier.phone || 'Sans téléphone'}
                    {ledgerSupplier.email ? ` · ${ledgerSupplier.email}` : ''}
                    {ledgerSupplier.notes ? ` · ${ledgerSupplier.notes}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {canManage && (ledgerSupplier.balance_due || 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setPaySupplier(ledgerSupplier);
                        setPayAmount(String(ledgerSupplier.balance_due || 0));
                        setPayError('');
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-600 rounded-lg hover:bg-teal-700 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Régler le fournisseur</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLedgerSupplier(null)}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="overflow-y-auto p-6 space-y-6">
                {ledgerLoading || !ledgerData ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
                    Chargement du dossier fournisseur...
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-4">
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700">
                        <span className="text-xs text-slate-500 dark:text-slate-400 block">Total commandé</span>
                        <span className="font-mono text-base font-bold text-[#0B1F3A] dark:text-white tabular-nums">
                          {formatMoney(ledgerSupplier.total_ordered_amount || 0, currency)}
                        </span>
                      </div>
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700">
                        <span className="text-xs text-slate-500 dark:text-slate-400 block">Total payé</span>
                        <span className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {formatMoney(ledgerSupplier.total_paid || 0, currency)}
                        </span>
                      </div>
                      <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#11223B] border border-slate-200 dark:border-slate-700">
                        <span className="text-xs text-slate-500 dark:text-slate-400 block">Reste à régler</span>
                        <span className="font-mono text-base font-bold text-red-700 dark:text-red-400 tabular-nums">
                          {formatMoney(ledgerSupplier.balance_due || 0, currency)}
                        </span>
                      </div>
                    </div>

                    <div>
                      <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white mb-2">
                        Commandes & réceptions ({ledgerData.orders.length})
                      </h3>
                      {ledgerData.orders.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">Aucune commande passée.</p>
                      ) : (
                        <div className="space-y-3">
                          {ledgerData.orders.map((o) => (
                            <div
                              key={o.id}
                              className="border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 text-xs bg-slate-50/50 dark:bg-[#11223B]/60"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700/80">
                                <div>
                                  <span className="font-mono font-bold text-[#0B1F3A] dark:text-white">{o.order_number}</span>
                                  <span className="mx-1.5 text-slate-400">·</span>
                                  <span className="font-mono text-slate-500 dark:text-slate-400">{formatDateFr(o.order_date)}</span>
                                </div>
                                <div className="font-mono tabular-nums flex items-center gap-3">
                                  <span className="font-bold text-slate-900 dark:text-white">
                                    Total : {formatMoney(o.total_amount, currency)}
                                  </span>
                                  {(o.balance_due ?? 0) > 0 ? (
                                    <span className="font-bold text-red-700 dark:text-red-400">
                                      Dû : {formatMoney(o.balance_due || 0, currency)}
                                    </span>
                                  ) : (
                                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">Réglée</span>
                                  )}
                                </div>
                              </div>
                              <div className="mt-2 space-y-1 text-slate-600 dark:text-slate-300">
                                {o.items.map((it) => (
                                  <div key={it.id} className="flex justify-between">
                                    <span>
                                      {it.product_name} · Commandé : {it.total_kg_ordered} kg · Reçu : {it.qty_kg_received} kg
                                    </span>
                                    <span className="font-mono tabular-nums">{formatMoney(it.line_total, currency)}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <h3 className="font-display text-sm font-semibold text-[#0B1F3A] dark:text-white mb-2">
                        Historique des paiements ({ledgerData.payments.length})
                      </h3>
                      {ledgerData.payments.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">Aucun règlement enregistré.</p>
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
                              <span className="font-mono font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                                {formatMoney(p.amount, currency)}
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

import express, { type Response } from 'express';
import { db } from '../db.ts';
import {
  type AuthedRequest,
  parsePublicInvoiceToken,
  requireAuth,
  requirePermission,
  signPublicInvoiceToken,
  verifyPublicInvoiceToken,
} from '../auth.ts';
import { asPositiveNum, asyncHandler, cleanStr, todayISO } from '../lib/helpers.ts';

export const ordersSalesRouter = express.Router();

// ============================================================================
// FOURNISSEURS & COMMANDES / APPROVISIONNEMENTS
// ============================================================================

ordersSalesRouter.get(
  '/suppliers',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const suppliers = await db.all(
      `
      SELECT s.*,
        COALESCE((SELECT COUNT(*) FROM orders o WHERE o.supplier_id = s.id AND o.store_id = s.store_id), 0) as orders_count,
        COALESCE((SELECT SUM(o.total_amount) FROM orders o WHERE o.supplier_id = s.id AND o.store_id = s.store_id), 0) as total_ordered_amount,
        COALESCE((SELECT SUM(o.paid_amount) FROM orders o WHERE o.supplier_id = s.id AND o.store_id = s.store_id), 0) as total_paid,
        COALESCE((SELECT SUM(o.balance_due) FROM orders o WHERE o.supplier_id = s.id AND o.store_id = s.store_id), 0) as balance_due,
        COALESCE((SELECT SUM(oi.total_kg_ordered) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.supplier_id = s.id AND o.store_id = s.store_id), 0) as total_kg_ordered,
        COALESCE((SELECT SUM(oi.qty_kg_received) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.supplier_id = s.id AND o.store_id = s.store_id), 0) as total_kg_received,
        (SELECT MAX(o.order_date) FROM orders o WHERE o.supplier_id = s.id AND o.store_id = s.store_id) as last_order_date
      FROM suppliers s
      WHERE s.store_id = ?
      ORDER BY s.name ASC
      `,
      storeId
    );

    const payments = await db.all(
      `
      SELECT sp.*, s.name as supplier_name
      FROM supplier_payments sp
      JOIN suppliers s ON s.id = sp.supplier_id
      WHERE sp.store_id = ?
      ORDER BY sp.payment_date DESC, sp.id DESC
      LIMIT 100
      `,
      storeId
    );
    res.json({ suppliers, payments });
  })
);

ordersSalesRouter.post(
  '/suppliers',
  requireAuth,
  requirePermission('orders.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const name = cleanStr(req.body?.name, 140);
    const phone = cleanStr(req.body?.phone, 50);
    const email = cleanStr(req.body?.email, 140);
    const notes = cleanStr(req.body?.notes, 300);
    if (!name) {
      res.status(400).json({ error: 'Nom du fournisseur requis.' });
      return;
    }
    const result = await db.run(
      'INSERT INTO suppliers (store_id, name, phone, email, notes) VALUES (?, ?, ?, ?, ?)',
      req.user!.activeStoreId,
      name,
      phone,
      email,
      notes
    );
    const created = await db.get('SELECT * FROM suppliers WHERE id = ?', result.lastInsertRowid);
    res.status(201).json({ supplier: created });
  })
);

ordersSalesRouter.put(
  '/suppliers/:id',
  requireAuth,
  requirePermission('orders.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const id = Number(req.params.id);
    const existing = await db.get('SELECT id FROM suppliers WHERE id = ? AND store_id = ?', id, storeId);
    if (!existing) {
      res.status(404).json({ error: 'Fournisseur introuvable.' });
      return;
    }
    const name = cleanStr(req.body?.name, 140);
    const phone = cleanStr(req.body?.phone, 50);
    const email = cleanStr(req.body?.email, 140);
    const notes = cleanStr(req.body?.notes, 300);
    if (!name) {
      res.status(400).json({ error: 'Nom du fournisseur requis.' });
      return;
    }
    await db.run(
      'UPDATE suppliers SET name = ?, phone = ?, email = ?, notes = ? WHERE id = ? AND store_id = ?',
      name,
      phone,
      email,
      notes,
      id,
      storeId
    );
    const updated = await db.get('SELECT * FROM suppliers WHERE id = ?', id);
    res.json({ supplier: updated });
  })
);

ordersSalesRouter.get(
  '/suppliers/:id/ledger',
  requireAuth,
  requirePermission('orders.view'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const supplierId = Number(req.params.id);
    const supplier = await db.get('SELECT * FROM suppliers WHERE id = ? AND store_id = ?', supplierId, storeId);
    if (!supplier) {
      res.status(404).json({ error: 'Fournisseur introuvable.' });
      return;
    }
    const orders = await db.all<Record<string, unknown>>(
      'SELECT * FROM orders WHERE store_id = ? AND supplier_id = ? ORDER BY order_date DESC, id DESC',
      storeId,
      supplierId
    );
    const itemsList = await db.all<Record<string, unknown>>(
      'SELECT oi.* FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.store_id = ? AND o.supplier_id = ?',
      storeId,
      supplierId
    );
    const itemsByOrder = new Map<number, Record<string, unknown>[]>();
    for (const it of itemsList) {
      const oid = Number(it.order_id);
      const list = itemsByOrder.get(oid) ?? [];
      list.push(it);
      itemsByOrder.set(oid, list);
    }
    const payments = await db.all(
      'SELECT * FROM supplier_payments WHERE store_id = ? AND supplier_id = ? ORDER BY payment_date DESC, id DESC',
      storeId,
      supplierId
    );
    res.json({
      supplier,
      orders: orders.map((o) => ({ ...o, items: itemsByOrder.get(Number(o.id)) ?? [] })),
      payments,
    });
  })
);

ordersSalesRouter.post(
  '/suppliers/:id/payments',
  requireAuth,
  requirePermission('orders.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const supplierId = Number(req.params.id);
    const amount = asPositiveNum(req.body?.amount, 0);
    const paymentMethod = cleanStr(req.body?.paymentMethod, 60) || 'Virement bancaire';
    const paymentDate = cleanStr(req.body?.paymentDate, 20) || todayISO();
    const notes = cleanStr(req.body?.notes, 250) || 'Règlement fournisseur';

    if (amount <= 0) {
      res.status(400).json({ error: 'Montant de règlement invalide.' });
      return;
    }
    const supplier = await db.get<{ id: number; name: string }>(
      'SELECT * FROM suppliers WHERE id = ? AND store_id = ?',
      supplierId,
      storeId
    );
    if (!supplier) {
      res.status(404).json({ error: 'Fournisseur introuvable.' });
      return;
    }

    try {
      const payId = await db.transaction(async (tx) => {
        let remaining = amount;
        const unpaidOrders = await tx.all<{ id: number; paid_amount: number; balance_due: number }>(
          'SELECT id, paid_amount, balance_due FROM orders WHERE supplier_id = ? AND store_id = ? AND balance_due > 0 ORDER BY order_date ASC, id ASC',
          supplierId,
          storeId
        );

        for (const o of unpaidOrders) {
          if (remaining <= 0) break;
          const applied = Math.min(remaining, Number(o.balance_due));
          const nextPaid = Number(o.paid_amount) + applied;
          const nextDue = Number(o.balance_due) - applied;
          const nextStatus = nextDue === 0 ? 'paid' : 'partial';
          await tx.run('UPDATE orders SET paid_amount = ?, balance_due = ?, payment_status = ? WHERE id = ?', nextPaid, nextDue, nextStatus, o.id);
          remaining -= applied;
        }

        const resPay = await tx.run(
          `
          INSERT INTO supplier_payments (store_id, supplier_id, payment_date, amount, payment_method, notes, user_id, user_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `,
          storeId,
          supplierId,
          paymentDate,
          amount,
          paymentMethod,
          notes,
          req.user!.id,
          req.user!.full_name
        );

        await tx.run(
          'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
          storeId,
          req.user!.id,
          req.user!.full_name,
          'SUPPLIER_PAYMENT',
          'supplier',
          String(supplierId),
          `Règlement ${amount} à ${supplier.name}`
        );

        return resPay.lastInsertRowid;
      });

      const payment = await db.get('SELECT * FROM supplier_payments WHERE id = ?', payId);
      res.status(201).json({ payment });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur règlement fournisseur.' });
    }
  })
);

ordersSalesRouter.get(
  '/orders',
  requireAuth,
  requirePermission('orders.view'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const orders = await db.all<Record<string, unknown>>(
      'SELECT * FROM orders WHERE store_id = ? ORDER BY order_date DESC, id DESC',
      storeId
    );
    const itemsList = await db.all<Record<string, unknown>>(
      'SELECT oi.* FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.store_id = ?',
      storeId
    );
    const itemsByOrder = new Map<number, Record<string, unknown>[]>();
    for (const it of itemsList) {
      const oid = Number(it.order_id);
      const list = itemsByOrder.get(oid) ?? [];
      list.push(it);
      itemsByOrder.set(oid, list);
    }

    res.json({
      orders: orders.map((o) => ({
        ...o,
        items: itemsByOrder.get(Number(o.id)) ?? [],
      })),
    });
  })
);

ordersSalesRouter.post(
  '/orders',
  requireAuth,
  requirePermission('orders.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const supplierId = req.body?.supplierId ? Number(req.body.supplierId) : null;
    let supplierName = cleanStr(req.body?.supplierName, 140);
    const orderDate = cleanStr(req.body?.orderDate, 20) || todayISO();
    const expectedDate = cleanStr(req.body?.expectedDate, 20);
    const notes = cleanStr(req.body?.notes, 300);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];

    if (supplierId && !supplierName) {
      const s = await db.get<{ name: string }>('SELECT name FROM suppliers WHERE id = ? AND store_id = ?', supplierId, storeId);
      if (s) supplierName = s.name;
    }
    if (!supplierName) supplierName = 'Fournisseur standard';

    if (items.length === 0) {
      res.status(400).json({ error: 'Ajoutez au moins un produit à la commande.' });
      return;
    }

    const orderNumber = `CMD-${orderDate.slice(0, 4)}-${Math.floor(100 + Math.random() * 900)}${Date.now().toString().slice(-2)}`;

    try {
      const orderId = await db.transaction(async (tx) => {
        const orderRes = await tx.run(
          `
          INSERT INTO orders (store_id, order_number, supplier_id, supplier_name, order_date, expected_date, status, total_amount, paid_amount, balance_due, payment_status, notes, user_id, is_demo)
          VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, 0, 0, 'paid', ?, ?, 0)
          `,
          storeId,
          orderNumber,
          supplierId,
          supplierName,
          orderDate,
          expectedDate,
          notes,
          req.user!.id
        );

        const oid = orderRes.lastInsertRowid;
        let totalAmount = 0;

        for (const raw of items) {
          const productId = Number(raw.productId);
          const prod = await tx.get<{
            id: number;
            name: string;
            default_packaging: string;
            kg_per_carton: number;
            sale_price_kg: number;
            sale_price_carton: number;
          }>('SELECT * FROM products WHERE id = ? AND store_id = ?', productId, storeId);

          if (!prod) {
            throw new Error(`Produit #${productId} introuvable.`);
          }

          const cartonsOrdered = asPositiveNum(raw.cartonsOrdered, 0);
          const kgPerCarton = asPositiveNum(raw.kgPerCarton, prod.kg_per_carton) || Number(prod.kg_per_carton) || 20;
          const extraKg = asPositiveNum(raw.extraKg, 0);
          const sachetsQty = asPositiveNum(raw.sachetsQty, 0);
          const totalKgOrdered = Number((cartonsOrdered * kgPerCarton + extraKg).toFixed(3));
          if (totalKgOrdered <= 0) {
            throw new Error(`Quantité invalide pour ${prod.name}.`);
          }

          const purchasePriceCarton = asPositiveNum(raw.purchasePriceCarton, 0);
          const lineTotal =
            raw.lineTotal !== undefined && Number(raw.lineTotal) > 0
              ? asPositiveNum(raw.lineTotal, 0)
              : Math.round(cartonsOrdered * purchasePriceCarton + extraKg * (purchasePriceCarton / kgPerCarton));
          const purchaseCostKg = totalKgOrdered > 0 ? Math.round(lineTotal / totalKgOrdered) : 0;
          const salePriceKg = asPositiveNum(raw.salePriceKg, prod.sale_price_kg);
          const salePriceCarton = asPositiveNum(raw.salePriceCarton, prod.sale_price_carton);

          totalAmount += lineTotal;
          await tx.run(
            `
            INSERT INTO order_items (
              order_id, product_id, product_name, packaging_label, cartons_ordered, kg_per_carton,
              extra_kg, sachets_qty, total_kg_ordered, purchase_price_carton, purchase_cost_kg,
              sale_price_kg, sale_price_carton, line_total, qty_kg_received, variance_kg
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
            `,
            oid,
            prod.id,
            prod.name,
            cleanStr(raw.packagingLabel, 60) || prod.default_packaging,
            cartonsOrdered,
            kgPerCarton,
            extraKg,
            sachetsQty,
            totalKgOrdered,
            purchasePriceCarton,
            purchaseCostKg,
            salePriceKg,
            salePriceCarton,
            lineTotal
          );
        }

        const paidAmount =
          req.body?.paidAmount !== undefined && req.body?.paidAmount !== ''
            ? Math.min(totalAmount, asPositiveNum(req.body.paidAmount, totalAmount))
            : totalAmount;
        const balanceDue = Math.max(0, totalAmount - paidAmount);
        const paymentStatus = balanceDue === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'credit';

        await tx.run(
          'UPDATE orders SET total_amount = ?, paid_amount = ?, balance_due = ?, payment_status = ? WHERE id = ?',
          totalAmount,
          paidAmount,
          balanceDue,
          paymentStatus,
          oid
        );

        await tx.run(
          'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
          storeId,
          req.user!.id,
          req.user!.full_name,
          'CREATE_ORDER',
          'order',
          String(oid),
          `Commande ${orderNumber} (${totalAmount})`
        );

        return oid;
      });

      const order = await db.get<Record<string, unknown>>('SELECT * FROM orders WHERE id = ?', orderId);
      const savedItems = await db.all('SELECT * FROM order_items WHERE order_id = ?', orderId);
      res.status(201).json({ order: { ...order, items: savedItems } });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur création commande.' });
    }
  })
);

ordersSalesRouter.post(
  '/orders/:id/receive',
  requireAuth,
  requirePermission('orders.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const orderId = Number(req.params.id);
    const receivedDate = cleanStr(req.body?.receivedDate, 20) || todayISO();
    const receivedItems = Array.isArray(req.body?.items) ? req.body.items : [];

    const order = await db.get<{ id: number; order_number: string; status: string }>(
      'SELECT * FROM orders WHERE id = ? AND store_id = ?',
      orderId,
      storeId
    );
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    if (order.status === 'received' || order.status === 'cancelled') {
      res.status(400).json({ error: 'Cette commande a déjà été clôturée.' });
      return;
    }

    const dbItems = await db.all<{
      id: number;
      product_id: number;
      product_name: string;
      total_kg_ordered: number;
      purchase_cost_kg: number;
      sale_price_kg: number;
      sale_price_carton: number;
      qty_kg_received: number;
    }>('SELECT * FROM order_items WHERE order_id = ?', orderId);

    const qtyMap = new Map<number, number>();
    for (const ri of receivedItems) {
      qtyMap.set(Number(ri.itemId), asPositiveNum(ri.qtyKgReceived, 0));
    }

    try {
      await db.transaction(async (tx) => {
        let anyPartial = false;

        for (const item of dbItems) {
          const qtyReceivedNow = qtyMap.has(item.id)
            ? qtyMap.get(item.id)!
            : Math.max(0, Number(item.total_kg_ordered) - Number(item.qty_kg_received));
          const totalReceived = Number(item.qty_kg_received) + qtyReceivedNow;
          const variance = Number((totalReceived - Number(item.total_kg_ordered)).toFixed(3));
          if (totalReceived < Number(item.total_kg_ordered)) anyPartial = true;

          await tx.run('UPDATE order_items SET qty_kg_received = ?, variance_kg = ? WHERE id = ?', totalReceived, variance, item.id);

          if (qtyReceivedNow > 0) {
            const prod = await tx.get<{
              id: number;
              stock_kg: number;
              purchase_price_kg: number;
              sale_price_kg: number;
            }>('SELECT * FROM products WHERE id = ? AND store_id = ?', item.product_id, storeId);

            if (!prod) continue;

            const beforeKg = Number(prod.stock_kg);
            const afterKg = beforeKg + qtyReceivedNow;
            const itemCostKg = Number(item.purchase_cost_kg);
            const nextCost =
              itemCostKg > 0
                ? beforeKg > 0
                  ? Math.round(((beforeKg * Number(prod.purchase_price_kg)) + qtyReceivedNow * itemCostKg) / afterKg)
                  : itemCostKg
                : Number(prod.purchase_price_kg);

            await tx.run(
              'UPDATE products SET stock_kg = ?, purchase_price_kg = ?, sale_price_kg = ?, sale_price_carton = ? WHERE id = ?',
              afterKg,
              nextCost,
              Number(item.sale_price_kg) > 0 ? item.sale_price_kg : prod.sale_price_kg,
              Number(item.sale_price_carton) > 0 ? item.sale_price_carton : 0,
              prod.id
            );

            await tx.run(
              `
              INSERT INTO stock_movements (
                store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
                quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
                stock_before_kg, stock_after_kg, motif, reference_id, user_id, user_name, is_demo
              ) VALUES (?, ?, ?, 'entry', ?, 'kg', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 0)
              `,
              storeId,
              receivedDate,
              prod.id,
              qtyReceivedNow,
              qtyReceivedNow,
              qtyReceivedNow,
              itemCostKg || nextCost,
              item.sale_price_kg || prod.sale_price_kg,
              qtyReceivedNow * (itemCostKg || nextCost),
              beforeKg,
              afterKg,
              `Réception commande ${order.order_number}${variance !== 0 ? ` (écart ${variance > 0 ? '+' : ''}${variance} kg)` : ''}`,
              order.order_number,
              req.user!.id,
              req.user!.full_name
            );
          }
        }

        const nextStatus = anyPartial ? 'partial' : 'received';
        await tx.run('UPDATE orders SET status = ?, received_date = ? WHERE id = ?', nextStatus, receivedDate, orderId);
        await tx.run(
          'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
          storeId,
          req.user!.id,
          req.user!.full_name,
          'RECEIVE_ORDER',
          'order',
          String(orderId),
          `Réception commande ${order.order_number} -> ${nextStatus}`
        );
      });

      const updatedOrder = await db.get<Record<string, unknown>>('SELECT * FROM orders WHERE id = ?', orderId);
      const updatedItems = await db.all('SELECT * FROM order_items WHERE order_id = ?', orderId);
      res.json({ order: { ...updatedOrder, items: updatedItems } });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur réception commande.' });
    }
  })
);

// ============================================================================
// CAISSE & VENTES (POS)
// ============================================================================

ordersSalesRouter.get(
  '/payment-methods',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const methods = await db.all('SELECT * FROM payment_methods WHERE store_id = ? AND is_active = 1 ORDER BY id ASC', req.user!.activeStoreId);
    res.json({ paymentMethods: methods });
  })
);

ordersSalesRouter.get(
  '/sales',
  requireAuth,
  requirePermission('sales.view'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const sales = await db.all<Record<string, unknown>>('SELECT * FROM sales WHERE store_id = ? ORDER BY sale_date DESC, id DESC LIMIT 200', storeId);
    const saleItems = await db.all<Record<string, unknown>>(
      'SELECT si.* FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.store_id = ?',
      storeId
    );
    const itemsBySale = new Map<number, Record<string, unknown>[]>();
    for (const si of saleItems) {
      const sid = Number(si.sale_id);
      const list = itemsBySale.get(sid) ?? [];
      list.push(si);
      itemsBySale.set(sid, list);
    }

    res.json({
      sales: sales.map((s) => ({
        ...s,
        invoice_token: signPublicInvoiceToken(Number(s.id), storeId, String(s.receipt_number || '')),
        items: itemsBySale.get(Number(s.id)) ?? [],
      })),
    });
  })
);

ordersSalesRouter.post(
  '/sales',
  requireAuth,
  requirePermission('sales.pos'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const saleDate = cleanStr(req.body?.saleDate, 20) || todayISO();
    const customerId = req.body?.customerId ? Number(req.body.customerId) : null;
    let customerName = cleanStr(req.body?.customerName, 140) || 'Client comptoir';
    const paymentMethod = cleanStr(req.body?.paymentMethod, 60) || 'Espèces';
    const discountAmount = asPositiveNum(req.body?.discountAmount, 0);
    const notes = cleanStr(req.body?.notes, 300);
    const items = Array.isArray(req.body?.items) ? req.body.items : [];

    if (items.length === 0) {
      res.status(400).json({ error: 'Le panier de vente est vide.' });
      return;
    }

    if (customerId) {
      const cust = await db.get<{ name: string }>('SELECT name FROM customers WHERE id = ? AND store_id = ?', customerId, storeId);
      if (cust) customerName = cust.name;
    }

    const receiptNumber = `VNT-${saleDate.replace(/-/g, '').slice(2)}-${Date.now().toString().slice(-4)}`;

    try {
      const saleId = await db.transaction(async (tx) => {
        let subtotal = 0;
        const preparedLines: {
          productId: number;
          productName: string;
          qtyInput: number;
          unitLabel: string;
          qtyKg: number;
          unitPriceSold: number;
          unitCostKg: number;
          lineTotal: number;
          lineCost: number;
          lineProfit: number;
          stockBefore: number;
          stockAfter: number;
        }[] = [];

        for (const raw of items) {
          const productId = Number(raw.productId);
          const prod = await tx.get<{
            id: number;
            name: string;
            stock_kg: number;
            purchase_price_kg: number;
            sale_price_kg: number;
          }>('SELECT * FROM products WHERE id = ? AND store_id = ?', productId, storeId);
          if (!prod) throw new Error(`Produit #${productId} introuvable.`);

          const qtyInput = asPositiveNum(raw.quantityInput, 0);
          const unitLabel = cleanStr(raw.unitLabel, 60) || 'kg';
          const weightPerUnitKg = asPositiveNum(raw.weightPerUnitKg, 1) || 1;
          const qtyKg = Number((qtyInput * weightPerUnitKg).toFixed(3));
          if (qtyKg <= 0) throw new Error(`Quantité invalide pour ${prod.name}.`);

          const stockKg = Number(prod.stock_kg);
          if (stockKg < qtyKg) {
            throw new Error(`Stock insuffisant pour ${prod.name} (disponible : ${stockKg.toFixed(2)} kg).`);
          }

          const unitPriceSold = asPositiveNum(raw.unitPrice, Number(prod.sale_price_kg) * weightPerUnitKg);
          const lineTotal = Math.round(qtyInput * unitPriceSold);
          const lineCost = Math.round(qtyKg * Number(prod.purchase_price_kg));
          const lineProfit = lineTotal - lineCost;

          subtotal += lineTotal;
          preparedLines.push({
            productId: prod.id,
            productName: prod.name,
            qtyInput,
            unitLabel,
            qtyKg,
            unitPriceSold,
            unitCostKg: Number(prod.purchase_price_kg),
            lineTotal,
            lineCost,
            lineProfit,
            stockBefore: stockKg,
            stockAfter: Number((stockKg - qtyKg).toFixed(3)),
          });
        }

        const totalAmount = Math.max(0, subtotal - discountAmount);
        const paidAmountRaw = req.body?.paidAmount !== undefined ? asPositiveNum(req.body.paidAmount, totalAmount) : totalAmount;
        const paidAmount = Math.min(totalAmount, paidAmountRaw);
        const balanceDue = Math.max(0, totalAmount - paidAmount);
        const paymentStatus = balanceDue === 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'credit';

        if (balanceDue > 0 && !customerId) {
          throw new Error('Veuillez sélectionner un client enregistré pour valider une vente à crédit ou paiement partiel.');
        }

        const saleRes = await tx.run(
          `
          INSERT INTO sales (
            store_id, receipt_number, sale_date, customer_id, customer_name, payment_method,
            subtotal, discount_amount, total_amount, paid_amount, balance_due, payment_status,
            notes, user_id, user_name, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
          `,
          storeId,
          receiptNumber,
          saleDate,
          customerId,
          customerName,
          paymentMethod,
          subtotal,
          discountAmount,
          totalAmount,
          paidAmount,
          balanceDue,
          paymentStatus,
          notes,
          req.user!.id,
          req.user!.full_name
        );
        const sid = saleRes.lastInsertRowid;

        for (const line of preparedLines) {
          await tx.run(
            `
            INSERT INTO sale_items (sale_id, product_id, product_name, quantity_input, unit_label, quantity_kg, unit_price_sold, unit_cost_kg, line_total, line_cost, line_profit)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `,
            sid,
            line.productId,
            line.productName,
            line.qtyInput,
            line.unitLabel,
            line.qtyKg,
            line.unitPriceSold,
            line.unitCostKg,
            line.lineTotal,
            line.lineCost,
            line.lineProfit
          );
          await tx.run('UPDATE products SET stock_kg = ? WHERE id = ? AND store_id = ?', line.stockAfter, line.productId, storeId);
          await tx.run(
            `
            INSERT INTO stock_movements (
              store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
              quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
              stock_before_kg, stock_after_kg, motif, reference_id, user_id, user_name, is_demo
            ) VALUES (?, ?, ?, 'sale', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
            `,
            storeId,
            saleDate,
            line.productId,
            line.qtyInput,
            line.unitLabel,
            line.qtyKg,
            -line.qtyKg,
            line.unitCostKg,
            Math.round(line.lineTotal / line.qtyKg),
            line.lineCost,
            line.lineTotal,
            line.stockBefore,
            line.stockAfter,
            `Vente ${receiptNumber} (${customerName})`,
            receiptNumber,
            req.user!.id,
            req.user!.full_name
          );
        }

        await tx.run(
          'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
          storeId,
          req.user!.id,
          req.user!.full_name,
          'CREATE_SALE',
          'sale',
          String(sid),
          `Vente ${receiptNumber} : ${totalAmount} FCFA (${paymentStatus})`
        );

        return sid;
      });

      const sale = await db.get<Record<string, unknown>>('SELECT * FROM sales WHERE id = ?', saleId);
      const savedItems = await db.all('SELECT * FROM sale_items WHERE sale_id = ?', saleId);
      const invoiceToken = sale
        ? signPublicInvoiceToken(Number(sale.id), storeId, String(sale.receipt_number || ''))
        : undefined;
      res.status(201).json({ sale: { ...sale, invoice_token: invoiceToken, items: savedItems } });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur lors de la vente.' });
    }
  })
);

// ============================================================================
// CLIENTS & CRÉDITS
// ============================================================================

ordersSalesRouter.get(
  '/customers',
  requireAuth,
  requirePermission('customers.view'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const customers = await db.all(
      `
      SELECT c.*,
        COALESCE((SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id AND s.store_id = c.store_id), 0) as sales_count,
        COALESCE((SELECT COUNT(*) FROM sales s WHERE s.customer_id = c.id AND s.store_id = c.store_id AND s.balance_due > 0), 0) as credit_sales_count,
        COALESCE((SELECT SUM(s.total_amount) FROM sales s WHERE s.customer_id = c.id AND s.store_id = c.store_id), 0) as total_purchases,
        COALESCE((SELECT SUM(s.paid_amount) FROM sales s WHERE s.customer_id = c.id AND s.store_id = c.store_id), 0) as paid_on_sales,
        COALESCE((SELECT SUM(s.balance_due) FROM sales s WHERE s.customer_id = c.id AND s.store_id = c.store_id), 0) as balance_due
      FROM customers c
      WHERE c.store_id = ?
      ORDER BY balance_due DESC, c.name ASC
      `,
      storeId
    );

    const payments = await db.all(
      `
      SELECT cp.*, c.name as customer_name
      FROM customer_payments cp
      JOIN customers c ON c.id = cp.customer_id
      WHERE cp.store_id = ?
      ORDER BY cp.payment_date DESC, cp.id DESC
      LIMIT 100
      `,
      storeId
    );

    res.json({ customers, payments });
  })
);

ordersSalesRouter.post(
  '/customers',
  requireAuth,
  requirePermission('customers.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const name = cleanStr(req.body?.name, 140);
    const phone = cleanStr(req.body?.phone, 50);
    const email = cleanStr(req.body?.email, 140);
    const address = cleanStr(req.body?.address, 200);
    const creditLimit = asPositiveNum(req.body?.creditLimit, 0);
    const discountPercent = Math.min(50, asPositiveNum(req.body?.discountPercent, 0));
    const loyaltyTier = cleanStr(req.body?.loyaltyTier, 40) || 'Standard';
    const notes = cleanStr(req.body?.notes, 300);

    if (!name) {
      res.status(400).json({ error: 'Le nom du client est requis.' });
      return;
    }

    const result = await db.run(
      'INSERT INTO customers (store_id, name, phone, email, address, credit_limit, discount_percent, loyalty_tier, notes, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)',
      req.user!.activeStoreId,
      name,
      phone,
      email,
      address,
      creditLimit,
      discountPercent,
      loyaltyTier,
      notes
    );
    const created = await db.get('SELECT * FROM customers WHERE id = ?', result.lastInsertRowid);
    res.status(201).json({ customer: created });
  })
);

ordersSalesRouter.put(
  '/customers/:id',
  requireAuth,
  requirePermission('customers.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const customerId = Number(req.params.id);
    const existing = await db.get('SELECT id FROM customers WHERE id = ? AND store_id = ?', customerId, storeId);
    if (!existing) {
      res.status(404).json({ error: 'Client introuvable.' });
      return;
    }

    const name = cleanStr(req.body?.name, 140);
    const phone = cleanStr(req.body?.phone, 50);
    const email = cleanStr(req.body?.email, 140);
    const address = cleanStr(req.body?.address, 200);
    const creditLimit = asPositiveNum(req.body?.creditLimit, 0);
    const discountPercent = Math.min(50, asPositiveNum(req.body?.discountPercent, 0));
    const loyaltyTier = cleanStr(req.body?.loyaltyTier, 40) || 'Standard';
    const notes = cleanStr(req.body?.notes, 300);

    if (!name) {
      res.status(400).json({ error: 'Le nom du client est requis.' });
      return;
    }

    await db.run(
      `
      UPDATE customers
      SET name = ?, phone = ?, email = ?, address = ?, credit_limit = ?, discount_percent = ?, loyalty_tier = ?, notes = ?
      WHERE id = ? AND store_id = ?
      `,
      name,
      phone,
      email,
      address,
      creditLimit,
      discountPercent,
      loyaltyTier,
      notes,
      customerId,
      storeId
    );

    const updated = await db.get('SELECT * FROM customers WHERE id = ?', customerId);
    res.json({ customer: updated });
  })
);

ordersSalesRouter.get(
  '/customers/:id/ledger',
  requireAuth,
  requirePermission('customers.view'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const customerId = Number(req.params.id);
    const customer = await db.get('SELECT * FROM customers WHERE id = ? AND store_id = ?', customerId, storeId);
    if (!customer) {
      res.status(404).json({ error: 'Client introuvable.' });
      return;
    }

    const sales = await db.all<Record<string, unknown>>(
      'SELECT * FROM sales WHERE store_id = ? AND customer_id = ? ORDER BY sale_date DESC, id DESC',
      storeId,
      customerId
    );
    const saleItems = await db.all<Record<string, unknown>>(
      'SELECT si.* FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.store_id = ? AND s.customer_id = ?',
      storeId,
      customerId
    );
    const itemsBySale = new Map<number, Record<string, unknown>[]>();
    for (const si of saleItems) {
      const sid = Number(si.sale_id);
      const list = itemsBySale.get(sid) ?? [];
      list.push(si);
      itemsBySale.set(sid, list);
    }

    const payments = await db.all(
      'SELECT * FROM customer_payments WHERE store_id = ? AND customer_id = ? ORDER BY payment_date DESC, id DESC',
      storeId,
      customerId
    );

    res.json({
      customer,
      sales: sales.map((s) => ({
        ...s,
        invoice_token: signPublicInvoiceToken(Number(s.id), storeId, String(s.receipt_number || '')),
        items: itemsBySale.get(Number(s.id)) ?? [],
      })),
      payments,
    });
  })
);

ordersSalesRouter.post(
  '/customers/:id/payments',
  requireAuth,
  requirePermission('customers.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const customerId = Number(req.params.id);
    const amount = asPositiveNum(req.body?.amount, 0);
    const paymentMethod = cleanStr(req.body?.paymentMethod, 60) || 'Espèces';
    const paymentDate = cleanStr(req.body?.paymentDate, 20) || todayISO();
    const notes = cleanStr(req.body?.notes, 250) || 'Règlement créance client';

    if (amount <= 0) {
      res.status(400).json({ error: 'Montant de règlement invalide.' });
      return;
    }

    const customer = await db.get<{ id: number; name: string }>('SELECT * FROM customers WHERE id = ? AND store_id = ?', customerId, storeId);
    if (!customer) {
      res.status(404).json({ error: 'Client introuvable.' });
      return;
    }

    try {
      const payId = await db.transaction(async (tx) => {
        let remainingToAllocate = amount;
        const unpaidSales = await tx.all<{ id: number; paid_amount: number; balance_due: number }>(
          'SELECT id, paid_amount, balance_due FROM sales WHERE customer_id = ? AND store_id = ? AND balance_due > 0 ORDER BY sale_date ASC, id ASC',
          customerId,
          storeId
        );

        for (const s of unpaidSales) {
          if (remainingToAllocate <= 0) break;
          const applied = Math.min(remainingToAllocate, Number(s.balance_due));
          const nextPaid = Number(s.paid_amount) + applied;
          const nextDue = Number(s.balance_due) - applied;
          const nextStatus = nextDue === 0 ? 'paid' : 'partial';
          await tx.run('UPDATE sales SET paid_amount = ?, balance_due = ?, payment_status = ? WHERE id = ?', nextPaid, nextDue, nextStatus, s.id);
          remainingToAllocate -= applied;
        }

        const resPay = await tx.run(
          `
          INSERT INTO customer_payments (store_id, customer_id, payment_date, amount, payment_method, notes, user_id, user_name)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `,
          storeId,
          customerId,
          paymentDate,
          amount,
          paymentMethod,
          notes,
          req.user!.id,
          req.user!.full_name
        );

        await tx.run(
          'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
          storeId,
          req.user!.id,
          req.user!.full_name,
          'CUSTOMER_PAYMENT',
          'customer',
          String(customerId),
          `Règlement ${amount} FCFA par ${customer.name}`
        );

        return resPay.lastInsertRowid;
      });

      const payment = await db.get('SELECT * FROM customer_payments WHERE id = ?', payId);
      res.status(201).json({ payment });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur règlement client.' });
    }
  })
);

// ============================================================================
// FACTURE EN LIGNE PUBLIQUE (LIEN PARTAGEABLE CLIENT)
// ============================================================================

ordersSalesRouter.get(
  '/public/invoices/:token',
  asyncHandler(async (req, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = cleanStr(String(req.params.token || ''), 300);
    const parsed = parsePublicInvoiceToken(token);
    if (!parsed) {
      res.status(404).json({ error: 'Facture introuvable ou lien invalide.' });
      return;
    }

    const sale = await db.get<{
      id: number;
      store_id: number;
      receipt_number: string;
      sale_date: string;
      customer_name: string;
      payment_method: string;
      subtotal: number;
      discount_amount: number;
      total_amount: number;
      paid_amount: number;
      balance_due: number;
      payment_status: 'paid' | 'partial' | 'credit';
      notes: string;
      user_name: string;
    }>(
      `SELECT id, store_id, receipt_number, sale_date, customer_name, payment_method,
              subtotal, discount_amount, total_amount, paid_amount, balance_due,
              payment_status, notes, user_name
       FROM sales
       WHERE id = ? AND store_id = ?`,
      parsed.saleId,
      parsed.storeId
    );

    if (!sale || !verifyPublicInvoiceToken(token, String(sale.receipt_number || ''))) {
      res.status(404).json({ error: 'Facture introuvable ou lien invalide.' });
      return;
    }

    const store = await db.get<{
      name: string;
      address: string;
      phone: string;
      currency: string;
    }>('SELECT name, address, phone, currency FROM stores WHERE id = ?', parsed.storeId);

    const items = await db.all<{
      id: number;
      product_name: string;
      quantity_input: number;
      unit_label: string;
      quantity_kg: number;
      unit_price_sold: number;
      line_total: number;
    }>(
      `SELECT id, product_name, quantity_input, unit_label, quantity_kg, unit_price_sold, line_total
       FROM sale_items
       WHERE sale_id = ?
       ORDER BY id ASC`,
      sale.id
    );

    res.json({
      store: {
        name: store?.name || 'FrigoGest',
        address: store?.address || '',
        phone: store?.phone || '',
        currency: store?.currency || 'FCFA',
      },
      invoice: {
        receipt_number: String(sale.receipt_number),
        sale_date: String(sale.sale_date),
        customer_name: String(sale.customer_name || 'Client comptoir'),
        payment_method: String(sale.payment_method || 'Espèces'),
        subtotal: Number(sale.subtotal) || 0,
        discount_amount: Number(sale.discount_amount) || 0,
        total_amount: Number(sale.total_amount) || 0,
        paid_amount: Number(sale.paid_amount) || 0,
        balance_due: Number(sale.balance_due) || 0,
        payment_status: sale.payment_status,
        notes: String(sale.notes || ''),
        cashier_name: String(sale.user_name || ''),
      },
      items: items.map((it) => ({
        id: Number(it.id),
        product_name: String(it.product_name),
        quantity_input: Number(it.quantity_input),
        unit_label: String(it.unit_label),
        quantity_kg: Number(it.quantity_kg),
        unit_price_sold: Number(it.unit_price_sold),
        line_total: Number(it.line_total),
      })),
    });
  })
);


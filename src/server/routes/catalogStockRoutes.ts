import express, { type Response } from 'express';
import { db } from '../db.ts';
import { type AuthedRequest, logAudit, requireAuth, requirePermission } from '../auth.ts';
import { asNum, asPositiveNum, asyncHandler, checkOrgQuota, cleanStr, todayISO } from '../lib/helpers.ts';

export const catalogStockRouter = express.Router();

// ============================================================================
// DASHBOARD
// ============================================================================

catalogStockRouter.get(
  '/dashboard',
  requireAuth,
  requirePermission('dashboard.view'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const today = todayISO();
    const monthPrefix = today.slice(0, 7);

    const salesTotals = (await db.get<{
      total_revenue: number;
      total_paid_sales: number;
      today_revenue: number;
      month_revenue: number;
    }>(
      `
      SELECT
        COALESCE(SUM(total_amount), 0) as total_revenue,
        COALESCE(SUM(paid_amount), 0) as total_paid_sales,
        COALESCE(SUM(CASE WHEN sale_date = ? THEN total_amount ELSE 0 END), 0) as today_revenue,
        COALESCE(SUM(CASE WHEN substr(sale_date, 1, 7) = ? THEN total_amount ELSE 0 END), 0) as month_revenue
      FROM sales WHERE store_id = ?
      `,
      today,
      monthPrefix,
      storeId
    )) ?? { total_revenue: 0, total_paid_sales: 0, today_revenue: 0, month_revenue: 0 };

    const paymentsRow = (await db.get<{ extra_collected: number }>(
      'SELECT COALESCE(SUM(amount), 0) as extra_collected FROM customer_payments WHERE store_id = ?',
      storeId
    )) ?? { extra_collected: 0 };

    const profitRow = (await db.get<{ total_cogs: number; gross_margin: number }>(
      `
      SELECT
        COALESCE(SUM(si.line_cost), 0) as total_cogs,
        COALESCE(SUM(si.line_profit), 0) as gross_margin
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      WHERE s.store_id = ?
      `,
      storeId
    )) ?? { total_cogs: 0, gross_margin: 0 };

    const expensesRow = (await db.get<{ total_expenses: number; month_expenses: number }>(
      `
      SELECT
        COALESCE(SUM(amount), 0) as total_expenses,
        COALESCE(SUM(CASE WHEN substr(expense_date, 1, 7) = ? THEN amount ELSE 0 END), 0) as month_expenses
      FROM expenses WHERE store_id = ?
      `,
      monthPrefix,
      storeId
    )) ?? { total_expenses: 0, month_expenses: 0 };

    const stockStats = (await db.get<{
      stock_value: number;
      total_stock_kg: number;
      out_of_stock_count: number;
      low_stock_count: number;
      product_count: number;
    }>(
      `
      SELECT
        COALESCE(SUM(stock_kg * purchase_price_kg), 0) as stock_value,
        COALESCE(SUM(stock_kg), 0) as total_stock_kg,
        COALESCE(SUM(CASE WHEN status = 'active' AND stock_kg <= 0 THEN 1 ELSE 0 END), 0) as out_of_stock_count,
        COALESCE(SUM(CASE WHEN status = 'active' AND stock_kg > 0 AND stock_kg <= alert_threshold_kg THEN 1 ELSE 0 END), 0) as low_stock_count,
        COUNT(*) as product_count
      FROM products WHERE store_id = ? AND status = 'active'
      `,
      storeId
    )) ?? { stock_value: 0, total_stock_kg: 0, out_of_stock_count: 0, low_stock_count: 0, product_count: 0 };

    const pendingOrders = (await db.get<{ c: number }>(
      "SELECT COUNT(*) as c FROM orders WHERE store_id = ? AND status IN ('pending', 'partial')",
      storeId
    )) ?? { c: 0 };

    const stockVarRow = (await db.get<{ total_stock_variance_kg: number }>(
      'SELECT COALESCE(SUM(variance_kg), 0) as total_stock_variance_kg FROM stock_movements WHERE store_id = ? AND variance_kg IS NOT NULL',
      storeId
    )) ?? { total_stock_variance_kg: 0 };

    const cashVarRow = (await db.get<{ total_cash_variance: number }>(
      'SELECT COALESCE(SUM(variance_amount), 0) as total_cash_variance FROM cash_variances WHERE store_id = ?',
      storeId
    )) ?? { total_cash_variance: 0 };

    const lossesRow = (await db.get<{ total_losses_kg: number; total_losses_value: number }>(
      `
      SELECT
        COALESCE(SUM(quantity_kg), 0) as total_losses_kg,
        COALESCE(SUM(total_cost), 0) as total_losses_value
      FROM stock_movements
      WHERE store_id = ? AND movement_type IN ('loss', 'damaged')
      `,
      storeId
    )) ?? { total_losses_kg: 0, total_losses_value: 0 };

    const receivablesRow = (await db.get<{ customer_receivables: number }>(
      'SELECT COALESCE(SUM(balance_due), 0) as customer_receivables FROM sales WHERE store_id = ?',
      storeId
    )) ?? { customer_receivables: 0 };

    const lowStockProducts = await db.all(
      `
      SELECT p.id, p.name, p.sku, p.stock_kg, p.alert_threshold_kg, p.kg_per_carton, p.sale_price_kg, c.name as category_name
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.store_id = ? AND p.status = 'active' AND p.stock_kg <= p.alert_threshold_kg
      ORDER BY p.stock_kg ASC
      LIMIT 8
      `,
      storeId
    );

    const recentMovements = await db.all(
      `
      SELECT m.*, p.name as product_name, p.sku as product_sku
      FROM stock_movements m
      JOIN products p ON p.id = m.product_id
      WHERE m.store_id = ?
      ORDER BY m.movement_date DESC, m.id DESC
      LIMIT 10
      `,
      storeId
    );

    const dailySales = await db.all<{ day: string; revenue: number }>(
      `
      SELECT
        sale_date as day,
        COALESCE(SUM(total_amount), 0) as revenue
      FROM sales WHERE store_id = ?
      GROUP BY sale_date
      ORDER BY sale_date DESC
      LIMIT 14
      `,
      storeId
    );

    const dailyProfits = await db.all<{ day: string; profit: number }>(
      `
      SELECT
        s.sale_date as day,
        COALESCE(SUM(si.line_profit), 0) as profit
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      WHERE s.store_id = ?
      GROUP BY s.sale_date
      ORDER BY s.sale_date DESC
      LIMIT 14
      `,
      storeId
    );

    const dailyExpenses = await db.all<{ day: string; expenses: number }>(
      `
      SELECT expense_date as day, COALESCE(SUM(amount), 0) as expenses
      FROM expenses WHERE store_id = ?
      GROUP BY expense_date
      ORDER BY expense_date DESC
      LIMIT 14
      `,
      storeId
    );

    const dayMap = new Map<string, { day: string; revenue: number; profit: number; expenses: number }>();
    for (const r of dailySales) {
      dayMap.set(r.day, { day: r.day, revenue: Number(r.revenue), profit: 0, expenses: 0 });
    }
    for (const p of dailyProfits) {
      const entry = dayMap.get(p.day) ?? { day: p.day, revenue: 0, profit: 0, expenses: 0 };
      entry.profit = Number(p.profit);
      dayMap.set(p.day, entry);
    }
    for (const e of dailyExpenses) {
      const entry = dayMap.get(e.day) ?? { day: e.day, revenue: 0, profit: 0, expenses: 0 };
      entry.expenses = Number(e.expenses);
      dayMap.set(e.day, entry);
    }
    const dailySeries = Array.from(dayMap.values()).sort((a, b) => a.day.localeCompare(b.day));

    res.json({
      kpis: {
        totalRevenue: salesTotals.total_revenue,
        todayRevenue: salesTotals.today_revenue,
        monthRevenue: salesTotals.month_revenue,
        totalCollected: salesTotals.total_paid_sales + paymentsRow.extra_collected,
        totalCogs: profitRow.total_cogs,
        grossMargin: profitRow.gross_margin,
        totalExpenses: expensesRow.total_expenses,
        monthExpenses: expensesRow.month_expenses,
        netProfit: profitRow.gross_margin - expensesRow.total_expenses,
        stockValue: stockStats.stock_value,
        totalStockKg: stockStats.total_stock_kg,
        outOfStockCount: stockStats.out_of_stock_count,
        lowStockCount: stockStats.low_stock_count,
        productCount: stockStats.product_count,
        pendingOrdersCount: pendingOrders.c,
        totalStockVarianceKg: stockVarRow.total_stock_variance_kg,
        totalCashVariance: cashVarRow.total_cash_variance,
        totalLossesKg: lossesRow.total_losses_kg,
        totalLossesValue: lossesRow.total_losses_value,
        customerReceivables: receivablesRow.customer_receivables,
      },
      lowStockProducts,
      recentMovements,
      dailySeries,
    });
  })
);

// ============================================================================
// CATALOGUE PRODUITS, CATÉGORIES, UNITÉS & CONDITIONNEMENTS
// ============================================================================

catalogStockRouter.get(
  '/categories',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const categories = await db.all('SELECT * FROM categories WHERE store_id = ? ORDER BY name ASC', req.user!.activeStoreId);
    res.json({ categories });
  })
);

catalogStockRouter.post(
  '/categories',
  requireAuth,
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const name = cleanStr(req.body?.name, 100);
    const parentId = req.body?.parentId ? Number(req.body.parentId) : null;
    const description = cleanStr(req.body?.description, 250);
    if (!name) {
      res.status(400).json({ error: 'Nom de catégorie requis.' });
      return;
    }
    const resInsert = await db.run(
      'INSERT INTO categories (store_id, name, parent_id, description) VALUES (?, ?, ?, ?)',
      req.user!.activeStoreId,
      name,
      parentId,
      description
    );
    const created = await db.get('SELECT * FROM categories WHERE id = ?', resInsert.lastInsertRowid);
    res.status(201).json({ category: created });
  })
);

catalogStockRouter.delete(
  '/categories/:id',
  requireAuth,
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const id = Number(req.params.id);
    await db.run('UPDATE products SET category_id = NULL WHERE category_id = ? AND store_id = ?', id, req.user!.activeStoreId);
    await db.run('DELETE FROM categories WHERE id = ? AND store_id = ?', id, req.user!.activeStoreId);
    res.json({ ok: true });
  })
);

catalogStockRouter.get(
  '/units',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const units = await db.all('SELECT * FROM units WHERE store_id = ? ORDER BY is_custom ASC, name ASC', req.user!.activeStoreId);
    res.json({ units });
  })
);

catalogStockRouter.post(
  '/units',
  requireAuth,
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const name = cleanStr(req.body?.name, 60);
    const symbol = cleanStr(req.body?.symbol, 20);
    const conversionToKg =
      req.body?.conversionToKg !== null && req.body?.conversionToKg !== '' ? asPositiveNum(req.body?.conversionToKg, 1) : null;
    if (!name || !symbol) {
      res.status(400).json({ error: 'Nom et symbole requis.' });
      return;
    }
    const result = await db.run(
      'INSERT INTO units (store_id, name, symbol, conversion_to_kg, is_custom) VALUES (?, ?, ?, ?, 1)',
      req.user!.activeStoreId,
      name,
      symbol,
      conversionToKg
    );
    const created = await db.get('SELECT * FROM units WHERE id = ?', result.lastInsertRowid);
    res.status(201).json({ unit: created });
  })
);

catalogStockRouter.delete(
  '/units/:id',
  requireAuth,
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    await db.run('DELETE FROM units WHERE id = ? AND store_id = ? AND is_custom = 1', Number(req.params.id), req.user!.activeStoreId);
    res.json({ ok: true });
  })
);

catalogStockRouter.get(
  '/products',
  requireAuth,
  requirePermission('products.view'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const products = await db.all<Record<string, unknown>>(
      `
      SELECT p.*, c.name as category_name
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.store_id = ?
      ORDER BY p.status ASC, p.name ASC
      `,
      storeId
    );

    const allPackagings = await db.all<Record<string, unknown>>(
      `
      SELECT pp.*
      FROM product_packagings pp
      JOIN products p ON p.id = pp.product_id
      WHERE p.store_id = ?
      ORDER BY pp.weight_kg ASC
      `,
      storeId
    );

    const pkgByProd = new Map<number, Record<string, unknown>[]>();
    for (const pkg of allPackagings) {
      const pid = Number(pkg.product_id);
      const list = pkgByProd.get(pid) ?? [];
      list.push(pkg);
      pkgByProd.set(pid, list);
    }

    const enriched = products.map((p) => ({
      ...p,
      packagings: pkgByProd.get(Number(p.id)) ?? [],
    }));
    res.json({ products: enriched });
  })
);

catalogStockRouter.post(
  '/products',
  requireAuth,
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const status = req.body?.status === 'archived' ? 'archived' : 'active';
    if (status === 'active') {
      const quotaErr = await checkOrgQuota(req.user!.organization_id, 'products');
      if (quotaErr) {
        res.status(403).json({ error: quotaErr });
        return;
      }
    }

    const name = cleanStr(req.body?.name, 140);
    const sku = cleanStr(req.body?.sku, 40).toUpperCase() || `PRD-${Date.now().toString().slice(-5)}`;
    const categoryId = req.body?.category_id ? Number(req.body.category_id) : null;
    const description = cleanStr(req.body?.description, 500);
    const imageUrl = cleanStr(req.body?.image_url, 400);
    const variety = cleanStr(req.body?.variety, 80);
    const baseUnit = cleanStr(req.body?.base_unit, 30) || 'kg';
    const defaultPackaging = cleanStr(req.body?.default_packaging, 80) || 'Carton';
    const kgPerCarton = asPositiveNum(req.body?.kg_per_carton, 20) || 20;
    const purchasePriceKg = asPositiveNum(req.body?.purchase_price_kg, 0);
    const salePriceKg = asPositiveNum(req.body?.sale_price_kg, 0);
    const salePriceCarton = asPositiveNum(req.body?.sale_price_carton, salePriceKg * kgPerCarton);
    const initialStockKg = asPositiveNum(req.body?.stock_kg, 0);
    const alertThresholdKg = asPositiveNum(req.body?.alert_threshold_kg, 40);

    if (!name) {
      res.status(400).json({ error: 'Le nom du produit est obligatoire.' });
      return;
    }

    try {
      const productId = await db.transaction(async (tx) => {
        const result = await tx.run(
          `
          INSERT INTO products (
            store_id, name, sku, category_id, description, image_url, variety,
            base_unit, default_packaging, kg_per_carton, purchase_price_kg,
            sale_price_kg, sale_price_carton, stock_kg, alert_threshold_kg, status, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
          `,
          storeId,
          name,
          sku,
          categoryId,
          description,
          imageUrl,
          variety,
          baseUnit,
          defaultPackaging,
          kgPerCarton,
          purchasePriceKg,
          salePriceKg,
          salePriceCarton,
          initialStockKg,
          alertThresholdKg,
          status
        );
        const pid = result.lastInsertRowid;

        const customPackagings = Array.isArray(req.body?.packagings) ? req.body.packagings : [];
        if (customPackagings.length > 0) {
          for (const pkg of customPackagings) {
            const lbl = cleanStr(pkg?.label, 80);
            const unitType = cleanStr(pkg?.unit_type, 40) || 'Unité';
            const weightKg = asPositiveNum(pkg?.weight_kg, 1) || 1;
            const sPrice = asPositiveNum(pkg?.sale_price, salePriceKg * weightKg);
            const pPrice = asPositiveNum(pkg?.purchase_price, purchasePriceKg * weightKg);
            if (lbl) {
              await tx.run(
                'INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price) VALUES (?, ?, ?, ?, ?, ?)',
                pid,
                lbl,
                unitType,
                weightKg,
                sPrice,
                pPrice
              );
            }
          }
        } else {
          await tx.run(
            'INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price) VALUES (?, ?, ?, ?, ?, ?)',
            pid,
            'Kilogramme',
            'kg',
            1,
            salePriceKg,
            purchasePriceKg
          );
          await tx.run(
            'INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price) VALUES (?, ?, ?, ?, ?, ?)',
            pid,
            `${defaultPackaging} ${kgPerCarton} kg`,
            defaultPackaging,
            kgPerCarton,
            salePriceCarton,
            purchasePriceKg * kgPerCarton
          );
        }

        if (initialStockKg > 0) {
          await tx.run(
            `
            INSERT INTO stock_movements (
              store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
              quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
              stock_before_kg, stock_after_kg, motif, reference_id, user_id, user_name, is_demo
            ) VALUES (?, ?, ?, 'entry', ?, 'kg', ?, ?, ?, ?, ?, 0, 0, ?, 'Stock initial à la création', 'INIT', ?, ?, 0)
            `,
            storeId,
            todayISO(),
            pid,
            initialStockKg,
            initialStockKg,
            initialStockKg,
            purchasePriceKg,
            salePriceKg,
            initialStockKg * purchasePriceKg,
            initialStockKg,
            req.user!.id,
            req.user!.full_name
          );
        }

        await tx.run(
          'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
          storeId,
          req.user!.id,
          req.user!.full_name,
          'CREATE_PRODUCT',
          'product',
          String(pid),
          `Création produit ${name} (${sku})`
        );

        return pid;
      });

      const created = await db.get<Record<string, unknown>>('SELECT * FROM products WHERE id = ?', productId);
      const packagings = await db.all('SELECT * FROM product_packagings WHERE product_id = ?', productId);
      res.status(201).json({ product: { ...created, packagings } });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur création produit.' });
    }
  })
);

catalogStockRouter.put(
  '/products/:id',
  requireAuth,
  requirePermission('products.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const id = Number(req.params.id);
    const existing = await db.get<Record<string, unknown>>('SELECT * FROM products WHERE id = ? AND store_id = ?', id, storeId);
    if (!existing) {
      res.status(404).json({ error: 'Produit introuvable.' });
      return;
    }

    const name = cleanStr(req.body?.name, 140) || String(existing.name);
    const sku = cleanStr(req.body?.sku, 40).toUpperCase() || String(existing.sku);
    const categoryId: number | null =
      req.body?.category_id !== undefined
        ? req.body.category_id
          ? Number(req.body.category_id)
          : null
        : existing.category_id !== null && existing.category_id !== undefined
        ? Number(existing.category_id)
        : null;
    const description = req.body?.description !== undefined ? cleanStr(req.body.description, 500) : String(existing.description ?? '');
    const imageUrl = req.body?.image_url !== undefined ? cleanStr(req.body.image_url, 400) : String(existing.image_url ?? '');
    const variety = req.body?.variety !== undefined ? cleanStr(req.body.variety, 80) : String(existing.variety ?? '');
    const defaultPackaging = cleanStr(req.body?.default_packaging, 80) || String(existing.default_packaging);
    const kgPerCarton =
      req.body?.kg_per_carton !== undefined ? asPositiveNum(req.body.kg_per_carton, 20) || 20 : Number(existing.kg_per_carton);
    const purchasePriceKg =
      req.body?.purchase_price_kg !== undefined ? asPositiveNum(req.body.purchase_price_kg, 0) : Number(existing.purchase_price_kg);
    const salePriceKg = req.body?.sale_price_kg !== undefined ? asPositiveNum(req.body.sale_price_kg, 0) : Number(existing.sale_price_kg);
    const salePriceCarton =
      req.body?.sale_price_carton !== undefined ? asPositiveNum(req.body.sale_price_carton, 0) : Number(existing.sale_price_carton);
    const alertThresholdKg =
      req.body?.alert_threshold_kg !== undefined ? asPositiveNum(req.body.alert_threshold_kg, 40) : Number(existing.alert_threshold_kg);
    const status = req.body?.status === 'archived' ? 'archived' : 'active';

    try {
      await db.transaction(async (tx) => {
        await tx.run(
          `
          UPDATE products SET
            name = ?, sku = ?, category_id = ?, description = ?, image_url = ?, variety = ?,
            default_packaging = ?, kg_per_carton = ?, purchase_price_kg = ?, sale_price_kg = ?,
            sale_price_carton = ?, alert_threshold_kg = ?, status = ?
          WHERE id = ? AND store_id = ?
          `,
          name,
          sku,
          categoryId,
          description,
          imageUrl,
          variety,
          defaultPackaging,
          kgPerCarton,
          purchasePriceKg,
          salePriceKg,
          salePriceCarton,
          alertThresholdKg,
          status,
          id,
          storeId
        );

        if (Array.isArray(req.body?.packagings)) {
          await tx.run('DELETE FROM product_packagings WHERE product_id = ?', id);
          for (const pkg of req.body.packagings) {
            const lbl = cleanStr(pkg?.label, 80);
            const unitType = cleanStr(pkg?.unit_type, 40) || 'Unité';
            const weightKg = asPositiveNum(pkg?.weight_kg, 1) || 1;
            const sPrice = asPositiveNum(pkg?.sale_price, salePriceKg * weightKg);
            const pPrice = asPositiveNum(pkg?.purchase_price, purchasePriceKg * weightKg);
            if (lbl) {
              await tx.run(
                'INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price) VALUES (?, ?, ?, ?, ?, ?)',
                id,
                lbl,
                unitType,
                weightKg,
                sPrice,
                pPrice
              );
            }
          }
        }

        await tx.run(
          'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
          storeId,
          req.user!.id,
          req.user!.full_name,
          'UPDATE_PRODUCT',
          'product',
          String(id),
          `Mise à jour produit ${name}`
        );
      });

      const updated = await db.get<Record<string, unknown>>('SELECT * FROM products WHERE id = ?', id);
      const packagings = await db.all('SELECT * FROM product_packagings WHERE product_id = ?', id);
      res.json({ product: { ...updated, packagings } });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour produit.' });
    }
  })
);

// ============================================================================
// STOCKS & MOUVEMENTS + INVENTAIRE PHYSIQUE
// ============================================================================

catalogStockRouter.get(
  '/stocks/movements',
  requireAuth,
  requirePermission('stocks.view'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const productId = req.query.productId ? Number(req.query.productId) : null;
    const type = typeof req.query.type === 'string' && req.query.type !== 'all' ? req.query.type : null;
    const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : null;
    const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : null;

    let sql = `
      SELECT m.*, p.name as product_name, p.sku as product_sku, p.kg_per_carton
      FROM stock_movements m
      JOIN products p ON p.id = m.product_id
      WHERE m.store_id = ?
    `;
    const params: (string | number)[] = [storeId];

    if (productId) {
      sql += ' AND m.product_id = ?';
      params.push(productId);
    }
    if (type) {
      sql += ' AND m.movement_type = ?';
      params.push(type);
    }
    if (startDate) {
      sql += ' AND m.movement_date >= ?';
      params.push(startDate);
    }
    if (endDate) {
      sql += ' AND m.movement_date <= ?';
      params.push(endDate);
    }
    sql += ' ORDER BY m.movement_date DESC, m.id DESC LIMIT 500';

    const movements = await db.all(sql, ...params);
    res.json({ movements });
  })
);

catalogStockRouter.post(
  '/stocks/movements',
  requireAuth,
  requirePermission('stocks.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const productId = Number(req.body?.productId);
    const movementType = cleanStr(req.body?.movementType, 30);
    const movementDate = cleanStr(req.body?.movementDate, 20) || todayISO();
    const quantityInput = asNum(req.body?.quantityInput, 0);
    const unitLabel = cleanStr(req.body?.unitLabel, 40) || 'kg';
    const conversionFactor = asPositiveNum(req.body?.conversionFactor, 1) || 1;
    const unitCostKgInput = req.body?.unitCostKg !== undefined && req.body?.unitCostKg !== '' ? asPositiveNum(req.body.unitCostKg, 0) : null;
    const motif = cleanStr(req.body?.motif, 250);

    const allowedTypes = ['entry', 'exit', 'return', 'loss', 'damaged', 'correction'];
    if (!allowedTypes.includes(movementType)) {
      res.status(400).json({ error: 'Type de mouvement invalide.' });
      return;
    }
    if (!motif) {
      res.status(400).json({ error: 'Veuillez indiquer un motif pour ce mouvement.' });
      return;
    }

    const product = await db.get<{
      id: number;
      name: string;
      stock_kg: number;
      purchase_price_kg: number;
      sale_price_kg: number;
    }>('SELECT * FROM products WHERE id = ? AND store_id = ?', productId, storeId);

    if (!product) {
      res.status(404).json({ error: 'Produit introuvable.' });
      return;
    }

    const rawKg = Math.abs(quantityInput) * conversionFactor;
    if (rawKg <= 0) {
      res.status(400).json({ error: 'La quantité doit être supérieure à zéro.' });
      return;
    }

    let signedKg = rawKg;
    if (movementType === 'exit' || movementType === 'loss' || movementType === 'damaged') {
      signedKg = -rawKg;
    } else if (movementType === 'correction') {
      signedKg = quantityInput >= 0 ? rawKg : -rawKg;
    }

    const stockBefore = Number(product.stock_kg);
    const stockAfter = stockBefore + signedKg;

    if (stockAfter < 0) {
      res.status(400).json({
        error: `Stock insuffisant pour ${product.name} (disponible : ${stockBefore.toFixed(2)} kg, demandé : ${Math.abs(signedKg).toFixed(2)} kg).`,
      });
      return;
    }

    const unitCostKg = unitCostKgInput !== null ? unitCostKgInput : Number(product.purchase_price_kg);

    try {
      const movementId = await db.transaction(async (tx) => {
        let nextPurchaseCost = Number(product.purchase_price_kg);
        if (movementType === 'entry' && unitCostKg > 0) {
          if (stockBefore > 0) {
            nextPurchaseCost = Math.round(((stockBefore * Number(product.purchase_price_kg)) + (rawKg * unitCostKg)) / stockAfter);
          } else {
            nextPurchaseCost = unitCostKg;
          }
        }

        await tx.run(
          'UPDATE products SET stock_kg = ?, purchase_price_kg = ? WHERE id = ? AND store_id = ?',
          stockAfter,
          nextPurchaseCost,
          productId,
          storeId
        );

        const insertRes = await tx.run(
          `
          INSERT INTO stock_movements (
            store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
            quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
            stock_before_kg, stock_after_kg, motif, reference_id, user_id, user_name, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, '', ?, ?, 0)
          `,
          storeId,
          movementDate,
          productId,
          movementType,
          quantityInput,
          unitLabel,
          rawKg,
          signedKg,
          unitCostKg,
          product.sale_price_kg,
          rawKg * unitCostKg,
          stockBefore,
          stockAfter,
          motif,
          req.user!.id,
          req.user!.full_name
        );

        await tx.run(
          'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
          storeId,
          req.user!.id,
          req.user!.full_name,
          `STOCK_${movementType.toUpperCase()}`,
          'product',
          String(productId),
          `${signedKg >= 0 ? '+' : ''}${signedKg} kg (${motif})`
        );

        return insertRes.lastInsertRowid;
      });

      const movement = await db.get('SELECT * FROM stock_movements WHERE id = ?', movementId);
      res.status(201).json({ movement, stockAfter });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur mouvement de stock.' });
    }
  })
);

catalogStockRouter.post(
  '/stocks/inventory',
  requireAuth,
  requirePermission('stocks.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const productId = Number(req.body?.productId);
    const physicalStockKg = asPositiveNum(req.body?.physicalStockKg, -1);
    const inventoryDate = cleanStr(req.body?.inventoryDate, 20) || todayISO();
    const motif = cleanStr(req.body?.motif, 250) || 'Inventaire physique contradictoire';
    const applyAdjustment = req.body?.applyAdjustment !== false;

    if (physicalStockKg < 0) {
      res.status(400).json({ error: 'Le stock physique doit être supérieur ou égal à zéro.' });
      return;
    }

    const product = await db.get<{
      id: number;
      name: string;
      stock_kg: number;
      purchase_price_kg: number;
      sale_price_kg: number;
    }>('SELECT * FROM products WHERE id = ? AND store_id = ?', productId, storeId);

    if (!product) {
      res.status(404).json({ error: 'Produit introuvable.' });
      return;
    }

    const theoretical = Number(product.stock_kg);
    const variance = Number((physicalStockKg - theoretical).toFixed(3));
    const stockAfter = applyAdjustment ? physicalStockKg : theoretical;

    try {
      const moveId = await db.transaction(async (tx) => {
        if (applyAdjustment) {
          await tx.run('UPDATE products SET stock_kg = ? WHERE id = ? AND store_id = ?', stockAfter, productId, storeId);
        }

        const resMove = await tx.run(
          `
          INSERT INTO stock_movements (
            store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
            quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
            stock_before_kg, stock_after_kg, physical_stock_kg, variance_kg, motif, reference_id,
            user_id, user_name, is_demo
          ) VALUES (?, ?, ?, 'inventory', ?, 'kg', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'INV', ?, ?, 0)
          `,
          storeId,
          inventoryDate,
          productId,
          physicalStockKg,
          Math.abs(variance),
          applyAdjustment ? variance : 0,
          product.purchase_price_kg,
          product.sale_price_kg,
          Math.abs(variance) * Number(product.purchase_price_kg),
          theoretical,
          stockAfter,
          physicalStockKg,
          variance,
          motif,
          req.user!.id,
          req.user!.full_name
        );

        await tx.run(
          'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
          storeId,
          req.user!.id,
          req.user!.full_name,
          'PHYSICAL_INVENTORY',
          'product',
          String(productId),
          `Théorique: ${theoretical} kg, Physique: ${physicalStockKg} kg, Écart: ${variance} kg`
        );

        return resMove.lastInsertRowid;
      });

      const movement = await db.get('SELECT * FROM stock_movements WHERE id = ?', moveId);
      await logAudit(storeId, req.user, 'PHYSICAL_INVENTORY', 'product', productId, `Inventaire validé (${variance} kg)`);
      res.status(201).json({ movement, theoretical, physicalStockKg, variance, stockAfter });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur inventaire.' });
    }
  })
);

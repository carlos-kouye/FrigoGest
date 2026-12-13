import express, { type Response } from 'express';
import ExcelJS from 'exceljs';
import { db } from '../db.ts';
import {
  type AuthedRequest,
  DEFAULT_ROLE_PERMISSIONS,
  type UserRole,
  hashPassword,
  logAudit,
  requireAuth,
  requirePermission,
} from '../auth.ts';
import { asPositiveNum, asyncHandler, checkOrgQuota, cleanStr, todayISO } from '../lib/helpers.ts';

export const financeAdminRouter = express.Router();

// ============================================================================
// ÉCARTS SUR RECETTES & DÉPENSES / TRAITEMENTS
// ============================================================================

financeAdminRouter.get(
  '/variances',
  requireAuth,
  requirePermission('variances.view'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const variances = await db.all('SELECT * FROM cash_variances WHERE store_id = ? ORDER BY variance_date DESC, id DESC', storeId);
    const dailyExpected = await db.all(
      'SELECT sale_date as date, COALESCE(SUM(paid_amount), 0) as collected_sales, COALESCE(SUM(total_amount), 0) as total_sales FROM sales WHERE store_id = ? GROUP BY sale_date ORDER BY sale_date DESC LIMIT 30',
      storeId
    );
    res.json({ variances, dailyExpected });
  })
);

financeAdminRouter.post(
  '/variances',
  requireAuth,
  requirePermission('variances.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const varianceDate = cleanStr(req.body?.varianceDate, 20) || todayISO();
    const collectedAmount = asPositiveNum(req.body?.collectedAmount, 0);
    let expectedRevenue =
      req.body?.expectedRevenue !== undefined && req.body?.expectedRevenue !== ''
        ? asPositiveNum(req.body.expectedRevenue, 0)
        : null;

    if (expectedRevenue === null) {
      const row = (await db.get<{ s: number }>(
        'SELECT COALESCE(SUM(paid_amount), 0) as s FROM sales WHERE store_id = ? AND sale_date = ?',
        storeId,
        varianceDate
      )) ?? { s: 0 };
      expectedRevenue = Number(row.s);
    }

    const varianceAmount = Number((collectedAmount - expectedRevenue).toFixed(2));
    const motif = cleanStr(req.body?.motif, 300);
    if (!motif) {
      res.status(400).json({ error: 'Veuillez renseigner le motif de cet écart sur recette.' });
      return;
    }

    const result = await db.run(
      `
      INSERT INTO cash_variances (store_id, variance_date, expected_revenue, collected_amount, variance_amount, motif, resolution_status, user_id, user_name, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, 0)
      `,
      storeId,
      varianceDate,
      expectedRevenue,
      collectedAmount,
      varianceAmount,
      motif,
      req.user!.id,
      req.user!.full_name
    );

    await logAudit(storeId, req.user, 'CREATE_CASH_VARIANCE', 'cash_variance', result.lastInsertRowid, `Écart ${varianceAmount} FCFA le ${varianceDate}`);
    const created = await db.get('SELECT * FROM cash_variances WHERE id = ?', result.lastInsertRowid);
    res.status(201).json({ variance: created });
  })
);

financeAdminRouter.patch(
  '/variances/:id',
  requireAuth,
  requirePermission('variances.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const id = Number(req.params.id);
    const status = ['open', 'resolved', 'justified'].includes(req.body?.resolutionStatus) ? req.body.resolutionStatus : 'justified';
    const correctionNotes = cleanStr(req.body?.correctionNotes, 300);

    await db.run(
      'UPDATE cash_variances SET resolution_status = ?, correction_notes = ? WHERE id = ? AND store_id = ?',
      status,
      correctionNotes,
      id,
      storeId
    );
    await logAudit(storeId, req.user, 'UPDATE_CASH_VARIANCE', 'cash_variance', id, `Statut -> ${status}`);
    const updated = await db.get('SELECT * FROM cash_variances WHERE id = ?', id);
    res.json({ variance: updated });
  })
);

financeAdminRouter.get(
  '/expense-categories',
  requireAuth,
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const categories = await db.all('SELECT * FROM expense_categories WHERE store_id = ? ORDER BY id ASC', req.user!.activeStoreId);
    res.json({ categories });
  })
);

financeAdminRouter.post(
  '/expense-categories',
  requireAuth,
  requirePermission('expenses.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const name = cleanStr(req.body?.name, 100);
    const description = cleanStr(req.body?.description, 250);
    if (!name) {
      res.status(400).json({ error: 'Nom de catégorie de dépense requis.' });
      return;
    }
    const resIns = await db.run(
      'INSERT INTO expense_categories (store_id, name, description) VALUES (?, ?, ?)',
      req.user!.activeStoreId,
      name,
      description
    );
    const created = await db.get('SELECT * FROM expense_categories WHERE id = ?', resIns.lastInsertRowid);
    res.status(201).json({ category: created });
  })
);

financeAdminRouter.get(
  '/expenses',
  requireAuth,
  requirePermission('expenses.view'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const category = typeof req.query.category === 'string' && req.query.category !== 'all' ? req.query.category : null;
    const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : null;
    const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : null;

    let sql = 'SELECT * FROM expenses WHERE store_id = ?';
    const params: (string | number)[] = [storeId];
    if (category) {
      sql += ' AND category_name = ?';
      params.push(category);
    }
    if (startDate) {
      sql += ' AND expense_date >= ?';
      params.push(startDate);
    }
    if (endDate) {
      sql += ' AND expense_date <= ?';
      params.push(endDate);
    }
    sql += ' ORDER BY expense_date DESC, id DESC';

    const expenses = await db.all(sql, ...params);
    res.json({ expenses });
  })
);

financeAdminRouter.post(
  '/expenses',
  requireAuth,
  requirePermission('expenses.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const expenseDate = cleanStr(req.body?.expenseDate, 20) || todayISO();
    const categoryId = req.body?.categoryId ? Number(req.body.categoryId) : null;
    let categoryName = cleanStr(req.body?.categoryName, 100);
    const label = cleanStr(req.body?.label, 200);
    const amount = asPositiveNum(req.body?.amount, 0);
    const comment = cleanStr(req.body?.comment, 350);

    if (categoryId && !categoryName) {
      const c = await db.get<{ name: string }>('SELECT name FROM expense_categories WHERE id = ? AND store_id = ?', categoryId, storeId);
      if (c) categoryName = c.name;
    }

    if (!categoryName || !label || amount <= 0) {
      res.status(400).json({ error: 'Catégorie, libellé et montant positif sont requis.' });
      return;
    }

    const resIns = await db.run(
      `
      INSERT INTO expenses (store_id, expense_date, category_id, category_name, label, amount, comment, user_id, user_name, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
      `,
      storeId,
      expenseDate,
      categoryId,
      categoryName,
      label,
      amount,
      comment,
      req.user!.id,
      req.user!.full_name
    );

    await logAudit(storeId, req.user, 'CREATE_EXPENSE', 'expense', resIns.lastInsertRowid, `${categoryName} : ${label} (${amount})`);
    const created = await db.get('SELECT * FROM expenses WHERE id = ?', resIns.lastInsertRowid);
    res.status(201).json({ expense: created });
  })
);

financeAdminRouter.delete(
  '/expenses/:id',
  requireAuth,
  requirePermission('expenses.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    await db.run('DELETE FROM expenses WHERE id = ? AND store_id = ?', Number(req.params.id), req.user!.activeStoreId);
    res.json({ ok: true });
  })
);

// ============================================================================
// RAPPORTS DÉTAILLÉS
// ============================================================================

financeAdminRouter.get(
  '/reports',
  requireAuth,
  requirePermission('reports.view'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const startDate = typeof req.query.startDate === 'string' && req.query.startDate ? req.query.startDate : '2000-01-01';
    const endDate = typeof req.query.endDate === 'string' && req.query.endDate ? req.query.endDate : '2099-12-31';
    const productId = req.query.productId ? Number(req.query.productId) : null;
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const movementType = typeof req.query.movementType === 'string' && req.query.movementType !== 'all' ? req.query.movementType : null;
    const userId = req.query.userId ? Number(req.query.userId) : null;

    let moveSql = `
      SELECT m.*, p.name as product_name, p.sku as product_sku, c.name as category_name
      FROM stock_movements m
      JOIN products p ON p.id = m.product_id
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE m.store_id = ? AND m.movement_date >= ? AND m.movement_date <= ?
    `;
    const moveParams: (string | number)[] = [storeId, startDate, endDate];
    if (productId) {
      moveSql += ' AND m.product_id = ?';
      moveParams.push(productId);
    }
    if (categoryId) {
      moveSql += ' AND p.category_id = ?';
      moveParams.push(categoryId);
    }
    if (movementType) {
      moveSql += ' AND m.movement_type = ?';
      moveParams.push(movementType);
    }
    if (userId) {
      moveSql += ' AND m.user_id = ?';
      moveParams.push(userId);
    }
    moveSql += ' ORDER BY m.movement_date DESC, m.id DESC';
    const movements = await db.all(moveSql, ...moveParams);

    const salesSummary = (await db.get<{ revenue: number; collected: number; count: number }>(
      `
      SELECT
        COALESCE(SUM(total_amount), 0) as revenue,
        COALESCE(SUM(paid_amount), 0) as collected,
        COUNT(*) as count
      FROM sales WHERE store_id = ? AND sale_date >= ? AND sale_date <= ?
      `,
      storeId,
      startDate,
      endDate
    )) ?? { revenue: 0, collected: 0, count: 0 };

    const cogsSummary = (await db.get<{ cogs: number; margin: number }>(
      `
      SELECT COALESCE(SUM(si.line_cost), 0) as cogs, COALESCE(SUM(si.line_profit), 0) as margin
      FROM sale_items si JOIN sales s ON s.id = si.sale_id
      WHERE s.store_id = ? AND s.sale_date >= ? AND s.sale_date <= ?
      `,
      storeId,
      startDate,
      endDate
    )) ?? { cogs: 0, margin: 0 };

    const expenseSummary = await db.all<{ category_name: string; total: number }>(
      'SELECT category_name, COALESCE(SUM(amount), 0) as total FROM expenses WHERE store_id = ? AND expense_date >= ? AND expense_date <= ? GROUP BY category_name',
      storeId,
      startDate,
      endDate
    );

    const totalExpenses = expenseSummary.reduce((acc, r) => acc + Number(r.total), 0);

    const varianceSummary = (await db.get<{ total_cash_variance: number }>(
      'SELECT COALESCE(SUM(variance_amount), 0) as total_cash_variance FROM cash_variances WHERE store_id = ? AND variance_date >= ? AND variance_date <= ?',
      storeId,
      startDate,
      endDate
    )) ?? { total_cash_variance: 0 };

    res.json({
      summary: {
        revenue: salesSummary.revenue,
        collected: salesSummary.collected,
        salesCount: salesSummary.count,
        cogs: cogsSummary.cogs,
        grossMargin: cogsSummary.margin,
        totalExpenses,
        netProfit: Number(cogsSummary.margin) - totalExpenses,
        cashVariance: varianceSummary.total_cash_variance,
      },
      expenseBreakdown: expenseSummary,
      movements,
    });
  })
);

// ============================================================================
// IMPORTATION & EXPORTATION EXCEL (.xlsx)
// ============================================================================

function extractExcelCellValue(val: ExcelJS.CellValue): string | number | Date {
  if (val === null || val === undefined) return '';
  if (val instanceof Date || typeof val === 'number' || typeof val === 'string') return val;
  if (typeof val === 'boolean') return val ? 'Oui' : 'Non';
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined) {
      return extractExcelCellValue(val.result as ExcelJS.CellValue);
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((t) => t.text).join('');
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text;
    }
  }
  return String(val);
}

financeAdminRouter.post(
  '/excel/parse',
  requireAuth,
  requirePermission('excel.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const base64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : '';
    const fileName = cleanStr(req.body?.fileName, 160) || 'classeur.xlsx';

    if (!base64) {
      res.status(400).json({ error: 'Aucun fichier Excel fourni.' });
      return;
    }

    try {
      const cleanB64 = base64.includes(',') ? base64.split(',')[1] : base64;
      const buffer = Buffer.from(cleanB64, 'base64');
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);

      const existingDatesRow = (await db.get<{ minDate: string | null; maxDate: string | null; count: number }>(
        'SELECT MIN(movement_date) as "minDate", MAX(movement_date) as "maxDate", COUNT(*) as count FROM stock_movements WHERE store_id = ?',
        storeId
      )) ?? { minDate: null, maxDate: null, count: 0 };

      const existingProducts = await db.all<{ id: number; name: string; sku: string }>(
        'SELECT id, name, sku FROM products WHERE store_id = ?',
        storeId
      );

      const sheets = workbook.worksheets.map((ws) => {
        const sheetName = ws.name;
        const rowsMatrix: (string | number | Date)[][] = [];
        ws.eachRow({ includeEmpty: false }, (row) => {
          const vals: (string | number | Date)[] = [];
          const colCount = row.cellCount;
          for (let c = 1; c <= colCount; c++) {
            vals.push(extractExcelCellValue(row.getCell(c).value));
          }
          rowsMatrix.push(vals);
        });

        let headerIdx = 0;
        for (let i = 0; i < Math.min(rowsMatrix.length, 15); i++) {
          const nonEmpty = rowsMatrix[i].filter((c) => String(c ?? '').trim() !== '').length;
          if (nonEmpty >= 2) {
            headerIdx = i;
            break;
          }
        }
        const headers = (rowsMatrix[headerIdx] ?? []).map((h, idx) => String(h ?? '').trim() || `Colonne_${idx + 1}`);
        const dataRows = rowsMatrix.slice(headerIdx + 1).filter((r) => r.some((c) => String(c ?? '').trim() !== ''));

        const parsedRows = dataRows.slice(0, 500).map((r, rIdx) => {
          const obj: Record<string, string | number> = { _rowNumber: headerIdx + rIdx + 2 };
          headers.forEach((h, cIdx) => {
            const cellVal = r[cIdx];
            if (cellVal instanceof Date) {
              obj[h] = cellVal.toISOString().slice(0, 10);
            } else if (typeof cellVal === 'number') {
              obj[h] = Number(cellVal.toFixed(3));
            } else {
              obj[h] = String(cellVal ?? '').trim();
            }
          });
          return obj;
        });

        const upper = sheetName.toUpperCase();
        let suggestedType: 'product_movements' | 'orders' | 'expenses_variances' | 'stock_summary' = 'product_movements';
        if (upper.includes('COMMANDE')) suggestedType = 'orders';
        else if (upper.includes('ECART') || upper.includes('TRAITEMENT')) suggestedType = 'expenses_variances';
        else if (upper.includes('GESTION DE STOCK')) suggestedType = 'stock_summary';

        return {
          sheetName,
          suggestedType,
          headers,
          totalRows: dataRows.length,
          previewRows: parsedRows,
        };
      });

      res.json({
        fileName,
        sheetCount: sheets.length,
        continuityInfo: {
          existingMinDate: existingDatesRow.minDate,
          existingMaxDate: existingDatesRow.maxDate,
          existingMovementsCount: existingDatesRow.count,
          existingProductsCount: existingProducts.length,
        },
        sheets,
      });
    } catch (err) {
      res.status(400).json({ error: `Impossible de lire le fichier Excel : ${err instanceof Error ? err.message : 'format invalide'}` });
    }
  })
);

financeAdminRouter.post(
  '/excel/import',
  requireAuth,
  requirePermission('excel.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const sheetName = cleanStr(req.body?.sheetName, 120) || 'Import Excel';
    const importTarget = cleanStr(req.body?.importTarget, 40) || 'movements';
    const mapping = (req.body?.mapping ?? {}) as Record<string, string>;
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const skipDuplicates = req.body?.skipDuplicates !== false;

    if (rows.length === 0) {
      res.status(400).json({ error: 'Aucune ligne à importer.' });
      return;
    }

    let imported = 0;
    let skipped = 0;
    const warnings: string[] = [];

    try {
      await db.transaction(async (tx) => {
        if (importTarget === 'expenses') {
          for (const row of rows) {
            const expDate = cleanStr(String(row[mapping.date] ?? ''), 20) || todayISO();
            const cat = cleanStr(String(row[mapping.category] ?? ''), 100) || 'Autres dépenses';
            const label = cleanStr(String(row[mapping.label] ?? ''), 200) || `Import ${sheetName}`;
            const amount = asPositiveNum(row[mapping.amount], 0);
            if (amount <= 0) {
              skipped++;
              warnings.push(`Ligne ${row._rowNumber ?? '?'}: montant nul ou négatif ignoré.`);
              continue;
            }
            if (skipDuplicates) {
              const dup = await tx.get(
                'SELECT id FROM expenses WHERE store_id = ? AND expense_date = ? AND label = ? AND amount = ?',
                storeId,
                expDate,
                label,
                amount
              );
              if (dup) {
                skipped++;
                continue;
              }
            }
            await tx.run(
              `
              INSERT INTO expenses (store_id, expense_date, category_name, label, amount, comment, user_id, user_name, is_demo)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
              `,
              storeId,
              expDate,
              cat,
              label,
              amount,
              `Import Excel (${sheetName})`,
              req.user!.id,
              req.user!.full_name
            );
            imported++;
          }
        } else {
          for (const row of rows) {
            const moveDate = cleanStr(String(row[mapping.date] ?? ''), 20) || todayISO();
            const prodName = cleanStr(String(row[mapping.product] ?? ''), 140) || sheetName;
            const qtyIn = asPositiveNum(row[mapping.qtyIn], 0);
            const qtyOut = asPositiveNum(row[mapping.qtyOut], 0);
            const unitCost = asPositiveNum(row[mapping.unitCost], 0);
            const unitPrice = asPositiveNum(row[mapping.unitPrice], 0);
            const physicalStock =
              mapping.physicalStock && row[mapping.physicalStock] !== '' && row[mapping.physicalStock] !== undefined
                ? asPositiveNum(row[mapping.physicalStock], -1)
                : null;

            if (qtyIn === 0 && qtyOut === 0 && physicalStock === null) {
              skipped++;
              continue;
            }

            let prod = await tx.get<{
              id: number;
              stock_kg: number;
              purchase_price_kg: number;
              sale_price_kg: number;
              kg_per_carton: number;
            }>(
              'SELECT id, stock_kg, purchase_price_kg, sale_price_kg, kg_per_carton FROM products WHERE store_id = ? AND LOWER(name) = LOWER(?)',
              storeId,
              prodName
            );

            let createdNow = false;
            if (!prod) {
              const skuPrefix = prodName.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() || 'ART';
              const sku = `${skuPrefix}-${Math.floor(10 + Math.random() * 89)}`;
              const pRes = await tx.run(
                `
                INSERT INTO products (store_id, name, sku, default_packaging, kg_per_carton, purchase_price_kg, sale_price_kg, sale_price_carton, stock_kg, alert_threshold_kg, status, is_demo)
                VALUES (?, ?, ?, 'Carton', 20, ?, ?, ?, 0, 40, 'active', 0)
                `,
                storeId,
                prodName,
                sku,
                unitCost,
                unitPrice,
                unitPrice * 20
              );
              const newProdId = pRes.lastInsertRowid;
              await tx.run(
                'INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price) VALUES (?, ?, ?, ?, ?, ?)',
                newProdId,
                'Kilogramme',
                'kg',
                1,
                unitPrice,
                unitCost
              );
              await tx.run(
                'INSERT INTO product_packagings (product_id, label, unit_type, weight_kg, sale_price, purchase_price) VALUES (?, ?, ?, ?, ?, ?)',
                newProdId,
                'Carton 20 kg',
                'Carton',
                20,
                unitPrice * 20,
                unitCost * 20
              );
              prod = { id: newProdId, stock_kg: 0, purchase_price_kg: unitCost, sale_price_kg: unitPrice, kg_per_carton: 20 };
              createdNow = true;
            } else {
              const nextBuy = Number(prod.purchase_price_kg) <= 0 && unitCost > 0 ? unitCost : Number(prod.purchase_price_kg);
              const nextSell = Number(prod.sale_price_kg) <= 0 && unitPrice > 0 ? unitPrice : Number(prod.sale_price_kg);
              if (nextBuy !== Number(prod.purchase_price_kg) || nextSell !== Number(prod.sale_price_kg)) {
                const kgPerCarton = Number(prod.kg_per_carton) || 20;
                await tx.run(
                  'UPDATE products SET purchase_price_kg = ?, sale_price_kg = ?, sale_price_carton = ? WHERE id = ?',
                  nextBuy,
                  nextSell,
                  nextSell * kgPerCarton,
                  prod.id
                );
                await tx.run(
                  "UPDATE product_packagings SET sale_price = ?, purchase_price = ? WHERE product_id = ? AND unit_type = 'kg'",
                  nextSell,
                  nextBuy,
                  prod.id
                );
                await tx.run(
                  "UPDATE product_packagings SET sale_price = ?, purchase_price = ? WHERE product_id = ? AND unit_type != 'kg'",
                  nextSell * kgPerCarton,
                  nextBuy * kgPerCarton,
                  prod.id
                );
                prod.purchase_price_kg = nextBuy;
                prod.sale_price_kg = nextSell;
              }
            }

            if (qtyIn > 0) {
              let skipEntry = false;
              if (skipDuplicates) {
                const dup = await tx.get(
                  "SELECT id FROM stock_movements WHERE store_id = ? AND product_id = ? AND movement_date = ? AND movement_type = 'entry' AND quantity_kg = ?",
                  storeId,
                  prod.id,
                  moveDate,
                  qtyIn
                );
                if (dup) {
                  skipped++;
                  skipEntry = true;
                }
              }
              if (!skipEntry) {
                const before = Number(prod.stock_kg);
                const after = before + qtyIn;
                const nextPurchasePrice = unitCost > 0 ? unitCost : Number(prod.purchase_price_kg);
                await tx.run(
                  'UPDATE products SET stock_kg = ?, purchase_price_kg = ? WHERE id = ?',
                  after,
                  nextPurchasePrice,
                  prod.id
                );
                await tx.run(
                  `
                  INSERT INTO stock_movements (
                    store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
                    quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
                    stock_before_kg, stock_after_kg, motif, reference_id, user_id, user_name, is_demo
                  ) VALUES (?, ?, ?, 'entry', ?, 'kg', ?, ?, ?, ?, ?, 0, ?, ?, ?, 'EXCEL-IMPORT', ?, ?, 0)
                  `,
                  storeId,
                  moveDate,
                  prod.id,
                  qtyIn,
                  qtyIn,
                  qtyIn,
                  unitCost || prod.purchase_price_kg,
                  unitPrice || prod.sale_price_kg,
                  qtyIn * (unitCost || Number(prod.purchase_price_kg)),
                  before,
                  after,
                  `Import Excel (${sheetName})`,
                  req.user!.id,
                  req.user!.full_name
                );
                prod.stock_kg = after;
                prod.purchase_price_kg = nextPurchasePrice;
                imported++;
              }
            }

            if (qtyOut > 0) {
              let skipExit = false;
              if (skipDuplicates) {
                const dup = await tx.get(
                  "SELECT id FROM stock_movements WHERE store_id = ? AND product_id = ? AND movement_date = ? AND movement_type = 'exit' AND quantity_kg = ?",
                  storeId,
                  prod.id,
                  moveDate,
                  qtyOut
                );
                if (dup) {
                  skipped++;
                  skipExit = true;
                }
              }
              if (!skipExit) {
                const before = Number(prod.stock_kg);
                const after = Math.max(0, before - qtyOut);
                if (before < qtyOut) {
                  warnings.push(`Ligne ${row._rowNumber ?? '?'} (${prodName}): sortie ${qtyOut} kg supérieure au stock (${before} kg).`);
                }
                await tx.run('UPDATE products SET stock_kg = ? WHERE id = ?', after, prod.id);
                await tx.run(
                  `
                  INSERT INTO stock_movements (
                    store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
                    quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
                    stock_before_kg, stock_after_kg, motif, reference_id, user_id, user_name, is_demo
                  ) VALUES (?, ?, ?, 'exit', ?, 'kg', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'EXCEL-IMPORT', ?, ?, 0)
                  `,
                  storeId,
                  moveDate,
                  prod.id,
                  qtyOut,
                  qtyOut,
                  -qtyOut,
                  unitCost || prod.purchase_price_kg,
                  unitPrice || prod.sale_price_kg,
                  qtyOut * (unitCost || Number(prod.purchase_price_kg)),
                  qtyOut * (unitPrice || Number(prod.sale_price_kg)),
                  before,
                  after,
                  `Sortie importée (${sheetName})`,
                  req.user!.id,
                  req.user!.full_name
                );
                prod.stock_kg = after;
                imported++;
              }
            }

            if (qtyIn === 0 && qtyOut === 0 && physicalStock !== null && physicalStock >= 0) {
              const before = Number(prod.stock_kg);
              let skipStock = false;
              if (skipDuplicates && !createdNow && before === physicalStock) {
                const dup = await tx.get(
                  "SELECT id FROM stock_movements WHERE store_id = ? AND product_id = ? AND movement_date = ? AND stock_after_kg = ?",
                  storeId,
                  prod.id,
                  moveDate,
                  physicalStock
                );
                if (dup) {
                  skipped++;
                  skipStock = true;
                }
              }
              if (!skipStock) {
                if (physicalStock !== before) {
                  const delta = Number((physicalStock - before).toFixed(3));
                  const nextCost = unitCost > 0 ? unitCost : Number(prod.purchase_price_kg);
                  const moveType = before === 0 && physicalStock > 0 ? 'entry' : 'inventory';
                  await tx.run(
                    'UPDATE products SET stock_kg = ?, purchase_price_kg = ? WHERE id = ?',
                    physicalStock,
                    nextCost,
                    prod.id
                  );
                  await tx.run(
                    `
                    INSERT INTO stock_movements (
                      store_id, movement_date, product_id, movement_type, quantity_input, unit_label,
                      quantity_kg, signed_kg, unit_cost_kg, unit_price_kg, total_cost, total_revenue,
                      stock_before_kg, stock_after_kg, physical_stock_kg, variance_kg, motif, reference_id, user_id, user_name, is_demo
                    ) VALUES (?, ?, ?, ?, ?, 'kg', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'EXCEL-IMPORT', ?, ?, 0)
                    `,
                    storeId,
                    moveDate,
                    prod.id,
                    moveType,
                    physicalStock,
                    Math.abs(delta),
                    delta,
                    nextCost,
                    unitPrice || prod.sale_price_kg,
                    Math.abs(delta) * nextCost,
                    before,
                    physicalStock,
                    physicalStock,
                    moveType === 'inventory' ? delta : null,
                    `Stock importé Excel (${sheetName})`,
                    req.user!.id,
                    req.user!.full_name
                  );
                  prod.stock_kg = physicalStock;
                  imported++;
                } else if (createdNow) {
                  imported++;
                } else {
                  skipped++;
                }
              }
            }
          }
        }

        await tx.run(
          'INSERT INTO audit_logs (store_id, user_id, user_name, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
          storeId,
          req.user!.id,
          req.user!.full_name,
          'EXCEL_IMPORT',
          'excel',
          sheetName,
          `${imported} lignes importées, ${skipped} ignorées`
        );
      });

      res.json({ imported, skipped, warnings });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur import Excel.' });
    }
  })
);

function appendSheetRows(wb: ExcelJS.Workbook, sheetName: string, rows: Record<string, unknown>[]): void {
  const ws = wb.addWorksheet(sheetName);
  if (rows.length === 0) return;
  const cols = Object.keys(rows[0]);
  ws.columns = cols.map((k) => ({ header: k, key: k, width: 18 }));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    ws.addRow(r);
  }
}

financeAdminRouter.get(
  '/excel/export',
  requireAuth,
  requirePermission('excel.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'FrigoGest';

    const products = await db.all<Record<string, unknown>>('SELECT * FROM products WHERE store_id = ? ORDER BY name ASC', storeId);

    const stockRows = products.map((p) => ({
      Référence: p.sku,
      Désignation: p.name,
      Variété: p.variety,
      Conditionnement: p.default_packaging,
      'Kg / Carton': p.kg_per_carton,
      'Stock Restant (kg)': p.stock_kg,
      'Prix Achat / kg': p.purchase_price_kg,
      'Prix Vente / kg': p.sale_price_kg,
      'Prix Vente / Carton': p.sale_price_carton,
      'Valeur Stock': Math.round(Number(p.stock_kg) * Number(p.purchase_price_kg)),
      'Seuil Alerte (kg)': p.alert_threshold_kg,
      Statut: p.status === 'active' ? 'Actif' : 'Archivé',
    }));
    appendSheetRows(wb, 'GESTION DE STOCKS', stockRows);

    const orders = await db.all<Record<string, unknown>>(
      `
      SELECT o.order_number, o.order_date, o.supplier_name, o.status, oi.product_name,
             oi.cartons_ordered, oi.kg_per_carton, oi.total_kg_ordered, oi.purchase_cost_kg,
             oi.sale_price_kg, oi.sale_price_carton, oi.line_total, oi.qty_kg_received, oi.variance_kg
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE o.store_id = ?
      ORDER BY o.order_date DESC
      `,
      storeId
    );
    appendSheetRows(wb, 'COMMANDE', orders);

    const variances = await db.all<Record<string, unknown>>(
      'SELECT variance_date as "Date", expected_revenue as "Recette_Attendue", collected_amount as "Montant_Encaisse", variance_amount as "Ecart", motif as "Motif", resolution_status as "Statut", user_name as "Responsable" FROM cash_variances WHERE store_id = ? ORDER BY variance_date DESC',
      storeId
    );
    const expenses = await db.all<Record<string, unknown>>(
      'SELECT expense_date as "Date", category_name as "Categorie", label as "Libelle", amount as "Montant", comment as "Commentaire", user_name as "Responsable" FROM expenses WHERE store_id = ? ORDER BY expense_date DESC',
      storeId
    );
    appendSheetRows(wb, 'ECARTS SUR RECETTE', variances);
    appendSheetRows(wb, 'DEPENSES ET TRAITEMENT', expenses);

    for (const p of products.slice(0, 15)) {
      const safeSheet = String(p.sku || p.name).replace(/[\\/*?:[\]]/g, '').slice(0, 30) || `PRD_${p.id}`;
      const moves = await db.all<Record<string, unknown>>(
        'SELECT movement_date as "Date", movement_type as "Type", quantity_input as "Qte_Saisie", unit_label as "Unite", signed_kg as "Variation_Kg", unit_cost_kg as "Prix_Entree", unit_price_kg as "Prix_Sortie", stock_before_kg as "Stock_Avant", stock_after_kg as "Stock_Apres", physical_stock_kg as "Stock_Physique", variance_kg as "Ecart", motif as "Motif", user_name as "Responsable" FROM stock_movements WHERE store_id = ? AND product_id = ? ORDER BY movement_date ASC, id ASC',
        storeId,
        Number(p.id)
      );
      if (moves.length > 0) {
        appendSheetRows(wb, safeSheet, moves);
      }
    }

    const outBuf = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="FrigoGest_Export_${todayISO()}.xlsx"`);
    res.send(Buffer.from(outBuf));
  })
);

// ============================================================================
// ADMINISTRATION, UTILISATEURS, AUDIT, PARAMÈTRES & SAUVEGARDES
// ============================================================================

financeAdminRouter.get(
  '/admin/users',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const users = await db.all(
      'SELECT id, organization_id, store_id, full_name, email, role, permissions, is_active, created_at FROM users WHERE store_id = ? AND organization_id = ? ORDER BY id ASC',
      req.user!.activeStoreId,
      req.user!.organization_id
    );
    res.json({ users });
  })
);

financeAdminRouter.post(
  '/admin/users',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const orgId = req.user!.organization_id;
    const quotaErr = await checkOrgQuota(orgId, 'users');
    if (quotaErr) {
      res.status(403).json({ error: quotaErr });
      return;
    }

    const fullName = cleanStr(req.body?.fullName, 120);
    const email = cleanStr(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role: UserRole = ['admin', 'manager', 'cashier', 'warehouse'].includes(req.body?.role) ? req.body.role : 'cashier';
    const permissions =
      Array.isArray(req.body?.permissions) && req.body.permissions.length > 0 ? req.body.permissions : DEFAULT_ROLE_PERMISSIONS[role];

    if (!fullName || !email || !email.includes('@') || password.length < 6) {
      res.status(400).json({ error: 'Nom, email valide et mot de passe (min 6 caractères) requis.' });
      return;
    }

    try {
      const hash = hashPassword(password);
      const result = await db.run(
        'INSERT INTO users (organization_id, store_id, full_name, email, password_hash, role, permissions, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
        orgId,
        storeId,
        fullName,
        email,
        hash,
        role,
        JSON.stringify(permissions)
      );
      const newId = result.lastInsertRowid;
      await logAudit(storeId, req.user, 'CREATE_USER', 'user', newId, `Nouvel utilisateur ${fullName} (${role})`);
      const user = await db.get(
        'SELECT id, organization_id, store_id, full_name, email, role, permissions, is_active, created_at FROM users WHERE id = ?',
        newId
      );
      res.status(201).json({ user });
    } catch {
      res.status(409).json({ error: 'Un utilisateur avec cet email existe déjà.' });
    }
  })
);

financeAdminRouter.patch(
  '/admin/users/:id',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const orgId = req.user!.organization_id;
    const id = Number(req.params.id);
    const existing = await db.get<{ id: number; role: UserRole; permissions: string; is_active: number }>(
      'SELECT * FROM users WHERE id = ? AND store_id = ? AND organization_id = ?',
      id,
      storeId,
      orgId
    );
    if (!existing) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }

    const nextRole: UserRole = ['admin', 'manager', 'cashier', 'warehouse'].includes(req.body?.role) ? req.body.role : existing.role;
    const nextActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active;
    const nextPerms = Array.isArray(req.body?.permissions) ? JSON.stringify(req.body.permissions) : existing.permissions;

    if (id === req.user!.id && nextActive === 0) {
      res.status(400).json({ error: 'Vous ne pouvez pas désactiver votre propre compte administrateur.' });
      return;
    }

    await db.run('UPDATE users SET role = ?, permissions = ?, is_active = ? WHERE id = ? AND organization_id = ?', nextRole, nextPerms, nextActive, id, orgId);
    if (typeof req.body?.newPassword === 'string' && req.body.newPassword.length >= 6) {
      await db.run('UPDATE users SET password_hash = ? WHERE id = ? AND organization_id = ?', hashPassword(req.body.newPassword), id, orgId);
    }
    await logAudit(storeId, req.user, 'UPDATE_USER', 'user', id, `Rôle: ${nextRole}, Actif: ${nextActive}`);
    const updated = await db.get(
      'SELECT id, organization_id, store_id, full_name, email, role, permissions, is_active, created_at FROM users WHERE id = ?',
      id
    );
    res.json({ user: updated });
  })
);

financeAdminRouter.get(
  '/admin/audit',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const logs = await db.all('SELECT * FROM audit_logs WHERE store_id = ? ORDER BY id DESC LIMIT 200', req.user!.activeStoreId);
    res.json({ logs });
  })
);

financeAdminRouter.get(
  '/admin/settings',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const rows = await db.all<{ key: string; value: string }>('SELECT key, value FROM app_settings WHERE store_id = ?', storeId);
    const settings: Record<string, string> = {};
    for (const r of rows) settings[r.key] = r.value;
    const paymentMethods = await db.all('SELECT * FROM payment_methods WHERE store_id = ?', storeId);
    res.json({ settings, paymentMethods });
  })
);

financeAdminRouter.put(
  '/admin/settings',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const entries = Object.entries(req.body?.settings ?? {});
    for (const [k, v] of entries) {
      await db.run(
        'INSERT INTO app_settings (key, store_id, value) VALUES (?, ?, ?) ON CONFLICT(key, store_id) DO UPDATE SET value = excluded.value',
        cleanStr(k, 80),
        storeId,
        cleanStr(String(v), 200)
      );
    }
    await logAudit(storeId, req.user, 'UPDATE_SETTINGS', 'settings', storeId, 'Mise à jour paramètres de calcul');
    res.json({ ok: true });
  })
);

financeAdminRouter.post(
  '/admin/payment-methods',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const name = cleanStr(req.body?.name, 60);
    if (!name) {
      res.status(400).json({ error: 'Nom requis.' });
      return;
    }
    const r = await db.run('INSERT INTO payment_methods (store_id, name, is_active) VALUES (?, ?, 1)', req.user!.activeStoreId, name);
    const created = await db.get('SELECT * FROM payment_methods WHERE id = ?', r.lastInsertRowid);
    res.status(201).json({ paymentMethod: created });
  })
);

financeAdminRouter.get(
  '/admin/backup',
  requireAuth,
  requirePermission('admin.manage'),
  asyncHandler(async (req: AuthedRequest, res: Response) => {
    const storeId = req.user!.activeStoreId;
    const [store, categories, units, products, suppliers, orders, stock_movements, customers, sales, cash_variances, expenses, app_settings] =
      await Promise.all([
        db.get('SELECT * FROM stores WHERE id = ?', storeId),
        db.all('SELECT * FROM categories WHERE store_id = ?', storeId),
        db.all('SELECT * FROM units WHERE store_id = ?', storeId),
        db.all('SELECT * FROM products WHERE store_id = ?', storeId),
        db.all('SELECT * FROM suppliers WHERE store_id = ?', storeId),
        db.all('SELECT * FROM orders WHERE store_id = ?', storeId),
        db.all('SELECT * FROM stock_movements WHERE store_id = ?', storeId),
        db.all('SELECT * FROM customers WHERE store_id = ?', storeId),
        db.all('SELECT * FROM sales WHERE store_id = ?', storeId),
        db.all('SELECT * FROM cash_variances WHERE store_id = ?', storeId),
        db.all('SELECT * FROM expenses WHERE store_id = ?', storeId),
        db.all('SELECT * FROM app_settings WHERE store_id = ?', storeId),
      ]);

    const snapshot = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      storeId,
      store,
      categories,
      units,
      products,
      suppliers,
      orders,
      stock_movements,
      customers,
      sales,
      cash_variances,
      expenses,
      app_settings,
    };
    await logAudit(storeId, req.user, 'EXPORT_BACKUP', 'backup', storeId, 'Téléchargement sauvegarde complète JSON');
    res.setHeader('Content-Disposition', `attachment; filename="FrigoGest_Backup_Store${storeId}_${todayISO()}.json"`);
    res.json(snapshot);
  })
);

import express, { type Request, type Response } from 'express';
import { isPostgres } from './db.ts';
import { authBillingRouter } from './routes/authBillingRoutes.ts';
import { catalogStockRouter } from './routes/catalogStockRoutes.ts';
import { ordersSalesRouter } from './routes/ordersSalesRoutes.ts';
import { financeAdminRouter } from './routes/financeAdminRoutes.ts';
import { superAdminRouter } from './routes/superAdminRoutes.ts';

export const apiRouter = express.Router();

apiRouter.get('/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    engine: isPostgres ? 'postgresql' : 'sqlite',
    timestamp: new Date().toISOString(),
  });
});

apiRouter.use(authBillingRouter);
apiRouter.use(catalogStockRouter);
apiRouter.use(ordersSalesRouter);
apiRouter.use(financeAdminRouter);
apiRouter.use(superAdminRouter);

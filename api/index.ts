import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { apiRouter } from '../src/server/routes.ts';
import { ensureDbReady } from '../src/server/db.ts';

const app = express();
app.use(
  express.json({
    limit: '15mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  })
);

app.use('/api', async (_req: Request, _res: Response, next: NextFunction) => {
  try {
    await ensureDbReady();
    next();
  } catch (err) {
    next(err);
  }
});

app.use('/api', apiRouter);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Vercel API Error:', err);
  res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur serveur interne.' });
});

export default app;

import 'dotenv/config';
import http from 'http';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import healthHandler from './api/health.js';
import catalogsHandler from './api/catalogs.js';
import permissionsHandler from './api/permissions.js';
import loginHandler from './api/auth/login.js';
import salidasHandler from './api/salidas.js';
import tasksHandler from './api/tasks.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';
const port = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use('/api', express.json({ limit: '512kb' }));

  // Return JSON (not Express HTML) on malformed JSON request bodies
  app.use('/api', (err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      res.status(400).json({ error: 'Formato JSON inválido.' });
      return;
    }
    next(err);
  });

  app.all('/api/health', (req, res) => {
    healthHandler(req, res);
  });

  app.all('/api/catalogs', async (req, res) => {
    await catalogsHandler(req, res);
  });

  app.all('/api/permissions', async (req, res) => {
    await permissionsHandler(req, res);
  });

  app.all('/api/auth/login', async (req, res) => {
    await loginHandler(req, res);
  });

  app.all('/api/salidas', async (req, res) => {
    await salidasHandler(req, res);
  });

  app.all('/api/tasks', async (req, res) => {
    await tasksHandler(req, res);
  });

  // Never let unknown /api/* paths fall through to the SPA index.html
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint de API no encontrado.' });
  });

  const httpServer = http.createServer(app);

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

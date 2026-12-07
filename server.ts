import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'path';
import { createIntegrationsRouter } from './server/integrations.ts';
import { createGeminiRouter } from './server/gemini.ts';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '30mb' }));
  app.use(cookieParser());

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'aranya-bff' });
  });

  // Mount unified BFF routers
  app.use(createIntegrationsRouter());
  app.use(createGeminiRouter());

  // Never let unknown /api/* routes fall through to Vite's SPA HTML fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'API route not found. Restart the dev server if backend routes were recently updated.',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Aranya server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Aranya server:', err);
  process.exit(1);
});

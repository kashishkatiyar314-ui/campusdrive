// Express app. createApp() builds the whole API from a repository, an object
// storage driver and the config. index.js picks the Supabase drivers in
// production and the in-memory demo drivers for local use.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { config as defaultConfig } from './config.js';
import { HttpError } from './errors.js';
import { createVault } from './vault.js';
import { createAuth } from './auth.js';
import { createAuthRoutes } from './routes/auth.js';
import { createFilesRoutes } from './routes/files.js';
import { createTenantRoutes } from './routes/tenants.js';
import { createShareRoutes } from './routes/share.js';

export function createApp({ repo, storage, config = defaultConfig, storageMode = 'memory-demo' }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // correct protocol and host behind Render's proxy

  const vault = createVault({ repo, storage, config });
  const auth = createAuth({ repo });

  app.use(
    cors({
      origin: config.corsOrigins.includes('*') ? true : config.corsOrigins,
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      exposedHeaders: ['Content-Disposition'],
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  // GET /health -> evaluators check this. Keep the keys roll_no, problem, commit.
  app.get('/health', (req, res) => {
    res.json({
      roll_no: config.rollNo,
      problem: config.problem,
      commit: config.commit,
      status: 'ok',
      storage: storageMode,
      time: new Date().toISOString(),
    });
  });

  app.use('/api/auth', createAuthRoutes({ repo, vault }));
  app.use('/api/files', createFilesRoutes({ vault, auth, config }));
  app.use('/api/tenants', createTenantRoutes({ repo, vault, auth }));
  app.use('/s', createShareRoutes({ vault }));

  // The built React app (web/dist copied to server/public) is served from here,
  // so the whole project runs on one URL when no separate static host is used.
  const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
  app.use(express.static(publicDir));

  app.use((req, res) => {
    if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/s/')) {
      res.sendFile(path.join(publicDir, 'index.html'), (err) => {
        if (err) res.status(404).json({ error: `No route for ${req.method} ${req.path}.`, code: 'NOT_FOUND' });
      });
      return;
    }
    res.status(404).json({ error: `No route for ${req.method} ${req.path}.`, code: 'NOT_FOUND' });
  });

  // All errors leave the API as JSON: { error, code, details? }
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) {
      const body = { error: err.message, code: err.code };
      if (err.details) body.details = err.details;
      res.status(err.status).json(body);
      return;
    }
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'The request body is not valid JSON.', code: 'BAD_JSON' });
      return;
    }
    if (err instanceof multer.MulterError) {
      res.status(400).json({ error: `Upload error: ${err.message}`, code: 'UPLOAD_ERROR' });
      return;
    }
    console.error('[campusdrive] unexpected error:', err);
    res.status(500).json({ error: 'Something went wrong on the server. Try again.', code: 'INTERNAL' });
  });

  return app;
}

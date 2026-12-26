// Public share links: GET /s/{token}. No login is needed.
// The link works until it expires, then it returns HTTP 410.

import express from 'express';
import { asyncHandler, sendFile } from '../util.js';

export function createShareRoutes({ vault }) {
  const router = express.Router();

  router.get(
    '/:token',
    asyncHandler(async (req, res) => {
      const out = await vault.openShare(req.params.token);
      sendFile(res, out);
    }),
  );

  return router;
}

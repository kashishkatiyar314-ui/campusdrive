// Tenant routes: quota meter, activity log, usage history and members.
// A user can read only the tenant they belong to.

import express from 'express';
import { HttpError } from '../errors.js';
import { asyncHandler } from '../util.js';

function clampLimit(value, fallback, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return fallback;
  return Math.min(n, max);
}

export function createTenantRoutes({ repo, vault, auth }) {
  const router = express.Router();
  router.use(auth.requireUser);

  function requireOwnTenant(req) {
    if (req.membership.tenantId !== req.params.id) {
      throw new HttpError(403, 'NOT_YOUR_TENANT', 'You can only view your own tenant.');
    }
    return req.membership.tenantId;
  }

  // GET /api/tenants/{id}/usage  -> quota meter
  router.get(
    '/:id/usage',
    asyncHandler(async (req, res) => {
      const tenantId = requireOwnTenant(req);
      res.json(await vault.buildUsage(tenantId));
    }),
  );

  // GET /api/tenants/{id}/activity -> activity log, newest first
  router.get(
    '/:id/activity',
    asyncHandler(async (req, res) => {
      const tenantId = requireOwnTenant(req);
      const limit = clampLimit(req.query.limit, 100, 200);
      const activity = await repo.listActivity(tenantId, limit);
      res.json({ activity });
    }),
  );

  // GET /api/tenants/{id}/usage-history -> usage snapshots for the chart (oldest first)
  router.get(
    '/:id/usage-history',
    asyncHandler(async (req, res) => {
      const tenantId = requireOwnTenant(req);
      const limit = clampLimit(req.query.limit, 60, 500);
      const history = await repo.listUsageSnapshots(tenantId, limit);
      res.json({ history });
    }),
  );

  // GET /api/tenants/{id}/members -> owner and members
  router.get(
    '/:id/members',
    asyncHandler(async (req, res) => {
      const tenantId = requireOwnTenant(req);
      const members = await repo.listMembers(tenantId);
      res.json({ members });
    }),
  );

  return router;
}

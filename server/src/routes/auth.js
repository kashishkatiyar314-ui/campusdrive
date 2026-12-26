// Auth routes: signup (creates a tenant and its owner), join with an invite
// code (member), login, and /api/me.

import express from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { HttpError } from '../errors.js';
import { createAuth, signToken } from '../auth.js';
import { asyncHandler } from '../util.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeInviteCode() {
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (let i = 0; i < 8; i += 1) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return code;
}

function cleanText(value, min, max, label) {
  if (typeof value !== 'string') throw new HttpError(400, 'INVALID_INPUT', `${label} is required.`);
  const text = value.trim();
  if (text.length < min || text.length > max) {
    throw new HttpError(400, 'INVALID_INPUT', `${label} must be ${min} to ${max} characters long.`);
  }
  return text;
}

function cleanEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) {
    throw new HttpError(400, 'INVALID_INPUT', 'Enter a valid email address.');
  }
  return email;
}

function cleanPassword(value) {
  if (typeof value !== 'string' || value.length < 6) {
    throw new HttpError(400, 'INVALID_INPUT', 'Password must be at least 6 characters long.');
  }
  if (value.length > 100) throw new HttpError(400, 'INVALID_INPUT', 'Password is too long.');
  return value;
}

const publicUser = (user) => ({ id: user.id, name: user.name, email: user.email });
const publicTenant = (tenant) => ({
  id: tenant.id,
  name: tenant.name,
  inviteCode: tenant.inviteCode,
  createdAt: tenant.createdAt,
});

export function createAuthRoutes({ repo, vault }) {
  const router = express.Router();
  const auth = createAuth({ repo });

  async function sessionPayload(user) {
    const membership = await repo.getMembershipByUser(user.id);
    return {
      token: signToken(user.id),
      user: publicUser(user),
      role: membership.role,
      tenant: publicTenant(membership.tenant),
    };
  }

  // Create a tenant. The user becomes its owner.
  router.post(
    '/signup',
    asyncHandler(async (req, res) => {
      const name = cleanText(req.body?.name, 1, 80, 'Your name');
      const email = cleanEmail(req.body?.email);
      const password = cleanPassword(req.body?.password);
      const tenantName = cleanText(req.body?.tenantName, 1, 80, 'Tenant name');

      if (await repo.findUserByEmail(email)) {
        throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists. Log in instead.');
      }

      let tenant = null;
      for (let attempt = 0; attempt < 5 && !tenant; attempt += 1) {
        const inviteCode = makeInviteCode();
        if (!(await repo.getTenantByInvite(inviteCode))) {
          tenant = await repo.createTenant({ name: tenantName, inviteCode });
        }
      }
      if (!tenant) throw new HttpError(500, 'CODE_FAILED', 'Could not create an invite code. Try again.');

      const user = await repo.createUser({ name, email, passwordHash: await bcrypt.hash(password, 10) });
      await repo.addMembership({ tenantId: tenant.id, userId: user.id, role: 'owner' });
      await vault.logActivity({
        tenantId: tenant.id,
        user,
        action: 'tenant_create',
        detail: `Created the tenant "${tenant.name}" and became its owner (invite code ${tenant.inviteCode})`,
      });

      res.status(201).json(await sessionPayload(user));
    }),
  );

  // Join an existing tenant with its invite code. The user becomes a member.
  router.post(
    '/join',
    asyncHandler(async (req, res) => {
      const inviteCode = String(req.body?.inviteCode ?? '').trim().toUpperCase();
      if (!inviteCode) {
        throw new HttpError(400, 'INVALID_INPUT', 'Enter the invite code from the tenant owner.');
      }
      const name = cleanText(req.body?.name, 1, 80, 'Your name');
      const email = cleanEmail(req.body?.email);
      const password = cleanPassword(req.body?.password);

      const tenant = await repo.getTenantByInvite(inviteCode);
      if (!tenant) {
        throw new HttpError(404, 'INVITE_NOT_FOUND', 'Invite code not found. Check the code with the tenant owner.');
      }
      if (await repo.findUserByEmail(email)) {
        throw new HttpError(409, 'EMAIL_TAKEN', 'This email is already registered. Log in with it instead.');
      }

      const user = await repo.createUser({ name, email, passwordHash: await bcrypt.hash(password, 10) });
      await repo.addMembership({ tenantId: tenant.id, userId: user.id, role: 'member' });
      await vault.logActivity({
        tenantId: tenant.id,
        user,
        action: 'join',
        detail: `${name} joined the tenant "${tenant.name}" as a member`,
      });

      res.status(201).json(await sessionPayload(user));
    }),
  );

  router.post(
    '/login',
    asyncHandler(async (req, res) => {
      const email = cleanEmail(req.body?.email);
      const password = String(req.body?.password ?? '');
      const user = await repo.findUserByEmail(email);
      const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
      if (!ok) throw new HttpError(401, 'BAD_LOGIN', 'Email or password is wrong.');
      res.json(await sessionPayload(user));
    }),
  );

  router.get(
    '/me',
    auth.requireUser,
    asyncHandler(async (req, res) => {
      res.json({
        user: publicUser(req.user),
        role: req.membership.role,
        tenant: publicTenant(req.membership.tenant),
      });
    }),
  );

  return router;
}

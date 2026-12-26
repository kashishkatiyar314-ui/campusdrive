// Stateless sessions: the server signs a JWT and keeps no session in memory.
// Each request carries the JWT in the "Authorization: Bearer <token>" header.

import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { HttpError } from './errors.js';

export function signToken(userId) {
  return jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

export function createAuth({ repo }) {
  async function requireUser(req, res, next) {
    try {
      const header = req.headers.authorization || '';
      const [scheme, token] = header.split(' ');
      if (scheme !== 'Bearer' || !token) {
        throw new HttpError(
          401,
          'NO_TOKEN',
          'Log in to continue. Send the token in an "Authorization: Bearer <token>" header.',
        );
      }

      let payload;
      try {
        payload = jwt.verify(token, config.jwtSecret);
      } catch {
        throw new HttpError(401, 'BAD_TOKEN', 'Your session is not valid. Log in again.');
      }

      const user = await repo.getUserById(payload.sub);
      if (!user) {
        throw new HttpError(401, 'BAD_TOKEN', 'Your session is not valid. Log in again.');
      }

      const membership = await repo.getMembershipByUser(user.id);
      if (!membership) {
        throw new HttpError(403, 'NO_TENANT', 'This account does not belong to a tenant.');
      }

      req.user = { id: user.id, name: user.name, email: user.email };
      req.membership = membership; // { tenantId, role, tenant }
      next();
    } catch (err) {
      next(err);
    }
  }

  return { requireUser };
}

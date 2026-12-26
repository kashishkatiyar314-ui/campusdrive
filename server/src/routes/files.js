// File routes. All of them require a logged-in user and work only inside the
// tenant of that user.

import express from 'express';
import multer from 'multer';
import { HttpError } from '../errors.js';
import { asyncHandler, sendFile } from '../util.js';

function parseVersion(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw new HttpError(400, 'BAD_VERSION', 'Version must be a whole number of 1 or more.');
  }
  return n;
}

export function createFilesRoutes({ vault, auth, config }) {
  const router = express.Router();
  router.use(auth.requireUser);

  // Files are held in memory only while the request runs, then sent to object
  // storage. Nothing is written to the server disk.
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.quotaBytes, files: 1 },
  });

  function uploadSingle(req, res, next) {
    upload.single('file')(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        vault.tooLargeError(req.membership).then((e) => next(e), next);
        return;
      }
      if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        next(new HttpError(400, 'WRONG_FIELD', 'Send the file in a multipart form field named "file".'));
        return;
      }
      next(new HttpError(400, 'UPLOAD_ERROR', `Could not read the upload: ${err.message}`));
    });
  }

  // Upload a file. An existing name gets a new version.
  router.post(
    '/',
    uploadSingle,
    asyncHandler(async (req, res) => {
      const result = await vault.upload({
        membership: req.membership,
        user: req.user,
        file: req.file,
      });
      res.status(201).json(result);
    }),
  );

  // List files of the tenant (latest version of each file).
  router.get(
    '/',
    asyncHandler(async (req, res) => {
      res.json(await vault.listFiles(req.membership));
    }),
  );

  // One file with all its versions.
  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      res.json(await vault.getFileDetails(req.membership, req.params.id));
    }),
  );

  // Download the latest version, or ?version=N. ?inline=1 opens it in the browser.
  router.get(
    '/:id/download',
    asyncHandler(async (req, res) => {
      const out = await vault.download({
        membership: req.membership,
        user: req.user,
        fileId: req.params.id,
        version: parseVersion(req.query.version),
        inline: req.query.inline === '1',
      });
      sendFile(res, out);
    }),
  );

  // Create an expiring share link. Optional body: { "version": N }.
  router.post(
    '/:id/share',
    asyncHandler(async (req, res) => {
      const out = await vault.createShare({
        membership: req.membership,
        user: req.user,
        fileId: req.params.id,
        version: parseVersion(req.body?.version),
      });
      const origin = config.publicBaseUrl || `${req.protocol}://${req.get('host')}`;
      res.status(201).json({ ...out, path: `/s/${out.token}`, url: `${origin}/s/${out.token}` });
    }),
  );

  // Restore an old version. The content becomes a new latest version.
  router.post(
    '/:id/versions/:version/restore',
    asyncHandler(async (req, res) => {
      const out = await vault.restore({
        membership: req.membership,
        user: req.user,
        fileId: req.params.id,
        version: parseVersion(req.params.version),
      });
      res.json(out);
    }),
  );

  // Delete a file with all its versions. Its space is freed at once.
  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      const out = await vault.remove({
        membership: req.membership,
        user: req.user,
        fileId: req.params.id,
      });
      res.json(out);
    }),
  );

  return router;
}

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { LabelingStore, canAccessDataset, derivePrimaryLabel } from './db.js';
import { parseDatasetUpload, normalizeImportedRows, inferDisplayColumns, profileColumns } from './importer.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const UPLOADS_DIR = path.join(ROOT, 'data', 'uploads');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

function signSession(username, secret) {
  const payload = Buffer.from(JSON.stringify({ username, iat: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySession(token, secret) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data?.username ? data : null;
  } catch {
    return null;
  }
}

async function readJsonBody(req, maxBytes = Number(process.env.MAX_UPLOAD_MB || 100) * 1024 * 1024) {
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('Payload too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
}

function sanitizeUser(u, includeInviteToken = false) {
  if (!u) return null;
  const { inviteToken, ...rest } = u;
  return includeInviteToken
    ? { ...rest, inviteToken, hasPendingInvite: Boolean(inviteToken) }
    : { ...rest, hasPendingInvite: Boolean(inviteToken) };
}

function inferDatasetIcon(normalizedRows) {
  if (!normalizedRows.length) return 'table';
  if (normalizedRows.some((r) => r.task_type === 'bbox' || r.image_url)) return 'image';
  if (normalizedRows.every((r) => r.task_type === 'rating')) return 'star';
  if (normalizedRows.every((r) => r.task_type === 'multi_choice')) return 'tag';
  if (normalizedRows.every((r) => r.task_type === 'single_choice')) return 'news';
  return 'table';
}

export function createApp({
  dbPath = process.env.DATAVIEW_DB_PATH || path.join(ROOT, 'data', 'labeling.sqlite'),
  configPath = path.join(ROOT, 'config.json'),
  password = process.env.TEAM_PASSWORD || '',
  sessionSecret = process.env.SESSION_SECRET || '',
  autoSeedSample = false,
} = {}) {
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const store = new LabelingStore(dbPath);
  if (!sessionSecret) {
    let persisted = store.getSetting('sessionSecret', '');
    if (!persisted) {
      persisted = crypto.randomBytes(32).toString('hex');
      store.setSetting('sessionSecret', persisted);
    }
    sessionSecret = persisted;
  }
  if (autoSeedSample && store.listDatasets().length === 0) {
    const samplePath = path.join(ROOT, 'data', 'sample-items.jsonl');
    if (fs.existsSync(samplePath)) {
      store.seedFromJsonl(samplePath, config.defaultOptionsByTask || {}, password);
    }
  }

  function getWorkspaceConfig() {
    return {
      projectTitle: store.getSetting('projectTitle', config.projectTitle || 'Dataview'),
      guidelines: store.getSetting('guidelines', config.guidelines || ''),
      lockMinutes: Number(store.getSetting('lockMinutes', config.lockMinutes || 15)),
    };
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname;
      const cookies = parseCookies(req.headers.cookie || '');
      const session = verifySession(cookies.dv_session, sessionSecret);
      let currentUser = session ? store.getUserByUsername(session.username) : null;
      if (!currentUser) {
        const authHeader = String(req.headers.authorization || '');
        if (authHeader.startsWith('Bearer ')) {
          currentUser = store.authenticateApiKey(authHeader.slice(7).trim());
        }
      }

      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, status: 'healthy' });
      }

      if (pathname === '/api/config' && req.method === 'GET') {
        return sendJson(res, 200, {
          ...getWorkspaceConfig(),
          hasUsers: store.listUsers().length > 0,
        });
      }

      if (pathname === '/api/me' && req.method === 'GET') {
        const unreadCount = currentUser ? store.listNotifications(currentUser.id, 1).unreadCount : 0;
        return sendJson(res, 200, {
          authenticated: Boolean(currentUser),
          user: sanitizeUser(currentUser, false),
          unreadNotifications: unreadCount,
        });
      }

      // --- AUTH: EMAIL + PERSONAL PASSWORD / INVITE ACCEPT / REGISTER ---
      if (pathname === '/api/login' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const identifier = String(body.email || body.reviewer || '').trim();
        const inputPass = String(body.password || '');

        if (!identifier || !inputPass) {
          return sendJson(res, 400, { error: 'Email and password are required.' });
        }

        const user = store.authenticateUser(identifier, inputPass);
        if (!user) {
          return sendJson(res, 401, { error: 'Invalid email or password.' });
        }

        const token = signSession(user.username, sessionSecret);
        return sendJson(
          res,
          200,
          { ok: true, user: sanitizeUser(user, false) },
          {
            'Set-Cookie': `dv_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`,
          }
        );
      }

      if (pathname === '/api/register' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const email = String(body.email || '').trim().toLowerCase();
        const displayName = String(body.displayName || '').trim();
        const inputPass = String(body.password || '');

        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          return sendJson(res, 400, { error: 'Enter a valid email address.' });
        }
        if (inputPass.length < 6) {
          return sendJson(res, 400, { error: 'Password must be at least 6 characters.' });
        }
        if (store.getUserByEmail(email)) {
          return sendJson(res, 409, { error: 'An account with this email already exists. Sign in instead.' });
        }

        const isFirstUser = store.listUsers().length === 0;
        const user = store.createUser({
          email,
          displayName: displayName || email.split('@')[0],
          password: inputPass,
          role: isFirstUser ? 'owner' : 'annotator',
          allowedDatasets: ['*'],
          allowedTaskTypes: ['*'],
        });
        const token = signSession(user.username, sessionSecret);
        return sendJson(
          res,
          201,
          { ok: true, user: sanitizeUser(user, false) },
          {
            'Set-Cookie': `dv_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`,
          }
        );
      }

      if (pathname === '/api/invite' && req.method === 'GET') {
        const token = url.searchParams.get('token') || '';
        const invited = store.getUserByInviteToken(token);
        if (!invited) {
          return sendJson(res, 404, { valid: false, error: 'Invite link is invalid or has already been used.' });
        }
        return sendJson(res, 200, {
          valid: true,
          email: invited.email,
          displayName: invited.displayName,
          role: invited.role,
        });
      }

      if (pathname === '/api/accept-invite' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = store.acceptInvite(body.token, body.password, body.displayName);
        if (!result.ok) return sendJson(res, 400, { error: result.error });
        const sessionToken = signSession(result.user.username, sessionSecret);
        return sendJson(
          res,
          200,
          { ok: true, user: sanitizeUser(result.user, false) },
          {
            'Set-Cookie': `dv_session=${encodeURIComponent(sessionToken)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`,
          }
        );
      }

      if (pathname === '/api/logout' && req.method === 'POST') {
        return sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': 'dv_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' }
        );
      }

      if (pathname.startsWith('/api/')) {
        if (!currentUser) {
          return sendJson(res, 401, { error: 'Sign in required.' });
        }
        const isAdmin = currentUser.role === 'owner' || currentUser.role === 'co_admin';
        const wsConfig = getWorkspaceConfig();

        // --- TEAM ASSIGNMENT BOARD (PANO) ---
        if (pathname === '/api/board' && req.method === 'GET') {
          const datasetId = url.searchParams.get('datasetId') ? Number(url.searchParams.get('datasetId')) : null;
          return sendJson(res, 200, store.getAssignmentBoard(currentUser, datasetId));
        }

        if (pathname === '/api/board/tasks' && req.method === 'GET') {
          return sendJson(res, 200, store.listBoardTasks(currentUser));
        }

        if (pathname === '/api/board/tasks' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = store.createBoardTask(currentUser, {
            assigneeUsername: body.assigneeUsername || currentUser.username,
            text: body.text || '',
            datasetId: body.datasetId || null,
          });
          if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
          return sendJson(res, 201, result);
        }

        const boardTaskMatch = pathname.match(/^\/api\/board\/tasks\/(\d+)$/);
        if (boardTaskMatch) {
          const tid = Number(boardTaskMatch[1]);
          if (req.method === 'PATCH') {
            const body = await readJsonBody(req);
            const result = store.updateBoardTask(currentUser, tid, {
              text: body.text,
              isDone: body.isDone,
            });
            if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
            return sendJson(res, 200, result);
          }
          if (req.method === 'DELETE') {
            const result = store.deleteBoardTask(currentUser, tid);
            if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
            return sendJson(res, 200, result);
          }
        }

        // --- DATASET RELEASES (SEMVER SNAPSHOTS) ---
        if (pathname === '/api/releases' && req.method === 'GET') {
          const datasetId = url.searchParams.get('datasetId') ? Number(url.searchParams.get('datasetId')) : null;
          return sendJson(res, 200, { releases: store.listReleases(currentUser, datasetId) });
        }

        const dsReleaseMatch = pathname.match(/^\/api\/datasets\/(\d+)\/releases$/);
        if (dsReleaseMatch) {
          const dsId = Number(dsReleaseMatch[1]);
          if (req.method === 'GET') {
            return sendJson(res, 200, { releases: store.listReleases(currentUser, dsId) });
          }
          if (req.method === 'POST') {
            const body = await readJsonBody(req);
            const result = store.publishRelease(currentUser, dsId, {
              version: body.version || '',
              notes: body.notes || '',
            });
            if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
            return sendJson(res, 201, result);
          }
        }

        const relExportMatch = pathname.match(/^\/api\/releases\/(\d+)\/export$/);
        if (relExportMatch && req.method === 'GET') {
          const rel = store.getReleaseById(Number(relExportMatch[1]));
          if (!rel) return sendJson(res, 404, { error: 'Release not found.' });
          if (!canAccessDataset(currentUser, rel.datasetId)) return sendJson(res, 403, { error: 'Access denied.' });
          const fmt = url.searchParams.get('format') === 'jsonl' ? 'jsonl' : 'csv';
          const out = store.exportRelease(rel.id, fmt);
          if (!out) return sendJson(res, 404, { error: 'Release not found.' });
          res.writeHead(200, {
            'Content-Type': out.contentType,
            'Content-Disposition': `attachment; filename="${out.filename}"`,
          });
          return res.end(out.body);
        }

        // --- API KEYS (MCP & PROGRAMMATIC ACCESS) ---
        if (pathname === '/api/api-keys' && req.method === 'GET') {
          return sendJson(res, 200, { keys: store.listApiKeys(currentUser) });
        }

        if (pathname === '/api/api-keys' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = store.createApiKey(currentUser, body.name || '');
          if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
          return sendJson(res, 201, result);
        }

        const apiKeyDelMatch = pathname.match(/^\/api\/api-keys\/(\d+)$/);
        if (apiKeyDelMatch && req.method === 'DELETE') {
          const result = store.revokeApiKey(currentUser, Number(apiKeyDelMatch[1]));
          if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
          return sendJson(res, 200, result);
        }

        // --- AUDIT LOGS ---
        if (pathname === '/api/audit-logs' && req.method === 'GET') {
          const limit = Number(url.searchParams.get('limit') || 120);
          const result = store.listAuditLogs(currentUser, limit);
          if (!result.ok) return sendJson(res, result.status || 403, { error: result.error });
          return sendJson(res, 200, result);
        }

        // --- MODEL EVALUATION & COMPARISON ---
        if (pathname === '/api/models/template' && req.method === 'GET') {
          const sample = [
            'external_id,prediction,confidence',
            'REC-101,Pessimistic,0.92',
            'REC-102,Optimistic,0.95',
            'REC-103,Neutral,0.88',
            'REC-112,Optimistic,0.91',
          ].join('\r\n') + '\r\n';
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="dataview-model-predictions.csv"',
          });
          return res.end(sample);
        }

        if (pathname === '/api/models/compare' && req.method === 'GET') {
          const runA = Number(url.searchParams.get('runA'));
          const runB = Number(url.searchParams.get('runB'));
          if (!runA || !runB) return sendJson(res, 400, { error: 'Select two model runs to compare.' });
          const result = store.compareModelRuns(currentUser, runA, runB);
          if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
          return sendJson(res, 200, result);
        }

        if (pathname === '/api/models' && req.method === 'GET') {
          const datasetId = url.searchParams.get('datasetId') ? Number(url.searchParams.get('datasetId')) : null;
          return sendJson(res, 200, { runs: store.listModelRuns(currentUser, datasetId) });
        }

        if (pathname === '/api/models' && req.method === 'POST') {
          const body = await readJsonBody(req);
          let predictions = Array.isArray(body.predictions) ? body.predictions : [];
          let parsedReport = null;

          if (!predictions.length && (body.contentText || body.contentBase64)) {
            const fname = String(body.filename || 'results.csv');
            const textStr = body.contentText || Buffer.from(String(body.contentBase64), 'base64').toString('utf8');
            const trimmed = textStr.trim();

            // Try JSON object first (HuggingFace eval_results.json / trainer_state.json / sklearn report / metrics JSON)
            if (trimmed.startsWith('{')) {
              try {
                const obj = JSON.parse(trimmed);
                parsedReport = store.parseExternalTrainingOutput({ rawJson: obj });
              } catch {}
            }

            if (!parsedReport) {
              const rows = parseDatasetUpload({
                filename: fname,
                contentText: body.contentText || '',
                contentBase64: body.contentBase64 || '',
              });
              parsedReport = store.parseExternalTrainingOutput({ rawRows: rows });
              if (!parsedReport) predictions = rows;
            }
          }

          const result = store.createModelRun(currentUser, {
            datasetId: Number(body.datasetId),
            releaseId: body.releaseId ? Number(body.releaseId) : null,
            name: body.name,
            modelFamily: body.modelFamily || '',
            notes: body.notes || '',
            sourceFormat: parsedReport?.sourceFormat || 'predictions',
            metrics: parsedReport?.metrics || null,
            predictions,
          });
          if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
          return sendJson(res, 201, result);
        }

        const modelDelMatch = pathname.match(/^\/api\/models\/(\d+)$/);
        if (modelDelMatch && req.method === 'DELETE') {
          const result = store.deleteModelRun(currentUser, Number(modelDelMatch[1]));
          if (!result.ok) return sendJson(res, result.status || 400, { error: result.error });
          return sendJson(res, 200, result);
        }

        // --- NOTIFICATIONS ---
        if (pathname === '/api/notifications' && req.method === 'GET') {
          return sendJson(res, 200, store.listNotifications(currentUser.id, 30));
        }

        if (pathname === '/api/notifications/read' && req.method === 'POST') {
          const body = await readJsonBody(req);
          store.markNotificationRead(currentUser.id, body.notificationId || null);
          return sendJson(res, 200, { ok: true, ...store.listNotifications(currentUser.id, 30) });
        }

        // --- DATASETS ---
        if (pathname === '/api/datasets' && req.method === 'GET') {
          return sendJson(res, 200, {
            datasets: store.listDatasets(currentUser),
            stats: store.getStats(currentUser),
          });
        }

        if (pathname === '/api/datasets' && req.method === 'POST') {
          if (!currentUser.canImport) {
            return sendJson(res, 403, { error: 'You do not have permission to create datasets.' });
          }
          const body = await readJsonBody(req);
          const name = String(body.name || '').trim();
          if (!name) return sendJson(res, 400, { error: 'Dataset name is required.' });
          const ds = store.createDataset({
            name,
            description: body.description || '',
            icon: body.icon || 'table',
            reviewMode: body.reviewMode || 'direct',
            createdBy: currentUser.username,
          });
          return sendJson(res, 201, { ok: true, dataset: ds });
        }

        // Dataset assignment workload summary (Owner / Co-Admin)
        const dsAssignMatch = pathname.match(/^\/api\/datasets\/(\d+)\/assignments$/);
        if (dsAssignMatch && req.method === 'GET') {
          if (!isAdmin) return sendJson(res, 403, { error: 'Only Owner or Co-Admin can manage assignments.' });
          const dsId = Number(dsAssignMatch[1]);
          const ds = store.getDatasetById(dsId);
          if (!ds) return sendJson(res, 404, { error: 'Dataset not found.' });
          const eligible = store
            .listUsers()
            .filter((u) => u.canLabel && canAccessDataset(u, dsId))
            .map((u) => sanitizeUser(u, false));
          return sendJson(res, 200, {
            dataset: ds,
            summary: store.getDatasetAssignmentSummary(dsId),
            eligible,
          });
        }

        const dsClassesMatch = pathname.match(/^\/api\/datasets\/(\d+)\/classes$/);
        if (dsClassesMatch && req.method === 'POST') {
          const dsId = Number(dsClassesMatch[1]);
          if (!canAccessDataset(currentUser, dsId)) {
            return sendJson(res, 403, { error: 'No access to this dataset.' });
          }
          if (!currentUser.canLabel && !isAdmin) {
            return sendJson(res, 403, { error: 'You do not have permission to edit classes.' });
          }
          const body = await readJsonBody(req);
          const result = store.updateDatasetVisualClasses(dsId, body.classes);
          if (!result.ok) return sendJson(res, 400, { error: result.error });
          return sendJson(res, 200, result);
        }

        // Direct per-record photo attach (no filename matching needed!)
        const itemPhotoMatch = pathname.match(/^\/api\/items\/(\d+)\/photos$/);
        if (itemPhotoMatch && req.method === 'POST') {
          const itemId = Number(itemPhotoMatch[1]);
          if (!currentUser.canLabel && !isAdmin) {
            return sendJson(res, 403, { error: 'You do not have permission to attach photos.' });
          }
          const body = await readJsonBody(req);
          const images = Array.isArray(body.images) ? body.images : [];
          if (!images.length) return sendJson(res, 400, { error: 'Select one or more image files.' });

          const targetDir = path.join(UPLOADS_DIR, `item-${itemId}`);
          fs.mkdirSync(targetDir, { recursive: true });
          const savedPhotos = [];
          images.forEach((img, idx) => {
            const origName = path.basename(String(img.filename || `photo-${idx + 1}.jpg`));
            const ext = (path.extname(origName).toLowerCase() || '.jpg').replace(/[^.a-z0-9]/g, '');
            const safeBase = path.basename(origName, path.extname(origName)).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 50) || `photo-${idx + 1}`;
            const storedName = `${Date.now()}-${idx + 1}-${safeBase}${ext}`;
            const fileBuf = Buffer.from(String(img.contentBase64 || ''), 'base64');
            if (!fileBuf.length) return;
            fs.writeFileSync(path.join(targetDir, storedName), fileBuf);
            savedPhotos.push({
              originalName: origName,
              url: `/uploads/item-${itemId}/${encodeURIComponent(storedName)}`,
            });
          });

          const result = store.attachPhotosToItem(itemId, savedPhotos, config.defaultOptionsByTask?.bbox || []);
          if (!result.ok) return sendJson(res, 404, { error: result.error });
          return sendJson(res, 200, result);
        }

        // Attach multiple local photos to an existing dataset by matching filenames against photo_id / external_id
        const dsAttachMatch = pathname.match(/^\/api\/datasets\/(\d+)\/attach-photos$/);
        if (dsAttachMatch && req.method === 'POST') {
          const dsId = Number(dsAttachMatch[1]);
          if (!currentUser.canImport && !isAdmin) {
            return sendJson(res, 403, { error: 'You do not have permission to attach photos.' });
          }
          if (!canAccessDataset(currentUser, dsId)) {
            return sendJson(res, 403, { error: 'No access to this dataset.' });
          }
          const ds = store.getDatasetById(dsId);
          if (!ds) return sendJson(res, 404, { error: 'Dataset not found.' });

          const body = await readJsonBody(req);
          const images = Array.isArray(body.images) ? body.images : [];
          if (!images.length) return sendJson(res, 400, { error: 'Select one or more image files.' });

          const dsDir = path.join(UPLOADS_DIR, String(dsId));
          fs.mkdirSync(dsDir, { recursive: true });

          const savedPhotos = [];
          images.forEach((img, idx) => {
            const origName = path.basename(String(img.filename || `photo-${idx + 1}.png`));
            const ext = (path.extname(origName).toLowerCase() || '.png').replace(/[^.a-z0-9]/g, '');
            const safeBase = path.basename(origName, path.extname(origName)).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 60) || `photo-${idx + 1}`;
            const storedName = `${Date.now()}-${idx + 1}-${safeBase}${ext}`;
            const fileBuf = Buffer.from(String(img.contentBase64 || ''), 'base64');
            if (!fileBuf.length) return;
            fs.writeFileSync(path.join(dsDir, storedName), fileBuf);
            savedPhotos.push({
              originalName: origName,
              url: `/uploads/${dsId}/${encodeURIComponent(storedName)}`,
            });
          });

          const result = store.attachPhotosToDataset(dsId, savedPhotos, config.defaultOptionsByTask?.bbox || []);
          return sendJson(res, 200, {
            ok: true,
            ...result,
            dataset: store.getDatasetById(dsId),
            stats: store.getStats(currentUser, dsId),
          });
        }

        // Direct local image upload (1 or multiple photos -> creates/appends image dataset)
        if (pathname === '/api/upload-images' && req.method === 'POST') {
          if (!currentUser.canImport) {
            return sendJson(res, 403, { error: 'You do not have permission to import datasets.' });
          }
          const body = await readJsonBody(req);
          const images = Array.isArray(body.images) ? body.images : [];
          if (!images.length) return sendJson(res, 400, { error: 'No image files provided.' });

          let targetDs = body.datasetId ? store.getDatasetById(Number(body.datasetId)) : null;
          let createdNew = false;
          if (!targetDs) {
            const cleanName = String(body.datasetName || '').trim() || `Photo Dataset ${new Date().toISOString().slice(0, 10)}`;
            targetDs = store.createDataset({
              name: cleanName,
              description: `${images.length} uploaded photo(s)`,
              icon: 'image',
              reviewMode: body.reviewMode || 'direct',
              columns: {
                idHeader: 'Photo',
                primaryHeader: 'Filename',
                secondaryHeader: 'Uploaded',
                visibleColumns: ['external_id', 'title', 'date_label'],
              },
              createdBy: currentUser.username,
            });
            createdNew = true;
          } else if (!canAccessDataset(currentUser, targetDs.id)) {
            return sendJson(res, 403, { error: 'No access to target dataset.' });
          }

          const dsDir = path.join(UPLOADS_DIR, String(targetDs.id));
          fs.mkdirSync(dsDir, { recursive: true });

          const rawClasses = String(body.customClasses || '').trim();
          const bboxColors = ['#2563eb', '#0d9488', '#d97706', '#dc2626', '#7c3aed', '#0284c7'];
          const classes = rawClasses
            ? rawClasses.split(/[|,]/).map((s) => s.trim()).filter(Boolean).map((lbl, i) => ({ id: lbl, label: lbl, color: bboxColors[i % bboxColors.length] }))
            : config.defaultOptionsByTask?.bbox || [{ id: 'Object', label: 'Object', color: '#2563eb' }];

          const records = [];
          const today = new Date().toISOString().slice(0, 10);
          images.forEach((img, idx) => {
            const origName = path.basename(String(img.filename || `photo-${idx + 1}.png`));
            const ext = (path.extname(origName).toLowerCase() || '.png').replace(/[^.a-z0-9]/g, '');
            const safeBase = path.basename(origName, path.extname(origName)).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 40) || `photo-${idx + 1}`;
            const storedName = `${Date.now()}-${idx + 1}-${safeBase}${ext}`;
            const fileBuf = Buffer.from(String(img.contentBase64 || ''), 'base64');
            if (!fileBuf.length) return;
            fs.writeFileSync(path.join(dsDir, storedName), fileBuf);

            const urlPath = `/uploads/${targetDs.id}/${encodeURIComponent(storedName)}`;
            records.push({
              external_id: `IMG-${String(idx + 1).padStart(3, '0')}`,
              source: 'Uploaded photo',
              date_label: today,
              title: origName,
              excerpt: '',
              full_text: '',
              image_url: urlPath,
              images: [{ url: urlPath, name: origName }],
              task_type: 'bbox',
              options: classes,
              metadata: { rawFields: { external_id: `IMG-${String(idx + 1).padStart(3, '0')}`, title: origName, date_label: today } },
            });
          });

          const resImport = store.importRecords(records, { datasetId: targetDs.id, mode: 'append' });
          if (createdNew) {
            store.grantDatasetAccess(targetDs.id, {
              grantAllAnnotators: body.grantAllAnnotators !== false,
              userIds: Array.isArray(body.grantUserIds) ? body.grantUserIds : [],
            });
          }

          return sendJson(res, 200, {
            ok: true,
            dataset: store.getDatasetById(targetDs.id),
            inserted: resImport.inserted,
            stats: store.getStats(currentUser),
          });
        }

        const dsMatch = pathname.match(/^\/api\/datasets\/(\d+)$/);
        if (dsMatch) {
          const dsId = Number(dsMatch[1]);
          if (req.method === 'PATCH') {
            if (!isAdmin) return sendJson(res, 403, { error: 'Only Owner or Co-Admin can edit datasets.' });
            const body = await readJsonBody(req);
            const updated = store.updateDataset(dsId, body);
            if (!updated) return sendJson(res, 404, { error: 'Dataset not found.' });
            return sendJson(res, 200, { ok: true, dataset: updated });
          }
          if (req.method === 'DELETE') {
            if (!currentUser.canDeleteDataset) {
              return sendJson(res, 403, { error: 'You do not have permission to delete datasets.' });
            }
            const deleted = store.deleteDataset(dsId);
            if (!deleted) return sendJson(res, 404, { error: 'Dataset not found.' });
            return sendJson(res, 200, { ok: true });
          }
        }

        // --- STATS / OVERVIEW ---
        if (pathname === '/api/stats' && req.method === 'GET') {
          const datasetId = url.searchParams.get('datasetId') ? Number(url.searchParams.get('datasetId')) : null;
          if (datasetId && !canAccessDataset(currentUser, datasetId)) {
            return sendJson(res, 403, { error: 'No access to this dataset.' });
          }
          return sendJson(res, 200, store.getStats(currentUser, datasetId));
        }

        // --- ITEMS ---
        if (pathname === '/api/items' && req.method === 'GET') {
          const datasetId = url.searchParams.get('datasetId') ? Number(url.searchParams.get('datasetId')) : null;
          if (datasetId && !canAccessDataset(currentUser, datasetId)) {
            return sendJson(res, 403, { error: 'You do not have access to this dataset.' });
          }
          const dataset = datasetId
            ? store.listDatasets(currentUser).find((d) => d.id === datasetId) || store.getDatasetById(datasetId)
            : null;
          const allMatching = store.listItems(
            {
              datasetId,
              status: url.searchParams.get('status') || 'all',
              qaStatus: url.searchParams.get('qaStatus') || '',
              assignedTo: url.searchParams.get('assignedTo') || '',
              reviewer: url.searchParams.get('reviewer') || '',
              label: url.searchParams.get('label') || '',
              taskType: url.searchParams.get('taskType') || '',
              q: url.searchParams.get('q') || '',
            },
            currentUser
          );
          const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
          const limit = url.searchParams.get('limit')
            ? Math.max(1, Math.min(500, Number(url.searchParams.get('limit')) || 100))
            : 100;
          const totalFiltered = allMatching.length;
          const totalPages = Math.max(1, Math.ceil(totalFiltered / limit));
          const safePage = Math.min(page, totalPages);
          const start = (safePage - 1) * limit;
          const pageItems = allMatching.slice(start, start + limit);

          return sendJson(res, 200, {
            items: pageItems,
            pagination: {
              page: safePage,
              limit,
              totalFiltered,
              totalPages,
            },
            dataset,
            columns: dataset?.columns || { idHeader: 'ID', primaryHeader: 'Title', secondaryHeader: 'Dataset', extraColumns: [] },
            stats: store.getStats(currentUser, datasetId),
            globalStats: store.getStats(currentUser),
          });
        }

        // --- CLAIM / SUBMIT / SKIP / QA / ASSIGN / BULK ---
        if (pathname === '/api/claim' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = store.claimItem(body.itemId || null, currentUser.username, wsConfig.lockMinutes);
          if (!result.ok) return sendJson(res, 409, { error: result.error });
          return sendJson(res, 200, { item: result.item });
        }

        if (pathname === '/api/submit' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = store.saveAnnotation({
            itemId: body.itemId,
            user: currentUser,
            value: body.value,
            notes: body.notes || '',
            allowUpdate: true,
            forceResolve: Boolean(body.forceResolve && isAdmin),
          });
          if (!result.ok) {
            return sendJson(res, result.status || 400, { error: result.error });
          }
          return sendJson(res, 200, {
            ok: true,
            item: result.item,
            stats: store.getStats(currentUser, result.item.dataset_id),
            globalStats: store.getStats(currentUser),
          });
        }

        if (pathname === '/api/qa' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = store.reviewQaDecision(currentUser, body.itemId, {
            decision: body.decision,
            feedback: body.feedback || '',
          });
          if (!result.ok) {
            return sendJson(res, result.status || 400, { error: result.error });
          }
          return sendJson(res, 200, {
            ok: true,
            item: result.item,
            stats: store.getStats(currentUser, result.item.dataset_id),
            globalStats: store.getStats(currentUser),
          });
        }

        if (pathname === '/api/assign' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = store.assignItems(currentUser, {
            itemIds: body.itemIds || [],
            assigneeUsername: body.assigneeUsername || '',
            assignees: Array.isArray(body.assignees) ? body.assignees : [],
            datasetId: body.datasetId ? Number(body.datasetId) : null,
            autoSplit: Boolean(body.autoSplit),
            rangeStart: body.rangeStart != null && body.rangeStart !== '' ? Number(body.rangeStart) : null,
            rangeEnd: body.rangeEnd != null && body.rangeEnd !== '' ? Number(body.rangeEnd) : null,
            scope: body.scope || 'pending_and_ai',
          });
          if (!result.ok) {
            return sendJson(res, result.status || 400, { error: result.error });
          }
          return sendJson(res, 200, result);
        }

        if (pathname === '/api/bulk' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = store.bulkAction(currentUser, {
            action: body.action,
            itemIds: body.itemIds || [],
          });
          if (!result.ok) {
            return sendJson(res, result.status || 400, { error: result.error });
          }
          return sendJson(res, 200, result);
        }

        if (pathname === '/api/skip' && req.method === 'POST') {
          const body = await readJsonBody(req);
          if (body.itemId) store.releaseLock(body.itemId, currentUser.username);
          return sendJson(res, 200, { ok: true });
        }

        // --- IMPORT (JSON / PASTE OR RAW BINARY) ---
        const handleImportPayload = ({
          rawRows,
          filename,
          previewOnly,
          mode,
          datasetId,
          datasetName,
          reviewMode,
          overrideTaskType,
          customOptions,
          columnMap,
          grantAllAnnotators,
          grantUserIds,
        }) => {
          if (!rawRows.length) {
            return { status: 400, payload: { error: 'No valid rows found in the uploaded file.' } };
          }
          const inferredCols = inferDisplayColumns(rawRows, columnMap || {});

          if (previewOnly) {
            const colProfiles = profileColumns(rawRows);
            const sampleRows = rawRows.length > 500 ? rawRows.slice(0, 500) : rawRows;
            const previewNorm = normalizeImportedRows(sampleRows, {
              overrideTaskType: overrideTaskType || '',
              customOptions: customOptions || null,
              columnMap: columnMap || {},
              defaultOptionsByTask: config.defaultOptionsByTask || {},
            });
            const typeCounts = {};
            let suggestedCount = 0;
            for (const r of previewNorm) {
              typeCounts[r.task_type] = (typeCounts[r.task_type] || 0) + 1;
              if (r.metadata?.suggestedAnnotation) suggestedCount += 1;
            }
            return {
              status: 200,
              payload: {
                ok: true,
                rowCount: rawRows.length,
                suggestedCount,
                detectedTypes: typeCounts,
                columns: colProfiles.map((p) => p.key),
                columnProfiles: colProfiles,
                displayColumns: inferredCols,
                preview: previewNorm.slice(0, 6).map((r) => ({
                  external_id: r.external_id,
                  title: r.title,
                  source: r.source,
                  task_type: r.task_type,
                  rawFields: r.metadata?.rawFields || {},
                  suggestedLabel: r.metadata?.suggestedAnnotation
                    ? derivePrimaryLabel(r.task_type, r.metadata.suggestedAnnotation.value, r.options)
                    : r.seed_annotation
                      ? derivePrimaryLabel(r.task_type, r.seed_annotation.value, r.options)
                      : '',
                })),
              },
            };
          }

          const normalized = normalizeImportedRows(rawRows, {
            overrideTaskType: overrideTaskType || '',
            customOptions: customOptions || null,
            columnMap: columnMap || {},
            defaultOptionsByTask: config.defaultOptionsByTask || {},
          });

          let targetDs = datasetId ? store.getDatasetById(Number(datasetId)) : null;
          let createdNew = false;
          if (!targetDs) {
            const fallbackFromFile =
              filename && !/^pasted\./i.test(filename)
                ? String(filename).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')
                : `Dataset ${new Date().toISOString().slice(0, 10)}`;
            const cleanName = String(datasetName || '').trim() || fallbackFromFile;
            targetDs = store.createDataset({
              name: cleanName,
              description: `Imported ${normalized.length} records (${inferredCols.primaryHeader})`,
              icon: inferDatasetIcon(normalized),
              reviewMode: reviewMode || 'direct',
              columns: inferredCols,
              createdBy: currentUser.username,
            });
            createdNew = true;
          } else if (!canAccessDataset(currentUser, targetDs.id)) {
            return { status: 403, payload: { error: 'No access to target dataset.' } };
          }

          const result = store.importRecords(normalized, {
            datasetId: targetDs.id,
            mode: mode === 'replace' ? 'replace' : 'append',
            defaultOptionsByTask: config.defaultOptionsByTask || {},
            columns: inferredCols,
          });

          if (createdNew) {
            store.grantDatasetAccess(targetDs.id, {
              grantAllAnnotators: Boolean(grantAllAnnotators),
              userIds: Array.isArray(grantUserIds) ? grantUserIds : [],
            });
          }

          return {
            status: 200,
            payload: {
              ok: true,
              dataset: store.getDatasetById(targetDs.id),
              inserted: result.inserted,
              skipped: result.skipped,
              columns: inferredCols,
              stats: store.getStats(currentUser),
            },
          };
        };

        if (pathname === '/api/import-github' && req.method === 'POST') {
          if (!currentUser.canImport) {
            return sendJson(res, 403, { error: 'You do not have permission to import datasets.' });
          }
          const body = await readJsonBody(req);
          const rawUrlStr = String(body.url || '').trim();
          let parsedUrl;
          try {
            parsedUrl = new URL(rawUrlStr);
          } catch {
            return sendJson(res, 400, { error: 'Enter a valid public GitHub URL.' });
          }
          if (parsedUrl.protocol !== 'https:' || (parsedUrl.hostname !== 'github.com' && parsedUrl.hostname !== 'raw.githubusercontent.com')) {
            return sendJson(res, 400, { error: 'Only public https://github.com or https://raw.githubusercontent.com URLs are supported.' });
          }

          let fetchUrl = parsedUrl.toString();
          let filename = path.basename(parsedUrl.pathname) || 'github.csv';

          if (parsedUrl.hostname === 'github.com') {
            const parts = parsedUrl.pathname.replace(/^\/+|\/+$/g, '').split('/');
            if (parts.length < 2) {
              return sendJson(res, 400, { error: 'Use a GitHub repo or file URL (e.g., https://github.com/owner/repo/blob/main/data.csv).' });
            }
            const [owner, repo, kind, branch, ...rest] = parts;
            if (kind === 'blob' && branch && rest.length) {
              fetchUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${rest.join('/')}`;
              filename = rest[rest.length - 1];
            } else {
              // Repo root or /tree/branch/subdir -> list dataset files via GitHub public API
              const subPath = kind === 'tree' && branch ? rest.join('/') : '';
              const refQs = kind === 'tree' && branch ? `?ref=${encodeURIComponent(branch)}` : '';
              const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${subPath}${refQs}`;
              const ghRes = await fetch(apiUrl, {
                headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Dataview-Importer' },
              });
              if (!ghRes.ok) {
                return sendJson(res, ghRes.status === 404 ? 404 : 502, {
                  error: ghRes.status === 404 ? 'Public repository or path not found on GitHub.' : `GitHub API error (${ghRes.status}).`,
                });
              }
              const entries = await ghRes.json();
              const list = Array.isArray(entries) ? entries : [entries];
              const datasetFiles = list
                .filter((e) => e.type === 'file' && /\.(csv|xlsx|json|jsonl|ndjson)$/i.test(e.name))
                .map((e) => ({ name: e.name, path: e.path, downloadUrl: e.download_url, size: e.size }));
              const folders = list
                .filter((e) => e.type === 'dir')
                .map((e) => ({ name: e.name, url: e.html_url }));
              return sendJson(res, 200, { ok: true, isDirectory: true, repo: `${owner}/${repo}`, files: datasetFiles, folders });
            }
          }

          const fileRes = await fetch(fetchUrl, { headers: { 'User-Agent': 'Dataview-Importer' } });
          if (!fileRes.ok) {
            return sendJson(res, fileRes.status === 404 ? 404 : 502, {
              error: fileRes.status === 404 ? 'File not found on GitHub (must be a public repository).' : `Failed to fetch GitHub file (${fileRes.status}).`,
            });
          }
          const arrBuf = await fileRes.arrayBuffer();
          const buf = Buffer.from(arrBuf);
          const isBinaryXlsx = filename.toLowerCase().endsWith('.xlsx');
          const rawRows = parseDatasetUpload(
            isBinaryXlsx
              ? { filename, contentBase64: buf.toString('base64') }
              : { filename, contentText: buf.toString('utf8') }
          );

          const out = handleImportPayload({
            rawRows,
            filename,
            previewOnly: Boolean(body.previewOnly),
            mode: body.mode || 'append',
            datasetId: body.datasetId || null,
            datasetName: body.datasetName || '',
            reviewMode: body.reviewMode || 'direct',
            overrideTaskType: body.overrideTaskType || '',
            customOptions: body.customOptions || null,
            columnMap: body.columnMap || {},
            grantAllAnnotators: body.grantAllAnnotators !== false,
            grantUserIds: body.grantUserIds || [],
          });
          return sendJson(res, out.status, out.payload);
        }

        if (pathname === '/api/import' && req.method === 'POST') {
          if (!currentUser.canImport) {
            return sendJson(res, 403, { error: 'You do not have permission to import datasets.' });
          }
          const body = await readJsonBody(req);
          const rawRows = parseDatasetUpload({
            filename: body.filename || 'pasted.csv',
            contentBase64: body.contentBase64 || '',
            contentText: body.contentText || '',
          });
          const out = handleImportPayload({
            rawRows,
            filename: body.filename || 'pasted.csv',
            previewOnly: Boolean(body.previewOnly),
            mode: body.mode || 'append',
            datasetId: body.datasetId || null,
            datasetName: body.datasetName || '',
            reviewMode: body.reviewMode || 'direct',
            overrideTaskType: body.overrideTaskType || '',
            customOptions: body.customOptions || null,
            columnMap: body.columnMap || {},
            grantAllAnnotators: body.grantAllAnnotators !== false,
            grantUserIds: body.grantUserIds || [],
          });
          return sendJson(res, out.status, out.payload);
        }

        if (pathname === '/api/import-raw' && req.method === 'POST') {
          if (!currentUser.canImport) {
            return sendJson(res, 403, { error: 'You do not have permission to import datasets.' });
          }
          const maxBytes = Number(process.env.MAX_UPLOAD_MB || 100) * 1024 * 1024;
          const chunks = [];
          let total = 0;
          for await (const chunk of req) {
            total += chunk.length;
            if (total > maxBytes) {
              return sendJson(res, 413, { error: `File too large (max ${Math.round(maxBytes / (1024 * 1024))} MB).` });
            }
            chunks.push(chunk);
          }
          const buf = Buffer.concat(chunks);
          const filename = url.searchParams.get('filename') || 'upload.csv';
          const isBinaryXlsx = filename.toLowerCase().endsWith('.xlsx');
          const rawRows = parseDatasetUpload(
            isBinaryXlsx
              ? { filename, contentBase64: buf.toString('base64') }
              : { filename, contentText: buf.toString('utf8') }
          );
          let columnMap = {};
          try {
            if (url.searchParams.get('columnMap')) columnMap = JSON.parse(url.searchParams.get('columnMap'));
          } catch {}
          let grantUserIds = [];
          try {
            if (url.searchParams.get('grantUserIds')) grantUserIds = JSON.parse(url.searchParams.get('grantUserIds'));
          } catch {}

          const out = handleImportPayload({
            rawRows,
            filename,
            previewOnly: url.searchParams.get('preview') === '1',
            mode: url.searchParams.get('mode') || 'append',
            datasetId: url.searchParams.get('datasetId') ? Number(url.searchParams.get('datasetId')) : null,
            datasetName: url.searchParams.get('datasetName') || '',
            reviewMode: url.searchParams.get('reviewMode') || 'direct',
            overrideTaskType: url.searchParams.get('overrideTaskType') || '',
            customOptions: url.searchParams.get('customOptions') || null,
            columnMap,
            grantAllAnnotators: url.searchParams.get('grantAllAnnotators') !== '0',
            grantUserIds,
          });
          return sendJson(res, out.status, out.payload);
        }

        // --- USERS, INVITES, ROLES & PERMISSIONS ---
        if (pathname === '/api/users' && req.method === 'GET') {
          return sendJson(res, 200, {
            users: store.listUsers().map((u) => sanitizeUser(u, isAdmin)),
            datasets: store.listDatasets(),
            currentUser: sanitizeUser(currentUser, false),
          });
        }

        if (pathname === '/api/users' && req.method === 'POST') {
          if (!isAdmin) return sendJson(res, 403, { error: 'Only Owner or Co-Admin can invite members.' });
          const body = await readJsonBody(req);
          const email = String(body.email || '').trim().toLowerCase();
          if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return sendJson(res, 400, { error: 'Enter a valid email address.' });
          }
          if (store.getUserByEmail(email)) {
            return sendJson(res, 409, { error: 'A member with this email already exists.' });
          }
          const role = body.role === 'co_admin' && currentUser.role !== 'owner' ? 'annotator' : body.role || 'annotator';
          if (role === 'owner') {
            return sendJson(res, 400, { error: 'Use Transfer Ownership to assign a new Owner.' });
          }
          const created = store.createUser({
            email,
            displayName: body.displayName || email.split('@')[0],
            password: body.password || '',
            role,
            createInvite: !body.password,
          });
          const inviteLink = created.inviteToken ? `/?invite=${created.inviteToken}` : null;
          return sendJson(res, 201, {
            ok: true,
            user: sanitizeUser(created, isAdmin),
            inviteLink,
            users: store.listUsers().map((u) => sanitizeUser(u, isAdmin)),
          });
        }

        if (pathname === '/api/users/transfer-ownership' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const result = store.transferOwnership(currentUser, body.targetUserId);
          if (!result.ok) return sendJson(res, 403, { error: result.error });
          return sendJson(res, 200, {
            ok: true,
            newOwner: sanitizeUser(result.newOwner, false),
            currentUser: sanitizeUser(store.getUserById(currentUser.id), false),
            users: store.listUsers().map((u) => sanitizeUser(u, isAdmin)),
          });
        }

        const userPermMatch = pathname.match(/^\/api\/users\/(\d+)\/permissions$/);
        if (userPermMatch && req.method === 'PATCH') {
          const targetId = Number(userPermMatch[1]);
          const body = await readJsonBody(req);
          const result = store.updateUserPermissions(currentUser, targetId, body);
          if (!result.ok) return sendJson(res, 403, { error: result.error });
          return sendJson(res, 200, {
            ok: true,
            user: sanitizeUser(result.user, isAdmin),
            users: store.listUsers().map((u) => sanitizeUser(u, isAdmin)),
          });
        }

        const userDelMatch = pathname.match(/^\/api\/users\/(\d+)$/);
        if (userDelMatch && req.method === 'DELETE') {
          const result = store.deleteUser(currentUser, Number(userDelMatch[1]));
          if (!result.ok) return sendJson(res, 403, { error: result.error });
          return sendJson(res, 200, { ok: true, users: store.listUsers().map((u) => sanitizeUser(u, isAdmin)) });
        }

        // --- WORKSPACE SETTINGS ---
        if (pathname === '/api/settings' && req.method === 'GET') {
          return sendJson(res, 200, {
            settings: wsConfig,
            datasets: store.listDatasets(currentUser),
            users: store.listUsers().map((u) => sanitizeUser(u, isAdmin)),
            currentUser: sanitizeUser(currentUser, false),
          });
        }

        if (pathname === '/api/settings' && req.method === 'PATCH') {
          if (!isAdmin) return sendJson(res, 403, { error: 'Only Owner or Co-Admin can update workspace settings.' });
          const body = await readJsonBody(req);
          if (body.projectTitle != null) store.setSetting('projectTitle', String(body.projectTitle).trim() || 'Dataview');
          if (body.guidelines != null) store.setSetting('guidelines', String(body.guidelines).trim());
          if (body.lockMinutes != null) {
            const mins = Math.max(1, Math.min(120, Number(body.lockMinutes) || 15));
            store.setSetting('lockMinutes', mins);
          }
          return sendJson(res, 200, { ok: true, settings: getWorkspaceConfig() });
        }

        // --- EXPORT (CSV, JSONL, COCO JSON, YOLO) & TEMPLATES ---
        if (pathname === '/api/export' && req.method === 'GET') {
          if (!currentUser.canExport) {
            return sendJson(res, 403, { error: 'You do not have permission to export data.' });
          }
          const datasetId = url.searchParams.get('datasetId') ? Number(url.searchParams.get('datasetId')) : null;
          if (datasetId && !canAccessDataset(currentUser, datasetId)) {
            return sendJson(res, 403, { error: 'No access to this dataset.' });
          }
          const format = (url.searchParams.get('format') || 'csv').toLowerCase();
          if (format === 'jsonl') {
            res.writeHead(200, {
              'Content-Type': 'application/x-ndjson; charset=utf-8',
              'Content-Disposition': 'attachment; filename="dataview-annotations.jsonl"',
              'Cache-Control': 'no-store',
            });
            return res.end(store.exportJsonl(currentUser, datasetId));
          }
          if (format === 'coco') {
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Disposition': 'attachment; filename="dataview-coco.json"',
              'Cache-Control': 'no-store',
            });
            return res.end(store.exportCoco(currentUser, datasetId));
          }
          if (format === 'yolo') {
            res.writeHead(200, {
              'Content-Type': 'text/plain; charset=utf-8',
              'Content-Disposition': 'attachment; filename="dataview-yolo.txt"',
              'Cache-Control': 'no-store',
            });
            return res.end(store.exportYolo(currentUser, datasetId));
          }
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="dataview-annotations.csv"',
            'Cache-Control': 'no-store',
          });
          return res.end(store.exportCsv(currentUser, datasetId));
        }

        if (pathname === '/api/import-template' && req.method === 'GET') {
          const fmt = url.searchParams.get('format') === 'json' ? 'json' : 'csv';
          if (fmt === 'json') {
            const sample = [
              {
                ticket_id: 'JSON-201',
                department: 'Onboarding',
                headline: 'Checklist reduced setup time by half',
                excerpt: 'Teams finished initial setup in 6 minutes instead of 15.',
                options: [
                  { id: 'Positive', label: 'Positive', tone: 'mint' },
                  { id: 'Neutral', label: 'Neutral', tone: 'stone' },
                  { id: 'Negative', label: 'Negative', tone: 'rose' },
                ],
              },
              {
                ticket_id: 'JSON-202',
                department: 'Quality',
                headline: 'Score response completeness (0–10)',
                excerpt: 'Model answered all three policy sub-questions and cited exact clauses.',
                options: { min: 0, max: 10, minLabel: '0 · Poor', maxLabel: '10 · Excellent' },
              },
            ];
            res.writeHead(200, {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Disposition': 'attachment; filename="dataview-template.json"',
            });
            return res.end(JSON.stringify(sample, null, 2));
          }
          const csvSample = [
            'ticket_id,department,date,headline,excerpt,task_type,options',
            'CSV-101,Billing,2026-12-18,"Checkout tax rounding mismatch","Customer saw $0.02 rounding discrepancy on EU VAT receipt.",multi_choice,"Billing|Bug|Urgent|Feature Request"',
            'CSV-102,AI Eval,2026-12-18,"Rate summary accuracy (0-10)","Source cited 14-day refund window; summary kept all conditions.",rating,"0-10"',
            'CSV-103,Editorial,2026-12-18,"Grid storage lowers peak tariffs","Battery farms trimmed winter evening electricity costs.",single_choice,"Optimistic|Neutral|Pessimistic"',
          ].join('\r\n') + '\r\n';
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="dataview-template.csv"',
          });
          return res.end(csvSample);
        }

        return sendJson(res, 404, { error: 'Not found' });
      }

      // Serve uploaded local photos safely from /uploads/<datasetId>/<filename>
      if (pathname.startsWith('/uploads/')) {
        const relUpload = decodeURIComponent(pathname.replace(/^\/uploads\/+/, ''));
        const uploadFull = path.resolve(UPLOADS_DIR, relUpload);
        if (!uploadFull.startsWith(UPLOADS_DIR) || !fs.existsSync(uploadFull) || fs.statSync(uploadFull).isDirectory()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end('Not found');
        }
        const ext = path.extname(uploadFull).toLowerCase();
        res.writeHead(200, {
          'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public, max-age=3600',
        });
        return fs.createReadStream(uploadFull).pipe(res);
      }

      // Static files
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const fullPath = path.resolve(PUBLIC_DIR, rel);
      if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not found');
      }
      const ext = path.extname(fullPath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      });
      fs.createReadStream(fullPath).pipe(res);
    } catch (err) {
      sendJson(res, 500, { error: err?.message || 'Internal server error' });
    }
  });

  return { server, store, config };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const port = Number(process.env.PORT || 8787);
  const host = process.env.HOST || '0.0.0.0';
  const seedDemo = process.env.DATAVIEW_SEED_DEMO === '1';
  const { server } = createApp({
    password: process.env.TEAM_PASSWORD || '',
    autoSeedSample: seedDemo,
  });
  server.listen(port, host, () => {
    console.log(`Dataview running at http://localhost:${port}`);
  });
}

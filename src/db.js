import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA_PATH = path.resolve(import.meta.dirname, '..', 'schema.sql');

export const VALID_TASK_TYPES = new Set([
  'single_choice',
  'multi_choice',
  'rating',
  'free_text',
  'bbox',
  'multi_field',
]);

export const VALID_ROLES = new Set(['owner', 'co_admin', 'annotator', 'viewer']);
export const VALID_REVIEW_MODES = new Set(['direct', 'qa_review', 'consensus']);

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(String(password || ''), salt, 32).toString('hex');
  return `scrypt$${salt}$${key}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexKey] = parts;
  const derived = crypto.scryptSync(String(password || ''), salt, 32);
  const expected = Buffer.from(hexKey, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function csvEscape(value) {
  const str = value == null ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function slugify(text) {
  const base = String(text || 'dataset')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || 'dataset';
}

export function detectTaskType(rec = {}) {
  if (rec.task_type && VALID_TASK_TYPES.has(rec.task_type)) {
    return rec.task_type;
  }
  const img = rec.image_url || rec.image;
  if (typeof img === 'string' && img.trim().length > 0) {
    return 'bbox';
  }
  if (Array.isArray(rec.images) && rec.images.length > 0) {
    return 'bbox';
  }
  if (rec.options && !Array.isArray(rec.options) && typeof rec.options.max === 'number') {
    return 'rating';
  }
  if (rec.multi_select === true) {
    return 'multi_choice';
  }
  if (Array.isArray(rec.options) && rec.options.length > 0) {
    return 'single_choice';
  }
  return 'free_text';
}

export function derivePrimaryLabel(taskType, value, options) {
  if (!value || typeof value !== 'object') return '';
  if (taskType === 'single_choice') {
    return String(value.choice || '').trim();
  }
  if (taskType === 'multi_choice') {
    const arr = Array.isArray(value.choices) ? value.choices.filter(Boolean) : [];
    return arr.join(', ');
  }
  if (taskType === 'rating') {
    const min = options?.min != null ? Number(options.min) : 0;
    const max = options?.max != null ? Number(options.max) : 10;
    const n = value.rating === '' || value.rating == null ? NaN : Number(value.rating);
    return Number.isFinite(n) && n >= min && n <= max ? `${n} / ${max}` : '';
  }
  if (taskType === 'free_text') {
    const txt = String(value.text || '').trim();
    if (!txt) return '';
    return txt.length > 36 ? `${txt.slice(0, 36)}…` : txt;
  }
  if (taskType === 'bbox') {
    const boxes = Array.isArray(value.boxes) ? value.boxes : [];
    const keypoints = Array.isArray(value.keypoints) ? value.keypoints : [];
    const polygons = Array.isArray(value.polygons) ? value.polygons : [];
    const total = boxes.length + keypoints.length + polygons.length;
    if (!total) return '';
    const labels = [
      ...boxes.map((b) => b.label),
      ...keypoints.map((k) => k.label),
      ...polygons.map((p) => p.label),
    ].filter(Boolean);
    const unique = [...new Set(labels)];
    const parts = [];
    if (boxes.length) parts.push(`${boxes.length} box`);
    if (keypoints.length) parts.push(`${keypoints.length} kp`);
    if (polygons.length) parts.push(`${polygons.length} poly`);
    return `${unique.slice(0, 2).join(', ')} (${parts.join(' · ')})`;
  }
  if (taskType === 'multi_field') {
    const fields = value.fields && typeof value.fields === 'object' ? value.fields : {};
    const defs = Array.isArray(options) ? options : [];
    const parts = [];
    for (const def of defs) {
      const fv = fields[def.key];
      if (fv === undefined || fv === null || fv === '') continue;
      if (def.type === 'multi_choice' && Array.isArray(fv) && fv.length) {
        parts.push(fv.join(', '));
      } else if (def.type === 'rating' && Number.isFinite(Number(fv))) {
        const max = def.options?.max != null ? Number(def.options.max) : 10;
        parts.push(`${Number(fv)} / ${max}`);
      } else if (def.type === 'bbox' && fv && typeof fv === 'object') {
        const sub = derivePrimaryLabel('bbox', fv, def.options);
        if (sub) parts.push(sub);
      } else if (typeof fv === 'string' && fv.trim()) {
        const s = fv.trim();
        parts.push(s.length > 22 ? `${s.slice(0, 22)}…` : s);
      }
    }
    return parts.join(' · ');
  }
  return '';
}

export function extractFilterLabels(item) {
  const ann = item?.annotation;
  if (!ann) return [];
  const val = ann.value || {};
  if (item.task_type === 'single_choice' && val.choice) return [val.choice];
  if (item.task_type === 'multi_choice' && Array.isArray(val.choices)) {
    return [...new Set(val.choices.filter(Boolean))];
  }
  if (item.task_type === 'rating' && val.rating != null && Number.isFinite(Number(val.rating))) {
    const max = item.options?.max != null ? Number(item.options.max) : 10;
    return [`${Number(val.rating)} / ${max}`];
  }
  if (item.task_type === 'free_text') return ['Free Text'];
  if (item.task_type === 'bbox') {
    const classes = [
      ...(Array.isArray(val.boxes) ? val.boxes.map((b) => b.label) : []),
      ...(Array.isArray(val.keypoints) ? val.keypoints.map((k) => k.label) : []),
      ...(Array.isArray(val.polygons) ? val.polygons.map((p) => p.label) : []),
    ].filter(Boolean);
    const unique = [...new Set(classes)];
    return unique.length ? unique : ['Image Annotation'];
  }
  if (item.task_type === 'multi_field') {
    const fields = val.fields && typeof val.fields === 'object' ? val.fields : {};
    const defs = Array.isArray(item.options) ? item.options : [];
    const tags = [];
    for (const def of defs) {
      const fv = fields[def.key];
      if (fv === undefined || fv === null || fv === '') continue;
      if (def.type === 'single_choice') tags.push(`${def.label}: ${fv}`);
      else if (def.type === 'multi_choice' && Array.isArray(fv)) {
        fv.forEach((v) => tags.push(`${def.label}: ${v}`));
      } else if (def.type === 'rating' && Number.isFinite(Number(fv))) {
        const max = def.options?.max != null ? Number(def.options.max) : 10;
        tags.push(`${def.label}: ${Number(fv)} / ${max}`);
      } else if (def.type === 'free_text') {
        tags.push(`${def.label}: Filled`);
      } else if (def.type === 'bbox' && fv && typeof fv === 'object') {
        const classes = [
          ...(fv.boxes || []).map((b) => b.label),
          ...(fv.keypoints || []).map((k) => k.label),
          ...(fv.polygons || []).map((p) => p.label),
        ].filter(Boolean);
        [...new Set(classes)].forEach((c) => tags.push(`${def.label}: ${c}`));
      }
    }
    return [...new Set(tags)];
  }
  return ann.primaryLabel ? [ann.primaryLabel] : [];
}

function hydrateUser(row) {
  if (!row) return null;
  let allowedDatasets = ['*'];
  let allowedTaskTypes = ['*'];
  try { allowedDatasets = JSON.parse(row.allowed_datasets_json || '["*"]'); } catch {}
  try { allowedTaskTypes = JSON.parse(row.allowed_task_types_json || '["*"]'); } catch {}
  const isAdmin = row.role === 'owner' || row.role === 'co_admin';
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name || row.username,
    role: row.role,
    hasPassword: Boolean(row.password_hash),
    inviteToken: row.invite_token || null,
    canLabel: isAdmin ? true : Boolean(row.can_label),
    canEditOthers: isAdmin ? true : Boolean(row.can_edit_others),
    canImport: isAdmin ? true : Boolean(row.can_import),
    canDeleteDataset: row.role === 'owner' ? true : Boolean(row.can_delete_dataset),
    canExport: isAdmin ? true : Boolean(row.can_export),
    allowedDatasets: isAdmin ? ['*'] : allowedDatasets,
    allowedTaskTypes: isAdmin ? ['*'] : allowedTaskTypes,
    createdAt: row.created_at,
  };
}

export function canAccessDataset(user, datasetId) {
  if (!user) return false;
  if (user.role === 'owner' || user.role === 'co_admin') return true;
  if (!Array.isArray(user.allowedDatasets)) return false;
  if (user.allowedDatasets.includes('*')) return true;
  return user.allowedDatasets.map(Number).includes(Number(datasetId));
}

export function canLabelTaskType(user, taskType) {
  if (!user) return false;
  if (user.role === 'owner' || user.role === 'co_admin') return true;
  if (!user.canLabel || user.role === 'viewer') return false;
  if (!Array.isArray(user.allowedTaskTypes)) return false;
  if (user.allowedTaskTypes.includes('*')) return true;
  return user.allowedTaskTypes.includes(taskType);
}

function hydrateDataset(row) {
  if (!row) return null;
  let columns = { idHeader: 'ID', primaryHeader: 'Title', secondaryHeader: 'Source', extraColumns: [] };
  try {
    const parsed = JSON.parse(row.columns_json || '{}');
    if (parsed && parsed.primaryHeader) columns = parsed;
  } catch {}
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description || '',
    icon: row.icon || 'table',
    reviewMode: row.review_mode || 'direct',
    columns,
    createdBy: row.created_by || 'system',
    createdAt: row.created_at,
  };
}

function hydrateItem(row) {
  if (!row) return null;
  let options = [];
  let metadata = {};
  let images = [];
  let annotation = null;
  try { options = JSON.parse(row.options_json || '[]'); } catch {}
  try { metadata = JSON.parse(row.metadata_json || '{}'); } catch {}
  try { images = JSON.parse(row.images_json || '[]'); } catch {}
  if (!images.length && row.image_url) {
    images = [{ url: row.image_url, name: path.basename(row.image_url) }];
  }

  if (row.ann_id) {
    let value = {};
    try { value = JSON.parse(row.ann_value_json || '{}'); } catch {}
    annotation = {
      id: row.ann_id,
      reviewer: row.ann_reviewer,
      isExternal: Boolean(row.ann_is_external),
      primaryLabel: row.ann_primary_label,
      value,
      notes: row.ann_notes || '',
      createdAt: row.ann_created_at,
      updatedAt: row.ann_updated_at,
    };
  }

  return {
    id: row.id,
    dataset_id: row.dataset_id,
    dataset_name: row.dataset_name || '',
    review_mode: row.dataset_review_mode || 'direct',
    external_id: row.external_id,
    source: row.source || '',
    date_label: row.date_label || '',
    title: row.title,
    excerpt: row.excerpt || '',
    full_text: row.full_text || '',
    image_url: row.image_url || images[0]?.url || null,
    images,
    task_type: row.task_type,
    options,
    metadata,
    status: row.status,
    qa_status: row.qa_status || 'none',
    qa_feedback: row.qa_feedback || '',
    assigned_to: row.assigned_to || null,
    locked_by: row.locked_by || null,
    lock_expires_at: row.lock_expires_at || null,
    annotation,
  };
}

const ITEM_WITH_ANN_SELECT = `
  SELECT
    i.*,
    d.name AS dataset_name,
    d.review_mode AS dataset_review_mode,
    a.id AS ann_id,
    a.reviewer AS ann_reviewer,
    a.is_external AS ann_is_external,
    a.primary_label AS ann_primary_label,
    a.value_json AS ann_value_json,
    a.notes AS ann_notes,
    a.created_at AS ann_created_at,
    a.updated_at AS ann_updated_at
  FROM items i
  JOIN datasets d ON d.id = i.dataset_id
  LEFT JOIN annotations a ON a.item_id = i.id
`;

const DEMO_DATASETS = [
  {
    slug: 'news-sentiment',
    name: 'News Framing & Sentiment',
    description: 'Headline tone classification across economic and tech coverage.',
    icon: 'news',
    reviewMode: 'qa_review',
    columns: { idHeader: 'ID', primaryHeader: 'Headline', secondaryHeader: 'Outlet', extraColumns: [] },
    match: (rec) => rec.task_type === 'single_choice' || ['REC-101', 'REC-102', 'REC-103', 'REC-112'].includes(rec.external_id),
  },
  {
    slug: 'support-triage',
    name: 'Support Ticket Triage',
    description: 'Multi-tag classification for incoming customer support issues.',
    icon: 'tag',
    reviewMode: 'consensus',
    columns: { idHeader: 'Ticket', primaryHeader: 'Subject', secondaryHeader: 'Queue', extraColumns: [] },
    match: (rec) => rec.task_type === 'multi_choice' || ['REC-104', 'REC-105'].includes(rec.external_id),
  },
  {
    slug: 'ai-quality-eval',
    name: 'AI Output & Extraction Eval',
    description: '0–10 rubric scoring and structured field normalization.',
    icon: 'star',
    reviewMode: 'direct',
    columns: { idHeader: 'ID', primaryHeader: 'Evaluation Prompt', secondaryHeader: 'Pipeline', extraColumns: [] },
    match: (rec) => ['REC-106', 'REC-107', 'REC-108', 'REC-109'].includes(rec.external_id),
  },
  {
    slug: 'visual-inspection',
    name: 'Visual Inspection & OCR',
    description: 'Image bounding boxes, keypoints, and polygons for retail & documents.',
    icon: 'image',
    reviewMode: 'direct',
    columns: { idHeader: 'Frame', primaryHeader: 'Task', secondaryHeader: 'Camera / Source', extraColumns: [] },
    match: (rec) => Boolean(rec.image_url) || ['REC-110', 'REC-111'].includes(rec.external_id),
  },
];

export class LabelingStore {
  constructor(dbPath = ':memory:') {
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
    this.db.exec(schema);
  }

  close() {
    this.db.close();
  }

  // --- WORKSPACE SETTINGS ---
  getSetting(key, fallback = null) {
    const row = this.db.prepare('SELECT value FROM workspace_settings WHERE key = ?').get(String(key));
    if (!row) return fallback;
    try { return JSON.parse(row.value); } catch { return fallback; }
  }

  setSetting(key, value) {
    this.db
      .prepare('INSERT INTO workspace_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(String(key), JSON.stringify(value));
  }

  // --- USERS, EMAIL AUTH & RBAC ---
  listUsers() {
    const rows = this.db
      .prepare(`
        SELECT * FROM users
        ORDER BY CASE role
          WHEN 'owner' THEN 0
          WHEN 'co_admin' THEN 1
          WHEN 'annotator' THEN 2
          ELSE 3
        END, username ASC
      `)
      .all();
    return rows.map(hydrateUser);
  }

  getUserByUsername(username) {
    const clean = String(username || '').trim().toLowerCase();
    if (!clean) return null;
    const row = this.db.prepare('SELECT * FROM users WHERE LOWER(username) = ?').get(clean);
    return hydrateUser(row);
  }

  getUserByEmail(email) {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return null;
    const row = this.db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(clean);
    return hydrateUser(row);
  }

  getUserByIdentifier(identifier) {
    const clean = String(identifier || '').trim().toLowerCase();
    if (!clean) return null;
    const row = this.db
      .prepare('SELECT * FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?')
      .get(clean, clean);
    return row || null;
  }

  getUserById(id) {
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(Number(id));
    return hydrateUser(row);
  }

  getUserByInviteToken(token) {
    if (!token) return null;
    const row = this.db.prepare('SELECT * FROM users WHERE invite_token = ?').get(String(token));
    return hydrateUser(row);
  }

  authenticateUser(identifier, password) {
    const row = this.getUserByIdentifier(identifier);
    if (!row || !row.password_hash) return null;
    if (!verifyPassword(password, row.password_hash)) return null;
    return hydrateUser(row);
  }

  createUser({
    email,
    username = '',
    displayName = '',
    password = '',
    role = 'annotator',
    canLabel,
    canEditOthers,
    canImport,
    canDeleteDataset,
    canExport,
    allowedDatasets,
    allowedTaskTypes,
    createInvite = false,
  }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('A valid email address is required.');
    }
    const existingByEmail = this.getUserByEmail(cleanEmail);
    if (existingByEmail) return existingByEmail;

    let baseUsername = String(username || cleanEmail.split('@')[0])
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '')
      .slice(0, 32) || 'user';
    let finalUsername = baseUsername;
    let suffix = 2;
    while (this.getUserByUsername(finalUsername)) {
      finalUsername = `${baseUsername}${suffix++}`;
    }

    const totalUsers = this.db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
    const finalRole = role && VALID_ROLES.has(role) ? role : totalUsers === 0 ? 'owner' : 'annotator';
    const isViewer = finalRole === 'viewer';
    const isAdmin = finalRole === 'owner' || finalRole === 'co_admin';
    const pwHash = password ? hashPassword(password) : '';
    const inviteToken = createInvite || !password ? crypto.randomBytes(16).toString('hex') : null;
    const now = Date.now();

    this.db
      .prepare(`
        INSERT INTO users (
          username, email, display_name, password_hash, invite_token, role,
          can_label, can_edit_others, can_import, can_delete_dataset, can_export,
          allowed_datasets_json, allowed_task_types_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        finalUsername,
        cleanEmail,
        String(displayName || finalUsername),
        pwHash,
        inviteToken,
        finalRole,
        canLabel != null ? Number(Boolean(canLabel)) : isViewer ? 0 : 1,
        canEditOthers != null ? Number(Boolean(canEditOthers)) : isAdmin ? 1 : 0,
        canImport != null ? Number(Boolean(canImport)) : isAdmin ? 1 : 0,
        canDeleteDataset != null ? Number(Boolean(canDeleteDataset)) : isAdmin ? 1 : 0,
        canExport != null ? Number(Boolean(canExport)) : 1,
        JSON.stringify(allowedDatasets || ['*']),
        JSON.stringify(allowedTaskTypes || ['*']),
        now
      );
    return this.getUserByEmail(cleanEmail);
  }

  acceptInvite(token, password, displayName = '') {
    const user = this.getUserByInviteToken(token);
    if (!user) return { ok: false, error: 'Invite link is invalid or already used.' };
    if (String(password || '').length < 6) {
      return { ok: false, error: 'Password must be at least 6 characters.' };
    }
    const nextName = String(displayName || '').trim() || user.displayName;
    this.db
      .prepare('UPDATE users SET password_hash = ?, display_name = ?, invite_token = NULL WHERE id = ?')
      .run(hashPassword(password), nextName, user.id);
    return { ok: true, user: this.getUserById(user.id) };
  }

  seedDefaultTeam(defaultPassword = 'demo1234') {
    const datasets = this.listDatasets();
    const bySlug = new Map(datasets.map((d) => [d.slug, d.id]));
    const newsId = bySlug.get('news-sentiment');
    const supportId = bySlug.get('support-triage');
    const evalId = bySlug.get('ai-quality-eval');
    const visionId = bySlug.get('visual-inspection');

    this.createUser({ username: 'omer', email: 'omer@dataview.local', displayName: 'Omer', password: defaultPassword, role: 'owner' });
    this.createUser({ username: 'ayse', email: 'ayse@dataview.local', displayName: 'Ayse', password: defaultPassword, role: 'co_admin' });
    this.createUser({
      username: 'mehmet',
      email: 'mehmet@dataview.local',
      displayName: 'Mehmet',
      password: defaultPassword,
      role: 'annotator',
      canLabel: true,
      canEditOthers: false,
      canImport: false,
      canDeleteDataset: false,
      canExport: true,
      allowedDatasets: [newsId, supportId, evalId].filter(Boolean),
      allowedTaskTypes: ['single_choice', 'multi_choice', 'free_text', 'multi_field'],
    });
    this.createUser({
      username: 'kerem',
      email: 'kerem@dataview.local',
      displayName: 'Kerem',
      password: defaultPassword,
      role: 'annotator',
      canLabel: true,
      canEditOthers: false,
      canImport: false,
      canDeleteDataset: false,
      canExport: true,
      allowedDatasets: [evalId, visionId].filter(Boolean),
      allowedTaskTypes: ['rating', 'bbox', 'multi_field'],
    });
    this.createUser({
      username: 'zeynep',
      email: 'zeynep@dataview.local',
      displayName: 'Zeynep',
      password: defaultPassword,
      role: 'viewer',
      canLabel: false,
      canEditOthers: false,
      canImport: false,
      canDeleteDataset: false,
      canExport: true,
      allowedDatasets: [newsId, evalId].filter(Boolean),
      allowedTaskTypes: ['*'],
    });
  }

  updateUserPermissions(actor, targetUserId, patch = {}) {
    if (!actor || (actor.role !== 'owner' && actor.role !== 'co_admin')) {
      return { ok: false, error: 'Only Owner or Co-Admin can update permissions.' };
    }
    const target = this.getUserById(targetUserId);
    if (!target) return { ok: false, error: 'User not found.' };
    if (target.role === 'owner' && actor.id !== target.id) {
      return { ok: false, error: 'Cannot modify the Owner role or permissions.' };
    }

    let nextRole = target.role;
    if (patch.role && VALID_ROLES.has(patch.role)) {
      if (patch.role === 'owner' && target.role !== 'owner') {
        return { ok: false, error: 'Use Transfer Ownership to assign a new Owner.' };
      }
      if (target.role === 'owner' && patch.role !== 'owner') {
        return { ok: false, error: 'Owner cannot step down without transferring ownership first.' };
      }
      if (patch.role === 'co_admin' && actor.role !== 'owner' && target.role !== 'co_admin') {
        return { ok: false, error: 'Only the Owner can promote a Co-Admin.' };
      }
      nextRole = patch.role;
    }

    const isViewer = nextRole === 'viewer';
    const isAdmin = nextRole === 'owner' || nextRole === 'co_admin';
    const canLabel = isAdmin ? 1 : isViewer ? 0 : patch.canLabel != null ? Number(Boolean(patch.canLabel)) : Number(target.canLabel);
    const canEditOthers = isAdmin ? 1 : isViewer ? 0 : patch.canEditOthers != null ? Number(Boolean(patch.canEditOthers)) : Number(target.canEditOthers);
    const canImport = isAdmin ? 1 : isViewer ? 0 : patch.canImport != null ? Number(Boolean(patch.canImport)) : Number(target.canImport);
    const canDeleteDataset =
      nextRole === 'owner'
        ? 1
        : isViewer
          ? 0
          : patch.canDeleteDataset != null
            ? Number(Boolean(patch.canDeleteDataset))
            : nextRole === 'co_admin' && target.role !== 'co_admin'
              ? 1
              : Number(target.canDeleteDataset);
    const canExport = isAdmin ? 1 : patch.canExport != null ? Number(Boolean(patch.canExport)) : Number(target.canExport);

    const allowedDatasets = isAdmin
      ? ['*']
      : Array.isArray(patch.allowedDatasets)
        ? (patch.allowedDatasets.includes('*') ? ['*'] : patch.allowedDatasets.map(Number).filter(Number.isFinite))
        : target.allowedDatasets;

    const allowedTaskTypes = isAdmin
      ? ['*']
      : Array.isArray(patch.allowedTaskTypes)
        ? (patch.allowedTaskTypes.includes('*') ? ['*'] : patch.allowedTaskTypes.filter((t) => VALID_TASK_TYPES.has(t)))
        : target.allowedTaskTypes;

    this.db
      .prepare(`
        UPDATE users
        SET role = ?, can_label = ?, can_edit_others = ?, can_import = ?, can_delete_dataset = ?, can_export = ?,
            allowed_datasets_json = ?, allowed_task_types_json = ?
        WHERE id = ?
      `)
      .run(
        nextRole,
        canLabel,
        canEditOthers,
        canImport,
        canDeleteDataset,
        canExport,
        JSON.stringify(allowedDatasets),
        JSON.stringify(allowedTaskTypes),
        target.id
      );

    if (nextRole !== target.role) {
      this.createNotification({
        userId: target.id,
        type: 'role',
        title: `Role updated to ${nextRole.replace('_', ' ')}`,
        body: `${actor.displayName} updated your workspace role.`,
      });
    }

    return { ok: true, user: this.getUserById(target.id) };
  }

  transferOwnership(actor, targetUserId) {
    if (!actor || actor.role !== 'owner') {
      return { ok: false, error: 'Only the current Owner can transfer ownership.' };
    }
    const target = this.getUserById(targetUserId);
    if (!target) return { ok: false, error: 'Target member not found.' };
    if (target.id === actor.id) return { ok: false, error: 'You are already the Owner.' };

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare("UPDATE users SET role = 'co_admin' WHERE id = ?").run(actor.id);
      this.db
        .prepare(`
          UPDATE users
          SET role = 'owner', can_label = 1, can_edit_others = 1, can_import = 1, can_delete_dataset = 1, can_export = 1,
              allowed_datasets_json = '["*"]', allowed_task_types_json = '["*"]'
          WHERE id = ?
        `)
        .run(target.id);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    this.createNotification({
      userId: target.id,
      type: 'role',
      title: 'Workspace ownership transferred to you',
      body: `${actor.displayName} transferred Owner permissions to your account.`,
    });

    return { ok: true, newOwner: this.getUserById(target.id), previousOwner: this.getUserById(actor.id) };
  }

  deleteUser(actor, targetUserId) {
    if (!actor || (actor.role !== 'owner' && actor.role !== 'co_admin')) {
      return { ok: false, error: 'Only Owner or Co-Admin can remove members.' };
    }
    const target = this.getUserById(targetUserId);
    if (!target) return { ok: false, error: 'User not found.' };
    if (target.role === 'owner') return { ok: false, error: 'Cannot remove the workspace Owner.' };
    if (target.id === actor.id) return { ok: false, error: 'You cannot remove yourself.' };
    if (target.role === 'co_admin' && actor.role !== 'owner') {
      return { ok: false, error: 'Only the Owner can remove a Co-Admin.' };
    }
    this.db.prepare('DELETE FROM users WHERE id = ?').run(target.id);
    return { ok: true };
  }

  // --- IN-APP NOTIFICATIONS ---
  createNotification({ userId, type = 'info', title, body = '', datasetId = null, itemId = null }) {
    if (!userId || !title) return null;
    const res = this.db
      .prepare(`
        INSERT INTO notifications (user_id, type, title, body, dataset_id, item_id, is_read, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?)
      `)
      .run(Number(userId), String(type), String(title), String(body || ''), datasetId ? Number(datasetId) : null, itemId ? Number(itemId) : null, Date.now());
    return Number(res.lastInsertRowid);
  }

  listNotifications(userId, limit = 25) {
    const rows = this.db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(Number(userId), Number(limit));
    const unreadCount = this.db
      .prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(Number(userId)).c;
    return {
      unreadCount: Number(unreadCount || 0),
      notifications: rows.map((r) => ({
        id: r.id,
        type: r.type,
        title: r.title,
        body: r.body || '',
        datasetId: r.dataset_id || null,
        itemId: r.item_id || null,
        isRead: Boolean(r.is_read),
        createdAt: r.created_at,
      })),
    };
  }

  markNotificationRead(userId, notificationId = null) {
    if (notificationId) {
      this.db
        .prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
        .run(Number(notificationId), Number(userId));
    } else {
      this.db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(Number(userId));
    }
  }

  // --- DATASETS ---
  createDataset({ name, description = '', icon = 'table', reviewMode = 'direct', columns = null, createdBy = 'system', slug = '' }) {
    const baseSlug = slugify(slug || name);
    let finalSlug = baseSlug;
    let suffix = 2;
    while (this.db.prepare('SELECT id FROM datasets WHERE slug = ?').get(finalSlug)) {
      finalSlug = `${baseSlug}-${suffix++}`;
    }
    const mode = VALID_REVIEW_MODES.has(reviewMode) ? reviewMode : 'direct';
    const cols = columns || { idHeader: 'ID', primaryHeader: 'Title', secondaryHeader: 'Source', extraColumns: [] };
    const now = Date.now();
    const res = this.db
      .prepare(`
        INSERT INTO datasets (slug, name, description, icon, review_mode, columns_json, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(finalSlug, String(name || 'Untitled Dataset'), String(description || ''), String(icon || 'table'), mode, JSON.stringify(cols), String(createdBy), now);
    return this.getDatasetById(Number(res.lastInsertRowid));
  }

  getDatasetById(id) {
    const row = this.db.prepare('SELECT * FROM datasets WHERE id = ?').get(Number(id));
    return hydrateDataset(row);
  }

  getDatasetBySlug(slug) {
    const row = this.db.prepare('SELECT * FROM datasets WHERE slug = ?').get(String(slug));
    return hydrateDataset(row);
  }

  updateDataset(id, { name, description, icon, reviewMode, columns } = {}) {
    const existing = this.getDatasetById(id);
    if (!existing) return null;
    const nextMode = reviewMode && VALID_REVIEW_MODES.has(reviewMode) ? reviewMode : existing.reviewMode;
    this.db
      .prepare('UPDATE datasets SET name = ?, description = ?, icon = ?, review_mode = ?, columns_json = ? WHERE id = ?')
      .run(
        name != null ? String(name).trim() || existing.name : existing.name,
        description != null ? String(description).trim() : existing.description,
        icon != null ? String(icon) : existing.icon,
        nextMode,
        columns != null ? JSON.stringify(columns) : JSON.stringify(existing.columns),
        existing.id
      );
    return this.getDatasetById(existing.id);
  }

  deleteDataset(id) {
    const res = this.db.prepare('DELETE FROM datasets WHERE id = ?').run(Number(id));
    return res.changes > 0;
  }

  updateDatasetVisualClasses(datasetId, classes = []) {
    const dsId = Number(datasetId);
    const clean = (Array.isArray(classes) ? classes : [])
      .filter((c) => c && String(c.label || c.id || '').trim())
      .map((c) => {
        const label = String(c.label || c.id).trim();
        return { id: label, label, color: c.color || '#2563eb' };
      });
    if (!clean.length) return { ok: false, error: 'At least one visual class is required.' };

    const rows = this.db
      .prepare("SELECT id, task_type, options_json FROM items WHERE dataset_id = ? AND (image_url IS NOT NULL OR images_json != '[]')")
      .all(dsId);
    const updateStmt = this.db.prepare('UPDATE items SET options_json = ? WHERE id = ?');

    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const r of rows) {
        if (r.task_type === 'bbox') {
          updateStmt.run(JSON.stringify(clean), r.id);
        } else if (r.task_type === 'multi_field') {
          let defs = [];
          try { defs = JSON.parse(r.options_json || '[]'); } catch {}
          if (Array.isArray(defs)) {
            const nextDefs = defs.map((d) => (d.key === '__image__' || d.type === 'bbox' ? { ...d, options: clean } : d));
            updateStmt.run(JSON.stringify(nextDefs), r.id);
          }
        }
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return { ok: true, classes: clean, updatedCount: rows.length };
  }

  grantDatasetAccess(datasetId, { grantAllAnnotators = false, userIds = [] } = {}) {
    const dsId = Number(datasetId);
    const idSet = new Set((userIds || []).map(Number).filter(Number.isFinite));
    const users = this.listUsers();

    for (const u of users) {
      if (u.role === 'owner' || u.role === 'co_admin') continue;
      const shouldGrant = (grantAllAnnotators && u.canLabel) || idSet.has(u.id);
      if (!shouldGrant) continue;
      if (u.allowedDatasets.includes('*')) continue;
      const next = [...new Set([...u.allowedDatasets.map(Number).filter(Number.isFinite), dsId])];
      this.db
        .prepare('UPDATE users SET allowed_datasets_json = ? WHERE id = ?')
        .run(JSON.stringify(next), u.id);
    }
  }

  listDatasets(user = null) {
    const rows = this.db.prepare('SELECT * FROM datasets ORDER BY id ASC').all();
    const counts = this.db
      .prepare(`
        SELECT dataset_id,
          COUNT(*) AS total,
          SUM(CASE WHEN status = 'labeled' THEN 1 ELSE 0 END) AS labeled,
          SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN qa_status = 'in_review' THEN 1 ELSE 0 END) AS in_review,
          SUM(CASE WHEN qa_status = 'disagreement' THEN 1 ELSE 0 END) AS disagreements,
          SUM(CASE WHEN image_url IS NOT NULL OR images_json != '[]' THEN 1 ELSE 0 END) AS image_count
        FROM items
        GROUP BY dataset_id
      `)
      .all();
    const countMap = new Map(counts.map((c) => [c.dataset_id, c]));
    const relRows = this.db
      .prepare('SELECT dataset_id, version, created_at FROM dataset_releases ORDER BY created_at DESC, id DESC')
      .all();
    const latestRelMap = new Map();
    const relCountMap = new Map();
    for (const r of relRows) {
      if (!latestRelMap.has(r.dataset_id)) latestRelMap.set(r.dataset_id, r.version);
      relCountMap.set(r.dataset_id, (relCountMap.get(r.dataset_id) || 0) + 1);
    }

    return rows
      .map(hydrateDataset)
      .filter((d) => (!user ? true : canAccessDataset(user, d.id)))
      .map((d) => {
        const c = countMap.get(d.id) || {};
        return {
          ...d,
          total: Number(c.total || 0),
          labeled: Number(c.labeled || 0),
          pending: Number(c.pending || 0),
          inReview: Number(c.in_review || 0),
          disagreements: Number(c.disagreements || 0),
          hasImages: Number(c.image_count || 0) > 0,
          latestRelease: latestRelMap.get(d.id) || null,
          releaseCount: relCountMap.get(d.id) || 0,
        };
      });
  }

  // --- ATTACH MULTIPLE LOCAL PHOTOS TO EXISTING DATASET BY MATCHING IDs ---
  attachPhotosToDataset(datasetId, uploadedPhotos = [], defaultBboxClasses = []) {
    const dsId = Number(datasetId);
    const items = this.listItems({ datasetId: dsId });
    if (!items.length || !uploadedPhotos.length) {
      return { matchedItems: 0, attachedPhotos: 0, unmatchedFiles: uploadedPhotos.map((p) => p.originalName) };
    }

    const cleanStem = (filename) =>
      path.basename(String(filename || ''), path.extname(String(filename || ''))).toLowerCase().trim();

    const matchedByItem = new Map();
    const matchedFiles = new Set();

    for (const photo of uploadedPhotos) {
      const stem = cleanStem(photo.originalName);
      if (!stem) continue;

      for (const item of items) {
        const rf = item.metadata?.rawFields || {};
        const candidates = [
          item.external_id,
          item.external_id.split(' · ')[0],
          rf.photo_id,
          rf.image_id,
          rf.product_id,
          rf.id,
          rf.external_id,
        ]
          .filter(Boolean)
          .map((s) => String(s).toLowerCase().trim());

        const hit = candidates.some((cand) => {
          if (cand.length < 3) return stem === cand;
          return stem === cand || stem.startsWith(`${cand}_`) || stem.startsWith(`${cand}-`) || stem.includes(cand) || cand.includes(stem);
        });

        if (hit) {
          if (!matchedByItem.has(item.id)) matchedByItem.set(item.id, []);
          matchedByItem.get(item.id).push({ url: photo.url, name: photo.originalName });
          matchedFiles.add(photo.originalName);
        }
      }
    }

    const updateStmt = this.db.prepare(
      'UPDATE items SET image_url = ?, images_json = ?, task_type = ?, options_json = ?, metadata_json = ? WHERE id = ?'
    );

    let totalAttached = 0;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const [itemId, newPhotos] of matchedByItem.entries()) {
        const item = items.find((i) => i.id === itemId);
        if (!item) continue;
        const existingUrls = new Set((item.images || []).map((im) => im.url));
        const mergedImages = [...(item.images || [])];
        for (const np of newPhotos) {
          if (!existingUrls.has(np.url)) {
            mergedImages.push(np);
            existingUrls.add(np.url);
            totalAttached += 1;
          }
        }

        const primaryUrl = item.image_url || mergedImages[0]?.url || null;
        let nextType = item.task_type;
        let nextOptions = item.options;
        const nextMeta = { ...(item.metadata || {}) };

        // Upgrade pure text/choice items into multi_field (Visual + existing field) or bbox when photos attach!
        const bboxClasses = defaultBboxClasses.length
          ? defaultBboxClasses
          : [
              { id: item.title || 'Object', label: item.title || 'Object', color: '#2563eb' },
              { id: 'Detail', label: 'Detail', color: '#0d9488' },
            ];

        if (nextType === 'free_text' && !nextMeta.suggestedAnnotation) {
          nextType = 'bbox';
          nextOptions = bboxClasses;
        } else if (nextType !== 'bbox' && nextType !== 'multi_field') {
          nextType = 'multi_field';
          nextOptions = [
            { key: '__image__', label: 'Visual Shapes', type: 'bbox', options: bboxClasses },
            { key: 'label', label: item.title || 'Label', type: item.task_type, options: item.options },
          ];
          if (nextMeta.suggestedAnnotation?.value) {
            const sv = nextMeta.suggestedAnnotation.value;
            const labelVal = sv.choice || sv.choices || sv.rating || sv.text;
            const fieldsObj = labelVal != null ? { label: labelVal } : {};
            if (nextMeta.parsedCoords?.x != null) {
              fieldsObj.__image__ = {
                boxes: [
                  {
                    label: item.title || 'Region',
                    color: '#2563eb',
                    photoIndex: 0,
                    x: nextMeta.parsedCoords.x,
                    y: nextMeta.parsedCoords.y,
                    w: nextMeta.parsedCoords.w,
                    h: nextMeta.parsedCoords.h,
                  },
                ],
                keypoints: [],
                polygons: [],
              };
            }
            nextMeta.suggestedAnnotation = { ...nextMeta.suggestedAnnotation, value: { fields: fieldsObj } };
          }
        }

        updateStmt.run(
          primaryUrl,
          JSON.stringify(mergedImages),
          nextType,
          JSON.stringify(nextOptions),
          JSON.stringify(nextMeta),
          item.id
        );
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const unmatchedFiles = uploadedPhotos.filter((p) => !matchedFiles.has(p.originalName)).map((p) => p.originalName);
    let addedAsNewItems = 0;

    // If zero filenames matched existing IDs (e.g. plain IMG_1234.jpg), add them cleanly as new visual records!
    if (matchedByItem.size === 0 && unmatchedFiles.length > 0) {
      const today = new Date().toISOString().slice(0, 10);
      const bboxClasses = defaultBboxClasses.length
        ? defaultBboxClasses
        : [{ id: 'Object', label: 'Object', color: '#3A4B41' }];
      const newRecords = uploadedPhotos.map((p, idx) => ({
        external_id: `IMG-${Date.now().toString().slice(-4)}-${idx + 1}`,
        source: 'Uploaded photo',
        date_label: today,
        title: p.originalName,
        excerpt: '',
        full_text: '',
        image_url: p.url,
        images: [{ url: p.url, name: p.originalName }],
        task_type: 'bbox',
        options: bboxClasses,
        metadata: { rawFields: { title: p.originalName, date_label: today } },
      }));
      const impRes = this.importRecords(newRecords, { datasetId: dsId, mode: 'append' });
      addedAsNewItems = impRes.inserted;
      totalAttached += impRes.inserted;
    }

    return { matchedItems: matchedByItem.size, attachedPhotos: totalAttached, addedAsNewItems, unmatchedFiles };
  }

  // Direct per-record photo attach (no filename matching needed!)
  attachPhotosToItem(itemId, uploadedPhotos = [], defaultBboxClasses = []) {
    const row = this.db.prepare(`${ITEM_WITH_ANN_SELECT} WHERE i.id = ?`).get(Number(itemId));
    if (!row || !uploadedPhotos.length) return { ok: false, error: 'Record not found.' };
    const item = hydrateItem(row);
    const mergedImages = [...(item.images || [])];
    const existingUrls = new Set(mergedImages.map((im) => im.url));
    let added = 0;
    for (const p of uploadedPhotos) {
      if (!existingUrls.has(p.url)) {
        mergedImages.push({ url: p.url, name: p.originalName });
        existingUrls.add(p.url);
        added += 1;
      }
    }
    const primaryUrl = item.image_url || mergedImages[0]?.url || null;
    let nextType = item.task_type;
    let nextOptions = item.options;
    const bboxClasses = defaultBboxClasses.length
      ? defaultBboxClasses
      : [{ id: 'Object', label: 'Object', color: '#3A4B41' }];

    if (nextType === 'free_text' && !item.annotation) {
      nextType = 'bbox';
      nextOptions = bboxClasses;
    } else if (nextType !== 'bbox' && nextType !== 'multi_field') {
      nextType = 'multi_field';
      nextOptions = [
        { key: '__image__', label: 'Visual Shapes', type: 'bbox', options: bboxClasses },
        { key: 'label', label: item.title || 'Label', type: item.task_type, options: item.options },
      ];
    }

    this.db
      .prepare('UPDATE items SET image_url = ?, images_json = ?, task_type = ?, options_json = ? WHERE id = ?')
      .run(primaryUrl, JSON.stringify(mergedImages), nextType, JSON.stringify(nextOptions), item.id);

    const updated = this.db.prepare(`${ITEM_WITH_ANN_SELECT} WHERE i.id = ?`).get(item.id);
    return { ok: true, added, item: hydrateItem(updated) };
  }

  // --- SEEDING & IMPORTING ---
  seedFromJsonl(jsonlPath, defaultOptionsByTask = {}, defaultPassword = 'demo1234') {
    const raw = fs.readFileSync(jsonlPath, 'utf8');
    const records = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));

    // Seed datasets first, then team, then import records so team members are recognized!
    const createdDs = [];
    for (const def of DEMO_DATASETS) {
      const matching = records.filter(def.match);
      if (!matching.length) continue;
      let ds = this.getDatasetBySlug(def.slug);
      if (!ds) {
        ds = this.createDataset({
          slug: def.slug,
          name: def.name,
          description: def.description,
          icon: def.icon,
          reviewMode: def.reviewMode,
          columns: def.columns,
          createdBy: 'omer',
        });
      }
      createdDs.push({ ds, matching });
    }

    this.seedDefaultTeam(defaultPassword);

    let inserted = 0;
    for (const { ds, matching } of createdDs) {
      const res = this.importRecords(matching, {
        datasetId: ds.id,
        mode: 'append',
        defaultOptionsByTask,
      });
      inserted += res.inserted;
    }

    // Seed one realistic welcome notification for Omer so notification bell works right away
    const omer = this.getUserByUsername('omer');
    const newsDs = this.getDatasetBySlug('news-sentiment');
    if (omer && newsDs) {
      this.createNotification({
        userId: omer.id,
        type: 'info',
        title: 'Welcome to Dataview',
        body: 'News Framing uses QA Review mode and Support Triage uses Dual Consensus mode.',
        datasetId: newsDs.id,
      });
    }

    this.seedDemoModelRuns();
    this.seedDemoBoardTasks();

    return inserted;
  }

  importRecords(records, { datasetId, mode = 'append', defaultOptionsByTask = {}, columns = null } = {}) {
    if (!Array.isArray(records)) return { inserted: 0, skipped: 0 };
    let targetDatasetId = datasetId ? Number(datasetId) : null;
    if (!targetDatasetId) {
      const first = this.listDatasets()[0] || this.createDataset({ name: 'Default Dataset' });
      targetDatasetId = first.id;
    }

    // Build set of registered Dataview usernames so external/AI labels (`ai`, `imported`, `codex_visual_...`)
    // are flagged as `is_external = 1` and NEVER pollute Team Performance!
    const registeredUsers = new Set(this.listUsers().map((u) => u.username.toLowerCase()));

    const insertItem = this.db.prepare(`
      INSERT OR IGNORE INTO items (
        dataset_id, external_id, source, date_label, title, excerpt, full_text, image_url, images_json,
        task_type, options_json, metadata_json, status, qa_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const findByExt = this.db.prepare('SELECT id FROM items WHERE dataset_id = ? AND external_id = ?');
    const insertAnn = this.db.prepare(`
      INSERT OR IGNORE INTO annotations (
        item_id, reviewer, is_external, primary_label, value_json, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const now = Date.now();
    let inserted = 0;
    let skipped = 0;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (mode === 'replace') {
        this.db.prepare('DELETE FROM items WHERE dataset_id = ?').run(targetDatasetId);
      }

      records.forEach((rec, idx) => {
        const taskType = detectTaskType(rec);
        const options = rec.options ?? defaultOptionsByTask[taskType] ?? [];
        const hasSeedAnn = Boolean(rec.seed_annotation);
        const status = hasSeedAnn ? 'labeled' : 'pending';
        const extId = String(rec.external_id || `IMP-${idx + 1}`);
        const imagesArr = Array.isArray(rec.images) && rec.images.length
          ? rec.images
          : rec.image_url
            ? [{ url: String(rec.image_url), name: path.basename(String(rec.image_url)) }]
            : [];
        const firstImgUrl = rec.image_url ? String(rec.image_url) : imagesArr[0]?.url || null;

        const res = insertItem.run(
          targetDatasetId,
          extId,
          String(rec.source || ''),
          String(rec.date_label || ''),
          String(rec.title || extId),
          String(rec.excerpt || ''),
          String(rec.full_text || rec.excerpt || ''),
          firstImgUrl,
          JSON.stringify(imagesArr),
          taskType,
          JSON.stringify(options),
          JSON.stringify(rec.metadata || {}),
          status,
          hasSeedAnn ? 'approved' : 'none',
          now - (records.length - idx) * 1000
        );

        if (res.changes > 0) {
          inserted += 1;
          if (hasSeedAnn) {
            const row = findByExt.get(targetDatasetId, extId);
            const sa = rec.seed_annotation;
            const primary = sa.primary_label || derivePrimaryLabel(taskType, sa.value, options);
            if (primary && row) {
              const revName = String(sa.reviewer || 'external').trim();
              const isExternal = registeredUsers.has(revName.toLowerCase()) ? 0 : 1;
              const annTime = now - (records.length - idx) * 500;
              insertAnn.run(
                row.id,
                revName,
                isExternal,
                primary,
                JSON.stringify(sa.value || {}),
                String(sa.notes || ''),
                annTime,
                annTime
              );
            }
          }
        } else {
          skipped += 1;
        }
      });

      if (columns && (mode === 'replace' || inserted > 0)) {
        this.db.prepare('UPDATE datasets SET columns_json = ? WHERE id = ?').run(JSON.stringify(columns), targetDatasetId);
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return { inserted, skipped, datasetId: targetDatasetId };
  }

  clearAllDatasets() {
    this.db.exec('BEGIN IMMEDIATE; DELETE FROM review_submissions; DELETE FROM annotations; DELETE FROM items; DELETE FROM datasets; COMMIT;');
  }

  // --- QUERYING ITEMS ---
  listItems(
    { datasetId = null, status = 'all', qaStatus = '', assignedTo = '', reviewer = '', label = '', taskType = '', q = '' } = {},
    user = null,
    nowMs = Date.now()
  ) {
    const clauses = [];
    const params = [];

    if (datasetId) {
      if (user && !canAccessDataset(user, datasetId)) return [];
      clauses.push('i.dataset_id = ?');
      params.push(Number(datasetId));
    } else if (user && user.role !== 'owner' && user.role !== 'co_admin') {
      if (!user.allowedDatasets.includes('*')) {
        const ids = user.allowedDatasets.map(Number).filter(Number.isFinite);
        if (!ids.length) return [];
        clauses.push(`i.dataset_id IN (${ids.map(() => '?').join(',')})`);
        params.push(...ids);
      }
    }

    if (status === 'pending' || status === 'labeled') {
      clauses.push('i.status = ?');
      params.push(status);
    }
    if (qaStatus) {
      clauses.push('i.qa_status = ?');
      params.push(qaStatus);
    }
    if (assignedTo) {
      clauses.push('LOWER(COALESCE(i.assigned_to, \'\')) = LOWER(?)');
      params.push(assignedTo);
    }
    if (reviewer) {
      if (reviewer === '__external__') {
        clauses.push('a.is_external = 1');
      } else {
        clauses.push('LOWER(a.reviewer) = LOWER(?) AND a.is_external = 0');
        params.push(reviewer);
      }
    }
    if (taskType && VALID_TASK_TYPES.has(taskType)) {
      clauses.push('i.task_type = ?');
      params.push(taskType);
    }
    if (q) {
      const like = `%${q.toLowerCase()}%`;
      clauses.push(`(
        LOWER(i.external_id) LIKE ? OR
        LOWER(i.title) LIKE ? OR
        LOWER(i.excerpt) LIKE ? OR
        LOWER(i.source) LIKE ? OR
        LOWER(d.name) LIKE ? OR
        LOWER(COALESCE(a.notes, '')) LIKE ? OR
        LOWER(COALESCE(a.primary_label, '')) LIKE ?
      )`);
      params.push(like, like, like, like, like, like, like);
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`${ITEM_WITH_ANN_SELECT} ${whereSql} ORDER BY i.id ASC`)
      .all(...params);

    // Fetch consensus submissions if any exist for these items
    const itemIds = rows.map((r) => r.id);
    const subMap = new Map();
    if (itemIds.length && itemIds.length <= 500) {
      const subs = this.db
        .prepare(`SELECT * FROM review_submissions WHERE item_id IN (${itemIds.map(() => '?').join(',')}) ORDER BY updated_at ASC`)
        .all(...itemIds);
      for (const s of subs) {
        if (!subMap.has(s.item_id)) subMap.set(s.item_id, []);
        let parsedVal = {};
        try { parsedVal = JSON.parse(s.value_json || '{}'); } catch {}
        subMap.get(s.item_id).push({
          reviewer: s.reviewer,
          primaryLabel: s.primary_label,
          value: parsedVal,
          notes: s.notes || '',
          updatedAt: s.updated_at,
        });
      }
    }

    let items = rows.map(hydrateItem);
    const isAdmin = user && (user.role === 'owner' || user.role === 'co_admin');

    for (const item of items) {
      if (item.lock_expires_at && item.lock_expires_at <= nowMs) {
        item.locked_by = null;
        item.lock_expires_at = null;
      }

      const subs = subMap.get(item.id) || [];
      item.submissionCount = subs.length;

      // Dual-blind protection: in consensus mode, hide other reviewers' votes until resolved or current user already voted (admins always see all)
      if (item.review_mode === 'consensus') {
        const userSub = user ? subs.find((s) => s.reviewer.toLowerCase() === user.username.toLowerCase()) : null;
        item.mySubmission = userSub || null;
        if (isAdmin || item.qa_status === 'agreed' || item.qa_status === 'disagreement' || userSub) {
          item.submissions = subs;
        } else {
          item.submissions = [];
        }
      }

      if (user) {
        const isAssignedToMe = Boolean(item.assigned_to && item.assigned_to.toLowerCase() === user.username.toLowerCase());
        const canEditThis =
          !item.annotation ||
          item.annotation.isExternal ||
          isAssignedToMe ||
          item.annotation.reviewer.toLowerCase() === user.username.toLowerCase() ||
          user.canEditOthers ||
          item.review_mode === 'consensus';
        item.canUserLabel = canAccessDataset(user, item.dataset_id) && canLabelTaskType(user, item.task_type) && canEditThis;
      }
    }

    if (label) {
      items = items.filter((item) => item.annotation && extractFilterLabels(item).includes(label));
    }

    return items;
  }

  // --- LOCKING, ANNOTATIONS, QA REVIEW & CONSENSUS ---
  claimItem(itemId, reviewer, lockMinutes = 15, nowMs = Date.now()) {
    const cleanReviewer = String(reviewer || '').trim();
    if (!cleanReviewer) throw new Error('Reviewer name is required');
    const expiresAt = nowMs + lockMinutes * 60 * 1000;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      let target = null;
      if (itemId) {
        target = this.db
          .prepare('SELECT id, status, locked_by, lock_expires_at FROM items WHERE id = ?')
          .get(Number(itemId));
        if (!target) {
          this.db.exec('ROLLBACK');
          return { ok: false, error: 'Record not found.' };
        }
        if (target.status === 'labeled') {
          const full = this.db.prepare(`${ITEM_WITH_ANN_SELECT} WHERE i.id = ?`).get(target.id);
          this.db.exec('COMMIT');
          return { ok: true, item: hydrateItem(full) };
        }
        if (target.locked_by && target.locked_by !== cleanReviewer && target.lock_expires_at > nowMs) {
          this.db.exec('ROLLBACK');
          return { ok: false, error: `Currently locked by ${target.locked_by}.` };
        }
      } else {
        target =
          this.db
            .prepare("SELECT id FROM items WHERE status = 'pending' AND locked_by = ? AND lock_expires_at > ? ORDER BY id ASC LIMIT 1")
            .get(cleanReviewer, nowMs) ||
          this.db
            .prepare("SELECT id FROM items WHERE status = 'pending' AND (locked_by IS NULL OR lock_expires_at <= ?) ORDER BY id ASC LIMIT 1")
            .get(nowMs);
      }

      if (!target) {
        this.db.exec('COMMIT');
        return { ok: true, item: null };
      }

      this.db
        .prepare("UPDATE items SET locked_by = ?, lock_expires_at = ? WHERE id = ? AND status = 'pending' AND (locked_by IS NULL OR locked_by = ? OR lock_expires_at <= ?)")
        .run(cleanReviewer, expiresAt, target.id, cleanReviewer, nowMs);

      const full = this.db.prepare(`${ITEM_WITH_ANN_SELECT} WHERE i.id = ?`).get(target.id);
      this.db.exec('COMMIT');
      return { ok: true, item: hydrateItem(full) };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  saveAnnotation({ itemId, reviewer, user = null, value, notes = '', allowUpdate = true, forceResolve = false }, nowMs = Date.now()) {
    const cleanReviewer = String(user?.username || reviewer || '').trim();
    if (!itemId || !cleanReviewer) return { ok: false, error: 'itemId and reviewer are required.' };
    const isAdmin = user && (user.role === 'owner' || user.role === 'co_admin');

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const row = this.db.prepare(`${ITEM_WITH_ANN_SELECT} WHERE i.id = ?`).get(Number(itemId));
      if (!row) {
        this.db.exec('ROLLBACK');
        return { ok: false, error: 'Record not found.' };
      }
      const item = hydrateItem(row);

      if (user) {
        if (!canAccessDataset(user, item.dataset_id)) {
          this.db.exec('ROLLBACK');
          return { ok: false, error: 'You do not have access to this dataset.', status: 403 };
        }
        if (!canLabelTaskType(user, item.task_type)) {
          this.db.exec('ROLLBACK');
          return { ok: false, error: `You do not have permission to label "${item.task_type}" records.`, status: 403 };
        }
        const isAssignedToUser = Boolean(item.assigned_to && item.assigned_to.toLowerCase() === user.username.toLowerCase());
        if (
          item.review_mode !== 'consensus' &&
          item.annotation &&
          !item.annotation.isExternal &&
          !isAssignedToUser &&
          item.annotation.reviewer.toLowerCase() !== user.username.toLowerCase() &&
          !user.canEditOthers
        ) {
          this.db.exec('ROLLBACK');
          return { ok: false, error: "You do not have permission to edit another reviewer's annotation.", status: 403 };
        }
      }

      if (item.status === 'pending' && item.locked_by && item.locked_by !== cleanReviewer && item.lock_expires_at > nowMs) {
        this.db.exec('ROLLBACK');
        return { ok: false, error: `Record is locked by ${item.locked_by}.` };
      }
      if (item.status === 'labeled' && !allowUpdate) {
        this.db.exec('ROLLBACK');
        return { ok: false, error: 'Record is already labeled.' };
      }

      const primaryLabel = derivePrimaryLabel(item.task_type, value, item.options);
      if (!primaryLabel) {
        this.db.exec('ROLLBACK');
        return { ok: false, error: 'Please provide a valid annotation before submitting.' };
      }

      const upsertFinalAnnotation = () => {
        if (item.annotation) {
          this.db
            .prepare('UPDATE annotations SET reviewer = ?, is_external = 0, primary_label = ?, value_json = ?, notes = ?, updated_at = ? WHERE item_id = ?')
            .run(cleanReviewer, primaryLabel, JSON.stringify(value), String(notes || '').trim(), nowMs, item.id);
        } else {
          this.db
            .prepare('INSERT INTO annotations (item_id, reviewer, is_external, primary_label, value_json, notes, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?, ?, ?)')
            .run(item.id, cleanReviewer, primaryLabel, JSON.stringify(value), String(notes || '').trim(), nowMs, nowMs);
        }
      };

      // Dual-Blind Consensus Mode (unless Admin clicks Resolve)
      if (item.review_mode === 'consensus' && !forceResolve) {
        this.db
          .prepare(`
            INSERT INTO review_submissions (item_id, reviewer, primary_label, value_json, notes, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(item_id, reviewer) DO UPDATE SET
              primary_label = excluded.primary_label,
              value_json = excluded.value_json,
              notes = excluded.notes,
              updated_at = excluded.updated_at
          `)
          .run(item.id, cleanReviewer, primaryLabel, JSON.stringify(value), String(notes || '').trim(), nowMs);

        const subs = this.db.prepare('SELECT * FROM review_submissions WHERE item_id = ? ORDER BY updated_at ASC').all(item.id);
        if (subs.length < 2) {
          this.db
            .prepare("UPDATE items SET status = 'pending', qa_status = 'in_review', locked_by = NULL, lock_expires_at = NULL WHERE id = ?")
            .run(item.id);
        } else {
          const uniqueLabels = new Set(subs.map((s) => s.primary_label.trim().toLowerCase()));
          if (uniqueLabels.size === 1) {
            upsertFinalAnnotation();
            this.db
              .prepare("UPDATE items SET status = 'labeled', qa_status = 'agreed', qa_feedback = '', locked_by = NULL, lock_expires_at = NULL WHERE id = ?")
              .run(item.id);
          } else {
            this.db
              .prepare("UPDATE items SET status = 'pending', qa_status = 'disagreement', locked_by = NULL, lock_expires_at = NULL WHERE id = ?")
              .run(item.id);
          }
        }
      } else {
        // Direct or QA Review (or Admin resolving a disagreement)
        upsertFinalAnnotation();
        const nextQaStatus =
          forceResolve
            ? 'approved'
            : item.review_mode === 'qa_review' && !isAdmin
              ? 'in_review'
              : 'approved';
        this.db
          .prepare("UPDATE items SET status = 'labeled', qa_status = ?, qa_feedback = '', locked_by = NULL, lock_expires_at = NULL WHERE id = ?")
          .run(nextQaStatus, item.id);
      }

      const updated = this.db.prepare(`${ITEM_WITH_ANN_SELECT} WHERE i.id = ?`).get(item.id);
      this.db.exec('COMMIT');
      return { ok: true, item: hydrateItem(updated) };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  reviewQaDecision(actor, itemId, { decision, feedback = '' }) {
    if (!actor || (actor.role !== 'owner' && actor.role !== 'co_admin')) {
      return { ok: false, error: 'Only Owner or Co-Admin can approve or reject QA items.', status: 403 };
    }
    const row = this.db.prepare(`${ITEM_WITH_ANN_SELECT} WHERE i.id = ?`).get(Number(itemId));
    if (!row) return { ok: false, error: 'Record not found.' };
    const item = hydrateItem(row);

    if (decision === 'approve') {
      this.db.prepare("UPDATE items SET status = 'labeled', qa_status = 'approved', qa_feedback = '' WHERE id = ?").run(item.id);
      if (item.annotation && !item.annotation.isExternal) {
        const revUser = this.getUserByUsername(item.annotation.reviewer);
        if (revUser && revUser.id !== actor.id) {
          this.createNotification({
            userId: revUser.id,
            type: 'qa_approved',
            title: `Approved: ${item.external_id}`,
            body: `${actor.displayName} approved your label in ${item.dataset_name}.`,
            datasetId: item.dataset_id,
            itemId: item.id,
          });
        }
      }
      return { ok: true, item: hydrateItem(this.db.prepare(`${ITEM_WITH_ANN_SELECT} WHERE i.id = ?`).get(item.id)) };
    }

    if (decision === 'reject') {
      this.db
        .prepare("UPDATE items SET status = 'pending', qa_status = 'rejected', qa_feedback = ? WHERE id = ?")
        .run(String(feedback || '').trim(), item.id);
      if (item.annotation && !item.annotation.isExternal) {
        const revUser = this.getUserByUsername(item.annotation.reviewer);
        if (revUser && revUser.id !== actor.id) {
          this.createNotification({
            userId: revUser.id,
            type: 'qa_rejected',
            title: `Revision requested: ${item.external_id}`,
            body: feedback ? `${actor.displayName}: ${feedback}` : `${actor.displayName} sent this record back for revision.`,
            datasetId: item.dataset_id,
            itemId: item.id,
          });
        }
      }
      return { ok: true, item: hydrateItem(this.db.prepare(`${ITEM_WITH_ANN_SELECT} WHERE i.id = ?`).get(item.id)) };
    }

    return { ok: false, error: 'Invalid QA decision (use approve or reject).' };
  }

  // --- TASK ASSIGNMENT & BULK ACTIONS ---
  getDatasetAssignmentSummary(datasetId) {
    const dsId = Number(datasetId);
    const rows = this.db
      .prepare(`
        SELECT i.id, i.status, i.assigned_to, COALESCE(a.is_external, 0) AS is_external
        FROM items i
        LEFT JOIN annotations a ON a.item_id = i.id
        WHERE i.dataset_id = ?
        ORDER BY i.id ASC
      `)
      .all(dsId);

    const byAssignee = new Map();
    let pendingCount = 0;
    let externalAiCount = 0;
    let unassignedCount = 0;

    for (const r of rows) {
      if (r.status === 'pending') pendingCount += 1;
      if (r.is_external) externalAiCount += 1;
      if (r.assigned_to) {
        const key = r.assigned_to.toLowerCase();
        byAssignee.set(key, (byAssignee.get(key) || 0) + 1);
      } else {
        unassignedCount += 1;
      }
    }

    return {
      total: rows.length,
      pendingCount,
      externalAiCount,
      unassignedCount,
      byAssignee: [...byAssignee.entries()]
        .map(([username, count]) => ({ username, count }))
        .sort((a, b) => b.count - a.count || a.username.localeCompare(b.username)),
    };
  }

  assignItems(
    actor,
    {
      itemIds = [],
      assigneeUsername = '',
      assignees = [],
      datasetId = null,
      autoSplit = false,
      rangeStart = null,
      rangeEnd = null,
      scope = 'pending_and_ai',
    }
  ) {
    if (!actor || (actor.role !== 'owner' && actor.role !== 'co_admin')) {
      return { ok: false, error: 'Only Owner or Co-Admin can assign tasks.', status: 403 };
    }

    const matchesScope = (row) => {
      if (scope === 'all') return true;
      if (scope === 'pending_only') return row.status === 'pending';
      // Default: 'pending_and_ai' includes BOTH pending records AND AI/External pre-labeled records
      return row.status === 'pending' || Boolean(row.is_external);
    };

    const loadDatasetRows = (dsId) =>
      this.db
        .prepare(`
          SELECT i.id, i.status, COALESCE(a.is_external, 0) AS is_external
          FROM items i
          LEFT JOIN annotations a ON a.item_id = i.id
          WHERE i.dataset_id = ?
          ORDER BY i.id ASC
        `)
        .all(Number(dsId));

    // Mode 1: Auto-Split evenly across selected (or all eligible) annotators
    if (autoSplit && datasetId) {
      const ds = this.getDatasetById(datasetId);
      if (!ds) return { ok: false, error: 'Dataset not found.' };
      const allEligible = this.listUsers().filter((u) => u.canLabel && canAccessDataset(u, ds.id));
      const pickedSet = Array.isArray(assignees) && assignees.length
        ? new Set(assignees.map((u) => String(u).toLowerCase()))
        : null;
      const eligible = pickedSet
        ? allEligible.filter((u) => pickedSet.has(u.username.toLowerCase()))
        : allEligible;
      if (!eligible.length) return { ok: false, error: 'Select at least one eligible annotator.' };

      const targetRows = loadDatasetRows(ds.id).filter(matchesScope);
      if (!targetRows.length) return { ok: true, assignedCount: 0, breakdown: {} };

      const updateStmt = this.db.prepare('UPDATE items SET assigned_to = ? WHERE id = ?');
      const counts = new Map();
      this.db.exec('BEGIN IMMEDIATE');
      try {
        targetRows.forEach((row, idx) => {
          const member = eligible[idx % eligible.length];
          updateStmt.run(member.username, row.id);
          counts.set(member.id, (counts.get(member.id) || 0) + 1);
        });
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }

      const breakdown = {};
      for (const [uid, cnt] of counts.entries()) {
        const u = this.getUserById(uid);
        if (u) {
          breakdown[u.username] = cnt;
          if (u.id !== actor.id) {
            this.createNotification({
              userId: u.id,
              type: 'assigned',
              title: `${cnt} record(s) assigned in ${ds.name}`,
              body: `${actor.displayName} assigned ${cnt} task(s) to you.`,
              datasetId: ds.id,
            });
          }
        }
      }
      return { ok: true, assignedCount: targetRows.length, breakdown };
    }

    // Mode 2: Range Assignment (e.g., rows 0–300 or 1–300)
    let cleanIds = (Array.isArray(itemIds) ? itemIds : []).map(Number).filter(Number.isFinite);
    if (!cleanIds.length && datasetId != null && rangeStart != null && rangeEnd != null) {
      const ds = this.getDatasetById(datasetId);
      if (!ds) return { ok: false, error: 'Dataset not found.' };
      const allRows = loadDatasetRows(ds.id);
      if (!allRows.length) return { ok: true, assignedCount: 0, assignee: assigneeUsername || null };

      const rawStart = Number(rangeStart);
      const rawEnd = Number(rangeEnd);
      if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || rawEnd < rawStart || rawEnd < 1) {
        return { ok: false, error: 'Enter a valid row range (e.g., 1 to 300).' };
      }
      const startIdx = Math.max(0, (rawStart <= 1 ? 1 : Math.floor(rawStart)) - 1);
      const endExclusive = Math.min(allRows.length, Math.floor(rawEnd));
      cleanIds = allRows.slice(startIdx, endExclusive).filter(matchesScope).map((r) => r.id);
      if (!cleanIds.length) {
        return { ok: true, assignedCount: 0, assignee: assigneeUsername || null };
      }
    }

    if (!cleanIds.length) return { ok: false, error: 'Select at least one record or specify a row range.' };

    const targetUser = assigneeUsername ? this.getUserByUsername(assigneeUsername) : null;
    if (assigneeUsername && !targetUser) return { ok: false, error: 'Selected member not found.' };

    const stmt = this.db.prepare('UPDATE items SET assigned_to = ? WHERE id = ?');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const id of cleanIds) {
        stmt.run(targetUser ? targetUser.username : null, id);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    if (targetUser && targetUser.id !== actor.id) {
      const ds = datasetId ? this.getDatasetById(datasetId) : null;
      this.createNotification({
        userId: targetUser.id,
        type: 'assigned',
        title: `${cleanIds.length} record(s) assigned to you`,
        body: `${actor.displayName} assigned ${cleanIds.length} record(s)${ds ? ` in ${ds.name}` : ''}.`,
        datasetId: ds?.id || null,
      });
    }

    this.logAudit(actor, 'assign_tasks', targetUser ? `@${targetUser.username}` : 'unassigned', `${cleanIds.length} record(s)`);
    return { ok: true, assignedCount: cleanIds.length, assignee: targetUser?.username || null };
  }

  bulkAction(actor, { action, itemIds = [] }) {
    if (!actor) return { ok: false, error: 'Sign in required.', status: 401 };
    const isAdmin = actor.role === 'owner' || actor.role === 'co_admin';
    const cleanIds = (Array.isArray(itemIds) ? itemIds : []).map(Number).filter(Number.isFinite);
    if (!cleanIds.length) return { ok: false, error: 'Select at least one record.' };

    let affected = 0;

    if (action === 'approve_suggestions') {
      if (!actor.canLabel) return { ok: false, error: 'You do not have labeling permissions.', status: 403 };
      for (const id of cleanIds) {
        const row = this.db.prepare(`${ITEM_WITH_ANN_SELECT} WHERE i.id = ?`).get(id);
        if (!row) continue;
        const item = hydrateItem(row);
        if (item.status === 'pending' && item.metadata?.suggestedAnnotation?.value) {
          const res = this.saveAnnotation({
            itemId: item.id,
            user: actor,
            value: item.metadata.suggestedAnnotation.value,
            notes: item.metadata.suggestedAnnotation.notes || '',
          });
          if (res.ok) affected += 1;
        } else if (isAdmin && item.qa_status === 'in_review') {
          const res = this.reviewQaDecision(actor, item.id, { decision: 'approve' });
          if (res.ok) affected += 1;
        }
      }
      return { ok: true, affected };
    }

    if (action === 'reset_pending') {
      if (!isAdmin) return { ok: false, error: 'Only Owner or Co-Admin can reset records to pending.', status: 403 };
      this.db.exec('BEGIN IMMEDIATE');
      try {
        for (const id of cleanIds) {
          this.db.prepare('DELETE FROM annotations WHERE item_id = ?').run(id);
          this.db.prepare('DELETE FROM review_submissions WHERE item_id = ?').run(id);
          const r = this.db
            .prepare("UPDATE items SET status = 'pending', qa_status = 'none', qa_feedback = '', locked_by = NULL, lock_expires_at = NULL WHERE id = ?")
            .run(id);
          if (r.changes > 0) affected += 1;
        }
        this.db.exec('COMMIT');
      } catch (err) {
        this.db.exec('ROLLBACK');
        throw err;
      }
      return { ok: true, affected };
    }

    return { ok: false, error: 'Unknown bulk action.' };
  }

  releaseLock(itemId, reviewer) {
    const res = this.db
      .prepare("UPDATE items SET locked_by = NULL, lock_expires_at = NULL WHERE id = ? AND status = 'pending' AND locked_by = ?")
      .run(Number(itemId), String(reviewer || '').trim());
    return res.changes > 0;
  }

  // --- RICH OVERVIEW ANALYTICS (CLEAN TEAM-ONLY PERFORMANCE + IAA AGREEMENT %) ---
  getStats(user = null, datasetId = null, nowMs = Date.now()) {
    const datasets = this.listDatasets(user);
    const clauses = [];
    const params = [];

    if (datasetId) {
      if (user && !canAccessDataset(user, datasetId)) {
        return {
          total: 0, labeled: 0, pending: 0, activeLocks: 0, datasetCount: 0, memberCount: 0,
          datasets: [], byReviewer: [], byLabel: [], byModality: [], externalCount: 0,
          quality: { notesCount: 0, notesPct: 0, avgRating: null, ratingCount: 0, totalBoxes: 0, totalKeypoints: 0, totalPolygons: 0, agreementPct: null, inReviewCount: 0, disagreementCount: 0 },
          recentActivity: [],
        };
      }
      clauses.push('i.dataset_id = ?');
      params.push(Number(datasetId));
    } else if (user && user.role !== 'owner' && user.role !== 'co_admin') {
      if (!user.allowedDatasets.includes('*')) {
        const ids = user.allowedDatasets.map(Number).filter(Number.isFinite);
        if (!ids.length) {
          return {
            total: 0, labeled: 0, pending: 0, activeLocks: 0, datasetCount: 0, memberCount: this.listUsers().length,
            datasets, byReviewer: [], byLabel: [], byModality: [], externalCount: 0,
            quality: { notesCount: 0, notesPct: 0, avgRating: null, ratingCount: 0, totalBoxes: 0, totalKeypoints: 0, totalPolygons: 0, agreementPct: null, inReviewCount: 0, disagreementCount: 0 },
            recentActivity: [],
          };
        }
        clauses.push(`i.dataset_id IN (${ids.map(() => '?').join(',')})`);
        params.push(...ids);
      }
    }

    const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const lightRows = this.db
      .prepare(`
        SELECT
          i.id, i.dataset_id, d.name AS dataset_name, d.review_mode AS dataset_review_mode,
          i.external_id, i.title, i.task_type, i.options_json, i.status, i.qa_status,
          i.locked_by, i.lock_expires_at,
          a.id AS ann_id, a.reviewer AS ann_reviewer, a.is_external AS ann_is_external,
          a.primary_label AS ann_primary_label, a.value_json AS ann_value_json,
          a.notes AS ann_notes, a.updated_at AS ann_updated_at
        FROM items i
        JOIN datasets d ON d.id = i.dataset_id
        LEFT JOIN annotations a ON a.item_id = i.id
        ${whereSql}
      `)
      .all(...params);
    const allItems = lightRows.map(hydrateItem);
    const users = this.listUsers();
    const roleMap = new Map(users.map((u) => [u.username.toLowerCase(), u.role]));

    let labeled = 0;
    let pending = 0;
    let activeLocks = 0;
    let withNotes = 0;
    let ratingSum = 0;
    let ratingCount = 0;
    let totalBoxes = 0;
    let totalKeypoints = 0;
    let totalPolygons = 0;
    let externalCount = 0;
    let inReviewCount = 0;
    let agreedCount = 0;
    let disagreementCount = 0;

    const reviewerCounts = new Map();
    const labelCounts = new Map();
    const modalityStats = new Map();

    for (const item of allItems) {
      if (!modalityStats.has(item.task_type)) {
        modalityStats.set(item.task_type, { taskType: item.task_type, total: 0, labeled: 0, pending: 0 });
      }
      const mod = modalityStats.get(item.task_type);
      mod.total += 1;

      if (item.qa_status === 'in_review') inReviewCount += 1;
      if (item.qa_status === 'agreed') agreedCount += 1;
      if (item.qa_status === 'disagreement') disagreementCount += 1;

      if (item.status === 'labeled') {
        labeled += 1;
        mod.labeled += 1;
        if (item.annotation) {
          // ONLY real registered Dataview team members appear in Team Performance!
          if (item.annotation.isExternal || !roleMap.has(item.annotation.reviewer.toLowerCase())) {
            externalCount += 1;
          } else {
            const r = item.annotation.reviewer.toLowerCase();
            reviewerCounts.set(r, (reviewerCounts.get(r) || 0) + 1);
          }

          if (item.annotation.notes && item.annotation.notes.trim()) withNotes += 1;
          for (const tag of extractFilterLabels(item)) {
            labelCounts.set(tag, (labelCounts.get(tag) || 0) + 1);
          }
          if (item.task_type === 'rating' && item.annotation.value?.rating != null) {
            const n = Number(item.annotation.value.rating);
            if (Number.isFinite(n)) { ratingSum += n; ratingCount += 1; }
          }
          if (item.task_type === 'multi_field' && item.annotation.value?.fields && Array.isArray(item.options)) {
            for (const def of item.options) {
              const fv = item.annotation.value.fields[def.key];
              if (def.type === 'rating' && fv != null && Number.isFinite(Number(fv))) {
                ratingSum += Number(fv);
                ratingCount += 1;
              }
              if (def.type === 'bbox' && fv && typeof fv === 'object') {
                totalBoxes += (fv.boxes || []).length;
                totalKeypoints += (fv.keypoints || []).length;
                totalPolygons += (fv.polygons || []).length;
              }
            }
          }
          if (item.task_type === 'bbox' && item.annotation.value) {
            totalBoxes += (item.annotation.value.boxes || []).length;
            totalKeypoints += (item.annotation.value.keypoints || []).length;
            totalPolygons += (item.annotation.value.polygons || []).length;
          }
        }
      } else {
        pending += 1;
        mod.pending += 1;
        if (item.locked_by && item.lock_expires_at > nowMs) activeLocks += 1;
      }
    }

    const byReviewer = [...reviewerCounts.entries()]
      .map(([reviewer, count]) => ({
        reviewer,
        role: roleMap.get(reviewer.toLowerCase()) || 'annotator',
        count,
      }))
      .sort((a, b) => b.count - a.count || a.reviewer.localeCompare(b.reviewer));

    const byLabel = [...labelCounts.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

    const byModality = [...modalityStats.values()].sort((a, b) => b.total - a.total);
    const consensusTotal = agreedCount + disagreementCount;
    const agreementPct = consensusTotal ? Math.round((agreedCount / consensusTotal) * 100) : null;

    const recentActivity = allItems
      .filter((i) => i.annotation && !i.annotation.isExternal)
      .sort((a, b) => (b.annotation.updatedAt || 0) - (a.annotation.updatedAt || 0))
      .slice(0, 10)
      .map((i) => ({
        id: i.id,
        datasetId: i.dataset_id,
        datasetName: i.dataset_name,
        external_id: i.external_id,
        title: i.title,
        reviewer: i.annotation.reviewer,
        primaryLabel: i.annotation.primaryLabel,
        qaStatus: i.qa_status,
        updatedAt: i.annotation.updatedAt,
      }));

    return {
      total: allItems.length,
      labeled,
      pending,
      activeLocks,
      externalCount,
      datasetCount: datasets.length,
      memberCount: users.length,
      datasets,
      byReviewer,
      byLabel,
      byModality,
      quality: {
        notesCount: withNotes,
        notesPct: labeled ? Math.round((withNotes / labeled) * 100) : 0,
        avgRating: ratingCount ? Number((ratingSum / ratingCount).toFixed(2)) : null,
        ratingCount,
        totalBoxes,
        totalKeypoints,
        totalPolygons,
        agreementPct,
        inReviewCount,
        disagreementCount,
      },
      recentActivity,
    };
  }

  // --- EXPORTS: CSV, JSONL, COCO JSON, YOLO ---
  exportCsv(user = null, datasetId = null) {
    const labeledItems = this.listItems({ datasetId, status: 'labeled' }, user);
    const cols = [
      'dataset', 'external_id', 'task_type', 'qa_status', 'assigned_to',
      'source', 'date_label', 'title', 'reviewer', 'primary_label', 'value_json', 'notes', 'updated_at_iso',
    ];
    const lines = [cols.join(',')];
    for (const item of labeledItems) {
      const ann = item.annotation;
      lines.push(
        [
          item.dataset_name, item.external_id, item.task_type, item.qa_status, item.assigned_to || '',
          item.source, item.date_label, item.title, ann?.reviewer || '', ann?.primaryLabel || '',
          JSON.stringify(ann?.value || {}), ann?.notes || '',
          ann?.updatedAt ? new Date(ann.updatedAt).toISOString() : '',
        ].map(csvEscape).join(',')
      );
    }
    return `${lines.join('\r\n')}\r\n`;
  }

  exportJsonl(user = null, datasetId = null) {
    const labeledItems = this.listItems({ datasetId, status: 'labeled' }, user);
    return (
      labeledItems
        .map((item) =>
          JSON.stringify({
            dataset: item.dataset_name,
            external_id: item.external_id,
            task_type: item.task_type,
            qa_status: item.qa_status,
            assigned_to: item.assigned_to,
            source: item.source,
            date_label: item.date_label,
            title: item.title,
            images: item.images,
            reviewer: item.annotation?.reviewer || null,
            is_external: item.annotation?.isExternal || false,
            primary_label: item.annotation?.primaryLabel || null,
            value: item.annotation?.value || {},
            notes: item.annotation?.notes || '',
            updated_at_iso: item.annotation?.updatedAt ? new Date(item.annotation.updatedAt).toISOString() : null,
          })
        )
        .join('\n') + (labeledItems.length ? '\n' : '')
    );
  }

  exportCoco(user = null, datasetId = null) {
    const items = this.listItems({ datasetId, status: 'labeled' }, user).filter((i) => i.image_url || i.images?.length);
    const categoriesMap = new Map();
    const getCatId = (label) => {
      const clean = String(label || 'Object').trim();
      if (!categoriesMap.has(clean)) categoriesMap.set(clean, categoriesMap.size + 1);
      return categoriesMap.get(clean);
    };

    const images = [];
    const annotations = [];
    let annId = 1;
    let imgId = 1;

    for (const item of items) {
      const shapes = item.task_type === 'multi_field'
        ? (item.annotation?.value?.fields?.__image__ || {})
        : (item.annotation?.value || {});
      const itemImages = item.images?.length ? item.images : [{ url: item.image_url, name: item.title }];

      itemImages.forEach((im, photoIdx) => {
        const curImgId = imgId++;
        images.push({
          id: curImgId,
          file_name: im.name || path.basename(im.url || ''),
          url: im.url,
          external_id: item.external_id,
          width: 1000,
          height: 1000,
        });

        for (const b of shapes.boxes || []) {
          if ((b.photoIndex ?? 0) !== photoIdx) continue;
          const x = Math.round(b.x * 1000);
          const y = Math.round(b.y * 1000);
          const w = Math.round(b.w * 1000);
          const h = Math.round(b.h * 1000);
          annotations.push({
            id: annId++,
            image_id: curImgId,
            category_id: getCatId(b.label),
            bbox: [x, y, w, h],
            area: w * h,
            iscrowd: 0,
          });
        }
        for (const kp of shapes.keypoints || []) {
          if ((kp.photoIndex ?? 0) !== photoIdx) continue;
          annotations.push({
            id: annId++,
            image_id: curImgId,
            category_id: getCatId(kp.label),
            keypoints: [Math.round(kp.x * 1000), Math.round(kp.y * 1000), 2],
            num_keypoints: 1,
            iscrowd: 0,
          });
        }
        for (const poly of shapes.polygons || []) {
          if ((poly.photoIndex ?? 0) !== photoIdx) continue;
          const flat = (poly.points || []).flatMap((p) => [Math.round(p.x * 1000), Math.round(p.y * 1000)]);
          if (flat.length >= 6) {
            annotations.push({
              id: annId++,
              image_id: curImgId,
              category_id: getCatId(poly.label),
              segmentation: [flat],
              iscrowd: 0,
            });
          }
        }
      });
    }

    return JSON.stringify(
      {
        info: { description: 'Dataview COCO Export (normalized 1000x1000 coordinates)', date_created: new Date().toISOString() },
        images,
        annotations,
        categories: [...categoriesMap.entries()].map(([name, id]) => ({ id, name })),
      },
      null,
      2
    );
  }

  exportYolo(user = null, datasetId = null) {
    const items = this.listItems({ datasetId, status: 'labeled' }, user).filter((i) => i.image_url || i.images?.length);
    const classList = [];
    const getClassIdx = (label) => {
      const clean = String(label || 'Object').trim();
      let idx = classList.indexOf(clean);
      if (idx === -1) {
        idx = classList.length;
        classList.push(clean);
      }
      return idx;
    };

    const sections = [];
    for (const item of items) {
      const shapes = item.task_type === 'multi_field'
        ? (item.annotation?.value?.fields?.__image__ || {})
        : (item.annotation?.value || {});
      const boxes = shapes.boxes || [];
      if (!boxes.length) continue;
      const rows = boxes.map((b) => {
        const cid = getClassIdx(b.label);
        const cx = (b.x + b.w / 2).toFixed(6);
        const cy = (b.y + b.h / 2).toFixed(6);
        return `${cid} ${cx} ${cy} ${b.w.toFixed(6)} ${b.h.toFixed(6)}`;
      });
      sections.push(`# ${item.external_id} (${item.image_url})\n${rows.join('\n')}`);
    }

    const header = `# Dataview YOLO Export\n# classes: ${classList.map((c, i) => `${i}=${c}`).join(', ')}\n\n`;
    return `${header}${sections.join('\n\n')}\n`;
  }

  // --- ENTERPRISE: AUDIT LOG, API KEYS, DATASET RELEASES, ASSIGNMENT BOARD ---
  logAudit(actor, action, target = '', details = '') {
    try {
      this.db
        .prepare('INSERT INTO audit_logs (actor, actor_role, action, target, details, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(
          actor?.username || 'system',
          actor?.role || 'system',
          String(action || ''),
          String(target || ''),
          String(details || ''),
          Date.now()
        );
    } catch {}
  }

  listAuditLogs(actor, limit = 120) {
    if (!actor || (actor.role !== 'owner' && actor.role !== 'co_admin')) {
      return { ok: false, error: 'Only Owner or Co-Admin can view audit logs.', status: 403 };
    }
    const rows = this.db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(Math.max(1, Math.min(500, Number(limit) || 120)));
    return { ok: true, logs: rows };
  }

  // --- API KEYS (FOR MCP SERVER & PROGRAMMATIC ACCESS) ---
  createApiKey(actor, name = '') {
    if (!actor) return { ok: false, error: 'Sign in required.', status: 401 };
    const cleanName = String(name || '').trim() || 'MCP / API Key';
    const rawKey = `dv_live_${crypto.randomBytes(20).toString('hex')}`;
    const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
    const keyPrefix = `${rawKey.slice(0, 14)}...${rawKey.slice(-4)}`;
    const now = Date.now();
    const res = this.db
      .prepare('INSERT INTO api_keys (name, key_prefix, key_hash, user_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(cleanName, keyPrefix, keyHash, actor.id, now);
    this.logAudit(actor, 'api_key_created', cleanName, keyPrefix);
    return {
      ok: true,
      key: rawKey,
      record: {
        id: Number(res.lastInsertRowid),
        name: cleanName,
        keyPrefix,
        userId: actor.id,
        username: actor.username,
        lastUsedAt: null,
        createdAt: now,
      },
    };
  }

  listApiKeys(actor) {
    if (!actor) return [];
    const isAdmin = actor.role === 'owner' || actor.role === 'co_admin';
    const sql = isAdmin
      ? `SELECT k.id, k.name, k.key_prefix, k.user_id, k.last_used_at, k.created_at, u.username, u.display_name
         FROM api_keys k JOIN users u ON u.id = k.user_id
         WHERE k.revoked_at IS NULL ORDER BY k.created_at DESC`
      : `SELECT k.id, k.name, k.key_prefix, k.user_id, k.last_used_at, k.created_at, u.username, u.display_name
         FROM api_keys k JOIN users u ON u.id = k.user_id
         WHERE k.revoked_at IS NULL AND k.user_id = ? ORDER BY k.created_at DESC`;
    const rows = isAdmin ? this.db.prepare(sql).all() : this.db.prepare(sql).all(actor.id);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      keyPrefix: r.key_prefix,
      userId: r.user_id,
      username: r.username,
      displayName: r.display_name,
      lastUsedAt: r.last_used_at,
      createdAt: r.created_at,
    }));
  }

  revokeApiKey(actor, keyId) {
    if (!actor) return { ok: false, error: 'Sign in required.', status: 401 };
    const row = this.db.prepare('SELECT * FROM api_keys WHERE id = ? AND revoked_at IS NULL').get(Number(keyId));
    if (!row) return { ok: false, error: 'API key not found.', status: 404 };
    const isAdmin = actor.role === 'owner' || actor.role === 'co_admin';
    if (!isAdmin && row.user_id !== actor.id) {
      return { ok: false, error: 'You can only revoke your own API keys.', status: 403 };
    }
    this.db.prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ?').run(Date.now(), row.id);
    this.logAudit(actor, 'api_key_revoked', row.name, row.key_prefix);
    return { ok: true };
  }

  authenticateApiKey(rawKey) {
    const clean = String(rawKey || '').trim();
    if (!clean.startsWith('dv_live_')) return null;
    const keyHash = crypto.createHash('sha256').update(clean).digest('hex');
    const row = this.db
      .prepare('SELECT id, user_id FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL')
      .get(keyHash);
    if (!row) return null;
    this.db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(Date.now(), row.id);
    return this.getUserById(row.user_id);
  }

  // --- DATASET RELEASES (LEADER-CONTROLLED SEMVER SNAPSHOTS) ---
  _normalizeReleaseVersion(raw) {
    let s = String(raw || '').trim();
    if (!s) return '';
    if (!/^v/i.test(s)) s = `v${s}`;
    else s = `v${s.slice(1)}`;
    if (/^v\d+$/.test(s)) s = `${s}.0`;
    return /^v\d+\.\d+(\.\d+)?(-[a-z0-9.]+)?$/i.test(s) ? s : '';
  }

  publishRelease(actor, datasetId, { version = '', notes = '' } = {}) {
    if (!actor || (actor.role !== 'owner' && actor.role !== 'co_admin')) {
      return { ok: false, error: 'Only Owner or Co-Admin can publish dataset releases.', status: 403 };
    }
    const ds = this.getDatasetById(datasetId);
    if (!ds) return { ok: false, error: 'Dataset not found.', status: 404 };

    const existing = this.db
      .prepare('SELECT version FROM dataset_releases WHERE dataset_id = ? ORDER BY created_at DESC, id DESC')
      .all(ds.id);

    let finalVersion = this._normalizeReleaseVersion(version);
    if (!finalVersion) {
      if (!existing.length) {
        finalVersion = 'v1.0';
      } else {
        const m = /^v(\d+)\.(\d+)/.exec(existing[0].version);
        finalVersion = m ? `v${m[1]}.${Number(m[2]) + 1}` : `v1.${existing.length}`;
      }
    }

    const dup = this.db
      .prepare('SELECT id FROM dataset_releases WHERE dataset_id = ? AND version = ?')
      .get(ds.id, finalVersion);
    if (dup) {
      return { ok: false, error: `Version ${finalVersion} already exists for ${ds.name}. Pick a new version (e.g. minor or major bump).` };
    }

    const items = this.listItems({ datasetId: ds.id });
    const snapshotRecords = items.map((it) => ({
      external_id: it.external_id,
      title: it.title,
      source: it.source,
      task_type: it.task_type,
      status: it.status,
      qa_status: it.qa_status,
      primary_label: it.annotation?.primaryLabel || '',
      value: it.annotation?.value || null,
      reviewer: it.annotation?.reviewer || '',
      notes: it.annotation?.notes || '',
      image_url: it.image_url || '',
    }));
    const labeledCount = snapshotRecords.filter((r) => r.status === 'labeled').length;

    const now = Date.now();
    const res = this.db
      .prepare(`
        INSERT INTO dataset_releases (dataset_id, version, notes, total_count, labeled_count, snapshot_json, published_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        ds.id,
        finalVersion,
        String(notes || '').trim(),
        snapshotRecords.length,
        labeledCount,
        JSON.stringify(snapshotRecords),
        actor.username,
        now
      );

    this.logAudit(actor, 'release_published', `${ds.name} ${finalVersion}`, `${labeledCount}/${snapshotRecords.length} labeled`);
    return {
      ok: true,
      release: this.getReleaseById(Number(res.lastInsertRowid)),
    };
  }

  getReleaseById(id) {
    const r = this.db
      .prepare(`
        SELECT r.id, r.dataset_id, r.version, r.notes, r.total_count, r.labeled_count, r.published_by, r.created_at,
               d.name AS dataset_name, d.slug AS dataset_slug
        FROM dataset_releases r
        JOIN datasets d ON d.id = r.dataset_id
        WHERE r.id = ?
      `)
      .get(Number(id));
    if (!r) return null;
    return {
      id: r.id,
      datasetId: r.dataset_id,
      datasetName: r.dataset_name,
      datasetSlug: r.dataset_slug,
      version: r.version,
      notes: r.notes || '',
      totalItems: Number(r.total_count || 0),
      labeledItems: Number(r.labeled_count || 0),
      createdBy: r.published_by,
      createdAt: r.created_at,
    };
  }

  listReleases(user = null, datasetId = null) {
    const clauses = [];
    const params = [];
    if (datasetId) {
      if (user && !canAccessDataset(user, datasetId)) return [];
      clauses.push('r.dataset_id = ?');
      params.push(Number(datasetId));
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`
        SELECT r.id, r.dataset_id, r.version, r.notes, r.total_count, r.labeled_count, r.published_by, r.created_at,
               d.name AS dataset_name, d.slug AS dataset_slug
        FROM dataset_releases r
        JOIN datasets d ON d.id = r.dataset_id
        ${where}
        ORDER BY r.created_at DESC, r.id DESC
      `)
      .all(...params);

    return rows
      .filter((r) => (!user ? true : canAccessDataset(user, r.dataset_id)))
      .map((r) => ({
        id: r.id,
        datasetId: r.dataset_id,
        datasetName: r.dataset_name,
        datasetSlug: r.dataset_slug,
        version: r.version,
        notes: r.notes || '',
        totalItems: Number(r.total_count || 0),
        labeledItems: Number(r.labeled_count || 0),
        createdBy: r.published_by,
        createdAt: r.created_at,
      }));
  }

  exportRelease(releaseId, format = 'csv') {
    const r = this.db
      .prepare(`
        SELECT r.*, d.slug AS dataset_slug, d.name AS dataset_name
        FROM dataset_releases r
        JOIN datasets d ON d.id = r.dataset_id
        WHERE r.id = ?
      `)
      .get(Number(releaseId));
    if (!r) return null;
    let records = [];
    try { records = JSON.parse(r.snapshot_json || '[]'); } catch {}
    const filename = `${r.dataset_slug}-${r.version}`;

    if (format === 'jsonl') {
      const body = records.map((rec) => JSON.stringify(rec)).join('\n') + (records.length ? '\n' : '');
      return { filename: `${filename}.jsonl`, contentType: 'application/x-ndjson; charset=utf-8', body };
    }

    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['external_id', 'title', 'task_type', 'status', 'qa_status', 'primary_label', 'value_json', 'reviewer', 'notes', 'image_url'];
    const lines = [headers.join(',')];
    for (const rec of records) {
      lines.push(
        [
          esc(rec.external_id),
          esc(rec.title),
          esc(rec.task_type),
          esc(rec.status),
          esc(rec.qa_status),
          esc(rec.primary_label),
          esc(rec.value ? JSON.stringify(rec.value) : ''),
          esc(rec.reviewer),
          esc(rec.notes),
          esc(rec.image_url),
        ].join(',')
      );
    }
    return { filename: `${filename}.csv`, contentType: 'text/csv; charset=utf-8', body: `${lines.join('\n')}\n` };
  }

  // --- TEAM ASSIGNMENT BOARD (PANO) ---
  getAssignmentBoard(user, datasetId = null) {
    const datasets = this.listDatasets(user);
    const allowedIds = new Set(datasets.map((d) => d.id));
    if (datasetId && !allowedIds.has(Number(datasetId))) {
      return { datasets, unassigned: [], lanes: [] };
    }

    const targetIds = datasetId ? [Number(datasetId)] : [...allowedIds];
    if (!targetIds.length) return { datasets, unassigned: [], lanes: [] };

    const placeholders = targetIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(`
        SELECT i.id, i.dataset_id, d.name AS dataset_name, i.external_id, i.title, i.task_type,
               i.status, i.qa_status, i.assigned_to,
               a.primary_label, a.reviewer, a.is_external
        FROM items i
        JOIN datasets d ON d.id = i.dataset_id
        LEFT JOIN annotations a ON a.item_id = i.id
        WHERE i.dataset_id IN (${placeholders})
        ORDER BY CASE WHEN i.status = 'pending' THEN 0 ELSE 1 END, i.id ASC
      `)
      .all(...targetIds);

    const toCard = (r) => ({
      id: r.id,
      datasetId: r.dataset_id,
      datasetName: r.dataset_name,
      external_id: r.external_id,
      title: r.title,
      taskType: r.task_type,
      status: r.status,
      qaStatus: r.qa_status,
      assignedTo: r.assigned_to || null,
      primaryLabel: r.primary_label || '',
      isExternal: Boolean(r.is_external),
    });

    const users = this.listUsers();
    const laneMap = new Map();
    for (const u of users) {
      if (datasetId && !canAccessDataset(u, Number(datasetId))) continue;
      laneMap.set(u.username, {
        user: { id: u.id, username: u.username, displayName: u.displayName, role: u.role, canLabel: u.canLabel },
        total: 0,
        pending: 0,
        labeled: 0,
        items: [],
      });
    }

    const unassigned = [];
    for (const r of rows) {
      const card = toCard(r);
      if (r.assigned_to && laneMap.has(r.assigned_to)) {
        const lane = laneMap.get(r.assigned_to);
        lane.total += 1;
        if (r.status === 'labeled') lane.labeled += 1;
        else lane.pending += 1;
        if (lane.items.length < 40) lane.items.push(card);
      } else {
        unassigned.push(card);
      }
    }

    return {
      datasets,
      unassignedTotal: unassigned.length,
      unassigned: unassigned.slice(0, 40),
      lanes: [...laneMap.values()],
    };
  }

  // --- TEXT-BASED TEAM BOARD (DAILY WORK PLAN PER MEMBER) ---
  seedDemoBoardTasks() {
    const existing = this.db.prepare('SELECT COUNT(*) AS c FROM board_tasks').get().c;
    if (existing > 0) return;
    const now = Date.now();
    const newsDs = this.getDatasetBySlug('news-sentiment');
    const visDs = this.getDatasetBySlug('visual-inspection');
    const supDs = this.getDatasetBySlug('support-triage');
    const ins = this.db.prepare(`
      INSERT INTO board_tasks (assignee_username, dataset_id, text, is_done, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    ins.run('omer', newsDs?.id || null, 'News Framing v1.1 release hazırlığı ve model benchmark kontrolü', 0, 'omer', now - 4000, now - 4000);
    ins.run('ayse', supDs?.id || null, 'Support Ticket Triage çakışan kayıtların (QA) incelenmesi', 0, 'ayse', now - 3000, now - 3000);
    ins.run('mehmet', newsDs?.id || null, 'News Framing ilk 50 kayıt etiketleme', 0, 'mehmet', now - 2000, now - 2000);
    ins.run('kerem', visDs?.id || null, 'Visual Inspection fatura kutu etiketleri', 0, 'kerem', now - 1000, now - 1000);
  }

  listBoardTasks(user) {
    const datasets = this.listDatasets(user);
    const dsMap = new Map(datasets.map((d) => [d.id, d.name]));
    const users = this.listUsers();
    const rows = this.db
      .prepare('SELECT * FROM board_tasks ORDER BY is_done ASC, created_at DESC, id DESC')
      .all();

    const byMember = new Map();
    for (const u of users) {
      byMember.set(u.username, {
        user: { id: u.id, username: u.username, displayName: u.displayName, role: u.role },
        tasks: [],
      });
    }

    for (const r of rows) {
      const lane = byMember.get(r.assignee_username);
      if (!lane) continue;
      lane.tasks.push({
        id: r.id,
        assigneeUsername: r.assignee_username,
        datasetId: r.dataset_id || null,
        datasetName: r.dataset_id ? dsMap.get(r.dataset_id) || '' : '',
        text: r.text,
        isDone: Boolean(r.is_done),
        createdBy: r.created_by,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      });
    }

    return {
      datasets: datasets.map((d) => ({ id: d.id, name: d.name })),
      lanes: [...byMember.values()],
    };
  }

  createBoardTask(actor, { assigneeUsername, text, datasetId = null }) {
    if (!actor) return { ok: false, error: 'Sign in required.', status: 401 };
    const cleanText = String(text || '').trim();
    if (!cleanText) return { ok: false, error: 'Write a task note first.' };
    const targetUsername = String(assigneeUsername || actor.username).trim().toLowerCase();
    const isAdmin = actor.role === 'owner' || actor.role === 'co_admin';
    if (!isAdmin && targetUsername !== actor.username) {
      return { ok: false, error: 'You can only add tasks to your own board column.', status: 403 };
    }
    const targetUser = this.getUserByUsername(targetUsername);
    if (!targetUser) return { ok: false, error: 'Member not found.', status: 404 };
    const now = Date.now();
    const dsId = datasetId ? Number(datasetId) : null;
    const res = this.db
      .prepare(`
        INSERT INTO board_tasks (assignee_username, dataset_id, text, is_done, created_by, created_at, updated_at)
        VALUES (?, ?, ?, 0, ?, ?, ?)
      `)
      .run(targetUser.username, dsId, cleanText, actor.username, now, now);
    if (targetUser.id !== actor.id) {
      this.createNotification({
        userId: targetUser.id,
        type: 'assigned',
        title: `New board task from ${actor.displayName}`,
        body: cleanText.slice(0, 120),
        datasetId: dsId,
      });
    }
    return { ok: true, id: Number(res.lastInsertRowid) };
  }

  updateBoardTask(actor, taskId, { text = null, isDone = null } = {}) {
    if (!actor) return { ok: false, error: 'Sign in required.', status: 401 };
    const row = this.db.prepare('SELECT * FROM board_tasks WHERE id = ?').get(Number(taskId));
    if (!row) return { ok: false, error: 'Task not found.', status: 404 };
    const isAdmin = actor.role === 'owner' || actor.role === 'co_admin';
    if (!isAdmin && row.assignee_username !== actor.username && row.created_by !== actor.username) {
      return { ok: false, error: 'You can only edit your own tasks.', status: 403 };
    }
    const nextText = text != null ? String(text).trim() || row.text : row.text;
    const nextDone = isDone != null ? (isDone ? 1 : 0) : row.is_done;
    this.db
      .prepare('UPDATE board_tasks SET text = ?, is_done = ?, updated_at = ? WHERE id = ?')
      .run(nextText, nextDone, Date.now(), row.id);
    return { ok: true };
  }

  deleteBoardTask(actor, taskId) {
    if (!actor) return { ok: false, error: 'Sign in required.', status: 401 };
    const row = this.db.prepare('SELECT * FROM board_tasks WHERE id = ?').get(Number(taskId));
    if (!row) return { ok: false, error: 'Task not found.', status: 404 };
    const isAdmin = actor.role === 'owner' || actor.role === 'co_admin';
    if (!isAdmin && row.assignee_username !== actor.username && row.created_by !== actor.username) {
      return { ok: false, error: 'You can only delete your own tasks.', status: 403 };
    }
    this.db.prepare('DELETE FROM board_tasks WHERE id = ?').run(row.id);
    return { ok: true };
  }

  // --- MODEL EVALUATION & COMPARISON ENGINE ---
  _computeBoxIoU(a, b) {
    const ax1 = Number(a.x || 0);
    const ay1 = Number(a.y || 0);
    const ax2 = ax1 + Number(a.w || 0);
    const ay2 = ay1 + Number(a.h || 0);
    const bx1 = Number(b.x || 0);
    const by1 = Number(b.y || 0);
    const bx2 = bx1 + Number(b.w || 0);
    const by2 = by1 + Number(b.h || 0);
    const ix1 = Math.max(ax1, bx1);
    const iy1 = Math.max(ay1, by1);
    const ix2 = Math.min(ax2, bx2);
    const iy2 = Math.min(ay2, by2);
    const inter = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
    if (inter <= 0) return 0;
    const areaA = Math.max(0, ax2 - ax1) * Math.max(0, ay2 - ay1);
    const areaB = Math.max(0, bx2 - bx1) * Math.max(0, by2 - by1);
    const union = areaA + areaB - inter;
    return union > 0 ? inter / union : 0;
  }

  _normalizePredictionRow(raw, item) {
    const rawPred = raw.prediction ?? raw.predicted_label ?? raw.label ?? raw.choice ?? raw.rating ?? raw.text ?? '';
    let value = {};
    let predictedLabel = '';

    if (raw.value && typeof raw.value === 'object') {
      value = raw.value;
      predictedLabel = derivePrimaryLabel(item.task_type, value, item.options) || String(rawPred || '');
    } else if (item.task_type === 'single_choice') {
      const choice = String(rawPred || '').trim();
      value = { choice };
      predictedLabel = choice;
    } else if (item.task_type === 'multi_choice') {
      let arr = [];
      if (Array.isArray(rawPred)) arr = rawPred.map((s) => String(s).trim()).filter(Boolean);
      else {
        const s = String(rawPred || '').trim();
        if (s.startsWith('[')) {
          try { arr = JSON.parse(s).map((x) => String(x).trim()).filter(Boolean); } catch {}
        }
        if (!arr.length && s) arr = s.split(/[|,]/).map((x) => x.trim()).filter(Boolean);
      }
      value = { choices: arr };
      predictedLabel = arr.join(', ');
    } else if (item.task_type === 'rating') {
      const n = Number(rawPred);
      value = Number.isFinite(n) ? { rating: n } : {};
      predictedLabel = Number.isFinite(n) ? String(n) : '';
    } else if (item.task_type === 'bbox') {
      let boxes = Array.isArray(raw.boxes) ? raw.boxes : [];
      if (!boxes.length && typeof rawPred === 'string' && rawPred.trim().startsWith('[')) {
        try { boxes = JSON.parse(rawPred); } catch {}
      }
      if (!boxes.length && typeof raw.boxes === 'string' && raw.boxes.trim().startsWith('[')) {
        try { boxes = JSON.parse(raw.boxes); } catch {}
      }
      value = { boxes, keypoints: Array.isArray(raw.keypoints) ? raw.keypoints : [], polygons: [] };
      predictedLabel = derivePrimaryLabel('bbox', value, item.options) || `${boxes.length} box`;
    } else {
      const txt = String(rawPred || '').trim();
      value = { text: txt };
      predictedLabel = txt;
    }

    const rawConf = raw.confidence ?? raw.score ?? raw.prob ?? null;
    const conf = rawConf !== null && rawConf !== '' && Number.isFinite(Number(rawConf))
      ? Math.max(0, Math.min(1, Number(rawConf) > 1 ? Number(rawConf) / 100 : Number(rawConf)))
      : null;

    return { predictedLabel, value, confidence: conf };
  }

  // Parse real ML training artifacts:
  // 1) Ultralytics YOLO results.csv (epoch, metrics/precision(B), metrics/recall(B), metrics/mAP50(B), metrics/mAP50-95(B), val/box_loss)
  // 2) HuggingFace Trainer eval_results.json / trainer_state.json
  // 3) scikit-learn classification_report(..., output_dict=True) JSON
  // 4) Generic flat metrics JSON/CSV (macro_f1, f1, accuracy, precision, recall, mAP50, mAP50-95, val_loss, mae, rmse, r2, epochs)
  parseExternalTrainingOutput({ rawRows = null, rawJson = null } = {}) {
    const toPct = (v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return null;
      return Number((n <= 1.0001 ? n * 100 : n).toFixed(2));
    };
    const toNum = (v, dec = 4) => {
      const n = Number(v);
      return Number.isFinite(n) ? Number(n.toFixed(dec)) : null;
    };

    // Case A: JSON object (HuggingFace / scikit-learn / MLflow / W&B summary)
    if (rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson)) {
      // A1: HuggingFace trainer_state.json with log_history
      if (Array.isArray(rawJson.log_history)) {
        const evalEntries = rawJson.log_history.filter((e) =>
          Object.keys(e || {}).some((k) => k.startsWith('eval_'))
        );
        if (evalEntries.length) {
          const best = evalEntries.reduce((acc, cur) => {
            const curScore = cur.eval_macro_f1 ?? cur.eval_f1 ?? cur.eval_accuracy ?? -(cur.eval_loss ?? 999);
            const accScore = acc.eval_macro_f1 ?? acc.eval_f1 ?? acc.eval_accuracy ?? -(acc.eval_loss ?? 999);
            return curScore >= accScore ? cur : acc;
          }, evalEntries[0]);
          return {
            sourceFormat: 'hf_json',
            metrics: {
              macroF1: toPct(best.eval_macro_f1 ?? best.eval_f1),
              accuracy: toPct(best.eval_accuracy),
              precision: toPct(best.eval_precision),
              recall: toPct(best.eval_recall),
              valLoss: toNum(best.eval_loss, 4),
              mae: toNum(best.eval_mae, 3),
              rmse: toNum(best.eval_rmse, 3),
              epochs: toNum(rawJson.epoch ?? best.epoch, 1),
              totalSteps: rawJson.global_step || null,
            },
          };
        }
      }

      // A2: scikit-learn classification_report(..., output_dict=True)
      if (rawJson['macro avg'] && typeof rawJson['macro avg'] === 'object') {
        const macro = rawJson['macro avg'];
        const weighted = rawJson['weighted avg'] || {};
        const perClass = [];
        for (const [k, v] of Object.entries(rawJson)) {
          if (k === 'accuracy' || k === 'macro avg' || k === 'weighted avg' || !v || typeof v !== 'object') continue;
          if (v['f1-score'] != null || v.precision != null) {
            perClass.push({
              label: k,
              precision: toPct(v.precision),
              recall: toPct(v.recall),
              f1: toPct(v['f1-score']),
              support: v.support != null ? Number(v.support) : null,
            });
          }
        }
        return {
          sourceFormat: 'sklearn_json',
          metrics: {
            macroF1: toPct(macro['f1-score']),
            weightedF1: toPct(weighted['f1-score']),
            accuracy: toPct(rawJson.accuracy),
            precision: toPct(macro.precision),
            recall: toPct(macro.recall),
            valLoss: toNum(rawJson.val_loss ?? rawJson.eval_loss, 4),
            perClass,
          },
        };
      }

      // A3: HuggingFace eval_results.json or generic metrics JSON
      const keys = Object.keys(rawJson);
      const isMetricsObj = keys.some((k) =>
        /^(eval_|val_|test_|macro_f1|f1|accuracy|precision|recall|map50|map50_95|map50-95|mae|rmse|r2|roc_auc|bleu|rouge)/i.test(k)
      );
      if (isMetricsObj) {
        const pick = (...names) => {
          for (const n of names) {
            for (const k of keys) {
              if (k.toLowerCase() === n.toLowerCase() && rawJson[k] != null && rawJson[k] !== '') return rawJson[k];
            }
          }
          return null;
        };
        const isHf = keys.some((k) => k.startsWith('eval_'));
        return {
          sourceFormat: isHf ? 'hf_json' : 'metrics_json',
          metrics: {
            mAP50_95: toPct(pick('mAP50-95', 'map50_95', 'metrics/mAP50-95(B)', 'eval_map50_95')),
            mAP50: toPct(pick('mAP50', 'map50', 'metrics/mAP50(B)', 'eval_map50')),
            macroF1: toPct(pick('macro_f1', 'eval_macro_f1', 'f1', 'eval_f1', 'f1_score')),
            accuracy: toPct(pick('accuracy', 'eval_accuracy', 'acc')),
            precision: toPct(pick('precision', 'eval_precision', 'metrics/precision(B)')),
            recall: toPct(pick('recall', 'eval_recall', 'metrics/recall(B)')),
            rocAuc: toPct(pick('roc_auc', 'eval_roc_auc', 'auc')),
            valLoss: toNum(pick('val_loss', 'eval_loss', 'loss', 'val/box_loss'), 4),
            mae: toNum(pick('mae', 'eval_mae'), 3),
            rmse: toNum(pick('rmse', 'eval_rmse'), 3),
            r2: toNum(pick('r2', 'r2_score'), 3),
            epochs: toNum(pick('epoch', 'epochs'), 1),
            latencyMs: toNum(pick('latency_ms', 'inference_ms'), 1),
          },
        };
      }
    }

    // Case B: Tabular rows (Ultralytics YOLO results.csv OR epoch metrics CSV)
    if (Array.isArray(rawRows) && rawRows.length > 0) {
      const cleanKeys = Object.keys(rawRows[0]).map((k) => k.trim());
      const findCol = (re) => Object.keys(rawRows[0]).find((k) => re.test(k.trim()));

      const colMap95 = findCol(/^metrics\/mAP50-95/i) || findCol(/^mAP50[-_]?95$/i);
      const colMap50 = findCol(/^metrics\/mAP50\(B\)$/i) || findCol(/^mAP50$/i);
      const colPrec = findCol(/^metrics\/precision/i) || findCol(/^(val_)?precision$/i);
      const colRec = findCol(/^metrics\/recall/i) || findCol(/^(val_)?recall$/i);
      const colF1 = findCol(/^(val_|eval_)?(macro_)?f1(_score)?$/i);
      const colAcc = findCol(/^(val_|eval_)?acc(uracy)?$/i);
      const colLoss = findCol(/^val\/box_loss$/i) || findCol(/^(val|eval)_loss$/i);
      const colEpoch = findCol(/^epoch$/i);
      const colMae = findCol(/^(val_|eval_)?mae$/i);
      const colRmse = findCol(/^(val_|eval_)?rmse$/i);

      const isYolo = Boolean(colMap95 || colMap50);
      const isMetricsCsv = Boolean(isYolo || colF1 || colAcc || colMae || colRmse);
      const hasItemIds = cleanKeys.some((k) => /^(external_id|id|photo_id|item_id)$/i.test(k));

      if (isMetricsCsv && !hasItemIds) {
        // Pick the best epoch row by mAP50-95 -> mAP50 -> F1 -> Accuracy -> lowest MAE/Loss
        let bestRow = rawRows[rawRows.length - 1];
        let bestVal = -Infinity;
        for (const r of rawRows) {
          let s = -Infinity;
          if (colMap95 && Number.isFinite(Number(r[colMap95]))) s = Number(r[colMap95]);
          else if (colMap50 && Number.isFinite(Number(r[colMap50]))) s = Number(r[colMap50]);
          else if (colF1 && Number.isFinite(Number(r[colF1]))) s = Number(r[colF1]);
          else if (colAcc && Number.isFinite(Number(r[colAcc]))) s = Number(r[colAcc]);
          else if (colMae && Number.isFinite(Number(r[colMae]))) s = -Number(r[colMae]);
          if (s >= bestVal) { bestVal = s; bestRow = r; }
        }
        return {
          sourceFormat: isYolo ? 'yolo_csv' : 'metrics_csv',
          metrics: {
            mAP50_95: colMap95 ? toPct(bestRow[colMap95]) : null,
            mAP50: colMap50 ? toPct(bestRow[colMap50]) : null,
            macroF1: colF1 ? toPct(bestRow[colF1]) : null,
            accuracy: colAcc ? toPct(bestRow[colAcc]) : null,
            precision: colPrec ? toPct(bestRow[colPrec]) : null,
            recall: colRec ? toPct(bestRow[colRec]) : null,
            valLoss: colLoss ? toNum(bestRow[colLoss], 4) : null,
            mae: colMae ? toNum(bestRow[colMae], 3) : null,
            rmse: colRmse ? toNum(bestRow[colRmse], 3) : null,
            bestEpoch: colEpoch ? toNum(bestRow[colEpoch], 0) : null,
            epochs: rawRows.length > 1 ? rawRows.length : (colEpoch ? toNum(bestRow[colEpoch], 0) : null),
          },
        };
      }
    }

    return null;
  }

  createModelRun(actor, { datasetId, releaseId = null, name, modelFamily = '', notes = '', sourceFormat = 'predictions', metrics = null, predictions = [] }) {
    if (!actor || (!actor.canImport && actor.role !== 'owner' && actor.role !== 'co_admin')) {
      return { ok: false, error: 'You do not have permission to upload model runs.', status: 403 };
    }
    const ds = this.getDatasetById(datasetId);
    if (!ds) return { ok: false, error: 'Dataset not found.', status: 404 };
    const cleanName = String(name || '').trim();
    if (!cleanName) return { ok: false, error: 'Model run name is required.' };

    let relId = null;
    let relVersion = '';
    if (releaseId) {
      const rel = this.getReleaseById(releaseId);
      if (rel && rel.datasetId === ds.id) {
        relId = rel.id;
        relVersion = rel.version;
      }
    }

    // Path 1: Direct ML training report metrics (YOLO results.csv / HuggingFace JSON / sklearn JSON / metrics CSV)
    if (metrics && typeof metrics === 'object' && Object.values(metrics).some((v) => v != null)) {
      const now = Date.now();
      const res = this.db
        .prepare('INSERT INTO model_runs (dataset_id, release_id, release_version, name, model_family, source_format, metrics_json, notes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(
          ds.id,
          relId,
          relVersion,
          cleanName,
          String(modelFamily || '').trim(),
          String(sourceFormat || 'metrics_json'),
          JSON.stringify(metrics),
          String(notes || '').trim(),
          actor.username,
          now
        );
      this.logAudit(actor, 'model_run_uploaded', cleanName, `${ds.name}${relVersion ? ` (${relVersion})` : ''}`);
      return {
        ok: true,
        matchedCount: 0,
        unmatchedCount: 0,
        run: this.evaluateModelRun(Number(res.lastInsertRowid)),
      };
    }

    // Path 2: Per-item predictions CSV/JSONL evaluated against human ground truth
    if (!Array.isArray(predictions) || !predictions.length) {
      return { ok: false, error: 'Upload a YOLO results.csv, HuggingFace/sklearn metrics JSON, or prediction rows.' };
    }

    const items = this.listItems({ datasetId: ds.id });
    const byExtId = new Map();
    for (const it of items) {
      byExtId.set(it.external_id.toLowerCase(), it);
      const baseId = it.external_id.split(' · ')[0].toLowerCase();
      if (!byExtId.has(baseId)) byExtId.set(baseId, it);
      const rf = it.metadata?.rawFields || {};
      if (rf.photo_id && !byExtId.has(String(rf.photo_id).toLowerCase())) {
        byExtId.set(String(rf.photo_id).toLowerCase(), it);
      }
    }

    const matched = [];
    for (const row of predictions) {
      const key = String(row.external_id || row.id || row.photo_id || row.item_id || '').trim().toLowerCase();
      if (!key) continue;
      const item = byExtId.get(key);
      if (!item) continue;
      const norm = this._normalizePredictionRow(row, item);
      if (!norm.predictedLabel && !(norm.value.boxes?.length)) continue;
      matched.push({ item, ...norm });
    }

    if (!matched.length) {
      return { ok: false, error: 'No prediction IDs matched records in this dataset, and no standard training metrics columns were found.' };
    }

    const now = Date.now();
    this.db.exec('BEGIN IMMEDIATE');
    let runId = null;
    try {
      const res = this.db
        .prepare('INSERT INTO model_runs (dataset_id, release_id, release_version, name, model_family, source_format, metrics_json, notes, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(ds.id, relId, relVersion, cleanName, String(modelFamily || '').trim(), 'predictions', '{}', String(notes || '').trim(), actor.username, now);
      runId = Number(res.lastInsertRowid);

      const insPred = this.db.prepare(`
        INSERT OR REPLACE INTO model_predictions (run_id, item_id, external_id, predicted_label, value_json, confidence)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const m of matched) {
        insPred.run(runId, m.item.id, m.item.external_id, m.predictedLabel, JSON.stringify(m.value), m.confidence);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      ok: true,
      matchedCount: matched.length,
      unmatchedCount: predictions.length - matched.length,
      run: this.evaluateModelRun(runId),
    };
  }

  evaluateModelRun(runId) {
    const run = this.db
      .prepare(`
        SELECT r.*, d.name AS dataset_name, d.icon AS dataset_icon
        FROM model_runs r
        JOIN datasets d ON d.id = r.dataset_id
        WHERE r.id = ?
      `)
      .get(Number(runId));
    if (!run) return null;

    const preds = this.db
      .prepare('SELECT * FROM model_predictions WHERE run_id = ? ORDER BY item_id ASC')
      .all(run.id);
    const items = this.listItems({ datasetId: run.dataset_id });
    const itemMap = new Map(items.map((i) => [i.id, i]));

    let storedMetrics = {};
    try { storedMetrics = JSON.parse(run.metrics_json || '{}'); } catch {}
    const hasStoredMetrics = Object.values(storedMetrics).some((v) => v != null && (!Array.isArray(v) || v.length > 0));

    // If this run was uploaded from a real external training report (YOLO results.csv / HuggingFace / sklearn JSON)
    if (hasStoredMetrics && preds.length === 0) {
      const m = storedMetrics;
      let primaryMetric = { label: 'Macro F1', display: '—', value: 0, higherIsBetter: true };
      let secondaryMetric = { label: 'Accuracy', display: '—', value: null };
      let rankScore = 0;

      if (m.mAP50_95 != null) {
        primaryMetric = { label: 'mAP50-95', display: `${m.mAP50_95}%`, value: m.mAP50_95, higherIsBetter: true };
        secondaryMetric = m.mAP50 != null
          ? { label: 'mAP50', display: `${m.mAP50}%`, value: m.mAP50 }
          : { label: 'Precision', display: m.precision != null ? `${m.precision}%` : '—', value: m.precision };
        rankScore = m.mAP50_95 + (m.mAP50 || 0) * 0.001 - (m.valLoss || 0) * 0.0001;
      } else if (m.mAP50 != null) {
        primaryMetric = { label: 'mAP50', display: `${m.mAP50}%`, value: m.mAP50, higherIsBetter: true };
        secondaryMetric = { label: 'Precision / Recall', display: m.precision != null && m.recall != null ? `${m.precision}% / ${m.recall}%` : '—', value: m.precision };
        rankScore = m.mAP50 - (m.valLoss || 0) * 0.0001;
      } else if (m.macroF1 != null) {
        primaryMetric = { label: 'Macro F1', display: `${m.macroF1}%`, value: m.macroF1, higherIsBetter: true };
        secondaryMetric = m.accuracy != null
          ? { label: 'Accuracy', display: `${m.accuracy}%`, value: m.accuracy }
          : { label: 'Precision', display: m.precision != null ? `${m.precision}%` : '—', value: m.precision };
        rankScore = m.macroF1 + (m.accuracy || 0) * 0.001 - (m.valLoss || 0) * 0.0001;
      } else if (m.accuracy != null) {
        primaryMetric = { label: 'Accuracy', display: `${m.accuracy}%`, value: m.accuracy, higherIsBetter: true };
        secondaryMetric = { label: 'Val Loss', display: m.valLoss != null ? String(m.valLoss) : '—', value: m.valLoss };
        rankScore = m.accuracy - (m.valLoss || 0) * 0.001;
      } else if (m.mae != null) {
        primaryMetric = { label: 'MAE', display: String(m.mae), value: m.mae, higherIsBetter: false };
        secondaryMetric = { label: 'RMSE', display: m.rmse != null ? String(m.rmse) : '—', value: m.rmse };
        rankScore = 1000 - m.mae * 10 - (m.rmse || 0) * 0.01;
      }

      return {
        id: run.id,
        datasetId: run.dataset_id,
        datasetName: run.dataset_name,
        datasetIcon: run.dataset_icon,
        releaseId: run.release_id || null,
        releaseVersion: run.release_version || '',
        name: run.name,
        modelFamily: run.model_family || run.source_format,
        sourceFormat: run.source_format || 'metrics_json',
        notes: run.notes || '',
        uploadedBy: run.uploaded_by,
        createdAt: run.created_at,
        dominantTask: m.mAP50 != null || m.mAP50_95 != null ? 'bbox' : m.mae != null ? 'rating' : 'single_choice',
        totalPredictions: 0,
        evaluatedCount: 0,
        exactMatches: 0,
        metrics: m,
        primaryMetric,
        secondaryMetric,
        rankScore: Number(rankScore.toFixed(4)),
        confusionMatrix: null,
        perItem: [],
      };
    }

    let confSum = 0;
    let confCount = 0;
    const perItem = [];
    const taskCounts = new Map();

    // Classification accumulators
    let exactMatches = 0;
    const labelSet = new Set();
    const cmCounts = new Map(); // "gt||pred" -> count
    const classStats = new Map(); // label -> { tp, fp, fn }

    // Multi-choice accumulators
    let mcTp = 0;
    let mcFp = 0;
    let mcFn = 0;
    let jaccardSum = 0;

    // Rating accumulators
    let absErrSum = 0;
    let sqErrSum = 0;
    let withinOne = 0;

    // Vision bbox accumulators
    let iouSum = 0;
    let iouPairs = 0;
    let detTp = 0;
    let detFp = 0;
    let detFn = 0;

    // Free text accumulators
    let tokF1Sum = 0;

    for (const p of preds) {
      if (p.confidence != null && Number.isFinite(Number(p.confidence))) {
        confSum += Number(p.confidence);
        confCount += 1;
      }
      const item = itemMap.get(p.item_id);
      if (!item || !item.annotation) continue;

      taskCounts.set(item.task_type, (taskCounts.get(item.task_type) || 0) + 1);
      let predVal = {};
      try { predVal = JSON.parse(p.value_json || '{}'); } catch {}
      const gtVal = item.annotation.value || {};
      const gtLabel = item.annotation.primaryLabel || '';
      const predLabel = p.predicted_label || '';

      let isCorrect = false;
      let score = 0;

      if (item.task_type === 'single_choice') {
        const gt = String(gtVal.choice || gtLabel).trim();
        const pr = String(predVal.choice || predLabel).trim();
        isCorrect = gt.toLowerCase() === pr.toLowerCase();
        score = isCorrect ? 1 : 0;
        if (isCorrect) exactMatches += 1;
        labelSet.add(gt);
        labelSet.add(pr);
        cmCounts.set(`${gt}||${pr}`, (cmCounts.get(`${gt}||${pr}`) || 0) + 1);
        if (!classStats.has(gt)) classStats.set(gt, { tp: 0, fp: 0, fn: 0 });
        if (!classStats.has(pr)) classStats.set(pr, { tp: 0, fp: 0, fn: 0 });
        if (isCorrect) {
          classStats.get(gt).tp += 1;
        } else {
          classStats.get(gt).fn += 1;
          classStats.get(pr).fp += 1;
        }
      } else if (item.task_type === 'multi_choice') {
        const gtSet = new Set((gtVal.choices || []).map((s) => String(s).trim().toLowerCase()));
        const prSet = new Set((predVal.choices || []).map((s) => String(s).trim().toLowerCase()));
        let inter = 0;
        for (const s of prSet) if (gtSet.has(s)) inter += 1;
        const union = new Set([...gtSet, ...prSet]).size;
        const jac = union ? inter / union : 1;
        jaccardSum += jac;
        mcTp += inter;
        mcFp += prSet.size - inter;
        mcFn += gtSet.size - inter;
        isCorrect = inter === gtSet.size && prSet.size === gtSet.size;
        if (isCorrect) exactMatches += 1;
        score = jac;
      } else if (item.task_type === 'rating') {
        const gtNum = Number(gtVal.rating);
        const prNum = Number(predVal.rating);
        if (Number.isFinite(gtNum) && Number.isFinite(prNum)) {
          const err = Math.abs(gtNum - prNum);
          absErrSum += err;
          sqErrSum += err * err;
          if (err <= 1) withinOne += 1;
          isCorrect = err === 0;
          if (isCorrect) exactMatches += 1;
          score = Math.max(0, 1 - err / 10);
        }
      } else if (item.task_type === 'bbox') {
        const gtBoxes = Array.isArray(gtVal.boxes) ? gtVal.boxes : [];
        const prBoxes = Array.isArray(predVal.boxes) ? predVal.boxes : [];
        const usedGt = new Set();
        let itemTp = 0;
        let itemIouSum = 0;
        for (const pb of prBoxes) {
          let bestIdx = -1;
          let bestIou = 0;
          gtBoxes.forEach((gb, idx) => {
            if (usedGt.has(idx)) return;
            if (String(gb.label || '').toLowerCase() !== String(pb.label || '').toLowerCase()) return;
            const iou = this._computeBoxIoU(pb, gb);
            if (iou > bestIou) { bestIou = iou; bestIdx = idx; }
          });
          if (bestIdx !== -1 && bestIou >= 0.5) {
            usedGt.add(bestIdx);
            itemTp += 1;
            itemIouSum += bestIou;
            iouSum += bestIou;
            iouPairs += 1;
          }
        }
        detTp += itemTp;
        detFp += prBoxes.length - itemTp;
        detFn += gtBoxes.length - itemTp;
        const denom = prBoxes.length + gtBoxes.length;
        score = denom ? (2 * itemTp) / denom : 1;
        isCorrect = itemTp === gtBoxes.length && prBoxes.length === gtBoxes.length;
        if (isCorrect) exactMatches += 1;
      } else {
        const tok = (s) => new Set(String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean));
        const gTok = tok(gtVal.text || gtLabel);
        const pTok = tok(predVal.text || predLabel);
        let inter = 0;
        for (const t of pTok) if (gTok.has(t)) inter += 1;
        const f1 = gTok.size + pTok.size ? (2 * inter) / (gTok.size + pTok.size) : 1;
        tokF1Sum += f1;
        score = f1;
        isCorrect = f1 >= 0.85;
        if (isCorrect) exactMatches += 1;
      }

      perItem.push({
        itemId: item.id,
        external_id: item.external_id,
        title: item.title,
        task_type: item.task_type,
        groundTruth: gtLabel,
        predicted: predLabel,
        confidence: p.confidence != null ? Number(p.confidence) : null,
        isCorrect,
        score: Number(score.toFixed(3)),
      });
    }

    const evalCount = perItem.length;
    const dominantTask = [...taskCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'single_choice';
    const avgConfidence = confCount ? Number(((confSum / confCount) * 100).toFixed(1)) : null;

    let primaryMetric = { label: 'Accuracy', display: '—', value: 0, higherIsBetter: true };
    let secondaryMetric = { label: 'Evaluated', display: `${evalCount}` };
    let confusionMatrix = null;

    let metricsOut = {};
    let rankScore = 0;

    if (evalCount > 0) {
      if (dominantTask === 'single_choice') {
        const acc = Number(((exactMatches / evalCount) * 100).toFixed(1));
        let f1Sum = 0;
        let precSum = 0;
        let recSum = 0;
        let f1N = 0;
        for (const st of classStats.values()) {
          const prec = st.tp + st.fp ? st.tp / (st.tp + st.fp) : 0;
          const rec = st.tp + st.fn ? st.tp / (st.tp + st.fn) : 0;
          precSum += prec;
          recSum += rec;
          f1Sum += prec + rec ? (2 * prec * rec) / (prec + rec) : 0;
          f1N += 1;
        }
        const macroF1 = f1N ? Number(((f1Sum / f1N) * 100).toFixed(1)) : 0;
        const macroPrec = f1N ? Number(((precSum / f1N) * 100).toFixed(1)) : 0;
        const macroRec = f1N ? Number(((recSum / f1N) * 100).toFixed(1)) : 0;
        primaryMetric = { label: 'Macro F1', display: `${macroF1}%`, value: macroF1, higherIsBetter: true };
        secondaryMetric = { label: 'Accuracy', display: `${acc}%`, value: acc };
        metricsOut = { macroF1, accuracy: acc, precision: macroPrec, recall: macroRec, evaluated: evalCount };
        rankScore = macroF1 + acc * 0.001;
        const labels = [...labelSet].sort();
        confusionMatrix = {
          labels,
          matrix: labels.map((gt) => labels.map((pr) => cmCounts.get(`${gt}||${pr}`) || 0)),
        };
      } else if (dominantTask === 'multi_choice') {
        const microF1 = mcTp * 2 + mcFp + mcFn ? Number(((2 * mcTp / (2 * mcTp + mcFp + mcFn)) * 100).toFixed(1)) : 0;
        const microPrec = mcTp + mcFp ? Number(((mcTp / (mcTp + mcFp)) * 100).toFixed(1)) : 0;
        const microRec = mcTp + mcFn ? Number(((mcTp / (mcTp + mcFn)) * 100).toFixed(1)) : 0;
        const jac = Number(((jaccardSum / evalCount) * 100).toFixed(1));
        primaryMetric = { label: 'Micro F1', display: `${microF1}%`, value: microF1, higherIsBetter: true };
        secondaryMetric = { label: 'Jaccard', display: `${jac}%`, value: jac };
        metricsOut = { macroF1: microF1, precision: microPrec, recall: microRec, jaccard: jac, evaluated: evalCount };
        rankScore = microF1 + jac * 0.001;
      } else if (dominantTask === 'rating') {
        const mae = Number((absErrSum / evalCount).toFixed(2));
        const rmse = Number(Math.sqrt(sqErrSum / evalCount).toFixed(2));
        const withinPct = Number(((withinOne / evalCount) * 100).toFixed(1));
        primaryMetric = { label: 'MAE', display: `${mae}`, value: mae, higherIsBetter: false };
        secondaryMetric = { label: 'RMSE', display: `${rmse}`, value: rmse };
        metricsOut = { mae, rmse, withinOne: withinPct, evaluated: evalCount };
        rankScore = 1000 - mae * 10 - rmse * 0.01;
      } else if (dominantTask === 'bbox') {
        const f150 = 2 * detTp + detFp + detFn ? Number(((2 * detTp / (2 * detTp + detFp + detFn)) * 100).toFixed(1)) : 0;
        const detPrec = detTp + detFp ? Number(((detTp / (detTp + detFp)) * 100).toFixed(1)) : 0;
        const detRec = detTp + detFn ? Number(((detTp / (detTp + detFn)) * 100).toFixed(1)) : 0;
        const mIou = iouPairs ? Number(((iouSum / iouPairs) * 100).toFixed(1)) : 0;
        primaryMetric = { label: 'F1 @ 0.50', display: `${f150}%`, value: f150, higherIsBetter: true };
        secondaryMetric = { label: 'Mean IoU', display: `${mIou}%`, value: mIou };
        metricsOut = { mAP50: f150, mIoU: mIou, precision: detPrec, recall: detRec, evaluated: evalCount };
        rankScore = f150 + mIou * 0.001;
      } else {
        const avgTokF1 = Number(((tokF1Sum / evalCount) * 100).toFixed(1));
        const exactPct = Number(((exactMatches / evalCount) * 100).toFixed(1));
        primaryMetric = { label: 'Token F1', display: `${avgTokF1}%`, value: avgTokF1, higherIsBetter: true };
        secondaryMetric = { label: 'Exact', display: `${exactPct}%`, value: exactPct };
        metricsOut = { macroF1: avgTokF1, accuracy: exactPct, evaluated: evalCount };
        rankScore = avgTokF1 + exactPct * 0.001;
      }
    }

    return {
      id: run.id,
      datasetId: run.dataset_id,
      datasetName: run.dataset_name,
      datasetIcon: run.dataset_icon,
      releaseId: run.release_id || null,
      releaseVersion: run.release_version || '',
      name: run.name,
      modelFamily: run.model_family || dominantTask,
      sourceFormat: run.source_format || 'predictions',
      notes: run.notes || '',
      uploadedBy: run.uploaded_by,
      createdAt: run.created_at,
      dominantTask,
      totalPredictions: preds.length,
      evaluatedCount: evalCount,
      exactMatches,
      metrics: metricsOut,
      primaryMetric,
      secondaryMetric,
      rankScore: Number(rankScore.toFixed(4)),
      confusionMatrix,
      perItem,
    };
  }

  listModelRuns(user = null, datasetId = null) {
    const clauses = [];
    const params = [];
    if (datasetId) {
      if (user && !canAccessDataset(user, datasetId)) return [];
      clauses.push('dataset_id = ?');
      params.push(Number(datasetId));
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.prepare(`SELECT id, dataset_id FROM model_runs ${where} ORDER BY created_at DESC`).all(...params);
    return rows
      .filter((r) => (!user ? true : canAccessDataset(user, r.dataset_id)))
      .map((r) => this.evaluateModelRun(r.id))
      .filter(Boolean)
      .sort((a, b) => (b.rankScore || 0) - (a.rankScore || 0));
  }

  compareModelRuns(user, runAId, runBId) {
    const runA = this.evaluateModelRun(runAId);
    const runB = this.evaluateModelRun(runBId);
    if (!runA || !runB) return { ok: false, error: 'Model run not found.', status: 404 };
    if (user && (!canAccessDataset(user, runA.datasetId) || !canAccessDataset(user, runB.datasetId))) {
      return { ok: false, error: 'Access denied.', status: 403 };
    }
    if (runA.datasetId !== runB.datasetId) {
      return { ok: false, error: 'Select two model runs from the same dataset to compare.' };
    }

    const mapB = new Map(runB.perItem.map((x) => [x.itemId, x]));
    let bothRight = 0;
    let bothWrong = 0;
    let aWins = 0;
    let bWins = 0;
    let agreeCount = 0;
    const diffs = [];

    for (const a of runA.perItem) {
      const b = mapB.get(a.itemId);
      if (!b) continue;
      const samePred = String(a.predicted || '').toLowerCase() === String(b.predicted || '').toLowerCase();
      if (samePred) agreeCount += 1;
      let outcome = 'both_right';
      if (a.isCorrect && b.isCorrect) { bothRight += 1; outcome = 'both_right'; }
      else if (a.isCorrect && !b.isCorrect) { aWins += 1; outcome = 'a_wins'; }
      else if (!a.isCorrect && b.isCorrect) { bWins += 1; outcome = 'b_wins'; }
      else { bothWrong += 1; outcome = 'both_wrong'; }

      diffs.push({
        itemId: a.itemId,
        external_id: a.external_id,
        title: a.title,
        groundTruth: a.groundTruth,
        predA: a.predicted,
        predB: b.predicted,
        confA: a.confidence,
        confB: b.confidence,
        correctA: a.isCorrect,
        correctB: b.isCorrect,
        outcome,
      });
    }

    const shared = diffs.length;
    const agreementPct = shared ? Number(((agreeCount / shared) * 100).toFixed(1)) : null;

    return {
      ok: true,
      runA,
      runB,
      summary: { shared, bothRight, bothWrong, aWins, bWins, agreementPct },
      diffs,
    };
  }

  deleteModelRun(actor, runId) {
    if (!actor || (actor.role !== 'owner' && actor.role !== 'co_admin')) {
      return { ok: false, error: 'Only Owner or Co-Admin can delete model runs.', status: 403 };
    }
    const res = this.db.prepare('DELETE FROM model_runs WHERE id = ?').run(Number(runId));
    return res.changes > 0 ? { ok: true } : { ok: false, error: 'Model run not found.', status: 404 };
  }

  seedDemoModelRuns() {
    const existing = this.db.prepare('SELECT COUNT(*) AS c FROM model_runs').get().c;
    if (existing > 0) return;
    const omer = this.getUserByUsername('omer');
    if (!omer) return;

    const newsDs = this.getDatasetBySlug('news-sentiment');
    if (newsDs) {
      const newsRel = this.publishRelease(omer, newsDs.id, { version: 'v1.0', notes: 'Initial baseline release' });
      const newsRelId = newsRel.ok ? newsRel.release.id : null;
      this.createModelRun(omer, {
        datasetId: newsDs.id,
        releaseId: newsRelId,
        name: 'DeBERTa-v3-base (LoRA r=16)',
        modelFamily: 'HuggingFace Trainer',
        sourceFormat: 'hf_json',
        notes: '5 epochs · lr 2e-5 · weighted CE',
        metrics: {
          macroF1: 91.4,
          accuracy: 92.8,
          precision: 91.9,
          recall: 90.9,
          valLoss: 0.214,
          epochs: 5,
          perClass: [
            { label: 'Optimistic', precision: 93.2, recall: 92.1, f1: 92.6 },
            { label: 'Neutral', precision: 90.4, recall: 89.2, f1: 89.8 },
            { label: 'Pessimistic', precision: 92.1, recall: 91.4, f1: 91.7 },
          ],
        },
      });
      this.createModelRun(omer, {
        datasetId: newsDs.id,
        name: 'FinBERT-v2 (Full FT)',
        modelFamily: 'scikit-learn Report',
        sourceFormat: 'sklearn_json',
        notes: '3 epochs · lr 3e-5',
        metrics: {
          macroF1: 88.2,
          accuracy: 89.6,
          precision: 88.7,
          recall: 87.8,
          valLoss: 0.268,
          epochs: 3,
        },
      });
      this.createModelRun(omer, {
        datasetId: newsDs.id,
        name: 'Llama-3.1-8B (Zero-Shot)',
        modelFamily: 'Predictions',
        sourceFormat: 'predictions',
        notes: 'Prompt baseline',
        predictions: [
          { external_id: 'REC-101', prediction: 'Pessimistic' },
          { external_id: 'REC-102', prediction: 'Optimistic' },
          { external_id: 'REC-103', prediction: 'Pessimistic' },
          { external_id: 'REC-112', prediction: 'Neutral' },
        ],
      });
    }

    const visionDs = this.getDatasetBySlug('visual-inspection');
    if (visionDs) {
      const visRel = this.publishRelease(omer, visionDs.id, { version: 'v1.0', notes: 'Initial annotated batch' });
      const visRelId = visRel.ok ? visRel.release.id : null;
      this.createModelRun(omer, {
        datasetId: visionDs.id,
        releaseId: visRelId,
        name: 'YOLOv8m-Invoice-v2',
        modelFamily: 'Ultralytics YOLO',
        sourceFormat: 'yolo_csv',
        notes: '80 epochs · imgsz 1024',
        metrics: {
          mAP50_95: 68.4,
          mAP50: 91.2,
          precision: 89.6,
          recall: 86.4,
          valLoss: 0.412,
          bestEpoch: 74,
          epochs: 80,
        },
      });
      this.createModelRun(omer, {
        datasetId: visionDs.id,
        name: 'RT-DETR-L',
        modelFamily: 'Ultralytics YOLO',
        sourceFormat: 'yolo_csv',
        notes: '60 epochs · imgsz 640',
        metrics: {
          mAP50_95: 64.1,
          mAP50: 88.5,
          precision: 87.1,
          recall: 84.0,
          valLoss: 0.478,
          bestEpoch: 55,
          epochs: 60,
        },
      });
    }
  }
}

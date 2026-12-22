import zlib from 'node:zlib';
import { detectTaskType, VALID_TASK_TYPES } from './db.js';

const PENDING_STATUS_WORDS = new Set([
  'needs_review',
  'need_review',
  'pending',
  'unreviewed',
  'todo',
  'to_do',
  'open',
  'draft',
  'in_progress',
  'queued',
  'unlabeled',
  'ai_draft',
]);

const DONE_STATUS_WORDS = new Set([
  'labeled',
  'approved',
  'done',
  'completed',
  'verified',
  'reviewed',
  'accepted',
  'final',
]);

/**
 * RFC-4180 compliant CSV parser supporting quoted fields, embedded commas,
 * escaped quotes (""), and CRLF/LF newlines. Auto-detects comma, semicolon, or tab delimiter.
 */
export function parseCsvText(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/)[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  let delim = ',';
  if (tabCount > commaCount && tabCount >= semiCount) delim = '\t';
  else if (semiCount > commaCount) delim = ';';

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonEmpty = rows.filter((r) => r.some((cell) => String(cell || '').trim() !== ''));
  if (nonEmpty.length < 2) return [];

  const headers = nonEmpty[0].map((h, idx) => String(h || '').trim() || `col_${idx + 1}`);
  return nonEmpty.slice(1).map((vals) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] != null ? String(vals[idx]).trim() : '';
    });
    return obj;
  });
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function colRefToIndex(ref) {
  const letters = (String(ref || '').match(/^[A-Z]+/i) || [''])[0].toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function extractZipEntries(buf) {
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid .xlsx archive (ZIP central directory not found).');
  }

  const cdEntries = buf.readUInt16LE(eocdOffset + 10);
  let offset = buf.readUInt32LE(eocdOffset + 16);
  const files = new Map();

  for (let i = 0; i < cdEntries; i++) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buf.readUInt16LE(offset + 10);
    const compSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localHeaderOffset = buf.readUInt32LE(offset + 42);
    const name = buf.toString('utf8', offset + 46, offset + 46 + nameLen);
    offset += 46 + nameLen + extraLen + commentLen;

    if (name === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/i.test(name)) {
      const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const compressed = buf.subarray(dataStart, dataStart + compSize);
      const content =
        method === 0
          ? compressed.toString('utf8')
          : method === 8
            ? zlib.inflateRawSync(compressed).toString('utf8')
            : '';
      files.set(name, content);
    }
  }
  return files;
}

export function parseXlsxBuffer(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const files = extractZipEntries(buf);

  const sharedStrings = [];
  const ssXml = files.get('xl/sharedStrings.xml');
  if (ssXml) {
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = siRegex.exec(ssXml)) !== null) {
      const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let combined = '';
      let tm;
      while ((tm = tRegex.exec(m[1])) !== null) {
        combined += decodeXmlEntities(tm[1]);
      }
      sharedStrings.push(combined);
    }
  }

  const sheetKey = files.has('xl/worksheets/sheet1.xml')
    ? 'xl/worksheets/sheet1.xml'
    : [...files.keys()].find((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k));
  if (!sheetKey) throw new Error('No worksheet found inside .xlsx file.');

  const sheetXml = files.get(sheetKey);
  const rows = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRegex.exec(sheetXml)) !== null) {
    const rowArr = [];
    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm;
    let fallbackIdx = 0;
    while ((cm = cellRegex.exec(rm[1])) !== null) {
      const attrs = cm[1] || '';
      const inner = cm[2] || '';
      const refMatch = attrs.match(/\br="([^"]+)"/);
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const colIdx = refMatch ? colRefToIndex(refMatch[1]) : fallbackIdx;
      fallbackIdx = colIdx + 1;
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        const tm = inner.match(/<t\b[^>]*>([\s\S]*?)<\/t>/);
        value = tm ? decodeXmlEntities(tm[1]) : '';
      } else {
        const vm = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        const rawVal = vm ? decodeXmlEntities(vm[1]) : '';
        if (cellType === 's') {
          const idx = Number(rawVal);
          value = Number.isInteger(idx) && sharedStrings[idx] != null ? sharedStrings[idx] : '';
        } else {
          value = rawVal;
        }
      }
      rowArr[colIdx] = String(value).trim();
    }
    if (rowArr.some((v) => v && v.length > 0)) rows.push(rowArr);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h, idx) => String(h || '').trim() || `col_${idx + 1}`);
  return rows.slice(1).map((vals) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] != null ? String(vals[idx]).trim() : '';
    });
    return obj;
  });
}

function parseOptionsString(raw, taskType) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  const str = String(raw).trim();
  if (!str) return null;

  if (str.startsWith('[') || str.startsWith('{')) {
    try {
      return JSON.parse(str);
    } catch {
      // fall through
    }
  }

  const rangeMatch = str.match(/^(\d+)\s*[-:]\s*(\d+)$/);
  if (rangeMatch) {
    return { min: Number(rangeMatch[1]), max: Number(rangeMatch[2]), minLabel: `${rangeMatch[1]} · Low`, maxLabel: `${rangeMatch[2]} · High` };
  }

  const parts = str
    .split(/[|,]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return null;

  const bboxColors = ['#2563eb', '#0d9488', '#d97706', '#dc2626', '#7c3aed', '#0284c7'];
  const tones = ['mint', 'stone', 'rose'];

  return parts.map((label, idx) => {
    if (taskType === 'bbox') return { id: label, label, color: bboxColors[idx % bboxColors.length] };
    if (taskType === 'single_choice') return { id: label, label, tone: tones[idx % tones.length] };
    return { id: label, label };
  });
}

function findColumn(keys, candidates, exclude = new Set()) {
  const lowerMap = new Map(keys.map((k) => [k.toLowerCase().trim(), k]));
  for (const cand of candidates) {
    const hit = lowerMap.get(cand.toLowerCase());
    if (hit && !exclude.has(hit)) return hit;
  }
  return '';
}

function looksLikeImageUrl(val) {
  const s = String(val || '').trim();
  if (!s) return false;
  return /^(https?:\/\/|\/|data:image\/)/i.test(s) || /\.(png|jpe?g|webp|svg|gif)(\?.*)?$/i.test(s);
}

/**
 * Parses coordinate JSON strings such as:
 *   {"type":"rectangle","bbox":[33.0,6.0,29.0,8.0]}
 *   [0.1, 0.2, 0.3, 0.4]
 * Automatically normalizes 0-100 percentage coordinates to 0-1.
 */
export function parseCoordsField(raw) {
  if (!raw) return null;
  const str = typeof raw === 'string' ? raw.trim() : '';
  if (typeof raw === 'string' && (!str || str.toLowerCase() === 'null' || str.toLowerCase() === 'none')) {
    return null;
  }
  let parsed = raw;
  if (typeof raw === 'string') {
    if (!str.startsWith('{') && !str.startsWith('[')) return null;
    try {
      parsed = JSON.parse(str);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const normalizeRect = (arr) => {
    if (!Array.isArray(arr) || arr.length < 4) return null;
    const nums = arr.slice(0, 4).map(Number);
    if (nums.some((n) => !Number.isFinite(n))) return null;
    const isPercent = nums.some((n) => n > 1);
    const scale = isPercent ? 100 : 1;
    return {
      x: Number((nums[0] / scale).toFixed(4)),
      y: Number((nums[1] / scale).toFixed(4)),
      w: Number((nums[2] / scale).toFixed(4)),
      h: Number((nums[3] / scale).toFixed(4)),
      rawPercent: isPercent ? nums : nums.map((n) => Number((n * 100).toFixed(1))),
    };
  };

  if (Array.isArray(parsed.bbox)) {
    const rect = normalizeRect(parsed.bbox);
    if (rect) return { type: parsed.type || 'rectangle', ...rect };
  }
  if (Array.isArray(parsed) && parsed.length === 4 && typeof parsed[0] === 'number') {
    const rect = normalizeRect(parsed);
    if (rect) return { type: 'rectangle', ...rect };
  }
  return parsed;
}

function looksLikeDate(val) {
  const s = String(val || '').trim();
  if (!s) return false;
  return /^\d{1,4}[/-]\d{1,2}[/-]\d{1,4}/.test(s) || /^\d{4}-\d{2}-\d{2}T/.test(s);
}

/**
 * Profiles every column statistically across a sample of rows so we detect
 * label columns, rating scales, image URLs, and clean display columns by DATA VALUES,
 * not just hardcoded header names.
 */
function flattenRowObject(obj) {
  if (!obj || typeof obj !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) {
      out[k] = '';
    } else if (Array.isArray(v)) {
      if (v.length && typeof v[0] === 'string') {
        out[k] = JSON.stringify(v);
      }
    } else if (typeof v === 'object') {
      // Flatten shallow nested objects like rating: { rate: 3.9, count: 120 } so we never see [object Object]
      for (const [subK, subV] of Object.entries(v)) {
        if (subV !== null && subV !== undefined && typeof subV !== 'object') {
          out[`${k}.${subK}`] = String(subV);
        }
      }
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function profileColumns(rawRows, sampleSize = 1000) {
  if (!Array.isArray(rawRows) || !rawRows.length) return [];
  const sample = rawRows.slice(0, sampleSize).map(flattenRowObject);
  const keySet = new Set();
  sample.slice(0, 40).forEach((r) => {
    if (r && typeof r === 'object') Object.keys(r).forEach((k) => keySet.add(k));
  });
  const keys = [...keySet];
  const lowerKeys = new Set(keys.map((k) => k.toLowerCase()));

  return keys.map((key) => {
    const lk = key.toLowerCase().trim();
    const vals = [];
    for (const r of sample) {
      const v = r?.[key];
      if (v === null || v === undefined) continue;
      const s = String(v).trim();
      if (!s || s.toLowerCase() === 'null' || s.toLowerCase() === 'nan' || s.toLowerCase() === 'none') continue;
      vals.push(s);
    }

    const nonEmptyCount = vals.length;
    const nonEmptyRatio = sample.length ? nonEmptyCount / sample.length : 0;
    const uniqueSet = new Set(vals);
    const uniqueCount = uniqueSet.size;
    const avgLen = nonEmptyCount ? vals.reduce((a, b) => a + b.length, 0) / nonEmptyCount : 0;
    const uniqueRatio = nonEmptyCount ? uniqueCount / nonEmptyCount : 0;

    let numericCount = 0;
    let intCount = 0;
    let minNum = Infinity;
    let maxNum = -Infinity;
    let dateCount = 0;
    let imageCount = 0;
    let jsonArrayCount = 0;

    for (const s of vals) {
      if (looksLikeImageUrl(s)) imageCount += 1;
      if (looksLikeDate(s)) dateCount += 1;
      if (s.startsWith('[') && s.endsWith(']')) jsonArrayCount += 1;
      const n = Number(s);
      if (s !== '' && Number.isFinite(n)) {
        numericCount += 1;
        if (Number.isInteger(n)) intCount += 1;
        if (n < minNum) minNum = n;
        if (n > maxNum) maxNum = n;
      }
    }

    const isNumeric = nonEmptyCount > 0 && numericCount / nonEmptyCount >= 0.92;
    const isInteger = isNumeric && intCount / numericCount >= 0.95;
    const isNonLabelDemographic = /^(pclass|sibsp|parch|age|fare|price|cost|qty|quantity|count|year|month|day|zip|phone|sex|gender|embarked|cabin|ticket)$/.test(lk) || /\.(count|id|total|reviews)$/.test(lk);
    const isRatingRange = isInteger && minNum >= 0 && maxNum <= 10 && uniqueCount >= 3 && maxNum > 1 && !isNonLabelDemographic;
    const isFloatRating = isNumeric && !isInteger && minNum >= 0 && maxNum <= 10 && /(rate|rating|score|stars)/.test(lk) && !isNonLabelDemographic;
    const isDate = nonEmptyCount > 0 && dateCount / nonEmptyCount >= 0.7;
    const isImage = nonEmptyCount > 0 && (imageCount / nonEmptyCount >= 0.5 || /^(image|image_url|thumbnail|img|photo_url|picture)$/.test(lk));
    const isJsonArray = nonEmptyCount > 0 && jsonArrayCount / nonEmptyCount >= 0.4;
    const isSystemMeta =
      lk.startsWith('_') ||
      lk.endsWith(':confidence') ||
      lk.endsWith('_confidence') ||
      lk.endsWith('_gold') ||
      lk === 'gold' ||
      lk.endsWith('_at') ||
      lk === 'status' ||
      lk === 'review_status';
    const hasConfidenceTwin =
      lowerKeys.has(`${lk}:confidence`) ||
      lowerKeys.has(`${lk}_confidence`) ||
      lowerKeys.has(`${lk}_gold`);

    const isExplicitLabelName = /^(label|labels|annotation|ground_truth|target)$/.test(lk);
    const isSemanticLabelName = /^(sentiment|polarity|tone|relevance|positivity|class|category|topic|intent|emotion|verdict|outcome|survived|rating|score|spam|toxic|quality|helpfulness|accuracy|is_)/.test(lk) || /\.(rate|score)$/.test(lk);

    // Score how likely this column is an annotation/label column
    let labelScore = 0;
    if (isSystemMeta || isDate || isImage || isNonLabelDemographic) {
      labelScore = -100;
    } else if (/(^|_)(id|url|link|date|time|name|title|headline|text|body|article|description|excerpt|reviewer|annotator|labeler|model|method|source|author|feature|attribute|coords|bbox|image|images|thumbnail|photo)$/.test(lk)) {
      labelScore = -80;
    } else if (nonEmptyRatio < 0.05) {
      labelScore = isExplicitLabelName || isSemanticLabelName ? 70 : -100;
    } else {
      if (isExplicitLabelName) labelScore += 130;
      else if (isSemanticLabelName) labelScore += 95;
      if (hasConfidenceTwin) labelScore += 85;
      if (isJsonArray) labelScore += 65;
      else if (isRatingRange || isFloatRating) labelScore += 60;
      else if (uniqueCount >= 2 && uniqueCount <= 12 && avgLen <= 26 && uniqueRatio < 0.5) {
        labelScore += 45;
      }
      if (!isExplicitLabelName && (avgLen > 35 || uniqueRatio > 0.75)) labelScore -= 90;
      labelScore += Math.round(nonEmptyRatio * 20);
    }

    let kind = 'text';
    let suggestedWidget = 'free_text';
    let summary = `${uniqueCount} unique`;
    if (isImage) {
      kind = 'image';
      suggestedWidget = 'bbox';
      summary = 'image URLs';
    } else if (isDate) {
      kind = 'date';
      summary = 'dates';
    } else if (isJsonArray) {
      kind = 'multi_choice';
      suggestedWidget = 'multi_choice';
      summary = 'tag arrays';
    } else if ((isRatingRange || isFloatRating) && !isSystemMeta && !/_id$|^id$/i.test(lk)) {
      kind = 'rating';
      suggestedWidget = 'rating';
      summary = `rating ${Math.floor(minNum)}–${Math.ceil(maxNum)}`;
    } else if (uniqueCount >= 2 && uniqueCount <= 12 && avgLen <= 26 && !isSystemMeta) {
      kind = 'categorical';
      suggestedWidget = 'single_choice';
      summary = `${uniqueCount} values: ${[...uniqueSet].slice(0, 3).join(', ')}`;
    } else if (nonEmptyRatio === 0 && /rating|score|positivity/i.test(lk)) {
      kind = 'rating';
      suggestedWidget = 'rating';
      summary = 'empty rating 0–10';
    } else if (avgLen > 80) {
      kind = 'long_text';
      summary = 'long text';
    } else if (isSystemMeta) {
      kind = 'meta';
      summary = 'metadata';
    }

    return {
      key,
      kind,
      suggestedWidget,
      summary,
      nonEmptyRatio,
      uniqueCount,
      avgLen: Math.round(avgLen),
      isNumeric,
      isInteger,
      isRatingRange,
      minNum: Number.isFinite(minNum) ? minNum : null,
      maxNum: Number.isFinite(maxNum) ? maxNum : null,
      isDate,
      isImage,
      isJsonArray,
      isSystemMeta,
      hasConfidenceTwin,
      labelScore,
      sampleValues: [...uniqueSet].slice(0, 12),
    };
  });
}

function buildFieldSchemaFromProfile(profile, rawRows) {
  const tones = ['mint', 'stone', 'rose'];
  const key = profile.key;
  if (profile.suggestedWidget === 'rating') {
    const min = profile.minNum != null && profile.minNum === 0 ? 0 : 1;
    const max = profile.maxNum != null ? (profile.maxNum <= 5 ? 5 : Math.max(profile.maxNum, 9) <= 9 ? 9 : 10) : 10;
    return {
      key,
      label: key,
      type: 'rating',
      options: { min, max, minLabel: `${min} · Low`, maxLabel: `${max} · High` },
    };
  }
  if (profile.suggestedWidget === 'multi_choice') {
    const tokens = new Set();
    rawRows.slice(0, 500).forEach((r) => {
      const arr = tryParseJsonArray(r?.[key]);
      if (arr) arr.forEach((t) => tokens.add(t));
    });
    return {
      key,
      label: key,
      type: 'multi_choice',
      options: [...tokens].slice(0, 16).map((id) => ({ id, label: id })),
    };
  }
  if (profile.suggestedWidget === 'single_choice' && profile.sampleValues.length >= 2) {
    return {
      key,
      label: key,
      type: 'single_choice',
      options: profile.sampleValues.map((id, i) => ({ id, label: id, tone: tones[i % tones.length] })),
    };
  }
  return {
    key,
    label: key,
    type: 'free_text',
    options: { placeholder: `Enter ${key}...` },
  };
}

/**
 * Infers semantic column roles (ID, Primary display, Secondary display, Body, Label, Status, Coords, Image)
 * directly from the uploaded rows using BOTH header names AND statistical data profiling.
 */
export function inferColumnMapping(rawRows, overrides = {}) {
  if (!Array.isArray(rawRows) || !rawRows.length || typeof rawRows[0] !== 'object') {
    return {
      idCol: '',
      primaryCol: '',
      secondaryCol: '',
      bodyCol: '',
      labelCol: '',
      statusCol: '',
      coordsCol: '',
      imageCol: '',
      reviewerCol: '',
      notesCol: '',
      dateCol: '',
      optionsCol: '',
      taskTypeCol: '',
      visibleColumns: [],
    };
  }

  const profiles = profileColumns(rawRows);
  const profileMap = new Map(profiles.map((p) => [p.key, p]));
  const keys = profiles.map((p) => p.key);

  const used = new Set();
  const pick = (overrideKey, candidates, fallbackFn = null) => {
    if (overrideKey === '__none__') return '';
    if (overrideKey && keys.includes(overrideKey)) {
      used.add(overrideKey);
      return overrideKey;
    }
    const found = findColumn(keys, candidates, used);
    if (found) {
      used.add(found);
      return found;
    }
    if (fallbackFn) {
      const fb = fallbackFn(keys, used);
      if (fb) {
        used.add(fb);
        return fb;
      }
    }
    return '';
  };

  const idCol = pick(
    overrides.idCol,
    ['external_id', 'id', '_unit_id', 'record_id', 'item_id', 'ticket_id', 'photo_id', 'passengerid', 'articleid', 'row_id', 'no', 'code'],
    (ks) => ks.find((k) => /_id$/i.test(k)) || ''
  );

  const imageCol = pick(
    overrides.imageCol,
    ['image_url', 'image', 'img', 'photo_url', 'picture', 'thumbnail'],
    (ks, u) => ks.find((k) => !u.has(k) && profileMap.get(k)?.isImage) || ''
  );

  const optionsCol = findColumn(keys, ['options', 'choices', 'classes', 'scale'], new Set());
  const taskTypeCol = findColumn(keys, ['task_type', 'labeling_type'], new Set());
  const statusCol = findColumn(keys, ['status', 'review_status', 'state'], new Set());
  const coordsCol = findColumn(keys, ['coords', 'bbox', 'boxes', 'coordinates', 'bounding_box'], new Set());
  const reviewerCol = findColumn(keys, ['reviewer', 'labeler', 'annotator'], new Set());
  const notesCol = findColumn(keys, ['notes', 'note', 'rationale'], new Set());
  const dateCol =
    findColumn(keys, ['date_label', 'date', 'created_at', 'timestamp'], new Set()) ||
    keys.find((k) => profileMap.get(k)?.isDate && !profileMap.get(k)?.isSystemMeta) ||
    '';

  // Smart multi-label detection! Never include imageCol itself as a text label column.
  let labelCols = [];
  if (Array.isArray(overrides.labelCols)) {
    labelCols = overrides.labelCols.filter((c) => keys.includes(c) && c !== imageCol);
    labelCols.forEach((c) => used.add(c));
  } else if (overrides.labelCol === '__none__') {
    labelCols = [];
  } else if (overrides.labelCol && keys.includes(overrides.labelCol) && overrides.labelCol !== imageCol) {
    labelCols = [overrides.labelCol];
    used.add(overrides.labelCol);
  } else {
    const candidates = profiles
      .filter((p) => !used.has(p.key) && p.key !== imageCol && !p.isImage && p.labelScore >= 75)
      .sort((a, b) => b.labelScore - a.labelScore);
    if (candidates.length) {
      labelCols = candidates.slice(0, 5).map((p) => p.key);
    } else {
      const fallback = profiles
        .filter((p) => !used.has(p.key) && p.key !== imageCol && !p.isImage && p.labelScore >= 40)
        .sort((a, b) => b.labelScore - a.labelScore)[0];
      if (fallback) labelCols = [fallback.key];
    }
    labelCols.forEach((c) => used.add(c));
  }
  const labelCol = labelCols[0] || '';

  const metaSkip = new Set(
    [idCol, imageCol, optionsCol, taskTypeCol, statusCol, coordsCol, reviewerCol, notesCol, dateCol, ...labelCols, 'seed_annotation', 'metadata'].filter(Boolean)
  );

  const primaryCol = pick(
    overrides.primaryCol,
    ['title', 'headline', 'subject', 'feature', 'question', 'prompt', 'name', 'sentence', 'summary', 'excerpt', 'text', 'review', 'comment', 'message', 'description'],
    (ks) =>
      ks.find((k) => !metaSkip.has(k) && !profileMap.get(k)?.isSystemMeta && !profileMap.get(k)?.isDate) ||
      ks.find((k) => k !== idCol) ||
      ks[0] ||
      ''
  );

  const bodyCol = findColumn(
    keys,
    ['full_text', 'body', 'content', 'article', 'text', 'excerpt', 'description', 'prompt', 'review', 'comment', 'message'],
    new Set([idCol, primaryCol, ...labelCols, coordsCol, statusCol, optionsCol, taskTypeCol].filter(Boolean))
  );

  const secondarySkip = new Set([idCol, primaryCol, optionsCol, taskTypeCol, coordsCol, ...labelCols, 'seed_annotation', 'metadata'].filter(Boolean));
  const secondaryCol = pick(
    overrides.secondaryCol,
    ['source', 'department', 'category', 'channel', 'origin', 'model', 'dataset', 'author', 'product_id', 'pclass', 'sex', 'annotation_method', 'annotator', 'date_label', 'date'],
    (ks) =>
      ks.find((k) => !secondarySkip.has(k) && k !== bodyCol && !profileMap.get(k)?.isSystemMeta) || ''
  );

  // Suggest smart default visible columns (3–5 most useful non-system columns, excluding huge body text)
  let visibleColumns = [];
  if (Array.isArray(overrides.visibleColumns) && overrides.visibleColumns.length) {
    visibleColumns = overrides.visibleColumns.filter((c) => keys.includes(c));
  } else {
    const picked = [];
    const addVis = (k) => {
      if (k && keys.includes(k) && !picked.includes(k)) picked.push(k);
    };
    addVis(idCol);
    addVis(primaryCol);
    addVis(secondaryCol);
    for (const p of profiles) {
      if (picked.length >= 5) break;
      if (picked.includes(p.key)) continue;
      if (p.key === bodyCol || labelCols.includes(p.key) || p.key === optionsCol || p.key === taskTypeCol || p.key === coordsCol) continue;
      if (p.isSystemMeta || p.avgLen > 45 || p.nonEmptyRatio < 0.2) continue;
      picked.push(p.key);
    }
    visibleColumns = picked;
  }

  return {
    idCol,
    primaryCol,
    secondaryCol,
    bodyCol,
    labelCol,
    labelCols,
    statusCol,
    coordsCol,
    imageCol,
    reviewerCol,
    notesCol,
    dateCol,
    optionsCol,
    taskTypeCol,
    visibleColumns,
  };
}

export function inferDisplayColumns(rawRows, overrides = {}) {
  const m = inferColumnMapping(rawRows, overrides);
  return {
    idHeader: m.idCol || 'ID',
    primaryHeader: m.primaryCol || 'Title',
    secondaryHeader: m.secondaryCol || 'Source',
    visibleColumns: m.visibleColumns || [],
    extraColumns: [],
    mapping: m,
  };
}

function tryParseJsonArray(val) {
  if (Array.isArray(val)) return val.map(String).filter(Boolean);
  const s = String(val || '').trim();
  if (!s.startsWith('[') || !s.endsWith(']')) return null;
  try {
    const arr = JSON.parse(s);
    if (Array.isArray(arr)) return arr.map(String).filter(Boolean);
  } catch {
    return null;
  }
  return null;
}

/**
 * Normalizes arbitrary CSV/XLSX/JSON/JSONL rows into Dataview records:
 * - Disambiguates duplicate IDs automatically (e.g., photo_id · feature) so 0 rows are silently dropped
 * - Consistently maps Primary/Secondary display columns to match the table headers
 * - Respects `status: needs_review / pending` (keeps items pending with AI pre-label suggestions!)
 * - Parses JSON-array labels (["text","logo"]) and structured bbox coords
 * - Auto-infers choice options when categorical labels repeat cleanly across rows
 */
export function normalizeImportedRows(rawRows, {
  overrideTaskType = '',
  customOptions = null,
  columnMap = {},
  defaultOptionsByTask = {},
  idPrefix = 'ROW',
} = {}) {
  if (!Array.isArray(rawRows)) return [];
  const validRows = rawRows
    .filter((r) => r && typeof r === 'object')
    .map((r) => ({
      ...flattenRowObject(r),
      ...(r.seed_annotation ? { seed_annotation: r.seed_annotation } : {}),
      ...(r.options && typeof r.options === 'object' ? { options: r.options } : {}),
      ...(r.metadata && typeof r.metadata === 'object' ? { metadata: r.metadata } : {}),
    }));
  if (!validRows.length) return [];

  const map = inferColumnMapping(validRows, columnMap);
  const profiles = profileColumns(validRows);
  const profileMap = new Map(profiles.map((p) => [p.key, p]));

  // Build multi_field schema when 2+ labelable columns (or image + label column) are active!
  const effectiveLabelCols = Array.isArray(map.labelCols) ? map.labelCols : map.labelCol ? [map.labelCol] : [];
  const customExtraFields = Array.isArray(columnMap.customFields) ? columnMap.customFields : [];
  const hasMultiField =
    !overrideTaskType &&
    !map.optionsCol &&
    (effectiveLabelCols.length + customExtraFields.length >= 2 ||
      (Boolean(map.imageCol) && effectiveLabelCols.length + customExtraFields.length >= 1));

  let multiFieldSchemas = null;
  if (hasMultiField) {
    multiFieldSchemas = [];
    if (map.imageCol) {
      multiFieldSchemas.push({
        key: '__image__',
        label: 'Visual Shapes',
        type: 'bbox',
        options: defaultOptionsByTask.bbox || [
          { id: 'Object', label: 'Object', color: '#2563eb' },
          { id: 'Keypoint', label: 'Keypoint', color: '#7c3aed' },
        ],
      });
    }
    for (const colKey of effectiveLabelCols) {
      const prof = profileMap.get(colKey);
      if (prof) multiFieldSchemas.push(buildFieldSchemaFromProfile(prof, validRows));
    }
    for (const cf of customExtraFields) {
      if (cf && cf.key && cf.type) multiFieldSchemas.push(cf);
    }
  }

  // Detect if raw IDs repeat across rows (long / entity-attribute-value tables like photo_id + feature)
  const idFreq = new Map();
  for (const r of validRows) {
    const rawId = map.idCol ? String(r[map.idCol] ?? '').trim() : '';
    if (rawId) idFreq.set(rawId, (idFreq.get(rawId) || 0) + 1);
  }
  const hasRepeatingIds = [...idFreq.values()].some((c) => c > 1);

  // Inspect dataset-level label distribution to auto-infer choice or 0-10 rating options
  let inferredChoiceOptions = null;
  let inferredMultiOptions = null;
  let inferredRatingOptions = null;
  const isEavFeatureTable = map.primaryCol && /feature|attribute|field|aspect/i.test(map.primaryCol);

  if (!overrideTaskType && !customOptions && map.labelCol && !map.optionsCol && !isEavFeatureTable) {
    const labelVals = validRows
      .slice(0, 500)
      .map((r) => r[map.labelCol])
      .filter((v) => v !== null && v !== undefined && String(v).trim() !== '' && String(v).trim().toLowerCase() !== 'null');

    const arrayTokens = new Set();
    let hasArrays = false;
    const uniqueStrings = new Set();
    let allIntInRange = labelVals.length > 0;
    let minVal = Infinity;
    let maxVal = -Infinity;

    for (const v of labelVals) {
      const arr = tryParseJsonArray(v);
      if (arr) {
        hasArrays = true;
        arr.forEach((tok) => arrayTokens.add(tok));
        allIntInRange = false;
      } else {
        const s = String(v).trim();
        uniqueStrings.add(s);
        const n = Number(s);
        if (!Number.isInteger(n) || n < 0 || n > 10 || s === '') {
          allIntInRange = false;
        } else {
          if (n < minVal) minVal = n;
          if (n > maxVal) maxVal = n;
        }
      }
    }

    if (hasArrays && arrayTokens.size >= 1 && arrayTokens.size <= 16) {
      inferredMultiOptions = [...arrayTokens].map((id) => ({ id, label: id }));
    } else if (allIntInRange && uniqueStrings.size >= 3 && maxVal > 1) {
      inferredRatingOptions = {
        min: minVal === 0 ? 0 : 1,
        max: Math.max(maxVal, 5) <= 5 ? 5 : 10,
        minLabel: `${minVal === 0 ? 0 : 1} · Low`,
        maxLabel: `${Math.max(maxVal, 5) <= 5 ? 5 : 10} · High`,
      };
    } else if (uniqueStrings.size >= 2 && uniqueStrings.size <= 12) {
      const avgLen = [...uniqueStrings].reduce((sum, s) => sum + s.length, 0) / uniqueStrings.size;
      if (avgLen <= 28) {
        const tones = ['mint', 'stone', 'rose'];
        inferredChoiceOptions = [...uniqueStrings].map((id, i) => ({
          id,
          label: id,
          tone: tones[i % tones.length],
        }));
      }
    }
  }

  const seenExternalIds = new Map();

  return validRows.map((raw, idx) => {
    const baseId =
      (map.idCol ? String(raw[map.idCol] ?? '').trim() : '') ||
      `${idPrefix}-${String(idx + 1).padStart(3, '0')}`;

    const primaryVal = map.primaryCol ? String(raw[map.primaryCol] ?? '').trim() : '';
    const secondaryVal = map.secondaryCol ? String(raw[map.secondaryCol] ?? '').trim() : '';
    const bodyVal = map.bodyCol ? String(raw[map.bodyCol] ?? '').trim() : '';
    const rawImg = map.imageCol ? String(raw[map.imageCol] ?? '').trim() : '';
    const imageUrl = looksLikeImageUrl(rawImg) ? rawImg : '';

    // Disambiguate repeating IDs so ZERO rows are dropped
    let externalId = baseId;
    if (hasRepeatingIds && (idFreq.get(baseId) || 0) > 1 && primaryVal && primaryVal !== baseId) {
      externalId = `${baseId} · ${primaryVal}`;
    }
    const prevCount = seenExternalIds.get(externalId) || 0;
    seenExternalIds.set(externalId, prevCount + 1);
    if (prevCount > 0) {
      externalId = `${externalId} #${prevCount + 1}`;
    }

    const title = primaryVal || (bodyVal ? bodyVal.slice(0, 96) : '') || baseId;
    const source = secondaryVal || 'Imported';
    const dateLabel =
      (map.dateCol ? String(raw[map.dateCol] ?? '').trim() : '') ||
      new Date().toISOString().slice(0, 10);

    const excerpt = bodyVal && bodyVal !== title ? (bodyVal.length > 240 ? `${bodyVal.slice(0, 240)}…` : bodyVal) : '';
    const fullText = bodyVal || primaryVal || title;

    const explicitType = map.taskTypeCol ? String(raw[map.taskTypeCol] ?? '').trim() : '';
    const rawOptionsField = map.optionsCol ? raw[map.optionsCol] : '';
    const minRating = raw.rating_min ?? raw.min ?? '';
    const maxRating = raw.rating_max ?? raw.max ?? '';
    const rawLabel = map.labelCol ? raw[map.labelCol] : '';
    const labelStr = rawLabel != null && String(rawLabel).trim().toLowerCase() !== 'null' ? String(rawLabel).trim() : '';
    const labelArr = tryParseJsonArray(rawLabel);
    const parsedCoords = map.coordsCol ? parseCoordsField(raw[map.coordsCol]) : null;

    let parsedOpts = parseOptionsString(rawOptionsField, explicitType || overrideTaskType);
    if (!parsedOpts && maxRating !== '' && Number.isFinite(Number(maxRating))) {
      parsedOpts = {
        min: minRating !== '' && Number.isFinite(Number(minRating)) ? Number(minRating) : 0,
        max: Number(maxRating),
        minLabel: String(raw.min_label || 'Low'),
        maxLabel: String(raw.max_label || 'High'),
      };
    }

    let taskType =
      multiFieldSchemas && multiFieldSchemas.length >= 2
        ? 'multi_field'
        : overrideTaskType && VALID_TASK_TYPES.has(overrideTaskType)
          ? overrideTaskType
          : detectTaskType({
              task_type: explicitType,
              image_url: imageUrl,
              options: parsedOpts,
              multi_select: raw.multi_select === true || String(raw.multi_select).toLowerCase() === 'true',
            });

    // Apply dataset-level inferred options when no explicit options column existed
    if (taskType === 'multi_field') {
      parsedOpts = multiFieldSchemas;
    } else if (!overrideTaskType && !customOptions && !parsedOpts && taskType === 'free_text') {
      if (labelArr && labelArr.length) {
        taskType = 'multi_choice';
        parsedOpts = inferredMultiOptions || labelArr.map((id) => ({ id, label: id }));
      } else if (inferredRatingOptions) {
        taskType = 'rating';
        parsedOpts = inferredRatingOptions;
      } else if (inferredChoiceOptions) {
        taskType = 'single_choice';
        parsedOpts = inferredChoiceOptions;
      }
    }

    if (taskType !== 'multi_field') {
      if (customOptions) {
        parsedOpts = parseOptionsString(customOptions, taskType) || customOptions;
      } else if (!parsedOpts) {
        parsedOpts = defaultOptionsByTask[taskType] || [];
      } else if (typeof rawOptionsField === 'string') {
        parsedOpts = parseOptionsString(rawOptionsField, taskType) || parsedOpts;
      }
    }

    // Build structured pre-label value from existing label column(s)
    let preValue = null;
    if (taskType === 'multi_field') {
      const fieldsObj = {};
      for (const def of parsedOpts) {
        if (def.key === '__image__') continue;
        const rv = raw[def.key];
        const s = rv != null && String(rv).trim().toLowerCase() !== 'null' ? String(rv).trim() : '';
        if (!s) continue;
        if (def.type === 'rating' && Number.isFinite(Number(s))) {
          fieldsObj[def.key] = Math.round(Number(s));
        } else if (def.type === 'multi_choice') {
          const arr = tryParseJsonArray(rv) || s.split(/[|,]/).map((x) => x.trim()).filter(Boolean);
          if (arr.length) fieldsObj[def.key] = arr;
        } else {
          fieldsObj[def.key] = s;
        }
      }
      if (Object.keys(fieldsObj).length) {
        preValue = { fields: fieldsObj };
      }
    } else if (labelStr) {
      if (taskType === 'single_choice') {
        preValue = { choice: labelStr };
      } else if (taskType === 'multi_choice') {
        const arr = labelArr || labelStr.split(/[|,]/).map((s) => s.trim()).filter(Boolean);
        if (arr.length) preValue = { choices: arr };
      } else if (taskType === 'rating' && Number.isFinite(Number(labelStr))) {
        preValue = { rating: Number(labelStr) };
      } else if (taskType === 'free_text') {
        preValue = { text: labelArr ? labelArr.join(', ') : labelStr };
      }
    }

    // Respect status column! `needs_review` / `pending` stays PENDING with suggestion metadata
    const rawStatus = map.statusCol ? String(raw[map.statusCol] ?? '').trim().toLowerCase() : '';
    const isPendingStatus = rawStatus && PENDING_STATUS_WORDS.has(rawStatus);
    const isDoneStatus = rawStatus && DONE_STATUS_WORDS.has(rawStatus);
    const preReviewer = map.reviewerCol ? String(raw[map.reviewerCol] ?? '').trim() : '';
    const preNotes = map.notesCol ? String(raw[map.notesCol] ?? '').trim() : '';

    let seedAnnotation = raw.seed_annotation || null;
    let suggestedAnnotation = null;

    if (!seedAnnotation && preValue) {
      if (isPendingStatus) {
        // Keep item pending for human review, but attach AI/imported pre-label!
        suggestedAnnotation = {
          value: preValue,
          source: preReviewer || String(raw.model || raw.annotator || 'imported'),
          status: rawStatus,
          notes: preNotes,
        };
      } else if (isDoneStatus || !rawStatus) {
        seedAnnotation = {
          reviewer: preReviewer || 'imported',
          value: preValue,
          notes: preNotes,
        };
      }
    }

    const rawFields = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k === 'seed_annotation' || k === 'options' || k === 'metadata') continue;
      if (v !== null && v !== undefined && typeof v !== 'object') {
        const s = String(v).trim();
        if (s && s.toLowerCase() !== 'null') rawFields[k] = s;
      }
    }

    return {
      external_id: externalId,
      source,
      date_label: dateLabel,
      title,
      excerpt,
      full_text: fullText,
      image_url: imageUrl || null,
      task_type: taskType,
      options: parsedOpts,
      metadata: {
        ...(raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : {}),
        rawFields,
        ...(parsedCoords ? { parsedCoords } : {}),
        ...(suggestedAnnotation ? { suggestedAnnotation } : {}),
      },
      seed_annotation: seedAnnotation,
    };
  });
}

export function parseDatasetUpload({ filename = '', contentBase64 = '', contentText = '' }) {
  const ext = String(filename || '').toLowerCase().split('.').pop();

  if (ext === 'xlsx') {
    if (!contentBase64) throw new Error('Base64 binary content is required for .xlsx files.');
    const buf = Buffer.from(contentBase64, 'base64');
    return parseXlsxBuffer(buf);
  }

  const text = contentText || (contentBase64 ? Buffer.from(contentBase64, 'base64').toString('utf8') : '');
  const trimmed = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  if (ext === 'csv' || ext === 'tsv') {
    return parseCsvText(trimmed);
  }

  if (ext === 'jsonl' || ext === 'ndjson') {
    return trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }

  if (ext === 'json' || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed;
      if (Array.isArray(parsed.items)) return parsed.items;
      if (Array.isArray(parsed.records)) return parsed.records;
      if (Array.isArray(parsed.data)) return parsed.data;
      if (Array.isArray(parsed.rows)) return parsed.rows;
      const firstArrayVal = Object.values(parsed).find(
        (v) => Array.isArray(v) && v.length > 0 && typeof v[0] === 'object'
      );
      if (firstArrayVal) return firstArrayVal;
      return [parsed];
    } catch {
      return trimmed
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    }
  }

  return parseCsvText(trimmed);
}

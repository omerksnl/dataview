import fs from 'node:fs';
import path from 'node:path';
import { LabelingStore } from './db.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const dbPath = process.env.DB_PATH || path.join(ROOT, 'data', 'labeling.sqlite');
const jsonlPath = process.argv[2] || path.join(ROOT, 'data', 'sample-items.jsonl');
const configPath = path.join(ROOT, 'config.json');
const config = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {};

const store = new LabelingStore(dbPath);
const inserted = store.seedFromJsonl(jsonlPath, config.defaultOptionsByTask || {});
const stats = store.getStats();
store.close();

console.log(
  `Seeded ${inserted} new items from ${path.basename(jsonlPath)}. Total: ${stats.total} (${stats.labeled} labeled, ${stats.pending} pending)`
);

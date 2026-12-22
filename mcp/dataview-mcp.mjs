#!/usr/bin/env node
/**
 * Dataview MCP Server (Zero-Dependency Stdio JSON-RPC 2.0)
 * Connects Claude Desktop, Cursor, Copilot, or Antigravity directly to a Dataview instance
 * so AI assistants can inspect datasets, label records in batches, publish releases, and read benchmarks.
 *
 * Env:
 *   DATAVIEW_URL      Base URL of Dataview (default: http://localhost:8787)
 *   DATAVIEW_API_KEY  Personal or service API key created in Dataview Settings -> API & MCP
 */

import readline from 'node:readline';

const BASE_URL = (process.env.DATAVIEW_URL || 'http://localhost:8787').replace(/\/+$/, '');
const API_KEY = String(process.env.DATAVIEW_API_KEY || '').trim();

const TOOLS = [
  {
    name: 'list_datasets',
    description: 'List all accessible datasets in Dataview with record counts, review mode, and latest release version.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_records',
    description: 'Fetch records from a Dataview dataset so you can inspect their content, task_type, options, and current label.',
    inputSchema: {
      type: 'object',
      properties: {
        datasetId: { type: 'number', description: 'Dataset ID from list_datasets' },
        status: { type: 'string', enum: ['all', 'pending', 'labeled'], description: 'Filter by status (default: pending)' },
        search: { type: 'string', description: 'Optional text search filter' },
        limit: { type: 'number', description: 'Max records to return (default: 25, max: 100)' },
      },
      required: ['datasetId'],
    },
  },
  {
    name: 'submit_label',
    description: 'Submit an annotation for a single Dataview record. Value shape matches task_type: single_choice -> {choice}, multi_choice -> {choices:[]}, rating -> {rating:number}, free_text -> {text}, multi_field -> {fields:{key:val}}.',
    inputSchema: {
      type: 'object',
      properties: {
        itemId: { type: 'number', description: 'Record numeric id from list_records' },
        value: { type: 'object', description: 'Annotation value object matching the record task_type' },
        notes: { type: 'string', description: 'Optional annotator rationale/notes' },
      },
      required: ['itemId', 'value'],
    },
  },
  {
    name: 'batch_submit_labels',
    description: 'Submit annotations for multiple Dataview records in one tool call.',
    inputSchema: {
      type: 'object',
      properties: {
        labels: {
          type: 'array',
          description: 'List of { itemId, value, notes? } objects',
          items: {
            type: 'object',
            properties: {
              itemId: { type: 'number' },
              value: { type: 'object' },
              notes: { type: 'string' },
            },
            required: ['itemId', 'value'],
          },
        },
      },
      required: ['labels'],
    },
  },
  {
    name: 'list_releases',
    description: 'List published SemVer dataset releases (v1.0, v1.1, v2.0).',
    inputSchema: {
      type: 'object',
      properties: {
        datasetId: { type: 'number', description: 'Optional dataset ID filter' },
      },
    },
  },
  {
    name: 'publish_release',
    description: 'Publish a new immutable SemVer release snapshot for a dataset (Owner / Co-Admin only).',
    inputSchema: {
      type: 'object',
      properties: {
        datasetId: { type: 'number', description: 'Dataset ID' },
        version: { type: 'string', description: 'Optional SemVer version like v1.1 or v2.0 (auto-increments if omitted)' },
        notes: { type: 'string', description: 'Optional release notes' },
      },
      required: ['datasetId'],
    },
  },
  {
    name: 'list_model_runs',
    description: 'List ranked ML model benchmark runs (Macro F1, mAP50-95, MAE) and their linked dataset release version.',
    inputSchema: {
      type: 'object',
      properties: {
        datasetId: { type: 'number', description: 'Optional dataset ID filter' },
      },
    },
  },
];

async function dvFetch(path, { method = 'GET', body = null } = {}) {
  if (!API_KEY) {
    throw new Error('DATAVIEW_API_KEY environment variable is not set. Create an API key in Dataview Settings -> API & MCP.');
  }
  const headers = {
    Authorization: `Bearer ${API_KEY}`,
    Accept: 'application/json',
  };
  if (body != null) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body != null ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = {};
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    throw new Error(data.error || `Dataview API error (${res.status})`);
  }
  return data;
}

async function handleToolCall(name, args = {}) {
  if (name === 'list_datasets') {
    const data = await dvFetch('/api/datasets');
    return (data.datasets || []).map((d) => ({
      id: d.id,
      name: d.name,
      slug: d.slug,
      reviewMode: d.reviewMode,
      total: d.total,
      labeled: d.labeled,
      pending: d.pending,
      latestRelease: d.latestRelease || null,
    }));
  }

  if (name === 'list_records') {
    const qs = new URLSearchParams();
    qs.set('datasetId', String(args.datasetId));
    qs.set('status', String(args.status || 'pending'));
    if (args.search) qs.set('search', String(args.search));
    const data = await dvFetch(`/api/items?${qs.toString()}`);
    const limit = Math.max(1, Math.min(100, Number(args.limit) || 25));
    return (data.items || []).slice(0, limit).map((it) => ({
      id: it.id,
      external_id: it.external_id,
      title: it.title,
      excerpt: it.excerpt,
      full_text: it.full_text,
      task_type: it.task_type,
      options: it.options,
      status: it.status,
      qa_status: it.qa_status,
      assigned_to: it.assigned_to,
      currentLabel: it.annotation?.primaryLabel || null,
    }));
  }

  if (name === 'submit_label') {
    const data = await dvFetch(`/api/items/${Number(args.itemId)}/annotate`, {
      method: 'POST',
      body: { value: args.value, notes: args.notes || '' },
    });
    return {
      ok: true,
      itemId: Number(args.itemId),
      primaryLabel: data.item?.annotation?.primaryLabel || '',
      status: data.item?.status || 'labeled',
    };
  }

  if (name === 'batch_submit_labels') {
    const list = Array.isArray(args.labels) ? args.labels : [];
    const results = [];
    for (const entry of list) {
      try {
        const res = await dvFetch(`/api/items/${Number(entry.itemId)}/annotate`, {
          method: 'POST',
          body: { value: entry.value, notes: entry.notes || '' },
        });
        results.push({ itemId: Number(entry.itemId), ok: true, primaryLabel: res.item?.annotation?.primaryLabel || '' });
      } catch (err) {
        results.push({ itemId: Number(entry.itemId), ok: false, error: err.message });
      }
    }
    return {
      total: results.length,
      succeeded: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      results,
    };
  }

  if (name === 'list_releases') {
    const qs = args.datasetId ? `?datasetId=${Number(args.datasetId)}` : '';
    const data = await dvFetch(`/api/releases${qs}`);
    return data.releases || [];
  }

  if (name === 'publish_release') {
    const data = await dvFetch(`/api/datasets/${Number(args.datasetId)}/releases`, {
      method: 'POST',
      body: { version: args.version || '', notes: args.notes || '' },
    });
    return data.release;
  }

  if (name === 'list_model_runs') {
    const qs = args.datasetId ? `?datasetId=${Number(args.datasetId)}` : '';
    const data = await dvFetch(`/api/models${qs}`);
    return (data.runs || []).map((r, idx) => ({
      rank: idx + 1,
      id: r.id,
      name: r.name,
      datasetName: r.datasetName,
      releaseVersion: r.releaseVersion || null,
      primaryMetric: r.primaryMetric,
      secondaryMetric: r.secondaryMetric,
      metrics: r.metrics,
    }));
  }

  throw new Error(`Unknown tool: ${name}`);
}

function send(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = req;

  if (method === 'notifications/initialized') return;

  try {
    if (method === 'initialize') {
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'dataview-mcp', version: '1.0.0' },
        },
      });
    }

    if (method === 'ping') {
      return send({ jsonrpc: '2.0', id, result: {} });
    }

    if (method === 'tools/list') {
      return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      try {
        const result = await handleToolCall(toolName, toolArgs);
        return send({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          },
        });
      } catch (err) {
        return send({
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: `Error: ${err.message}` }],
          },
        });
      }
    }

    if (id !== undefined) {
      return send({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      });
    }
  } catch (err) {
    if (id !== undefined) {
      return send({
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: err.message || 'Internal MCP error' },
      });
    }
  }
});

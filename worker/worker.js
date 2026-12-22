// Cloudflare Workers + D1 production adapter matching the unified schema.sql
// Supports single_choice, multi_choice, rating, free_text, and bbox coordinate annotations.

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function csvEscape(value) {
  const str = value == null ? '' : String(value);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const db = env.DB;
    const teamPassword = env.TEAM_PASSWORD || 'change-me';

    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Static assets binding missing', { status: 404 });
    }

    const authHeader = request.headers.get('X-Team-Password') || '';
    const reviewer = (request.headers.get('X-Reviewer') || '').trim();

    if (url.pathname === '/api/claim' && request.method === 'POST') {
      if (authHeader !== teamPassword || !reviewer) return json({ error: 'Unauthorized' }, 401);
      const now = Date.now();
      const expiresAt = now + 15 * 60 * 1000;

      const claimed = await db
        .prepare(`
          UPDATE items
          SET locked_by = ?, lock_expires_at = ?
          WHERE id = (
            SELECT id FROM items
            WHERE status = 'pending'
              AND (locked_by IS NULL OR lock_expires_at <= ? OR locked_by = ?)
            ORDER BY CASE WHEN locked_by = ? THEN 0 ELSE 1 END, id ASC
            LIMIT 1
          )
          RETURNING *
        `)
        .bind(reviewer, expiresAt, now, reviewer, reviewer)
        .first();

      return json({ item: claimed || null });
    }

    if (url.pathname === '/api/submit' && request.method === 'POST') {
      if (authHeader !== teamPassword || !reviewer) return json({ error: 'Unauthorized' }, 401);
      const body = await request.json();
      const now = Date.now();

      const check = await db
        .prepare(`
          SELECT id, status, locked_by, lock_expires_at FROM items WHERE id = ?
        `)
        .bind(body.itemId)
        .first();

      if (!check) return json({ error: 'Record not found' }, 404);
      if (check.status === 'pending' && check.locked_by && check.locked_by !== reviewer && check.lock_expires_at > now) {
        return json({ error: 'Record is locked by another reviewer' }, 409);
      }

      await db.batch([
        db
          .prepare(`
            INSERT INTO annotations (item_id, reviewer, primary_label, value_json, notes, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(item_id) DO UPDATE SET
              reviewer = excluded.reviewer,
              primary_label = excluded.primary_label,
              value_json = excluded.value_json,
              notes = excluded.notes,
              updated_at = excluded.updated_at
          `)
          .bind(body.itemId, reviewer, body.primaryLabel || 'Labeled', JSON.stringify(body.value || {}), body.notes || '', now, now),
        db
          .prepare("UPDATE items SET status = 'labeled', locked_by = NULL, lock_expires_at = NULL WHERE id = ?")
          .bind(body.itemId),
      ]);

      return json({ ok: true });
    }

    if (url.pathname === '/api/export' && request.method === 'GET') {
      if (authHeader !== teamPassword) return json({ error: 'Unauthorized' }, 401);
      const { results } = await db
        .prepare(`
          SELECT i.external_id, i.task_type, i.source, i.date_label, i.title,
                 a.reviewer, a.primary_label, a.value_json, a.notes, a.updated_at
          FROM annotations a JOIN items i ON i.id = a.item_id
          ORDER BY a.id ASC
        `)
        .all();

      const lines = [
        'external_id,task_type,source,date_label,title,reviewer,primary_label,value_json,notes,updated_at_iso',
        ...results.map((r) =>
          [r.external_id, r.task_type, r.source, r.date_label, r.title, r.reviewer, r.primary_label, r.value_json, r.notes, new Date(r.updated_at).toISOString()]
            .map(csvEscape)
            .join(',')
        ),
      ];
      return new Response(`${lines.join('\r\n')}\r\n`, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="annotations.csv"',
        },
      });
    }

    return json({ error: 'Not found' }, 404);
  },
};

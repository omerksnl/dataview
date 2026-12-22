import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { LabelingStore, detectTaskType } from '../src/db.js';
import { parseCsvText, parseXlsxBuffer, normalizeImportedRows, inferColumnMapping } from '../src/importer.js';
import { createApp } from '../src/server.js';

const SAMPLE_JSONL = path.resolve(import.meta.dirname, '..', 'data', 'sample-items.jsonl');

function buildMinimalZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;
  for (const { name, content } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.from(content, 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compBuf.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    localParts.push(local, compBuf);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);
    cdParts.push(cd);

    offset += local.length + compBuf.length;
  }
  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cdBuf, eocd]);
}

test('detectTaskType automatically selects the right labeling widget', () => {
  assert.equal(detectTaskType({ image_url: '/samples/retail-shelf.svg' }), 'bbox');
  assert.equal(detectTaskType({ options: { min: 0, max: 10 } }), 'rating');
  assert.equal(detectTaskType({ multi_select: true, options: [{ id: 'Bug' }] }), 'multi_choice');
  assert.equal(detectTaskType({ options: [{ id: 'Optimistic' }, { id: 'Neutral' }] }), 'single_choice');
  assert.equal(detectTaskType({ title: 'Plain text record' }), 'free_text');
});

test('seeding creates 4 datasets, 12 records, and 5 RBAC team members', () => {
  const store = new LabelingStore(':memory:');
  const count = store.seedFromJsonl(SAMPLE_JSONL);
  assert.equal(count, 12);

  const datasets = store.listDatasets();
  assert.equal(datasets.length, 4);

  const users = store.listUsers();
  assert.equal(users.length, 5);
  assert.equal(store.getUserByUsername('omer').role, 'owner');
  assert.equal(store.getUserByUsername('ayse').role, 'co_admin');
  assert.equal(store.getUserByUsername('zeynep').role, 'viewer');

  // Viewer Zeynep only sees her 2 assigned datasets
  const zeynep = store.getUserByUsername('zeynep');
  assert.equal(store.listDatasets(zeynep).length, 2);

  // Overview stats include quality metrics & modality breakdown
  const stats = store.getStats(store.getUserByUsername('omer'));
  assert.equal(stats.total, 12);
  assert.equal(stats.labeled, 7);
  assert.equal(stats.quality.avgRating, 8);
  assert.equal(stats.quality.totalBoxes, 2);
  assert.equal(stats.quality.totalKeypoints, 1);

  store.close();
});

test('RBAC enforces dataset visibility, per-task-type permissions, co-admin & ownership transfer', () => {
  const store = new LabelingStore(':memory:');
  store.seedFromJsonl(SAMPLE_JSONL);

  const omer = store.getUserByUsername('omer');
  const ayse = store.getUserByUsername('ayse');
  const kerem = store.getUserByUsername('kerem');
  const zeynep = store.getUserByUsername('zeynep');

  // Viewer cannot label
  const rec101 = store.listItems({ q: 'REC-101' }, omer)[0];
  const viewerAttempt = store.saveAnnotation({ itemId: rec101.id, user: zeynep, value: { choice: 'Neutral' } });
  assert.equal(viewerAttempt.ok, false);
  assert.equal(viewerAttempt.status, 403);

  // Kerem (allowed only rating & bbox on AI Eval + Visual) cannot label free_text REC-108
  const rec108 = store.listItems({ q: 'REC-108' }, omer)[0];
  const wrongType = store.saveAnnotation({ itemId: rec108.id, user: kerem, value: { text: 'Test' } });
  assert.equal(wrongType.ok, false);
  assert.equal(wrongType.status, 403);

  // Kerem CAN rate REC-106 with 0 / 10
  const rec106 = store.listItems({ q: 'REC-106' }, omer)[0];
  const zeroRating = store.saveAnnotation({ itemId: rec106.id, user: kerem, value: { rating: 0 } });
  assert.equal(zeroRating.ok, true);
  assert.equal(zeroRating.item.annotation.primaryLabel, '0 / 10');

  // Co-Admin cannot transfer ownership; Owner CAN transfer ownership to Ayse
  assert.equal(store.transferOwnership(ayse, kerem.id).ok, false);
  const xfer = store.transferOwnership(omer, ayse.id);
  assert.equal(xfer.ok, true);
  assert.equal(store.getUserByUsername('ayse').role, 'owner');
  assert.equal(store.getUserByUsername('omer').role, 'co_admin');

  store.close();
});

test('CSV and real Excel (.xlsx) parsers extract rows and auto-detect task types', () => {
  const csv = [
    'ticket_id,department,headline,options',
    'CSV-1,Billing,"VAT, ""rounding"" issue","Positive|Neutral|Negative"',
    'CSV-2,Eval,"Score quality","0-10"',
  ].join('\r\n');
  const csvRows = parseCsvText(csv);
  assert.equal(csvRows.length, 2);
  assert.equal(csvRows[0].headline, 'VAT, "rounding" issue');
  const normCsv = normalizeImportedRows(csvRows);
  assert.equal(normCsv[0].task_type, 'single_choice');
  assert.equal(normCsv[1].task_type, 'rating');

  const xlsxBuf = buildMinimalZip([
    {
      name: 'xl/sharedStrings.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<si><t>external_id</t></si><si><t>title</t></si><si><t>image_url</t></si>' +
        '<si><t>XLS-1</t></si><si><t>Shelf audit</t></si><si><t>/samples/retail-shelf.svg</t></si>' +
        '</sst>',
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
        '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2" t="s"><v>4</v></c><c r="C2" t="s"><v>5</v></c></row>' +
        '</sheetData></worksheet>',
    },
  ]);
  const xlsxRows = parseXlsxBuffer(xlsxBuf);
  assert.equal(xlsxRows.length, 1);
  assert.equal(normalizeImportedRows(xlsxRows)[0].task_type, 'bbox');
});

test('real-world EAV clothing CSV with repeating photo_id, needs_review, JSON-array label & bbox coords imports all 13 rows', () => {
  const mangoCsv = [
    'photo_id,feature,label,coords,status,annotator,model,reviewer,annotation_method',
    'mango_37016019_3ef6c5e291,garment_type,tshirt,null,needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
    'mango_37016019_3ef6c5e291,neckline_shape,round_crew,"{""type"":""rectangle"",""bbox"":[33.0,6.0,29.0,8.0]}",needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
    'mango_37016019_3ef6c5e291,collar_shape,collarless,null,needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
    'mango_37016019_3ef6c5e291,sleeve_length,short,null,needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
    'mango_37016019_3ef6c5e291,pattern,solid,"{""type"":""rectangle"",""bbox"":[47.0,49.0,6,8]}",needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
    'mango_37016019_3ef6c5e291,decoration,"[""text"",""logo""]","{""type"":""rectangle"",""bbox"":[25.0,19.0,48.0,17.0]}",needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
    'mango_37016019_3ef6c5e291,hood,not_visible,null,needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
    'mango_37016019_3ef6c5e291,fit,unknown,null,needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
    'mango_37016019_3ef6c5e291,fabric_appearance,smooth,"{""type"":""rectangle"",""bbox"":[47.5,50.0,5,6]}",needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
    'mango_37016019_3ef6c5e291,leg_shape,not_applicable,null,needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
    'mango_37016019_3ef6c5e291,image_view,front,null,needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
    'mango_37016019_3ef6c5e291,presentation,model,null,needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
    'mango_37016019_3ef6c5e291,trouser_length,not_applicable,null,needs_review,ai,codex-direct-visual,codex_visual_20261205,direct_visual',
  ].join('\n');

  const rawRows = parseCsvText(mangoCsv);
  assert.equal(rawRows.length, 13);

  const normalized = normalizeImportedRows(rawRows);
  assert.equal(normalized.length, 13);

  const store = new LabelingStore(':memory:');
  const ds = store.createDataset({ name: 'Mango Clothing' });
  const res = store.importRecords(normalized, { datasetId: ds.id });
  assert.equal(res.inserted, 13);
  assert.equal(res.skipped, 0);

  const items = store.listItems({ datasetId: ds.id });
  assert.equal(items.length, 13);
  // Every item stays pending (needs_review) with AI suggestion pre-attached
  assert.ok(items.every((i) => i.status === 'pending'));
  assert.equal(items[0].title, 'garment_type');
  assert.equal(items[0].metadata.suggestedAnnotation.value.text, 'tshirt');

  // neckline_shape has parsed bbox coordinates
  const neck = items.find((i) => i.title === 'neckline_shape');
  assert.equal(neck.metadata.parsedCoords.x, 0.33);
  assert.equal(neck.metadata.parsedCoords.y, 0.06);

  // decoration JSON array ["text","logo"] parsed as multi_choice!
  const deco = items.find((i) => i.title === 'decoration');
  assert.equal(deco.task_type, 'multi_choice');
  assert.deepEqual(deco.metadata.suggestedAnnotation.value.choices, ['text', 'logo']);

  store.close();
});

test('statistical column profiler auto-detects BOTH relevance & positivity as multi_field on 15-col Economic News CSV', () => {
  const econCsv = [
    '_unit_id,_golden,_unit_state,_trusted_judgments,_last_judgment_at,positivity,positivity:confidence,relevance,relevance:confidence,articleid,date,headline,positivity_gold,relevance_gold,text',
    '842613455,FALSE,finalized,3,2/13/15,3,0.64,yes,1.0,wsj_1,8/14/91,"Yields on CDs Fell in the Latest Week",,,Full article body 1',
    '842613456,FALSE,finalized,3,2/13/15,,,no,0.67,wsj_2,8/21/07,"White House Seeks to Limit Child Insurance",,,Full article body 2',
    '842613457,FALSE,finalized,3,2/13/15,7,0.82,yes,1.0,wsj_3,11/14/91,"Banking Bill Negotiators Set Compromise",,,Full article body 3',
    '842613458,FALSE,finalized,3,2/13/15,5,0.55,not sure,0.6,wsj_4,6/16/86,"Manager Journal: Sniffing Out Drug Abusers",,,Full article body 4',
    '842613459,FALSE,finalized,3,2/13/15,2,0.90,no,1.0,wsj_5,10/4/02,"Currency Trading: Dollar Remains in Tight Ranges",,,Full article body 5',
  ].join('\n');

  const rows = parseCsvText(econCsv);
  const mapping = inferColumnMapping(rows);
  assert.equal(mapping.idCol, '_unit_id');
  assert.equal(mapping.primaryCol, 'headline');
  assert.ok(mapping.labelCols.includes('relevance'));
  assert.ok(mapping.labelCols.includes('positivity'));
  assert.ok(!mapping.visibleColumns.includes('_golden'));

  const norm = normalizeImportedRows(rows);
  assert.equal(norm[0].task_type, 'multi_field');
  assert.equal(norm[0].options.length, 2);
  const relField = norm[0].options.find((f) => f.key === 'relevance');
  const posField = norm[0].options.find((f) => f.key === 'positivity');
  assert.equal(relField.type, 'single_choice');
  assert.equal(posField.type, 'rating');

  // Verify saving & filtering multi_field annotations in SQLite store
  const store = new LabelingStore(':memory:');
  const ds = store.createDataset({ name: 'Economic News' });
  store.importRecords(norm, { datasetId: ds.id });
  const items = store.listItems({ datasetId: ds.id });
  assert.equal(items.length, 5);
  assert.ok(items[0].annotation.primaryLabel.includes('yes'));
  assert.ok(items[0].annotation.primaryLabel.includes('3 / 9'));

  const filteredByRel = store.listItems({ datasetId: ds.id, label: 'relevance: yes' });
  assert.equal(filteredByRel.length, 2);
  const filteredByPos = store.listItems({ datasetId: ds.id, label: 'positivity: 7 / 9' });
  assert.equal(filteredByPos.length, 1);

  // Overriding to only positivity switches to single rating widget
  const normRatingOnly = normalizeImportedRows(rows, { columnMap: { labelCols: ['positivity'] } });
  assert.equal(normRatingOnly[0].task_type, 'rating');

  store.close();
});

test('FakeStore nested JSON flattens rating.rate cleanly (zero [object Object]) and never puts image URL in labelCols', () => {
  const fakeStore = [
    {
      id: 1,
      title: 'Fjallraven Backpack',
      price: 109.95,
      description: 'Great pack for daily use.',
      category: "men's clothing",
      image: 'https://fakestoreapi.com/img/81fPKd-2AYL._AC_SL1500_.jpg',
      rating: { rate: 3.9, count: 120 },
    },
    {
      id: 2,
      title: 'Gold Ring',
      price: 168,
      description: 'Solid gold petite ring.',
      category: 'jewelery',
      image: 'https://fakestoreapi.com/img/61sbMiUnoGL._AC_UL640_QL65_ML3_.jpg',
      rating: { rate: 4.6, count: 70 },
    },
    {
      id: 3,
      title: 'Slim Fit T-Shirt',
      price: 22.3,
      description: 'Casual henley shirt.',
      category: "men's clothing",
      image: 'https://fakestoreapi.com/img/71-3HjGNDUL._AC_SY879_.png',
      rating: { rate: 2.1, count: 259 },
    },
  ];

  const mapping = inferColumnMapping(fakeStore);
  assert.equal(mapping.imageCol, 'image');
  assert.ok(!mapping.labelCols.includes('image'));
  assert.ok(mapping.labelCols.includes('category'));

  const norm = normalizeImportedRows(fakeStore);
  assert.equal(norm[0].task_type, 'multi_field');
  assert.ok(!JSON.stringify(norm).includes('[object Object]'));
  assert.ok(norm[0].options.some((f) => f.key === '__image__'));
  assert.ok(norm[0].options.some((f) => f.key === 'category'));
});

test('HTTP API enforces multi-dataset RBAC, raw CSV import, keypoints/polygons, and settings', async () => {
  const { server, store } = createApp({
    dbPath: ':memory:',
    password: 'secret-team-pass',
    autoSeedSample: true,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const loginAs = async (username) => {
    const res = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reviewer: username, password: 'secret-team-pass' }),
    });
    assert.equal(res.status, 200);
    return res.headers.get('set-cookie').split(';')[0];
  };

  try {
    const omerCookie = await loginAs('omer');
    const zeynepCookie = await loginAs('zeynep');

    // Viewer gets 403 on import and only sees 2 datasets
    const viewerDs = await (await fetch(`${base}/api/datasets`, { headers: { Cookie: zeynepCookie } })).json();
    assert.equal(viewerDs.datasets.length, 2);

    const viewerImport = await fetch(`${base}/api/import-raw?filename=blocked.csv`, {
      method: 'POST',
      headers: { Cookie: zeynepCookie, 'Content-Type': 'application/octet-stream' },
      body: Buffer.from('id,title\n1,Blocked\n', 'utf8'),
    });
    assert.equal(viewerImport.status, 403);

    // Owner imports new dataset via raw binary CSV upload with custom headers
    const rawCsv = 'ticket_id,department,headline,options\nT-99,Finance,Quarterly VAT delayed,Positive|Neutral|Negative\n';
    const rawRes = await fetch(`${base}/api/import-raw?filename=finance-tickets.csv&datasetName=Finance%20Tickets`, {
      method: 'POST',
      headers: { Cookie: omerCookie, 'Content-Type': 'application/octet-stream' },
      body: Buffer.from(rawCsv, 'utf8'),
    });
    assert.equal(rawRes.status, 200);
    const rawData = await rawRes.json();
    assert.equal(rawData.inserted, 1);
    assert.equal(rawData.dataset.name, 'Finance Tickets');
    assert.equal(rawData.columns.idHeader, 'ticket_id');
    assert.equal(rawData.columns.primaryHeader, 'headline');

    // Owner saves Box + Keypoint + Polygon on REC-110
    const imgItems = await (await fetch(`${base}/api/items?q=REC-110`, { headers: { Cookie: omerCookie } })).json();
    const saveImg = await fetch(`${base}/api/submit`, {
      method: 'POST',
      headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        itemId: imgItems.items[0].id,
        value: {
          boxes: [{ label: 'Product', x: 0.1, y: 0.2, w: 0.2, h: 0.2 }],
          keypoints: [{ label: 'Price Tag', x: 0.3, y: 0.4 }],
          polygons: [{ label: 'Damaged', points: [{ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.5 }, { x: 0.55, y: 0.65 }] }],
        },
      }),
    });
    assert.equal(saveImg.status, 200);
    const saveData = await saveImg.json();
    assert.ok(saveData.item.annotation.primaryLabel.includes('1 kp'));
    assert.ok(saveData.item.annotation.primaryLabel.includes('1 poly'));

    // Owner updates workspace guidelines in Settings
    const patchWs = await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectTitle: 'Dataview', lockMinutes: 20 }),
    });
    assert.equal(patchWs.status, 200);

    // canDeleteDataset RBAC: grantAccess on create gave Mehmet access to Finance Tickets,
    // and revoking canDeleteDataset from Ayse blocks DELETE /api/datasets/:id
    const ayseCookie = await loginAs('ayse');
    const ayseUser = store.getUserByUsername('ayse');
    const mehmetUser = store.getUserByUsername('mehmet');
    assert.ok(store.listDatasets(mehmetUser).some((d) => d.id === rawData.dataset.id));

    const revokeDel = await fetch(`${base}/api/users/${ayseUser.id}/permissions`, {
      method: 'PATCH',
      headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ canDeleteDataset: false }),
    });
    assert.equal(revokeDel.status, 200);

    const blockedDel = await fetch(`${base}/api/datasets/${rawData.dataset.id}`, {
      method: 'DELETE',
      headers: { Cookie: ayseCookie },
    });
    assert.equal(blockedDel.status, 403);

    const allowedDel = await fetch(`${base}/api/datasets/${rawData.dataset.id}`, {
      method: 'DELETE',
      headers: { Cookie: omerCookie },
    });
    assert.equal(allowedDel.status, 200);

    // Local photo upload (/api/upload-images) + dataset-wide class update (/api/datasets/:id/classes)
    const tinySvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>').toString('base64');
    const upRes = await fetch(`${base}/api/upload-images`, {
      method: 'POST',
      headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        datasetName: 'Uploaded Photos',
        customClasses: 'Collar, Sleeve',
        images: [{ filename: 'shirt-front.svg', contentBase64: tinySvg }],
      }),
    });
    assert.equal(upRes.status, 200);
    const upData = await upRes.json();
    assert.equal(upData.inserted, 1);

    const clsRes = await fetch(`${base}/api/datasets/${upData.dataset.id}/classes`, {
      method: 'POST',
      headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        classes: [
          { id: 'Collar', label: 'Collar', color: '#2563eb' },
          { id: 'Zipper', label: 'Zipper', color: '#0d9488' },
        ],
      }),
    });
    assert.equal(clsRes.status, 200);
    const upItems = await (await fetch(`${base}/api/items?datasetId=${upData.dataset.id}`, { headers: { Cookie: omerCookie } })).json();
    assert.ok(upItems.items[0].options.some((c) => c.label === 'Zipper'));

    // Cleanup uploaded test file dir via dataset delete
    await fetch(`${base}/api/datasets/${upData.dataset.id}`, { method: 'DELETE', headers: { Cookie: omerCookie } });
  } finally {
    server.close();
    store.close();
  }
});


test('v2: email auth, invite links, external/AI exclusion, multi-photo CSV attach, QA/consensus, bulk actions, notifications & COCO/YOLO export', async () => {
  const { server, store } = createApp({
    dbPath: ':memory:',
    password: 'secret-team-pass',
    autoSeedSample: true,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const loginAs = async (email, pw = 'secret-team-pass') => {
    const res = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: pw }),
    });
    return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0] || '', body: await res.json() };
  };

  try {
    // 1. Email + personal password auth & wrong password rejection
    const badLogin = await loginAs('omer@dataview.local', 'wrongpass');
    assert.equal(badLogin.status, 401);
    const omer = await loginAs('omer@dataview.local');
    assert.equal(omer.status, 200);
    const ayse = await loginAs('ayse@dataview.local');
    const mehmet = await loginAs('mehmet@dataview.local');

    // 2. Invite flow: Owner creates invite for selin@company.com -> Selin sets her own personal password -> logs in
    const invRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: { Cookie: omer.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'selin@company.com', displayName: 'Selin', role: 'annotator' }),
    });
    assert.equal(invRes.status, 201);
    const invData = await invRes.json();
    assert.ok(invData.inviteLink && invData.inviteLink.includes('?invite='));
    const token = invData.inviteLink.split('?invite=')[1];

    const checkInv = await (await fetch(`${base}/api/invite?token=${token}`)).json();
    assert.equal(checkInv.valid, true);
    assert.equal(checkInv.email, 'selin@company.com');

    const accRes = await fetch(`${base}/api/accept-invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, displayName: 'Selin Yilmaz', password: 'selin-personal-pw' }),
    });
    assert.equal(accRes.status, 200);

    const selinWrong = await loginAs('selin@company.com', 'secret-team-pass');
    assert.equal(selinWrong.status, 401);
    const selin = await loginAs('selin@company.com', 'selin-personal-pw');
    assert.equal(selin.status, 200);

    // 3. External/AI reviewer exclusion from Team Performance (byReviewer)
    const extCsv = [
      'photo_id,feature,label,coords,status,annotator',
      'mango_999,neckline_shape,round_crew,"{""type"":""rectangle"",""bbox"":[20.0,10.0,30.0,15.0]}",approved,ai',
      'mango_999,sleeve_length,short,null,needs_review,codex_bot',
    ].join('\n');
    const impExt = await (
      await fetch(`${base}/api/import`, {
        method: 'POST',
        headers: { Cookie: omer.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: 'mango.csv', contentText: extCsv, datasetName: 'Mango Audit' }),
      })
    ).json();
    assert.equal(impExt.inserted, 2);

    const extStats = await (await fetch(`${base}/api/stats?datasetId=${impExt.dataset.id}`, { headers: { Cookie: omer.cookie } })).json();
    assert.equal(extStats.byReviewer.length, 0); // 'ai' must NOT pollute Team Performance!
    assert.equal(extStats.externalCount, 1);

    // 4. Multi-photo auto-matching onto existing CSV rows (/api/datasets/:id/attach-photos)
    const tinyPng = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"></svg>').toString('base64');
    const attachRes = await (
      await fetch(`${base}/api/datasets/${impExt.dataset.id}/attach-photos`, {
        method: 'POST',
        headers: { Cookie: omer.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          images: [
            { filename: 'mango_999_front.svg', contentBase64: tinyPng },
            { filename: 'mango_999_back.svg', contentBase64: tinyPng },
            { filename: 'unrelated_photo.svg', contentBase64: tinyPng },
          ],
        }),
      })
    ).json();
    assert.equal(attachRes.ok, true);
    assert.equal(attachRes.matchedItems, 2);
    assert.equal(attachRes.attachedPhotos, 4); // 2 photos attached to each of the 2 mango_999 rows!
    assert.deepEqual(attachRes.unmatchedFiles, ['unrelated_photo.svg']);

    const mangoItems = await (await fetch(`${base}/api/items?datasetId=${impExt.dataset.id}`, { headers: { Cookie: omer.cookie } })).json();
    assert.equal(mangoItems.items[0].images.length, 2);

    // 5. Bulk approve pre-labels + auto-split task assignment + notifications
    const pendingSleeve = mangoItems.items.find((i) => i.status === 'pending');
    const bulkApprove = await (
      await fetch(`${base}/api/bulk`, {
        method: 'POST',
        headers: { Cookie: omer.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve_suggestions', itemIds: [pendingSleeve.id] }),
      })
    ).json();
    assert.equal(bulkApprove.ok, true);
    assert.equal(bulkApprove.affected, 1);

    // Reset back to pending and auto-assign
    const bulkReset = await (
      await fetch(`${base}/api/bulk`, {
        method: 'POST',
        headers: { Cookie: omer.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset_pending', itemIds: [pendingSleeve.id] }),
      })
    ).json();
    assert.equal(bulkReset.affected, 1);

    const assignRes = await (
      await fetch(`${base}/api/assign`, {
        method: 'POST',
        headers: { Cookie: omer.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemIds: [pendingSleeve.id], assigneeUsername: 'mehmet', datasetId: impExt.dataset.id }),
      })
    ).json();
    assert.equal(assignRes.ok, true);

    const mehmetNotifs = await (await fetch(`${base}/api/notifications`, { headers: { Cookie: mehmet.cookie } })).json();
    assert.ok(mehmetNotifs.unreadCount >= 1);
    assert.ok(mehmetNotifs.notifications.some((n) => n.type === 'assigned'));

    // 6. QA Review mode (news-sentiment): Mehmet submits pending REC-101 -> in_review -> Omer rejects with feedback -> notification sent!
    const newsRec = (await (await fetch(`${base}/api/items?q=REC-101`, { headers: { Cookie: mehmet.cookie } })).json()).items[0];
    const subQa = await (
      await fetch(`${base}/api/submit`, {
        method: 'POST',
        headers: { Cookie: mehmet.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId: newsRec.id, value: { choice: 'Optimistic' } }),
      })
    ).json();
    assert.equal(subQa.item.qa_status, 'in_review');

    const rejQa = await (
      await fetch(`${base}/api/qa`, {
        method: 'POST',
        headers: { Cookie: omer.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId: newsRec.id, decision: 'reject', feedback: 'Check neutral framing.' }),
      })
    ).json();
    assert.equal(rejQa.item.qa_status, 'rejected');
    assert.equal(rejQa.item.status, 'pending');
    assert.equal(rejQa.item.qa_feedback, 'Check neutral framing.');

    const mehmetAfterRej = await (await fetch(`${base}/api/notifications`, { headers: { Cookie: mehmet.cookie } })).json();
    assert.ok(mehmetAfterRej.notifications.some((n) => n.type === 'qa_rejected'));

    // 7. Dual-Blind Consensus mode (support-triage): Mehmet & Selin disagree -> Disagreement -> Owner resolves!
    const supRec = (await (await fetch(`${base}/api/items?q=REC-104`, { headers: { Cookie: mehmet.cookie } })).json()).items[0];
    const vote1 = await (
      await fetch(`${base}/api/submit`, {
        method: 'POST',
        headers: { Cookie: mehmet.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId: supRec.id, value: { choices: ['Bug'] } }),
      })
    ).json();
    assert.equal(vote1.item.qa_status, 'in_review');

    // Blind check: Selin has NOT voted yet, so she shouldn't see Mehmet's vote
    const selinBefore = (await (await fetch(`${base}/api/items?q=REC-104`, { headers: { Cookie: selin.cookie } })).json()).items[0];
    assert.equal(selinBefore.submissions.length, 0);

    const vote2 = await (
      await fetch(`${base}/api/submit`, {
        method: 'POST',
        headers: { Cookie: selin.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId: supRec.id, value: { choices: ['Billing'] } }),
      })
    ).json();
    assert.equal(vote2.item.qa_status, 'disagreement');

    const resolved = await (
      await fetch(`${base}/api/submit`, {
        method: 'POST',
        headers: { Cookie: omer.cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId: supRec.id, value: { choices: ['Bug', 'Billing'] }, forceResolve: true }),
      })
    ).json();
    assert.equal(resolved.item.status, 'labeled');
    assert.equal(resolved.item.qa_status, 'approved');

    // 8. COCO JSON & YOLO exports on Visual Inspection dataset
    const cocoRes = await fetch(`${base}/api/export?format=coco`, { headers: { Cookie: omer.cookie } });
    assert.equal(cocoRes.status, 200);
    const cocoJson = await cocoRes.json();
    assert.ok(Array.isArray(cocoJson.images) && cocoJson.images.length >= 1);
    assert.ok(Array.isArray(cocoJson.annotations) && cocoJson.annotations.length >= 1);
    assert.ok(Array.isArray(cocoJson.categories) && cocoJson.categories.length >= 1);

    const yoloRes = await fetch(`${base}/api/export?format=yolo`, { headers: { Cookie: omer.cookie } });
    assert.equal(yoloRes.status, 200);
    const yoloTxt = await yoloRes.text();
    assert.ok(yoloTxt.includes('# Dataview YOLO Export'));
    assert.ok(yoloTxt.includes('0 '));

    // Cleanup uploaded test dataset
    await fetch(`${base}/api/datasets/${impExt.dataset.id}`, { method: 'DELETE', headers: { Cookie: omer.cookie } });
  } finally {
    server.close();
    store.close();
  }
});


test('v3: range assignment (0-300) including AI/imported rows + Workchat (channels, DMs, threads, reactions, pins, edit/delete, mentions, uploads)', async () => {
  const { server, store } = createApp({
    dbPath: ':memory:',
    password: 'secret-team-pass',
    autoSeedSample: true,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const loginAs = async (email) => {
    const res = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'secret-team-pass' }),
    });
    assert.equal(res.status, 200);
    return res.headers.get('set-cookie').split(';')[0];
  };

  try {
    const omerCookie = await loginAs('omer@dataview.local');
    const ayseCookie = await loginAs('ayse@dataview.local');
    const mehmetCookie = await loginAs('mehmet@dataview.local');

    // 1. Import AI-labeled rows & assign range 0..2 including AI/external rows to Mehmet!
    const aiCsv = [
      'photo_id,feature,label,status,annotator',
      'p1,color,red,approved,ai',
      'p2,color,blue,approved,ai',
      'p3,color,green,needs_review,ai',
    ].join('\n');
    const imp = await (
      await fetch(`${base}/api/import`, {
        method: 'POST',
        headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: 'ai-rows.csv', contentText: aiCsv, datasetName: 'AI Batch' }),
      })
    ).json();
    assert.equal(imp.inserted, 3);

    const rangeAssign = await (
      await fetch(`${base}/api/assign`, {
        method: 'POST',
        headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          datasetId: imp.dataset.id,
          rangeStart: 0,
          rangeEnd: 2,
          assigneeUsername: 'mehmet',
          scope: 'pending_and_ai',
        }),
      })
    ).json();
    assert.equal(rangeAssign.ok, true);
    assert.equal(rangeAssign.assignedCount, 2);

    const summary = await (
      await fetch(`${base}/api/datasets/${imp.dataset.id}/assignments`, { headers: { Cookie: omerCookie } })
    ).json();
    assert.equal(summary.summary.externalAiCount, 2);
    assert.equal(summary.summary.byAssignee[0].username, 'mehmet');
    assert.equal(summary.summary.byAssignee[0].count, 2);

    // 2. Text-based Team Board (Pano): everyone writes their own daily plan; Owner can add for anyone; Annotator cannot add on others
    const boardTasks = await (await fetch(`${base}/api/board/tasks`, { headers: { Cookie: omerCookie } })).json();
    assert.ok(boardTasks.lanes.length >= 5);
    const addOwn = await fetch(`${base}/api/board/tasks`, {
      method: 'POST',
      headers: { Cookie: mehmetCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ assigneeUsername: 'mehmet', text: 'Bugun 1-100 arasi etiketleme' }),
    });
    assert.equal(addOwn.status, 201);
    const createdTask = await addOwn.json();
    const addOtherBlocked = await fetch(`${base}/api/board/tasks`, {
      method: 'POST',
      headers: { Cookie: mehmetCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ assigneeUsername: 'omer', text: 'Unauthorized' }),
    });
    assert.equal(addOtherBlocked.status, 403);
    const markDone = await fetch(`${base}/api/board/tasks/${createdTask.id}`, {
      method: 'PATCH',
      headers: { Cookie: mehmetCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ isDone: true }),
    });
    assert.equal(markDone.status, 200);
    const delTask = await fetch(`${base}/api/board/tasks/${createdTask.id}`, {
      method: 'DELETE',
      headers: { Cookie: omerCookie },
    });
    assert.equal(delTask.status, 200);
  } finally {
    server.close();
    store.close();
  }
});


test('v5: SemVer Dataset Releases, Model Run Release Linking, API Keys, Audit Logs & Live MCP Server (stdio JSON-RPC)', async () => {
  const { server, store } = createApp({
    dbPath: ':memory:',
    password: 'secret-team-pass',
    autoSeedSample: true,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const loginAs = async (email) => {
    const res = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'secret-team-pass' }),
    });
    assert.equal(res.status, 200);
    return res.headers.get('set-cookie').split(';')[0];
  };

  try {
    const omerCookie = await loginAs('omer@dataview.local');
    const mehmetCookie = await loginAs('mehmet@dataview.local');

    // 1. Seeded realistic ML model runs are ranked by real ML metrics (Macro F1 / mAP50-95) and linked to v1.0
    const runsRes = await (await fetch(`${base}/api/models`, { headers: { Cookie: omerCookie } })).json();
    assert.ok(runsRes.runs.length >= 5);
    const deberta = runsRes.runs.find((r) => r.name.includes('DeBERTa'));
    const finbert = runsRes.runs.find((r) => r.name.includes('FinBERT'));
    const yolo = runsRes.runs.find((r) => r.name.includes('YOLOv8m'));
    assert.ok(deberta && finbert && yolo);
    assert.equal(deberta.releaseVersion, 'v1.0');
    assert.equal(deberta.primaryMetric.label, 'Macro F1');
    assert.equal(deberta.primaryMetric.value, 91.4);
    assert.ok(deberta.rankScore > finbert.rankScore);
    assert.equal(yolo.primaryMetric.label, 'mAP50-95');
    assert.equal(yolo.primaryMetric.value, 68.4);

    // 2. Leader-controlled SemVer Releases: Annotator blocked (403), Owner publishes v1.1 & v2.0 + immutable export
    const blockedRel = await fetch(`${base}/api/datasets/${deberta.datasetId}/releases`, {
      method: 'POST',
      headers: { Cookie: mehmetCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 'v1.1' }),
    });
    assert.equal(blockedRel.status, 403);

    const rel11 = await (
      await fetch(`${base}/api/datasets/${deberta.datasetId}/releases`, {
        method: 'POST',
        headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: 'v1.1', notes: 'QA refined' }),
      })
    ).json();
    assert.equal(rel11.ok, true);
    assert.equal(rel11.release.version, 'v1.1');

    const rel20 = await (
      await fetch(`${base}/api/datasets/${deberta.datasetId}/releases`, {
        method: 'POST',
        headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: '2', notes: 'Major schema expansion' }),
      })
    ).json();
    assert.equal(rel20.ok, true);
    assert.equal(rel20.release.version, 'v2.0');

    const expCsv = await fetch(`${base}/api/releases/${rel20.release.id}/export?format=csv`, {
      headers: { Cookie: omerCookie },
    });
    assert.equal(expCsv.status, 200);
    assert.ok((await expCsv.text()).includes('external_id'));

    // 3. Upload real Ultralytics YOLO results.csv -> auto-picks best epoch by mAP50-95!
    const yoloCsv = [
      'epoch,train/box_loss,metrics/precision(B),metrics/recall(B),metrics/mAP50(B),metrics/mAP50-95(B),val/box_loss',
      '1,1.42,0.61,0.58,0.64,0.41,1.12',
      '2,0.88,0.92,0.89,0.94,0.73,0.38',
      '3,0.82,0.90,0.87,0.92,0.70,0.41',
    ].join('\n');
    const upYolo = await (
      await fetch(`${base}/api/models`, {
        method: 'POST',
        headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          datasetId: yolo.datasetId,
          name: 'YOLOv11l-Custom',
          filename: 'results.csv',
          contentText: yoloCsv,
        }),
      })
    ).json();
    assert.equal(upYolo.ok, true);
    assert.equal(upYolo.run.sourceFormat, 'yolo_csv');
    assert.equal(upYolo.run.primaryMetric.label, 'mAP50-95');
    assert.equal(upYolo.run.primaryMetric.value, 73);
    assert.equal(upYolo.run.metrics.bestEpoch, 2);

    // 4. Upload real scikit-learn classification_report JSON linked to v2.0 release!
    const skReport = JSON.stringify({
      Optimistic: { precision: 0.95, recall: 0.94, 'f1-score': 0.945, support: 40 },
      Neutral: { precision: 0.91, recall: 0.92, 'f1-score': 0.915, support: 35 },
      accuracy: 0.933,
      'macro avg': { precision: 0.93, recall: 0.93, 'f1-score': 0.93, support: 75 },
    });
    const upSk = await (
      await fetch(`${base}/api/models`, {
        method: 'POST',
        headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          datasetId: deberta.datasetId,
          releaseId: rel20.release.id,
          name: 'RoBERTa-Large-FT',
          filename: 'report.json',
          contentText: skReport,
        }),
      })
    ).json();
    assert.equal(upSk.ok, true);
    assert.equal(upSk.run.releaseVersion, 'v2.0');
    assert.equal(upSk.run.sourceFormat, 'sklearn_json');
    assert.equal(upSk.run.primaryMetric.value, 93);
    assert.equal(upSk.run.metrics.perClass.length, 2);

    // 5. API Keys + Bearer auth + Audit Logs
    const createdKey = await (
      await fetch(`${base}/api/api-keys`, {
        method: 'POST',
        headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'MCP Test Key' }),
      })
    ).json();
    assert.equal(createdKey.ok, true);
    assert.ok(createdKey.key.startsWith('dv_live_'));

    const bearerMe = await (
      await fetch(`${base}/api/me`, {
        headers: { Authorization: `Bearer ${createdKey.key}` },
      })
    ).json();
    assert.equal(bearerMe.authenticated, true);
    assert.equal(bearerMe.user.username, 'omer');

    const audit = await (await fetch(`${base}/api/audit-logs`, { headers: { Cookie: omerCookie } })).json();
    assert.equal(audit.ok, true);
    assert.ok(audit.logs.some((l) => l.action === 'release_published'));
    assert.ok(audit.logs.some((l) => l.action === 'api_key_created'));

    // 6. Live stdio MCP Server test (mcp/dataview-mcp.mjs)
    const mcpPath = path.resolve(import.meta.dirname, '..', 'mcp', 'dataview-mcp.mjs');
    const mcpProc = spawn(process.execPath, [mcpPath], {
      env: { ...process.env, DATAVIEW_URL: base, DATAVIEW_API_KEY: createdKey.key },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const mcpLines = [];
    let mcpBuf = '';
    mcpProc.stdout.on('data', (chunk) => {
      mcpBuf += chunk.toString('utf8');
      const parts = mcpBuf.split('\n');
      mcpBuf = parts.pop();
      for (const p of parts) if (p.trim()) mcpLines.push(JSON.parse(p));
    });
    const sendRpc = (obj) => {
      mcpProc.stdin.write(`${JSON.stringify(obj)}\n`);
    };
    const waitForId = async (id) => {
      for (let i = 0; i < 60; i++) {
        const hit = mcpLines.find((m) => m.id === id);
        if (hit) return hit;
        await new Promise((r) => setTimeout(r, 30));
      }
      throw new Error(`Timed out waiting for MCP response id=${id}`);
    };
    try {
      sendRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
      const initRes = await waitForId(1);
      assert.equal(initRes.result.serverInfo.name, 'dataview-mcp');

      sendRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
      const listRes = await waitForId(2);
      assert.ok(listRes.result.tools.some((t) => t.name === 'batch_submit_labels'));

      sendRpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_datasets', arguments: {} } });
      const dsRes = await waitForId(3);
      assert.ok(!dsRes.result.isError);
      const parsedDs = JSON.parse(dsRes.result.content[0].text);
      assert.ok(parsedDs.length >= 4);
      assert.ok(parsedDs.some((d) => d.latestRelease === 'v2.0'));
    } finally {
      mcpProc.kill();
    }

    // Revoke API key -> Bearer auth immediately rejected
    const rev = await fetch(`${base}/api/api-keys/${createdKey.record.id}`, {
      method: 'DELETE',
      headers: { Cookie: omerCookie },
    });
    assert.equal(rev.status, 200);
    const revokedCheck = await (
      await fetch(`${base}/api/me`, { headers: { Authorization: `Bearer ${createdKey.key}` } })
    ).json();
    assert.equal(revokedCheck.authenticated, false);

    // 7. Direct per-record plain JPEG attach + GitHub SSRF guard
    const rec104 = (await (await fetch(`${base}/api/items?q=REC-104`, { headers: { Cookie: omerCookie } })).json()).items[0];
    const tinyImg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"></svg>').toString('base64');
    const directPhoto = await (
      await fetch(`${base}/api/items/${rec104.id}/photos`, {
        method: 'POST',
        headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: [{ filename: 'IMG_9921.jpg', contentBase64: tinyImg }] }),
      })
    ).json();
    assert.equal(directPhoto.ok, true);
    assert.equal(directPhoto.item.images.length, 1);

    const badGh = await fetch(`${base}/api/import-github`, {
      method: 'POST',
      headers: { Cookie: omerCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:8787/api/config' }),
    });
    assert.equal(badGh.status, 400);
  } finally {
    server.close();
    store.close();
  }
});

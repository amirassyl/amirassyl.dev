import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js/lib/zip-core-native.js';
import { FactoryQueue } from './factory.ts';
import { fallbackHelperStyle } from './helper-style.ts';
import { createPreviewUrl, readRelease, servePreview } from './helper-preview.ts';

async function archive(entries) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
  for (const [name, content, options] of entries) await writer.add(name, new TextReader(content), options);
  return Buffer.from(await writer.close()).toString('base64');
}

test('only authenticated completed releases issue scoped, expiring iframe previews', async () => {
  const id = crypto.randomUUID(), token = crypto.randomUUID();
  const zip = await archive([['index.html', '<p>Ready</p>'], ['next.html', '<p>Next</p>'], ['app.js', 'export default 1'], ['data.json', '{"value":1}']]);
  const db = new DatabaseSync(':memory:');
  const sql = { exec: (query, ...values) => db.prepare(query).all(...values) };
  const queue = new FactoryQueue({ storage: { sql } });
  const origin = 'https://example.com';
  const get = (path, headers = {}) => queue.fetch(new Request(origin + path, { headers }));
  const status = '/api/factory/runs/' + id;
  const chat = status + '?view=chat';
  const auth = { Authorization: 'Bearer ' + token };
  const iframe = { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'same-origin' };
  const script = { 'Sec-Fetch-Dest': 'script', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Site': 'cross-site' };
  try {
    sql.exec("INSERT INTO runs(id,token,idea,status,created,seen) VALUES(?,?,?,'running',?,?)",
      id, token, 'offline tracker', Date.now(), Date.now());
    assert.equal((await get(chat)).status, 404);
    assert.equal((await (await get(chat, auth)).json()).previewUrl, undefined);
    assert.equal(queue.update({ id, status: 'done', events: [], zip }, Date.now()).status, 200);
    assert.deepEqual(await (await get(status, auth)).json(), { status: 'done', events: [], review: null, error: null, download: true });
    const { previewUrl, download } = await (await get(chat, auth)).json();
    assert.equal(download, true);
    assert.ok(!previewUrl.includes(token));
    const base = previewUrl.slice(0, -'index.html'.length);
    const frame = await get(previewUrl, iframe);
    const html = await frame.text();
    assert.ok(html.startsWith('<p>Ready</p>'));
    assert.match(html, /helper-content-height/);
    const policy = frame.headers.get('Content-Security-Policy');
    assert.match(policy, /sandbox allow-scripts allow-forms;/);
    assert.ok(!policy.includes('allow-same-origin'));
    assert.ok(policy.includes('connect-src ' + origin + base + ';'));
    assert.ok(policy.includes("worker-src 'none'"));
    assert.ok(policy.includes("form-action 'none'"));
    assert.equal((await get(previewUrl, { ...iframe, 'Sec-Fetch-Dest': 'document' })).status, 403);
    const followLink = { ...iframe, 'Sec-Fetch-Site': 'cross-site' };
    for (const page of ['next.html', 'index.html']) {
      const next = await get(base + page, followLink);
      assert.equal(next.status, 200);
      assert.ok(next.headers.get('Content-Security-Policy').includes("frame-ancestors 'self'"));
      assert.equal((await get(base + page, { ...followLink, 'Sec-Fetch-Dest': 'document' })).status, 403);
    }
    assert.equal(await (await get(base + 'app.js', script)).text(), 'export default 1');
    assert.equal((await get(base + 'app.js', { ...script, 'Sec-Fetch-Site': 'same-origin' })).status, 403);
    assert.equal((await get(base + 'app.js', { ...script, 'Sec-Fetch-Dest': 'serviceworker' })).status, 403);
    const data = await get(base + 'data.json', { ...script, 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'cors', Origin: 'null' });
    assert.equal(data.headers.get('Access-Control-Allow-Origin'), 'null');
    assert.deepEqual(await data.json(), { value: 1 });
    assert.equal((await get(await createPreviewUrl(id, 'different key', Date.now()), iframe)).status, 404);
    assert.equal((await get(await createPreviewUrl(id, token, Date.now() - 60 * 60_000), iframe)).status, 404);
    assert.equal((await get(base + 'missing.css', script)).status, 404);
    assert.equal((await get(status + '/download', auth)).headers.get('Content-Type'), 'application/zip');
  } finally {
    db.close();
  }
});

test('invalid archives and nonregular files cannot become preview assets', async () => {
  assert.equal(await readRelease('bogus'), null);
  assert.equal(await readRelease(await archive([['link.html', 'index.html', { unixMode: 0o120777 }]])), null);
  assert.equal(await readRelease(await archive([['index.html', 'x'.repeat(3 * 1024 * 1024 + 1)]])), null);
});

test('a storage reference in an external script enables restoration on every page of its release', async () => {
  const id = crypto.randomUUID(), token = crypto.randomUUID(), now = Date.now();
  const path = await createPreviewUrl(id, token, now);
  const zip = await archive([
    ['index.html', '<!doctype html><script src="assets/main.mjs" type="module"></script>'],
    ['next.html', '<!doctype html><p>Next</p>'],
    ['assets/main.mjs', 'export const count = localStorage.getItem("count");'],
  ]);
  const release = await readRelease(zip);
  const headers = { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'cross-site' };
  for (const page of ['index.html', 'next.html']) {
    const request = new Request('https://example.com' + path.replace('index.html', page), { headers });
    const html = await (await servePreview(request, now, () => ({ status: 'done', token, zip }), async () => release)).text();
    assert.ok(html.startsWith('<!doctype html>'));
    assert.ok(html.includes('helper-storage-open'));
    assert.ok(html.includes('helper-content-height'));
  }
});

test('chat presentation supplies a baseline only for unstyled helpers', () => {
  assert.match(fallbackHelperStyle('<label>Minutes <input></label>'), /focus-visible/);
  assert.equal(fallbackHelperStyle('<link href="app.css" rel="stylesheet">'), '');
  assert.equal(fallbackHelperStyle('<STYLE>button {color:teal}</STYLE>'), '');
});

test('legacy and new standalone jobs preserve their wire shape; chat requests are idempotent within their surface', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    const sql = { exec: (q, ...v) => db.prepare(q).all(...v) };
    sql.exec(`CREATE TABLE runs (
      id TEXT PRIMARY KEY, creation_key TEXT UNIQUE, token TEXT NOT NULL, idea TEXT NOT NULL, status TEXT NOT NULL,
      created INTEGER NOT NULL, seen INTEGER NOT NULL, events TEXT NOT NULL DEFAULT '[]',
      review TEXT, decision TEXT, error TEXT, zip TEXT)`);
    const old = crypto.randomUUID(), oldKey = crypto.randomUUID() + crypto.randomUUID();
    sql.exec("INSERT INTO runs (id,creation_key,idea,token,status,created,seen) VALUES(?,?,?,?,'queued',?,?)",
      old, oldKey, 'existing', 'old-token', Date.now(), Date.now());
    const ctx = { storage: { sql } };
    const queue = new FactoryQueue(ctx);
    const post = (key, payload) => queue.fetch(new Request('https://example.org/api/factory/runs', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify(payload),
    }));
    const poll = async () => (await queue.poll({ activeId: null }, Date.now()).json()).job;
    assert.deepEqual(await poll(), { id: old, idea: 'existing' });
    assert.equal((await post(oldKey, { idea: 'existing' })).status, 202);
    assert.equal((await post(oldKey, { idea: 'existing', surface: 'ai-government-chat' })).status, 409);
    queue.update({ id: old, status: 'done', events: [] }, Date.now());
    const key = crypto.randomUUID() + crypto.randomUUID();
    const chat = { idea: 'tracker', surface: 'ai-government-chat' };
    assert.equal((await post(key, { idea: 'tracker', surface: 'unknown' })).status, 400);
    const created = await (await post(key, chat)).json();
    assert.deepEqual(await (await post(key, chat)).json(), created);
    assert.equal((await post(key, { idea: 'tracker' })).status, 409);
    assert.equal((await post(key, { ...chat, idea: 'calculator' })).status, 409);
    // Rehydrating the Durable Object must retain the marker without remigrating data.
    assert.deepEqual((await new FactoryQueue(ctx).poll({ activeId: null }, Date.now()).json()).job, { id: created.id, ...chat });
    queue.update({ id: created.id, status: 'done', events: [] }, Date.now());
    const next = await (await post(crypto.randomUUID() + crypto.randomUUID(), { idea: 'ordinary' })).json();
    assert.deepEqual(await poll(), { id: next.id, idea: 'ordinary' });
  } finally {
    db.close();
  }
});

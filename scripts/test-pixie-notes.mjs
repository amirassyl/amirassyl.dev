// Notes to Amir, end to end, with a real SQLite database and fake OpenAI and Telegram:
//     npm run test:pixie-notes
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(await mkdtemp(join(tmpdir(), 'pixie-notes-')), 'bundle.mjs');
await build({
  stdin: { contents: "export * from './worker/chat'; export * from './worker/notes'; export * from './worker/chat-log';", resolveDir: root, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'neutral', outfile: out, logLevel: 'error',
});
const { handleChat, handleNotes, handleChatLog } = await import(pathToFileURL(out));
const migrations = await Promise.all(['0001_pixie_chat_log', '0002_topics', '0003_friend_mode', '0004_notes'].map((name) => readFile(join(root, `migrations/${name}.sql`), 'utf8')));

const CHAT_ID = '42';
const SITE = 'https://amirassyl.dev';
let env, calls, modelSays, telegramUp, nextMessage;

beforeEach(() => {
  const db = new DatabaseSync(':memory:');
  migrations.forEach((sql) => db.exec(sql));
  const d1 = {
    prepare: (sql) => {
      const make = (values) => ({
        bind: (...v) => make(v),
        run: async () => db.prepare(sql).run(...values),
        first: async () => db.prepare(sql).get(...values) ?? null,
        all: async () => ({ results: db.prepare(sql).all(...values) }),
      });
      return make([]);
    },
  };
  env = { CHAT_LOG: d1, db, CHAT_LOG_PASSWORD: 'pw', OPENAI_API_KEY: 'k', PIXIE_BOT_TOKEN: 'tok', PIXIE_CHAT_ID: CHAT_ID, ASSETS: { fetch: async () => new Response('facts') } };
  calls = [];
  telegramUp = true;
  nextMessage = 100;
});

globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  if (String(url).startsWith('https://api.telegram.org/')) {
    calls.push({ method: String(url).split('/').at(-1), ...body });
    if (!telegramUp) return Response.json({ ok: false, description: 'down' }, { status: 500 });
    return Response.json({ ok: true, result: { message_id: nextMessage++ } });
  }
  if (!body.stream) return new Response('', { status: 500 }); // topic tagging: not needed here
  // Tiny pieces, so tags arrive split across chunks as they do for real.
  const events = modelSays.match(/[\s\S]{1,3}/g).map((delta) => `data: ${JSON.stringify({ type: 'response.output_text.delta', delta })}\n\n`);
  return new Response(new ReadableStream({ start(c) { events.forEach((e) => c.enqueue(new TextEncoder().encode(e))); c.close(); } }));
};

const post = (path, body, headers = { Origin: SITE }) =>
  new Request(SITE + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': headers.ip ?? '1.1.1.1', ...headers }, body: JSON.stringify(body) });
const chat = async (says, { conversation = 'tab-aaaaaaaaaaaaaaaa', text = 'tell amir hi', ip } = {}) => {
  modelSays = says;
  const pending = [];
  const response = await handleChat(post('/api/chat', { messages: [{ role: 'user', text }], meta: { conversation } }, { Origin: SITE, ...(ip ? { ip } : {}) }), env, { waitUntil: (p) => pending.push(p) });
  const reply = await response.text();
  await Promise.all(pending);
  return { reply, note: response.headers.get('X-Pixie-Note') };
};
const hookSecret = async () => {
  await handleChatLog(new Request(`${SITE}/pixie-log/telegram`, { headers: { Authorization: `Basic ${btoa('a:pw')}` } }), env);
  return calls.find((c) => c.method === 'setWebhook').secret_token;
};
const fromAmir = async (message, secret) =>
  handleNotes(post('/api/pixie/telegram', { message: { message_id: 900, from: { id: 42 }, chat: { id: 42 }, ...message } }, { 'X-Telegram-Bot-Api-Secret-Token': secret }), env);
const replies = async (conversation = 'tab-aaaaaaaaaaaaaaaa') => (await (await handleNotes(post('/api/pixie/replies', { conversation }), env)).json()).replies;
const notes = () => calls.filter((c) => c.method === 'sendMessage' && c.text.startsWith('💌'));

test('a note is sent and taken out of the reply', async () => {
  const { reply, note } = await chat('[ok][note]From Dana: hi[/note]Sent!! :)');
  assert.equal(reply, 'Sent!! :)');
  assert.equal(note, 'sent');
  assert.equal(notes().length, 1);
  assert.match(notes()[0].text, /From Dana: hi/);
  assert.equal(notes()[0].chat_id, CHAT_ID);
  assert.equal(env.db.prepare('SELECT reply FROM messages').get().reply, 'Sent!! :)');
});

test('ordinary replies are untouched, including ones that start with a bracket', async () => {
  for (const reply of ['Heyy', '[my CV](/resume)', '[no', 'x']) assert.deepEqual(await chat(`[ok]${reply}`), { reply, note: null });
  assert.equal(calls.length, 0);
});

test('site actions: only known ones reach the browser, and the tag never shows', async () => {
  env.ASSETS = { fetch: async () => new Response('### Fixie\nPage: /projects/fixie (has a demo video)\n### SWE\nPage: /projects/swe-factory') };
  const action = async (says) => {
    modelSays = says;
    const response = await handleChat(post('/api/chat', { messages: [{ role: 'user', text: 'x' }] }), env, { waitUntil() {} });
    assert.equal(await response.text(), 'Ok!');
    return response.headers.get('X-Pixie-Action');
  };
  assert.equal(await action('[ok][do:night]Ok!'), 'night');
  assert.equal(await action('[ok][do:open /projects/swe-factory/]Ok!'), 'open /projects/swe-factory');
  assert.equal(await action('[ok][do:open /projects/fixie] Ok!'), 'open /projects/fixie');
  assert.equal(await action('[ok][do:play /projects/fixie]Ok!'), 'play /projects/fixie');
  for (const bad of ['play /projects/swe-factory', 'open /projects/swe', 'open //evil.test', 'open https://evil.test', 'open /pixie-log', 'explode'])
    assert.equal(await action(`[ok][do:${bad}]Ok!`), null, bad);
  assert.equal(await action('[rude][do:night]Ok!'), null);
});

test('faces: only known ones, after the other tags, and never shown as text', async () => {
  const face = async (says) => {
    modelSays = says;
    const response = await handleChat(post('/api/chat', { messages: [{ role: 'user', text: 'x' }] }), env, { waitUntil() {} });
    assert.equal(await response.text(), 'Ok!');
    return [response.headers.get('X-Pixie-Face'), response.headers.get('X-Pixie-Action')];
  };
  assert.deepEqual(await face('[ok][face:happy]Ok!'), ['happy', null]);
  assert.deepEqual(await face('[ok][do:night][face:touched] Ok!'), ['touched', 'night']);
  assert.deepEqual(await face('[ok][face:evil]Ok!'), [null, null]);
  assert.deepEqual(await face('[rude][face:happy]Ok!'), [null, null]);
});

test('buttons: up to three short ones, in any alphabet, never shown as text', async () => {
  const offers = async (says) => {
    modelSays = says;
    const response = await handleChat(post('/api/chat', { messages: [{ role: 'user', text: 'x' }] }), env, { waitUntil() {} });
    assert.equal(await response.text(), 'Ok!');
    return JSON.parse(decodeURIComponent(response.headers.get('X-Pixie-Try') ?? '[]'));
  };
  assert.deepEqual(await offers('[ok][face:happy][try:Play the demo | "Lights off"|a|b]Ok!'), ['Play the demo', 'Lights off', 'a']);
  assert.deepEqual(await offers('[ok][try:Покажи проекты|Сәлем]Ok!'), ['Покажи проекты', 'Сәлем']);
  assert.deepEqual(await offers(`[ok][try:${'x'.repeat(25)}| ]Ok!`), []);
  assert.deepEqual(await offers('[rude][try:Hi]Ok!'), []);
});

test('if Telegram fails he says so, in the visitor\'s language', async () => {
  telegramUp = false;
  assert.match((await chat('[ok][note]hi[/note]Sent!!')).reply, /didn't go through/);
  assert.match((await chat('[ok][note]hi[/note]Sent!!', { text: 'передай привет' })).reply, /не отправилось/);
});

test('an unfinished note is not sent, and neither is one from a rude message', async () => {
  assert.match((await chat('[ok][note]From Dana: hi')).reply, /didn't go through/);
  assert.equal((await chat('[rude][note]ugh[/note]Nope')).note, null);
  assert.equal(notes().length, 0);
});

test('daily limits hold per tab and per IP', async () => {
  for (let i = 0; i < 5; i++) await chat('[ok][note]hi[/note]Sent!!');
  assert.equal(notes().length, 3);
  for (let i = 0; i < 5; i++) await chat('[ok][note]hi[/note]Sent!!', { conversation: `tab-bbbbbbbbbbbbbbb${i}` });
  assert.equal(notes().length, 5);
  await chat('[ok][note]hi[/note]Sent!!', { conversation: 'tab-cccccccccccccccc', ip: '2.2.2.2' });
  assert.equal(notes().length, 6);
});

test("Amir's reply reaches only that visitor, once", async () => {
  await chat('[ok][note]hi[/note]Sent!!');
  const reply_to_message = { message_id: 100 };
  const secret = await hookSecret();
  assert.equal((await fromAmir({ text: 'yo', reply_to_message }, secret)).status, 200);
  await fromAmir({ text: 'yo', reply_to_message }, secret); // Telegram repeats a webhook call
  assert.deepEqual(await replies('tab-zzzzzzzzzzzzzzzz'), []);
  assert.deepEqual(await replies(), ['yo']);
  assert.deepEqual(await replies(), []);
  assert.deepEqual(calls.filter((c) => c.method === 'setMessageReaction').map((c) => c.reaction[0].emoji), ['👀', '👀', '👌']);
});

test('strangers and forged webhook calls are ignored', async () => {
  await chat('[ok][note]hi[/note]Sent!!');
  const reply_to_message = { message_id: 100 };
  assert.equal((await fromAmir({ text: 'x', reply_to_message }, 'wrong')).status, 403);
  await fromAmir({ text: 'x', reply_to_message, from: { id: 7 }, chat: { id: 7 } }, await hookSecret());
  assert.deepEqual(await replies(), []);
  assert.equal((await handleNotes(post('/api/pixie/replies', { conversation: 'tab-aaaaaaaaaaaaaaaa' }, { Origin: 'https://evil.test' }), env)).status, 403);
  assert.equal((await handleNotes(post('/api/pixie/replies', { conversation: 'short' }), env)).status, 400);
});

test('without the secrets, notes are off and the setup page needs the password', async () => {
  delete env.PIXIE_BOT_TOKEN;
  assert.match((await chat('[ok][note]hi[/note]Sent!!')).reply, /didn't go through/);
  assert.equal((await handleNotes(post('/api/pixie/replies', {}), env)).status, 404);
  assert.equal((await handleChatLog(new Request(`${SITE}/pixie-log/telegram`), env)).status, 401);
  assert.equal(calls.length, 0);
});

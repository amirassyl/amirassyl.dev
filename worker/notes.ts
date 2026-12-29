// Notes to the real Amir. When a visitor asks Pixel Amir to tell Amir something, the reply
// starts with [note]...[/note]; worker/chat.ts takes that out and sends it here, to Amir's
// Telegram bot. If Amir answers the bot's message with Telegram's Reply, his words show up
// in the visitor's chat while their tab is open.
//
// Off until both Worker secrets exist: PIXIE_BOT_TOKEN (from @BotFather) and PIXIE_CHAT_ID
// (Amir's Telegram user ID). After setting them, open /pixie-log/telegram once to connect
// the bot to this site.
import type { ChatLogEnv } from './chat-log';

export interface NotesEnv extends ChatLogEnv {
  PIXIE_BOT_TOKEN?: string;
  PIXIE_CHAT_ID?: string;
}

const MAX_NOTE = 800;
const MAX_REPLY = 1000;
// Per 24 hours, so nobody can flood Amir's phone.
const LIMITS = { conversation: 3, ip: 5, everyone: 40 };
const HOOK_PATH = '/api/pixie/telegram';
const CONVERSATION = /^[a-z0-9_-]{16,64}$/i; // random per tab: knowing it is what lets a tab read its replies

export const notesOn = (env: NotesEnv) => Boolean(env.CHAT_LOG && env.PIXIE_BOT_TOKEN && env.PIXIE_CHAT_ID);

async function telegram<T>(env: NotesEnv, method: string, body: object): Promise<T | null> {
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.PIXIE_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    const data = (await response.json()) as { ok: boolean; result: T; description?: string };
    if (data.ok) return data.result;
    console.error('telegram error', method, data.description);
  } catch (error) {
    console.error('telegram error', method, (error as Error).name); // never the URL: it holds the token
  }
  return null;
}

// Send one note. True only if Telegram accepted it, so Pixel Amir never claims a note was sent when it wasn't.
export async function sendNote(env: NotesEnv, request: Request, conversation: string | undefined, note: string): Promise<boolean> {
  const text = note.trim().slice(0, MAX_NOTE);
  if (!notesOn(env) || !text || !conversation || !CONVERSATION.test(conversation)) return false;
  const db = env.CHAT_LOG!;
  const ip = request.headers.get('CF-Connecting-IP');
  try {
    const dayAgo = new Date(Date.now() - 24 * 3600e3).toISOString();
    const sent = await db
      .prepare('SELECT COUNT(*) AS everyone, SUM(conversation = ?) AS conversation, SUM(ip = ?) AS ip FROM notes WHERE ts > ?')
      .bind(conversation, ip, dayAgo)
      .first<Record<keyof typeof LIMITS, number | null>>();
    if ((Object.keys(LIMITS) as (keyof typeof LIMITS)[]).some((key) => (sent?.[key] ?? 0) >= LIMITS[key])) {
      console.warn('notes: daily limit reached');
      return false;
    }
    // Saved before sending: if Telegram fails, the note still counts and isn't lost.
    const row = await db
      .prepare('INSERT INTO notes (ts, conversation, ip, text) VALUES (?, ?, ?, ?) RETURNING id')
      .bind(new Date().toISOString(), conversation, ip, text)
      .first<{ id: number }>();
    const message = await telegram<{ message_id: number }>(env, 'sendMessage', {
      chat_id: env.PIXIE_CHAT_ID,
      text: `💌 A note from your site\n\n${text}\n\nReply to this message to answer in their chat.`,
      link_preview_options: { is_disabled: true },
    });
    if (!message || !row) return false;
    await db.prepare('UPDATE notes SET telegram_message_id = ? WHERE id = ?').bind(message.message_id, row.id).run();
    return true;
  } catch (error) {
    console.error('notes: sending failed', String(error));
    return false;
  }
}

export async function handleNotes(request: Request, env: NotesEnv): Promise<Response> {
  if (!notesOn(env)) return new Response(null, { status: 404 });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  const { pathname } = new URL(request.url);
  if (pathname === HOOK_PATH) return fromTelegram(request, env);
  if (pathname === '/api/pixie/replies') return repliesFor(request, env);
  return new Response(null, { status: 404 });
}

// The secret Telegram sends with every webhook call, derived from the bot token so there's nothing extra to store.
async function hookSecret(env: NotesEnv): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`pixie-webhook:${env.PIXIE_BOT_TOKEN}`));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

interface Update {
  message?: { message_id: number; text?: string; from?: { id: number }; chat: { id: number }; reply_to_message?: { message_id: number } };
}

// Amir wrote to the bot. Only a Reply to one of the notes goes to a visitor.
async function fromTelegram(request: Request, env: NotesEnv): Promise<Response> {
  if (request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== (await hookSecret(env))) return new Response(null, { status: 403 });
  const { message } = ((await request.json().catch(() => null)) ?? {}) as Update;
  const done = new Response(null, { status: 200 });
  // Anyone can find a bot and message it: ignore everyone but Amir.
  if (!message || String(message.from?.id) !== env.PIXIE_CHAT_ID || String(message.chat.id) !== env.PIXIE_CHAT_ID) return done;
  const answer = (text: string) =>
    telegram(env, 'sendMessage', { chat_id: env.PIXIE_CHAT_ID, text, reply_parameters: { message_id: message.message_id } });
  if (!message.text) {
    await answer('I can only pass on text.');
    return done;
  }
  const note = message.reply_to_message
    ? await env.CHAT_LOG!.prepare('SELECT conversation FROM notes WHERE telegram_message_id = ?')
        .bind(message.reply_to_message.message_id)
        .first<{ conversation: string }>()
    : null;
  if (!note) {
    await answer('Notes from your site land here. To answer one, use Reply on that note.');
    return done;
  }
  await env.CHAT_LOG!.prepare('INSERT OR IGNORE INTO note_replies (telegram_message_id, ts, conversation, text) VALUES (?, ?, ?, ?)')
    .bind(message.message_id, new Date().toISOString(), note.conversation, message.text.slice(0, MAX_REPLY))
    .run();
  await react(env, message.message_id, '👀');
  return done;
}

// 👀 = waiting for the visitor's tab, 👌 = it's on their screen.
const react = (env: NotesEnv, message_id: number, emoji: string) =>
  telegram(env, 'setMessageReaction', { chat_id: env.PIXIE_CHAT_ID, message_id, reaction: [{ type: 'emoji', emoji }] });

// A visitor's tab asks for Amir's replies. Each one is handed over once.
async function repliesFor(request: Request, env: NotesEnv): Promise<Response> {
  const origin = request.headers.get('Origin');
  if (!origin || new URL(origin).host !== new URL(request.url).host) return new Response(null, { status: 403 });
  const { conversation } = ((await request.json().catch(() => null)) ?? {}) as { conversation?: unknown };
  if (typeof conversation !== 'string' || !CONVERSATION.test(conversation)) return new Response(null, { status: 400 });
  const { results } = await env.CHAT_LOG!.prepare(
    'UPDATE note_replies SET delivered = ? WHERE conversation = ? AND delivered IS NULL RETURNING telegram_message_id AS id, text',
  )
    .bind(new Date().toISOString(), conversation)
    .all<{ id: number; text: string }>();
  results.sort((a, b) => a.id - b.id);
  await Promise.all(results.map(({ id }) => react(env, id, '👌')));
  return Response.json({ replies: results.map(({ text }) => text) }, { headers: { 'Cache-Control': 'no-store' } });
}

// /pixie-log/telegram (behind the log's password): point the bot at this site and send a test message.
export async function connectTelegram(request: Request, env: NotesEnv): Promise<string> {
  if (!notesOn(env)) return 'Set the Worker secrets PIXIE_BOT_TOKEN and PIXIE_CHAT_ID first.';
  const url = new URL(HOOK_PATH, request.url).toString();
  const hooked = await telegram(env, 'setWebhook', { url, secret_token: await hookSecret(env), allowed_updates: ['message'] });
  if (!hooked) return 'Telegram refused the webhook. Check PIXIE_BOT_TOKEN.';
  const test = await telegram(env, 'sendMessage', { chat_id: env.PIXIE_CHAT_ID, text: 'Connected! Notes from amirassyl.dev will land here.' });
  return test ? 'Connected. Check Telegram for a test message.' : "Webhook set, but the test message failed. Press Start in the bot's chat and check PIXIE_CHAT_ID, then reload.";
}

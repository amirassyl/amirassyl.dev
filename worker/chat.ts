// POST /api/chat: Pixel Amir's replies, streamed as plain text.
//
// The browser sends the last few messages; this sends them to OpenAI with Pixel
// Amir's system prompt and passes the reply back piece by piece, so the bubble
// can type it out as it arrives. The API key stays here, never in the browser.
//
// Pixel Amir fights back (Figma "Pixel Amir fights back · 4 levels"): every reply
// starts with a tone tag ([ok] / [rude] / [hostile]) that is stripped here and
// passed on in the X-Pixie-Tone header. The browser counts strikes; on the third
// strike, or anything hostile, he goes quiet and this visitor is locked out for 2 min.
//
// Every message is saved to the chat log (worker/chat-log.ts) with the reply and
// what the request says about the sender; the chat note tells visitors this.
import { site } from '../src/data/site';
import { stickers } from './twin-stickers';
import { rightNow, systemPrompt } from './twin-prompt';
import { logChat, readMeta, teeReply, type Waiter } from './chat-log';
import { notesOn, sendNote, type NotesEnv } from './notes';

export interface ChatEnv extends NotesEnv {
  ASSETS: { fetch(request: Request | string): Promise<Response> };
  OPENAI_API_KEY?: string;
  GEMINI_API_KEY?: string; // still used by the AI Government project (worker/government.ts)
  CHAT_VISITOR_LIMIT?: RateLimiter;
  CHAT_SITE_LIMIT?: RateLimiter;
  FRIEND_PHRASES?: string; // secret: comma-separated nicknames that turn on friend mode
}

interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

type Turn = { role: 'user' | 'model'; text: string };

const MODEL = 'gpt-6.2-sol'; // Pixel Amir names it when asked: keep aboutPixie in twin-prompt.ts in step
const OPENAI_URL = 'https://api.openai.com/v1/responses';
const MAX_TURNS = 24; // only the end of a long chat is sent, which keeps each request small
const MAX_CHARS = 500; // per visitor message, same as the input's maxlength
const MAX_REPLY_CHARS = 1200; // per earlier reply of his, so a longer one isn't cut mid-link

// Replies the bubble shows when OpenAI can't answer. The browser picks one by status code.
const SLOW_DOWN = 429; // this visitor is sending too fast
const NO_REPLY = 502; // OpenAI answered with nothing, twice
const SLEEPING = 503; // the site-wide limit was hit, or OpenAI refused (credit or key spend limit used up)
const IGNORING = 423; // he turned his back: the 2-minute lockout after strike 3 or a hostile message
const LOCK_SECONDS = 120;
const FACES = ['happy', 'touched', 'sad', 'surprised']; // drawn in public/twin.js
const ATTEMPTS = 2; // a reply can end with no text; one retry usually fixes it

export async function handleChat(request: Request, env: ChatEnv, ctx?: Waiter): Promise<Response> {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });

  // Only the site's own pages may call this.
  const origin = request.headers.get('Origin');
  if (!origin || new URL(origin).host !== new URL(request.url).host) return new Response(null, { status: 403 });

  const payload = await request.json().catch(() => null);
  const turns = readTurns(payload);
  if (!turns) return new Response(null, { status: 400 });
  const strikes = readStrikes(payload);
  const meta = readMeta(payload);
  const friend = isFriend(payload, env.FRIEND_PHRASES);
  const message = turns.at(-1)?.text;
  // Every outcome below is logged, including the ones with no reply.
  const record = (status: number, tone?: string, reply?: string) =>
    logChat(env, ctx, request, meta, { status, tone, strikes, message, reply, friend });

  if (!env.OPENAI_API_KEY) {
    console.error('chat: OPENAI_API_KEY is missing or empty');
    record(SLEEPING);
    return new Response(null, { status: SLEEPING });
  }

  const visitor = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  // The widget generates UUIDs, with a numeric fallback for older browsers.
  const conversation = meta.conversation && /^[a-z0-9_-]+$/i.test(meta.conversation) ? meta.conversation : undefined;
  const lockedFor = conversation ? await secondsLocked(request, conversation) : 0;
  if (lockedFor > 0) {
    record(IGNORING);
    return ignoring(lockedFor);
  }
  if (env.CHAT_VISITOR_LIMIT && !(await env.CHAT_VISITOR_LIMIT.limit({ key: visitor })).success) {
    record(SLOW_DOWN);
    return new Response(null, { status: SLOW_DOWN });
  }
  if (env.CHAT_SITE_LIMIT && !(await env.CHAT_SITE_LIMIT.limit({ key: 'all' })).success) {
    console.warn('chat: site-wide rate limit hit');
    record(SLEEPING);
    return new Response(null, { status: SLEEPING });
  }

  const [siteFacts, personal, messagePool, friendFacts] = await Promise.all([
    env.ASSETS.fetch(new URL('/twin/facts.txt', request.url).toString()).then((r) => r.text()),
    privateNote(env, 'personal_facts'),
    privateNote(env, 'message_pool'),
    friend ? privateNote(env, 'friend_facts') : undefined,
  ]);

  // The system prompt goes first and never changes, so OpenAI can cache it (cached input is 20x cheaper).
  const body = JSON.stringify({
    model: MODEL,
    instructions: systemPrompt(`${siteFacts}\n${personal}`, { friendFacts, messagePool, canSendNotes: notesOn(env) && Boolean(conversation) }),
    input: [
      ...turns.map((turn) => ({ role: turn.role === 'model' ? 'assistant' : 'user', content: turn.text })),
      { role: 'developer', content: `${rightNow(meta.page)}${themeNow(payload)}\nStrikes this visitor already has: ${strikes}.` },
    ],
    max_output_tokens: 1024,
    reasoning: { effort: 'low' }, // this model rejects 'none'; low keeps replies quick
    store: false, // don't keep visitors' chats on OpenAI's side
    stream: true,
  });

  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const upstream = await fetch(OPENAI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.OPENAI_API_KEY}` },
      body,
    });
    if (!upstream.ok || !upstream.body) {
      // Out of credit, over the key's spend limit, or OpenAI is down: retrying won't help.
      console.error('openai error', upstream.status, await upstream.text().catch(() => ''));
      record(SLEEPING);
      return new Response(null, { status: SLEEPING });
    }
    const { tone, sticker, rest: tagged } = await readTone(upstream.body.pipeThrough(new TextDecoderStream()).pipeThrough(sseToText()));
    // Third strike or a hostile message: no comeback (don't feed it), just the lockout.
    if (tone === 'hostile' || (tone === 'rude' && strikes >= 2)) {
      await tagged.cancel();
      if (conversation) await lock(request, conversation);
      record(IGNORING, tone);
      return ignoring(LOCK_SECONDS);
    }
    // A note for the real Amir is sent before the visitor sees the reply, so "sent!!" is only ever said when it's true.
    const { inside: note, rest: noted } = await readTag(tagged, '[note]', '[/note]');
    const { inside: asked, rest: acted } = await readTag(noted, '[do:', ']');
    const { inside: feeling, rest: faced } = await readTag(acted, '[face:', ']');
    const { inside: offered, rest } = await readTag(faced, '[try:', ']');
    const offers = tone === 'ok' ? readOffers(offered) : [];
    const face = tone === 'ok' && feeling && FACES.includes(feeling) ? feeling : '';
    const action = tone === 'ok' ? allowedAction(asked, siteFacts) : '';
    const sent = note !== undefined && tone === 'ok' && (await sendNote(env, request, conversation, note));
    if (note !== undefined && !sent) await rest.cancel();
    const reply = note !== undefined && !sent ? textStream(noteFailed(message ?? '')) : await startedReply(rest);
    if (reply) {
      const recentSticker = turns.slice(-4).some((turn) => turn.role === 'model' && turn.text.startsWith('[sent sticker: '));
      const selected = tone === 'ok' && !recentSticker && Object.hasOwn(stickers, sticker) ? sticker : '';
      const logged = teeReply(reply, ctx, (text) => {
        const description = selected ? `[sent sticker: ${selected}] ${text}` : text;
        return logChat(env, undefined, request, meta, { status: 200, tone, strikes, message, reply: description, friend });
      });
      return new Response(logged.pipeThrough(new TextEncoderStream()), {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Pixie-Tone': tone,
          ...(offers.length ? { 'X-Pixie-Try': encodeURIComponent(JSON.stringify(offers)) } : {}),
          ...(face ? { 'X-Pixie-Face': face } : {}),
          ...(action ? { 'X-Pixie-Action': action } : {}),
          ...(sent ? { 'X-Pixie-Note': 'sent' } : {}),
          ...(selected ? { 'X-Pixie-Sticker': selected } : {}),
        },
      });
    }
  }
  record(NO_REPLY);
  return new Response(null, { status: NO_REPLY });
}

type Tone = 'ok' | 'rude' | 'hostile';
const TONE_TAG = /^\s*\[(ok|rude|hostile)(?::([^\]\r\n]{0,40}))?\]\s*/i;

// Read the tone tag off the front of the reply. Returns the tone and the rest of the
// text, without the tag. A reply with no tag counts as ok.
async function readTone(text: ReadableStream<string>): Promise<{ tone: Tone; sticker: string; rest: ReadableStream<string> }> {
  const reader = text.getReader();
  let head = '';
  let done = false;
  // Bound the lookahead even when a malformed response omits the closing bracket.
  while (!done && head.length < 64 && !head.includes(']')) {
    const next = await reader.read();
    if (next.done) done = true;
    else head += next.value;
  }
  const match = head.match(TONE_TAG);
  const tone = (match?.[1].toLowerCase() ?? 'ok') as Tone;
  // Spaces or a line break after the tag aren't part of the reply.
  let leftover = (match ? head.slice(match[0].length) : head).trimStart();
  let started = leftover.length > 0;
  const rest = new ReadableStream<string>({
    start(controller) {
      if (leftover) controller.enqueue(leftover);
      if (done) controller.close();
    },
    async pull(controller) {
      for (;;) {
        const { value, done: finished } = await reader.read();
        if (finished) return controller.close();
        leftover = started ? value : value.trimStart();
        if (!leftover) continue;
        started = true;
        return controller.enqueue(leftover);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return { tone, sticker: match?.[2] ?? '', rest };
}

// Take one tag off the front of the reply, e.g. [note]...[/note] or [do:night]. `inside` is
// undefined when the reply doesn't start with it, and '' when it was never closed.
async function readTag(text: ReadableStream<string>, open: string, close: string): Promise<{ inside?: string; rest: ReadableStream<string> }> {
  const reader = text.getReader();
  let head = '';
  let done = false;
  const more = async () => {
    const next = await reader.read();
    if (next.done) done = true;
    else head += next.value;
  };
  while (!done && head.length < open.length && open.startsWith(head)) await more();
  let inside: string | undefined;
  if (head.startsWith(open)) {
    while (!done && !head.includes(close, open.length)) await more();
    const end = head.indexOf(close, open.length);
    inside = end < 0 ? '' : head.slice(open.length, end).trim();
    head = end < 0 ? '' : head.slice(end + close.length).trimStart();
  }
  let started = inside === undefined || head.length > 0;
  const rest = new ReadableStream<string>({
    start(controller) {
      if (head) controller.enqueue(head);
      if (done) controller.close();
    },
    async pull(controller) {
      for (;;) {
        const { value, done: finished } = await reader.read();
        if (finished) return controller.close();
        const piece = started ? value : value.trimStart();
        if (!piece) continue;
        started = true;
        return controller.enqueue(piece);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return { inside, rest };
}

// Things he suggests the visitor says next, shown as buttons: "a | b", at most three short ones.
function readOffers(offered = ''): string[] {
  const offers = offered.split('|').map((text) => text.trim().replace(/^["“«]+|["”»]+$/g, '')).filter((text) => text && text.length <= 40);
  return [...new Set(offers)].slice(0, 3);
}

// What he may do on the site when a visitor asks: only these words, and only pages that exist.
function allowedAction(action: string | undefined, siteFacts: string): string {
  if (!action) return '';
  if (['night', 'day', 'sound on', 'sound off'].includes(action)) return action;
  const [, verb, path] = action.match(/^(open|play) (\/[a-z0-9/-]*)$/) ?? [];
  if (!verb) return '';
  const page = path.replace(/\/+$/, '') || '/';
  const facts = `${siteFacts}\n`;
  if (verb === 'play') return facts.includes(`\nPage: ${page} (has a demo video)\n`) ? `play ${page}` : '';
  const known = ['/', '/projects', '/blog', '/videos', '/resume'].includes(page) || facts.includes(`\nPage: ${page}\n`) || facts.includes(`\nPage: ${page} (`);
  return known ? `open ${page}` : '';
}

function textStream(text: string): ReadableStream<string> {
  return new ReadableStream<string>({
    start(controller) {
      controller.enqueue(text);
      controller.close();
    },
  });
}

// Said instead of the model's "sent!!" when the note didn't go out.
function noteFailed(message: string): string {
  if (/[әғқңөұүһі]/i.test(message)) return `Ой, жіберілмей қалды😭\nМаған жазшы: ${site.email}`;
  if (/[а-яё]/i.test(message)) return `Ой, не отправилось😭\nЛучше напиши мне на почту: ${site.email}`;
  return `Ahh it didn't go through😭\nBetter email me: ${site.email}`;
}

// Use the same tab-scoped conversation ID as the browser. IPs can be shared.
interface EdgeCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}
const edgeCache = (): EdgeCache | undefined => (globalThis as { caches?: { default?: EdgeCache } }).caches?.default;
const lockKey = (request: Request, conversation: string) => new Request(new URL(`/__pixie-conversation-lock/${conversation}`, request.url).toString());

async function lock(request: Request, conversation: string): Promise<void> {
  const until = Date.now() + LOCK_SECONDS * 1000;
  await edgeCache()?.put(
    lockKey(request, conversation),
    new Response(String(until), { headers: { 'Cache-Control': `max-age=${LOCK_SECONDS}` } }),
  );
}

async function secondsLocked(request: Request, conversation: string): Promise<number> {
  const hit = await edgeCache()?.match(lockKey(request, conversation));
  if (!hit) return 0;
  const until = Number(await hit.text());
  return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

function ignoring(seconds: number): Response {
  return new Response(null, { status: IGNORING, headers: { 'Retry-After': String(seconds), 'Cache-Control': 'no-store' } });
}

// Whether the site is in night or day mode, so he never offers the one they already have.
function themeNow(body: unknown): string {
  const theme = (body as { theme?: unknown } | null)?.theme;
  return theme === 'dark' ? ' The site is in night mode.' : theme === 'light' ? ' The site is in day mode.' : '';
}

// How many strikes the browser says this visitor has (0, 1 or 2).
function readStrikes(body: unknown): number {
  const strikes = Number((body as { strikes?: unknown } | null)?.strikes);
  return Number.isInteger(strikes) ? Math.min(Math.max(strikes, 0), 2) : 0;
}

// Wait for the first piece of text before answering the browser, so an empty
// reply can still be retried. Returns null if the reply ended without any text.
async function startedReply(text: ReadableStream<string>): Promise<ReadableStream<string> | null> {
  const reader = text.getReader();
  const first = await reader.read();
  if (first.done) return null;
  return new ReadableStream<string>({
    start(controller) {
      controller.enqueue(first.value);
    },
    async pull(controller) {
      const { value, done } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

// Friend mode is on when any of the visitor's messages so far uses one of the nicknames
// (case-insensitive, extra trailing letters allowed). Scanning what the
// browser sends is safe: faking it is no different from typing the nickname.
function isFriend(body: unknown, phrases?: string): boolean {
  const names = (phrases ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  const messages = (body as { messages?: unknown } | null)?.messages;
  if (!names.length || !Array.isArray(messages)) return false;
  const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const variants = names.map((name) => `${literal(name)}${literal(name.at(-1)!)}*`);
  const pattern = new RegExp(`(?<!\\p{L})(?:${variants.join('|')})(?!\\p{L})`, 'iu'); // whole word only
  return messages.some((m) => (m as Partial<Turn>)?.role === 'user' && typeof (m as Partial<Turn>).text === 'string' && pattern.test((m as Turn).text));
}

// Facts kept in the private D1 table, never in the repo: `personal_facts` (his tastes and
// stories, for everyone), `message_pool` (real messages he approved, by situation) and
// `friend_facts` (friend mode only).
async function privateNote(env: ChatEnv, key: 'personal_facts' | 'friend_facts' | 'message_pool'): Promise<string> {
  const row = await env.CHAT_LOG?.prepare('SELECT value FROM private_notes WHERE key = ?')
    .bind(key)
    .first<{ value: string }>()
    .catch(() => null);
  return row?.value ?? '';
}

// Accept only a short, well-formed history that ends with the visitor's message.
function readTurns(body: unknown): Turn[] | null {
  const messages = (body as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const turns: Turn[] = [];
  for (const message of messages.slice(-MAX_TURNS)) {
    const { role, text } = (message ?? {}) as Partial<Turn>;
    if ((role !== 'user' && role !== 'model') || typeof text !== 'string' || !text.trim()) return null;
    turns.push({ role, text: text.slice(0, role === 'user' ? MAX_CHARS : MAX_REPLY_CHARS) });
  }
  // The conversation starts with the visitor, and the last word must be theirs.
  while (turns[0]?.role === 'model') turns.shift();
  return turns.at(-1)?.role === 'user' ? turns : null;
}

// OpenAI streams server-sent events ("data: {json}" lines). Keep only the reply text.
function sseToText(): TransformStream<string, string> {
  let buffer = '';
  let sent = 0;
  let ending = '';
  const emit = (line: string, controller: TransformStreamDefaultController<string>) => {
    if (!line.startsWith('data:')) return;
    try {
      const event = JSON.parse(line.slice(5));
      if (event.type === 'response.output_text.delta' && typeof event.delta === 'string' && event.delta) {
        controller.enqueue(event.delta);
        sent += event.delta.length;
      } else if (event.type === 'response.incomplete' || event.type === 'response.failed' || event.type === 'error') {
        ending = JSON.stringify(event.response?.incomplete_details ?? event.response?.error ?? event.error ?? event.message ?? event.type);
      }
    } catch {
      // A malformed event is skipped rather than ending the reply.
    }
  };
  return new TransformStream({
    transform(text, controller) {
      buffer += text;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) emit(line.trim(), controller);
    },
    flush(controller) {
      emit(buffer.trim(), controller);
      // An empty or cut-off reply: the log says why (token limit, refusal, error, ...).
      if (!sent || ending) console.warn('reply ended early', { sent, ending });
    },
  });
}

// Pixel Amir's chat log: every message, his reply, and what the request tells us
// about the sender (IP, location, network, device, where they came from). Stored in
// D1 (database "pixie-chats", schema in migrations/) with no expiry.
// Analytics over it live at /pixie-log/stats (worker/chat-stats.ts).
// Amir reads it at /pixie-log, behind a password (Worker secret CHAT_LOG_PASSWORD).
// The chat note tells visitors their messages are saved.

import { chatStats } from './chat-stats';
import { connectTelegram, type NotesEnv } from './notes';

interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  run(): Promise<unknown>;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
}
export interface ChatLogEnv {
  CHAT_LOG?: { prepare(sql: string): D1Statement };
  CHAT_LOG_PASSWORD?: string;
  OPENAI_API_KEY?: string; // also used to tag each message's topic (see tagMessage)
}
export interface Waiter {
  waitUntil(promise: Promise<unknown>): void;
}

// What the browser sends about itself with each message.
export interface ClientMeta {
  conversation?: string;
  page?: string;
  cameFrom?: string;
  screen?: string;
  timezone?: string;
  language?: string;
}

export interface LogEntry {
  status: number;
  tone?: string;
  strikes?: number;
  message?: string;
  reply?: string;
  friend?: boolean;
}

const text = (value: unknown, max = 500) => (typeof value === 'string' && value ? value.slice(0, max) : null);

export function readMeta(body: unknown): ClientMeta {
  const meta = ((body as { meta?: unknown } | null)?.meta ?? {}) as Record<string, unknown>;
  return {
    conversation: text(meta.conversation, 64) ?? undefined,
    page: text(meta.page) ?? undefined,
    cameFrom: text(meta.cameFrom) ?? undefined,
    screen: text(meta.screen, 40) ?? undefined,
    timezone: text(meta.timezone, 64) ?? undefined,
    language: text(meta.language, 64) ?? undefined,
  };
}

// Save one message in the background, so logging never slows a reply or breaks the chat.
export function logChat(env: ChatLogEnv, ctx: Waiter | undefined, request: Request, meta: ClientMeta, entry: LogEntry): Promise<unknown> {
  if (!env.CHAT_LOG) return Promise.resolve();
  const cf = ((request as Request & { cf?: Record<string, unknown> }).cf ?? {}) as Record<string, unknown>;
  const headers = Object.fromEntries([...request.headers].filter(([name]) => name !== 'cookie' && name !== 'authorization'));
  const saving = env.CHAT_LOG.prepare(
    `INSERT INTO messages (ts, conversation, status, tone, strikes, message, reply, ip, country, region, city, postal,
       latitude, longitude, timezone, asn, network, colo, user_agent, accept_language, page, came_from, screen,
       client_timezone, client_language, cf, headers, friend)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING id`,
  )
    .bind(
      new Date().toISOString(),
      meta.conversation ?? null,
      entry.status,
      entry.tone ?? null,
      entry.strikes ?? null,
      entry.message ?? null,
      entry.reply ?? null,
      request.headers.get('CF-Connecting-IP'),
      text(cf.country),
      text(cf.region),
      text(cf.city),
      text(cf.postalCode),
      text(cf.latitude),
      text(cf.longitude),
      text(cf.timezone),
      typeof cf.asn === 'number' ? cf.asn : null,
      text(cf.asOrganization),
      text(cf.colo),
      request.headers.get('User-Agent'),
      request.headers.get('Accept-Language'),
      meta.page ?? null,
      meta.cameFrom ?? null,
      meta.screen ?? null,
      meta.timezone ?? null,
      meta.language ?? null,
      JSON.stringify(cf),
      JSON.stringify(headers),
      entry.friend ? 1 : 0,
    )
    .first<{ id: number }>()
    .then((row) => (row && entry.message ? tagMessage(env, row.id, entry.message, entry.reply) : undefined))
    .catch((error) => console.error('chat log: save failed', String(error)));
  if (ctx) ctx.waitUntil(saving);
  return saving;
}

// ---------------------------------------------------------------------------
// Topic tags for the stats page: a tiny model reads the message (and the reply) and says
// what it was about and whether Pixel Amir could answer. Runs after the save, in the
// background, so it never slows a reply; failures just leave the row untagged.

export const TOPICS = ['projects', 'experience', 'education', 'contact', 'skills', 'personal', 'pixie', 'small talk', 'rude', 'other'] as const;
const TAG_MODEL = 'gpt-6-luna';
const TAG_PROMPT = `You label messages that visitors sent to "Pixel Amir", an AI chatbot version of Amir (a student and software engineer) on his personal website.
Reply with exactly one line: <topic>|<answered>
topic, one of:
- projects: his projects, things he built, demos, code
- experience: jobs, internships, roles, research positions
- education: Minerva University, studies, classes
- contact: how to reach him, hiring, CV, availability, internships offers, collaboration
- skills: tech stack, languages, tools, what he is good at
- personal: hobbies, life, where he lives, age, background, opinions
- pixie: questions about the chatbot itself (are you real, are you AI, how do you work)
- small talk: greetings, thanks, jokes, chit-chat with no real question
- rude: insults, trolling, hostility
- other: anything else
answered: yes if the reply actually answered the question; no if the reply dodged or said it didn't know (e.g. "not sure, ask the real me"); n/a for small talk, rude, or when there is no reply.`;

export async function tagMessage(env: ChatLogEnv, id: number, message: string, reply?: string | null): Promise<void> {
  if (!env.CHAT_LOG || !env.OPENAI_API_KEY) return;
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.OPENAI_API_KEY}` },
    body: JSON.stringify({
      model: TAG_MODEL,
      instructions: TAG_PROMPT,
      input: `Visitor: ${message.slice(0, 500)}\nPixel Amir: ${(reply ?? '(no reply)').slice(0, 800)}`,
      max_output_tokens: 400,
      reasoning: { effort: 'low' },
      store: false,
    }),
  });
  if (!response.ok) return console.warn('chat log: tagging failed', response.status);
  const data = (await response.json()) as { output?: { content?: { type?: string; text?: string }[] }[] };
  const line = data.output?.flatMap((item) => item.content ?? []).find((part) => part.type === 'output_text')?.text ?? '';
  const [topicRaw, answeredRaw] = line.trim().toLowerCase().split('|').map((part) => part.trim());
  const topic = (TOPICS as readonly string[]).includes(topicRaw) ? topicRaw : 'other';
  const answered = ['yes', 'no', 'n/a'].includes(answeredRaw) ? answeredRaw : 'n/a';
  await env.CHAT_LOG.prepare('UPDATE messages SET topic = ?, answered = ? WHERE id = ?').bind(topic, answered, id).run();
}

// Copy a reply stream to the visitor while collecting its text, then log it when it ends
// (or when the visitor leaves mid-reply). The save is registered with waitUntil right
// away: registering it only once the stream has ended is too late, and Cloudflare drops it.
export function teeReply(stream: ReadableStream<string>, ctx: Waiter | undefined, save: (reply: string) => Promise<unknown>): ReadableStream<string> {
  let reply = '';
  let finish: (saved: Promise<unknown>) => void = () => {};
  ctx?.waitUntil(new Promise<unknown>((resolve) => (finish = resolve)));
  let finished = false;
  const end = () => {
    if (finished) return;
    finished = true;
    finish(save(reply));
  };
  return stream.pipeThrough(
    new TransformStream<string, string>({
      transform(chunk, controller) {
        reply += chunk;
        controller.enqueue(chunk);
      },
      flush: end,
      cancel: end,
    } as Transformer<string, string> & { cancel(): void }),
  );
}

// ---------------------------------------------------------------------------
// /pixie-log: the private page. Password-protected with HTTP Basic auth (any username).

type Row = {
  id: number;
  ts: string;
  conversation: string | null;
  status: number;
  tone: string | null;
  strikes: number | null;
  message: string | null;
  reply: string | null;
  ip: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  postal: string | null;
  latitude: string | null;
  longitude: string | null;
  timezone: string | null;
  asn: number | null;
  network: string | null;
  colo: string | null;
  user_agent: string | null;
  accept_language: string | null;
  page: string | null;
  came_from: string | null;
  screen: string | null;
  client_timezone: string | null;
  client_language: string | null;
};

const COLUMNS = `id, ts, conversation, status, tone, strikes, message, reply, ip, country, region, city, postal,
  latitude, longitude, timezone, asn, network, colo, user_agent, accept_language, page, came_from, screen,
  client_timezone, client_language`;

const PRIVATE = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
};

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

// Compare hashes in constant time, so the password can't be guessed from response timing.
async function passwordOk(request: Request, password: string): Promise<boolean> {
  const header = request.headers.get('Authorization') ?? '';
  if (!header.startsWith('Basic ')) return false;
  let given = '';
  try {
    given = atob(header.slice(6)).split(':').slice(1).join(':');
  } catch {
    return false;
  }
  const [a, b] = await Promise.all([sha256(given), sha256(password)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

const escape = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const STATUS: Record<number, string> = { 200: '', 423: 'ignored (locked out)', 429: 'too fast', 502: 'no reply', 503: 'sleeping' };

export function device(ua: string | null): string {
  if (!ua) return 'unknown';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'other';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl|bot|spider|crawl/i.test(ua) ? 'bot/script' : 'other';
  return `${browser} on ${os}`;
}

function csv(rows: Row[]): string {
  const keys = COLUMNS.split(',').map((key) => key.trim()) as (keyof Row)[];
  const cell = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  return [keys.join(','), ...rows.map((row) => keys.map((key) => cell(row[key])).join(','))].join('\n');
}

function page(rows: Row[], total: number): string {
  // Group messages into conversations, newest conversation first, messages in order.
  const chats = new Map<string, Row[]>();
  for (const row of rows) {
    const key = row.conversation ?? `ip:${row.ip}`;
    if (!chats.has(key)) chats.set(key, []);
    chats.get(key)!.push(row);
  }
  const people = new Set(rows.map((row) => row.ip)).size;
  const sections = [...chats.values()]
    .map((messages) => {
      messages.reverse();
      const first = messages[0];
      const place = [first.city, first.region, first.postal, first.country].filter(Boolean).join(', ');
      const facts: [string, unknown][] = [
        ['IP', first.ip],
        ['Network', first.network && `${first.network}${first.asn ? ` (AS${first.asn})` : ''}`],
        ['Place', place],
        ['Coordinates', first.latitude && `${first.latitude}, ${first.longitude}`],
        ['Device', device(first.user_agent)],
        ['Screen', first.screen],
        ['Language', first.client_language ?? first.accept_language],
        ['Time zone', first.client_timezone ?? first.timezone],
        ['Came from', first.came_from || 'direct'],
        ['Page', first.page],
        ['User agent', first.user_agent],
      ];
      const lines = messages
        .map(
          (m) => `
          <div class="msg"><time>${escape(m.ts.slice(11, 19))}</time><p class="visitor">${escape(m.message)}</p>
          ${m.tone && m.tone !== 'ok' ? `<span class="tag ${escape(m.tone)}">${escape(m.tone)}</span>` : ''}</div>
          ${m.reply ? `<p class="pixie">${escape(m.reply).replace(/\n+/g, '<br>')}</p>` : ''}
          ${STATUS[m.status] ? `<p class="note">${escape(STATUS[m.status])}</p>` : ''}`,
        )
        .join('');
      return `
      <section>
        <h2>${escape(first.ts.slice(0, 16).replace('T', ' '))} UTC · ${escape(place || 'unknown place')} · ${escape(first.network ?? '')}</h2>
        <dl>${facts.filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${escape(v)}</dd>`).join('')}</dl>
        ${lines}
      </section>`;
    })
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Pixie log</title>
<style>
  :root { color-scheme: light dark; --muted: #8a8a8a; --line: #8a8a8a33; }
  body { font: 14px/1.5 system-ui, sans-serif; max-width: 860px; margin: 2rem auto; padding: 0 1rem; }
  header { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; flex-wrap: wrap; }
  h1 { font-size: 20px; margin: 0; } .muted, time, .note { color: var(--muted); }
  section { border-top: 1px solid var(--line); padding: 1rem 0 1.25rem; }
  h2 { font-size: 14px; margin: 0 0 .5rem; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 0 .75rem; font-size: 12px; margin: 0 0 .75rem; color: var(--muted); }
  dt { font-weight: 600; } dd { margin: 0; overflow-wrap: anywhere; }
  .msg { display: flex; gap: .5rem; align-items: baseline; } time { font-size: 12px; min-width: 4.5em; }
  .visitor { font-weight: 600; margin: .25rem 0; } .pixie { margin: 0 0 .5rem 5em; } .note { margin: 0 0 .5rem 5em; font-size: 12px; }
  .tag { font-size: 11px; padding: 0 .4em; border-radius: 4px; } .rude { background: #f5a62340; } .hostile { background: #e5484d40; }
</style></head><body>
<header><h1>Pixie log <a href="/pixie-log/stats" style="font-size:16px;font-weight:400;margin-left:.75rem">Stats ›</a></h1><span class="muted">${total} messages in total · showing the latest ${rows.length} from ${people} IPs · <a href="?format=csv">download everything (CSV)</a></span></header>
${sections || '<p class="muted">No messages yet.</p>'}
</body></html>`;
}

export async function handleChatLog(request: Request, env: NotesEnv, ctx?: Waiter): Promise<Response> {
  // Without a password set, the page doesn't exist.
  if (!env.CHAT_LOG || !env.CHAT_LOG_PASSWORD) return new Response('Not found', { status: 404 });
  if (!(await passwordOk(request, env.CHAT_LOG_PASSWORD))) {
    return new Response('Password required', { status: 401, headers: { ...PRIVATE, 'WWW-Authenticate': 'Basic realm="Pixie log", charset="UTF-8"' } });
  }
  const url = new URL(request.url);
  if (url.pathname === '/pixie-log/stats') return chatStats(request, env, ctx, PRIVATE);
  if (url.pathname === '/pixie-log/telegram') return new Response(await connectTelegram(request, env), { headers: { ...PRIVATE, 'Content-Type': 'text/plain; charset=utf-8' } });
  if (url.pathname !== '/pixie-log') return new Response('Not found', { status: 404, headers: PRIVATE });
  if (url.searchParams.get('format') === 'csv') {
    const { results } = await env.CHAT_LOG.prepare(`SELECT ${COLUMNS} FROM messages ORDER BY id`).all<Row>();
    return new Response(csv(results), {
      headers: { ...PRIVATE, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="pixie-log.csv"' },
    });
  }
  const [{ results }, count] = await Promise.all([
    env.CHAT_LOG.prepare(`SELECT ${COLUMNS} FROM messages ORDER BY id DESC LIMIT 1000`).all<Row>(),
    env.CHAT_LOG.prepare('SELECT COUNT(*) AS n FROM messages').all<{ n: number }>(),
  ]);
  return new Response(page(results, count.results[0]?.n ?? 0), { headers: { ...PRIVATE, 'Content-Type': 'text/html; charset=utf-8' } });
}

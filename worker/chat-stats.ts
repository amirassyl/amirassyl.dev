// /pixie-log/stats: analytics over Pixel Amir's chat log, behind the same password as /pixie-log.
// Traffic and sources, what people ask (topic tags), questions he couldn't answer,
// returning visitors, and rude ones. Plain HTML and inline SVG, no scripts.
import { device, tagMessage, type ChatLogEnv, type Waiter } from './chat-log';

type Row = {
  id: number;
  ts: string;
  conversation: string | null;
  status: number;
  tone: string | null;
  message: string | null;
  reply: string | null;
  ip: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  network: string | null;
  user_agent: string | null;
  came_from: string | null;
  client_language: string | null;
  page: string | null;
  topic: string | null;
  answered: string | null;
};

const RANGES = { '7': 7, '30': 30, all: 0 } as const;
type Range = keyof typeof RANGES;
const TIME_ZONE = 'Asia/Tokyo'; // Amir's time, for the day and hour charts

const escape = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

// "https://www.linkedin.com/feed/" -> "linkedin.com"; nothing -> "direct".
function source(cameFrom: string | null, siteHost: string): string {
  if (!cameFrom) return 'direct';
  try {
    const host = new URL(cameFrom).hostname.replace(/^www\./, '');
    if (host === siteHost) return 'direct';
    if (host === 'lnkd.in' || host.endsWith('linkedin.com')) return 'linkedin.com';
    if (host === 't.co' || host === 'x.com') return 'x.com';
    if (/^google\./.test(host)) return 'google';
    return host;
  } catch {
    return 'other';
  }
}

let regionNames: Intl.DisplayNames | null = null;
function countryName(code: string | null): string {
  if (!code) return 'unknown';
  try {
    regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' });
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}

const day = (ts: string) => new Date(ts).toLocaleDateString('en-CA', { timeZone: TIME_ZONE }); // YYYY-MM-DD
const hour = (ts: string) => Number(new Date(ts).toLocaleString('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', hour12: false })) % 24;
const shortDate = (ts: string) => new Date(ts).toLocaleString('en-GB', { timeZone: TIME_ZONE, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function count<T>(items: T[], key: (item: T) => string): [string, number][] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

// Horizontal bars, one row per category, value and share as text (never colour alone).
function bars(title: string, rows: [string, number][], total: number, limit = 8): string {
  if (!rows.length) return `<section class="card"><h2>${escape(title)}</h2><p class="muted">No data yet.</p></section>`;
  const shown = rows.slice(0, limit);
  const rest = rows.slice(limit).reduce((sum, [, n]) => sum + n, 0);
  if (rest) shown.push(['other', rest]);
  const max = Math.max(...shown.map(([, n]) => n));
  return `<section class="card"><h2>${escape(title)}</h2><table class="bars">${shown
    .map(
      ([label, n]) => `<tr title="${escape(label)}: ${n} (${Math.round((n / total) * 100)}%)">
        <th>${escape(label)}</th>
        <td class="bar"><span style="width:${Math.max((n / max) * 100, 2).toFixed(1)}%"></span></td>
        <td class="num">${n}</td><td class="num muted">${Math.round((n / total) * 100)}%</td></tr>`,
    )
    .join('')}</table></section>`;
}

// Vertical bars over time or hours: inline SVG with a <title> per bar as its tooltip.
function columns(title: string, points: { label: string; value: number; tip: string }[], every: number): string {
  const width = 720;
  const height = 140;
  const max = Math.max(1, ...points.map((p) => p.value));
  const slot = width / points.length;
  const barWidth = Math.max(Math.min(slot - 2, 28), 1); // 2px gap between bars
  const marks = points
    .map((p, i) => {
      const h = p.value ? Math.max((p.value / max) * (height - 18), 3) : 0;
      const x = i * slot + (slot - barWidth) / 2;
      return `<g><title>${escape(p.tip)}</title>
        <rect class="hit" x="${(i * slot).toFixed(1)}" y="0" width="${slot.toFixed(1)}" height="${height}"/>
        ${h ? `<rect class="col" x="${x.toFixed(1)}" y="${(height - h).toFixed(1)}" width="${barWidth.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(4, barWidth / 2)}"/>` : ''}
        ${i % every === 0 ? `<text x="${(i * slot + slot / 2).toFixed(1)}" y="${height + 14}">${escape(p.label)}</text>` : ''}</g>`;
    })
    .join('');
  return `<section class="card wide"><h2>${escape(title)} <span class="muted">· peak ${max}</span></h2>
    <svg viewBox="0 -4 ${width} ${height + 22}" role="img" aria-label="${escape(title)}">
      <line class="base" x1="0" x2="${width}" y1="${height}" y2="${height}"/>${marks}</svg></section>`;
}

function table(title: string, head: string[], rows: string[][], empty: string): string {
  return `<section class="card wide"><h2>${escape(title)}</h2>${
    rows.length
      ? `<div class="scroll"><table class="list"><thead><tr>${head.map((h) => `<th>${escape(h)}</th>`).join('')}</tr></thead><tbody>${rows
          .map((r) => `<tr>${r.map((cell) => `<td>${cell}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`
      : `<p class="muted">${escape(empty)}</p>`
  }</section>`;
}

function render(rows: Row[], range: Range, siteHost: string, untagged: number): string {
  const messages = rows.filter((r) => r.message);
  const conversations = new Map<string, Row[]>();
  for (const r of messages) {
    const key = r.conversation ?? `ip:${r.ip}`;
    conversations.set(key, [...(conversations.get(key) ?? []), r]);
  }
  const firstOf = [...conversations.values()].map((list) => list[0]); // rows are oldest first
  const ips = new Set(messages.map((r) => r.ip).filter(Boolean));

  // Returning: the same IP in more than one conversation.
  const byIp = new Map<string, Row[]>();
  for (const first of firstOf) if (first.ip) byIp.set(first.ip, [...(byIp.get(first.ip) ?? []), first]);
  const returning = [...byIp].filter(([, list]) => list.length > 1);

  const rude = messages.filter((r) => r.tone === 'rude' || r.tone === 'hostile');
  const lockouts = new Set(messages.filter((r) => r.status === 423).map((r) => r.conversation ?? r.ip)).size;
  const gaps = messages.filter((r) => r.answered === 'no');
  const answerable = messages.filter((r) => r.answered === 'yes' || r.answered === 'no').length;
  const tagged = messages.filter((r) => r.topic);

  // Messages per day, every day in the range (empty days included).
  const days: string[] = [];
  const today = day(new Date().toISOString());
  const start = RANGES[range] ? RANGES[range] : Math.max(1, Math.ceil((Date.now() - Date.parse(messages[0]?.ts ?? new Date().toISOString())) / 86400000) + 1);
  for (let i = start - 1; i >= 0; i--) days.push(day(new Date(Date.parse(today + 'T12:00:00Z') - i * 86400000).toISOString()));
  const perDay = new Map(count(messages, (r) => day(r.ts)));
  const perHour = new Map(count(messages, (r) => String(hour(r.ts))));

  const kpi = (value: number | string, label: string, note = '') =>
    `<div class="kpi"><b>${escape(value)}</b><span>${escape(label)}</span>${note ? `<small>${escape(note)}</small>` : ''}</div>`;
  const place = (r: Row) => [r.city, countryName(r.country)].filter(Boolean).join(', ');
  const tabs = Object.keys(RANGES)
    .map((key) => `<a href="?range=${key}"${key === range ? ' aria-current="page"' : ''}>${key === 'all' ? 'All time' : `${key} days`}</a>`)
    .join('');

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Pixie stats</title>
<style>
  :root { color-scheme: light dark; --surface: #ffffff; --text: #191919; --muted: #666666; --line: #19191914; --card: #f7f7f7; --series: #257de0; --track: #eeeeee; }
  @media (prefers-color-scheme: dark) { :root { --surface: #191919; --text: #efefef; --muted: #9c9c9c; --line: #efefef14; --card: #212121; --series: #338ced; --track: #2c2c2c; } }
  body { font: 14px/1.5 system-ui, sans-serif; background: var(--surface); color: var(--text); max-width: 1080px; margin: 2rem auto; padding: 0 1rem; }
  a { color: inherit; } .muted { color: var(--muted); }
  header { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: .75rem; margin-bottom: 1rem; }
  h1 { font-size: 20px; margin: 0; } h1 a { color: var(--muted); font-weight: 400; text-decoration: none; margin-left: .75rem; font-size: 16px; }
  nav { display: flex; gap: .25rem; } nav a { padding: .2rem .6rem; border-radius: 999px; text-decoration: none; color: var(--muted); }
  nav a[aria-current] { background: var(--card); color: var(--text); font-weight: 600; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: .5rem; margin-bottom: .5rem; }
  .kpi { background: var(--card); border-radius: 10px; padding: .75rem .9rem; display: flex; flex-direction: column; }
  .kpi b { font-size: 26px; line-height: 1.1; font-variant-numeric: tabular-nums; } .kpi span { color: var(--muted); font-size: 12px; } .kpi small { color: var(--muted); font-size: 11px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: .5rem; }
  .card { background: var(--card); border-radius: 10px; padding: .9rem 1rem; min-width: 0; } .wide { grid-column: 1 / -1; }
  h2 { font-size: 13px; margin: 0 0 .6rem; }
  table { border-collapse: collapse; width: 100%; } .bars th { text-align: left; font-weight: 400; width: 38%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 0; padding: 3px .5rem 3px 0; }
  .bar { width: 46%; } .bar span { display: block; height: 10px; background: var(--series); border-radius: 0 4px 4px 0; }
  .num { text-align: right; font-variant-numeric: tabular-nums; padding-left: .5rem; white-space: nowrap; width: 1%; }
  svg { width: 100%; height: auto; display: block; overflow: visible; } .col { fill: var(--series); } .hit { fill: transparent; } g:hover .col { opacity: .75; }
  .base { stroke: var(--line); stroke-width: 1; } svg text { fill: var(--muted); font-size: 10px; text-anchor: middle; }
  .list th { text-align: left; font-size: 12px; color: var(--muted); font-weight: 600; padding: 4px .75rem 4px 0; border-bottom: 1px solid var(--line); }
  .list td { padding: 6px .75rem 6px 0; border-bottom: 1px solid var(--line); vertical-align: top; } .scroll { overflow-x: auto; }
  .tag { font-size: 11px; padding: 0 .45em; border-radius: 4px; white-space: nowrap; } .rude { background: #fbb31540; } .hostile { background: #ec464740; }
  .note { font-size: 12px; color: var(--muted); margin: .25rem 0 1rem; }
</style></head><body>
<header><h1>Pixie stats<a href="/pixie-log">Chats ›</a></h1><nav aria-label="Time range">${tabs}</nav></header>
<div class="kpis">
  ${kpi(messages.length, 'messages')}
  ${kpi(conversations.size, 'conversations', conversations.size ? `${(messages.length / conversations.size).toFixed(1)} messages each` : '')}
  ${kpi(ips.size, 'unique IPs')}
  ${kpi(returning.length, 'came back', 'same IP, another visit')}
  ${kpi(answerable ? `${Math.round(((answerable - gaps.length) / answerable) * 100)}%` : '–', 'questions answered', `${gaps.length} he couldn't`)}
  ${kpi(rude.length, 'rude or hostile', `${lockouts} lockout${lockouts === 1 ? '' : 's'}`)}
</div>
${untagged ? `<p class="note">${untagged} message${untagged === 1 ? ' is' : 's are'} still being tagged with a topic; reload in a minute.</p>` : ''}
<div class="grid">
  ${columns(
    'Messages per day',
    days.map((d) => ({ label: d.slice(5), value: perDay.get(d) ?? 0, tip: `${d}: ${perDay.get(d) ?? 0} messages` })),
    Math.max(1, Math.ceil(days.length / 10)),
  )}
  ${bars('What they ask', count(tagged, (r) => r.topic!), tagged.length, 10)}
  ${bars('Came from', count(firstOf, (r) => source(r.came_from, siteHost)), firstOf.length)}
  ${bars('Countries', count(firstOf, (r) => countryName(r.country)), firstOf.length)}
  ${bars('Networks (internet provider or office)', count(firstOf, (r) => r.network ?? 'unknown'), firstOf.length)}
  ${bars('Devices', count(firstOf, (r) => device(r.user_agent)), firstOf.length)}
  ${bars('Languages', count(firstOf, (r) => r.client_language ?? 'unknown'), firstOf.length)}
  ${columns(
    'Messages by hour (Tokyo time)',
    Array.from({ length: 24 }, (_, h) => ({ label: String(h), value: perHour.get(String(h)) ?? 0, tip: `${h}:00–${h}:59: ${perHour.get(String(h)) ?? 0} messages` })),
    3,
  )}
  ${table(
    "Questions he couldn't answer (add these facts to the site)",
    ['When', 'Question', 'Topic', 'From'],
    gaps.slice(-40).reverse().map((r) => [escape(shortDate(r.ts)), escape(r.message), escape(r.topic), escape(place(r))]),
    'None yet.',
  )}
  ${table(
    'Visitors who came back',
    ['IP', 'Network', 'Place', 'Visits', 'First seen', 'Last seen'],
    returning
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 40)
      .map(([ip, list]) => [escape(ip), escape(list[0].network), escape(place(list[0])), String(list.length), escape(shortDate(list[0].ts)), escape(shortDate(list.at(-1)!.ts))]),
    'Nobody has come back yet.',
  )}
  ${table(
    'Rude and hostile messages',
    ['When', 'Message', 'Tone', 'Outcome', 'From'],
    rude.slice(-40).reverse().map((r) => [
      escape(shortDate(r.ts)),
      escape(r.message),
      `<span class="tag ${escape(r.tone)}">${escape(r.tone)}</span>`,
      r.status === 423 ? 'locked out' : 'comeback',
      escape(`${place(r)} · ${r.network ?? ''}`),
    ]),
    'Nobody has been rude yet.',
  )}
</div>
</body></html>`;
}

export async function chatStats(request: Request, env: ChatLogEnv, ctx: Waiter | undefined, headers: Record<string, string>): Promise<Response> {
  const url = new URL(request.url);
  const asked = url.searchParams.get('range') ?? '30';
  const range: Range = asked in RANGES ? (asked as Range) : '30';
  const since = RANGES[range] ? new Date(Date.now() - RANGES[range] * 86400000).toISOString() : '';
  const { results } = await env.CHAT_LOG!.prepare(
    `SELECT id, ts, conversation, status, tone, message, reply, ip, country, region, city, network, user_agent,
       came_from, client_language, page, topic, answered
     FROM messages WHERE ts >= ? ORDER BY ts, id LIMIT 50000`,
  )
    .bind(since)
    .all<Row>();

  // Tag messages that missed their topic (saved before tagging existed, or tagging failed), a few per visit.
  const untagged = results.filter((r) => r.message && !r.topic);
  if (ctx && untagged.length) {
    ctx.waitUntil(Promise.allSettled(untagged.slice(-15).map((r) => tagMessage(env, r.id, r.message!, r.reply))));
  }
  return new Response(render(results, range, url.hostname.replace(/^www\./, ''), untagged.length), {
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
  });
}

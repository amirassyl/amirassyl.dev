import { createPreviewUrl, previewPrefix, readRelease, servePreview } from './helper-preview.ts';
interface Fetcher { fetch(request: Request): Promise<Response> }
export interface FactoryEnv {
  FACTORY_QUEUE: { idFromName(name: string): unknown; get(id: unknown): Fetcher };
  FACTORY_VISITOR_LIMIT: { limit(input: { key: string }): Promise<{ success: boolean }> };
  FACTORY_RUNNER_SECRET_SHA256?: string;
}
interface SQL {
  exec<R>(query: string, ...values: (string | number | null)[]): Iterable<R>;
}
type JsonObject = Record<string, unknown>;
type Status = 'queued' | 'running' | 'done' | 'failed';
const chatSurface = 'ai-government-chat';
interface Run {
  id: string; token: string; idea: string; status: Status; events: string; surface: typeof chatSurface | null;
  review: string | null; decision: string | null; error: string | null; zip: string | null;
}
const UUID = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const runPath = new RegExp('^/api/factory/runs/(' + UUID + ')(/review|/download)?$');
const OFFLINE_MS = 90_000;
const RETENTION_MS = 86_400_000;
const RUN_LIMIT_MS = 60 * 60_000;
const response = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
});
const error = (message: string, status: number) => response({ error: message }, status);
const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

async function body(request: Request, limit: number): Promise<JsonObject | Response> {
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json')
    return error('Send a JSON object.', 415);
  if (Number(request.headers.get('Content-Length')) > limit) return error('Request too large.', 413);
  const reader = request.body?.getReader();
  if (!reader) return error('Missing request body.', 400);
  const decoder = new TextDecoder();
  let bytes = 0, text = '';
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > limit) {
        void reader.cancel();
        return error('Request too large.', 413);
      }
      text += decoder.decode(part.value, { stream: true });
    }
    const value: unknown = JSON.parse(text + decoder.decode());
    if (isObject(value)) return value;
  } catch { /* Bad JSON or disconnected sender. */ }
  return error('Invalid JSON object.', 400);
}

export async function handleFactory(request: Request, env: FactoryEnv) {
  const { pathname, origin } = new URL(request.url);
  if (pathname.startsWith(previewPrefix)) {
    return env.FACTORY_QUEUE.get(env.FACTORY_QUEUE.idFromName('mac')).fetch(request);
  }
  const runner = ['/api/factory/runner/poll', '/api/factory/runner/update'].includes(pathname);
  const create = pathname === '/api/factory/runs';
  const run = runPath.exec(pathname);
  if (!runner && !create && !run) return error('Unknown endpoint.', 404);
  if (request.method !== (runner || create || run?.[2] === '/review' ? 'POST' : 'GET')) return error('Method unavailable.', 405);
  if (runner) {
    const auth = request.headers.get('Authorization') || '';
    if (!auth.startsWith('Bearer ') || auth.length > 512) return error('Unauthorized.', 401);
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(auth.slice(7)));
    const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
    if (hash !== env.FACTORY_RUNNER_SECRET_SHA256) return error('Unauthorized.', 401);
  } else {
    if (request.method === 'POST' && request.headers.get('Origin') !== origin)
      return error('Submit from the factory page.', 403);
    if (create && !(await env.FACTORY_VISITOR_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' })).success)
      return error('Please wait a minute before trying again.', 429);
  }
  const queue = env.FACTORY_QUEUE.get(env.FACTORY_QUEUE.idFromName('mac'));
  return queue.fetch(request);
}

function cleanText(value: string) {
  return value.slice(0, 8000)
    .replace(/\/(?:Users|private|home|var\/folders)\/[^\s"'<>]*/g, '[local path]')
    .replace(/\b(?:sk-|gh[pousr]_|github_pat_)[A-Za-z0-9_-]{12,}/g, '[redacted]');
}
function publicEvent(event: unknown, id: string) {
  if (!isObject(event) || !isObject(event.data) || typeof event.ts !== 'string' ||
      !Number.isFinite(Date.parse(event.ts)) || typeof event.type !== 'string') return [];
  const fields: Record<string, string[]> = {
    task: ['id', 'title', 'kind', 'role', 'status', 'owner', 'deps', 'files'],
    msg: ['text', 'idea', 'provider', 'status'], gate: ['name', 'passed', 'total', 'revision'],
    handoff: ['eventId', 'from', 'to', 'taskId', 'destinationTaskId', 'title'],
    cost: ['provider', 'usd', 'tokens'], tool: ['name'], ship: ['criteria'],
  };
  if (!Object.hasOwn(fields, event.type)) return [];
  const data: JsonObject = {};
  for (const key of fields[event.type]) {
    const value = event.data[key];
    if (typeof value === 'string') data[key] = cleanText(value);
    else if (typeof value === 'number' || typeof value === 'boolean' || value === null) data[key] = value;
    else if (Array.isArray(value)) {
      if (key === 'criteria') data[key] = value.filter(isObject).slice(0, 80).map(c => ({
        title: cleanText(String(c.title ?? c.id ?? '')), test: cleanText(String(c.test ?? '')), passed: c.passed === true,
      }));
      else data[key] = value.filter((s): s is string => typeof s === 'string').slice(0, 100).map(cleanText);
    }
  }
  return [{ run: id, ts: event.ts, type: event.type, role: cleanText(String(event.role ?? '')),
    agent: cleanText(String(event.agent ?? '')), data }];
}

const genericBuildError = 'The factory could not finish this build.';

// Only expose known runner messages. A build process can emit private diagnostics.
function publicBuildError(reason: unknown): string {
  switch (reason) {
    case 'This demo builds offline frontend apps. Try a simple counter, planner or local game.':
      return 'This factory builds offline tools. Describe what the tool should help you do on your device.';
    case 'This build would require a backend. Try a brief for an offline frontend.':
    case 'The build runner could not start.':
    case 'The build runner stopped before finishing.':
      return reason;
    default:
      return genericBuildError;
  }
}

function describeBlockedPhase(events: ReturnType<typeof publicEvent>) {
  const blocked = events.findLast(event => event.type === 'task' && event.data.status === 'blocked');
  switch (blocked?.data.kind) {
    case 'ux': return 'The usability review was blocked. The factory withheld the release.';
    case 'review': return 'The code review was blocked. The factory withheld the release.';
    case 'qa': return 'Quality checks were blocked. The factory withheld the release.';
    case 'triage': return 'The factory was blocked while investigating failed checks and withheld the release.';
    default: return genericBuildError;
  }
}

function publicReview(value: unknown) {
  if (!isObject(value) || !Number.isSafeInteger(value.revision) || !['pending','approve','revise'].includes(String(value.status))) return null;
  const lines = (v: unknown) => Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string').slice(0, 100).map(cleanText) : [];
  return { revision: value.revision, status: value.status, request: cleanText(String(value.request ?? '')),
    behaviors: lines(value.behaviors), assumptions: lines(value.assumptions) };
}

// SQL calls are synchronous. Admission and claim each finish before another request can enter.
export class FactoryQueue {
  readonly sql: SQL;
  // Releases are immutable. Keep at most one inflated bundle per queue instance.
  private cachedRelease?: { id: string; files: ReturnType<typeof readRelease> };
  private release(id: string, zip: string) {
    if (this.cachedRelease?.id !== id) this.cachedRelease = { id, files: readRelease(zip) };
    return this.cachedRelease.files;
  }
  constructor(ctx: { storage: { sql: SQL } }) {
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, creation_key TEXT UNIQUE, token TEXT NOT NULL, idea TEXT NOT NULL, status TEXT NOT NULL,
      created INTEGER NOT NULL, seen INTEGER NOT NULL, events TEXT NOT NULL DEFAULT '[]',
      review TEXT, decision TEXT, error TEXT, zip TEXT, surface TEXT
    )`);
    if (![...this.sql.exec<{name:string}>('PRAGMA table_info(runs)')].some(column => column.name === 'surface')) {
      this.sql.exec('ALTER TABLE runs ADD COLUMN surface TEXT');
    }
    this.sql.exec('CREATE TABLE IF NOT EXISTS runner (singleton INTEGER PRIMARY KEY, seen INTEGER NOT NULL, active TEXT)');
  }
  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    if (path.startsWith(previewPrefix)) {
      const now = Date.now();
      return servePreview(request, now,
        id => [...this.sql.exec<Run>('SELECT token,status,zip FROM runs WHERE id=? AND created>?', id, now - RETENTION_MS)][0],
        (id, zip) => this.release(id, zip));
    }
    const data = request.method === 'POST' ? await body(request, path.endsWith('/update') ? 1400 * 1024 : 40 * 1024) : {};
    if (data instanceof Response) return data;
    const now = Date.now();
    this.sql.exec("UPDATE runs SET status='failed', review=NULL, decision=NULL, error='The runner disconnected or timed out.' WHERE status IN ('queued','running') AND (seen < ? OR created < ?)", now - OFFLINE_MS, now - RUN_LIMIT_MS);
    this.sql.exec('DELETE FROM runs WHERE created < ?', now - RETENTION_MS);
    if (path.endsWith('/runner/poll')) return this.poll(data, now);
    if (path.endsWith('/runner/update')) return this.update(data, now);
    if (path === '/api/factory/runs') {
      if (typeof data.idea !== 'string' || !data.idea.trim() || data.idea.trim().length > 8000)
        return error('Enter an idea of up to 8,000 characters.', 400);
      if (data.surface !== undefined && data.surface !== chatSurface) return error('Unknown build surface.', 400);
      const surface = data.surface === chatSurface ? chatSurface : null;
      const key = request.headers.get('Idempotency-Key');
      if (key) {
        if (!/^[a-f0-9-]{72}$/.test(key)) return error('Invalid submission key.', 400);
        const [prior] = this.sql.exec<Run>('SELECT id,idea,token,surface FROM runs WHERE creation_key=?', key);
        if (prior) return prior.idea === data.idea.trim() && prior.surface === surface ? response({id:prior.id, token:prior.token}, 202)
          : error('Use a new submission key for a different build request.', 409);
      }
      const [runner] = this.sql.exec<{seen:number;active:string|null}>('SELECT * FROM runner');
      if (!runner || runner.seen < now - OFFLINE_MS)
        return error('The build Mac is offline. Try again when it is awake.', 503);
      if (runner.active || [...this.sql.exec("SELECT 1 FROM runs WHERE status IN ('queued','running') LIMIT 1")].length)
        return error('The factory is building another project. Try again shortly.', 409);
      const id = crypto.randomUUID(), token = crypto.randomUUID() + crypto.randomUUID();
      this.sql.exec("INSERT INTO runs(id,creation_key,token,idea,surface,status,created,seen) VALUES(?,?,?,?,?,'queued',?,?)", id, key, token, data.idea.trim(), surface, now, now);
      return response({ id, token }, 202);
    }
    const match = runPath.exec(path);
    const run = match && this.getRun(match[1]);
    if (!run || request.headers.get('Authorization') !== 'Bearer ' + run.token) return error('Run unavailable.', 404);
    if (match?.[2] === '/download') {
      if (run.status !== 'done' || !run.zip) return error('Download unavailable.', 404);
      const bytes = Uint8Array.from(atob(run.zip), c => c.charCodeAt(0));
      return new Response(bytes, { headers: {
        'Content-Type':'application/zip', 'Content-Disposition':'attachment; filename="factory-project.zip"',
        'Content-Security-Policy':"sandbox; default-src 'none'", 'X-Content-Type-Options':'nosniff', 'Cache-Control':'private, no-store',
      } });
    }
    const review = run.review ? JSON.parse(run.review) : null;
    const decision = run.decision ? JSON.parse(run.decision) : null;
    if (request.method === 'GET') {
      if (review && decision?.revision === review.revision) review.status = decision.action;
      const events = JSON.parse(run.events) as ReturnType<typeof publicEvent>;
      const message = run.status === 'failed' && run.error === genericBuildError ? describeBlockedPhase(events) : run.error;
      const result = { status: run.status, events, review, error: message, download: run.status === 'done' && Boolean(run.zip) };
      if (!run.zip || !result.download || new URL(request.url).searchParams.get('view') !== 'chat') return response(result);
      const files = await this.release(run.id, run.zip);
      const previewUrl = files?.has('index.html') ? await createPreviewUrl(run.id, run.token, now) : undefined;
      const legacyChecklist = files?.has('helper.json') || files?.has('public/helper.json') || undefined;
      return response({ ...result, previewUrl, legacyChecklist });
    }
    if (run.status !== 'running' || !review || review.revision !== data.revision || review.status !== 'pending')
      return error('This draft is no longer awaiting a decision.', 409);
    const revision = review.revision;
    let next;
    if (data.action === 'approve') next = { revision, action: 'approve' };
    else if (data.action === 'revise' && typeof data.feedback === 'string' && data.feedback.trim() && data.feedback.length <= 8000)
      next = { revision, action: 'revise', feedback: data.feedback.trim() };
    else return error('Choose approve or revise with feedback.', 400);
    if (decision && JSON.stringify(next) !== run.decision) return error('A decision was already sent.', 409);
    this.sql.exec('UPDATE runs SET decision=? WHERE id=?', JSON.stringify(next), run.id);
    return response({ ok:true });
  }
  getRun(id: string) { return [...this.sql.exec<Run>('SELECT * FROM runs WHERE id=?', id)][0]; }
  poll(data: JsonObject, now: number) {
    const active = data.activeId;
    if (active !== null && (typeof active !== 'string' || active.length > 120)) return error('Invalid runner ID.', 400);
    this.sql.exec('INSERT OR REPLACE INTO runner(singleton,seen,active) VALUES(1,?,?)', now, active);
    if (active) {
      const run = this.getRun(active);
      if (run?.status !== 'running') return response({ job:null, decision:null, cancel:true });
      this.sql.exec('UPDATE runs SET seen=? WHERE id=?', now, active);
      return response({ job:null, decision:run.decision && JSON.parse(run.decision) });
    }
    const [job] = this.sql.exec<Pick<Run, 'id' | 'idea' | 'surface'>>("SELECT id,idea,surface FROM runs WHERE status='queued' LIMIT 1");
    if (job) this.sql.exec("UPDATE runs SET status='running', seen=? WHERE id=?", now, job.id);
    return response({ job: job ? { id: job.id, idea: job.idea, surface: job.surface ?? undefined } : null, decision:null });
  }
  update(data: JsonObject, now: number) {
    if (typeof data.id !== 'string' || !['running','done','failed'].includes(String(data.status)) || !Array.isArray(data.events) || data.events.length > 2500)
      return error('Invalid run update.', 400);
    const run = this.getRun(data.id);
    if (!run) return error('Run unavailable.', 404);
    if ((run.status === 'done' || run.status === 'failed') && run.status === data.status) return response({ ok:true });
    if (run.status !== 'running') return error('Run is no longer active.', 409);
    let zip: string | null = null;
    if (data.zip != null) {
      if (data.status !== 'done' || typeof data.zip !== 'string' || !data.zip.startsWith('UEsDB') ||
          data.zip.length > 512 * 1024 || data.zip.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data.zip))
        return error('Invalid project archive.', 400);
      zip = data.zip;
    }
    const events = data.events.flatMap(e => publicEvent(e, run.id));
    const review = data.status === 'running' ? publicReview(data.review) : null;
    const keep = review?.status === 'pending' && run.review && JSON.parse(run.review).revision === review.revision;
    const message = data.status === 'failed' ? publicBuildError(data.error) : null;
    this.sql.exec('UPDATE runs SET status=?,seen=?,events=?,review=?,decision=?,error=?,zip=? WHERE id=?',
      String(data.status), now, JSON.stringify(events), review ? JSON.stringify(review) : null, keep ? run.decision : null, message, zip, run.id);
    return response({ ok:true });
  }
}

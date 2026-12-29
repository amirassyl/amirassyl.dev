import { government } from "./government";

// Redirects www to the apex, answers Pixel Amir's chat at /api/chat, forwards
// /o to a note in Amir's Obsidian vault, and serves everything else from static assets.
import { handleChat, type ChatEnv } from './chat';
import { handleChatLog, type Waiter } from './chat-log';
import { handleNotes, type NotesEnv } from './notes';
import { handleObsidian } from './obsidian';

import { handleFactory, type FactoryEnv } from './factory';
export { FactoryQueue } from './factory';

type Env = ChatEnv & FactoryEnv & NotesEnv;

const APEX = 'amirassyl.dev';

// Pixel Amir's facts file is for the Worker only (worker/chat.ts reads it straight from the assets).
function isPrivateFile(pathname: string): boolean {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // Not valid encoding: compare it as it is.
  }
  return /^[\\/]+twin([\\/]|$)/i.test(path);
}

export default {
  async fetch(request: Request, env: Env, ctx: Waiter): Promise<Response> {
    const url = new URL(request.url);

    if (url.hostname === `www.${APEX}`) {
      url.protocol = 'https:';
      url.hostname = APEX;
      url.port = '';
      return Response.redirect(url.toString(), 301);
    }

    if (url.pathname === "/api/ai-government") return government(request, env);

    if (url.pathname.startsWith('/api/helper-preview/')) return handleFactory(request, env);
    if (url.pathname.startsWith('/api/factory/')) return handleFactory(request, env);
    if (url.pathname === '/api/chat') return handleChat(request, env, ctx);
    if (url.pathname.startsWith('/api/pixie/')) return handleNotes(request, env); // notes to Amir and his replies
    if (url.pathname === '/pixie-log' || url.pathname.startsWith('/pixie-log/')) return handleChatLog(request, env, ctx); // private, password-protected
    if (url.pathname === '/o') return handleObsidian(url);

    if (isPrivateFile(url.pathname)) return env.ASSETS.fetch(new URL('/404', url).toString()).then((page) => new Response(page.body, { status: 404, headers: page.headers }));

    const asset = await env.ASSETS.fetch(request);
    const guidePages = ['/ai-government/', '/ai-government/index.html', '/ai-government/helper-status.html', '/ai-government/helper-status'];
    if (!guidePages.includes(url.pathname) || !asset.headers.get('Content-Type')?.includes('text/html')) return asset;

    // Only the guide and its resume page embed factory releases.
    const policy = asset.headers.get('Content-Security-Policy');
    if (!policy) return asset;
    const headers = new Headers(asset.headers);
    headers.set('Content-Security-Policy', policy.replace(/(^|;\s*)frame-src\s+[^;]+/, (_, prefix) =>
      prefix + 'frame-src ' + url.origin + '/api/helper-preview/'
    ));
    return new Response(asset.body, {status:asset.status, statusText:asset.statusText, headers});
  },
};

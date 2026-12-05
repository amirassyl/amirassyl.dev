import { government } from "./government";

// Redirects www to the apex, answers Pixel Amir's chat at /api/chat, forwards
// /o to a note in Amir's Obsidian vault, and serves everything else from static assets.
import { handleChat, type ChatEnv } from './chat';
import { handleObsidian } from './obsidian';

import { handleFactory, type FactoryEnv } from './factory';
export { FactoryQueue } from './factory';

type Env = ChatEnv & FactoryEnv;

const APEX = 'amirassyl.dev';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.hostname === `www.${APEX}`) {
      url.protocol = 'https:';
      url.hostname = APEX;
      url.port = '';
      return Response.redirect(url.toString(), 301);
    }

    if (url.pathname === "/api/ai-government") return government(request, env);

    if (url.pathname.startsWith('/api/factory/')) return handleFactory(request, env);
    if (url.pathname === '/api/chat') return handleChat(request, env);
    if (url.pathname === '/o') return handleObsidian(url);

    return env.ASSETS.fetch(request);
  },
};

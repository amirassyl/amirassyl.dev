import type {ChatEnv} from './chat';

export async function government(request: Request, env: ChatEnv) {
  if (request.method !== 'POST' || request.headers.get('Origin') !== new URL(request.url).origin)
    return new Response(null, {status:403});
  if (!env.GEMINI_API_KEY) return new Response(null,{status:503});
  if (env.CHAT_VISITOR_LIMIT && !(await env.CHAT_VISITOR_LIMIT.limit({key:'gov-'+request.headers.get('CF-Connecting-IP')})).success)
    return new Response(null,{status:429});
  if (env.CHAT_SITE_LIMIT && !(await env.CHAT_SITE_LIMIT.limit({key:'all'})).success)
    return new Response(null,{status:429});
  const body = await request.json().catch(()=>null) as {text?:unknown} | null;
  if (typeof body?.text !== 'string' || body.text.length > 500) return new Response(null,{status:400});
  const catalog = await env.ASSETS.fetch(new URL('/ai-government/routes.json',request.url).href).then(r=>r.json());
  const upstream = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',{
    method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},
    body:JSON.stringify({systemInstruction:{parts:[{text:'Classify a Kazakhstan government service request. Return only the exact ID from the catalog when the intent clearly matches. Return business or document if ambiguous within those groups. Otherwise return unknown. Catalog: '+JSON.stringify(catalog)}]},contents:[{role:'user',parts:[{text:body.text}]}],generationConfig:{maxOutputTokens:120,thinkingConfig:{thinkingLevel:'minimal'}}})
  });
  if (!upstream.ok) return new Response(null,{status:503});
  const result=await upstream.json() as {candidates?:{content?:{parts?:{text?:string}[]}}[]};
  return Response.json({id:result.candidates?.[0]?.content?.parts?.at(-1)?.text?.trim()},{headers:{'Cache-Control':'no-store'}});
}

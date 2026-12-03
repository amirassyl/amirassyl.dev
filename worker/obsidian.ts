// /o?f=<vault-relative note path>: forwards to the note in Amir's Obsidian vault.
// Telegram only makes http(s) links tappable, so report pings link here and
// this page hands off to the obsidian:// scheme. It can only ever open a note
// in the ai-obsidian vault, so it is not an open redirect.

const VAULT = 'ai-obsidian';
const MAX_PATH = 400;

export function handleObsidian(url: URL): Response {
  const file = (url.searchParams.get('f') ?? '').trim().replace(/\.md$/i, '');
  if (!file || file.length > MAX_PATH || /[\u0000-\u001f\u007f]/.test(file)) {
    return new Response('Missing or invalid note path.', { status: 400, headers: baseHeaders('text/plain; charset=utf-8') });
  }

  const target = `obsidian://open?vault=${encodeURIComponent(VAULT)}&file=${encodeURIComponent(file)}`;
  const href = target.replace(/&/g, '&amp;');
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta http-equiv="refresh" content="0;url=${href}">
<title>Opening in Obsidian</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 16px/1.5 system-ui, sans-serif; }
  a { padding: 0.8rem 1.4rem; border-radius: 0.6rem; border: 1px solid currentColor; color: inherit; text-decoration: none; }
</style>
</head>
<body><a href="${href}">Open in Obsidian</a></body>
</html>`;

  return new Response(html, { headers: baseHeaders('text/html; charset=utf-8') });
}

function baseHeaders(type: string): Headers {
  return new Headers({
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
}

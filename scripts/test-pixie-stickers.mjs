// Run with npm run test:pixie-stickers. Set CHROME_BIN to an alternate Chromium executable.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const stickerDir = join(root, 'public/pixie-stickers');
const motionFile = (await readdir(stickerDir)).sort().find(name => /^motion-[a-z-]+\.webp$/.test(name));
assert.ok(motionFile, 'Expected an animated sticker in public/pixie-stickers');
const motionKey = motionFile.slice(0, -5);
const steps = [
  { message: 'Big news!', key: motionKey, text: 'Woohoo!' },
  { message: 'How did you build it?', text: 'With Astro' },
  { message: 'That sounds good', key: 'missing-art', text: 'Sounds good!' },
  { message: 'Thanks', text: 'Anytime' },
];

// Executed in the real widget page. Record what a visitor sees after every response.
async function exercise(messages) {
  const find = selector => document.querySelector(selector);
  const input = find('.twin-form input');
  async function waitForReply() {
    while (input.disabled) await new Promise(resolve => setTimeout(resolve, 10));
  }
  find('.twin-me').click();
  await waitForReply();
  const replies = [];
  for (const message of messages) {
    input.value = message;
    find('.twin-form').requestSubmit();
    await waitForReply();
    const line = find('.twin-log').lastElementChild;
    const image = line.querySelector('img');
    replies.push({
      text: line.textContent,
      src: image ? new URL(image.currentSrc).pathname : null,
      alt: image?.alt,
      loaded: Boolean(image?.naturalWidth && image.getBoundingClientRect().width),
    });
  }
  return { reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, replies };
}

const assets = new Map([
  ['/twin.js', [join(root, 'public/twin.js'), 'application/javascript']],
  ['/style.css', [join(root, 'src/styles/global.css'), 'text/css']],
  ...['', 'stills/'].map(dir => [
    '/pixie-stickers/' + dir + motionFile, [join(stickerDir, dir, motionFile), 'image/webp'],
  ]),
]);
const page = `<!doctype html><link rel="stylesheet" href="/style.css"><body><script src="/twin.js"></script>
<script>
const report = data => fetch('/report', {method:'POST', body:JSON.stringify(data)});
(${exercise.toString()})(${JSON.stringify(steps.map(step => step.message))})
  .then(report, err => report({error: String(err)}));
</script></body>`;

async function run(reduced) {
  const history = [];
  let accept, fail;
  const report = new Promise((resolve, reject) => { accept = resolve; fail = reject; });
  const server = createServer(async (req, res) => {
    try {
      if (req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(page);
      if (req.method === 'POST') {
        let body = '';
        for await (const chunk of req) body += chunk;
        const data = JSON.parse(body);
        if (req.url === '/report') {
          accept(data);
          return res.end();
        }
        if (req.url === '/api/chat') {
          const step = steps[history.length];
          assert.equal(data.messages.at(-1).text, step.message);
          history.push(data.messages);
          res.setHeader('X-Pixie-Tone', 'ok');
          if (step.key) res.setHeader('X-Pixie-Sticker', step.key);
          return res.end(step.text);
        }
      }
      if (assets.has(req.url)) {
        const [file, type] = assets.get(req.url);
        return res.writeHead(200, { 'Content-Type': type }).end(await readFile(file));
      }
      res.writeHead(404).end();
    } catch (error) {
      fail(error);
      res.destroy();
    }
  });
  const profile = await mkdtemp(join(tmpdir(), 'pixie-sticker-test-'));
  let browser, timer, closed;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const executable = process.env.CHROME_BIN || (process.platform === 'darwin'
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
    browser = spawn(executable, [
      '--headless', '--no-first-run', '--disable-background-networking',
      '--user-data-dir=' + profile,
      ...(reduced ? ['--force-prefers-reduced-motion'] : ['--force-prefers-no-reduced-motion']),
      'http://127.0.0.1:' + server.address().port,
    ], { stdio: 'ignore' });
    closed = new Promise(resolve => browser.once('close', resolve));
    browser.once('error', fail);
    browser.once('exit', code => fail(new Error('Chrome exited before reporting: ' + code)));
    timer = setTimeout(() => fail(new Error('Timed out waiting for the chat widget')), 30000);
    const result = await report;
    assert.ok(!result.error, result.error);
    assert.equal(result.reduced, reduced);
    const expectedPath = '/pixie-stickers/' + (reduced ? 'stills/' : '') + motionFile;
    assert.deepEqual(result.replies[0], { text: '', src: expectedPath, alt: steps[0].text, loaded: true });
    for (const [i, reply] of result.replies.slice(1).entries()) {
      assert.equal(reply.text, steps[i + 1].text);
      assert.equal(reply.src, null);
    }
    assert.equal(history[1].at(-2).text, `[sent sticker: ${motionKey}] ${steps[0].text}`);
    assert.equal(history[3].at(-2).text, steps[2].text);
    console.log('PASS', reduced ? 'reduced motion' : 'full motion', expectedPath, 'and text fallback');
  } finally {
    clearTimeout(timer);
    browser?.kill();
    if (closed) await closed;
    server.closeAllConnections();
    server.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
}

await run(false);
await run(true);

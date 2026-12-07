// Meadow: out at the left and right edges, where the dot grid fades away, the dots
// near the pointer bloom into pressed flowers, stay a while, then close back into
// dots and fade, so sweeping the edge leaves a short-lived meadow behind.
//
// Same flipbook technique as the ladybug: each species is one sprite strip of six
// frames (tiny bud -> fully open), painted with ChatGPT from a pressed-flower reference.
// Flowers sit exactly on the background dots (body::before in global.css), so they
// read the same grid tokens. Self-contained: makes its own canvas, needs no markup.
(() => {
  if (!matchMedia('(hover: hover)').matches) return; // pointer devices only
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const BASE = document.currentScript?.dataset.frames || '/meadow/';
  const SPECIES = Number(document.currentScript?.dataset.species || 9);
  const FRAMES = 6;
  const REACH = 46; // px around the pointer in which dots may bloom
  const EDGE_START = 0.5; // dot strength below which the meadow begins (1 = full dots)
  const SIZE = [15, 26]; // px across a fully open flower: inner edge -> outer edge
  const OPEN_MS = 75; // per frame while blooming
  const CLOSE_MS = 120; // per frame while closing
  const HOLD_MS = [1800, 4200]; // how long a flower stays open
  const FADE_MS = 450; // the closed bud fading back into the grid
  const MAX = 120; // flowers on screen at once
  const SPAWN_PER_MOVE = 2; // at most this many new flowers per pointer event

  const sheets = Array.from({ length: SPECIES }, (_, i) => {
    const img = new Image();
    img.src = `${BASE}flower-${i + 1}.webp`;
    return img;
  });

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.className = 'meadow';
  Object.assign(canvas.style, {
    position: 'fixed',
    inset: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
    zIndex: '-1', // with the dots, under everything else
  });
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  const root = document.documentElement;
  const css = getComputedStyle(root);
  const px = (name, fallback) => parseFloat(css.getPropertyValue(name)) || fallback;
  const pct = (name, fallback) => (parseFloat(css.getPropertyValue(name)) || fallback) / 100;
  const gap = px('--dot-gap', 22);
  const fadeX = pct('--dot-fade-x', 32);

  let W = 0, H = 0, dpr = 1;
  function resize() {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = root.clientWidth;
    H = root.clientHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
  }
  resize();
  addEventListener('resize', resize);

  // dot strength from the side mask: 0 at the window edge, 1 once fadeX in
  const strength = (x) => Math.min(1, Math.min(x, W - x) / (fadeX * W));

  const flowers = new Map(); // "col,row" -> flower
  let raf = 0;
  const rand = (a, b) => a + Math.random() * (b - a);

  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      const x = e.clientX, y = e.clientY;
      if (strength(x) > EDGE_START) return;
      // background-position: center puts a dot at the middle of the window
      const cx = W / 2, cy = H / 2;
      const c0 = Math.ceil((x - REACH - cx) / gap), c1 = Math.floor((x + REACH - cx) / gap);
      const r0 = Math.ceil((y - REACH - cy) / gap), r1 = Math.floor((y + REACH - cy) / gap);
      const free = [];
      for (let c = c0; c <= c1; c++) {
        for (let r = r0; r <= r1; r++) {
          const dx = cx + c * gap, dy = cy + r * gap;
          if (Math.hypot(dx - x, dy - y) > REACH || flowers.has(c + ',' + r)) continue;
          const edge = 1 - strength(dx) / EDGE_START; // 0 where the meadow starts, 1 at the edge
          if (edge > 0) free.push({ c, r, x: dx, y: dy, edge });
        }
      }
      let made = 0;
      while (free.length && made < SPAWN_PER_MOVE && flowers.size < MAX) {
        const spot = free.splice(Math.floor(Math.random() * free.length), 1)[0];
        if (Math.random() > 0.25 + 0.6 * spot.edge) continue; // thinner toward the inner edge
        flowers.set(spot.c + ',' + spot.r, {
          x: spot.x,
          y: spot.y,
          sheet: sheets[Math.floor(Math.random() * sheets.length)],
          size: SIZE[0] + (SIZE[1] - SIZE[0]) * spot.edge * rand(0.75, 1.1),
          angle: rand(0, Math.PI * 2),
          born: performance.now(),
          hold: rand(...HOLD_MS),
        });
        made++;
      }
      if (made && !raf) raf = requestAnimationFrame(draw);
    },
    { passive: true },
  );

  // frame (0..5) and opacity for a flower's age
  function look(f, now) {
    const t = now - f.born;
    const open = OPEN_MS * (FRAMES - 1);
    if (t < open) return [Math.floor(t / OPEN_MS), Math.min(1, t / 120)];
    if (t < open + f.hold) return [FRAMES - 1, 1];
    const c = t - open - f.hold;
    const close = CLOSE_MS * (FRAMES - 1);
    if (c < close) return [FRAMES - 1 - Math.floor(c / CLOSE_MS), 1];
    const fade = c - close;
    return fade < FADE_MS ? [0, 1 - fade / FADE_MS] : null;
  }

  function draw(now) {
    raf = 0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    for (const [key, f] of flowers) {
      const l = look(f, now);
      if (!l) { flowers.delete(key); continue; }
      const s = f.sheet;
      if (!s.complete || !s.naturalWidth) continue;
      const fw = s.naturalWidth / FRAMES, fh = s.naturalHeight;
      ctx.globalAlpha = l[1];
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.angle);
      ctx.drawImage(s, l[0] * fw, 0, fw, fh, -f.size / 2, -f.size / 2, f.size, f.size);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (flowers.size) raf = requestAnimationFrame(draw);
  }

  // the page scrolling does not move the fixed dot grid, so nothing to do on scroll
})();

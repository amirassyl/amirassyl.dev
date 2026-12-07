// Meadow: the dot grid only covers an irregular oval around the page's content.
// Past its wobbly edge the dots thin out and vanish, and out there, around the
// pointer, they bloom into pressed flowers instead, stay a while, then close back
// into buds and fade, so sweeping the outskirts leaves a short-lived meadow behind.
//
// While this runs it draws the dots itself (on a canvas, same grid tokens as the
// CSS dots in global.css) and adds .meadow-on to <html>, which hides the CSS dots.
// Touch screens and reduced motion keep the plain CSS grid.
//
// Flowers use the ladybug's flipbook technique: each species is one sprite strip of
// six frames (tiny bud -> fully open), painted with ChatGPT from a pressed-flower
// reference.
(() => {
  if (!matchMedia('(hover: hover)').matches) return; // pointer devices only
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const script = document.currentScript;
  const BASE = script?.dataset.frames || '/meadow/';
  const SPECIES = Number(script?.dataset.species || 9);
  const FRAMES = 6;

  // the oval: content box + padding, stretched so its corners sit inside the oval
  const PAD = 36; // px around the content box
  const STRETCH = 1.18; // ellipse radius per half side; ~1.41 would clear the corners fully
  const MAX_FILL = [0.45, 0.43]; // ...but the oval never spans more than 90% / 86% of the window,
  // so the meadow wraps all the way round, top and bottom included
  const WOBBLE = [0.07, 0.05, 0.035]; // size of the 3rd, 5th, 7th wave around the edge
  const EDGE_SOFT = 0.16; // how far (as oval radius) the dots take to fade out past the edge
  const MEADOW_DEPTH = 0.35; // flowers reach full size and density this far past the edge

  const REACH = 46; // px around the pointer in which dots may bloom
  const SIZE = [14, 26]; // px across an open flower: just past the edge -> deep outside
  const OPEN_MS = 75; // per frame while blooming
  const CLOSE_MS = 120; // per frame while closing
  const HOLD_MS = [1800, 4200]; // how long a flower stays open
  const FADE_MS = 450; // the closed bud fading away
  const MAX = 140; // flowers on screen at once
  const SPAWN_PER_MOVE = 2; // at most this many new flowers per pointer event

  const sheets = Array.from({ length: SPECIES }, (_, i) => {
    const img = new Image();
    img.src = `${BASE}flower-${i + 1}.webp`;
    return img;
  });

  const root = document.documentElement;
  const layer = (z) => {
    const c = document.createElement('canvas');
    c.setAttribute('aria-hidden', 'true');
    c.className = 'meadow';
    Object.assign(c.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: z });
    document.body.appendChild(c);
    return c;
  };
  const dotCanvas = layer('-1');
  const flowerCanvas = layer('-1'); // later in the DOM, so above the dots
  const dctx = dotCanvas.getContext('2d');
  const fctx = flowerCanvas.getContext('2d');
  root.classList.add('meadow-on');

  const css = () => getComputedStyle(root);
  const gap = parseFloat(css().getPropertyValue('--dot-gap')) || 22;
  const dotSize = parseFloat(css().getPropertyValue('--dot-size')) || 1;
  const phase = [0, 0, 0].map(() => Math.random() * Math.PI * 2); // a new shape per visit

  let W = 0, H = 0, dpr = 1;
  let oval = { cx: 0, cy: 0, rx: 1, ry: 1 };

  function frameRect() {
    const el = document.querySelector('[data-meadow-frame], #main .page') || document.getElementById('main');
    const r = el ? el.getBoundingClientRect() : { left: W * 0.25, right: W * 0.75, top: 0, bottom: H };
    // only the part on screen counts, so long pages keep an oval inside the window
    const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, H);
    return { left: r.left, right: r.right, top: Math.min(top, bottom), bottom: Math.max(top, bottom) };
  }

  function measure() {
    const r = frameRect();
    oval = {
      cx: (r.left + r.right) / 2,
      cy: (r.top + r.bottom) / 2,
      rx: Math.min(W * MAX_FILL[0], ((r.right - r.left) / 2 + PAD) * STRETCH),
      ry: Math.min(H * MAX_FILL[1], Math.max(120, ((r.bottom - r.top) / 2 + PAD) * STRETCH)),
    };
  }

  // 1 on the oval's edge, <1 inside, >1 outside; the edge wobbles with the angle
  function reach(x, y) {
    const dx = (x - oval.cx) / oval.rx, dy = (y - oval.cy) / oval.ry;
    const a = Math.atan2(dy, dx);
    const wobble = 1 + WOBBLE[0] * Math.sin(3 * a + phase[0]) + WOBBLE[1] * Math.sin(5 * a + phase[1]) + WOBBLE[2] * Math.sin(7 * a + phase[2]);
    return Math.hypot(dx, dy) / wobble;
  }

  function drawDots() {
    dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dctx.clearRect(0, 0, W, H);
    dctx.fillStyle = css().getPropertyValue('--dot').trim() || '#c2c2b9';
    // background-position: center put a dot at the middle of the window; keep that grid
    const x0 = (W / 2) % gap, y0 = (H / 2) % gap;
    for (let x = x0; x < W; x += gap) {
      for (let y = y0; y < H; y += gap) {
        const d = reach(x, y);
        const a = d <= 1 ? 1 : 1 - (d - 1) / EDGE_SOFT;
        if (a <= 0) continue;
        dctx.globalAlpha = a;
        dctx.beginPath();
        dctx.arc(x, y, dotSize, 0, Math.PI * 2);
        dctx.fill();
      }
    }
    dctx.globalAlpha = 1;
  }

  function resize() {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = root.clientWidth;
    H = root.clientHeight;
    for (const c of [dotCanvas, flowerCanvas]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    measure();
    drawDots();
  }
  resize();
  addEventListener('resize', resize);
  addEventListener('load', resize); // fonts and images can move the content box
  // long pages: the visible part of the content changes as you scroll
  let scrollQueued = false;
  addEventListener('scroll', () => {
    if (scrollQueued) return;
    scrollQueued = true;
    requestAnimationFrame(() => { scrollQueued = false; measure(); drawDots(); });
  }, { passive: true });
  // day/night switch changes the dot colour
  new MutationObserver(drawDots).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  // ---- flowers ---------------------------------------------------------------
  const flowers = new Map(); // "col,row" -> flower
  let raf = 0;
  const rand = (a, b) => a + Math.random() * (b - a);

  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const x = e.clientX, y = e.clientY;
    if (reach(x, y) < 0.9) return; // well inside the oval: nothing blooms
    const x0 = (W / 2) % gap, y0 = (H / 2) % gap;
    const c0 = Math.ceil((x - REACH - x0) / gap), c1 = Math.floor((x + REACH - x0) / gap);
    const r0 = Math.ceil((y - REACH - y0) / gap), r1 = Math.floor((y + REACH - y0) / gap);
    const free = [];
    for (let c = c0; c <= c1; c++) {
      for (let r = r0; r <= r1; r++) {
        const dx = x0 + c * gap, dy = y0 + r * gap;
        const key = c + ',' + r;
        if (flowers.has(key) || Math.hypot(dx - x, dy - y) > REACH) continue;
        const depth = Math.min(1, (reach(dx, dy) - 1) / MEADOW_DEPTH); // 0 at the edge -> 1 deep outside
        if (depth > 0) free.push({ key, x: dx, y: dy, depth });
      }
    }
    let made = 0;
    while (free.length && made < SPAWN_PER_MOVE && flowers.size < MAX) {
      const s = free.splice(Math.floor(Math.random() * free.length), 1)[0];
      if (Math.random() > 0.3 + 0.6 * s.depth) continue; // sparser near the edge
      flowers.set(s.key, {
        x: s.x,
        y: s.y,
        sheet: sheets[Math.floor(Math.random() * sheets.length)],
        size: (SIZE[0] + (SIZE[1] - SIZE[0]) * s.depth) * rand(0.8, 1.1),
        angle: rand(0, Math.PI * 2),
        born: performance.now(),
        hold: rand(...HOLD_MS),
      });
      made++;
    }
    if (made && !raf) raf = requestAnimationFrame(draw);
  }, { passive: true });

  // frame (0..5) and opacity for a flower's age, or null once it is gone
  function look(f, now) {
    const t = Math.max(0, now - f.born);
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
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fctx.clearRect(0, 0, W, H);
    for (const [key, f] of flowers) {
      const l = look(f, now);
      if (!l) { flowers.delete(key); continue; }
      const s = f.sheet;
      if (!s.complete || !s.naturalWidth) continue;
      const fw = s.naturalWidth / FRAMES, fh = s.naturalHeight;
      fctx.globalAlpha = l[1];
      fctx.save();
      fctx.translate(f.x, f.y);
      fctx.rotate(f.angle);
      fctx.drawImage(s, l[0] * fw, 0, fw, fh, -f.size / 2, -f.size / 2, f.size, f.size);
      fctx.restore();
    }
    fctx.globalAlpha = 1;
    if (flowers.size) raf = requestAnimationFrame(draw);
  }
})();

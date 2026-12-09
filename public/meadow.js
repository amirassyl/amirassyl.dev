// Meadow: an irregular oval sits around the page's content. The dot grid covers the
// whole window but grows fainter the further a dot is from the middle. Outside the
// oval's wobbly edge, around the pointer, the dots bloom into pressed flowers, stay
// a while, then close back into buds and fade, so sweeping the outskirts leaves a
// short-lived meadow behind; linger out there and a slow melody plays, each note
// opening a flower (sounds in sound.js). Inside the oval tiny cursor flowers sprout instead,
// and the two blend into each other across a wide band around the edge (BLEND).
//
// While this runs it draws the dots itself (on a canvas, same grid tokens as the
// CSS dots in global.css) and adds .meadow-on to <html>, which hides the CSS dots.
// Touch screens and reduced motion keep the plain CSS grid.
//
// Flowers use the ladybug's flipbook technique: each species is one sprite strip of
// six frames (tiny bud -> fully open), painted with ChatGPT from a pressed-flower
// reference.
//
// Inside the oval the same flowers stand in for the old cursor dots: as the pointer
// moves, a few tiny ones sprout under its path (no spring, they stay where they grew),
// open, and are gone within a second. Small, sparse and silent.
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
  const DOT_FULL = 0.5; // dots are at full strength up to this far out (1 = the oval's edge)
  const DOT_FAINT = 1.7; // ...and fade to their faintest this far out
  const DOT_MIN = 0.12; // the faintest a dot gets, at the window's corners
  const TRAIL_BAND = [0.8, 0.97]; // trail.js's place emoji and name photo fade out between these distances
  // Cursor flowers (sprouts) hand over to the meadow gradually across this band of the
  // oval, so there is no line: sprouts thin out as meadow flowers grow in, and meadow
  // flowers start out sprout-like (small, close to the cursor, quick) and fill out deeper.
  const BLEND = [0.78, 1.35]; // reach where the meadow starts -> where it is at full strength
  const MEADOW_DEPTH = 0.35; // flowers reach full size and density this far past the edge

  const REACH = 46; // px around the pointer in which dots may bloom
  const SIZE = [9, 26]; // px across an open flower: just past the edge -> deep outside
  const OPEN_MS = 75; // per frame while blooming
  const CLOSE_MS = 120; // per frame while closing
  const HOLD_MS = [1800, 4200]; // how long a flower stays open
  const FADE_MS = 450; // the closed bud fading away
  const MAX = 600; // flowers on screen at once (was 140; hold is unchanged, so lifetime still thins them out)
  const SPAWN_PER_MOVE = 2; // at most this many new flowers per pointer event

  // cursor flowers inside the oval (they replace trail.js's dots)
  const SPROUT_SPACING = 30; // px the pointer travels between two sprouts
  const SPROUT_SKIP = 0.35; // chance a due sprout is skipped, so the path stays sparse
  const SPROUT_JITTER = 7; // px a sprout may sit off the cursor's exact path
  const SPROUT_SIZE = [8, 12]; // px across when open
  const SPROUT_TIMES = { open: 45, hold: [120, 320], close: 60, fade: 220 }; // ms
  const SPROUT_MAX = 24;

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
        const t = Math.min(1, Math.max(0, (reach(x, y) - DOT_FULL) / (DOT_FAINT - DOT_FULL)));
        dctx.globalAlpha = 1 - (1 - DOT_MIN) * t * t * (3 - 2 * t); // smoothstep fade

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

  // trail.js asks how strong its cursor dots may be here: 1 inside, 0 at the meadow
  window.meadow = {
    trailStrength: (x, y) => Math.min(1, Math.max(0, (TRAIL_BAND[1] - reach(x, y)) / (TRAIL_BAND[1] - TRAIL_BAND[0]))),
  };

  // ---- flowers ---------------------------------------------------------------
  const flowers = new Map(); // "col,row" -> flower
  let raf = 0, outsideSince = 0;
  const rand = (a, b) => a + Math.random() * (b - a);

  // 0 = only sprouts, 1 = full meadow; smoothstep across BLEND
  function meadowWeight(x, y) {
    const t = Math.min(1, Math.max(0, (reach(x, y) - BLEND[0]) / (BLEND[1] - BLEND[0])));
    return t * t * (3 - 2 * t);
  }
  const lerp = (a, b, t) => a + (b - a) * t;

  // free grid spots in the meadow band within `radius` of (x, y), with how deep in each is
  function freeSpots(x, y, radius) {
    const x0 = (W / 2) % gap, y0 = (H / 2) % gap;
    const c0 = Math.ceil((x - radius - x0) / gap), c1 = Math.floor((x + radius - x0) / gap);
    const r0 = Math.ceil((y - radius - y0) / gap), r1 = Math.floor((y + radius - y0) / gap);
    const free = [];
    for (let c = c0; c <= c1; c++) {
      for (let r = r0; r <= r1; r++) {
        const dx = x0 + c * gap, dy = y0 + r * gap;
        const key = c + ',' + r;
        if (flowers.has(key) || Math.hypot(dx - x, dy - y) > radius) continue;
        const depth = meadowWeight(dx, dy); // 0 where the meadow starts -> 1 deep outside
        if (depth > 0.02) free.push({ key, x: dx, y: dy, depth });
      }
    }
    return free;
  }

  function plant(s) {
    const kind = Math.floor(Math.random() * sheets.length);
    flowers.set(s.key, {
      x: s.x,
      y: s.y,
      sheet: sheets[kind],
      size: (SIZE[0] + (SIZE[1] - SIZE[0]) * s.depth) * rand(0.8, 1.1),
      angle: rand(0, Math.PI * 2),
      born: performance.now(),
      // near the inner side of the band they live like sprouts, deeper out like the meadow
      hold: lerp(rand(...SPROUT_TIMES.hold), rand(...HOLD_MS), s.depth),
      times: {
        open: lerp(SPROUT_TIMES.open, OPEN_MS, s.depth),
        close: lerp(SPROUT_TIMES.close, CLOSE_MS, s.depth),
        fade: lerp(SPROUT_TIMES.fade, FADE_MS, s.depth),
      },
    });
    if (!raf) raf = requestAnimationFrame(draw);
  }

  const sprouts = []; // cursor flowers inside the oval, separate so they never count toward the sound
  let lastSprout = null, pressed = false;
  function sprout(x, y, e) {
    if (pressed) { lastSprout = null; return; }
    // stay out of media, dialogs, Pixel Amir, and the place names / name that trail.js decorates
    const t = e.target instanceof Element ? e.target : null;
    if (t && t.closest('.frame, dialog, .twin, [data-place], [data-me]')) { lastSprout = null; return; }
    if (!lastSprout) { lastSprout = { x, y }; return; }
    if (Math.hypot(x - lastSprout.x, y - lastSprout.y) < SPROUT_SPACING) return;
    lastSprout = { x, y };
    // fewer and fewer sprouts as the meadow takes over
    if (Math.random() < SPROUT_SKIP || Math.random() < meadowWeight(x, y) || sprouts.length >= SPROUT_MAX) return;
    const sx = x + rand(-SPROUT_JITTER, SPROUT_JITTER), sy = y + rand(-SPROUT_JITTER, SPROUT_JITTER);
    sprouts.push({
      x: sx,
      y: sy,
      sheet: sheets[Math.floor(Math.random() * sheets.length)],
      size: rand(...SPROUT_SIZE),
      angle: rand(0, Math.PI * 2),
      born: performance.now(),
      hold: rand(...SPROUT_TIMES.hold),
    });
    if (!raf) raf = requestAnimationFrame(draw);
  }
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0) pressed = true; });
  for (const ev of ['pointerup', 'pointercancel', 'blur']) addEventListener(ev, () => { pressed = false; });

  const pointer = { x: 0, y: 0, inside: false, t: 0, speed: 0 };
  // pointer speed for the shimmer: px/ms smoothed, as 0 (slow drift) .. 1 (quick flick)
  const speedLevel = () => 1 - Math.exp(-pointer.speed / 1.2);
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const x = e.clientX, y = e.clientY, now = performance.now();
    if (pointer.t) {
      const dt = now - pointer.t;
      const step = Math.hypot(x - pointer.x, y - pointer.y) / Math.max(4, dt);
      pointer.speed = dt > 120 ? step : pointer.speed * 0.7 + step * 0.3; // after a pause, start fresh
    }
    pointer.x = x; pointer.y = y; pointer.t = now; pointer.inside = true;
    const m = meadowWeight(x, y);
    // the melody counts time spent past the oval's edge
    if (reach(x, y) < 1) outsideSince = 0;
    else if (!outsideSince) outsideSince = performance.now();
    if (m < 1) sprout(x, y, e);
    else lastSprout = null;
    if (m <= 0) return;
    // the meadow's reach around the cursor widens from sprout-close to full
    const free = freeSpots(x, y, lerp(14, REACH, m));
    let made = 0;
    while (free.length && made < SPAWN_PER_MOVE && flowers.size < MAX) {
      const s = free.splice(Math.floor(Math.random() * free.length), 1)[0];
      if (Math.random() > 0.9 * Math.pow(s.depth, 1.4)) continue; // sparse where the meadow starts
      window.sound?.shimmer?.(s.depth, melodyStep > 0, flowers.size, speedLevel()); // softer while the melody plays
      plant(s);
      made++;
    }
  }, { passive: true });
  root.addEventListener('pointerleave', () => { pointer.inside = false; pointer.t = 0; pointer.speed = 0; outsideSince = 0; lastSprout = null; });

  // ---- melody ------------------------------------------------------------------
  // Linger out in the meadow (still or moving) and a slow melody starts; each note
  // opens a flower beside the cursor. Head back toward the content and it stops, to
  // start from the top next time. sound.js holds the notes and says when the next is due.
  const MELODY_AFTER = 3500; // ms in the meadow before the melody starts
  let melodyStep = 0, melodyTimer = 0;
  function melodyTick() {
    melodyTimer = 0;
    const lingering = pointer.inside && outsideSince && performance.now() - outsideSince >= MELODY_AFTER;
    if (!lingering || root.dataset.sound !== 'on' || document.hidden) { melodyStep = 0; return; }
    const next = window.sound?.melody?.(melodyStep, flowers.size) ?? 1;
    melodyStep++;
    const spot = freeSpots(pointer.x, pointer.y, REACH + 10);
    if (spot.length && flowers.size < MAX) plant(spot[Math.floor(Math.random() * spot.length)]);
    melodyTimer = setTimeout(melodyTick, next * 1000);
  }
  setInterval(() => {
    if (melodyTimer) return;
    if (pointer.inside && outsideSince && performance.now() - outsideSince >= MELODY_AFTER) melodyTick();
    else melodyStep = 0;
  }, 250);

  // frame (0..5) and opacity for a flower's age, or null once it is gone
  const MEADOW_TIMES = { open: OPEN_MS, close: CLOSE_MS, fade: FADE_MS };
  function look(f, now, times = MEADOW_TIMES) {
    const t = Math.max(0, now - f.born);
    const open = times.open * (FRAMES - 1);
    if (t < open) return [Math.floor(t / times.open), Math.min(1, t / 120)];
    if (t < open + f.hold) return [FRAMES - 1, 1];
    const c = t - open - f.hold;
    const close = times.close * (FRAMES - 1);
    if (c < close) return [FRAMES - 1 - Math.floor(c / times.close), 1];
    const fade = c - close;
    return fade < times.fade ? [0, 1 - fade / times.fade] : null;
  }

  function paint(f, l, alpha = 1) {
    const s = f.sheet;
    if (!s.complete || !s.naturalWidth) return;
    const fw = s.naturalWidth / FRAMES, fh = s.naturalHeight;
    fctx.globalAlpha = l[1] * alpha;
    fctx.save();
    fctx.translate(f.x, f.y);
    fctx.rotate(f.angle);
    fctx.drawImage(s, l[0] * fw, 0, fw, fh, -f.size / 2, -f.size / 2, f.size, f.size);
    fctx.restore();
  }

  function draw(now) {
    raf = 0;
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fctx.clearRect(0, 0, W, H);
    for (const [key, f] of flowers) {
      const l = look(f, now, f.times);
      if (!l) { flowers.delete(key); continue; }
      paint(f, l);
    }
    for (let i = sprouts.length - 1; i >= 0; i--) {
      const l = look(sprouts[i], now, SPROUT_TIMES);
      if (!l) { sprouts.splice(i, 1); continue; }
      paint(sprouts[i], l);
    }
    fctx.globalAlpha = 1;
    if (flowers.size || sprouts.length) raf = requestAnimationFrame(draw);
  }
})();

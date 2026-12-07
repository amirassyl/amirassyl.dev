/*
 * Ladybug: one painted ladybug that lives on the page.
 * - Point at a row ([data-ladybug]) and it flies over and lands beside the title.
 * - Leave the rows and it stays where it landed.
 * - When the cursor has been still for a while, it now and then takes off, wanders a
 *   loop around the zone and settles on another perch (a row or a [data-ladybug-perch]).
 * Six hand-painted frames: 1-2 wings open (flapped in flight), 3-6 folding on landing.
 */
(() => {
  // frames live in public/ladybug/; painted with Gemini from a watercolour plate reference
  const BASE = document.currentScript?.dataset.frames || '';
  const SRC = (i) => `${BASE}ladybug-${i}.webp`;
  const FLAP_MS = 55; // one wing beat in flight
  const FOLD_MS = 85; // each folding frame after touchdown
  const GAP = 13; // px between the bug's centre and the title's left edge
  const FIRST_VISIT_MS = 2200; // flies in this long after load
  const WANDER_EVERY = [9000, 18000]; // stillness needed before a wander (cursor and bug)
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!matchMedia('(hover: hover)').matches) return; // pointer devices only

  const zone = document.querySelector('[data-ladybug-zone]');
  if (!zone) return;
  const rows = [...zone.querySelectorAll('[data-ladybug]')];
  const perches = () => [...zone.querySelectorAll('[data-ladybug-perch]'), ...rows];

  for (let i = 1; i <= 6; i++) new Image().src = SRC(i);

  const bug = document.createElement('img');
  bug.className = 'ladybug';
  bug.alt = '';
  bug.draggable = false;
  bug.src = SRC(6);
  document.body.append(bug);

  let state = 'hidden'; // hidden | flying | folding | landed
  let pos = { x: 0, y: 0 };
  let from, to, t0, dur, arc = 0, landing = true, onArrive = null;
  let frame = 6, angle = 0, opacity = 0, foldAt = 0;
  let perch = null; // element it is sitting next to (or heading to)
  let hovering = null;
  let lastMove = performance.now();
  let raf = 0, wanderTimer = 0;

  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
  const rand = (a, b) => a + Math.random() * (b - a);

  function spotFor(el) {
    const anchor = el.matches('a, h2, h3') ? el : el.querySelector('a, .org') || el;
    const r = anchor.getBoundingClientRect();
    return { x: r.left + scrollX - GAP, y: r.top + scrollY + r.height / 2 };
  }

  function flyTo(target, { land = true, then = null } = {}) {
    from = { ...pos };
    to = target;
    landing = land;
    onArrive = then;
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    dur = Math.min(620, Math.max(280, d * 1.6));
    arc = (Math.random() < 0.5 ? -1 : 1) * Math.min(40, d * 0.18); // a little sideways bow
    t0 = performance.now();
    state = 'flying';
    if (!raf) raf = requestAnimationFrame(tick);
  }

  function settleOn(el, opts = {}) {
    perch = el;
    const target = spotFor(el);
    if (reduce) {
      pos = target; frame = 6; angle = 0; opacity = 1; state = 'landed';
      return draw();
    }
    if (state === 'hidden') {
      pos = { x: target.x - 70, y: target.y - 60 }; // arrive from up and to the left
      opacity = 0;
    }
    flyTo(target, opts);
  }

  // ---- pointer -------------------------------------------------------------
  rows.forEach((row) => {
    const enter = () => {
      hovering = row;
      if (perch === row && state !== 'hidden') return;
      settleOn(row);
    };
    row.addEventListener('pointerenter', enter);
    row.addEventListener('focusin', enter);
    row.addEventListener('pointerleave', () => { if (hovering === row) hovering = null; });
  });

  // leaving the rows: it simply stays on the row it landed on
  zone.addEventListener('pointerleave', () => { hovering = null; });

  addEventListener('pointermove', () => { lastMove = performance.now(); }, { passive: true });
  addEventListener('scroll', () => { lastMove = performance.now(); }, { passive: true });

  function goPerch(except = perch) {
    const options = perches().filter((el) => el !== except && el.getClientRects().length);
    if (!options.length) return;
    settleOn(options[Math.floor(Math.random() * options.length)]);
  }

  // ---- idle wandering --------------------------------------------------------
  function wander() {
    const zr = zone.getBoundingClientRect();
    const pad = 50;
    const pts = Array.from({ length: 2 + Math.floor(Math.random() * 2) }, () => ({
      x: rand(zr.left - pad, zr.right + pad) + scrollX,
      y: rand(zr.top - pad, zr.bottom + pad) + scrollY,
    }));
    const next = () => {
      if (hovering) return; // the visitor called it; that flight already took over
      const p = pts.shift();
      if (p) flyTo(p, { land: false, then: next });
      else goPerch();
    };
    next();
  }

  // every second: once the cursor and the bug have both been still for a random
  // 9-18 s, take a wander; the clock restarts on any pointer move or landing
  let quietSince = performance.now();
  let gap = rand(...WANDER_EVERY);
  function scheduleWander() {
    wanderTimer = setInterval(() => {
      const now = performance.now();
      if (state !== 'landed' || hovering || document.hidden) { quietSince = Math.max(quietSince, now); return; }
      if (now - Math.max(lastMove, quietSince) > gap) {
        gap = rand(...WANDER_EVERY);
        quietSince = now;
        wander();
      }
    }, 1000);
  }

  // first visit: fly in and land on a perch, then start the idle loop
  setTimeout(() => { if (state === 'hidden' && !hovering) goPerch(null); }, FIRST_VISIT_MS);
  if (!reduce) scheduleWander();
  addEventListener('resize', () => { if (state === 'landed' && perch) { pos = spotFor(perch); draw(); } });

  // ---- animation -------------------------------------------------------------
  function tick(now) {
    raf = 0;
    if (state === 'flying') {
      const elapsed = Math.max(0, now - t0); // rAF's timestamp can precede t0 by a few ms
      const p = Math.min(1, elapsed / dur);
      const e = ease(p);
      const dx = to.x - from.x, dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      const bow = Math.sin(Math.PI * e) * arc;
      pos = { x: from.x + dx * e - (dy / len) * bow, y: from.y + dy * e + (dx / len) * bow };
      // head points along the flight; the art faces up, so 0deg = moving up
      const heading = (Math.atan2(dx, -dy) * 180) / Math.PI;
      const settle = landing ? Math.max(0, (p - 0.7) / 0.3) : 0;
      angle = heading * (1 - settle);
      frame = landing && p > 0.85 ? 3 : 1 + (Math.floor(elapsed / FLAP_MS) % 2);
      opacity = Math.min(1, opacity + 0.12);
      if (p >= 1) {
        if (landing) { state = 'folding'; foldAt = now; angle = 0; }
        const cb = onArrive; onArrive = null;
        if (cb) cb();
      }
    } else if (state === 'folding') {
      frame = Math.min(6, 3 + Math.floor(Math.max(0, now - foldAt) / FOLD_MS));
      if (frame === 6) state = 'landed';
    }
    draw();
    if (state === 'flying' || state === 'folding') raf = requestAnimationFrame(tick);
  }

  function draw() {
    const src = SRC(frame);
    if (!bug.src.endsWith(src)) bug.src = src;
    bug.style.opacity = opacity;
    bug.style.transform = `translate(${pos.x}px, ${pos.y}px) translate(-50%, -50%) rotate(${angle}deg)`;
  }
})();

// Inverse dot cursor: a small white dot drawn with mix-blend-mode: difference, so it
// shows dark on the light page, light at night, and flips the letters under it.
// Over links and buttons it swells and covers the word. It sits exactly on the
// pointer (no lag), so it is the pointer. Mouse and trackpad only; touch keeps the
// native behaviour, and text fields keep their caret (the dot hides there).
// Sizes and timing are tokens in global.css (--cursor-*).
(() => {
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  if (!fine.matches) return;

  const GROW = 'a[href], button, [role="button"], summary, label, select, input[type="checkbox"], input[type="radio"], input[type="submit"], [data-cursor="grow"]';
  // inside a list column (home Projects / Experience / Contact, project and post lists)
  // the dot stays big from item to item instead of pulsing on every gap
  const GROUP = '.lists ul, ul.list, [data-cursor-group]';
  const SHRINK_DELAY = 160; // ms; also bridges gaps between links elsewhere
  const TEXT = 'input:not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]), textarea, [contenteditable=""], [contenteditable="true"]';

  const dot = document.createElement('div');
  dot.className = 'cursor-dot';
  dot.setAttribute('aria-hidden', 'true');
  dot.innerHTML = '<span></span>';
  document.body.appendChild(dot);

  const root = document.documentElement;
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  // Magnets: the sound and day/night buttons (and anything marked data-magnet) pull the
  // dot to their centre once the pointer comes within REACH px, and lean toward the
  // pointer themselves. The dot then trails the pointer instead of sitting on it.
  // Wide targets (the name) take a softer pull and lean through data-magnet-pull and
  // data-magnet-lean, so the dot is not yanked to the middle of a long word.
  const MAGNETS = '.sound-toggle, .theme-toggle, [data-magnet]';
  const REACH = 30; // px around the button where the pull starts
  const DOT_PULL = 0.75; // share of the way from the pointer to the centre at full pull
  const LEAN = 0.3; // share of the pointer's offset the button follows
  const LEAN_MAX = 6; // px
  const EASE = 0.28; // per frame, while the dot glides to or from a magnet
  const leans = new Map(); // button -> its current lean, so its true rect can be recovered

  let px = -100, py = -100; // pointer
  let x = -100, y = -100; // dot
  let tx = -100, ty = -100; // where the dot wants to be
  let gliding = false, queued = false, shrinkTimer = 0, hoverGrow = false, magnet = null;

  const lean = (el, dx, dy) => {
    const prev = leans.get(el);
    if (prev && Math.abs(prev[0] - dx) < 0.1 && Math.abs(prev[1] - dy) < 0.1) return;
    leans.set(el, [dx, dy]);
    el.style.translate = dx || dy ? `${dx.toFixed(1)}px ${dy.toFixed(1)}px` : '';
  };

  const findMagnet = () => {
    let best = null;
    for (const el of document.querySelectorAll(MAGNETS)) {
      const r = el.getBoundingClientRect();
      if (!r.width) continue;
      const [lx, ly] = leans.get(el) || [0, 0];
      const left = r.left - lx, top = r.top - ly;
      const dx = Math.max(left - px, 0, px - (left + r.width));
      const dy = Math.max(top - py, 0, py - (top + r.height));
      const d = Math.hypot(dx, dy);
      if (d < REACH && (!best || d < best.d)) {
        const pull = parseFloat(el.dataset.magnetPull) || DOT_PULL;
        const leanMax = parseFloat(el.dataset.magnetLean) || LEAN_MAX;
        best = { el, d, pull, leanMax, grow: el.dataset.magnetGrow !== 'false', cx: left + r.width / 2, cy: top + r.height / 2 };
      }
    }
    return best;
  };

  const updateGrow = () => {
    clearTimeout(shrinkTimer);
    if (hoverGrow || (magnet && magnet.grow)) dot.classList.add('is-grown');
    else shrinkTimer = setTimeout(() => dot.classList.remove('is-grown'), SHRINK_DELAY);
  };

  const frame = () => {
    queued = false;
    const m = findMagnet();
    if ((m && m.el) !== (magnet && magnet.el)) {
      if (magnet) lean(magnet.el, 0, 0);
      magnet = m;
      gliding = !still.matches;
      updateGrow();
    } else magnet = m;

    tx = px; ty = py;
    if (magnet) {
      const pull = 1 - magnet.d / REACH; // 1 on the button, 0 at the edge of reach
      const k = magnet.pull * (pull * pull * (3 - 2 * pull)); // smoothstep
      tx = px + (magnet.cx - px) * k;
      ty = py + (magnet.cy - py) * k;
      if (!still.matches) {
        const clamp = (v) => Math.max(-magnet.leanMax, Math.min(magnet.leanMax, v));
        lean(magnet.el, clamp((px - magnet.cx) * LEAN * pull), clamp((py - magnet.cy) * LEAN * pull));
      }
    }

    if (gliding) {
      x += (tx - x) * EASE;
      y += (ty - y) * EASE;
      if (Math.hypot(tx - x, ty - y) < 0.4) { x = tx; y = ty; gliding = !!magnet && !still.matches; }
      else if (!queued) { queued = true; requestAnimationFrame(frame); }
    } else { x = tx; y = ty; }
    dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    // trail.js grows the portrait out of the dot and sends it back along the dot's path
    const now = performance.now();
    path.push({ x, y, t: now });
    while (path.length > 2 && now - path[0].t > PATH_MS) path.shift();
    cursorDot.x = x;
    cursorDot.y = y;
  };

  // The dot's recent path, so the portrait can retrace it (see trail.js).
  const PATH_MS = 600;
  const path = [];
  const cursorDot = (window.cursorDot = {
    x, y,
    // the point `dist` px back along the path the dot came in on (or the oldest one kept)
    back(dist) {
      let left = dist;
      for (let i = path.length - 1; i > 0; i--) {
        const a = path[i], b = path[i - 1];
        const seg = Math.hypot(a.x - b.x, a.y - b.y);
        if (seg >= left) return { x: a.x + (b.x - a.x) * (left / seg), y: a.y + (b.y - a.y) * (left / seg) };
        left -= seg;
      }
      return path.length ? { x: path[0].x, y: path[0].y } : { x: this.x, y: this.y };
    },
  });

  const setState = (target) => {
    const el = target instanceof Element ? target : null;
    const inText = !!el?.closest(TEXT);
    dot.classList.toggle('is-hidden', inText);
    hoverGrow = !inText && !!(el?.closest(GROW) || el?.closest(GROUP));
    updateGrow();
  };

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (!root.classList.contains('cursor-on')) root.classList.add('cursor-on');
    px = e.clientX;
    py = e.clientY;
    if (x < -50) { x = px; y = py; } // first move: start on the pointer
    dot.classList.remove('is-out');
    if (!queued) { queued = true; requestAnimationFrame(frame); }
  }, { passive: true });

  addEventListener('pointerover', (e) => setState(e.target), { passive: true });

  // Where the dot is, the click lands: when the dot has been pulled onto a magnet but
  // the real pointer is still just outside it, hand the click to the magnet.
  addEventListener('click', (e) => {
    if (!magnet || !root.classList.contains('cursor-on')) return;
    const el = magnet.el;
    if (!el.matches('button, a[href]') || el.contains(e.target)) return;
    if (e.target instanceof Element && e.target.closest('a[href], button, input, textarea, select, label')) return;
    e.preventDefault();
    e.stopPropagation();
    el.click();
  }, true);
  addEventListener('pointerdown', () => dot.classList.add('is-pressed'), { passive: true });
  addEventListener('pointerup', () => dot.classList.remove('is-pressed'), { passive: true });
  // leaving the window, or entering an iframe (it gets the native cursor)
  // (relatedTarget is also null when the element under the pointer is replaced, as the
  // name ripple does, so check where the pointer really is)
  document.addEventListener('pointerout', (e) => {
    if (e.relatedTarget) return;
    const { clientX: px, clientY: py } = e;
    const outside = px <= 0 || py <= 0 || px >= innerWidth - 1 || py >= innerHeight - 1;
    if (outside || document.elementFromPoint(px, py)?.tagName === 'IFRAME') dot.classList.add('is-out');
  });
  addEventListener('blur', () => dot.classList.add('is-out'));

  // a touchscreen laptop switching to touch: hand the native cursor back
  addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse') { root.classList.remove('cursor-on'); dot.classList.add('is-out'); }
  }, { passive: true });
})();

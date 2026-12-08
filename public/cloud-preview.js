// Home page: hovering a project floats its screenshot next to the cursor. The
// picture condenses out of cloud, and when the pointer leaves it breaks up and
// drifts away like cloud dispersing.
//
// How: the image sits in an SVG with a filter. Fractal noise (feTurbulence) is
// turned into an alpha mask by a steep colour matrix whose offset moves with the
// progress p (0 = gone, 1 = whole). Low p shows only the brightest noise blobs,
// so the image appears as separate puffs that grow and merge. The same noise
// warps the image (feDisplacementMap) and a blur softens it while it is thin.
// On the way out the noise also slides sideways and up, so the puffs drift off.
// Touch screens have no hover, so they get nothing here; every project page shows
// the same picture at the top.
(() => {
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const items = document.querySelectorAll('[data-preview]');
  const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const NS = 'http://www.w3.org/2000/svg';
  const W = 360; // preview width in CSS pixels; height follows the image
  const IN_MS = 520;
  const OUT_MS = 560;
  const SWAP_IN_MS = 260; // switching projects: the new picture underneath comes up fast
  const SWAP_OUT_MS = 420; // ...while the old one breaks apart on top of it
  const CONTRAST = 7; // steepness of the noise-to-alpha ramp: higher = crisper cloud edges

  const el = (name, attrs, parent) => {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (parent) parent.appendChild(node);
    return node;
  };

  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOut = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
  const offsetAt = (v) => -CONTRAST * (1 - v) * 1.15 + v; // alpha = CONTRAST * noise + offset
  const pointer = { x: 0, y: 0 };
  let seed = 3;
  let layer = 40;

  function makeFilter(defs, id) {
    const filter = el(
      'filter',
      { id, x: '0%', y: '0%', width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' },
      defs,
    );
    const turbulence = el(
      'feTurbulence',
      { type: 'fractalNoise', baseFrequency: '0.011 0.016', numOctaves: 4, seed: 3, result: 'noise' },
      filter,
    );
    const drift = el('feOffset', { in: 'noise', dx: 0, dy: 0, result: 'drift' }, filter);
    const warp = el(
      'feDisplacementMap',
      { in: 'SourceGraphic', in2: 'drift', scale: 0, xChannelSelector: 'R', yChannelSelector: 'G', result: 'warped' },
      filter,
    );
    const ramp = el('feColorMatrix', { in: 'drift', type: 'matrix', values: '', result: 'mask' }, filter);
    el('feGaussianBlur', { in: 'mask', stdDeviation: 1.5, result: 'softMask' }, filter);
    el('feComposite', { in: 'warped', in2: 'softMask', operator: 'in', result: 'picture' }, filter);
    // Vapour: white cloud that runs a little ahead of the picture, so the picture
    // seems to come out of it. Lighting the noise as a bumpy surface gives it volume.
    const vapourRamp = el('feColorMatrix', { in: 'drift', type: 'matrix', values: '', result: 'vapourMask' }, filter);
    el('feGaussianBlur', { in: 'vapourMask', stdDeviation: 5, result: 'vapourSoft' }, filter);
    const light = el(
      'feDiffuseLighting',
      { in: 'drift', surfaceScale: 4, diffuseConstant: 1.1, 'lighting-color': '#ffffff', result: 'shade' },
      filter,
    );
    el('feDistantLight', { azimuth: 235, elevation: 48 }, light);
    const pale = el('feComponentTransfer', { in: 'shade', result: 'paleShade' }, filter);
    for (const channel of ['R', 'G', 'B']) el(`feFunc${channel}`, { type: 'linear', slope: 0.45, intercept: 0.6 }, pale);
    el('feComposite', { in: 'paleShade', in2: 'vapourSoft', operator: 'in', result: 'vapourFull' }, filter);
    const fade = el('feComponentTransfer', { in: 'vapourFull', result: 'vapour' }, filter);
    const vapourAlpha = el('feFuncA', { type: 'linear', slope: 0 }, fade);
    const merge = el('feMerge', { result: 'cloud' }, filter);
    el('feMergeNode', { in: 'vapour' }, merge);
    el('feMergeNode', { in: 'picture' }, merge);
    const haze = el('feGaussianBlur', { in: 'cloud', stdDeviation: 0, result: 'hazy' }, filter);
    // Keep the cloud inside the picture's own rounded frame, so it forms and
    // disperses at exactly the size the finished picture has.
    el('feComposite', { in: 'hazy', in2: 'SourceAlpha', operator: 'in' }, filter);
    return {
      turbulence,
      paint(p, leaving, swap = false) {
        const q = 1 - p;
        ramp.setAttribute('values', `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${CONTRAST} 0 0 0 ${offsetAt(p).toFixed(3)}`);
        // The vapour is a step ahead of the picture and only shows mid-transition.
        const pv = Math.min(1, p + 0.3);
        vapourRamp.setAttribute('values', `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${CONTRAST * 0.6} 0 0 0 ${offsetAt(pv).toFixed(3)}`);
        // Less vapour in a hand-over, so the change does not flash white.
        const vapour = swap ? 0.35 : 0.95;
        vapourAlpha.setAttribute('slope', (vapour * Math.sin(Math.PI * Math.min(1, p * 1.15))).toFixed(3));
        warp.setAttribute('scale', ((leaving ? 95 : 55) * q).toFixed(1));
        haze.setAttribute('stdDeviation', (5 * q * q).toFixed(2));
        drift.setAttribute('dx', leaving ? (70 * q).toFixed(1) : 0);
        drift.setAttribute('dy', leaving ? (-35 * q).toFixed(1) : 0);
      },
    };
  }

  function setupPrompts() {
    const stack = document.querySelector('.prompt-stack');
    const toggle = document.querySelector('.sound-toggle');
    const chat = document.querySelector('.twin-inline .twin-bubble');
    if (!stack || !toggle || !chat) return;
    const [showGreeting, showSound, showConfirmation] = Array.from(stack.children, (node, index) => {
      let progress = 0, target, frame;
      return function show(visible) {
        if (visible === target) return;
        target = visible;
        cancelAnimationFrame(frame);
        node.inert = !visible;
        if (visible) node.hidden = false;
        const from = progress;
        const to = visible ? 1 : 0;
        const start = performance.now();
        const duration = Math.abs(to - from) * (visible ? 320 : 160);
        const rowHeight = node.offsetHeight + parseFloat(getComputedStyle(stack).rowGap);
        function step(now) {
          const t = lessMotion || !duration ? 1 : Math.min(1, (now - start) / duration);
          if (t < 1) {
            // A damped spring gives arrivals a quick rise and a small settle.
            const eased = visible
              ? 1 - Math.exp(-7 * t) * (Math.cos(7 * t) + Math.sin(7 * t))
              : easeInOut(t);
            progress = from + (to - from) * eased;
            const remaining = 1 - progress;
            node.style.transform = `translateY(${8 * remaining}px) scale(${1 - .12 * remaining})`;
            node.style.opacity = String(Math.min(1, Math.max(0, progress)));
            if (index) node.style.marginTop = `${-rowHeight * remaining}px`;
            frame = requestAnimationFrame(step);
          } else {
            progress = to;
            node.hidden = !visible;
            node.style.transform = '';
            node.style.opacity = '';
            node.style.marginTop = '';
          }
        }
        step(start);
      };
    });
    const sound = stack.querySelector('button');
    let ready = false, confirming = false;
    const audible = () => document.documentElement.dataset.sound === 'on';
    function update() {
      const visible = chat.hidden;
      showGreeting(visible);
      showSound(visible && ready && !audible() && !confirming);
      showConfirmation(visible && confirming);
    }
    sound.addEventListener('click', () => {
      if (!audible()) toggle.click();
      confirming = true;
      update();
      setTimeout(() => { confirming = false; update(); }, 2000);
    });
    new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['data-sound'] });
    new MutationObserver(update).observe(chat, { attributes: true, attributeFilter: ['hidden'] });
    update();
    setTimeout(() => { ready = true; update(); }, 3000);
  }

  setupPrompts();
  if (!canHover || items.length === 0) return;

  // Load every preview once so the first hover is not an empty cloud.
  const ratios = new Map();
  for (const item of items) {
    const src = item.dataset.preview;
    if (ratios.has(src)) continue;
    ratios.set(src, 0.625);
    const img = new Image();
    img.onload = () => ratios.set(src, img.naturalHeight / img.naturalWidth);
    img.src = src;
  }

  // One cloud = one floating picture with its own filter. Moving from one project
  // to the next hands over between two clouds: the old one disperses in place while
  // the new one condenses on the same spot, so there is never a hard swap.
  const makeCloud = (n) => {
    const box = document.createElement('div');
    box.className = 'cloud-preview';
    box.setAttribute('aria-hidden', 'true');
    const svg = el('svg', { width: W, height: W * 0.625, viewBox: `0 0 ${W} ${W * 0.625}` });
    const defs = el('defs', {}, svg);
    const filter = makeFilter(defs, `cloud-preview-filter-${n}`);
    const clip = el('clipPath', { id: `cloud-preview-clip-${n}` }, defs);
    const clipRect = el('rect', { x: 0, y: 0, width: W, height: W * 0.625, rx: 10 }, clip);
    const group = el('g', { filter: `url(#cloud-preview-filter-${n})` }, svg);
    const image = el(
      'image',
      { x: 0, y: 0, width: W, height: W * 0.625, preserveAspectRatio: 'xMidYMid slice', 'clip-path': `url(#cloud-preview-clip-${n})` },
      group,
    );
    box.appendChild(svg);
    document.body.appendChild(box);

    const cloud = {
      box,
      src: null,
      p: 0, // visible amount: 0 = gone, 1 = whole
      from: 0,
      target: 0,
      start: 0,
      leaving: false,
      swap: false, // part of a hand-over between two projects
      follow: true, // keeps gliding with the pointer
      ms: IN_MS,
      height: W * 0.625,
      pos: { x: 0, y: 0 }, // top-left corner; glides toward the pointer, so the picture floats

      show(src, near, swap = false) {
        if (this.src !== src) {
          this.src = src;
          image.setAttribute('href', src);
          const h = Math.round(W * (Number(ratios.get(src)) || 0.625));
          svg.setAttribute('height', h);
          svg.setAttribute('viewBox', `0 0 ${W} ${h}`);
          image.setAttribute('height', h);
          clipRect.setAttribute('height', h);
          this.height = h;
          seed = (seed % 97) + 11; // a new noise pattern each time
          filter.turbulence.setAttribute('seed', seed);
          this.p = 0;
        }
        if (this.p === 0) {
          const start = near ?? this.spot();
          this.pos.x = start.x;
          this.pos.y = start.y;
        }
        if (swap) {
          // Under the outgoing picture, already mostly there: the old one's holes
          // open straight onto it, so the change reads as one picture turning over.
          box.style.zIndex = String(layer - 1);
          this.p = Math.max(this.p, 0.55);
        } else {
          box.style.zIndex = String(++layer);
        }
        box.classList.add('on');
        this.swap = swap;
        this.follow = true;
        this.go(1);
      },
      hide(swap = false) {
        this.swap = swap;
        this.follow = swap; // in a hand-over it travels with the new one
        if (this.target !== 0) this.go(0);
      },
      go(value) {
        this.from = this.p;
        this.target = value;
        this.start = performance.now();
        this.leaving = value === 0;
        // Fixed when the tween starts, so changing modes mid-way never makes it jump.
        this.ms = this.swap ? (this.leaving ? SWAP_OUT_MS : SWAP_IN_MS) : this.leaving ? OUT_MS : IN_MS;
      },
      busy() {
        return this.p > 0 || this.target > 0;
      },

      step(now) {
        const rising = this.target > this.from;
        const t = Math.min(1, (now - this.start) / this.ms);
        this.p = this.from + (this.target - this.from) * (rising ? easeInOut(t) : easeOut(t));
        // While it disperses it stays where it was, so it breaks up in place.
        let gap = 0;
        if (this.follow) {
          const goal = this.spot();
          this.pos.x += (goal.x - this.pos.x) * 0.22;
          this.pos.y += (goal.y - this.pos.y) * 0.22;
          gap = Math.abs(goal.x - this.pos.x) + Math.abs(goal.y - this.pos.y);
        }
        box.style.transform = `translate3d(${this.pos.x.toFixed(1)}px, ${this.pos.y.toFixed(1)}px, 0)`;
        this.render();
        if (t >= 1 && this.p === 0) box.classList.remove('on');
        return t < 1 || (!this.leaving && gap > 0.5);
      },

      // Where the picture wants to be: below right of the pointer, flipped to the
      // other side near the window's edge. The glide above makes a flip smooth too.
      spot() {
        const pad = 18;
        let x = pointer.x + 22;
        let y = pointer.y + 22;
        if (x + W + pad > window.innerWidth) x = pointer.x - W - 22;
        if (y + this.height + pad > window.innerHeight) y = pointer.y - this.height - 22;
        return { x, y };
      },

      render() {
        const p = this.p;
        const q = 1 - p; // how much cloud is left
        if (lessMotion) {
          group.removeAttribute('filter');
          box.style.opacity = p.toFixed(3);
          return;
        }
        filter.paint(p, this.leaving, this.swap);
        box.style.setProperty('--lift', `${(this.leaving ? -16 * q : 6 * q).toFixed(1)}px`);
        // While it is thin the picture is washed out and pale, like vapour.
        box.style.setProperty('--mist', (1 + 0.15 * q).toFixed(3));
        box.style.setProperty('--sat', (0.35 + 0.65 * p).toFixed(3));
      },
    };
    return cloud;
  };

  // Three is enough for quick passes over several projects in a row.
  const clouds = [makeCloud(0), makeCloud(1), makeCloud(2)];
  let active = null; // the cloud showing (or forming) the hovered project
  let last = null; // the cloud most recently sent away, still dispersing

  let frame = 0;
  const tick = (now) => {
    let more = false;
    for (const cloud of clouds) if (cloud.busy() || cloud === active) more = cloud.step(now) || more;
    frame = more ? requestAnimationFrame(tick) : 0;
  };
  const wake = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  // The page steps back while a project or experience entry is hovered; only that
  // entry stays sharp. Leaving waits a moment before the page comes back, so
  // moving down a list never flickers between entries.
  let focused = null;
  let unfocusTimer = 0;
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)');
  // While the chat with Pixel Amir is open the page is already blurred behind it,
  // so the lists stay quiet: no picture, no focus, no sound.
  const chatOpen = () => Boolean(document.querySelector('.twin .twin-bubble:not([hidden])'));
  const focus = (item) => {
    clearTimeout(unfocusTimer);
    if (item && item !== focused && finePointer.matches) {
      // Projects whoosh; experience entries keep the kalimba pluck.
      if (item.hasAttribute('data-preview')) window.sound?.project?.();
      else {
        const index = [...item.parentElement.children].indexOf(item);
        window.sound?.entry?.(index, 1);
      }
    }
    if (focused) focused.classList.remove('previewed');
    focused = item;
    if (item) item.classList.add('previewed');
    document.documentElement.classList.toggle('previewing', Boolean(item));
  };
  const unfocusSoon = () => {
    clearTimeout(unfocusTimer);
    unfocusTimer = setTimeout(() => focus(null), 120);
  };

  const pickCloud = (src) => {
    // Coming back to a project whose picture is still dispersing: pull it back together.
    const same = clouds.find((cloud) => cloud.src === src && cloud.busy());
    if (same) return same;
    // Otherwise a free cloud, or failing that the faintest one.
    return clouds.find((cloud) => !cloud.busy()) ?? clouds.reduce((a, b) => (a.p <= b.p ? a : b));
  };

  for (const item of items) {
    item.addEventListener('pointerenter', (event) => {
      if (chatOpen()) return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      const src = item.dataset.preview;
      const previous = active ?? last;
      const cloud = pickCloud(src);
      // The new picture starts exactly where the old one is (if it is still
      // visible); both then glide to the pointer together.
      const handOver = previous && previous !== cloud && previous.p > 0.25;
      if (previous && previous !== cloud) previous.hide(handOver);
      if (handOver) previous.box.style.zIndex = String(++layer);
      cloud.show(src, handOver ? { ...previous.pos } : null, handOver);
      active = cloud;
      focus(item);
      wake();
    });
    item.addEventListener('pointermove', (event) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      wake();
    });
    item.addEventListener('pointerleave', (event) => {
      // Going straight into the next project: its pointerenter does the hand-over.
      const next = event.relatedTarget instanceof Element && event.relatedTarget.closest('[data-preview]');
      if (next && next !== item) return;
      if (active) active.hide();
      last = active ?? last;
      active = null;
      unfocusSoon();
      wake();
    });
  }

  // Contact links tick a little higher than the entries.
  for (const link of document.querySelectorAll('.home .links a')) {
    link.addEventListener('pointerenter', () => {
      if (finePointer.matches && !chatOpen()) window.sound?.play('link');
    });
  }

  // Experience entries get the same focus, without a picture.
  for (const item of document.querySelectorAll('[data-focus]')) {
    item.addEventListener('pointerenter', () => {
      if (chatOpen()) return;
      if (active) {
        active.hide();
        last = active;
        active = null;
        wake();
      }
      focus(item);
    });
    item.addEventListener('pointerleave', unfocusSoon);
  }
  // Scrolling moves the list away from a still pointer; let the cloud go.
  window.addEventListener(
    'scroll',
    () => {
      if (!active) return;
      active.hide();
      active = null;
      focus(null);
      wake();
    },
    { passive: true },
  );
})();

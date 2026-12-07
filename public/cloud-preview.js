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
  if (!canHover || items.length === 0) return;
  const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const NS = 'http://www.w3.org/2000/svg';
  const W = 360; // preview width in CSS pixels; height follows the image
  const IN_MS = 1100;
  const OUT_MS = 1300;
  const CONTRAST = 7; // steepness of the noise-to-alpha ramp: higher = crisper cloud edges

  const el = (name, attrs, parent) => {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (parent) parent.appendChild(node);
    return node;
  };

  const box = document.createElement('div');
  box.className = 'cloud-preview';
  box.setAttribute('aria-hidden', 'true');
  const svg = el('svg', { width: W, height: W * 0.625, viewBox: `0 0 ${W} ${W * 0.625}` });
  const defs = el('defs', {}, svg);
  const filter = el(
    'filter',
    { id: 'cloud-preview-filter', x: '0%', y: '0%', width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' },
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
  const lift = el('feComponentTransfer', { in: 'shade', result: 'paleShade' }, filter);
  for (const channel of ['R', 'G', 'B']) el(`feFunc${channel}`, { type: 'linear', slope: 0.45, intercept: 0.6 }, lift);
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
  const clip = el('clipPath', { id: 'cloud-preview-clip' }, defs);
  const clipRect = el('rect', { x: 0, y: 0, width: W, height: W * 0.625, rx: 10 }, clip);
  const group = el('g', { filter: 'url(#cloud-preview-filter)' }, svg);
  const image = el(
    'image',
    { x: 0, y: 0, width: W, height: W * 0.625, preserveAspectRatio: 'xMidYMid slice', 'clip-path': 'url(#cloud-preview-clip)' },
    group,
  );
  box.appendChild(svg);
  document.body.appendChild(box);

  const sizeFor = (src) => {
    const ratio = Number(ratios.get(src)) || 0.625;
    const h = Math.round(W * ratio);
    for (const node of [svg]) {
      node.setAttribute('height', h);
      node.setAttribute('viewBox', `0 0 ${W} ${h}`);
    }
    for (const node of [image, clipRect]) node.setAttribute('height', h);
    return h;
  };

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

  // p is the visible amount; it eases toward the target over IN_MS or OUT_MS.
  let p = 0;
  let from = 0;
  let target = 0;
  let start = 0;
  let leaving = false;
  let frame = 0;
  let seed = 3;
  let height = W * 0.625;

  // Position follows the pointer with a little lag, so the picture floats.
  const pointer = { x: 0, y: 0 };
  const at = { x: 0, y: 0 };

  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOut = (t) => -(Math.cos(Math.PI * t) - 1) / 2;

  const render = () => {
    const q = 1 - p; // how much cloud is left
    if (lessMotion) {
      ramp.setAttribute('values', '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0 1');
      warp.setAttribute('scale', 0);
      box.style.opacity = p.toFixed(3);
    } else {
      // alpha = CONTRAST * noise + offset: nothing at p = 0, everything at p = 1.
      const offsetAt = (v) => -CONTRAST * (1 - v) * 1.15 + v;
      ramp.setAttribute('values', `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${CONTRAST} 0 0 0 ${offsetAt(p).toFixed(3)}`);
      // The vapour is a step ahead of the picture and only shows mid-transition.
      const pv = Math.min(1, p + 0.3);
      vapourRamp.setAttribute('values', `0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${CONTRAST * 0.6} 0 0 0 ${offsetAt(pv).toFixed(3)}`);
      vapourAlpha.setAttribute('slope', (0.95 * Math.sin(Math.PI * Math.min(1, p * 1.15))).toFixed(3));
      warp.setAttribute('scale', ((leaving ? 95 : 55) * q).toFixed(1));
      haze.setAttribute('stdDeviation', (5 * q * q).toFixed(2));
      drift.setAttribute('dx', leaving ? (70 * q).toFixed(1) : 0);
      drift.setAttribute('dy', leaving ? (-35 * q).toFixed(1) : 0);
      const lift = leaving ? -16 * q : 6 * q;
      const scale = 1;
      box.style.setProperty('--lift', `${lift.toFixed(1)}px`);
      box.style.setProperty('--scale', scale.toFixed(3));
      // While it is thin the picture is washed out and pale, like vapour.
      box.style.setProperty('--mist', (1 + 0.15 * q).toFixed(3));
      box.style.setProperty('--sat', (0.35 + 0.65 * p).toFixed(3));
      box.style.opacity = '1';
    }
  };

  const place = () => {
    const pad = 18;
    let x = at.x + 22;
    let y = at.y + 22;
    if (x + W + pad > window.innerWidth) x = at.x - W - 22;
    if (y + height + pad > window.innerHeight) y = at.y - height - 22;
    box.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
  };

  const tick = (now) => {
    const ms = target > from ? IN_MS : OUT_MS;
    const t = Math.min(1, (now - start) / ms);
    p = from + (target - from) * (target > from ? easeInOut(t) : easeOut(t));
    // While it disperses it stays where it was, so it breaks up in place.
    if (!leaving) {
      at.x += (pointer.x - at.x) * 0.16;
      at.y += (pointer.y - at.y) * 0.16;
    }
    place();
    render();
    if (t < 1 || (!leaving && Math.abs(pointer.x - at.x) + Math.abs(pointer.y - at.y) > 0.5)) {
      frame = requestAnimationFrame(tick);
    } else {
      frame = 0;
      if (p === 0) box.classList.remove('on');
    }
  };

  const go = (value) => {
    from = p;
    target = value;
    start = performance.now();
    leaving = value === 0;
    if (!frame) frame = requestAnimationFrame(tick);
  };

  let current = null;
  for (const item of items) {
    item.addEventListener('pointerenter', (event) => {
      const src = item.dataset.preview;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (!box.classList.contains('on')) {
        at.x = pointer.x;
        at.y = pointer.y;
        box.classList.add('on');
      }
      if (current !== src) {
        // A new picture condenses from fresh cloud, with a new noise pattern each time.
        current = src;
        image.setAttribute('href', src);
        height = sizeFor(src);
        seed = (seed % 97) + 11;
        turbulence.setAttribute('seed', seed);
        p = Math.min(p, 0.25);
      }
      go(1);
    });
    item.addEventListener('pointermove', (event) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (!frame) frame = requestAnimationFrame(tick);
    });
    item.addEventListener('pointerleave', () => go(0));
  }
  // Scrolling moves the list away from a still pointer; let the cloud go.
  window.addEventListener('scroll', () => p > 0 && target === 1 && go(0), { passive: true });
})();

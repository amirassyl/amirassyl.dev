(() => {
  const beds = [...document.querySelectorAll('[data-flower-brush]')];
  if (!beds.length) return;
  const enabled = matchMedia('(hover: none) and ((max-width: 52rem) or (max-height: 32rem)) and (prefers-reduced-motion: no-preference)');
  // Sample by distance along the outline so each petal follows the last at an even pace.
  const outlines = [
    'M50 89 C44 82 7 59 7 33 C7 8 39 4 50 29 C61 4 93 8 93 33 C93 59 56 82 50 89 Z',
    'M50 5 L62 36 L96 38 L69 59 L78 92 L50 73 L22 92 L31 59 L4 38 L38 36 Z',
    'M52 49 C53 43 62 46 60 54 C57 66 39 61 38 48 C36 28 65 23 75 44 C90 76 49 91 27 69 C1 42 30 0 67 13 C87 19 95 35 95 50',
  ].map(d => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    return path;
  });
  let nextShape = Math.floor(Math.random() * outlines.length);
  let timer = 0;
  let lastBed;
  const random = (a, b) => a + Math.random() * (b - a);

  // Look for a clear square in the visible portion of the section. Text ranges
  // measure the ink column even when its link has a full-width tap target.
  function clearSpot(bed) {
    const rect = bed.getBoundingClientRect();
    const header = bed.parentElement.hasAttribute('data-flower-header');
    const minY = Math.max(0, -rect.top);
    const maxY = Math.min(rect.height, innerHeight - rect.top);
    const maxSide = Math.min(header ? 83 : 106, rect.width, maxY - minY);
    if (maxSide < 40) return;
    const blockers = [];
    const twin = document.querySelector('.twin-me');
    if (twin) blockers.push(twin.getBoundingClientRect());
    if (header) {
      for (const el of bed.parentElement.querySelectorAll('.name, .corner')) blockers.push(el.getBoundingClientRect());
    } else {
      const range = document.createRange();
      for (const el of bed.parentElement.querySelectorAll('.label, a, .org, .meta')) {
        range.selectNodeContents(el);
        blockers.push(...range.getClientRects());
      }
    }
    for (let side = maxSide; side >= 40; side -= 8) {
      const left = header ? 0 : Math.min(rect.width * 0.36, rect.width - side);
      const right = rect.width - side;
      const spots = [];
      for (let row = 0; row <= 8; row++) {
        const y = minY + (maxY - minY - side) * row / 8;
        for (let col = 0; col <= 5; col++) {
          const x = left + (right - left) * col / 5;
          const sx = rect.left + x, sy = rect.top + y;
          if (!blockers.some(r => sx < r.right + 10 && sx + side > r.left - 10 &&
              sy < r.bottom + 6 && sy + side > r.top - 6)) spots.push({ x, y, side });
        }
      }
      if (spots.length) return spots[Math.floor(Math.random() * spots.length)];
    }
  }

  function paint(bed, { x, y, side }) {
    const path = outlines[nextShape];
    nextShape = (nextShape + 1) % outlines.length;
    const length = path.getTotalLength();
    const count = Math.max(20, Math.min(38, Math.round(length * side / 850)));
    const inset = side * 0.09;
    const species = Array.from({ length: 3 }, () => Math.floor(random(1, 10)));
    const group = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const point = path.getPointAtLength(length * i / count);
      const bloom = document.createElement('span');
      const size = random(0.125, 0.16) * side;
      Object.assign(bloom.style, {
        position: 'absolute', width: size + 'px', height: size + 'px',
        left: (x + inset + (side - 2 * inset) * point.x / 100) + 'px',
        top: (y + inset + (side - 2 * inset) * point.y / 100) + 'px',
        transform: 'translate(-50%, -50%) rotate(' + random(-35, 35) + 'deg)',
        backgroundImage: 'url(/meadow/flower-' + species[i % 3] + '.webp)',
        backgroundSize: '600% 100%', opacity: '0',
      });
      group.append(bloom);
      const timing = { duration: 4400, delay: i * 45 };
      bloom.animate([
        { backgroundPosition: '0% 0', offset: 0, easing: 'steps(5, end)' },
        { backgroundPosition: '100% 0', offset: 0.24 },
        { backgroundPosition: '100% 0', offset: 0.70, easing: 'steps(5, end)' },
        { backgroundPosition: '0% 0', offset: 1 },
      ], timing);
      bloom.animate([
        { opacity: 0, offset: 0, easing: 'ease-in-out' },
        { opacity: 1, offset: 0.20 },
        { opacity: 1, offset: 0.68, easing: 'ease-in-out' },
        { opacity: 0, offset: 1 },
      ], timing);
    }
    bed.replaceChildren(group);
  }

  function sweep() {
    clearTimeout(timer);
    if (!enabled.matches || document.hidden) return;
    const center = innerHeight * 0.53;
    const atEnd = scrollY > 50 && scrollY + innerHeight >= document.documentElement.scrollHeight - 48;
    const preferred = scrollY < 50 ? beds[0] : atEnd ? beds[beds.length - 1] : null;
    const ranked = beds.map(bed => {
      const r = bed.getBoundingClientRect();
      const distance = Math.max(0, r.top - center, center - r.bottom);
      const priority = bed === preferred ? -innerHeight : distance;
      return { bed, priority };
    }).sort((a, b) => a.priority - b.priority);
    for (const { bed } of ranked) {
      const spot = clearSpot(bed);
      if (!spot) continue;
      if (lastBed && lastBed !== bed) lastBed.replaceChildren();
      paint(bed, spot);
      lastBed = bed;
      break;
    }
    timer = setTimeout(sweep, random(15500, 19500));
  }

  function sync() {
    clearTimeout(timer);
    for (const bed of beds) bed.replaceChildren();
    lastBed = undefined;
    if (enabled.matches && !document.hidden) timer = setTimeout(sweep, random(1100, 1800));
  }
  // Each sweep measures the current viewport. Scrolling never shortens the pause.
  enabled.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  sync();
})();

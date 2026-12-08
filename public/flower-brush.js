(() => {
  const bed = document.querySelector('[data-flower-brush]');
  if (bed) initBrush(bed);

  function initBrush(bed) {
    const enabled = matchMedia('(hover: none) and ((max-width: 52rem) or (max-height: 32rem)) and (prefers-reduced-motion: no-preference)');
    let visible = false;
    let timer = 0;
    const random = (min, max) => min + Math.random() * (max - min);

    function sweep() {
      const { width, height } = bed.getBoundingClientRect();
      if (width < 40 || height < 24) return;
      bed.replaceChildren();
      const length = width * random(0.65, 0.94);
      const start = random(0, width - length);
      const count = Math.min(14, Math.max(5, Math.round(length / 17)));
      const backwards = Math.random() < 0.5;
      const bend = random(-0.38, 0.38);
      const slope = random(0.42, 0.82) * (Math.random() < 0.5 ? -1 : 1);
      const species = Array.from({ length: 3 }, () => Math.floor(random(1, 10)));
      for (let i = 0; i < count; i++) {
        const t = Math.max(0, Math.min(1, (i + random(-0.28, 0.28)) / (count - 1)));
        const x = backwards ? 1 - t : t;
        const y = 0.5 + slope * (t - 0.5) + bend * Math.sin(Math.PI * t);
        const bloom = document.createElement('span');
        const size = random(15, 22) + 8 * Math.sin(Math.PI * t);
        const radius = size / 2;
        Object.assign(bloom.style, {
          position: 'absolute', width: size + 'px', height: size + 'px',
          left: (start + radius + x * (length - size)) + 'px',
          top: (radius + y * (height - size) + random(-4, 4)) + 'px',
          transform: 'translate(-50%, -50%) rotate(' + random(-45, 45) + 'deg)',
          backgroundImage: 'url(/meadow/flower-' + species[i % species.length] + '.webp)',
          backgroundSize: '600% 100%', opacity: '0',
        });
        bed.append(bloom);
        bloom.animate([
          { opacity: 0, backgroundPosition: '0% 0', offset: 0, easing: 'steps(5, end)' },
          { opacity: 1, backgroundPosition: '100% 0', offset: 0.19 },
          { opacity: 1, backgroundPosition: '100% 0', offset: 0.75, easing: 'steps(5, end)' },
          { opacity: 0, backgroundPosition: '0% 0', offset: 1 },
        ], { duration: 3200, delay: i * 85 });
      }
      timer = window.setTimeout(sweep, random(5100, 6900));
    }

    function sync() {
      clearTimeout(timer);
      bed.replaceChildren();
      if (visible && enabled.matches && !document.hidden) timer = window.setTimeout(sweep, 180);
    }

    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    }).observe(bed);
    enabled.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
  }
})();

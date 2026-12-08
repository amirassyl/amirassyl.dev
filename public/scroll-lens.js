// Rows swell gently as they cross the middle of the phone. Native scrolling
// controls the position. Only the painted size changes, so lines never rewrap.
(() => {
  const home = document.querySelector('.home');
  if (!home) return;
  const motion = matchMedia('(hover: none) and ((max-width: 52rem) or (max-height: 32rem)) and (prefers-reduced-motion: no-preference)');
  const items = [...home.querySelectorAll('.name, .intro, .status, .lists h2, .lists li')];
  let frame = 0;
  let previousTime = 0;
  const scales = items.map(() => 1);

  function paint(time) {
    frame = 0;
    const viewport = window.visualViewport;
    const height = viewport?.height || innerHeight;
    const center = (viewport?.offsetTop || 0) + height / 2;
    const radius = Math.min(220, height * 0.31);
    const blend = 1 - Math.exp(-Math.min(64, time - previousTime || 16) / 48);
    previousTime = time;
    const targets = items.map(item => {
      const box = item.getBoundingClientRect();
      const distance = Math.abs(box.top + box.height / 2 - center);
      if (distance >= radius) return 1;
      const strength = item.matches('.intro') ? 0.026 : 0.075;
      return 1 + strength * (1 + Math.cos(Math.PI * distance / radius)) / 2;
    });
    let moving = false;
    items.forEach((item, index) => {
      const delta = targets[index] - scales[index];
      if (delta === 0) return;
      if (Math.abs(delta) < 0.0003) {
        scales[index] = targets[index];
      } else {
        scales[index] += delta * blend;
        moving = true;
      }
      item.style.scale = scales[index] === 1 ? '' : scales[index].toFixed(5);
    });
    if (moving) frame = requestAnimationFrame(paint);
  }

  function queue() {
    if (!frame && motion.matches && !document.hidden) {
      previousTime = performance.now() - 16;
      frame = requestAnimationFrame(paint);
    }
  }

  function sync() {
    cancelAnimationFrame(frame);
    frame = 0;
    items.forEach((item, index) => {
      scales[index] = 1;
      item.style.scale = '';
    });
    queue();
  }

  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  window.visualViewport?.addEventListener('resize', queue);
  motion.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  queue();
})();

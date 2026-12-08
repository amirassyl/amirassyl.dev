// Native scroll supplies the velocity. A damped spring lets the painted rows
// trail a flick, then settle onto their original baselines without reflow.
(() => {
  const home = document.querySelector('.home');
  if (!home) return;
  const motion = matchMedia('(hover: none) and ((max-width: 52rem) or (max-height: 32rem)) and (prefers-reduced-motion: no-preference)');
  const items = [...home.querySelectorAll('.name, .intro, .status, .lists h2, .lists li')];
  let frame = 0, lastFrame = 0, lastEvent = 0;
  let lastY = scrollY, speed = 0, stretch = 0, lag = 0, lagVelocity = 0;

  function clear() {
    cancelAnimationFrame(frame);
    frame = lastFrame = lastEvent = speed = stretch = lag = lagVelocity = 0;
    lastY = scrollY;
    for (const item of items) {
      item.style.scale = '';
      item.style.translate = '';
    }
  }

  function paint(now) {
    frame = 0;
    const dt = Math.min(0.032, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;
    const moving = now - lastEvent < 85;
    const targetStretch = moving ? Math.min(1, Math.abs(speed) / 1.15) : 0;
    stretch += (targetStretch - stretch) * (1 - Math.exp(-dt * (moving ? 18 : 11)));
    const targetLag = moving ? 4 * Math.tanh(speed) : 0;
    lagVelocity += ((targetLag - lag) * 260 - lagVelocity * 25) * dt;
    lag += lagVelocity * dt;
    if (!moving && stretch < 0.002 && Math.abs(lag) < 0.02 && Math.abs(lagVelocity) < 0.2) {
      clear();
      return;
    }

    const viewport = window.visualViewport;
    const height = viewport?.height || innerHeight;
    const center = (viewport?.offsetTop || 0) + height / 2;
    const radius = Math.min(220, height * 0.31);
    const weights = items.map(item => {
      const box = item.getBoundingClientRect();
      const distance = Math.abs(box.top + box.height / 2 - center);
      return distance < radius ? (1 + Math.cos(Math.PI * distance / radius)) / 2 : 0;
    });
    items.forEach((item, i) => {
      const weight = weights[i];
      const strength = item.matches('.intro') ? 0.026 : 0.075;
      item.style.scale = weight ? String(1 + strength * stretch * weight) : '';
      item.style.translate = weight ? '0 ' + (lag * weight).toFixed(2) + 'px' : '';
    });
    frame = requestAnimationFrame(paint);
  }

  addEventListener('scroll', () => {
    const now = performance.now();
    const delta = scrollY - lastY;
    lastY = scrollY;
    if (!delta || !motion.matches || document.hidden) return;
    const elapsed = now - lastEvent;
    const sample = delta / (elapsed > 100 ? 16 : Math.max(8, elapsed));
    speed = elapsed > 100 ? sample : speed * 0.4 + sample * 0.6;
    speed = Math.max(-3, Math.min(3, speed));
    lastEvent = now;
    if (!frame) {
      lastFrame = now - 16;
      frame = requestAnimationFrame(paint);
    }
  }, { passive: true });
  motion.addEventListener('change', clear);
  document.addEventListener('visibilitychange', clear);
  addEventListener('pageshow', clear);
})();

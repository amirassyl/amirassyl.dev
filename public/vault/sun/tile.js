import { createFlameRenderer } from './flame.js';

class SunPreview extends HTMLElement {
  connectedCallback() {
    const link = this.closest('a');
    const pointer = matchMedia('(hover: hover)');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const canvas = this.querySelector('canvas');
    const poster = this.parentElement.querySelector('img');
    let renderer;
    let frame;
    let start;
    let active = false;

    function prepare() {
      if (!renderer) {
        renderer = createFlameRenderer(canvas);
      }
      return renderer;
    }

    const update = async () => {
      const wanted = !document.hidden && !reduced.matches &&
        ((pointer.matches && link.matches(':hover')) || link.matches(':focus-visible'));
      if (active === wanted) return;
      active = wanted;
      cancelAnimationFrame(frame);
      delete this.dataset.playing;
      if (!active) {
        poster.src = '/vault/sun/cover.png';
        return;
      }
      try {
        const draw = await prepare();
        if (!active) return;
        cancelAnimationFrame(frame);
        canvas.width = canvas.height = Math.min(768, Math.round(Math.min(this.clientWidth, this.clientHeight) * devicePixelRatio));
        start = performance.now();
        const tick = now => {
          draw((now - start) / 1000);
          frame = requestAnimationFrame(tick);
        };
        tick(start);
        this.dataset.playing = '';
      } catch {
        if (active) poster.src = '/vault/sun/flames.webp';
      }
    };
    const controller = new AbortController();
    const options = { signal: controller.signal };
    for (const event of ['pointerenter', 'pointerleave', 'focus', 'blur']) {
      link.addEventListener(event, update, options);
    }
    document.addEventListener('visibilitychange', update, options);
    reduced.addEventListener('change', update, options);
    this.cleanup = () => { active = false; controller.abort(); cancelAnimationFrame(frame); };
    update();
  }
  disconnectedCallback() { this.cleanup?.(); }
}
customElements.define('sun-preview', SunPreview);

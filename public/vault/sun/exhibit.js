import { createFlameRenderer } from './flame.js';

const canvas = document.querySelector('canvas');
const still = document.querySelector('main img');
const button = document.querySelector('button');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let playing = !reduced.matches;
let draw;
let request;
let elapsed = 0;
let lastTime;

function tick(now) {
  if (lastTime !== undefined) elapsed += Math.min(100, now - lastTime) / 1000;
  lastTime = now;
  draw(elapsed);
  request = requestAnimationFrame(tick);
}

function refresh() {
  cancelAnimationFrame(request);
  lastTime = undefined;
  button.textContent = playing ? 'Pause animation' : 'Play animation';
  if (draw) {
    draw(elapsed);
    if (playing && !document.hidden) request = requestAnimationFrame(tick);
  } else {
    still.src = playing && !document.hidden ? './flames.webp' : './engraving.png';
  }
}

try {
  draw = await createFlameRenderer(canvas);
  canvas.hidden = false;
  still.hidden = true;
  function resize() {
    const size = Math.max(1, Math.min(2048, Math.round(canvas.clientWidth * devicePixelRatio)));
    if (canvas.width !== size) canvas.width = canvas.height = size;
    draw(elapsed);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
} catch {
  canvas.hidden = true;
  still.hidden = false;
  draw = undefined;
}
button.hidden = false;
button.addEventListener('click', () => { playing = !playing; refresh(); });
reduced.addEventListener('change', () => { playing = !reduced.matches; refresh(); });
document.addEventListener('visibilitychange', refresh);
refresh();

const dialog = document.querySelector('#art-viewer');
const shade = dialog.querySelector('.shade');
const stage = dialog.querySelector('.floating-art');
const dismiss = dialog.querySelector('.dismiss');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const ease = 'cubic-bezier(.22,.75,.19,1)';
let current;

function fittedBox(box, aspect) {
  const width = Math.min(box.width, box.height * aspect);
  return {
    width,
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
  };
}

function tileTransform(box, aspect) {
  const from = fittedBox(box, aspect);
  const to = fittedBox(stage.getBoundingClientRect(), aspect);
  return `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width})`;
}

async function loadArt(item) {
  const kind = item.tile.dataset.viewer;
  const signal = item.controller.signal;
  let media;
  if (kind === 'bird') {
    media = new Image();
    // A little lift in the green and ruby plumage keeps it legible in the dark.
    media.style.filter = 'brightness(1.55) saturate(1.12)';
    const update = () => {
      media.src = reduced.matches ? '/vault/colibri/still.png' : item.tile.dataset.fullImage;
    };
    update();
    reduced.addEventListener('change', update, { signal });
    await media.decode();
  } else {
    media = document.createElement('canvas');
    let render;
    if (kind === 'orchid') {
      const { createWindRenderer } = await import('./blue-flower/wind-renderer.js');
      if (signal.aborted) return;
      media.width = 698;
      media.height = 1320;
      const draw = createWindRenderer(media);
      render = seconds => draw(seconds * Math.PI * 2 / 6.3);
    } else {
      const texture = new Image();
      const module = await import('./sun/flame.js');
      if (signal.aborted) return;
      try {
        render = await module.createFlameRenderer(media);
        if (signal.aborted) {
          media.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
          return;
        }
        const resize = () => {
          const size = Math.max(1, Math.min(2048, Math.round(stage.clientWidth * devicePixelRatio)));
          if (media.width !== size || media.height !== size) media.width = media.height = size;
          render(item.time);
        };
        const observer = new ResizeObserver(resize);
        observer.observe(stage);
        signal.addEventListener('abort', () => {
          observer.disconnect();
          media.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
        }, { once: true });
        resize();
      } catch {
        media = texture;
        const update = () => { media.src = reduced.matches ? '/vault/sun/engraving.png' : '/vault/sun/flames.webp'; };
        update();
        reduced.addEventListener('change', update, { signal });
      }
    }
    if (render) {
      let frame;
      let previous;
      function tick(now) {
        if (previous !== undefined) item.time += Math.min(now - previous, 100) / 1000;
        previous = now;
        render(item.time);
        frame = requestAnimationFrame(tick);
      }
      function refresh() {
        cancelAnimationFrame(frame);
        previous = undefined;
        render(item.time);
        if (!reduced.matches && !document.hidden) frame = requestAnimationFrame(tick);
      }
      reduced.addEventListener('change', refresh, { signal });
      document.addEventListener('visibilitychange', refresh, { signal });
      signal.addEventListener('abort', () => cancelAnimationFrame(frame), { once: true });
      refresh();
    }
  }
  if (signal.aborted || item.closing) return;
  media.setAttribute('aria-hidden', 'true');
  stage.append(media);
  const blend = { duration: reduced.matches ? 0 : 160 };
  media.animate([{ opacity: 0 }, { opacity: 1 }], blend);
  const fadePoster = item.poster.animate([{ opacity: 1 }, { opacity: 0 }], blend);
  fadePoster.finished.then(() => { if (!item.closing) item.poster.hidden = true; });
}

function openTile(tile) {
  if (current) return;
  const source = tile.querySelector('img');
  const origin = source.getBoundingClientRect();
  const aspect = source.naturalWidth && source.naturalHeight
    ? source.naturalWidth / source.naturalHeight
    : ({ orchid: 698 / 1320, bird: 1011 / 1113, sun: 1 })[tile.dataset.viewer];
  const poster = new Image();
  const moving = tile.querySelector('img.wind');
  const preview = moving && getComputedStyle(moving).visibility === 'visible' ? moving : source;
  poster.src = preview.currentSrc || preview.src;
  poster.alt = tile.getAttribute('aria-label');
  const item = { tile, source, poster, aspect, controller: new AbortController(), time: 0 };
  current = item;
  stage.replaceChildren(poster);
  stage.style.width = `min(90vw, ${86 * aspect}dvh)`;
  stage.style.aspectRatio = String(aspect);
  dialog.setAttribute('aria-label', poster.alt);
  dialog.showModal();
  tile.dataset.open = '';
  dismiss.focus({ preventScroll: true });
  const duration = reduced.matches ? 0 : 540;
  item.travel = stage.animate([{ transform: tileTransform(origin, aspect) }, { transform: 'none' }], { duration, easing: ease });
  item.fade = shade.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing: ease });
  loadArt(item).catch(() => { /* The decoded tile poster remains visible. */ });
}

function closeTile() {
  const item = current;
  if (!item || item.closing) return;
  item.closing = true;
  // Sample the current pose so a second tap can reverse an unfinished entrance.
  const start = getComputedStyle(stage).transform;
  const opacity = getComputedStyle(shade).opacity;
  item.travel.cancel();
  item.fade.cancel();
  const target = tileTransform(item.source.getBoundingClientRect(), item.aspect);
  const duration = reduced.matches ? 0 : 390;
  const full = stage.lastElementChild;
  if (full !== item.poster) {
    item.poster.hidden = false;
    item.poster.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing: 'ease-in' });
    full.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing: 'ease-in', fill: 'forwards' });
  }
  const timing = { duration, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' };
  item.travel = stage.animate([{ transform: start }, { transform: target }], timing);
  item.fade = shade.animate([{ opacity }, { opacity: 0 }], timing);
  item.travel.finished.then(() => {
    item.controller.abort();
    dialog.close();
    item.travel.cancel();
    item.fade.cancel();
    delete item.tile.dataset.open;
    stage.replaceChildren();
    current = undefined;
    item.tile.focus({ preventScroll: true });
  });
}

const hoverCapable = matchMedia('(hover: hover)');
function setupPreview(tile, preview) {
  async function prepare() {
    const active = (hoverCapable.matches && tile.matches(':hover')) || tile.matches(':focus-visible');
    if (reduced.matches || !active || preview.hasAttribute('src')) return;
    preview.src = preview.dataset.src;
    try {
      await preview.decode();
      preview.dataset.ready = '';
    } catch {
      preview.removeAttribute('src');
    }
  }
  tile.addEventListener('pointerenter', prepare);
  tile.addEventListener('focus', prepare);
  reduced.addEventListener('change', prepare);
  prepare();
}

for (const tile of document.querySelectorAll('a.tile[data-viewer]')) {
  const preview = tile.querySelector('img.wind');
  if (preview) setupPreview(tile, preview);
  tile.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openTile(tile);
  });
}
dialog.addEventListener('click', closeTile);
dialog.addEventListener('cancel', event => { event.preventDefault(); closeTile(); });

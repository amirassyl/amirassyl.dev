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
  let x = -100, y = -100, queued = false, shrinkTimer = 0;

  const draw = () => {
    queued = false;
    dot.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  };

  const setState = (target) => {
    const el = target instanceof Element ? target : null;
    const inText = !!el?.closest(TEXT);
    dot.classList.toggle('is-hidden', inText);
    const grow = !inText && !!(el?.closest(GROW) || el?.closest(GROUP));
    clearTimeout(shrinkTimer);
    if (grow) dot.classList.add('is-grown');
    else shrinkTimer = setTimeout(() => dot.classList.remove('is-grown'), SHRINK_DELAY);
  };

  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (!root.classList.contains('cursor-on')) root.classList.add('cursor-on');
    x = e.clientX;
    y = e.clientY;
    dot.classList.remove('is-out');
    if (!queued) { queued = true; requestAnimationFrame(draw); }
  }, { passive: true });

  addEventListener('pointerover', (e) => setState(e.target), { passive: true });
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

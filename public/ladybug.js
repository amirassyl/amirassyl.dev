/*
 * Ladybug: one painted ladybug that visits the rows you point at.
 * - Point at a row ([data-ladybug]) and it flies in and lands beside the title.
 * - While the cursor keeps moving a lot, it stays in the air and circles around the
 *   cursor; once the cursor settles it lands on the row under it, or flies off and
 *   fades if the cursor settled anywhere else.
 * Movement is steering, not fixed paths: it accelerates toward a target with a speed
 * limit and slows on arrival, so it can change its mind mid-flight.
 * Six hand-painted frames: 1-2 wings open (flapped in flight), 3-6 folding on landing.
 */
(() => {
  // frames live in public/ladybug/; painted with Gemini from a watercolour plate reference
  const BASE = document.currentScript?.dataset.frames || '';
  const SRC = (i) => `${BASE}ladybug-${i}.webp`;
  const FLAP_MS = 60; // one wing beat in flight
  const FOLD_MS = 110; // each folding frame after touchdown
  const GAP = 13; // px between the bug's centre and the title's left edge
  const MAX_SPEED = 330; // px/s top flying speed
  const ACCEL = 5; // how quickly it turns toward where it wants to go (per second)
  const SLOW_RADIUS = 70; // px from a landing spot where it starts to brake
  const BUSY_SPEED = 260; // px/s of cursor movement that counts as "moving a lot"
  const SETTLE_MS = 280; // cursor calm this long before the bug decides to land or leave
  const ORBIT = [26, 3.2]; // px radius and rad/s of the loop it flies around a busy cursor
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!matchMedia('(hover: hover)').matches) return; // pointer devices only

  const zone = document.querySelector('[data-ladybug-zone]');
  if (!zone) return;
  const rows = [...zone.querySelectorAll('[data-ladybug]')];

  for (let i = 1; i <= 6; i++) new Image().src = SRC(i);

  const bug = document.createElement('img');
  bug.className = 'ladybug';
  bug.alt = '';
  bug.draggable = false;
  bug.src = SRC(6);
  document.body.append(bug);

  // hidden | roam (circling the cursor) | land (heading for a row) | folding | landed | leave
  let mode = 'hidden';
  let pos = { x: 0, y: 0 }, vel = { x: 0, y: 0 };
  let frame = 6, angle = 0, opacity = 0, foldAt = 0, flapAt = 0, leaveFrom = null;
  let row = null; // the row it is landing on / sitting at
  let hovering = null; // the row under the cursor
  const cursor = { x: 0, y: 0, speed: 0, calmSince: 0, t: 0 };
  let raf = 0, last = 0, orbitAngle = 0;

  function spotFor(el) {
    const anchor = el.querySelector('a, .org') || el;
    const r = anchor.getBoundingClientRect();
    return { x: r.left + scrollX - GAP, y: r.top + scrollY + r.height / 2 };
  }

  const busy = (now) => now - cursor.calmSince < SETTLE_MS;

  // ---- cursor ----------------------------------------------------------------
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const now = performance.now();
    const dt = Math.max(1, now - cursor.t) / 1000;
    const inst = Math.hypot(e.clientX + scrollX - cursor.x, e.clientY + scrollY - cursor.y) / dt;
    cursor.speed += (inst - cursor.speed) * Math.min(1, dt * 12); // smoothed px/s
    cursor.x = e.clientX + scrollX;
    cursor.y = e.clientY + scrollY;
    cursor.t = now;
    if (cursor.speed > BUSY_SPEED) {
      cursor.calmSince = now;
      if (mode === 'landed' || mode === 'folding' || mode === 'land') takeOff();
    }
    wake();
  }, { passive: true });

  rows.forEach((r) => {
    const enter = () => {
      hovering = r;
      if (reduce) return show(r);
      if (mode === 'hidden') {
        const s = spotFor(r);
        pos = { x: s.x - 80, y: s.y - 70 }; // arrive from up and to the left
        vel = { x: 0, y: 0 };
        opacity = 0;
        mode = busy(performance.now()) ? 'roam' : 'land';
        row = r;
        flapAt = performance.now();
      } else if (mode === 'leave' || ((mode === 'land' || mode === 'landed' || mode === 'folding') && row !== r)) {
        row = r;
        if (mode !== 'land') takeOff();
        if (!busy(performance.now())) mode = 'land';
      }
      wake();
    };
    r.addEventListener('pointerenter', enter);
    r.addEventListener('focusin', () => { cursor.calmSince = 0; enter(); });
    r.addEventListener('pointerleave', () => { if (hovering === r) hovering = null; wake(); });
  });
  zone.addEventListener('focusout', (e) => {
    if (zone.contains(e.relatedTarget)) return;
    hovering = null;
    if (reduce) return hide();
    startLeave();
  });

  function show(r) { const s = spotFor(r); pos = s; frame = 6; angle = 0; opacity = 1; mode = 'landed'; draw(); }
  function hide() { mode = 'hidden'; opacity = 0; row = null; draw(); }
  function takeOff() { mode = 'roam'; flapAt = performance.now(); }
  function startLeave() {
    if (mode === 'hidden' || mode === 'leave') return;
    mode = 'leave';
    leaveFrom = { ...pos };
    flapAt = performance.now();
  }

  // ---- animation -------------------------------------------------------------
  function wake() {
    if (!raf && mode !== 'hidden') { last = performance.now(); raf = requestAnimationFrame(tick); }
  }

  function steer(target, dt, brake) {
    const dx = target.x - pos.x, dy = target.y - pos.y;
    const dist = Math.hypot(dx, dy) || 1e-6;
    const speed = brake ? Math.min(MAX_SPEED, MAX_SPEED * (dist / SLOW_RADIUS)) : MAX_SPEED;
    const want = { x: (dx / dist) * speed, y: (dy / dist) * speed };
    const k = Math.min(1, dt * ACCEL);
    vel.x += (want.x - vel.x) * k;
    vel.y += (want.y - vel.y) * k;
    pos.x += vel.x * dt;
    pos.y += vel.y * dt;
    return dist;
  }

  function face(dt, toward) {
    // the art faces up, so 0deg = heading up; turn smoothly toward the flight direction
    let diff = ((toward - angle + 540) % 360) - 180;
    angle += diff * Math.min(1, dt * 8);
  }

  function tick(now) {
    raf = 0;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    const calm = !busy(now);

    // decide: once the cursor settles, land on the row under it or leave
    if (mode === 'roam' && calm) {
      if (hovering) { row = hovering; mode = 'land'; }
      else startLeave();
    }

    const flying = mode === 'roam' || mode === 'land' || mode === 'leave';
    if (flying) {
      let target;
      if (mode === 'roam') {
        orbitAngle += ORBIT[1] * dt;
        target = { x: cursor.x + Math.cos(orbitAngle) * ORBIT[0], y: cursor.y + Math.sin(orbitAngle) * ORBIT[0] * 0.7 };
      } else if (mode === 'land') {
        target = spotFor(row);
      } else {
        target = { x: leaveFrom.x + 110, y: leaveFrom.y - 100 };
      }
      const dist = steer(target, dt, mode === 'land');
      const speed = Math.hypot(vel.x, vel.y);
      if (speed > 25) face(dt, (Math.atan2(vel.x, -vel.y) * 180) / Math.PI);
      frame = mode === 'land' && dist < 22 ? 3 : 1 + (Math.floor((now - flapAt) / FLAP_MS) % 2);
      if (mode === 'land' && dist < 22) face(dt, 0);
      if (mode === 'leave') {
        opacity = Math.max(0, Math.min(opacity, dist / 150));
        if (dist < 6 || opacity <= 0.01) return hide();
      } else {
        opacity = Math.min(1, opacity + dt / 0.2);
      }
      if (mode === 'land' && dist < 1.5 && speed < 40) {
        pos = target; vel = { x: 0, y: 0 }; angle = 0;
        mode = 'folding'; foldAt = now; opacity = 1;
      }
    } else if (mode === 'folding') {
      frame = Math.min(6, 3 + Math.floor((now - foldAt) / FOLD_MS));
      if (frame === 6) mode = 'landed';
    } else if (mode === 'landed') {
      if (calm && hovering !== row) {
        if (hovering) { row = hovering; takeOff(); mode = 'land'; }
        else startLeave();
      }
    }

    draw();
    // keep ticking while anything can still change; sitting on the hovered row is at rest
    const resting = mode === 'landed' && hovering === row;
    if (mode !== 'hidden' && !resting) raf = requestAnimationFrame(tick);
  }

  function draw() {
    const src = SRC(frame);
    if (!bug.src.endsWith(src)) bug.src = src;
    bug.style.opacity = opacity;
    bug.style.transform = `translate(${pos.x}px, ${pos.y}px) translate(-50%, -50%) rotate(${angle}deg)`;
  }

  addEventListener('resize', () => { if (mode === 'landed' && row) { pos = spotFor(row); draw(); } });
})();

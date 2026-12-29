// Pixel Amir: a small pixel version of Amir who stands in the bottom-right
// corner of every page. He breathes and blinks; pressing him makes him wave and
// opens a chat thread above him. Replies come from /api/chat (the
// Worker asks OpenAI, in Amir's voice) and are typed out as they stream in.
// He fights back against rude visitors: a smirk at strike 1, shades at strike 2,
// and at strike 3 (or anything hostile) he turns his back and the input locks for 2 min.
// Colours come from the --twin-* tokens in global.css, so night mode needs nothing here.
(() => {
  // One letter per pixel; '.' is empty. The letters map to colour classes (see PALETTE).
  // Chibi proportions: about two heads tall, big low eyes, no neck, coloured outlines.
  const SPRITE = [
    '..........KKKK..........', // wavy hair
    '........KKHHHHKK........',
    '.....KKKhHHHHHhhKKK.....',
    '...KKHhHHhHHHhHHhHHKK...',
    '...KHHHHHHHhhHHHHHHHK...',
    '..KHHhHHHHhSSHHHHhHHHK..',
    '..KHhHHSSHSSSSHSSHhHHK..',
    '..KHHHSSSSSSSSSSSSHHHK..',
    '..KHHSSSSSSSSSSSSSSHHK..',
    '..KHHSSSSSSSSSSSSSSHHK..',
    '.KHHSSSGGSSSSSSGGSSSHHK.', // round glasses, big eyes
    '.KKSSSGwEGGGGGGwEGSSSKK.',
    '...oSSGEEGSSSSGEEGSSo...',
    '...oSSGEEGSSSSGEEGSSo...',
    '....oSSGGSSSSSSGGSSo....',
    '....bbSSSSmSSmSSSSbb....', // blush and smile
    '......ooSSSmmSSSoo......',
    '........oSSSSSSo........',
    '........nWWWWWWn........', // striped tee
    '......nnWWWWWWWWnn......',
    '......nNNNNNNNNNNn......',
    '......nWWWWWWWWWWn......',
    '......oNNNNNNNNNNo......',
    '......oWWWWWWWWWWo......',
    '.......nNNNNNNNNn.......',
    '.......qJJJJJJJJq.......', // jeans
    '.......qJJJqqJJJq.......',
    '.......qJJq..qJJq.......',
    '.......qqqq..qqqq.......',
    '......BFFFB..BFFFB......', // sneakers
    '......BBFFB..BFFBB......',
    '......BBBBB..BBBBB......',
  ];
  const PALETTE = {
    K: 'hair-line', H: 'hair', h: 'hair-lit',
    o: 'skin-line', S: 'skin', s: 'skin-shade', b: 'blush', m: 'mouth',
    E: 'eye', w: 'eye-shine', G: 'glasses',
    n: 'tee-line', W: 'tee', N: 'stripe',
    q: 'jeans-line', J: 'jeans', j: 'jeans-shade',
    F: 'shoe', B: 'shoe-line',
  };
  // Pixels that change for a frame: [row, column, letter]. Later frames draw on top.
  const hand = (cy, cx) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [cy + dy, cx + dx, dx === dy && dx ? 'o' : 'S']));
  // Both eyes at once: [row, left pixel, right pixel] of each eye.
  const eyes = (...rows) => rows.flatMap(([y, a, b]) => [[y, 7, a], [y, 8, b], [y, 15, a], [y, 16, b]]);
  const smallMouth = [[15, 10, 'S'], [15, 13, 'S'], [16, 11, 'S'], [16, 12, 'S'], [15, 11, 'm'], [15, 12, 'm']];
  const worriedBrows = [[9, 7, 'o'], [8, 8, 'o'], [9, 16, 'o'], [8, 15, 'o']];
  const rosy = [[14, 4, 'b'], [14, 19, 'b']];
  const FRAMES = {
    // Faces that match a reply (Figma "Pixel Amir reacts"), shown by the class face-<name>.
    happy: [...eyes([11, 'S', 'S'], [12, 'E', 'E'], [13, 'S', 'S']), [15, 11, 'm'], [15, 12, 'm'], ...rosy],
    touched: [...eyes([11, 'w', 'w'], [12, 'E', 'E'], [13, 'E', 'w']), ...worriedBrows, ...rosy],
    sad: [...eyes([11, 'S', 'S'], [12, 'w', 'E'], [13, 'E', 'E']), ...worriedBrows, ...smallMouth, [16, 10, 'm'], [16, 13, 'm']],
    surprised: [[8, 7, 'o'], [8, 8, 'o'], [8, 15, 'o'], [8, 16, 'o'], ...smallMouth, [16, 11, 'm'], [16, 12, 'm']],
    thinking: [...eyes([11, 'E', 'w'], [12, 'E', 'E'], [13, 'S', 'S']), [8, 15, 'o'], [8, 16, 'o'], ...smallMouth, [15, 11, 'S'], [15, 13, 'm']],
    // Eyes turned to what the visitor hovers, shown by gaze-<direction>.
    left: eyes([11, 'E', 'S'], [12, 'E', 'S'], [13, 'E', 'S']),
    right: eyes([11, 'S', 'E'], [12, 'S', 'E'], [13, 'S', 'E']),
    up: eyes([11, 'w', 'E'], [12, 'E', 'E'], [13, 'S', 'S']),
    look: [[11, 8, 'G'], [12, 8, 'S'], [13, 8, 'S'], [11, 16, 'G'], [12, 16, 'S'], [13, 16, 'S'], [11, 7, 'E'], [11, 15, 'E']], // eyes turn to the input
    blink: [11, 12].flatMap((y) => [7, 8, 15, 16].map((x) => [y, x, 'S'])), // eyes close to a line
    talk: [[15, 11, 'm'], [15, 12, 'm']], // smile opens into a little D
    'wave-a': [[19, 18, 'n'], [18, 18, 'n'], [18, 19, 'o'], [17, 19, 'o'], [17, 20, 'S'], [16, 20, 'o'], ...hand(14, 21)], // hand up beside his head
    'wave-b': [[19, 18, 'n'], [18, 18, 'n'], [18, 19, 'o'], [17, 20, 'o'], [16, 21, 'o'], [15, 21, 'o'], ...hand(13, 22)], // hand tipped outward
    // Strike 1: lids half down and a lopsided smirk.
    smug: [[11, 7, 'o'], [11, 8, 'o'], [11, 15, 'o'], [11, 16, 'o'], [15, 10, 'S'], [15, 14, 'm']],
    // Strike 2: dark shades over the glasses, with a glint, and a flat mouth.
    shades: [
      ...[5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18].map((x) => [11, x, 'E']), // one dark bar across
      ...[12, 13].flatMap((y) => [6, 7, 8, 9, 14, 15, 16, 17].map((x) => [y, x, 'E'])), // two flat lenses
      ...[12, 13].flatMap((y) => [10, 11, 12, 13].map((x) => [y, x, 'S'])), // skin between them
      ...[7, 8, 15, 16].map((x) => [14, x, 'E']), // lens bottoms
      [12, 7, 'w'], [12, 15, 'w'],
      [15, 10, 'S'], [15, 13, 'S'],
    ],
    // Strike 3: he turns his back. The face becomes the back of his head; the neck shows below.
    back: SPRITE.flatMap((row, y) =>
      [...row].flatMap((letter, x) => {
        if (y < 5 || y > 16 || letter === '.' || letter === 'K' || letter === 'H' || letter === 'h') return [];
        if (y === 16) return letter === 'm' ? [[y, x, 'S']] : [];
        if (letter === 'o' || letter === 'b') return [[y, x, 'K']];
        return [[y, x, (x * 7 + y * 3) % 11 === 0 ? 'h' : 'H']]; // scattered highlights, like the hair on top
      }),
    ),
  };

  const GREETING = "Heyy, I'm pixel Amir! ask me anything🫶🏻";
  // Suggested first questions, shown until the visitor sends something.
  const SUGGESTIONS = ["What's new?", 'Your projects?', 'Contact?'];
  // What he says when there's no real reply, keyed by the status /api/chat returns.
  const FALLBACK = {
    429: 'Slow down a bit😭 I can only type so fast',
    502: 'Hmm not sure about that, ask the real me🙏🏻',
    503: "I'm sleeping rn😴 come back tmrw!!",
  };
  const NOT_SURE = 'Hmm not sure about that, ask the real me🙏🏻';
  const PLACEHOLDER = 'Message Amir…';

  // Strikes for rude messages and the lockout, kept for this browser tab.
  const STRIKES_KEY = 'pixie-strikes';
  const LOCK_KEY = 'pixie-locked-until';
  const stored = (key) => Number(sessionStorage.getItem(key)) || 0;
  let strikes = Math.min(stored(STRIKES_KEY), 2);

  // Sent with each message for the chat log: a random ID for this tab's conversation,
  // the page, where the visitor came from, and a few browser settings.
  const CONVERSATION_KEY = 'pixie-conversation';
  if (!sessionStorage.getItem(CONVERSATION_KEY)) {
    sessionStorage.setItem(CONVERSATION_KEY, crypto.randomUUID?.() ?? String(Math.random()).slice(2));
  }
  // Where they arrived from: the first referrer this tab saw (later ones are just this site).
  const CAME_FROM_KEY = 'pixie-came-from';
  if (sessionStorage.getItem(CAME_FROM_KEY) === null) sessionStorage.setItem(CAME_FROM_KEY, document.referrer);
  const meta = () => ({
    conversation: sessionStorage.getItem(CONVERSATION_KEY),
    page: location.pathname,
    cameFrom: sessionStorage.getItem(CAME_FROM_KEY),
    screen: `${screen.width}x${screen.height}@${devicePixelRatio}`,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    language: navigator.language,
  });

  const SVG = 'http://www.w3.org/2000/svg';
  const lessMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Draw the sprite: the base pixels, then one layer per frame that CSS shows or hides.
  function drawSprite() {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', `0 0 ${SPRITE[0].length} ${SPRITE.length}`);
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('aria-hidden', 'true');
    const pixel = (parent, x, y, letter) => {
      const rect = document.createElementNS(SVG, 'rect');
      rect.setAttribute('x', x);
      rect.setAttribute('y', y);
      rect.setAttribute('width', 1);
      rect.setAttribute('height', 1);
      rect.setAttribute('class', `px-${PALETTE[letter]}`);
      parent.append(rect);
    };
    SPRITE.forEach((row, y) => [...row].forEach((letter, x) => letter !== '.' && pixel(svg, x, y, letter)));
    for (const [name, frame] of Object.entries(FRAMES)) {
      const layer = document.createElementNS(SVG, 'g');
      layer.setAttribute('class', `twin-${name}`);
      for (const [y, x, letter] of frame) pixel(layer, x, y, letter);
      svg.append(layer);
    }
    return svg;
  }

  const root = document.createElement('div');
  root.className = 'twin';
  root.innerHTML = `
    <section class="twin-bubble" id="twin-bubble" aria-label="Chat with pixel Amir" hidden>
      <div class="twin-log" aria-live="polite"></div>
      <div class="twin-chips"></div>
      <form class="twin-form">
        <input name="message" type="text" autocomplete="off" maxlength="500" placeholder="${PLACEHOLDER}" aria-label="Message" required />
        <button type="submit" aria-label="Send">↑</button>
      </form>
      <p class="twin-note">Powered by OpenAI. Conversations are stored.</p>
    </section>
    <button class="twin-me" type="button" aria-label="Talk to pixel Amir" aria-expanded="false" aria-controls="twin-bubble"></button>
  `;
  const me = root.querySelector('.twin-me');
  const bubble = root.querySelector('.twin-bubble');
  const log = root.querySelector('.twin-log');
  const chips = root.querySelector('.twin-chips');
  const form = root.querySelector('.twin-form');
  const input = form.elements.message;
  me.append(drawSprite());
  // Buttons above the input that send their own text: the first questions, then whatever he offers.
  function fillChips(texts) {
    chips.replaceChildren(
      ...texts.map((text) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'twin-chip';
        chip.textContent = text;
        chip.addEventListener('click', () => send(text));
        return chip;
      }),
    );
  }
  // Always one line: whatever doesn't fit beside the others is left out.
  function showChips() {
    chips.hidden = false;
    while (chips.childElementCount > 1 && chips.scrollWidth > chips.clientWidth) chips.lastElementChild.remove();
  }
  fillChips(SUGGESTIONS);
  chips.hidden = true;
  // A page can give him a place in its layout (the home page puts him beside the
  // text); everywhere else he stands in the bottom-right corner.
  const slot = document.querySelector('[data-twin-slot]');
  if (slot) {
    root.classList.add('twin-inline');
    slot.append(root);
  } else {
    document.body.append(root);
  }

  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const submit = form.querySelector('button');

  // His face shows the strikes: smug at 1, shades at 2, back turned while locked out.
  function setMood() {
    const lockedOut = stored(LOCK_KEY) > Date.now();
    root.classList.toggle('mood-back', lockedOut);
    root.classList.toggle('mood-smug', !lockedOut && strikes === 1);
    root.classList.toggle('mood-shades', !lockedOut && strikes >= 2);
  }

  // Locked out: the input shows a countdown and he comes back when it ends, with a clean slate.
  let lockTimer = 0;
  function lockOut(seconds) {
    if (seconds) sessionStorage.setItem(LOCK_KEY, String(Date.now() + seconds * 1000));
    clearInterval(lockTimer);
    const tick = () => {
      const left = Math.ceil((stored(LOCK_KEY) - Date.now()) / 1000);
      if (left > 0) {
        const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
        input.placeholder = `Pixel Amir is ignoring you · back in ${time}`;
        input.disabled = true;
        submit.disabled = true;
        return;
      }
      clearInterval(lockTimer);
      sessionStorage.removeItem(LOCK_KEY);
      sessionStorage.removeItem(STRIKES_KEY);
      strikes = 0;
      input.placeholder = PLACEHOLDER;
      input.disabled = busy;
      submit.disabled = false;
      setMood();
    };
    tick();
    lockTimer = setInterval(tick, 1000);
    setMood();
  }
  const lockedOut = () => stored(LOCK_KEY) > Date.now();

  // Blink every few seconds, at slightly uneven intervals so it looks alive.
  if (!lessMotion) {
    const blink = () => {
      root.classList.add('blinking');
      setTimeout(() => root.classList.remove('blinking'), 140);
      setTimeout(blink, 2500 + Math.random() * 3500);
    };
    setTimeout(blink, 1500);
  }

  // Wave hello for about a second.
  function wave() {
    if (lessMotion) return;
    root.classList.add('waving');
    setTimeout(() => root.classList.remove('waving'), 1100);
  }

  // A face to go with a reply. Rude visitors get the smirk or shades instead (setMood).
  const FACES = ['happy', 'touched', 'sad', 'surprised', 'thinking'];
  let faceTimer = 0;
  function setFace(face, seconds) {
    clearTimeout(faceTimer);
    root.classList.remove(...FACES.map((name) => `face-${name}`));
    if (!FACES.includes(face) || strikes > 0 || lockedOut()) return;
    root.classList.add(`face-${face}`);
    if (seconds) faceTimer = setTimeout(() => setFace(), seconds * 1000);
  }

  // His eyes follow the link or button under a mouse, and drift back a second after it leaves.
  let gazeTimer = 0;
  function gaze(direction) {
    clearTimeout(gazeTimer);
    root.classList.remove('gaze-left', 'gaze-right', 'gaze-up');
    if (direction) root.classList.add(`gaze-${direction}`);
  }
  document.addEventListener('pointerover', (event) => {
    if (event.pointerType !== 'mouse') return;
    const target = event.target.closest?.('a, button, video, summary');
    if (!target || root.contains(target)) {
      if (root.matches('.gaze-left, .gaze-right, .gaze-up')) {
        clearTimeout(gazeTimer);
        gazeTimer = setTimeout(() => gaze(), 1000);
      }
      return;
    }
    const there = target.getBoundingClientRect();
    const face = me.getBoundingClientRect();
    // From between his eyes to the nearest point of the thing hovered, so a wide row counts as beside him.
    const eyeX = face.left + face.width / 2;
    const eyeY = face.top + face.height * 0.38;
    const dx = Math.min(Math.max(event.clientX, there.left), there.right) - eyeX;
    const dy = there.top + there.height / 2 - eyeY;
    gaze(dy < 0 && Math.abs(dy) > Math.abs(dx) ? 'up' : dx < 0 ? 'left' : 'right');
  });

  // He looks at the input while the visitor types.
  input.addEventListener('focus', () => root.classList.add('looking'));
  input.addEventListener('blur', () => root.classList.remove('looking'));

  const scrollDown = () => {
    log.scrollTop = log.scrollHeight;
  };

  // His replies can carry links (the booking page, email, LinkedIn): turn them into real
  // links, built as elements so nothing from the reply is ever read as HTML.
  // He writes them as [label](address), so a visitor sees "book a call", not the address.
  // Pages of this site are written as /projects/fixie and open in the same tab.
  const LABELLED = /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:|\/(?![/\\]))[^\s)]+)\)/g;
  // While a labelled link is still arriving, its label shows and its address stays hidden.
  const ARRIVING = /\[([^\]\n]*)(?:\]\([^)\s]*)?$/;
  const LINK = /(https?:\/\/[\w\-./?=&%#:~+@]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g; // plain URL characters only, so a trailing emoji stays outside
  function makeLink(href, label) {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = label;
    if (href.startsWith('http')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
    return link;
  }
  // Bare addresses inside plain text still become links, showing the address itself.
  function appendPlain(element, text) {
    for (const part of text.split(LINK)) {
      if (!part) continue;
      if (!LINK.test(part)) {
        element.append(part);
        continue;
      }
      LINK.lastIndex = 0;
      const [, address, trailing] = part.match(/^(.*?)([.,!?)…]*)$/u);
      const mail = address.includes('@') && !address.startsWith('http');
      element.append(makeLink(mail ? `mailto:${address}` : address, address), trailing);
    }
    LINK.lastIndex = 0;
  }
  function setText(element, text) {
    element.replaceChildren();
    let rest = text;
    let pending = '';
    const arriving = rest.match(ARRIVING);
    if (arriving) {
      pending = arriving[1];
      rest = rest.slice(0, arriving.index);
    }
    let last = 0;
    for (const match of rest.matchAll(LABELLED)) {
      appendPlain(element, rest.slice(last, match.index));
      element.append(makeLink(match[2], match[1]));
      last = match.index + match[0].length;
    }
    appendPlain(element, rest.slice(last));
    if (pending) {
      const label = document.createElement('a');
      label.textContent = pending;
      element.append(label);
    }
  }
  // How far the typing has to jump so a link's hidden address is never typed out letter by letter.
  const HIDDEN_TAIL = /\]\([^)\s]*$/;

  function say(text, from) {
    const line = document.createElement('p');
    line.className = `twin-line from-${from}`;
    line.textContent = text;
    log.append(line);
    scrollDown();
    return line;
  }

  // Three bouncing dots while he waits for a reply to start.
  function typingDots() {
    const dots = say('', 'twin');
    dots.classList.add('twin-typing');
    dots.setAttribute('aria-label', 'Amir is typing');
    dots.innerHTML = '<i></i><i></i><i></i>';
    return dots;
  }

  // Whole characters, so emoji such as 🫶🏻 never appear half-drawn.
  const segmenter = window.Intl?.Segmenter ? new Intl.Segmenter() : null;
  const characters = (text) => (segmenter ? [...segmenter.segment(text)].map((part) => part.segment) : [...text]);

  // Type a reply out letter by letter while the mouth moves. `source` is either
  // a finished string or a stream that is still arriving; typing keeps up with it.
  // Each line of the reply gets its own bubble, the way Amir sends short bursts.
  // `dots` (if given) stays until the first letter appears.
  async function speak(source, dots, isError = false) {
    let received = '';
    let finished = false;
    const reading = (async () => {
      try {
        if (typeof source === 'string') {
          received = source;
          return;
        }
        const reader = source.pipeThrough(new TextDecoderStream()).getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) return;
          received += value;
        }
      } finally {
        finished = true;
      }
    })();

    const lines = [];
    const show = (text) => {
      const bursts = text.split(/\n+/).map((burst) => burst.trim()).filter(Boolean);
      if (bursts.length) dots?.remove();
      bursts.forEach((burst, i) => {
        lines[i] ??= say('', 'twin');
        setText(lines[i], burst);
      });
      scrollDown();
    };

    if (lessMotion) {
      await reading.catch(() => {});
      show(received);
    } else {
      root.classList.add('talking');
      let shown = 0;
      for (;;) {
        const chars = characters(received);
        if (shown < chars.length) {
          shown++;
          // Inside a link's address: skip ahead to its end, since none of it shows.
          while (shown < chars.length && HIDDEN_TAIL.test(chars.slice(0, shown).join(''))) shown++;
          show(chars.slice(0, shown).join(''));
          window.sound?.talk(chars[shown - 1]);
          await wait(22);
        } else if (finished) {
          break;
        } else {
          await wait(40); // waiting for the next piece of the reply
        }
      }
      root.classList.remove('talking');
      await reading.catch(() => {});
    }
    dots?.remove();
    if (received.trim()) window.sound?.play(isError ? 'error' : 'reply');
    return received;
  }

  // A sticker's picture; the animated ones have a still version for reduced motion.
  function stickerArt(key, text) {
    const image = new Image();
    image.alt = text;
    const path = `/pixie-stickers/${key}.webp`;
    let artwork = image;
    if (key.startsWith('motion-')) {
      artwork = document.createElement('picture');
      const animation = document.createElement('source');
      animation.media = '(prefers-reduced-motion: no-preference)';
      animation.srcset = path;
      artwork.append(animation, image);
      image.src = `/pixie-stickers/stills/${key}.webp`;
    } else {
      image.src = path;
    }
    return { artwork, image };
  }

  async function showSticker({ key, text }, dots) {
    if (!text) return '';
    const { artwork, image } = stickerArt(key, text);
    try {
      await image.decode();
    } catch {
      return speak(text, dots);
    }
    dots.remove();
    const line = say('', 'twin');
    line.classList.add('twin-sticker');
    line.append(artwork);
    scrollDown();
    window.sound?.play('reply');
    return `[sent sticker: ${key}] ${text}`;
  }

  // The conversation so far, sent with every message so he remembers it. It's kept for this
  // browser tab, so opening another page of the site doesn't wipe the chat.
  const HISTORY_KEY = 'pixie-history';
  const KEEP_TURNS = 60;
  const history = savedHistory();

  function savedHistory() {
    try {
      const turns = JSON.parse(sessionStorage.getItem(HISTORY_KEY));
      const valid = (turn) => (turn?.role === 'user' || turn?.role === 'model') && typeof turn.text === 'string' && turn.text.trim();
      return Array.isArray(turns) && turns.every(valid) ? turns : [];
    } catch {
      return [];
    }
  }
  function saveHistory() {
    try {
      sessionStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-KEEP_TURNS)));
    } catch {
      // Storage is full or blocked: the chat still works, it just won't survive a page change.
    }
  }

  // Put a chat from an earlier page back on screen, all at once.
  function showHistory() {
    for (const { role, text } of history) {
      const sticker = role === 'model' && text.match(/^\[sent sticker: ([a-z]+(?:-[a-z]+)*)\] ([\s\S]*)$/);
      if (sticker) {
        const line = say('', 'twin');
        line.classList.add('twin-sticker');
        const { artwork, image } = stickerArt(sticker[1], sticker[2]);
        image.addEventListener('load', scrollDown);
        line.append(artwork);
      } else if (role === 'user') {
        say(text, 'visitor');
      } else {
        for (const burst of text.split(/\n+/).map((part) => part.trim()).filter(Boolean)) setText(say('', 'twin'), burst);
      }
    }
    if (history.some((turn) => turn.role === 'user')) chips.hidden = true;
    else showChips();
    scrollDown();
  }

  // What he suggests saying next. Encoded in the header, which can't carry Cyrillic as it is.
  function readOffers(header) {
    try {
      const offers = JSON.parse(decodeURIComponent(header ?? '[]'));
      return Array.isArray(offers) ? offers.filter((text) => typeof text === 'string' && text.trim()).slice(0, 3) : [];
    } catch {
      return [];
    }
  }

  async function ask() {
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: history, strikes, theme: document.documentElement.dataset.theme, meta: meta() }),
      });
      if (response.status === 423) return { ignored: Number(response.headers.get('Retry-After')) || 120 };
      if (response.ok && response.body) {
        if (response.headers.get('X-Pixie-Note') === 'sent') waitForAmir();
        const tone = response.headers.get('X-Pixie-Tone');
        const action = response.headers.get('X-Pixie-Action');
        const face = response.headers.get('X-Pixie-Face');
        const offers = readOffers(response.headers.get('X-Pixie-Try'));
        const key = response.headers.get('X-Pixie-Sticker');
        if (tone === 'ok' && key && key.length <= 40 && /^[a-z]+(?:-[a-z]+)*$/.test(key)) {
          return { sticker: { key, text: (await response.text()).trim() }, tone, face, offers };
        }
        return { stream: response.body, tone, action, face, offers };
      }
      return { fallback: FALLBACK[response.status] ?? FALLBACK[503] };
    } catch {
      return { fallback: FALLBACK[503] };
    }
  }

  // After a note went to the real Amir, look for his answer while this tab is open and visible:
  // every 10 seconds for the first 10 minutes, then once a minute, for a day.
  const NOTE_KEY = 'pixie-note-sent';
  let noteTimer = 0;
  function waitForAmir() {
    sessionStorage.setItem(NOTE_KEY, String(Date.now()));
    checkForAmir();
  }
  async function checkForAmir() {
    clearTimeout(noteTimer);
    const since = Date.now() - stored(NOTE_KEY);
    if (since > 24 * 3600e3) return;
    noteTimer = setTimeout(checkForAmir, since < 10 * 60e3 ? 10e3 : 60e3);
    if (document.hidden || busy) return;
    try {
      const response = await fetch('/api/pixie/replies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversation: sessionStorage.getItem(CONVERSATION_KEY) }),
      });
      if (!response.ok) return;
      const { replies } = await response.json();
      while (busy) await wait(200); // let Pixel Amir finish his own line first
      replies.forEach(showAmir);
    } catch {
      // Offline for a moment: the next check tries again.
    }
  }
  function showAmir(text) {
    // Bring back the earlier chat first, so his answer lands below it.
    if (!log.childElementCount && history.length) showHistory();
    const line = `The real Amir: ${text.replace(/\s*\n+\s*/g, ' ')}`;
    history.push({ role: 'model', text: line });
    saveHistory();
    setText(say('', 'twin'), line);
    if (bubble.hidden) open(true, false);
    wave();
    window.sound?.play('reply');
  }

  // Things he does on the page when asked. The Worker only lets known ones through.
  const REOPEN_KEY = 'pixie-reopen'; // he took the visitor to this page: keep the chat open
  const PLAY_KEY = 'pixie-play'; // ...or he brought them here to watch the demo
  async function runAction(action) {
    await wait(500); // a beat after he says it
    const root = document.documentElement;
    if (action === 'night' || action === 'day') {
      if ((root.dataset.theme === 'dark') !== (action === 'night')) document.querySelector('.theme-toggle')?.click();
      return;
    }
    if (action === 'sound on' || action === 'sound off') {
      if ((root.dataset.sound === 'on') !== (action === 'sound on')) document.querySelector('.sound-toggle')?.click();
      return;
    }
    const [, verb, path] = action.match(/^(open|play) (\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?)$/) ?? [];
    if (!verb) return;
    const here = (location.pathname.replace(/\/+$/, '') || '/') === path;
    if (verb === 'play' && here) return playDemo();
    if (here) return window.scrollTo({ top: 0, behavior: lessMotion ? 'auto' : 'smooth' });
    sessionStorage.setItem(verb === 'play' ? PLAY_KEY : REOPEN_KEY, '1');
    location.assign(path === '/' ? '/' : `${path}/`);
  }
  async function playDemo() {
    const video = document.querySelector('video.hero');
    if (!video) return;
    open(false); // out of the way of the video
    video.scrollIntoView({ block: 'center', behavior: lessMotion ? 'auto' : 'smooth' });
    try {
      await video.play();
    } catch {
      // The browser only allows it without sound; the controls can turn that on.
      video.muted = true;
      video.play().catch(() => {});
    }
  }

  let busy = false;
  async function send(text) {
    if (busy || !text || lockedOut()) return;
    busy = true;
    chips.hidden = true;
    say(text, 'visitor');
    window.sound?.play('send');
    history.push({ role: 'user', text });
    input.value = '';
    input.disabled = true;
    const dots = typingDots();
    window.sound?.play('dots');
    setFace('thinking');
    const { stream, sticker, fallback, tone, ignored, action, face, offers } = await ask();
    setFace();
    if (ignored) {
      // Strike 3 or a hostile message: no comeback, just "…" and his back.
      history.pop();
      dots.remove();
      say('…', 'twin');
      window.sound?.play('error');
      busy = false;
      lockOut(ignored);
      return;
    }
    if (tone === 'rude') {
      strikes = Math.min(strikes + 1, 2);
      sessionStorage.setItem(STRIKES_KEY, String(strikes));
      setMood();
    }
    setFace(face);
    let reply = '';
    if (sticker) reply = await showSticker(sticker, dots);
    else if (stream) reply = await speak(stream, dots);
    if (reply.trim()) {
      history.push({ role: 'model', text: reply });
      saveHistory();
    } else {
      // No real reply: say something in character, and forget the message so it can be sent again.
      history.pop();
      await speak(fallback ?? NOT_SURE, dots, true);
    }
    setFace(face, 4); // he holds it a moment after he finishes
    if (offers?.length && reply.trim()) {
      fillChips(offers);
      showChips();
      scrollDown(); // the chips take some of the thread's height
    }
    input.disabled = false;
    busy = false;
    input.focus(); // after the chips, so a phone scrolls the input back into view
    if (action && reply.trim()) runAction(action);
  }

  // Sound starts muted, so after hi he points at it once: a tap on his line turns it on.
  // It only lives on screen, so it is never sent to the model as part of the chat.
  function nudgeSound() {
    const toggle = document.querySelector('.sound-toggle');
    if (!toggle || document.documentElement.dataset.sound === 'on') return;
    const line = say('psst, sound is off. ', 'twin');
    line.classList.add('twin-nudge');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'twin-nudge-on';
    button.textContent = 'turn it on 🔊';
    button.addEventListener('click', () => {
      if (document.documentElement.dataset.sound !== 'on') toggle.click(); // inside the tap, so the browser lets it play
      line.textContent = 'there we go 🔊';
    });
    line.append(button);
  }

  function open(isOpen, focus = true) {
    bubble.hidden = !isOpen;
    me.setAttribute('aria-expanded', String(isOpen));
    window.sound?.play(isOpen ? 'open' : 'close');
    if (!isOpen) return;
    if (!lockedOut()) wave();
    if (!log.childElementCount && history.length) showHistory();
    if (!log.childElementCount) {
      // Let him finish saying hi before the visitor can type, so the two never overlap.
      history.push({ role: 'model', text: GREETING });
      input.disabled = true;
      busy = true;
      speak(GREETING).then(() => {
        busy = false;
        input.disabled = lockedOut();
        showChips();
        nudgeSound();
        input.focus();
      });
      return;
    }
    if (focus) input.focus();
  }

  // A lockout or strikes from earlier in this tab carry over a page change.
  if (lockedOut()) lockOut();
  else setMood();

  const arrived = (key) => {
    const flag = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    return Boolean(flag);
  };
  if (arrived(PLAY_KEY)) playDemo();
  if (arrived(REOPEN_KEY) && history.length) open(true, false);
  if (stored(NOTE_KEY)) checkForAmir(); // a note sent from an earlier page

  me.addEventListener('click', () => open(bubble.hidden));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !bubble.hidden) {
      open(false);
      me.focus();
    }
  });
  // Clicking anywhere else on the page closes the chat; the conversation is kept.
  document.addEventListener('pointerdown', (event) => {
    if (!bubble.hidden && !root.contains(event.target)) open(false);
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    send(input.value.trim());
  });
})();

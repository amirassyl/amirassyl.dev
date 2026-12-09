// Sound: small synthesized sounds for Pixel Amir and the page's interactive touches.
// Almost everything is made in the browser with Web Audio; the one recorded file is the
// project hover whoosh (public/sounds/whoosh.m4a, "Whoosh Short 5" by Mellau on Freesound,
// freesound.org/s/530448, CC BY-NC 4.0), fetched only once sound is on.
// It starts muted. The speaker on the name's line or Pixel Amir's nudge turns it on, and the choice is
// remembered on this device. Other scripts call window.sound.play(name) or
// window.sound.talk(letter); both do nothing while muted.
//
// Voices: Pixel Amir is bubble pops (talk, open, reply, error); the chat's own UI and
// the day/night switch are foley (dots, send, close, dark, light); the dots
// gathering into the portrait are a smooth "glass" whoosh. The name ripple is silent on purpose.
// The flower meadow shimmers: each bloom swells a soft note of one dreamy chord (window.sound.shimmer),
// and lingering out there plays a slow melody in the same voice (window.sound.melody).
(() => {
  const KEY = 'sound';
  const VOLUME = 0.7;
  const root = document.documentElement;

  let on = false;
  try {
    on = localStorage.getItem(KEY) === 'on';
  } catch {
    // storage blocked: start muted every visit
  }

  let ctx;
  let master;
  let fx;
  let noiseBuffer;

  // Restore a remembered context on load. A browser may keep it suspended until a gesture.
  function ensure() {
    if (!ctx) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return null;
      ctx = new Context();
      const compressor = ctx.createDynamicsCompressor();
      master = ctx.createGain();
      master.gain.value = VOLUME;
      master.connect(compressor);
      compressor.connect(ctx.destination);
      // A soft echo for the glass sounds: a feedback delay that darkens as it repeats.
      fx = ctx.createGain();
      const delay = ctx.createDelay(1);
      delay.delayTime.value = 0.19;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.38;
      const darken = ctx.createBiquadFilter();
      darken.type = 'lowpass';
      darken.frequency.value = 3200;
      fx.connect(delay);
      delay.connect(darken);
      darken.connect(feedback);
      feedback.connect(delay);
      darken.connect(master);
      ctx.addEventListener('statechange', () => {
        paint();
        if (ready()) loadWhoosh();
      });
    }
    return ctx;
  }

  const ready = () => on && ctx?.state === 'running';

  function resumeSound() {
    const context = ensure();
    if (context) return context.resume();
  }

  function unlock(event) {
    // These controls handle activation themselves. Let their click see the state
    // the visitor saw before pressing, including for keyboard and touch input.
    if (!on || ready() || event.target.closest?.('.sound-toggle, .twin-nudge-on, .twin-hi.is-sound')) return;
    resumeSound()?.catch(() => {});
  }
  for (const type of ['pointerdown', 'keydown', 'touchend', 'click']) {
    addEventListener(type, unlock, { capture: true, passive: true });
  }

  const semi = (n) => Math.pow(2, n / 12);

  function env(gain, t, attack, decay, peak) {
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }
  function echo(gain, amount) {
    if (!amount) return;
    const send = ctx.createGain();
    send.gain.value = amount;
    gain.connect(send);
    send.connect(fx);
  }

  function tone({ t = 0, f, f2, dur = 0.1, peak = 0.25, attack = 0.004, lp, detune = 0, wet = 0 }) {
    const t0 = ctx.currentTime + t + 0.01;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(f, t0);
    if (f2) osc.frequency.exponentialRampToValueAtTime(f2, t0 + attack + dur);
    osc.detune.value = detune;
    const gain = ctx.createGain();
    env(gain, t0, attack, dur, peak);
    let last = osc;
    if (lp) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = lp;
      osc.connect(filter);
      last = filter;
    }
    last.connect(gain);
    gain.connect(master);
    echo(gain, wet);
    osc.start(t0);
    osc.stop(t0 + attack + dur + 0.05);
  }

  function noise({ t = 0, dur = 0.05, peak = 0.25, type = 'bandpass', f = 2000, f2, q = 1, attack = 0.002, bumps = 0, wet = 0 }) {
    if (!noiseBuffer) {
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const t0 = ctx.currentTime + t + 0.01;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(f, t0);
    if (f2) filter.frequency.exponentialRampToValueAtTime(f2, t0 + attack + dur);
    filter.Q.value = q;
    const gain = ctx.createGain();
    if (bumps) {
      // A rustle: several uneven bumps of volume.
      gain.gain.setValueAtTime(0.0001, t0);
      for (let i = 0; i < bumps; i++) {
        const at = t0 + (dur * i) / bumps;
        gain.gain.linearRampToValueAtTime(peak * (0.35 + Math.random() * 0.65), at + 0.006);
        gain.gain.linearRampToValueAtTime(peak * 0.08, at + (dur / bumps) * 0.8);
      }
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    } else {
      env(gain, t0, attack, dur, peak);
    }
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    echo(gain, wet);
    source.start(t0, Math.random() * 0.5);
    source.stop(t0 + attack + dur + 0.05);
  }

  // A rounded pop whose pitch rises as it fades.
  const pop = (f, t = 0, peak = 0.26, dur = 0.08) => tone({ t, f: f * 0.55, f2: f * 1.25, dur, peak, attack: 0.002 });
  const bell = (f, t = 0, peak = 0.14) => {
    tone({ t, f, dur: 0.45, peak });
    tone({ t, f: f * 2.01, dur: 0.25, peak: peak * 0.3 });
  };
  // Place names: a deep, soft bloom. A low sine chord, slightly staggered, gliding a
  // touch flat as it fades, through a dark filter, with a breath of echo.
  const bloom = (notes) => {
    notes.forEach((n, i) => {
      const f = 131 * semi(n); // from C3
      tone({ t: i * 0.04, f, f2: f * 0.97, dur: 0.6, peak: 0.12 - i * 0.025, attack: 0.02, lp: 700, wet: 0.2 });
    });
    tone({ f: 65.4 * semi(notes[0]), dur: 0.5, peak: 0.07, attack: 0.03, lp: 300 }); // sub an octave below
  };
  const tick = (t = 0, peak = 0.12) => {
    noise({ t, dur: 0.014, peak, type: 'highpass', f: 4200 });
    tone({ t, f: 2300, dur: 0.012, peak: peak * 0.5 });
  };
  const wood = (f, t = 0, peak = 0.25, dur = 0.09) => {
    tone({ t, f, f2: f * 0.6, dur, peak, attack: 0.001 });
    noise({ t, dur: 0.02, peak: peak * 0.6, f: f * 6, q: 2 });
  };

  // The typing-dots ticks wait on timers, so they can be dropped when Pixel Amir starts to talk.
  let dotTimers = [];
  function cancelDots() {
    dotTimers.forEach(clearTimeout);
    dotTimers = [];
  }

  const SOUNDS = {
    // Pixel Amir: bubble pops.
    open() {
      pop(500);
      pop(750, 0.09);
    },
    // A finished reply makes no sound of its own; the typing pops are enough.
    // Still played, so it stops the waiting dots.
    reply() {},
    error() {
      pop(260, 0, 0.3, 0.12);
      pop(220, 0.14, 0.3, 0.14);
    },
    // The chat's own UI and the day/night switch: foley.
    // Three ticks, started a beat after the send sound. Pixel Amir's first letter or his reply cancels the rest.
    dots() {
      cancelDots();
      for (const ms of [320, 460, 600]) {
        dotTimers.push(setTimeout(() => {
          if (ready()) tick(0, 0.09);
        }, ms));
      }
    },
    send() {
      wood(220, 0, 0.26, 0.1);
      noise({ t: 0.02, dur: 0.1, peak: 0.08, f: 3500, q: 0.8, bumps: 2 });
    },
    close() {
      wood(160, 0, 0.26, 0.1);
      noise({ t: 0.03, dur: 0.12, peak: 0.07, f: 1800, q: 0.8, bumps: 3 });
    },
    dark() {
      tick(0, 0.16);
      wood(120, 0.02, 0.25, 0.14);
    },
    light() {
      tick(0, 0.16);
      wood(240, 0.02, 0.2, 0.1);
    },
    // Glass: air rushes inward as the portrait forms. Just the whoosh, with no chime at the end.
    gather() {
      noise({ f: 6000, f2: 900, q: 4, dur: 0.7, attack: 0.25, peak: 0.07, wet: 0.3 });
      tone({ f: 180, f2: 540, dur: 0.6, attack: 0.2, peak: 0.08, lp: 1400 });
    },
    // Place names: a deep, warm bloom, each place its own low chord.
    place_kz() {
      bloom([0, 4, 7]);
    },
    place_jp() {
      bloom([2, 7, 9]);
    },
    place_sf() {
      bloom([4, 9, 12]);
    },
    // Contact links: a tiny glass tick, high and quick, with a breath of echo.
    link() {
      tone({ f: 2093, dur: 0.07, peak: 0.035, attack: 0.002, wet: 0.25 });
      tone({ f: 3140, dur: 0.04, peak: 0.012, attack: 0.002 });
    },
    // Confirms the speaker was switched on: the same click as the day/night switch.
    on() {
      tick(0, 0.16);
      wood(240, 0.02, 0.2, 0.1);
    },
  };

  // Shortest time between two plays of the same sound, so hovering back and forth never machine-guns.
  const MIN_GAP = { gather: 900, link: 35, place_kz: 400, place_jp: 400, place_sf: 400 };
  // Sounds that mean the chat is no longer waiting, so the typing ticks stop.
  const ENDS_WAIT = new Set(['open', 'reply', 'error', 'close']);
  const lastPlayed = {};
  const since = (name) => performance.now() - (lastPlayed[name] ?? -1e9);

  function play(name) {
    const sound = SOUNDS[name];
    if (!sound || !ready()) return;
    if (since(name) < (MIN_GAP[name] ?? 0)) return;
    lastPlayed[name] = performance.now();
    if (ENDS_WAIT.has(name)) cancelDots();
    sound();
  }

  // While Pixel Amir types, one soft pop for every handful of letters. The note comes from the letter.
  const PENTATONIC = [0, 2, 4, 7, 9];
  function talk(letter) {
    if (!letter || !/\p{L}/u.test(letter) || !ready() || since('talk') < 90) return;
    lastPlayed.talk = performance.now();
    cancelDots();
    const code = letter.toLowerCase().codePointAt(0);
    pop(520 * semi(PENTATONIC[code % 5] + 12 * ((code >> 2) % 2)), 0, 0.12, 0.06);
  }

  // Hovering down the home page lists plays them like a kalimba: each entry is a soft
  // pluck on Pixel Amir's pentatonic scale, stepping down as the pointer moves down,
  // so a sweep down a list is a short falling run. Experience sits a fifth below Projects.
  function entry(index, list = 0) {
    if (!ready() || since('entry') < 35) return;
    lastPlayed.entry = performance.now();
    const step = 9 - index; // top of the list is highest
    const octave = Math.floor(step / 5);
    const note = PENTATONIC[((step % 5) + 5) % 5] + 12 * octave - (list ? 7 : 0);
    const f = 196 * semi(note); // from G3
    tone({ f, dur: 0.16, peak: 0.1, attack: 0.003, lp: 2200, wet: 0.12 });
    tone({ f: f * 3.01, dur: 0.05, peak: 0.025, attack: 0.002 }); // the tine's bright onset
    noise({ dur: 0.012, peak: 0.02, f: f * 8, q: 3 }); // thumb on metal
  }

  // The flower meadow (meadow.js), "Shimmer": each flower that opens swells a soft sine
  // note of one dreamy chord (C lydian) with a faint octave and a slight vibrato, in a
  // long soft reverb, so overlapping blooms melt into a flowing shimmer. Nothing has a
  // sharp start, and every note belongs to the chord, so nothing can clash.
  // Linger out in the meadow and a slow melody (MELODY) plays in the same voice.
  const CHORD = [261.63, 329.63, 392.0, 493.88, 587.33, 739.99]; // C E G B D F#
  const SHIMMER = {
    gap: [120, 45], // ms between two shimmer notes at most: sparse meadow -> full meadow
    voices: [8, 18], // notes sounding at once at most: sparse -> full
    peak: [0.015, 0.026], // volume: just past the edge -> deep in the meadow
    fullness: [0.55, 1.35], // volume multiplier: one flower open -> a full meadow
    sparkle: 0.18, // level of the extra octave-and-a-fifth overtone in a full meadow
    attack: 0.7, // s to swell in
    release: 3.4, // s to fade out
    wet: [0.6, 0.78], // share sent to the reverb: sparse -> full
    full: 160, // flowers open for about 1 - 1/e of the way to full; keeps building up to meadow.js MAX (600)
  };
  // How pointer speed (0 slow drift .. 1 quick flick, from meadow.js) shapes each note
  // (option G of the speed audition): louder and brighter, higher, sharper, denser.
  const SPEED = {
    volume: [0.7, 1.3], // volume multiplier
    attack: [1.0, 0.06], // s to swell in
    release: [4.0, 1.3], // s to fade out
    gap: [1.4, 0.5], // multiplier on SHIMMER.gap
  };
  const LADDER = [...CHORD, ...CHORD.map((f) => f * 2)]; // the chord, low -> high, for speed-picked pitch
  // how full the meadow is right now, 0..1, from the number of open flowers meadow.js reports
  const meadowFull = (count) => 1 - Math.exp(-(count || 0) / SHIMMER.full);
  const mix = (range, t) => range[0] + (range[1] - range[0]) * t;
  // An original phrase on the same chord: [note, beats]; one beat is MELODY_BEAT seconds.
  const N = { E4: 329.63, Fs4: 369.99, G4: 392.0, A4: 440.0, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, Fs5: 739.99, G5: 783.99 };
  const MELODY = [
    [N.E5, 1], [N.D5, 1], [N.B4, 1], [N.G4, 2],
    [N.A4, 1], [N.B4, 1], [N.Fs5, 2], [N.E5, 2],
    [N.D5, 1], [N.B4, 1], [N.C5, 1], [N.G4, 2],
    [N.E4, 1], [N.Fs4, 1], [N.G4, 1], [N.B4, 3],
    [N.G5, 1], [N.Fs5, 1], [N.D5, 1], [N.E5, 2],
    [N.C5, 1], [N.B4, 1], [N.A4, 1], [N.B4, 1], [N.G4, 4],
  ];
  const MELODY_BEAT = 0.46; // s
  const MELODY_PEAK = 0.028; // grows a little with the meadow, see melody()

  let reverb = null;
  function reverbBus() {
    if (reverb) return reverb;
    // a soft 4.5 s hall, made from decaying noise
    const len = Math.floor(ctx.sampleRate * 4.5);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    reverb = ctx.createConvolver();
    reverb.buffer = buf;
    const back = ctx.createGain();
    back.gain.value = 0.9;
    reverb.connect(back);
    back.connect(master);
    return reverb;
  }

  let sounding = 0;
  function shimmerNote(f, peak, { attack = SHIMMER.attack, release = SHIMMER.release, pan = 0, full = 0, bright = full } = {}) {
    if (sounding >= mix(SHIMMER.voices, full)) return;
    sounding++;
    const t = ctx.currentTime + 0.01;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + release);
    const end = t + attack + release + 0.1;
    for (const [mult, level] of [[1, 1], [2, 0.25], [3, SHIMMER.sparkle * bright]]) {
      if (level < 0.01) continue;
      const osc = ctx.createOscillator();
      osc.frequency.value = f * mult;
      const vib = ctx.createOscillator();
      vib.frequency.value = 4 + Math.random() * 1.5;
      const depth = ctx.createGain();
      depth.gain.value = f * mult * 0.003;
      vib.connect(depth);
      depth.connect(osc.frequency);
      const lv = ctx.createGain();
      lv.gain.value = level;
      osc.connect(lv);
      lv.connect(g);
      osc.start(t);
      vib.start(t);
      osc.stop(end);
      vib.stop(end);
      if (mult === 1) osc.onended = () => sounding--;
    }
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    g.connect(panner);
    const wet = mix(SHIMMER.wet, full);
    const dryPart = ctx.createGain();
    dryPart.gain.value = 1 - wet;
    const wetPart = ctx.createGain();
    wetPart.gain.value = wet;
    panner.connect(dryPart);
    dryPart.connect(master);
    panner.connect(wetPart);
    wetPart.connect(reverbBus());
  }

  // one bloom: a chord note; `count` = flowers open now, so a fuller meadow sounds
  // fuller and brighter; `soft` halves it; `speed` (0..1) is how fast the pointer moves:
  // a slow drift gives low, soft, long swells, a flick high, bright, short sparkles
  function shimmer(depth = 0.5, soft = false, count = 0, speed = 0.5) {
    const full = meadowFull(count);
    const v = Math.min(1, Math.max(0, speed));
    if (!ready() || since('shimmer') < mix(SHIMMER.gap, full) * mix(SPEED.gap, v)) return;
    lastPlayed.shimmer = performance.now();
    const i = Math.round(v * (LADDER.length - 1) + (Math.random() * 3 - 1.5));
    const f = LADDER[Math.max(0, Math.min(LADDER.length - 1, i))];
    const peak = mix(SHIMMER.peak, depth) * mix(SHIMMER.fullness, full) * mix(SPEED.volume, v) * (soft ? 0.5 : 1);
    shimmerNote(f, peak, {
      pan: Math.random() - 0.5,
      full,
      bright: Math.max(full, v),
      attack: mix(SPEED.attack, v),
      release: mix(SPEED.release, v),
    });
  }

  // the melody's note `step` (wraps around); returns seconds until the next note
  function melody(step, count = 0) {
    const [f, beats] = MELODY[((step % MELODY.length) + MELODY.length) % MELODY.length];
    const gap = beats * MELODY_BEAT + (step % MELODY.length === MELODY.length - 1 ? 2.5 : 0); // rest before it repeats
    if (!ready()) return gap;
    const hold = Math.min(1.2, beats * MELODY_BEAT * 0.8);
    const full = meadowFull(count);
    shimmerNote(f, MELODY_PEAK * mix([0.85, 1.2], full), { attack: 0.18, release: 2.2 + hold, pan: Math.sin(step * 0.7) * 0.35, full });
    return gap;
  }

  // Hovering a project plays a recorded whoosh. Moving to the next project cuts the
  // previous one with a short fade, so a sweep down the list never stacks them up.
  const WHOOSH_URL = '/sounds/whoosh.m4a';
  const WHOOSH_GAIN = 0.25;
  let whooshBuffer = null;
  let whooshLoading = null;
  let whooshVoice = null;
  function loadWhoosh() {
    if (whooshBuffer || whooshLoading || !ctx) return whooshLoading;
    whooshLoading = fetch(WHOOSH_URL)
      .then((response) => response.arrayBuffer())
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => (whooshBuffer = buffer))
      .catch(() => {
        whooshLoading = null; // try again on the next hover
      });
    return whooshLoading;
  }
  function project() {
    if (!ready()) return;
    if (!whooshBuffer) return void loadWhoosh();
    if (since('project') < 60) return;
    lastPlayed.project = performance.now();
    const t = ctx.currentTime;
    if (whooshVoice) {
      whooshVoice.gain.gain.cancelScheduledValues(t);
      whooshVoice.gain.gain.setTargetAtTime(0, t, 0.03);
      whooshVoice.source.stop(t + 0.2);
    }
    const source = ctx.createBufferSource();
    source.buffer = whooshBuffer;
    const gain = ctx.createGain();
    gain.gain.value = WHOOSH_GAIN;
    source.connect(gain);
    gain.connect(master);
    source.start(t);
    const voice = { source, gain };
    source.onended = () => {
      if (whooshVoice === voice) whooshVoice = null;
    };
    whooshVoice = voice;
  }

  window.sound = { play, talk, entry, project, shimmer, melody };

  // The speaker button in the corner.
  function paint() {
    const audible = ready();
    root.dataset.sound = audible ? 'on' : 'off';
    const button = document.querySelector('.sound-toggle');
    if (!button) return;
    button.setAttribute('aria-label', audible ? 'Turn sound off' : 'Turn sound on');
    button.setAttribute('aria-pressed', String(audible));
  }
  if (on) ensure();
  paint();

  document.querySelector('.sound-toggle')?.addEventListener('click', () => {
    on = !ready();
    try {
      localStorage.setItem(KEY, on ? 'on' : 'off');
    } catch {
      // storage blocked: it still works for this page
    }
    paint();
    // Made inside the tap, so the browser allows it; the chime tells them it worked.
    if (on) resumeSound()?.then(() => play('on')).catch(() => {});
  });
})();

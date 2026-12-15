// Every sound is synthesised: pizzicato tiptoes, a music-box lullaby, his
// snore, his roar. Nothing is loaded. The context is created on the first tap.

const SOUND_KEY = 'grumbo-sound';

export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let enabled = true;
  try { enabled = localStorage.getItem(SOUND_KEY) !== 'off'; } catch { /* private mode */ }
  let snoreTimer = 0;
  let snoreMood = -1;

  function ensure() {
    if (ctx || !enabled) return ctx;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.55;
      const squash = ctx.createDynamicsCompressor();
      master.connect(squash).connect(ctx.destination);
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    } catch { ctx = null; }
    return ctx;
  }

  function unlock() {
    if (!enabled) return;
    ensure();
    if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
  }

  function tone(freq, dur, { type = 'sine', gain = 0.2, at = 0, to = 0, attack = 0.005, curve = 'exp' } = {}) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(gain, t + attack);
    if (curve === 'exp') amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    else amp.gain.linearRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function hiss(dur, { freq = 1200, q = 1, gain = 0.2, at = 0, to = 0, attack = 0.01, type = 'bandpass' } = {}) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (to) filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    filter.Q.value = q;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.linearRampToValueAtTime(gain, t + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(amp).connect(master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  const pluck = (freq, gain = 0.22, at = 0) => { tone(freq, 0.22, { type: 'triangle', gain, at }); tone(freq * 2, 0.08, { type: 'sine', gain: gain * 0.4, at }); };
  const bell = (freq, at = 0, gain = 0.16) => { tone(freq, 0.9, { type: 'sine', gain, at }); tone(freq * 2.76, 0.4, { type: 'sine', gain: gain * 0.3, at }); };
  const SCALE = [392, 440, 523.25, 587.33, 659.25, 783.99, 880];

  const SOUNDS = {
    tap: () => pluck(520, 0.12),
    pick: (n = 0) => pluck(SCALE[Math.min(6, n)], 0.14),
    trick: () => { bell(880, 0, 0.1); bell(1174, 0.07, 0.08); },
    lock: () => { hiss(0.05, { freq: 2400, q: 2, gain: 0.25 }); tone(180, 0.14, { type: 'square', gain: 0.12, to: 90 }); pluck(659, 0.12, 0.05); },
    locked: () => pluck(330, 0.07),
    tick: (urgent) => tone(urgent ? 1320 : 990, 0.05, { type: 'square', gain: 0.07 }),
    page: () => { hiss(0.32, { freq: 900, to: 3200, q: 0.7, gain: 0.16, attack: 0.06 }); hiss(0.08, { freq: 500, gain: 0.1, at: 0.3 }); },
    tiptoe: () => { for (let i = 0; i < 4; i++) pluck(330 + (i % 2) * 62, 0.1, i * 0.11); },
    sneak: (n = 1) => { tone(220, 0.26, { type: 'sine', gain: 0.07, to: 220 + n * 60 }); },
    pluck: (i = 0, n = 1) => { pluck(SCALE[Math.min(6, i + (n > 3 ? 1 : 0))] * (n >= 5 ? 1.12 : 1), 0.17); hiss(0.05, { freq: 3000, q: 1.5, gain: 0.07 }); },
    stir: (mood = 2) => { tone(70 + mood * 8, 0.5, { type: 'sawtooth', gain: 0.1, to: 52, attack: 0.08 }); hiss(0.4, { freq: 240, q: 1.2, gain: 0.12, attack: 0.1 }); },
    bank: () => { bell(1046, 0, 0.12); bell(1318, 0.08, 0.12); bell(1568, 0.16, 0.12); },
    hold: () => { tone(58, 0.16, { type: 'sine', gain: 0.34 }); tone(58, 0.16, { type: 'sine', gain: 0.26, at: 0.24 }); tone(58, 0.16, { type: 'sine', gain: 0.34, at: 0.52 }); },
    phew: () => { hiss(0.9, { freq: 700, to: 260, q: 0.8, gain: 0.14, attack: 0.25 }); bell(659, 0.25, 0.07); },
    wake: () => {
      tone(150, 1.3, { type: 'sawtooth', gain: 0.34, to: 58, attack: 0.03, curve: 'lin' });
      tone(226, 1.1, { type: 'square', gain: 0.14, to: 74, attack: 0.03, curve: 'lin' });
      hiss(1.2, { freq: 620, to: 180, q: 0.6, gain: 0.34, attack: 0.02 });
      hiss(0.5, { freq: 5200, q: 0.5, gain: 0.2, type: 'highpass' });
      tone(46, 0.5, { type: 'sine', gain: 0.5, to: 30 });
    },
    snatch: () => { hiss(0.22, { freq: 400, to: 2400, q: 1, gain: 0.2 }); tone(520, 0.3, { type: 'triangle', gain: 0.16, to: 130 }); },
    blame: () => { hiss(0.2, { freq: 1500, to: 600, q: 2, gain: 0.14 }); tone(196, 0.2, { type: 'square', gain: 0.12, at: 0.34 }); tone(147, 0.3, { type: 'square', gain: 0.12, at: 0.5 }); },
    huff: () => { hiss(0.5, { freq: 500, to: 200, q: 0.7, gain: 0.26, attack: 0.04 }); tone(92, 0.5, { type: 'sawtooth', gain: 0.14, to: 60, at: 0.1 }); hiss(0.7, { freq: 340, to: 160, q: 0.7, gain: 0.16, at: 0.7, attack: 0.2 }); },
    lullaby: () => { [659.25, 523.25, 587.33, 392, 523.25].forEach((f, i) => bell(f * 2, i * 0.17, 0.11)); },
    escape: () => { for (let i = 0; i < 6; i++) pluck(SCALE[i], 0.12, i * 0.07); },
    dawn: () => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(f, i * 0.13, 0.13)); tone(1900, 0.12, { type: 'sine', gain: 0.07, to: 2600, at: 0.7 }); tone(2100, 0.12, { type: 'sine', gain: 0.07, to: 2900, at: 0.86 }); },
    fanfare: () => { [392, 523.25, 659.25, 783.99, 659.25, 783.99, 1046.5].forEach((f, i) => { pluck(f, 0.2, i * 0.14); bell(f, i * 0.14, 0.07); }); },
    join: () => { pluck(523, 0.12); pluck(784, 0.12, 0.09); },
    error: () => { tone(196, 0.16, { type: 'square', gain: 0.1 }); tone(147, 0.22, { type: 'square', gain: 0.1, at: 0.14 }); },
  };

  function play(name, ...args) {
    if (!enabled || !ctx || ctx.state !== 'running') return;
    try { SOUNDS[name]?.(...args); } catch { /* audio is never worth a crash */ }
  }

  // The snore follows his breathing: in through the nose, out with a rumble.
  const BREATH = [4.8, 3.8, 2.9, 2.2];
  function snoreOnce() {
    if (!enabled || !ctx || ctx.state !== 'running' || snoreMood < 0 || snoreMood > 2) return;
    const period = BREATH[snoreMood];
    const soft = [0.085, 0.07, 0.05][snoreMood];
    hiss(period * 0.4, { freq: 300, to: 620, q: 3, gain: soft, attack: period * 0.2 });
    tone(62, period * 0.4, { type: 'sawtooth', gain: soft * 0.5, to: 74, attack: period * 0.2, curve: 'lin' });
    hiss(period * 0.4, { freq: 520, to: 210, q: 1.2, gain: soft * 0.8, at: period * 0.48, attack: 0.1 });
  }
  function setSnore(mood) {
    if (mood === snoreMood) return;
    snoreMood = mood;
    clearTimeout(snoreTimer);
    if (mood < 0 || mood > 2) return;
    const loop = () => { snoreOnce(); snoreTimer = setTimeout(loop, BREATH[snoreMood] * 1000); };
    snoreTimer = setTimeout(loop, 300);
  }

  function setEnabled(on) {
    enabled = Boolean(on);
    try { localStorage.setItem(SOUND_KEY, enabled ? 'on' : 'off'); } catch { /* ignore */ }
    if (enabled) unlock(); else ctx?.suspend?.().catch(() => {});
  }
  function pause() { if (ctx?.state === 'running') ctx.suspend().catch(() => {}); }
  function resume() { if (enabled && ctx?.state === 'suspended') ctx.resume().catch(() => {}); }

  return { play, unlock, setEnabled, setSnore, pause, resume, get enabled() { return enabled; } };
}

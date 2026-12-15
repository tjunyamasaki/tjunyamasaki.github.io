// Every sound is synthesised: a few oscillators and a noise buffer. The
// context is created on the first tap (browsers insist) and the on/off choice
// is remembered.

const KEY = 'mochi-sound';

export function createAudio() {
  let ctx = null;
  let master = null;
  let noise = null;
  let enabled = true;
  try { enabled = localStorage.getItem(KEY) !== 'off'; } catch { /* private mode */ }
  let lastHit = 0;

  function unlock() {
    if (!enabled) return;
    try {
      if (!ctx) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.5;
        const comp = ctx.createDynamicsCompressor();
        master.connect(comp);
        comp.connect(ctx.destination);
        const len = Math.floor(ctx.sampleRate * 0.6);
        noise = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch { ctx = null; }
  }

  const ready = () => enabled && ctx && ctx.state === 'running';

  /** One enveloped oscillator sweeping from f0 to f1. */
  function tone(type, f0, f1, dur, vol, delay = 0, attack = 0.005) {
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  function hiss(dur, vol, freq, q = 1, type = 'bandpass', delay = 0) {
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(t, Math.random() * 0.3, dur + 0.02);
  }

  const NOTE = (n) => 261.63 * 2 ** (n / 12);

  const sounds = {
    tap() { tone('sine', 520, 760, 0.07, 0.18); },
    back() { tone('sine', 520, 380, 0.08, 0.16); },
    launch(power = 0.5, who = 0) {
      const base = 190 + (who % 8) * 14;
      tone('sine', base, base * (2 + power * 1.2), 0.16 + power * 0.08, 0.2 + power * 0.14);
      tone('triangle', base * 2, base * 3.4, 0.09, 0.06);
      hiss(0.09, 0.05 + power * 0.06, 1800, 0.8);
    },
    hit(strength = 5) {
      if (ctx.currentTime - lastHit < 0.035) return;
      lastHit = ctx.currentTime;
      const k = Math.min(1, strength / 12);
      const f = 230 - k * 90 + Math.random() * 30;
      tone('triangle', f, f * 0.45, 0.1 + k * 0.1, 0.16 + k * 0.3);
      tone('sine', f * 2.6, f * 1.4, 0.05, 0.06 + k * 0.08);
      hiss(0.05 + k * 0.05, 0.05 + k * 0.12, 900 + k * 600, 0.7);
    },
    ko() {
      tone('sine', 1100, 240, 0.55, 0.2);
      tone('triangle', 660, 150, 0.55, 0.07, 0.03);
      tone('sine', 180, 320, 0.09, 0.2, 0.56);
      hiss(0.12, 0.1, 2400, 0.6, 'bandpass', 0.56);
    },
    slam() {
      tone('sine', 110, 38, 0.42, 0.6);
      tone('triangle', 220, 60, 0.18, 0.22);
      hiss(0.28, 0.32, 420, 0.5, 'lowpass');
    },
    warn() { tone('square', 620, 620, 0.09, 0.05); tone('square', 470, 470, 0.14, 0.05, 0.12); },
    creak() { hiss(0.12, 0.035, 2600, 3); },
    crumble() { hiss(0.22, 0.12, 700, 0.6, 'bandpass'); tone('triangle', 150, 70, 0.16, 0.1); },
    land() { tone('sine', 210, 90, 0.14, 0.22); hiss(0.06, 0.05, 700, 0.6); },
    spawn() { tone('sine', 880, 1320, 0.12, 0.08); },
    pickup() { [0, 4, 7, 12].forEach((n, i) => tone('triangle', NOTE(n + 12), NOTE(n + 12), 0.12, 0.13, i * 0.055)); },
    seed() { tone('sine', 1500, 900, 0.07, 0.07); },
    tok() { tone('triangle', 900, 500, 0.05, 0.1); },
    fizz() { hiss(0.1, 0.05, 3200, 2); },
    count() { tone('sine', 660, 660, 0.11, 0.2); tone('triangle', 1320, 1320, 0.06, 0.05); },
    go() { [0, 7, 12].forEach((n) => tone('triangle', NOTE(n + 12), NOTE(n + 12), 0.4, 0.13)); tone('sine', NOTE(24), NOTE(24), 0.5, 0.1); },
    roundWin() { [0, 4, 7, 12].forEach((n, i) => tone('triangle', NOTE(n + 12), NOTE(n + 12), 0.22, 0.15, i * 0.09)); },
    roundLose() { [7, 4, 0].forEach((n, i) => tone('triangle', NOTE(n), NOTE(n), 0.22, 0.12, i * 0.11)); },
    fanfare() {
      [[0, 0], [4, 0.13], [7, 0.26], [12, 0.39], [7, 0.58], [12, 0.71], [16, 0.9]].forEach(([n, d]) => tone('triangle', NOTE(n + 12), NOTE(n + 12), 0.3, 0.15, d));
      [[0, 0.9], [7, 0.9], [-12, 0.9]].forEach(([n, d]) => tone('sine', NOTE(n + 12), NOTE(n + 12), 0.8, 0.09, d));
    },
    join() { tone('sine', 520, 780, 0.1, 0.14); tone('sine', 780, 1040, 0.12, 0.12, 0.09); },
    leave() { tone('sine', 620, 360, 0.16, 0.12); },
  };

  function play(name, a, b) {
    if (!ready()) return;
    try { sounds[name]?.(a, b); } catch { /* never let audio break the game */ }
  }

  return {
    unlock, play,
    get enabled() { return enabled; },
    setEnabled(value) {
      enabled = Boolean(value);
      try { localStorage.setItem(KEY, enabled ? 'on' : 'off'); } catch { /* ignore */ }
      if (enabled) unlock(); else if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
    },
  };
}

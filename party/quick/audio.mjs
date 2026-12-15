// Every sound is synthesised with WebAudio: paper slaps, rubber-stamp thumps,
// toy bleeps. Nothing is loaded. The context is created on the first tap.

const KEY = 'quick-sound';

export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let enabled = true;
  let sizzleNode = null;
  try { enabled = localStorage.getItem(KEY) !== 'off'; } catch { /* storage refused */ }

  function unlock() {
    if (!enabled) return;
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.5;
        master.connect(ctx.destination);
        noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch { ctx = null; }
  }

  const ready = () => enabled && ctx && ctx.state === 'running';

  function tone(f, d, { type = 'square', to = 0, g = 0.18, at = 0 } = {}) {
    if (!ready()) return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t + d);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(g, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + d);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + d + 0.02);
  }

  function noise(d, { g = 0.3, freq = 1200, q = 0.8, type = 'lowpass', at = 0, to = 0 } = {}) {
    if (!ready()) return;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    if (to) filter.frequency.exponentialRampToValueAtTime(to, t + d);
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(g, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + d);
    src.connect(filter).connect(gain).connect(master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + d + 0.02);
  }

  const sfx = {
    /** A sheet of paper slapped on the table. */
    slap() { noise(0.11, { g: 0.5, freq: 1800, to: 300 }); tone(120, 0.12, { type: 'sine', to: 48, g: 0.5 }); },
    stamp() { noise(0.07, { g: 0.4, freq: 700 }); tone(86, 0.16, { type: 'sine', to: 40, g: 0.6 }); },
    tick() { tone(1500, 0.03, { type: 'square', g: 0.07 }); },
    count(n) { tone(n > 0 ? 520 : 1040, n > 0 ? 0.11 : 0.32, { type: 'square', g: 0.16 }); if (n <= 0) tone(1560, 0.32, { type: 'square', g: 0.07 }); },
    tap() { tone(700, 0.04, { type: 'triangle', g: 0.2 }); },
    blip(step = 0) { tone(440 * 2 ** (step / 12), 0.07, { type: 'square', g: 0.13 }); },
    pop() { tone(300, 0.13, { type: 'sine', to: 1300, g: 0.4 }); noise(0.09, { g: 0.3, freq: 3000, type: 'highpass' }); },
    burst() { noise(0.28, { g: 0.7, freq: 5000, to: 200 }); tone(200, 0.3, { type: 'sawtooth', to: 40, g: 0.35 }); },
    puff(k) { noise(0.08, { g: 0.22, freq: 600 + k * 90, type: 'bandpass', q: 2 }); tone(180 + k * 16, 0.07, { type: 'sine', to: 240 + k * 18, g: 0.2 }); },
    chomp(k = 0) { tone(150 + (k % 5) * 22, 0.06, { type: 'square', to: 70, g: 0.22 }); noise(0.04, { g: 0.2, freq: 2400, type: 'highpass' }); },
    swish() { noise(0.12, { g: 0.25, freq: 800, to: 4200, type: 'bandpass', q: 1.5 }); },
    drop() { tone(900, 0.3, { type: 'sine', to: 160, g: 0.22 }); },
    good() { tone(660, 0.09, { type: 'square', g: 0.14 }); tone(990, 0.16, { type: 'square', g: 0.14, at: 0.08 }); },
    great() { [0, 4, 7, 12].forEach((s, i) => tone(523 * 2 ** (s / 12), 0.12, { type: 'square', g: 0.14, at: i * 0.07 })); },
    bad() { tone(160, 0.28, { type: 'sawtooth', to: 80, g: 0.26 }); tone(170, 0.28, { type: 'square', to: 84, g: 0.12 }); },
    row(i) { tone(330 * 2 ** ((i * 2) / 12), 0.05, { type: 'triangle', g: 0.16 }); noise(0.04, { g: 0.18, freq: 900 }); },
    fanfare() { [0, 0, 0, 4, 2, 4, 7].forEach((s, i) => tone(392 * 2 ** (s / 12), i === 6 ? 0.5 : 0.13, { type: 'square', g: 0.15, at: [0, 0.14, 0.28, 0.42, 0.62, 0.76, 0.9][i] })); tone(98, 0.6, { type: 'triangle', g: 0.3, at: 0.9 }); },
    sizzle(on) {
      if (!on) {
        if (sizzleNode) { try { sizzleNode.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.04); sizzleNode.src.stop(ctx.currentTime + 0.2); } catch { /* already stopped */ } sizzleNode = null; }
        return;
      }
      if (!ready() || sizzleNode) return;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 3600;
      const gain = ctx.createGain();
      gain.gain.value = 0.08;
      src.connect(filter).connect(gain).connect(master);
      src.start();
      sizzleNode = { src, gain };
    },
  };

  return {
    sfx,
    unlock,
    get enabled() { return enabled; },
    toggle() {
      enabled = !enabled;
      try { localStorage.setItem(KEY, enabled ? 'on' : 'off'); } catch { /* storage refused */ }
      if (enabled) unlock(); else { sfx.sizzle(false); }
      return enabled;
    },
  };
}

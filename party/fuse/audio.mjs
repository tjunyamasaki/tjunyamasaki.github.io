// All sound is synthesised here with WebAudio: no samples, no files. The
// context is created on the first tap (browsers require a gesture) and the
// on/off choice is remembered.

const KEY = 'fuse-sound';
const LEVEL = 0.72; // leaves headroom for the detonation after the compressor

export function createAudio() {
  let ctx = null;
  let master = null;
  let noise = null;
  let on = true;
  try { on = localStorage.getItem(KEY) !== '0'; } catch { /* storage refused */ }

  // continuous fuse voice
  let hissGain = null;
  let hissFilter = null;
  let nextTick = 0;
  let fuseHeat = -1;
  let fuseStep = -1;

  function ensure() {
    if (ctx) return ctx;
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.18;
      master = ctx.createGain();
      master.gain.value = on ? LEVEL : 0;
      master.connect(comp).connect(ctx.destination);
      const len = ctx.sampleRate * 1.5;
      noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      // the hiss runs for the life of the page at zero gain when idle
      const src = ctx.createBufferSource();
      src.buffer = noise; src.loop = true;
      hissFilter = ctx.createBiquadFilter();
      hissFilter.type = 'bandpass'; hissFilter.frequency.value = 2400; hissFilter.Q.value = 0.9;
      hissGain = ctx.createGain();
      hissGain.gain.value = 0;
      src.connect(hissFilter).connect(hissGain).connect(master);
      src.start();
    } catch { ctx = null; }
    return ctx;
  }

  function unlock() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function setOn(value) {
    on = Boolean(value);
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* ignore */ }
    if (master) master.gain.setTargetAtTime(on ? LEVEL : 0, ctx.currentTime, 0.02);
  }

  const ready = () => on && ctx && ctx.state === 'running';

  function tone(type, f0, f1, dur, gain, at = 0, attack = 0.004) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  function hit(type, f0, f1, q, dur, gain, at = 0) {
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random()); src.stop(t + dur + 0.02);
  }

  const voices = {
    ui() { tone('triangle', 620, 930, 0.06, 0.18); },
    back() { tone('triangle', 520, 300, 0.08, 0.16); },
    tick(n = 0) { tone('square', 520 * 2 ** (n / 5), 520 * 2 ** (n / 5), 0.055, 0.12); hit('highpass', 5000, 5000, 1, 0.02, 0.1); },
    jam() { tone('sawtooth', 118, 92, 0.26, 0.3); tone('sawtooth', 124, 97, 0.26, 0.3); hit('bandpass', 900, 300, 2, 0.2, 0.25); },
    jamFar() { tone('sawtooth', 150, 110, 0.16, 0.12); },
    open() { tone('triangle', 660, 660, 0.09, 0.22); tone('triangle', 990, 990, 0.09, 0.22, 0.055); tone('triangle', 1320, 1980, 0.16, 0.24, 0.11); hit('highpass', 3000, 9000, 1, 0.12, 0.12, 0.1); },
    openFar() { tone('triangle', 990, 1480, 0.09, 0.09); },
    zap() { tone('sawtooth', 2100, 160, 0.2, 0.26); tone('square', 1400, 90, 0.16, 0.14); hit('bandpass', 5200, 700, 3, 0.2, 0.4); },
    land() { tone('sine', 190, 70, 0.14, 0.5); hit('lowpass', 1800, 200, 1, 0.09, 0.3); },
    mine() { tone('square', 880, 880, 0.08, 0.2); tone('square', 1174, 1174, 0.12, 0.2, 0.1); tone('sine', 150, 60, 0.2, 0.5); },
    reject() { tone('square', 160, 150, 0.09, 0.22); tone('square', 120, 110, 0.14, 0.22, 0.11); },
    flare() { hit('bandpass', 1500, 7000, 4, 0.3, 0.45); tone('sawtooth', 300, 900, 0.25, 0.08); },
    count() { tone('square', 523, 523, 0.11, 0.2); tone('sine', 261, 261, 0.14, 0.25); },
    go() { tone('square', 1046, 1046, 0.32, 0.22); tone('sawtooth', 523, 1046, 0.3, 0.12); hit('highpass', 2000, 8000, 1, 0.25, 0.15); },
    card() { tone('sawtooth', 98, 196, 0.35, 0.2); tone('sawtooth', 147, 294, 0.35, 0.16); hit('bandpass', 400, 3000, 2, 0.3, 0.2); tone('square', 784, 784, 0.1, 0.12, 0.3); },
    boom() {
      tone('sine', 160, 26, 1.3, 1.0, 0, 0.002);
      tone('triangle', 90, 30, 0.9, 0.7, 0, 0.002);
      tone('sawtooth', 70, 24, 0.5, 0.45, 0, 0.002);
      hit('lowpass', 6000, 90, 0.7, 1.5, 1.0);
      hit('bandpass', 2400, 300, 1.2, 0.5, 0.7);
      for (let i = 0; i < 7; i++) hit('highpass', 2500 + Math.random() * 3000, 1500, 2, 0.05 + Math.random() * 0.08, 0.25, 0.12 + Math.random() * 0.9);
    },
    lose() { tone('sawtooth', 440, 98, 0.6, 0.22, 0.35); tone('square', 220, 49, 0.6, 0.12, 0.35); },
    out() { tone('sawtooth', 330, 41, 1.1, 0.25, 0.35); tone('square', 110, 30, 1.1, 0.2, 0.35); hit('lowpass', 900, 60, 1, 1.0, 0.3, 0.35); },
    win() { [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => { tone('square', f, f, 0.16, 0.14, i * 0.1); tone('triangle', f / 2, f / 2, 0.22, 0.2, i * 0.1); }); tone('sawtooth', 1046, 2093, 0.6, 0.1, 0.62); },
    sad() { [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, f * 0.97, 0.24, 0.2, i * 0.17)); },
    taunt() { tone('square', 700, 500, 0.07, 0.12); tone('square', 900, 1300, 0.09, 0.12, 0.08); },
    shake() { hit('lowpass', 300, 60, 1, 0.5, 0.8); tone('sine', 70, 40, 0.5, 0.5); },
    tally() { tone('triangle', 392, 392, 0.1, 0.16); tone('triangle', 523, 523, 0.16, 0.16, 0.09); },
  };

  function play(name, arg) {
    if (!ready()) return;
    try { voices[name]?.(arg); } catch { /* a failed blip is not worth a crash */ }
  }

  /**
   * The burning fuse: a hiss that brightens and a tick that quickens with
   * heat (0..1). Call every frame; pass -1 when nothing is burning.
   */
  function fuse(heat, urgent = false) {
    if (!ctx || !hissGain) return;
    const t = ctx.currentTime;
    if (!ready() || heat < 0) {
      if (fuseHeat >= 0) hissGain.gain.setTargetAtTime(0, t, 0.05);
      fuseHeat = -1;
      fuseStep = -1;
      return;
    }
    if (fuseHeat < 0) nextTick = t + 0.05;
    fuseHeat = heat;
    // retarget only when it has audibly changed, not sixty times a second
    const step = Math.round(heat * 40) * 2 + (urgent ? 1 : 0);
    if (step !== fuseStep) {
      fuseStep = step;
      hissGain.gain.setTargetAtTime(0.035 + heat * 0.11 + (urgent ? 0.03 : 0), t, 0.08);
      hissFilter.frequency.setTargetAtTime(1500 + heat * heat * 6500, t, 0.1);
    }
    if (t >= nextTick) {
      const period = 0.46 - 0.385 * Math.pow(heat, 0.8);
      nextTick = Math.max(t, nextTick + period * (0.9 + Math.random() * 0.2));
      const f = 620 + heat * 1500;
      const gain = (urgent ? 0.2 : 0.11) + heat * 0.08;
      tone('square', f, f * 0.94, 0.035, gain);
      hit('highpass', 6000, 6000, 1, 0.015, gain * 0.8);
    }
  }

  return { unlock, play, fuse, setOn, get on() { return on; } };
}

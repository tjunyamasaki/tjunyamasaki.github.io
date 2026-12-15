// Synthesised sound for the gallery: harpsichord plucks, a clock tick, a bell,
// the dust-sheet whoosh, a gavel, polite applause. WebAudio only, created on
// the first tap, remembered in localStorage.

const KEY = 'portraits-sound';

export function createSound() {
  let ctx = null;
  let master = null;
  let noise = null;
  let on = true;
  try { on = localStorage.getItem(KEY) !== 'off'; } catch { /* default on */ }

  function unlock() {
    if (!on) return;
    try {
      if (!ctx) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.5;
        master.connect(ctx.destination);
        const len = ctx.sampleRate;
        noise = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = noise.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch { ctx = null; }
  }

  const ready = () => on && ctx && ctx.state === 'running';

  function env(gain, t, peak, attack, decay) {
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  function tone({ type = 'sine', from, to = from, at = 0, dur = 0.1, peak = 0.3, attack = 0.004, cutoff = 0 }) {
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    env(gain, t, peak, attack, dur);
    if (cutoff) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(cutoff, t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(200, cutoff * 0.25), t + dur);
      osc.connect(lp); lp.connect(gain);
    } else osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + attack + dur + 0.05);
  }

  function hiss({ at = 0, dur = 0.1, peak = 0.2, type = 'bandpass', from = 1000, to = from, q = 1, attack = 0.005 }) {
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    if (to !== from) filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    const gain = ctx.createGain();
    env(gain, t, peak, attack, dur);
    src.connect(filter); filter.connect(gain); gain.connect(master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + attack + dur + 0.05);
  }

  // a plucked, slightly nasal string: the museum's harpsichord
  function pluck(freq, at = 0, dur = 0.5, peak = 0.16) {
    tone({ type: 'sawtooth', from: freq, at, dur, peak, cutoff: 5200, attack: 0.002 });
    tone({ type: 'square', from: freq * 2.003, at, dur: dur * 0.6, peak: peak * 0.28, cutoff: 6000, attack: 0.002 });
  }

  const N = { C3: 130.81, G3: 196, A3: 220, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, C6: 1046.5 };

  const sounds = {
    tap() { tone({ type: 'triangle', from: 620, to: 330, dur: 0.05, peak: 0.22 }); },
    pop() { tone({ from: 560, to: 840, dur: 0.06, peak: 0.16 }); },
    undo() { tone({ from: 700, to: 380, dur: 0.09, peak: 0.16 }); },
    wipe() { hiss({ dur: 0.3, peak: 0.16, from: 2400, to: 500, q: 0.7 }); },
    tick() { hiss({ dur: 0.02, peak: 0.2, type: 'highpass', from: 3500 }); tone({ from: 1700, dur: 0.03, peak: 0.07 }); },
    tock() { hiss({ dur: 0.02, peak: 0.26, type: 'highpass', from: 2600 }); tone({ from: 1250, dur: 0.04, peak: 0.1 }); },
    bell() { for (const [f, p] of [[1318, 0.2], [1976, 0.09], [2637, 0.05]]) tone({ from: f, dur: 1.3, peak: p }); },
    whoosh() { hiss({ dur: 0.42, peak: 0.26, from: 350, to: 3200, q: 0.9, attack: 0.08 }); },
    tada() { pluck(N.G4, 0, 0.35); pluck(N.B4, 0, 0.35); for (const n of [N.C4, N.E4, N.G4, N.C5]) pluck(n, 0.16, 0.9, 0.13); },
    flourish() { [N.C4, N.E4, N.G4, N.C5, N.E5].forEach((n, i) => pluck(n, i * 0.075, 0.5)); },
    doors() { [N.G3, N.C4, N.E4, N.G4].forEach((n) => pluck(n, 0, 1.1, 0.11)); [N.D5, N.E5, N.G5].forEach((n, i) => pluck(n, 0.25 + i * 0.11, 0.6, 0.11)); },
    chime() { tone({ from: N.E5, dur: 0.5, peak: 0.16 }); tone({ from: N.C5, at: 0.16, dur: 0.7, peak: 0.16 }); },
    stamp() { tone({ from: 130, to: 48, dur: 0.14, peak: 0.5 }); hiss({ dur: 0.05, peak: 0.25, from: 900, q: 0.6 }); },
    gavel() { for (const at of [0, 0.19]) { tone({ from: 210, to: 90, at, dur: 0.09, peak: 0.5 }); hiss({ at, dur: 0.04, peak: 0.3, from: 1100, q: 1.4 }); } },
    sign() { hiss({ dur: 0.22, peak: 0.1, from: 3200, to: 5200, q: 3 }); },
    applause() {
      for (let i = 0; i < 46; i++) {
        const at = Math.random() * 1.7;
        const swell = Math.sin(Math.min(1, at / 1.7) * Math.PI);
        hiss({ at, dur: 0.03, peak: 0.05 + swell * 0.09, from: 1100 + Math.random() * 1800, q: 1.2, attack: 0.002 });
      }
    },
    fanfare() {
      const brass = (f, at, dur) => { tone({ type: 'sawtooth', from: f, at, dur, peak: 0.12, cutoff: 2600, attack: 0.03 }); tone({ type: 'sawtooth', from: f * 1.005, at, dur, peak: 0.08, cutoff: 2200, attack: 0.03 }); };
      brass(N.G4, 0, 0.16); brass(N.G4, 0.18, 0.16); brass(N.G4, 0.36, 0.16);
      for (const n of [N.C4, N.E4, N.G4, N.C5, N.E5]) brass(n, 0.56, 1.3);
      for (const [i, n] of [N.C5, N.E5, N.G5, N.C6].entries()) pluck(n, 0.62 + i * 0.09, 0.8, 0.09);
    },
    sad() { pluck(N.E4, 0, 0.4); pluck(N.D4, 0.2, 0.7); },
  };

  return {
    get on() { return on; },
    unlock,
    toggle() {
      on = !on;
      try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
      if (on) { unlock(); if (ready()) sounds.pop(); } else if (ctx) ctx.suspend().catch(() => {});
      return on;
    },
    play(name) {
      if (!on) return;
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (!ready()) return;
      try { sounds[name]?.(); } catch { /* audio is never worth a crash */ }
    },
    /** Stop the audio clock while the page is hidden. */
    setHidden(hidden) { if (!ctx) return; if (hidden) ctx.suspend().catch(() => {}); else if (on) ctx.resume().catch(() => {}); },
  };
}

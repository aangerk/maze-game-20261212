// Tiny WebAudio synth: every sound is oscillators and filtered noise generated
// in code — no audio files, no network. Created lazily on the first user gesture
// (browsers require it), mutable with M, and throttled so footsteps stay soft.

let ctx = null;
let muted = false;
let lastStepAt = 0;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

/** Create/resume the AudioContext (call from a keydown or click handler). */
export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext ?? window.webkitAudioContext;
    if (AC) ctx = new AC();
  }
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}

function tone(freq, dur, { type = 'sine', gain = 0.08, delay = 0, glideTo = null } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, glideTo), t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noiseBurst(dur, { gain = 0.1, delay = 0, freq = 800 } = {}) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.floor(ctx.sampleRate * dur);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(filter).connect(g).connect(ctx.destination);
  src.start(t0);
}

/** Play the sound for a world event type (see world.js lastEvent). */
export function playEvent(type) {
  if (!ctx || muted) return;
  const now = performance.now();
  switch (type) {
    case 'step':
      if (now - lastStepAt < 90) return;
      lastStepAt = now;
      tone(180 + Math.random() * 40, 0.05, { type: 'triangle', gain: 0.018 });
      break;
    case 'bump':
      tone(90, 0.06, { type: 'triangle', gain: 0.03 });
      break;
    case 'locked':
      tone(140, 0.1, { type: 'square', gain: 0.035 });
      tone(110, 0.12, { type: 'square', gain: 0.03, delay: 0.09 });
      break;
    case 'gem':
      tone(880, 0.09, { gain: 0.06 });
      tone(1318, 0.14, { gain: 0.055, delay: 0.06 });
      break;
    case 'key':
      tone(659, 0.1, { type: 'triangle', gain: 0.07 });
      tone(988, 0.16, { type: 'triangle', gain: 0.07, delay: 0.08 });
      break;
    case 'door':
      tone(220, 0.32, { type: 'sawtooth', gain: 0.045, glideTo: 130 });
      noiseBurst(0.18, { gain: 0.05, freq: 500 });
      tone(523, 0.12, { gain: 0.05, delay: 0.24 });
      break;
    case 'oil':
      tone(1046, 0.1, { gain: 0.05 });
      tone(1568, 0.18, { gain: 0.05, delay: 0.07 });
      break;
    case 'heart':
      tone(523, 0.14, { type: 'triangle', gain: 0.07 });
      tone(784, 0.2, { type: 'triangle', gain: 0.07, delay: 0.1 });
      break;
    case 'trap':
      noiseBurst(0.12, { gain: 0.12, freq: 1400 });
      tone(160, 0.2, { type: 'square', gain: 0.08, glideTo: 70 });
      break;
    case 'caught':
      tone(740, 0.16, { type: 'sawtooth', gain: 0.07, glideTo: 300 });
      tone(300, 0.24, { type: 'sawtooth', gain: 0.06, delay: 0.12, glideTo: 140 });
      break;
    case 'echo':
      tone(1244, 0.5, { gain: 0.07 });
      tone(1864, 0.7, { gain: 0.035, delay: 0.08 });
      break;
    case 'exit':
      [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, { type: 'triangle', gain: 0.07, delay: i * 0.09 }));
      break;
    case 'win':
      [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => tone(f, 0.26, { type: 'triangle', gain: 0.075, delay: i * 0.11 }));
      break;
    case 'lose':
    case 'time':
      [392, 330, 262, 196].forEach((f, i) => tone(f, 0.3, { type: 'triangle', gain: 0.07, delay: i * 0.14 }));
      break;
    case 'ui':
      tone(660, 0.06, { type: 'triangle', gain: 0.05 });
      break;
    default:
      break;
  }
}

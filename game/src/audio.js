// Procedural WebAudio: stone rumble, granite clack, brush swish, crowd cheer,
// and a gentle music-box loop. No audio files, no network.
let ctx = null, master = null, rumbleGain = null, musicTimer = 0, muted = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    // Looping filtered noise = stone rumble, gain driven by stone speed.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; d[i] = last * 3.2; }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 320;
    rumbleGain = ctx.createGain(); rumbleGain.gain.value = 0;
    src.connect(filt).connect(rumbleGain).connect(master);
    src.start();
  } catch (e) { ctx = null; }
}

export function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.5; }
export function isMuted() { return muted; }

export function setRumble(level) {
  if (!ctx || !rumbleGain) return;
  rumbleGain.gain.setTargetAtTime(Math.min(0.5, level), ctx.currentTime, 0.08);
}

function tone(freq, dur, type, vol, slideTo) {
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
  g.gain.setValueAtTime(vol, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
  o.connect(g).connect(master); o.start(); o.stop(ctx.currentTime + dur + 0.02);
}

function noiseBurst(dur, freq, vol, q) {
  if (!ctx) return;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q || 1;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(master); src.start();
}

export function clack(strength) {
  const s = Math.min(1, strength / 3);
  noiseBurst(0.09, 2400, 0.25 + 0.55 * s, 6);
  tone(620 + 300 * s, 0.12, 'sine', 0.12 + 0.2 * s, 420);
}
export function release() { noiseBurst(0.25, 900, 0.18, 0.8); }
export function swish() { noiseBurst(0.16, 3200, 0.10, 0.7); }
export function uiClick() { tone(880, 0.07, 'triangle', 0.15, 660); }
export function chargeTick(p) { tone(440 + p * 520, 0.05, 'square', 0.05); }
export function scoreChime(points) {
  [523, 659, 784, 1047].slice(0, 2 + points).forEach((f, i) =>
    setTimeout(() => tone(f, 0.5, 'sine', 0.22), i * 130));
}
export function cheer(big) {
  noiseBurst(big ? 1.6 : 0.8, 1100, big ? 0.30 : 0.16, 0.4);
  noiseBurst(big ? 1.2 : 0.6, 1700, 0.12, 0.4);
}
export function sadTrombone() { tone(233, 0.5, 'sawtooth', 0.10, 220); setTimeout(() => tone(220, 0.8, 'sawtooth', 0.10, 196), 420); }

// Music-box pentatonic loop, very quiet, driven from the game loop.
const SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
let noteIdx = 0;
export function musicTick(dt, playing) {
  if (!ctx || !playing) return;
  musicTimer -= dt;
  if (musicTimer <= 0) {
    musicTimer = 0.62;
    const seq = [0, 2, 4, 3, 5, 4, 2, 1, 0, 2, 3, 2, 4, 3, 2, 1];
    tone(SCALE[seq[noteIdx % seq.length]], 0.9, 'sine', 0.045);
    if (noteIdx % 8 === 0) tone(261.63, 2.2, 'sine', 0.035);
    noteIdx++;
  }
}

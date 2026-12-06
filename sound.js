// Soft cardboard thud for a record landing on the shelf.
let ctx;
export function unlockAudio() {
  ctx ||= new AudioContext();
  if (ctx.state === "suspended") ctx.resume();
}

export function thud(strength = 1) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const out = ctx.createGain();
  out.gain.value = 0.22 * strength;
  out.connect(ctx.destination);

  // Body: a short falling low tone.
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.frequency.setValueAtTime(140 + Math.random() * 40, t);
  osc.frequency.exponentialRampToValueAtTime(55, t + 0.12);
  g.gain.setValueAtTime(1, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + 0.18);

  // Slap: a tiny burst of filtered noise.
  const len = 0.05;
  const buf = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const noise = ctx.createBufferSource();
  noise.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = 1800;
  const ng = ctx.createGain();
  ng.gain.value = 0.6;
  noise.connect(f).connect(ng).connect(out);
  noise.start(t);
}

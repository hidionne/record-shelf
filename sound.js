// Every sound on the page goes through one bus, so a recording can listen to all of it.
let ctx, bus;
export function unlockAudio() {
  if (!ctx) {
    ctx = new AudioContext();
    bus = ctx.createGain();
    bus.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

// Send a song player through the bus. Once sent, it stays sent.
const routed = new WeakSet();
export function route(el) {
  unlockAudio();
  if (routed.has(el)) return;
  routed.add(el);
  ctx.createMediaElementSource(el).connect(bus);
}

// A copy of everything on the bus, as a stream a recorder can use.
export function tap() {
  unlockAudio();
  const d = ctx.createMediaStreamDestination();
  bus.connect(d);
  return d;
}
export function untap(d) { try { bus.disconnect(d); } catch {} }

// Soft cardboard thud for a record landing on the shelf.

export function thud(strength = 1) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const out = ctx.createGain();
  out.gain.value = 0.22 * strength;
  out.connect(bus);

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

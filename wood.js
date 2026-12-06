// Paints an oak plank texture: long warped grain lines, fine fibres and
// the odd darker streak. Tiles seamlessly left to right.
function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function valueNoise(seed) {
  const r = rng(seed);
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) { perm[i] = i; vals[i] = r(); }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
  const fade = (t) => t * t * (3 - 2 * t);
  const at = (x, y) => vals[perm[(perm[x & 255] + y) & 255]];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const u = fade(x - xi), v = fade(y - yi);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

function fbm(noise, x, y, octaves = 4) {
  let sum = 0, amp = 0.5, f = 1;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x * f, y * f) * amp;
    f *= 2;
    amp *= 0.5;
  }
  return sum / (1 - 0.5 ** octaves);
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

export function woodTexture({ width = 2400, height = 160, lines = 9, dark = "#6e4526", light = "#c8935a", seed = 7 } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(width, height);
  const n1 = valueNoise(seed), n2 = valueNoise(seed + 1), n3 = valueNoise(seed + 2);
  const D = hex(dark), L = hex(light);
  const r = rng(seed + 3);

  // Seamless in x: blend each sample with the one a full tile away.
  const wrap = (fn, x, y) => ((width - x) * fn(x, y) + x * fn(x - width, y)) / width;
  const warp = (x, y) => fbm(n1, x / 520, y / 60);
  const fibre = (x, y) => fbm(n2, x / 90, y / 2.2, 3);
  const streak = (x, y) => fbm(n3, x / 900, y / 30, 2);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const w = wrap(warp, x, y);
      const grain = Math.sin(((y / height) * lines + w * 3.4) * Math.PI * 2);
      const sharp = Math.pow(Math.abs(grain), 0.35) * Math.sign(grain);
      let t = 0.58 + 0.17 * sharp + 0.22 * (wrap(fibre, x, y) - 0.5);
      t -= Math.max(0, wrap(streak, x, y) - 0.62) * 0.9;
      t += (r() - 0.5) * 0.05;
      t = Math.min(1, Math.max(0, t));
      const i = (y * width + x) * 4;
      img.data[i] = D[0] + (L[0] - D[0]) * t;
      img.data[i + 1] = D[1] + (L[1] - D[1]) * t;
      img.data[i + 2] = D[2] + (L[2] - D[2]) * t;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/jpeg", 0.9);
}

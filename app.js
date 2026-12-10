import { startHands, HAND_LINKS } from "./hands.js";
import { unlockAudio, thud, route } from "./sound.js";
import { canRecord, recording, elapsed, startRecording, stopRecording, micPermission, openMic } from "./record.js";
import { woodTexture } from "./wood.js";

// Adding ?picks to the address opens the picks version: its settings in config.js
// replace the usual ones.
const PICKS = new URLSearchParams(location.search).has("picks");
const C = PICKS ? { ...window.SHELF_CONFIG, ...window.SHELF_CONFIG.picks } : window.SHELF_CONFIG;
const DATA = window.SHELF_DATA;
const $ = (s) => document.querySelector(s);
const scene = $("#scene");
const cam = $("#cam");
const ink = $("#ink");
const caption = $("#caption");
const discEl = $("#disc");
const armSvg = $("#arm");

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOut = (t) => 1 - (1 - t) ** 3;
const smoothstep = (a, b, t) => { const x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const approach = (v, target, rate, dt) => v + (target - v) * Math.min(1, rate * dt);

/* ---------- Sizes (recomputed on resize) ---------- */
let W, H, P, S, kShelf, restY, liftZone, dpr = 1;
let D, cx, cy, spot, pivot, L, stylus, restAngle;
function measure() {
  W = innerWidth;
  H = innerHeight;
  P = Math.round(H * 0.46);       // native size of a sleeve element
  S = H * 0.235;                  // sleeve size on the shelf
  kShelf = S / P;
  restY = H * 0.885;              // shelf surface
  liftZone = H * 0.62;            // let go above this line to play

  // The turntable: the record in the middle, the sleeve propped on the left.
  D = Math.min(H * 0.6, W * 0.4);
  cx = W * 0.455;
  cy = H * 0.045 + D / 2;
  const spotSize = Math.min(H * 0.42, W * 0.2);
  spot = { x: W * 0.125, y: cy + H * 0.02, s: spotSize / P, size: spotSize };
  pivot = { x: cx + D * 0.64, y: cy - D * 0.4 };
  L = D * 0.86;
  restAngle = -5;

  const root = document.documentElement.style;
  root.setProperty("--P", `${P}px`);
  root.setProperty("--D", `${D}px`);
  root.setProperty("--shelfY", `${restY}px`);
  root.setProperty("--capX", `${spot.x}px`);
  root.setProperty("--capY", `${spot.y + spotSize / 2 + H * 0.03}px`);
  dpr = Math.min(2, devicePixelRatio || 1);
  ink.width = W * dpr;
  ink.height = H * dpr;
  buildArm();
}

/* ---------- Wood ---------- */
function paintShelf() {
  $("#shelf-front").style.backgroundImage = `url(${woodTexture({ width: 2400, height: 150, lines: 5, dark: "#5e3a1e", light: "#b57f4b", seed: 11 })})`;
  $("#shelf-top").style.backgroundImage = `url(${woodTexture({ width: 2400, height: 120, lines: 3, dark: "#7d5430", light: "#d3a46f", seed: 23 })})`;
}

/* ---------- Records ---------- */
function makeRecord(album) {
  const el = document.createElement("div");
  el.className = "rec";
  el.innerHTML = '<div class="edge l"></div><div class="edge r"></div><div class="sleeve"></div>';
  const art = `url("${album.art}")`;
  el.querySelector(".sleeve").style.backgroundImage = art;
  for (const e of el.querySelectorAll(".edge")) e.style.backgroundImage = art;
  el.setAttribute("aria-label", `${album.album} by ${album.artist}`);
  scene.append(el);
  return { ...album, el, state: "hidden", x: 0, y: 0, z: 0, ry: 0, rz: 0, s: 0.5, spread: 0, lift: 0, bounce: 0 };
}

// Shuffle, then put the featured songs in the middle of the shelf, a few records
// apart, in the order config.js lists them, so they're easy to find and pick up.
// Song names match without brackets or punctuation: "Dreams" finds "Dreams (Remastered 2026)".
const songKey = (s) => String(s).toLowerCase().replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^a-z0-9]+/g, "");
function shelfOrder(list) {
  const wanted = (C.featured || []).map(songKey);
  const found = wanted.map((w) => list.find((r) => songKey(r.song) === w)).filter(Boolean);
  const rest = spreadShuffle(list.filter((r) => !found.includes(r)));
  const featured = found.map((r) => ({ ...r, featured: true }));
  const gap = Math.max(1, C.featuredGap ?? 3);
  const total = rest.length + featured.length;
  const first = Math.round((total - 1) / 2 - ((featured.length - 1) * gap) / 2);
  featured.forEach((r, n) => rest.splice(Math.max(0, first + n * gap), 0, r));
  return rest;
}

function spreadShuffle(list, minGap = 5) {
  let best = list, bestScore = -1;
  for (let attempt = 0; attempt < 400; attempt++) {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    let score = Infinity;
    const seen = new Map();
    a.forEach((r, i) => {
      if (seen.has(r.artist)) {
        const d = i - seen.get(r.artist);
        score = Math.min(score, d, a.length - d);
      }
      seen.set(r.artist, i);
    });
    if (score > bestScore) { best = a; bestScore = score; }
    if (score >= minGap) break;
  }
  return best;
}

let records = [];
let shelf = [];
let held = null;
let hover = -1;
let keyHover = -1;
let timers = [];
let sounds = C.landingSounds;
let showName = C.showSongName;
const later = (fn, ms) => timers.push(setTimeout(fn, ms));

// The shelf stands still: records are spread evenly from one side of the screen to the other.
const slotGap = () => (W * 0.9 - S * 0.5) / Math.max(1, shelf.length - 1);
const baseX = (i) => W * 0.05 + S * 0.25 + i * slotGap();
const nearestSlot = (x) => {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < shelf.length; i++) {
    const d = Math.abs(baseX(i) - x);
    if (d < bestD) { best = i; bestD = d; }
  }
  return best;
};

function dropAll(delay) {
  const now = performance.now();
  const visible = [];
  shelf.forEach((r, i) => {
    const x = baseX(i);
    if (x > -S && x < W + S) visible.push(r);
    else {
      // Off-screen records are already in place, so scrolling never finds a gap.
      r.state = "shelf";
      r.x = x;
      r.y = restY - S / 2;
      r.ry = C.shelfAngle;
      r.s = kShelf;
      r.el.classList.add("shown");
    }
  });
  // Stagger the fall so the whole shelf has landed about two seconds after the snap.
  const step = Math.min(80, 1400 / Math.max(1, visible.length));
  visible.sort(() => Math.random() - 0.5).forEach((r, n) => {
    r.state = "drop";
    r.drop = {
      t0: now + delay + n * step + rand(0, 40),
      dur: rand(800, 1050),
      sx: rand(0.05, 0.95) * W,
      sy: -P * rand(0.5, 1) - rand(0, H * 0.3),
      rz0: rand(-55, 55),
      ry0: rand(-35, 35),
      s0: kShelf * rand(1.4, 2.1),
    };
  });
}

function putBack(r) {
  r.state = "shelf";
  const i = clamp(r.home ?? shelf.length, 0, shelf.length);
  shelf.splice(i, 0, r);
}

function reset() {
  timers.forEach(clearTimeout);
  timers = [];
  scene.innerHTML = "";
  stopAudio();
  deck.active = null;
  deck.onRecord = false;
  deck.cueUp = true;
  deck.motor = false;
  for (const d of discs) { d.rec = null; d.out = false; d.op = 0; }
  caption.classList.remove("on");
  // Every record falls together when you snap, I've Seen It included.
  const list = [...DATA.albums, ...(DATA.final ? [DATA.final] : []), ...(PICKS ? DATA.picksOnly || [] : [])];
  records = shelfOrder(list).map(makeRecord);
  shelf = records.slice();
  held = null;
  hover = keyHover = -1;
  // With the camera on, the records wait for you to snap your fingers.
  waitingForSnap = C.dropOnSnap !== false && !!cam.srcObject && handsOk;
  if (!waitingForSnap) dropAll(C.dropDelay * 1000);
  syncControls();
}

/* ---------- The turntable ---------- */
// One audio player per record, made as soon as you point at or pick up a record,
// so the song is already loaded when you let go.
const players = new Map();
function player(r) {
  if (!r?.preview) return null;
  let a = players.get(r.preview);
  if (!a) {
    a = new Audio();
    a.preload = "auto";
    a.preservesPitch = false;
    a.webkitPreservesPitch = false;
    a.crossOrigin = "anonymous"; // lets a recording hear it
    a.src = r.preview;
    if (recording()) route(a);
    const toHook = () => { a.currentTime = r.start || 0; };
    a.addEventListener("loadedmetadata", toHook, { once: true });
    // At the end of the 30-second clip, go back to the catchy part.
    a.addEventListener("ended", () => { toHook(); if (deck.audio === a) a.play().catch(() => {}); });
    players.set(r.preview, a);
  }
  return a;
}

const deck = {
  active: null,       // the vinyl that's playing
  audio: null,
  motor: false,
  rpm: 33,
  pitch: 0,           // percent, -8..8
  volume: 0.85,
  cueUp: true,        // needle lifted
  onRecord: false,    // arm swung over the record
  groove: 0.465,      // needle radius as a share of the record's width
  arm: -5, lowered: 0,
  speed: 0,
};

// Two vinyls, so one can slide back into its sleeve while the next one comes out.
const discs = [discEl, discEl.cloneNode(true)].map((el) => {
  el.removeAttribute("id");
  for (const e of el.querySelectorAll("[id]")) e.removeAttribute("id");
  if (!el.isConnected) discEl.after(el);
  return { el, spin: el.querySelector(".spin"), label: el.querySelector(".label"), rec: null, out: false, x: 0, y: 0, s: 0.3, op: 0, angle: 0 };
});

const targetSpeed = () => (deck.rpm === 45 ? 1.35 : 1) * (1 + deck.pitch / 100);

function stopAudio() {
  if (!deck.audio) return;
  deck.audio.pause();
  const r = deck.active?.rec;
  if (r && deck.audio.readyState >= 1) deck.audio.currentTime = r.start || 0;
  deck.audio = null;
}

function startPlay(r) {
  const old = deck.active;
  if (old && old.rec !== r) {
    old.out = false; // its vinyl slides home with the sleeve and fades
    if (old.rec.state === "playing") putBack(old.rec);
  }
  stopAudio();
  const d = discs.find((x) => x !== old && !x.rec) || discs.find((x) => x !== old);
  d.rec = r;
  d.out = true;
  d.label.style.backgroundImage = `url("${r.art}")`;
  d.x = r.x; d.y = r.y; d.s = (P * r.s * 0.94) / D; d.op = 1;
  deck.active = d;
  r.state = "playing";

  // Everything starts at once: motor at speed, needle down, song from its catchy part.
  deck.motor = true;
  deck.cueUp = false;
  deck.onRecord = true;
  deck.groove = 0.465;
  deck.speed = targetSpeed();
  deck.audio = player(r);
  if (deck.audio && deck.audio.readyState >= 1) deck.audio.currentTime = r.start || 0;
  syncControls();

  caption.replaceChildren();
  const b = document.createElement("b");
  b.textContent = r.song;
  const s = document.createElement("span");
  s.textContent = r.artist;
  caption.append(b, s);
  caption.classList.toggle("on", showName);

}

// Taking the record off: sound stops at once, arm swings home, vinyl tucks back in.
function stopPlay() {
  if (!deck.active) return;
  deck.active.out = false;
  deck.active = null;
  stopAudio();
  deck.cueUp = true;
  deck.onRecord = false;
  deck.motor = false;
  caption.classList.remove("on");
  syncControls();
}

const place = (r) => startPlay(r);

/* ---------- Tonearm ---------- */
const NS = "http://www.w3.org/2000/svg";
function svg(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  parent?.append(e);
  return e;
}
let armBody, armShadow;
function armShape(g, u, shadow) {
  const metal = shadow ? "#000" : "url(#metal)";
  const dark = shadow ? "#000" : "url(#dark)";
  // Counterweight and rear stub
  svg("rect", { x: -0.013 * u, y: -0.1 * u, width: 0.026 * u, height: 0.1 * u, fill: metal }, g);
  svg("rect", { x: -0.048 * u, y: -0.215 * u, width: 0.096 * u, height: 0.115 * u, rx: 0.014 * u, fill: dark }, g);
  if (!shadow) for (let i = 1; i < 5; i++)
    svg("line", { x1: -0.048 * u, x2: 0.048 * u, y1: (-0.215 + i * 0.023) * u, y2: (-0.215 + i * 0.023) * u, stroke: "rgb(255 255 255 / .12)", "stroke-width": 1 }, g);
  // Tube
  svg("rect", { x: -0.0115 * u, y: -0.01 * u, width: 0.023 * u, height: L - 0.12 * u, rx: 0.0115 * u, fill: metal }, g);
  // Headshell, angled toward the record
  const hs = svg("g", { transform: `translate(0 ${L - 0.13 * u}) rotate(22)` }, g);
  svg("path", { d: `M ${-0.016 * u} 0 L ${0.016 * u} 0 L ${0.032 * u} ${0.115 * u} L ${-0.03 * u} ${0.12 * u} Z`, fill: shadow ? "#000" : "url(#shell)" }, hs);
  svg("path", { d: `M ${0.03 * u} ${0.03 * u} q ${0.03 * u} ${-0.004 * u} ${0.048 * u} ${-0.03 * u}`, stroke: metal, "stroke-width": 0.009 * u, fill: "none", "stroke-linecap": "round" }, hs);
  if (!shadow) {
    svg("rect", { x: -0.019 * u, y: 0.055 * u, width: 0.038 * u, height: 0.06 * u, rx: 0.004 * u, fill: "#111" }, hs);
    svg("rect", { x: -0.019 * u, y: 0.078 * u, width: 0.038 * u, height: 0.008 * u, fill: "#c9a24a" }, hs);
  }
  // Pivot housing
  svg("circle", { r: 0.06 * u, fill: dark }, g);
  if (!shadow) {
    svg("circle", { r: 0.04 * u, fill: "url(#metalR)" }, g);
    svg("circle", { r: 0.012 * u, fill: "#222" }, g);
  }
}
function buildArm() {
  armSvg.innerHTML = "";
  armSvg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const u = D;
  const defs = svg("defs", {}, armSvg);
  const lin = (id, stops, x2 = 1, y2 = 0) => {
    const g = svg("linearGradient", { id, x1: 0, y1: 0, x2, y2 }, defs);
    stops.forEach(([o, c]) => svg("stop", { offset: o, "stop-color": c }, g));
  };
  lin("metal", [[0, "#8d8d8a"], [0.35, "#f6f6f4"], [0.55, "#c9c9c5"], [1, "#6e6e6b"]]);
  lin("dark", [[0, "#1b1b1b"], [0.4, "#4a4a4a"], [1, "#101010"]]);
  lin("shell", [[0, "#2a2a2a"], [0.5, "#555"], [1, "#1a1a1a"]]);
  const rg = svg("radialGradient", { id: "metalR", cx: 0.35, cy: 0.35 }, defs);
  [[0, "#fff"], [0.5, "#cfcfcb"], [1, "#7c7c79"]].forEach(([o, c]) => svg("stop", { offset: o, "stop-color": c }, rg));
  const f = svg("filter", { id: "soft", x: -0.5, y: -0.5, width: 2, height: 2 }, defs);
  svg("feGaussianBlur", { stdDeviation: u * 0.01 }, f);

  // Arm rest post
  const rest = svg("g", { transform: `translate(${pivot.x} ${pivot.y}) rotate(${restAngle}) translate(0 ${L * 0.62})` }, armSvg);
  svg("rect", { x: 0.004 * u, y: -0.012 * u, width: 0.05 * u, height: 0.03 * u, rx: 0.008 * u, fill: "url(#dark)" }, rest);

  armShadow = svg("g", { filter: "url(#soft)", opacity: 0.45 }, armSvg);
  armShape(armShadow, u, true);
  armBody = svg("g", {}, armSvg);
  armShape(armBody, u, false);

  // Where the needle tip sits, in arm coordinates.
  const a = (22 * Math.PI) / 180;
  stylus = { x: -Math.sin(a) * 0.125 * u, y: L - 0.13 * u + Math.cos(a) * 0.125 * u };
}
function stylusAt(deg) {
  const a = (deg * Math.PI) / 180;
  return {
    x: pivot.x + stylus.x * Math.cos(a) - stylus.y * Math.sin(a),
    y: pivot.y + stylus.x * Math.sin(a) + stylus.y * Math.cos(a),
  };
}
function angleForRadius(r) {
  for (let a = 0; a < 90; a += 0.2) {
    const p = stylusAt(a);
    if (Math.hypot(p.x - cx, p.y - cy) <= r) return a;
  }
  return 30;
}

/* ---------- Controls ---------- */
const ctl = {
  start: $("#startstop"), rpm33: $("#rpm33"), rpm45: $("#rpm45"),
  cue: $("#cue"), volume: $("#volume"), pitch: $("#pitch"),
};
function syncControls() {
  ctl.start.classList.toggle("on", deck.motor);
  ctl.start.setAttribute("aria-pressed", deck.motor);
  ctl.rpm33.classList.toggle("on", deck.rpm === 33);
  ctl.rpm45.classList.toggle("on", deck.rpm === 45);
  ctl.rpm33.setAttribute("aria-pressed", deck.rpm === 33);
  ctl.rpm45.setAttribute("aria-pressed", deck.rpm === 45);
  ctl.cue.classList.toggle("up", deck.cueUp);
  ctl.cue.setAttribute("aria-pressed", deck.cueUp);
  ctl.volume.style.transform = `rotate(${-135 + 270 * deck.volume}deg)`;
  ctl.volume.setAttribute("aria-valuenow", Math.round(deck.volume * 100));
  $("#fader").style.top = `${50 - (deck.pitch / 8) * 45}%`;
  ctl.pitch.setAttribute("aria-valuenow", deck.pitch.toFixed(1));
  $("#pitch-val").textContent = `${deck.pitch > 0 ? "+" : ""}${deck.pitch.toFixed(1)}%`;
}
function press(name) {
  if (name === "start") deck.motor = !deck.motor;
  if (name === "rpm33") deck.rpm = 33;
  if (name === "rpm45") deck.rpm = 45;
  if (name === "cue") deck.cueUp = !deck.cueUp;
  syncControls();
}
let activeCtl = null;
function dragCtl() {
  if (!activeCtl) return;
  if (activeCtl.name === "pitch") {
    // Moves with your hand from wherever you grabbed it, so it never jumps.
    const r = ctl.pitch.getBoundingClientRect();
    let v = activeCtl.p0 + ((activeCtl.y0 - pointer.y) / (r.height * 0.9)) * 16;
    v = clamp(v, -8, 8);
    deck.pitch = Math.abs(v) < 0.35 ? 0 : Math.round(v * 10) / 10;
  } else if (activeCtl.name === "volume") {
    deck.volume = clamp(activeCtl.v0 + (activeCtl.y0 - pointer.y) / (H * 0.18), 0, 1);
  }
  syncControls();
}

// The control under a point, with a generous margin so a fingertip doesn't
// have to land exactly on a small button.
function ctlAt(x, y) {
  if ($("#controls").classList.contains("hidden")) return null;
  const pad = H * 0.03;
  let best = null, bestD = Infinity;
  for (const el of Object.values(ctl)) {
    const r = el.getBoundingClientRect();
    if (x < r.left - pad || x > r.right + pad || y < r.top - pad || y > r.bottom + pad) continue;
    const d = Math.hypot(x - (r.left + r.right) / 2, y - (r.top + r.bottom) / 2);
    if (d < bestD) { best = el; bestD = d; }
  }
  return best;
}
let hotCtl = null; // the control your finger is on, kept steady while the pinch closes

/* ---------- Pointer: your hand, or the mouse as a backup ---------- */
const pointer = { x: -1, y: -1, down: false, vx: 0, active: false };
let hand = null;
let handSeenAt = -1e9;
let handsOk = true;
let waitingForSnap = false;

// The snap that starts it all: records fall, with a ring where your fingers met.
function snapDrop(x, y) {
  if (!waitingForSnap) return;
  waitingForSnap = false;
  if (x != null) bursts.push({ x, y, t: performance.now() });
  dropAll(120);
}
const mouse = { x: -1, y: -1, down: false };
const bursts = [];

function mapPoint(p) {
  const vw = cam.videoWidth || W, vh = cam.videoHeight || H;
  const s = Math.max(W / vw, H / vh);
  return { x: p.x * vw * s + (W - vw * s) / 2, y: p.y * vh * s + (H - vh * s) / 2 };
}

function updatePointer(now, dt) {
  const usingHand = now - handSeenAt < 650;
  document.body.classList.toggle("hand", usingHand);
  let x = pointer.x, y = pointer.y, down = pointer.down, active = pointer.active;
  if (usingHand && hand) {
    const a = mapPoint(hand.points[4]), b = mapPoint(hand.points[8]);
    x = hand.pinched ? (a.x + b.x) / 2 : b.x;
    y = hand.pinched ? (a.y + b.y) / 2 : b.y;
    down = hand.pinched;
    active = true;
  } else if (!usingHand) {
    ({ x, y, down } = mouse);
    if (mouse.pressed) { down = true; x = mouse.px; y = mouse.py; mouse.pressed = false; } // a quick click still counts
    active = x >= 0;
    if (!active) down = false;
  } // hand briefly lost: hold everything as it was

  const vx = pointer.active && active ? (x - pointer.x) / Math.max(dt, 0.001) : 0;
  pointer.vx += (vx - pointer.vx) * 0.4;
  pointer.x = x;
  pointer.y = y;
  pointer.active = active;
  const was = pointer.down;
  pointer.down = active && down;
  if (pointer.down && !was) grab();
  if (!pointer.down && was) release();

  // Light up whatever control your hand is over. While the pinch is closing
  // (or held) the target stays put, so the fingers coming together can't slide off it.
  const closing = usingHand && hand && (hand.charge ?? 0) > 0;
  if (!pointer.down && !closing) {
    const fx = usingHand && hand ? mapPoint(hand.points[8]) : { x, y };
    hotCtl = active ? ctlAt(fx.x, fx.y) : null;
  }
  for (const el of Object.values(ctl)) el.classList.toggle("hot", el === hotCtl && usingHand);
}

function grab() {
  if (held) return;
  const el = hotCtl || ctlAt(pointer.x, pointer.y);
  if (el) {
    const name = el.dataset.ctl;
    el.classList.add("pressed");
    activeCtl = { name, el, y0: pointer.y, v0: deck.volume, p0: deck.pitch };
    if (name !== "pitch" && name !== "volume") press(name);
    dragCtl();
    return;
  }
  // Take the playing record back: pinch its sleeve or the vinyl.
  const r = deck.active?.rec;
  if (r && r.state === "playing") {
    const onSleeve = Math.abs(pointer.x - r.x) < spot.size / 2 && Math.abs(pointer.y - r.y) < spot.size / 2;
    const onDisc = Math.hypot(pointer.x - cx, pointer.y - cy) < D / 2;
    if (onSleeve || onDisc) {
      // Taking it off sends it straight back to its place on the shelf.
      stopPlay();
      putBack(r);
      bursts.push({ x: pointer.x, y: pointer.y, t: performance.now() });
      return;
    }
  }
  // Only a record that has turned all the way to face you can be picked up.
  // Pinch while it's still turning and the grab waits a moment for it.
  if (pointer.y > liftZone - S * 0.4 && hover >= 0) {
    if (canPick(hover)) pickUp(hover);
    else pendingGrab = { i: hover, rec: shelf[hover], t: performance.now(), x0: pointer.x };
  }
}

let pendingGrab = null;
function pickUp(i) {
  pendingGrab = null;
  held = shelf.splice(i, 1)[0];
  held.home = i;
  held.state = "held";
  player(held); // start loading its song now
  hover = -1;
}
function checkPendingGrab(now) {
  const g = pendingGrab;
  if (!g) return;
  // If your finger settles onto the next record over while pinching, follow it;
  // if it has moved on further (still sweeping), forget the grab.
  if (pointer.down && !held && hover >= 0 && hover !== g.i && Math.abs(pointer.x - g.x0) < slotGap() * 1.5) {
    g.i = hover;
    g.rec = shelf[hover];
  }
  if (!pointer.down || held || hover !== g.i || shelf[g.i] !== g.rec || now - g.t > 700) {
    pendingGrab = null;
    return;
  }
  if (canPick(g.i)) pickUp(g.i);
}

// A shelf record counts as turned once it's most of the way round to face you.
function isTurned(r) {
  if (!r || r.state !== "shelf") return false;
  const persp = (Math.atan((r.x - W / 2) / 2600) * 180) / Math.PI;
  return r.ry - (18 - persp) < 6;
}

// Pick-up needs the record fully turned AND your finger stopped on it, so a
// record that's only open because your finger just swept past can't be grabbed.
let hoverSince = 0, lastHover = -1;
// In a version with onlyFeatured, only the featured songs can be picked up.
const pickable = (r) => !!r && (!C.onlyFeatured || r.featured);
function canPick(i) {
  return i === hover && pickable(shelf[i]) && isTurned(shelf[i]) && performance.now() - hoverSince >= (C.pickDelay ?? 150);
}

function release() {
  pendingGrab = null;
  if (activeCtl) {
    activeCtl.el.classList.remove("pressed");
    activeCtl = null;
    return;
  }
  if (!held) return;
  const r = held;
  held = null;
  bursts.push({ x: pointer.x, y: pointer.y, t: performance.now() });
  if (pointer.y < liftZone) place(r);
  else putBack(r);
}

const hoverWait = { i: -1, t: 0 };
let sweepX = null;

/* ---------- Every frame ---------- */
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  updatePointer(now, dt);
  dragCtl();

  const overShelf = pointer.active && pointer.y > liftZone && !held && !activeCtl;

  // Sweeping: every record your finger passes turns to face you for a moment,
  // even on a fast swipe that skips past several records in one frame.
  if (overShelf && sweepX !== null) {
    const lo = Math.min(sweepX, pointer.x) - slotGap() * 0.5;
    const hi = Math.max(sweepX, pointer.x) + slotGap() * 0.5;
    shelf.forEach((r, i) => {
      const bx = baseX(i);
      if (r.state === "shelf" && bx >= lo && bx <= hi) r.touchT = now;
    });
  }
  sweepX = overShelf ? pointer.x : null;

  // Which record is being pointed at.
  if (overShelf) {
    let best = -1, bestD = Infinity;
    shelf.forEach((r, i) => {
      if (r.state !== "shelf") return;
      const d = Math.abs(r.x - pointer.x);
      if (d < bestD) { best = i; bestD = d; }
    });
    let want = hover;
    if (best !== hover) {
      const cur = shelf[hover];
      const curD = cur ? Math.abs(cur.x - pointer.x) : Infinity;
      if (bestD < curD - Math.max(slotGap() * 0.6, 8)) want = best;
    }
    if (bestD > S) want = -1;
    // Records turn as your finger sweeps across them (turnDelay in config.js
    // can make them wait for your finger to rest).
    if (want !== hover) {
      if (want !== hoverWait.i) { hoverWait.i = want; hoverWait.t = now; }
      if (now - hoverWait.t >= (want < 0 ? 150 : C.turnDelay ?? 0)) hover = want;
    } else {
      hoverWait.i = hover;
    }
  } else if (!held) {
    hover = keyHover >= 0 && keyHover < shelf.length ? keyHover : -1;
  }
  if (hover !== lastHover) { lastHover = hover; hoverSince = now; }
  if (hover >= 0) player(shelf[hover]); // load the song you're pointing at
  checkPendingGrab(now);

  // Shelf records.
  const hx = hover >= 0 ? baseX(hover) : null;
  shelf.forEach((r, i) => {
    const isHover = i === hover;
    const bx = baseX(i);
    const spreadT = hx === null || isHover ? 0 : bx > hx ? S * 0.4 : -S * 0.3;
    r.spread += (spreadT - r.spread) * 0.2;
    const tx = bx + r.spread;
    const ty = restY - S / 2;
    // Cancel perspective so the lean looks the same along the whole shelf.
    const persp = (Math.atan((r.x - W / 2) / 2600) * 180) / Math.PI;
    // Turned by the sweep: open for a moment after your finger passes.
    const swept = now - (r.touchT || 0) < (C.sweepHold ?? 220);
    const facing = isHover || swept;
    const tAngle = (facing ? 18 : C.shelfAngle) - persp;

    if (r.state === "drop") {
      const d = r.drop;
      const k = (now - d.t0) / d.dur;
      if (k < 0) { r.el.classList.remove("shown"); return; }
      r.el.classList.add("shown");
      const e = Math.min(1, k);
      r.x = d.sx + (tx - d.sx) * easeOut(e);
      r.y = d.sy + (ty - d.sy) * e * e;
      r.rz = d.rz0 * (1 - easeOut(e));
      r.ry = d.ry0 + (C.shelfAngle - persp - d.ry0) * smoothstep(0.5, 1, e);
      r.s = d.s0 + (kShelf - d.s0) * easeOut(e);
      r.z = 0;
      if (k >= 1) {
        r.state = "shelf";
        r.bounce = S * 0.09;
        if (sounds) thud(rand(0.6, 1));
      }
    } else if (r.state === "shelf") {
      r.el.classList.add("shown");
      r.lift += ((isHover ? S * 0.16 : swept ? S * 0.06 : 0) - r.lift) * 0.25;
      r.bounce *= 0.78;
      r.x += (tx - r.x) * 0.2;
      r.y += (ty - r.lift - r.bounce - r.y) * 0.2;
      r.ry += (tAngle - r.ry) * (facing ? 0.32 : 0.18); // turns quickly, settles back gently
      r.rz += (0 - r.rz) * 0.2;
      r.s += (kShelf - r.s) * 0.16;
      r.z += ((isHover ? 30 : 0) - r.z) * 0.2;
    }
  });

  if (held) {
    const r = held;
    r.x += (pointer.x - r.x) * 0.4;
    r.y += (pointer.y - r.y) * 0.4;
    r.ry += (0 - r.ry) * 0.2;
    r.rz += (clamp(pointer.vx * 0.006, -16, 16) - r.rz) * 0.2;
    r.s += ((pointer.y < liftZone ? 0.62 : kShelf * 1.2) - r.s) * 0.15;
    r.z += (200 - r.z) * 0.2;
  }
  const r0 = deck.active?.rec;
  if (r0 && r0.state === "playing") {
    r0.x += (spot.x - r0.x) * 0.2;
    r0.y += (spot.y - r0.y) * 0.2;
    r0.ry += (16 - r0.ry) * 0.2;
    r0.rz += (-3 - r0.rz) * 0.2;
    r0.s += (spot.s - r0.s) * 0.2;
    r0.z += (0 - r0.z) * 0.2;
  }

  for (const r of records) {
    if (!r || !r.el.classList.contains("shown")) continue;
    const tf = `translate3d(${(r.x - P / 2).toFixed(1)}px, ${(r.y - P / 2).toFixed(1)}px, ${r.z.toFixed(1)}px) rotateZ(${r.rz.toFixed(2)}deg) rotateY(${r.ry.toFixed(2)}deg) scale3d(${r.s.toFixed(4)}, ${r.s.toFixed(4)}, ${r.s.toFixed(4)})`;
    if (tf !== r.tf) { r.el.style.transform = tf; r.tf = tf; }
  }

  turntable(dt);
  draw(now);
}

function turntable(dt) {
  // Platter speed: up to speed almost at once, coasts down when stopped.
  const target = deck.motor && deck.active ? targetSpeed() : 0;
  deck.speed = approach(deck.speed, target, target > deck.speed ? 8 : 1.8, dt);

  // Vinyls: the playing one sits in the middle; one being put away follows its sleeve and fades.
  for (const d of discs) {
    if (!d.rec) {
      if (d.op !== 0) { d.op = 0; d.el.style.opacity = "0"; }
      continue;
    }
    const tgt = d.out ? { x: cx, y: cy, s: 1 } : { x: d.rec.x, y: d.rec.y, s: (P * d.rec.s * 0.94) / D };
    const rate = d.out ? 9 : 10;
    d.x = approach(d.x, tgt.x, rate, dt);
    d.y = approach(d.y, tgt.y, rate, dt);
    d.s = approach(d.s, tgt.s, rate, dt);
    d.op = approach(d.op, d.out ? 1 : 0, d.out ? 14 : 6, dt);
    if (!d.out && d.op < 0.02) { d.rec = null; d.el.style.opacity = "0"; continue; }
    if (d === deck.active) d.angle = (d.angle + deck.speed * 200 * dt) % 360;
    d.el.style.opacity = d.op.toFixed(3);
    d.el.style.zIndex = d === deck.active ? 2 : 1;
    d.el.style.transform = `translate(${(d.x - D / 2).toFixed(1)}px, ${(d.y - D / 2).toFixed(1)}px) scale(${d.s.toFixed(4)})`;
    d.spin.style.transform = `rotate(${d.angle.toFixed(2)}deg)`;
  }

  // Tonearm: swings over quickly; the song doesn't wait for it.
  const armTarget = deck.onRecord && deck.active ? angleForRadius(deck.groove * D) : restAngle;
  deck.arm = approach(deck.arm, armTarget, 9, dt);
  const atGroove = deck.onRecord && Math.abs(deck.arm - armTarget) < 2;
  deck.lowered = approach(deck.lowered, atGroove && !deck.cueUp ? 1 : 0, 10, dt);
  const lift = 1 - deck.lowered;
  armBody.setAttribute("transform", `translate(${pivot.x} ${pivot.y - lift * D * 0.008}) rotate(${deck.arm.toFixed(2)})`);
  const off = D * (0.012 + lift * 0.022);
  armShadow.setAttribute("transform", `translate(${pivot.x + off} ${pivot.y + off * 1.4}) rotate(${deck.arm.toFixed(2)})`);
  armShadow.setAttribute("opacity", (0.45 - lift * 0.15).toFixed(2));

  // Sound: plays while a record is on, the needle isn't lifted and the platter is turning.
  const a = deck.audio;
  const audible = C.playAudio && a && deck.active && !deck.cueUp && deck.speed > 0.08;
  if (audible) {
    if (a.paused) a.play().catch(() => {});
    a.playbackRate = clamp(deck.speed, 0.07, 4);
    a.volume = clamp(deck.volume * Math.min(1, deck.speed * 1.5), 0, 1);
    deck.groove = Math.max(0.26, deck.groove - dt * 0.0011 * deck.speed);
  } else if (a && !a.paused) {
    a.pause();
  }
}

/* ---------- Drawing your hand ---------- */
let showDots = true;
const trail = [];
function draw(now) {
  const ctx = ink.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  // A ring that opens out where you let go.
  for (let i = bursts.length - 1; i >= 0; i--) {
    const k = (now - bursts[i].t) / 380;
    if (k > 1) { bursts.splice(i, 1); continue; }
    ctx.strokeStyle = `rgba(255,255,255,${(1 - k) * 0.9})`;
    ctx.lineWidth = Math.max(2, H * 0.004) * (1 - k);
    ctx.beginPath();
    ctx.arc(bursts[i].x, bursts[i].y, H * (0.01 + k * 0.05), 0, Math.PI * 2);
    ctx.stroke();
  }

  if (!hand) { trail.length = 0; return; }
  const pts = hand.points.map(mapPoint);
  const tip = trail.length ? trail[trail.length - 1] : pts[8];
  trail.push({ x: tip.x + (pts[8].x - tip.x) * 0.5, y: tip.y + (pts[8].y - tip.y) * 0.5, t: now });
  while (trail.length && now - trail[0].t > 220) trail.shift();
  if (trail.length > 2) {
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(1, H * 0.0028);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.beginPath();
    ctx.moveTo(trail[0].x, trail[0].y);
    for (let i = 1; i < trail.length - 1; i++) {
      const mx = (trail[i].x + trail[i + 1].x) / 2, my = (trail[i].y + trail[i + 1].y) / 2;
      ctx.quadraticCurveTo(trail[i].x, trail[i].y, mx, my);
    }
    ctx.stroke();
  }
  if (showDots) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.lineWidth = Math.max(1, H * 0.0022);
    ctx.beginPath();
    for (const [a, b] of HAND_LINKS) {
      ctx.moveTo(pts[a].x, pts[a].y);
      ctx.lineTo(pts[b].x, pts[b].y);
    }
    ctx.stroke();
    ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
    for (const p of pts) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, H * 0.0045, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Pinch point: the ring closes as your fingers come together, then fills
  // around while you hold the pinch; it's a grab once it's full.
  const open = clamp(hand.openness ?? 1, 0, 1);
  const charge = clamp(hand.charge ?? 0, 0, 1);
  const r = H * (0.008 + 0.012 * (hand.pinched ? 0 : open));
  ctx.strokeStyle = "#fff";
  ctx.fillStyle = "#fff";
  ctx.lineWidth = Math.max(2, H * 0.003);
  ctx.beginPath();
  ctx.arc(pointer.x, pointer.y, r, 0, Math.PI * 2);
  if (hand.pinched) ctx.fill();
  else {
    ctx.globalAlpha = 0.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (charge > 0) {
      ctx.lineWidth = Math.max(3, H * 0.005);
      ctx.beginPath();
      ctx.arc(pointer.x, pointer.y, H * 0.016, -Math.PI / 2, -Math.PI / 2 + charge * Math.PI * 2);
      ctx.stroke();
    }
  }
}

/* ---------- Start ---------- */
$("#start").addEventListener("click", async () => {
  unlockAudio();
  $("#start").hidden = true;
  try {
    cam.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    await cam.play();
  } catch {
    $("#notice").textContent =
      "Camera is blocked. Allow the camera for this page in the address bar and reload. You can still use the mouse.";
  }
  reset();
  if (cam.srcObject) {
    startHands(cam, (h) => {
      hand = h;
      if (h) handSeenAt = performance.now();
      if (h?.snap && waitingForSnap) {
        const a = mapPoint(h.points[4]), b = mapPoint(h.points[12]);
        snapDrop((a.x + b.x) / 2, (a.y + b.y) / 2);
      }
    }).catch(() => {
      handsOk = false;
      snapDrop();
      $("#notice").textContent = "Hand tracking didn't load. Check your internet connection and reload.";
    });
  }
});

addEventListener("pointermove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
addEventListener("pointerdown", (e) => { if (e.target.closest(".start, .bar, .mic")) return;
  if (waitingForSnap) { snapDrop(e.clientX, e.clientY); return; } // a click works as a snap
  mouse.x = e.clientX; mouse.y = e.clientY; mouse.down = true; mouse.pressed = true; mouse.px = e.clientX; mouse.py = e.clientY; });
addEventListener("pointerup", () => (mouse.down = false));

addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  // While the mic popup is open, R presses its main button and other keys are left to the popup.
  if ($("#mic").open) {
    if (k === "r" && !e.repeat) { e.preventDefault(); toggleRecording(); }
    return;
  }
  const onCtl = e.target.closest?.("[data-ctl]");
  if (onCtl && (k === "enter" || k === " ")) { e.preventDefault(); press(onCtl.dataset.ctl); return; }
  if (onCtl === ctl.pitch && (k === "arrowup" || k === "arrowdown")) {
    deck.pitch = clamp(deck.pitch + (k === "arrowup" ? 0.5 : -0.5), -8, 8); syncControls(); return;
  }
  if (onCtl === ctl.volume && (k === "arrowup" || k === "arrowdown")) {
    deck.volume = clamp(deck.volume + (k === "arrowup" ? 0.05 : -0.05), 0, 1); syncControls(); return;
  }
  if (k === "arrowright" || k === "arrowleft") {
    const from = keyHover >= 0 ? keyHover : hover >= 0 ? hover : nearestSlot(W / 2);
    keyHover = clamp(from + (k === "arrowright" ? 1 : -1), 0, shelf.length - 1);
  } else if ((k === "enter" || k === " ") && !e.target.closest("button")) {
    e.preventDefault();
    const i = keyHover >= 0 ? keyHover : hover;
    if (i >= 0 && shelf[i]?.state === "shelf" && pickable(shelf[i])) {
      const r = shelf.splice(i, 1)[0];
      r.home = i;
      keyHover = -1;
      place(r);
    }
  }
  else if (k === "r") { if (!e.repeat) toggleRecording(); }
  else if (k === "x") reset();
  else if (k === "d") snapDrop(W / 2, H / 2);
  else if (k === "c") $("#controls").classList.toggle("hidden");
  else if (k === "s") sounds = !sounds;
  else if (k === "t") { showName = !showName; caption.classList.toggle("on", showName && !!deck.active); }
  else if (k === "k") showDots = !showDots;
  else if (k === "h") $("#help").hidden = !$("#help").hidden;
  else if (k === "f") toggleFullscreen();
});

/* ---------- Full screen and recording ---------- */
const bar = $("#bar"), fullBtn = $("#full"), recBtn = $("#rec");
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}
fullBtn.hidden = !document.fullscreenEnabled;
recBtn.hidden = !canRecord();
fullBtn.addEventListener("click", toggleFullscreen);
addEventListener("fullscreenchange", () => {
  const on = !!document.fullscreenElement;
  fullBtn.setAttribute("aria-pressed", on);
  fullBtn.querySelector("span").textContent = on ? "Exit full screen" : "Full screen";
});

const recLabel = recBtn.querySelector("span");
let recTick = 0;
function showRecording() {
  const on = recording();
  recBtn.classList.toggle("on", on);
  recBtn.setAttribute("aria-pressed", on);
  clearInterval(recTick);
  if (!on) { recLabel.textContent = "Record"; return; }
  const tick = () => {
    const s = Math.floor(elapsed());
    recLabel.textContent = `Stop ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  };
  tick();
  recTick = setInterval(tick, 500);
}
async function toggleRecording() {
  if (recBtn.disabled) return; // already asking Chrome
  if (micDlg.open) { micGo.click(); return; }
  if (recording()) { stopRecording(); return; }
  // Mic already allowed: start straight away. Otherwise ask first.
  const state = await micPermission();
  if (state === "granted") {
    let mic = null;
    try { mic = await openMic(); } catch {}
    if (mic) { begin(mic); return; }
  }
  micUi(state === "denied" ? "blocked" : "ask");
  micDlg.showModal();
}
recBtn.addEventListener("click", toggleRecording);

async function begin(mic) {
  micStream = null; // the recording owns it now
  if (micDlg.open) micDlg.close();
  $("#notice").textContent = "";
  recBtn.disabled = true;
  await startRecording({
    mic,
    songs: () => players.values(),
    tell: (m) => { $("#notice").textContent = m; },
    done: showRecording,
  });
  recBtn.disabled = false;
  showRecording();
  idle(); // hide the buttons straight away so they're not in the video
}

// The mic popup: allow the microphone, see it working, then start.
const micDlg = $("#mic"), micGo = $("#mic-go"), micSkip = $("#mic-skip");
const MIC_STEPS = {
  ask: ["Record with your voice?",
    "Allow the microphone and your voice is recorded together with the music. Your voice only goes into the video, not out of your speakers.",
    "Allow microphone"],
  ready: ["Microphone is on",
    "Say something and watch the bar move. Then start recording, and pick this tab when Chrome asks what to share.",
    "Start recording"],
  blocked: ["Microphone is blocked",
    "Click the icon at the left of the address bar, set Microphone to Allow, then try again. Or record the music only.",
    "Try again"],
};
let micStep = "ask", micStream = null, meter = null;
function micUi(step) {
  micStep = step;
  const [title, text, go] = MIC_STEPS[step];
  $("#mic-title").textContent = title;
  $("#mic-text").textContent = text;
  micGo.textContent = go;
  micSkip.hidden = step === "ready";
  $("#mic-meter").hidden = step !== "ready";
}
async function askForMic() {
  micGo.disabled = true;
  try {
    micStream = await openMic();
    micUi("ready");
    showLevel();
  } catch {
    micUi("blocked");
  }
  micGo.disabled = false;
  micGo.focus();
}
function showLevel() {
  const ac = unlockAudio();
  const an = ac.createAnalyser();
  an.fftSize = 512;
  const src = ac.createMediaStreamSource(micStream);
  src.connect(an);
  const d = new Uint8Array(an.fftSize);
  const fill = $("#mic-meter i");
  const tick = () => {
    an.getByteTimeDomainData(d);
    let peak = 0;
    for (const v of d) peak = Math.max(peak, Math.abs(v - 128));
    fill.style.transform = `scaleX(${Math.min(1, peak / 48).toFixed(3)})`;
    meter.raf = requestAnimationFrame(tick);
  };
  meter = { src, raf: 0 };
  tick();
}
micGo.addEventListener("click", () => (micStep === "ready" ? begin(micStream) : askForMic()));
micSkip.addEventListener("click", () => { micStream?.getTracks().forEach((t) => t.stop()); begin(null); });
$("#mic-cancel").addEventListener("click", () => micDlg.close());
micDlg.addEventListener("close", () => {
  if (meter) { cancelAnimationFrame(meter.raf); meter.src.disconnect(); meter = null; }
  micStream?.getTracks().forEach((t) => t.stop()); // closed without recording
  micStream = null;
});

// The buttons fade away when the mouse is still, so they stay out of your videos.
let idleTimer = 0;
function idle() { clearTimeout(idleTimer); bar.classList.add("idle"); }
function wake() {
  bar.classList.remove("idle");
  clearTimeout(idleTimer);
  idleTimer = setTimeout(idle, recording() ? 1500 : 3000);
}
addEventListener("pointermove", wake);
bar.addEventListener("focusin", wake);
wake();

addEventListener("resize", measure);
measure();
paintShelf();
syncControls();
requestAnimationFrame(frame);

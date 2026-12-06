// Hand tracking with MediaPipe. Every camera frame it reports the hand's
// 21 points (mirrored, 0..1) and whether thumb and index finger are pinched.
const VISION = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

// One Euro filter: smooths heavily while your hand is still (no jitter),
// and lightly while it moves (no lag). minCutoff lower = steadier; beta higher = snappier.
// How close the fingertips must be (share of hand size) and for how many frames.
const PINCH_CLOSE = 0.2;
const PINCH_HOLD = 5;
// How close the middle fingertip and thumb must come for a snap.
const SNAP_CLOSE = 0.25;

const alpha = (cutoff, dt) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
function oneEuro(minCutoff = 0.9, beta = 6, dCutoff = 1) {
  let x = null, dx = 0;
  return (v, dt) => {
    if (x === null) { x = v; return v; }
    dx += alpha(dCutoff, dt) * ((v - x) / dt - dx);
    x += alpha(minCutoff + beta * Math.abs(dx), dt) * (v - x);
    return x;
  };
}

export async function startHands(video, onFrame) {
  const { FilesetResolver, HandLandmarker } = await import(`${VISION}/vision_bundle.mjs`);
  const fileset = await FilesetResolver.forVisionTasks(`${VISION}/wasm`);
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: "VIDEO",
    numHands: 1,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  let landmarker;
  try {
    landmarker = await HandLandmarker.createFromOptions(fileset, options("GPU"));
  } catch {
    landmarker = await HandLandmarker.createFromOptions(fileset, options("CPU"));
  }

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  let pinched = false;
  let openFrames = 0;
  let closedFrames = 0;
  let armed = true; // fingers must open again before the next pinch counts
  let snapFrames = 0;
  let snapArmed = true;
  let filters = null;
  let lastTime = -1;
  let lastStamp = 0;

  (function loop() {
    requestAnimationFrame(loop);
    if (video.readyState < 2 || video.currentTime === lastTime) return;
    lastTime = video.currentTime;
    const raw = landmarker.detectForVideo(video, performance.now()).landmarks?.[0];
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0.005, (now - lastStamp) / 1000));
    lastStamp = now;
    if (!raw) {
      // Keep the pinch while the hand is briefly lost; the app decides when it's really gone.
      filters = null;
      onFrame(null);
      return;
    }
    // Mirror so it matches the mirrored video, then filter out jitter.
    filters ||= raw.map(() => [oneEuro(), oneEuro()]);
    const smooth = raw.map((p, i) => ({ x: filters[i][0](1 - p.x, dt), y: filters[i][1](p.y, dt) }));

    // Pinch = thumb tip touching index tip, relative to the size of the hand.
    // It has to be deliberate: fingertips actually together (not just near each
    // other) and held for a moment, after the fingers were open. Letting go needs
    // a clear unpinch, so a record doesn't slip out while you're carrying it.
    const ratio = dist(smooth[4], smooth[8]) / Math.max(0.01, dist(smooth[0], smooth[9]));
    if (!pinched) {
      if (ratio > 0.45) armed = true;
      closedFrames = armed && ratio < PINCH_CLOSE ? closedFrames + 1 : 0;
      if (closedFrames >= PINCH_HOLD) {
        pinched = true;
        armed = false;
        openFrames = 0;
      }
    } else {
      openFrames = ratio > 0.62 ? openFrames + 1 : 0;
      if (openFrames >= 3) {
        pinched = false;
        closedFrames = 0;
      }
    }
    const charge = pinched ? 1 : closedFrames / PINCH_HOLD;

    // Snap = middle fingertip meets the thumb while the index finger stays away
    // (so a pinch never counts). Uses the unsmoothed points: a snap is too quick
    // to wait for the smoothing. It fires once, then the fingers must part again.
    const rawSize = Math.max(0.01, dist(raw[0], raw[9]));
    const middle = dist(raw[4], raw[12]) / rawSize;
    const index = dist(raw[4], raw[8]) / rawSize;
    let snap = false;
    if (middle > 0.45) snapArmed = true;
    snapFrames = snapArmed && middle < SNAP_CLOSE && index > 0.3 ? snapFrames + 1 : 0;
    if (snapFrames >= 2) {
      snap = true;
      snapArmed = false;
      snapFrames = 0;
    }

    onFrame({ points: smooth, pinched, charge, snap, openness: Math.min(1, ratio / 0.62) });
  })();
}

export const HAND_LINKS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

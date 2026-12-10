// Screen recording: the picture of this tab, the music and landing sounds straight
// from the page, and your microphone, mixed into one video file.
import { unlockAudio, route, tap, untap } from "./sound.js";

let rec = null;

export const canRecord = () =>
  !!(navigator.mediaDevices?.getDisplayMedia && window.MediaRecorder);
export const recording = () => !!rec;
export const elapsed = () => (rec ? (performance.now() - rec.t0) / 1000 : 0);

const TYPES = [
  "video/mp4;codecs=avc1.640028,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

// Is the microphone already allowed for this page? "granted", "prompt" or "denied".
export async function micPermission() {
  try { return (await navigator.permissions.query({ name: "microphone" })).state; }
  catch { return "prompt"; }
}
// Opens the microphone. Shows Chrome's permission prompt the first time.
export function openMic() {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
}

// mic: an open microphone stream, or null for music only.
// songs: a function giving every song player made so far.
// tell: shows a message on the page. done: called when the recording ends.
export async function startRecording({ mic, songs, tell, done }) {
  if (rec) return true;
  const ac = unlockAudio();

  let screen;
  try {
    screen = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 30 },
      audio: false,
      preferCurrentTab: true,
      selfBrowserSurface: "include",
      surfaceSwitching: "exclude",
      monitorTypeSurfaces: "exclude",
    });
  } catch {
    mic?.getTracks().forEach((t) => t.stop());
    tell("Recording didn't start. When Chrome asks what to share, choose this tab.");
    return false;
  }

  // Sound: everything the page plays, plus your voice. The mic only goes to the
  // recording, never the speakers, so you don't hear yourself.
  for (const a of songs()) route(a);
  const mix = tap();
  const micNode = mic ? ac.createMediaStreamSource(mic) : null;
  micNode?.connect(mix);

  // Picture: copy the tab onto a canvas that keeps one size for the whole video,
  // so going in or out of full screen doesn't break the file.
  const src = document.createElement("video");
  src.muted = true;
  src.playsInline = true;
  src.srcObject = screen;
  await src.play().catch(() => {});
  await new Promise((ok) => (src.videoWidth ? ok() : src.addEventListener("loadedmetadata", ok, { once: true })));
  const fit = Math.min(1, 1920 / Math.max(src.videoWidth, src.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((src.videoWidth * fit) / 2) * 2;
  canvas.height = Math.round((src.videoHeight * fit) / 2) * 2;
  const g = canvas.getContext("2d", { alpha: false });
  let live = true;
  const draw = () => {
    if (!live) return;
    const vw = src.videoWidth, vh = src.videoHeight;
    if (vw && vh) {
      const s = Math.min(canvas.width / vw, canvas.height / vh);
      const w = vw * s, h = vh * s;
      if (w < canvas.width - 1 || h < canvas.height - 1) { g.fillStyle = "#000"; g.fillRect(0, 0, canvas.width, canvas.height); }
      g.drawImage(src, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    }
    if (src.requestVideoFrameCallback) src.requestVideoFrameCallback(draw);
    else requestAnimationFrame(draw);
  };
  draw();

  const out = new MediaStream([
    ...canvas.captureStream(30).getVideoTracks(),
    ...mix.stream.getAudioTracks(),
  ]);
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || "";
  const mr = new MediaRecorder(out, { mimeType, videoBitsPerSecond: 12e6, audioBitsPerSecond: 192e3 });
  const chunks = [];
  mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  mr.onstop = () => {
    live = false;
    screen.getTracks().forEach((t) => t.stop());
    mic?.getTracks().forEach((t) => t.stop());
    out.getTracks().forEach((t) => t.stop());
    micNode?.disconnect();
    untap(mix);
    save(new Blob(chunks, { type: mr.mimeType || mimeType || "video/webm" }));
    rec = null;
    done?.();
  };
  // Chrome's own "Stop sharing" button ends the recording too.
  screen.getVideoTracks()[0].addEventListener("ended", stopRecording);
  mr.start(1000);
  rec = { mr, t0: performance.now(), mic: !!mic };
  return true;
}

export function stopRecording() {
  if (rec && rec.mr.state !== "inactive") rec.mr.stop();
}

function save(blob) {
  if (!blob.size) return;
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Record shelf ${stamp}.${blob.type.includes("mp4") ? "mp4" : "webm"}`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

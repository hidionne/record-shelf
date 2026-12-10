# Record shelf

Your camera fills a landscape screen. Records fall from the top and land on a shelf along the
bottom third. You point at them with your hand, pinch one to pick it up, lift it and let go to play
it as a spinning vinyl.

## Run it

```
cd "/Users/dionnezeng/Desktop/Hobbies/memory portal"
python3 tools/serve.py
```

Open http://localhost:8765 in Chrome or Safari (not the browser inside the Claude app, which blocks cameras),
click **Start camera** and allow the camera.

Live version: https://hidionne.github.io/record-shelf/ (updates a minute or so after each push to `main`).

Picks version: https://hidionne.github.io/record-shelf/?picks has seven songs in fixed spots along
the shelf (Every Breath You Take, Cigarette Daydreams, not a lot, just forever, How To Live,
I've Seen It, Over country, Dreams), and only those can be picked up and played. Every record
still turns when you swipe. Change the list under `picks` in `config.js`.

## Using your hand
- Snap your fingers (middle finger meets thumb) to make the records fall onto the shelf. A click or the D key does the same
- Sweep your index finger along the shelf: the records turn to face you in a wave as you pass. To pick one up, stop on it (it turns all the way round) and pinch. A pinch while you're still sweeping won't grab anything. `sweepHold` and `pickDelay` in config.js tune this
- Touch thumb and index fingertips together and hold for a beat to pick a record up (the ring round your finger fills; it's a grab when it's full). Lift it above the shelf, then spread your fingers wide to drop it on the player: the song starts straight away, at its chorus
- The sleeve moves to the left, the vinyl slides out and spins, and the tonearm swings over and drops the needle
- Pinch the sleeve or the vinyl to take the record off: it stops and goes straight back to its place on the shelf

## Turntable controls (right side)
Point at a control (it glows), then pinch it, or click it. You don't have to be exactly on it:
Start · Stop (the record spins down and the song slows with it), 33 / 45, Cue (lift or lower the needle),
Pitch (pinch and move up or down, ±8%), Volume (pinch and move up or down).

The mouse works the same way (click and drag) if your hand isn't in view.

## Full screen and recording (top left)

- **Full screen** (or F) fills the screen. Go full screen first, then record.
- **Record** (or R) first opens a popup to allow the microphone, with a bar that moves
  when you talk. Press **Start recording** (or R again), then pick this tab when Chrome
  asks what to share. Once the mic is allowed, R starts recording straight away.
  The video has the music, the landing sounds and your voice mixed together.
  Your voice only goes into the video, not out of your speakers.
- The two buttons fade out when the mouse is still, so they stay out of the video.
  Press R again, click **Stop**, or use Chrome's own "Stop sharing" to finish.
  The video saves to your Downloads as an MP4.

## Keys
R start or stop recording · X clear the shelf (then snap to drop them) · D drop the records ·
← → then Enter play without your hand · C hide the controls · S landing and needle sounds · T song name ·
K hand dots · F full screen · H help

## Changing things
- `config.js`: the songs that land in the middle, lean angle, sounds and song name on or off
- `albums.txt`: the records (`Album — Artist — Song`), then run `python3 tools/build_data.py`. It listens to each 30-second preview and starts the song at its biggest part (saved in `tools/hooks.json`). To pick the start yourself, add seconds into the preview as a fourth field: `Angel — Lizzy McAlpine — Over country — 8.5`. The shelf is shuffled each time so the same artist never sits close together
  Gracie Abrams' *Daughter from Hell* is always left out.

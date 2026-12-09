// Things you might want to change for the reel.
window.SHELF_CONFIG = {
  // After this many records have played, the final record
  // (The Art of Loving, I've Seen It) drops onto the shelf.
  finalAfter: 3,
  // How long after the last of those starts playing before it drops (ms).
  finalDropDelay: 2500,

  // Records fall when you snap your fingers (middle finger meets thumb).
  // Set to false to have them fall by themselves after dropDelay.
  dropOnSnap: true,
  // Seconds to wait before the records fall when they don't wait for a snap.
  dropDelay: 1.2,

  // Records turn to face you as your finger sweeps across the shelf. Only a
  // record that has turned all the way round can be picked up. Set this (ms)
  // to make a record wait for your finger to rest on it before turning.
  turnDelay: 0,
  // How long (ms) a record stays turned after your finger sweeps past it.
  sweepHold: 220,
  // How long (ms) your finger must stay on a record before it can be picked up.
  pickDelay: 150,

  // Angle the records lean on the shelf. 90 = only the spine shows, 0 = cover faces you.
  shelfAngle: 76,

  // Play each record's 30-second preview when it's placed.
  playAudio: true,
  // Soft thud when records land.
  landingSounds: true,
  // Small song name under the playing record.
  showSongName: true,
};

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

  // Angle the records lean on the shelf. 90 = only the spine shows, 0 = cover faces you.
  shelfAngle: 76,

  // Play each record's 30-second preview when it's placed.
  playAudio: true,
  // Soft thud when records land.
  landingSounds: true,
  // Small song name under the playing record.
  showSongName: true,
};

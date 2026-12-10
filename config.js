// Things you might want to change for the reel.
window.SHELF_CONFIG = {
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

  // These songs always land in the middle of the shelf, left to right in this order,
  // so you can pick one up first. Use the song names from albums.txt.
  featured: ["I Thought I Saw Your Face Today", "Cigarette Daydreams", "How To Live"],
  // How many records apart they sit (1 = right next to each other).
  featuredGap: 3,

  // The picks version: open the page with ?picks on the end of the address
  // (hidionne.github.io/record-shelf/?picks). Anything here replaces the setting above.
  picks: {
    // Always in these spots, left to right in this order.
    featured: [
      "Every Breath You Take", "Cigarette Daydreams", "Not a Lot, Just Forever",
      "How To Live", "I've Seen It", "Over Country", "Dreams",
    ],
    featuredGap: 6,
    // Only these songs can be picked up and played. Every record still turns when you swipe.
    onlyFeatured: true,
  },

  // Angle the records lean on the shelf. 90 = only the spine shows, 0 = cover faces you.
  shelfAngle: 76,

  // Play each record's 30-second preview when it's placed.
  playAudio: true,
  // Soft thud when records land.
  landingSounds: true,
  // Small song name under the playing record.
  showSongName: true,
};

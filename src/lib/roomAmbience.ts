// The sound of Letov's room on the release page: birds outside the window and,
// quieter still, a Sunday-morning broadcast (1965) playing behind the right
// wall. Both files are pre-processed (see public/audio/SOURCES.md): muffled,
// in their own reverb, the broadcast already placed on the right. Here they
// only loop and fade in and out together.
export type RoomAmbience = { setEnabled: (enabled: boolean) => void; dispose: () => void };

// Overall level of the room against the guitar strings (master .85).
const LEVEL = .7;
// The birds against the broadcast: barely there, far off through the window
// (about −15 dB on the file's own level).
const BIRDS = .18;

export function createRoomAmbience(isEnabled: () => boolean): RoomAmbience {
  const context = new AudioContext();
  const master = context.createGain(); master.gain.value = 0; master.connect(context.destination);
  const birdsLevel = context.createGain(); birdsLevel.gain.value = BIRDS; birdsLevel.connect(master);
  let disposed = false, started = false;

  // The birds are a short loop: a decoded buffer loops without a gap.
  const birds = fetch('/audio/room-birds.wav').then((r) => r.arrayBuffer()).then((bytes) => context.decodeAudioData(bytes));
  // The broadcast is two minutes long: streamed, not decoded whole.
  const tv = new Audio('/audio/room-tv.m4a');
  tv.loop = true; tv.preload = 'auto';
  context.createMediaElementSource(tv).connect(master);

  const start = () => {
    if (disposed || started || !isEnabled()) return;
    void context.resume();
    if (context.state !== 'running') return;
    started = true;
    birds.then((buffer) => {
      if (disposed) return;
      const loop = context.createBufferSource();
      loop.buffer = buffer; loop.loop = true; loop.connect(birdsLevel);
      // Not from the very top every visit.
      loop.start(0, Math.random() * buffer.duration);
    }).catch(() => {});
    void tv.play().catch(() => {});
    master.gain.setTargetAtTime(LEVEL, context.currentTime, 1.2);
  };
  // Coming from the landing page the click already allowed sound; opened
  // directly, the room starts with the first gesture.
  const leave = () => {
    if (!disposed && context.state === 'running') master.gain.setTargetAtTime(0, context.currentTime, .45);
  };
  const gestures = ['pointerdown', 'keydown', 'touchend'] as const;
  gestures.forEach((type) => addEventListener(type, start, { passive: true }));
  window.addEventListener('route-leave', leave);
  context.addEventListener('statechange', start);
  start();

  const setEnabled = (enabled: boolean) => {
    if (disposed) return;
    if (enabled) {
      if (!started) { start(); return; }
      void context.resume();
      master.gain.setTargetAtTime(LEVEL, context.currentTime, .45);
    } else if (context.state === 'running') {
      master.gain.setTargetAtTime(0, context.currentTime, .3);
    }
  };

  return {
    setEnabled,
    dispose: () => {
      disposed = true;
      gestures.forEach((type) => removeEventListener(type, start));
      window.removeEventListener('route-leave', leave);
      tv.pause();
      void context.close();
    },
  };
}

// Short beeps for the moments when nobody can see the screen because it is
// pressed against the wall.
let context = null;

// Has to be called from a tap, or phones keep the sound blocked.
export const unlockSound = () => {
  // Otherwise the iPhone's mute switch silences the beeps as well
  if (navigator.audioSession) navigator.audioSession.type = 'playback';
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  context ||= new AudioContext();
  context.resume();
};

const beep = (frequency, seconds, volume, delay = 0) => {
  if (!context) return;
  const start = context.currentTime + delay;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + seconds);
};

export const playWaiting = () => beep(440, 0.08, 0.15);
export const playDone = () => {
  beep(880, 0.15, 0.5);
  beep(1320, 0.5, 0.5, 0.12);
};

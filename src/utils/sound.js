// Short beeps, for when nobody is looking at the screen.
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

// A falling "pew"
export const playShot = () => {
  if (!context) return;
  const start = context.currentTime;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'sawtooth';
  oscillator.frequency.setValueAtTime(1100, start);
  oscillator.frequency.exponentialRampToValueAtTime(110, start + 0.18);
  gain.gain.setValueAtTime(0.25, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + 0.2);
};

export const playGotHit = () => {
  beep(220, 0.2, 0.5);
  beep(150, 0.35, 0.5, 0.15);
};
export const playWaiting = () => beep(440, 0.08, 0.15);
export const playDone = () => {
  beep(880, 0.15, 0.5);
  beep(1320, 0.5, 0.5, 0.12);
};

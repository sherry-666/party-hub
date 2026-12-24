const LOOK_EVERY_MS = 100;
const SAMPLE_SIZE = 32; // The area behind the crosshair is shrunk to this many pixels square
const CROSSHAIR_SIZE = 56; // CSS pixels; fits into the hole of the ring in HuntGame.css

export class CameraError extends Error {
  constructor(code) {
    super(code);
    this.code = code; // INSECURE | CAMERA
  }
}

// Has to be called from a tap. Shows the camera in `video`; resolves to a function that
// turns it off. onLost is called when the phone takes the camera away.
export const openCamera = async (video, onLost) => {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new CameraError('INSECURE');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
    video.srcObject = stream;
    await video.play();
  } catch (error) {
    console.error('Could not open the camera:', error);
    stream?.getTracks().forEach(track => track.stop());
    throw new CameraError('CAMERA');
  }
  const [track] = stream.getVideoTracks();
  track.addEventListener('ended', onLost);
  // Some phones leave the video paused after the page was in the background
  const onVisible = () => { if (document.visibilityState === 'visible') video.play().catch(() => {}); };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    track.removeEventListener('ended', onLost);
    stream.getTracks().forEach(t => t.stop());
    video.srcObject = null;
  };
};

// pixels: RGBA bytes
export const averageColor = (pixels) => {
  const sums = [0, 0, 0];
  for (let i = 0; i < pixels.length; i += 4) sums.forEach((_, channel) => { sums[channel] += pixels[i + channel]; });
  return `#${sums.map(sum => Math.round(sum / (pixels.length / 4)).toString(16).padStart(2, '0')).join('')}`;
};

// Calls onLook("#rrggbb") several times a second with the colour behind the crosshair,
// until the returned function is called. Only the colour is used, no picture is kept.
export const watchColor = (video, onLook) => {
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const interval = setInterval(() => {
    const { videoWidth, videoHeight, clientWidth, clientHeight } = video;
    if (video.readyState < 2 || video.paused || !videoWidth || !clientWidth) return;
    // The video fills its element (object-fit: cover), so its middle is the crosshair.
    const size = CROSSHAIR_SIZE / Math.max(clientWidth / videoWidth, clientHeight / videoHeight);
    context.drawImage(video, (videoWidth - size) / 2, (videoHeight - size) / 2, size, size, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    onLook(averageColor(context.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data));
  }, LOOK_EVERY_MS);
  return () => clearInterval(interval);
};

export class CameraError extends Error {
  constructor(code) {
    super(code);
    this.code = code; // INSECURE | CAMERA | MODEL, see `camera.errors` in the locales
  }
}

// Has to be called from a tap. Shows the camera in `video`; resolves to a function that
// turns it off. onLost is called when the phone takes the camera away. `facing` is
// "environment" for the camera on the back or "user" for the one on the front.
export const openCamera = async (video, { onLost, facing, size }) => {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new CameraError('INSECURE');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, ...size } });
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
    if (video.srcObject === stream) video.srcObject = null; // The other camera may be on already
  };
};

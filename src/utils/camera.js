export class CameraError extends Error {
  constructor(code) {
    super(code);
    this.code = code; // INSECURE | CAMERA | MODEL, see `camera.errors` in the locales
  }
}

// Has to be called from a tap. Shows the camera in `video`. onLost is called when the
// phone takes the camera away. `facing` is "environment" for the camera on the back or
// "user" for the one on the front. Resolves to
//   close()     turns it off
//   zoomTo(n)   lets the camera itself zoom in, which is sharper than enlarging its
//               picture. Resolves to how far it got, from 1 (not at all) to n.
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
  const close = () => {
    document.removeEventListener('visibilitychange', onVisible);
    track.removeEventListener('ended', onLost);
    stream.getTracks().forEach(t => t.stop());
    if (video.srcObject === stream) video.srcObject = null; // The other camera may be on already
  };

  // Not every browser can zoom, and the unit of `zoom` differs, so everything is relative
  // to where it starts.
  const startZoom = track.getSettings?.().zoom;
  const maxZoom = track.getCapabilities?.().zoom?.max;
  const zoomTo = async (n) => {
    if (!(startZoom > 0) || !(maxZoom > startZoom)) return 1;
    try {
      await track.applyConstraints({ advanced: [{ zoom: Math.min(startZoom * n, maxZoom) }] });
    } catch (error) {
      console.warn('The camera does not zoom:', error);
    }
    return track.getSettings().zoom / startZoom;
  };
  return { close, zoomTo };
};

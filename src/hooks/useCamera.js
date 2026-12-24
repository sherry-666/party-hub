import { useEffect, useRef, useState } from 'react';
import { openCamera } from '../utils/camera';
import { unlockSound } from '../utils/sound';
import { useWakeLock } from './useWakeLock';

// The camera of a player in a room, for a <video ref={videoRef}>. Tells the server with
// `ready` whether it is on. `load` can fetch what else is needed before the game can be
// played; its result is `loaded` while the camera is on. `size` is what to ask of the
// camera, such as { width: { ideal: 1920 } }.
export const useCamera = ({ connected, send, load, size }) => {
  const videoRef = useRef(null);
  const [camera, setCamera] = useState({ status: 'OFF' }); // OFF (errorCode) | STARTING | ON (close, loaded)
  const isOn = camera.status === 'ON';

  const isMounted = useRef(true); // The room can be left while the phone still asks for permission
  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  const start = async () => {
    unlockSound();
    setCamera({ status: 'STARTING' });
    const opening = openCamera(videoRef.current, () => setCamera({ status: 'OFF', errorCode: 'CAMERA' }), size);
    try {
      const [close, loaded] = await Promise.all([opening, load?.()]);
      if (isMounted.current) setCamera({ status: 'ON', close, loaded });
      else close();
    } catch (error) {
      opening.then(close => close(), () => {}); // Only the rest could not be loaded
      setCamera({ status: 'OFF', errorCode: error.code || 'CAMERA' });
      send('progress', { step: `camera failed: ${error.code || error.message}` });
    }
  };

  useEffect(() => camera.close, [camera]); // Turns it off when it is replaced or the room is left
  useWakeLock(isOn);
  // A reloaded page is still seated on the server, but its camera is off.
  useEffect(() => { if (connected) send('ready', { isReady: isOn }); }, [connected, isOn, send]);

  return { videoRef, isOn, isStarting: camera.status === 'STARTING', errorCode: camera.errorCode, loaded: camera.loaded, start };
};

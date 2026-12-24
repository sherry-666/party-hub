import { useEffect, useRef, useState } from 'react';
import { openCamera } from '../utils/camera';
import { unlockSound } from '../utils/sound';
import { useWakeLock } from './useWakeLock';

// The camera of a player in a room, for a <video ref={videoRef}>. start("user") opens the
// one on the front, for a selfie; start() the one on the back, to play. Tells the server
// with `ready` whether that one is on. `load` can fetch what else is needed before the game
// can be played; its result is `loaded` while the camera is on. `size` is what to ask of
// the camera, such as { width: { ideal: 1920 } }. `isSwitching`: from one to the other.
export const useCamera = ({ connected, send, load, size }) => {
  const videoRef = useRef(null);
  const [camera, setCamera] = useState({ status: 'OFF' }); // OFF (errorCode) | STARTING (isSwitching) | ON (facing, close, zoomTo, loaded)
  const isOn = camera.status === 'ON';

  const isMounted = useRef(true); // The room can be left while the phone still asks for permission
  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  const start = async (facing = 'environment') => {
    unlockSound();
    camera.close?.(); // Phones cannot have both on
    setCamera({ status: 'STARTING', isSwitching: isOn });
    const onLost = () => setCamera({ status: 'OFF', errorCode: 'CAMERA' });
    const opening = openCamera(videoRef.current, { onLost, facing, size });
    try {
      const [opened, loaded] = await Promise.all([opening, load?.()]);
      if (isMounted.current) setCamera({ status: 'ON', facing, ...opened, loaded });
      else opened.close();
    } catch (error) {
      opening.then(opened => opened.close(), () => {}); // Only the rest could not be loaded
      setCamera({ status: 'OFF', errorCode: error.code || 'CAMERA' });
      send('progress', { step: `camera failed: ${error.code || error.message}` });
    }
  };

  useEffect(() => camera.close, [camera]); // Turns it off when it is replaced or the room is left
  useWakeLock(isOn);
  // A reloaded page is still seated on the server, but its camera is off.
  const isReady = isOn && camera.facing === 'environment';
  useEffect(() => { if (connected) send('ready', { isReady }); }, [connected, isReady, send]);

  return {
    videoRef,
    isOn,
    isReady,
    isStarting: camera.status === 'STARTING',
    isSwitching: camera.isSwitching === true,
    errorCode: camera.errorCode,
    loaded: camera.loaded,
    zoomTo: camera.zoomTo, // See utils/camera.js
    start
  };
};

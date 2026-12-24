import { useEffect } from 'react';

// Keeps the screen on. The browser drops the lock whenever the page is hidden.
export const useWakeLock = (isOn) => {
  useEffect(() => {
    if (!isOn || !navigator.wakeLock) return undefined;
    let lock = null;
    let isOver = false;
    const request = async () => {
      if (document.visibilityState !== 'visible') return;
      const sentinel = await navigator.wakeLock.request('screen').catch(() => null);
      if (isOver) sentinel?.release();
      else lock = sentinel;
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      isOver = true;
      document.removeEventListener('visibilitychange', request);
      lock?.release();
    };
  }, [isOn]);
};

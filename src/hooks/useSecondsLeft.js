import { useEffect, useState } from 'react';

const secondsUntil = (time) => Math.max(0, Math.ceil((time - Date.now()) / 1000));

export const useSecondsLeft = (endsAt) => {
  const [seconds, setSeconds] = useState(() => secondsUntil(endsAt));
  useEffect(() => {
    const update = () => setSeconds(secondsUntil(endsAt));
    update();
    const interval = setInterval(update, 200);
    return () => clearInterval(interval);
  }, [endsAt]);
  return seconds;
};

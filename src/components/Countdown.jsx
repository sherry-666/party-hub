import React, { useEffect, useState } from 'react';

const Countdown = ({ endsAt, className }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, []);
  return <span className={className}>{Math.max(0, Math.ceil((endsAt - now) / 1000))}</span>;
};

export default Countdown;

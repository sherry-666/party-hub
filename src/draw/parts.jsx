import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from '../contexts/LanguageContext';
import { paintDrawing } from './drawing';

const PLAYER_COLORS = [
  '#a5b4fc', '#fcd34d', '#f9a8d4', '#7dd3fc', '#86efac', '#fdba74',
  '#5eead4', '#fca5a5', '#bef264', '#d8b4fe', '#cbd5e1', '#d6b28a',
];
const LIVE_PIXELS = 1080;
const URGENT_SECONDS = 10;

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

// The turn's clock. It stands still while the drawer is away.
export const TurnSeconds = ({ turn }) => {
  const running = useSecondsLeft(turn.endsAt);
  return turn.drawerBackBy === null ? running : Math.ceil(turn.remainingMs / 1000);
};

export const Timer = ({ turn, big = false }) => {
  const { t } = useTranslation();
  const running = useSecondsLeft(turn.endsAt);
  const isUrgent = turn.drawerBackBy === null && running <= URGENT_SECONDS;
  return (
    <span role="timer" className={`draw-timer ${big ? 'big' : ''} ${isUrgent ? 'urgent' : ''}`}>
      <TurnSeconds turn={turn} />{!big && ` ${t('draw.secondsUnit')}`}
    </span>
  );
};

export const Avatar = ({ player, size = 28, className = '', style }) => (
  <span
    aria-hidden="true"
    className={`draw-avatar ${className}`}
    style={{ '--size': `${size}px`, '--player': PLAYER_COLORS[player.color % PLAYER_COLORS.length], ...style }}
  >
    {[...player.name][0]}
  </span>
);

// Font size that lets a word of any length fit into `width`.
export const fitWord = (word, width, largest, smallest = 22) => {
  const units = [...word].reduce((sum, char) => sum + (char > '\u2e80' ? 1 : 0.56), 0);
  return { fontSize: `${Math.max(smallest, Math.min(largest, Math.floor(width / units)))}px` };
};

export const TopBar = ({ onLeave, children }) => {
  const { t } = useTranslation();
  return (
    <header className="draw-top">
      <button type="button" className="draw-close" aria-label={t('draw.leave.confirm')} onClick={onLeave}>✕</button>
      {children}
    </header>
  );
};

// The drawing of this turn, as it grows. `children` lie on top of the paper.
export const LivePaper = ({ drawing, label, emptyText, className = '', children, ...handlers }) => {
  const { isEmpty } = useSyncExternalStore(drawing.subscribe, drawing.getView);
  return (
    <div className={`draw-paper ${className}`} {...handlers}>
      <canvas ref={drawing.attach} width={LIVE_PIXELS} height={LIVE_PIXELS} role="img" aria-label={label} />
      {isEmpty && emptyText && <div className="draw-paper-empty">{emptyText}</div>}
      {children}
    </div>
  );
};

export const Thumbnail = ({ strokes }) => {
  const canvas = useRef(null);
  useEffect(() => { paintDrawing(canvas.current.getContext('2d'), strokes, canvas.current.width); }, [strokes]);
  return <canvas ref={canvas} width={360} height={360} aria-hidden="true" />;
};

import React, { useMemo, useState } from 'react';
import { useTranslation } from '../contexts/LanguageContext';
import { useSecondsLeft } from '../hooks/useSecondsLeft';
import './SpyTurns.css';

// What the editions of "Who is the Spy" share in which people take turns.
const URGENT_SECONDS = 10;

// The card only shows while the finger is down, as friends sit next to each other.
export const SecretCard = ({ hint, note, onOpen, children }) => {
  const [isOpen, setIsOpen] = useState(false);
  const open = () => {
    setIsOpen(true);
    onOpen?.();
  };
  const close = () => setIsOpen(false);
  return (
    <button
      type="button" className={`spy-secret glass-card ${isOpen ? 'open' : ''}`}
      onPointerDown={open} onPointerUp={close} onPointerLeave={close} onPointerCancel={close}
      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') open(); }} onKeyUp={close} onBlur={close}
      onContextMenu={(e) => e.preventDefault()}
    >
      {isOpen ? <><small>{note}</small><strong>{children}</strong></> : <span>👁 {hint}</span>}
    </button>
  );
};

// Whose turn it is, and how long is left. `done` shows once everyone had a turn.
export const TurnBar = ({ game, isMine, mark, done, children }) => {
  const { t } = useTranslation();
  const { turns, phase } = game;
  // Clocks differ between phones, so the server sends how long is left.
  const endsAt = useMemo(() => Date.now() + turns.remainingMs, [turns]);
  const seconds = useSecondsLeft(endsAt);
  if (phase !== 'TURNS') return <div className="spy-turn glass-card" role="status"><h3>{done}</h3></div>;
  return (
    <div className={`spy-turn glass-card ${isMine ? 'mine' : ''}`}>
      {mark}
      <h3 role="status">{children}</h3>
      <span role="timer" className={seconds <= URGENT_SECONDS ? 'urgent' : ''}>{t('spy.turns.seconds', { seconds })}</span>
    </div>
  );
};

export const TurnOrder = ({ room, renderMark }) => {
  const { t } = useTranslation();
  const { turns, participants, alivePlayers } = room.game;
  const statusOf = (userId) => {
    if (!alivePlayers.includes(userId)) return 'out';
    if (turns.currentId === userId) return 'now';
    return turns.waiting.includes(userId) ? 'waiting' : 'done';
  };
  return (
    <ol className="spy-order" aria-label={t('spy.turns.order')}>
      {turns.order.filter(id => participants.includes(id)).map(id => {
        const player = room.players.find(p => p.userId === id);
        const status = statusOf(id);
        return (
          <li key={id} className={`${status} ${player?.isDisconnected ? 'offline' : ''}`} aria-current={status === 'now' ? 'step' : undefined}>
            {renderMark?.(room.game, id)}<span>{player?.name}</span>{status === 'done' && ' ✓'}{player?.isDisconnected && ' 🔌'}
          </li>
        );
      })}
    </ol>
  );
};

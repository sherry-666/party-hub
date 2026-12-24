import React, { useEffect, useMemo, useRef, useState } from 'react';
import SpyRoom from '../components/SpyRoom';
import { useTranslation } from '../contexts/LanguageContext';
import { COLORS, createLiveDrawing } from '../draw/drawing';
import { LivePaper, useSecondsLeft } from '../draw/parts';
import { usePen } from '../draw/usePen';
import { socket } from '../utils/socket';
import './SketchSpyGame.css';

const CATEGORIES = ['food', 'animals', 'life', 'idioms', 'jobs', 'movies', 'sports', 'places'];
const PEN_SIZE = 1; // As on the server
const URGENT_SECONDS = 10;

const Mark = ({ game, userId }) => <i className="sketch-mark" aria-hidden="true" style={{ background: COLORS[game.sketch.colors[userId]] }} />;

// The word only shows while the finger is down, as friends sit next to each other.
const SecretWord = ({ card }) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const open = () => setIsOpen(true);
  const close = () => setIsOpen(false);
  const isBlank = card.type === 'BLANK';
  return (
    <button
      type="button" className={`sketch-word glass-card ${isOpen ? 'open' : ''}`}
      onPointerDown={open} onPointerUp={close} onPointerLeave={close} onPointerCancel={close}
      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') open(); }} onKeyUp={close} onBlur={close}
      onContextMenu={(e) => e.preventDefault()}
    >
      {isOpen ? (
        <>
          <small>{t(isBlank ? 'sketch.card.blankNote' : 'sketch.card.word')}</small>
          <strong>{isBlank ? t('sketch.card.blank') : card.word}</strong>
        </>
      ) : <span>👁 {t('sketch.card.peek')}</span>}
    </button>
  );
};

const Turn = ({ room, myId }) => {
  const { t } = useTranslation();
  const { sketch, phase } = room.game;
  // Clocks differ between phones, so the server sends how long is left.
  const endsAt = useMemo(() => Date.now() + sketch.remainingMs, [sketch]);
  const seconds = useSecondsLeft(endsAt);
  if (phase !== 'DRAWING') return <div className="sketch-turn glass-card" role="status"><h3>{t('sketch.turn.done')}</h3></div>;

  const isMine = sketch.drawerId === myId;
  const drawer = room.players.find(p => p.userId === sketch.drawerId);
  return (
    <div className={`sketch-turn glass-card ${isMine ? 'mine' : ''}`}>
      <Mark game={room.game} userId={sketch.drawerId} />
      <h3 role="status">
        {isMine ? t(sketch.isRetry ? 'sketch.turn.retry' : 'sketch.turn.mine') : t('sketch.turn.other', { name: drawer?.name })}
      </h3>
      <span role="timer" className={seconds <= URGENT_SECONDS ? 'urgent' : ''}>{t('sketch.turn.seconds', { seconds })}</span>
    </div>
  );
};

const Order = ({ room }) => {
  const { t } = useTranslation();
  const { sketch, participants, alivePlayers } = room.game;
  const statusOf = (userId) => {
    if (!alivePlayers.includes(userId)) return 'out';
    if (sketch.drawerId === userId) return 'now';
    return sketch.waiting.includes(userId) ? 'waiting' : 'done';
  };
  return (
    <ol className="sketch-order" aria-label={t('sketch.order')}>
      {sketch.order.filter(id => participants.includes(id)).map(id => {
        const player = room.players.find(p => p.userId === id);
        const status = statusOf(id);
        return (
          <li key={id} className={`${status} ${player?.isDisconnected ? 'offline' : ''}`} aria-current={status === 'now' ? 'step' : undefined}>
            <Mark game={room.game} userId={id} /><span>{player?.name}</span>{status === 'done' && ' ✓'}{player?.isDisconnected && ' 🔌'}
          </li>
        );
      })}
    </ol>
  );
};

const Table = ({ room, myId, connected, send, drawing }) => {
  const { t } = useTranslation();
  const { sketch, phase } = room.game;
  // Lifting the pen ends the turn. Until the server has said what comes next, a
  // second stroke would only exist on this phone.
  const [sentAttempt, setSentAttempt] = useState(0);
  const canDraw = phase === 'DRAWING' && sketch.drawerId === myId && sentAttempt !== sketch.attempt;
  const table = useRef(null);
  useEffect(() => { if (canDraw) table.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [canDraw]);
  const pen = usePen({
    drawing,
    send,
    color: sketch.colors[myId],
    size: PEN_SIZE,
    disabled: !canDraw || !connected,
    onEnd: () => {
      setSentAttempt(sketch.attempt);
      send('end-stroke');
    },
  });
  return (
    <div ref={table} className="sketch-table">
      {room.gameState === 'IN_GAME' && <Turn room={room} myId={myId} />}
      <LivePaper
        drawing={drawing} label={t('sketch.drawing')} emptyText={canDraw && t('sketch.turn.hint')}
        className={canDraw ? 'active' : ''} {...pen}
      />
      {phase === 'DRAWING' && <Order room={room} />}
    </div>
  );
};

const WordSettings = ({ settings, onChange }) => {
  const { t } = useTranslation();
  const { selectedCategories } = settings;
  const toggle = (category) => {
    const selection = selectedCategories.includes(category)
      ? selectedCategories.filter(c => c !== category)
      : [...selectedCategories, category];
    if (selection.length > 0) onChange({ selectedCategories: selection });
  };
  return (
    <div className="config-item config-toggle" role="group" aria-label={t('sketch.categories')}>
      <label>{t('sketch.categories')}</label>
      <div className="sketch-categories">
        {CATEGORIES.map(category => (
          <button key={category} type="button" aria-pressed={selectedCategories.includes(category)} onClick={() => toggle(category)}>
            {t(`draw.categories.${category}`)}
          </button>
        ))}
      </div>
    </div>
  );
};

const SketchSpyGame = () => {
  const { t, lang } = useTranslation();
  const [drawing] = useState(createLiveDrawing);

  useEffect(() => {
    socket.on('drawing', drawing.replace);
    socket.on('ink', drawing.apply);
    return () => {
      socket.off('drawing', drawing.replace);
      socket.off('ink', drawing.apply);
    };
  }, [drawing]);

  return (
    <SpyRoom
      gameType="sketch"
      icon="✏️"
      badge={`✏️ ${t('sketch.badge')}`}
      rules={t('sketch.rules')}
      hostSettings={{ wordbankLanguage: lang }}
      hasFixedRoles
      surpriseHint={t('sketch.surpriseHint')}
      texts={{
        vote: 'sketch.voteHeading',
        nextRound: 'sketch.nextRound',
        SPIES: 'sketch.blankWins',
        REGULARS: 'sketch.othersWin',
        NOBODY: 'sketch.nobodyWins',
        ALL_BLANK: 'sketch.allBlank',
        ALL_DIFFERENT: 'sketch.allDifferent',
      }}
      renderCard={(card) => <SecretWord card={card} />}
      renderSettings={(settings, onChange) => <WordSettings settings={settings} onChange={onChange} />}
      renderTable={(room, props) => <Table room={room} drawing={drawing} {...props} />}
      renderMark={(game, userId) => <Mark game={game} userId={userId} />}
    />
  );
};

export default SketchSpyGame;

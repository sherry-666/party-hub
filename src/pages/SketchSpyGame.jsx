import React, { useEffect, useRef, useState } from 'react';
import SpyRoom from '../components/SpyRoom';
import { SecretCard, TurnBar, TurnOrder } from '../components/SpyTurns';
import { useTranslation } from '../contexts/LanguageContext';
import { COLORS, createLiveDrawing } from '../draw/drawing';
import { LivePaper } from '../draw/parts';
import { usePen } from '../draw/usePen';
import { socket } from '../utils/socket';
import './SketchSpyGame.css';

const CATEGORIES = ['food', 'animals', 'life', 'idioms', 'jobs', 'movies', 'sports', 'places'];
const PEN_SIZE = 1; // As on the server

const Mark = ({ game, userId }) => <i className="sketch-mark" aria-hidden="true" style={{ background: COLORS[game.sketch.colors[userId]] }} />;

const SecretWord = ({ card }) => {
  const { t } = useTranslation();
  const isBlank = card.type === 'BLANK';
  return (
    <SecretCard hint={t('sketch.card.peek')} note={t(isBlank ? 'sketch.card.blankNote' : 'sketch.card.word')}>
      {isBlank ? t('sketch.card.blank') : card.word}
    </SecretCard>
  );
};

const renderMark = (game, userId) => <Mark game={game} userId={userId} />;

const Table = ({ room, myId, connected, send, drawing }) => {
  const { t } = useTranslation();
  const { sketch, turns, phase } = room.game;
  const isMine = phase === 'TURNS' && turns.currentId === myId;
  const drawer = room.players.find(p => p.userId === turns.currentId);
  // Lifting the pen ends the turn. Until the server has said what comes next, a
  // second stroke would only exist on this phone.
  const [sentAttempt, setSentAttempt] = useState(0);
  const canDraw = isMine && sentAttempt !== turns.attempt;
  const table = useRef(null);
  useEffect(() => { if (canDraw) table.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [canDraw]);
  const pen = usePen({
    drawing,
    send,
    color: sketch.colors[myId],
    size: PEN_SIZE,
    disabled: !canDraw || !connected,
    onEnd: () => {
      setSentAttempt(turns.attempt);
      send('end-stroke');
    },
  });
  return (
    <div ref={table} className="sketch-table">
      {room.gameState === 'IN_GAME' && (
        <TurnBar game={room.game} isMine={isMine} mark={renderMark(room.game, turns.currentId)} done={t('sketch.turn.done')}>
          {isMine ? t(sketch.isRetry ? 'sketch.turn.retry' : 'sketch.turn.mine') : t('sketch.turn.other', { name: drawer?.name })}
        </TurnBar>
      )}
      <LivePaper
        drawing={drawing} label={t('sketch.drawing')} emptyText={canDraw && t('sketch.turn.hint')}
        className={canDraw ? 'active' : ''} {...pen}
      />
      {phase === 'TURNS' && <TurnOrder room={room} renderMark={renderMark} />}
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
        NOBODY: 'spy.over.nobodyWins',
        ALL_BLANK: 'sketch.allBlank',
        ALL_DIFFERENT: 'sketch.allDifferent',
      }}
      renderCard={(card) => <SecretWord card={card} />}
      renderSettings={(settings, onChange) => <WordSettings settings={settings} onChange={onChange} />}
      renderTable={(room, props) => <Table room={room} drawing={drawing} {...props} />}
      renderMark={renderMark}
    />
  );
};

export default SketchSpyGame;

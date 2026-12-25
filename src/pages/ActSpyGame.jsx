import React, { useEffect, useRef } from 'react';
import SpyRoom from '../components/SpyRoom';
import { SecretCard, TurnBar, TurnOrder } from '../components/SpyTurns';
import { useTranslation } from '../contexts/LanguageContext';
import { useWakeLock } from '../hooks/useWakeLock';
import { playDone, unlockSound } from '../utils/sound';
import './ActSpyGame.css';

const Scene = ({ card }) => {
  const { t } = useTranslation();
  const isBlank = card.type === 'BLANK';
  return (
    <SecretCard hint={t('act.card.peek')} note={t(isBlank ? 'act.card.blankNote' : 'act.card.scene')} onOpen={unlockSound}>
      {isBlank ? t('act.card.blank') : card.word}
    </SecretCard>
  );
};

const Stage = ({ room, myId, connected, send }) => {
  const { t } = useTranslation();
  const { game } = room;
  const isActing = game.phase === 'TURNS';
  const isMine = isActing && game.turns.currentId === myId;
  const isHost = room.players.find(p => p.userId === myId)?.isHost;
  const performer = room.players.find(p => p.userId === game.turns.currentId);
  useWakeLock(isActing);

  // Whoever is acting does not look at the phone, so it tells them that time is up.
  const wasMine = useRef(false);
  const hasEnded = useRef(false);
  useEffect(() => {
    if (wasMine.current && !isMine && !hasEnded.current) playDone();
    wasMine.current = isMine;
    hasEnded.current = false;
  }, [isMine]);
  const end = () => {
    hasEnded.current = true;
    send('end-turn');
  };

  return (
    <div className="act-stage">
      <TurnBar game={game} isMine={isMine} done={t('act.done')}>
        {isMine ? t('act.mine') : t('act.other', { name: performer?.name })}
      </TurnBar>
      {isMine && <button type="button" className="btn btn-primary btn-lg" disabled={!connected} onClick={end}>{t('act.end')}</button>}
      {isActing && !isMine && isHost && performer?.isDisconnected && (
        <button type="button" className="btn btn-secondary" disabled={!connected} onClick={() => send('end-turn')}>
          {t('act.skip', { name: performer.name })}
        </button>
      )}
      {isActing && <TurnOrder room={room} />}
    </div>
  );
};

const ActSpyGame = () => {
  const { t, lang } = useTranslation();
  return (
    <SpyRoom
      gameType="act"
      icon="🎭"
      badge={`🎭 ${t('act.badge')}`}
      rules={t('act.rules')}
      hostSettings={{ wordbankLanguage: lang }}
      surpriseHint={t('act.surpriseHint')}
      texts={{
        vote: 'act.voteHeading',
        nextRound: 'act.nextRound',
        word: 'act.sceneLabel',
        noWord: 'act.noScene',
        NOBODY: 'spy.over.nobodyWins',
        ALL_BLANK: 'act.allBlank',
        ALL_DIFFERENT: 'act.allDifferent',
      }}
      renderCard={(card) => <Scene card={card} />}
      renderTable={(room, props) => room.gameState === 'IN_GAME' && <Stage room={room} {...props} />}
    />
  );
};

export default ActSpyGame;

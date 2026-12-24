import React, { useEffect, useMemo, useState } from 'react';
import {
  AgainButton, byScore, CameraGamePage, CameraStage, PlayerChips, Scoreboard, StartPanel, WinnerHeading
} from '../components/CameraGame';
import { useTranslation } from '../contexts/LanguageContext';
import { useCamera } from '../hooks/useCamera';
import { useGameRoom } from '../hooks/useGameRoom';
import { watchColor } from '../hunt/watchColor';
import { huntSocket } from '../utils/socket';
import { playDone, playWaiting } from '../utils/sound';
import './HuntGame.css';

const ROUND_OPTIONS = [3, 5, 10];
const STEPS = ['target', 'aim', 'points', 'fair'];

const byMatch = (players) => [...players].sort((a, b) => (b.shot?.match ?? -1) - (a.shot?.match ?? -1));

const HuntRoom = ({ user, room, shot, connected, send, onLeave }) => {
  const { t } = useTranslation();
  const camera = useCamera({ connected, send });
  const [seen, setSeen] = useState(null); // The colour behind the crosshair
  const [rounds, setRounds] = useState(5);

  const me = room.players.find(p => p.userId === user.id);
  const { phase, target } = room;
  const isAiming = phase === 'SEARCH' || phase === 'LOBBY';
  const myShot = shot?.target === target ? shot : null; // The last one may be from an earlier round

  useEffect(
    () => (camera.isOn && isAiming ? watchColor(camera.videoRef.current, setSeen) : undefined),
    [camera.isOn, camera.videoRef, isAiming]
  );

  const shoot = () => {
    navigator.vibrate?.(40);
    send('shoot', { color: seen });
  };

  const isWinner = phase === 'RESULT' && me.shot !== null && byMatch(room.players)[0].shot.match === me.shot.match;
  useEffect(() => { if (phase === 'SEARCH') playWaiting(); }, [phase, target]);
  useEffect(() => { if (isWinner) playDone(); }, [isWinner]);

  const renderPanel = () => {
    if (phase === 'LOBBY') {
      return (
        <StartPanel
          room={room} myId={user.id} hint={t('hunt.warmUp')}
          options={ROUND_OPTIONS} option={rounds} onOption={setRounds} labelOf={count => t('hunt.rounds', { count })}
          canStart={connected && me.isReady} onStart={() => send('start', { rounds })}
        />
      );
    }
    if (phase === 'SEARCH') {
      return (
        <div className="cam-controls">
          <p role="status">
            {myShot
              ? t('hunt.myShots', { latest: myShot.latest.match, best: myShot.best.match })
              : t('hunt.aim')}
          </p>
          <button className="hunt-shutter" aria-label={t('hunt.shoot')} disabled={!connected || !seen} onClick={shoot}>
            <i style={{ background: seen || '#fff' }} />
          </button>
          <PlayerChips players={room.players} myId={user.id} isDone={p => p.hasShot} />
        </div>
      );
    }
    if (phase === 'RESULT') {
      const ranked = byMatch(room.players);
      return (
        <div className="cam-sheet glass-card">
          <h2>{ranked[0].shot ? t('hunt.closest', { name: ranked[0].name, match: ranked[0].shot.match }) : t('hunt.nobody')}</h2>
          <div className="hunt-reveal" style={{ background: target }}>{t('hunt.target')}</div>
          <Scoreboard
            players={ranked} myId={user.id}
            before={p => (
              <>
                <i className="hunt-swatch" style={{ background: p.shot?.color || 'transparent' }} />
                <b>{p.shot ? `+${p.shot.match}` : '–'}</b>
              </>
            )}
          />
        </div>
      );
    }
    return (
      <div className="cam-sheet glass-card">
        <WinnerHeading players={room.players} />
        <Scoreboard players={byScore(room.players)} myId={user.id} />
        <AgainButton isHost={me.isHost} send={send} />
      </div>
    );
  };

  return (
    <CameraStage
      game="hunt" steps={STEPS} room={room} myId={user.id} camera={camera} connected={connected} onLeave={onLeave}
      title={room.round > 0 && phase !== 'OVER' ? t('hunt.round', { round: room.round, rounds: room.rounds }) : room.gameCode}
    >
      {isAiming && <i className="hunt-crosshair" style={{ '--color': seen || '#fff' }} />}
      {phase === 'SEARCH' && (
        <div className="hunt-target" style={{ background: target }}>
          <span>{t('hunt.find')}</span>
          {myShot && <div style={{ background: myShot.best.color }}>{t('hunt.myBest')}</div>}
        </div>
      )}
      {renderPanel()}
    </CameraStage>
  );
};

const HuntGame = () => {
  const { t } = useTranslation();
  const [shot, setShot] = useState(null); // { target, latest: { color, match }, best }
  const game = useGameRoom(useMemo(() => ({
    socket: huntSocket,
    cookie: 'active_room_code_hunt',
    listeners: { shot: payload => setShot(payload) },
  }), []));
  const { user, room, connected, send, leaveRoom } = game;

  return (
    <CameraGamePage icon="🎯" badge={t('hunt.badge')} game={game}>
      {room && (
        <HuntRoom key={room.gameCode} user={user} room={room} shot={shot} connected={connected} send={send} onLeave={leaveRoom} />
      )}
    </CameraGamePage>
  );
};

export default HuntGame;

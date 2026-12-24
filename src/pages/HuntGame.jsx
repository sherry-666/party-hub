import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import Countdown from '../components/Countdown';
import { JoinInput, Menu, Modal, NameInput } from '../components/SpyRoom';
import { useTranslation } from '../contexts/LanguageContext';
import { useGameRoom } from '../hooks/useGameRoom';
import { useWakeLock } from '../hooks/useWakeLock';
import { openCamera, watchColor } from '../hunt/camera';
import { huntSocket } from '../utils/socket';
import { playDone, playWaiting, unlockSound } from '../utils/sound';
import './HuntGame.css';

const ROUND_OPTIONS = [3, 5, 10];

const byScore = (players) => [...players].sort((a, b) => b.score - a.score);
const byMatch = (players) => [...players].sort((a, b) => (b.shot?.match ?? -1) - (a.shot?.match ?? -1));

const Swatch = ({ color, className = '' }) => (
  <i className={`hunt-swatch ${className}`} style={{ background: color || 'transparent' }} />
);

// During a round the mark says who has taken a shot, before that whose camera is on.
const PlayerChips = ({ room, myId }) => {
  const { t } = useTranslation();
  return (
    <div className="hunt-players">
      {room.players.map(p => (
        <span key={p.userId} className={`hunt-chip ${p.isOnline ? '' : 'offline'}`}>
          {p.isHost && '👑 '}{p.name}{p.userId === myId && ` ${t('spy.game.me')}`} {(room.phase === 'SEARCH' ? p.hasShot : p.isReady) ? '✅' : '⏳'}
        </span>
      ))}
    </div>
  );
};

const Scoreboard = ({ players, myId, children }) => {
  const { t } = useTranslation();
  return (
    <ol className="hunt-scoreboard">
      {players.map(p => (
        <li key={p.userId}>
          {children?.(p)}
          <span className="hunt-name">{p.name}{p.userId === myId && ` ${t('spy.game.me')}`}</span>
          <span>{t('hunt.points', { count: p.score })}</span>
        </li>
      ))}
    </ol>
  );
};

// Before the camera is on: the room code, who is here, and the button that asks for the
// camera.
const Lobby = ({ room, myId, isStarting, errorCode, onStart, onLeave }) => {
  const { t } = useTranslation();
  return (
    <div className="waiting-container">
      <div className="room-header glass-card">
        <div className="code-display">
          <span>{t('spy.waiting.roomCodeLabel')}</span>
          <h3>{room.gameCode}</h3>
        </div>
        <div className="player-stats">{t('spy.waiting.playersJoined', { count: room.players.length })}</div>
      </div>
      <PlayerChips room={room} myId={myId} />
      <div className="hunt-intro glass-card">
        {errorCode && <p className="hunt-error" role="alert">{t(`hunt.cameraErrors.${errorCode}`)}</p>}
        <button className="btn btn-primary btn-lg" disabled={isStarting} onClick={onStart}>
          {t(isStarting ? 'hunt.lobby.starting' : 'hunt.lobby.openCamera')}
        </button>
        <p>{t('hunt.lobby.solo')}</p>
        <h3>{t('hunt.lobby.heading')}</h3>
        <ol>
          {['target', 'aim', 'points', 'fair'].map(step => <li key={step}>{t(`hunt.lobby.${step}`)}</li>)}
        </ol>
        <p className="hunt-small">{t('hunt.lobby.privacy')}</p>
      </div>
      <button className="btn btn-secondary btn-sm" onClick={onLeave}>{t('spy.waiting.leaveRoom')}</button>
    </div>
  );
};

const HuntRoom = ({ user, room, shot, connected, send, onLeave }) => {
  const { t } = useTranslation();
  const videoRef = useRef(null);
  const [camera, setCamera] = useState({ status: 'OFF' }); // OFF (errorCode) | STARTING | ON (close)
  const [seen, setSeen] = useState(null); // The colour behind the crosshair
  const [rounds, setRounds] = useState(5);

  const me = room.players.find(p => p.userId === user.id);
  const { phase, target } = room;
  const isOn = camera.status === 'ON';
  const isAiming = phase === 'SEARCH' || phase === 'LOBBY';
  const myShot = shot?.target === target ? shot : null; // The last one may be from an earlier round

  const start = async () => {
    unlockSound();
    setCamera({ status: 'STARTING' });
    try {
      const close = await openCamera(videoRef.current, () => setCamera({ status: 'OFF', errorCode: 'CAMERA' }));
      if (isMounted.current) setCamera({ status: 'ON', close });
      else close();
    } catch (error) {
      setCamera({ status: 'OFF', errorCode: error.code || 'CAMERA' });
      send('progress', { step: `camera failed: ${error.code || error.message}` });
    }
  };

  const isMounted = useRef(true); // The room can be left while the phone still asks for permission
  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);
  useEffect(() => camera.close, [camera]); // Turns it off when it is replaced or the room is left
  useWakeLock(isOn);
  // A reloaded page is still seated on the server, but its camera is off.
  useEffect(() => { if (connected) send('ready', { isReady: isOn }); }, [connected, isOn, send]);

  useEffect(() => (isOn && isAiming ? watchColor(videoRef.current, setSeen) : undefined), [isOn, isAiming]);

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
        <div className="hunt-sheet glass-card">
          <PlayerChips room={room} myId={user.id} />
          <p>{t('hunt.warmUp')}</p>
          {me.isHost ? (
            <>
              <div className="hunt-rounds">
                {ROUND_OPTIONS.map(option => (
                  <button
                    key={option} className={`btn btn-sm ${option === rounds ? 'btn-primary' : 'btn-secondary'}`}
                    aria-pressed={option === rounds} onClick={() => setRounds(option)}
                  >
                    {t('hunt.rounds', { count: option })}
                  </button>
                ))}
              </div>
              <button className="btn btn-primary btn-lg" disabled={!connected || !me.isReady} onClick={() => send('start', { rounds })}>
                {t('hunt.start')}
              </button>
            </>
          ) : <p>{t('spy.waiting.waitingHost')}</p>}
        </div>
      );
    }
    if (phase === 'SEARCH') {
      return (
        <div className="hunt-shooting">
          <p role="status">
            {myShot
              ? t('hunt.myShots', { latest: myShot.latest.match, best: myShot.best.match })
              : t('hunt.aim')}
          </p>
          <button className="hunt-shutter" aria-label={t('hunt.shoot')} disabled={!connected || !seen} onClick={shoot}>
            <i style={{ background: seen || '#fff' }} />
          </button>
          <PlayerChips room={room} myId={user.id} />
        </div>
      );
    }
    if (phase === 'RESULT') {
      const ranked = byMatch(room.players);
      return (
        <div className="hunt-sheet glass-card">
          <h2>{ranked[0].shot ? t('hunt.closest', { name: ranked[0].name, match: ranked[0].shot.match }) : t('hunt.nobody')}</h2>
          <div className="hunt-reveal" style={{ background: target }}>{t('hunt.target')}</div>
          <Scoreboard players={ranked} myId={user.id}>
            {p => <><Swatch color={p.shot?.color} /><b>{p.shot ? `+${p.shot.match}` : '–'}</b></>}
          </Scoreboard>
        </div>
      );
    }
    const [best, second] = byScore(room.players);
    return (
      <div className="hunt-sheet glass-card">
        <h2>🏆 {!second
          ? t('hunt.total', { count: best.score })
          : second.score === best.score ? t('hunt.tie') : t('hunt.winner', { name: best.name })}</h2>
        <Scoreboard players={byScore(room.players)} myId={user.id} />
        {me.isHost
          ? <button className="btn btn-primary" onClick={() => send('again')}>{t('spy.over.playAgain')}</button>
          : <p>{t('spy.over.waitingHost')}</p>}
      </div>
    );
  };

  return (
    <>
      {!isOn && (
        <Lobby
          room={room} myId={user.id} isStarting={camera.status === 'STARTING'} errorCode={camera.errorCode}
          onStart={start} onLeave={onLeave}
        />
      )}
      <div className={`hunt-camera ${isOn ? '' : 'hidden'}`}>
        <video ref={videoRef} playsInline muted />
        {isOn && (
          <>
            {isAiming && <i className="hunt-crosshair" style={{ '--color': seen || '#fff' }} />}
            <div className="hunt-top">
              <button className="btn btn-secondary btn-sm" aria-label={t('spy.waiting.leaveRoom')} onClick={onLeave}>✕</button>
              <span className="hunt-code">
                {phase === 'LOBBY' || phase === 'OVER' ? room.gameCode : t('hunt.round', { round: room.round, rounds: room.rounds })}
              </span>
              {!connected && <span className="hunt-error">{t('spy.connecting')}</span>}
              {room.endsAt !== null && <Countdown className="hunt-timer" endsAt={room.endsAt} />}
            </div>
            {phase === 'SEARCH' && (
              <div className="hunt-target" style={{ background: target }}>
                <span>{t('hunt.find')}</span>
                {myShot && <div style={{ background: myShot.best.color }}>{t('hunt.myBest')}</div>}
              </div>
            )}
            {renderPanel()}
          </>
        )}
      </div>
    </>
  );
};

const HuntGame = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [shot, setShot] = useState(null); // { target, latest: { color, match }, best }
  const { user, room, connected, errorKey, send, clearError, confirmName, hostRoom, joinRoom, leaveRoom } = useGameRoom(
    useMemo(() => ({
      socket: huntSocket,
      cookie: 'active_room_code_hunt',
      listeners: { shot: payload => setShot(payload) },
    }), [])
  );
  const [isJoining, setIsJoining] = useState(false);

  useEffect(() => { if (room) setIsJoining(false); }, [room]);

  const renderScreen = () => {
    if (!user) return <NameInput icon="🎯" onConfirm={confirmName} />;
    if (room) {
      return (
        <HuntRoom key={room.gameCode} user={user} room={room} shot={shot} connected={connected} send={send} onLeave={leaveRoom} />
      );
    }
    return isJoining
      ? <JoinInput onBack={() => setIsJoining(false)} onJoin={joinRoom} />
      : <Menu onHost={hostRoom} onJoin={() => setIsJoining(true)} />;
  };

  return (
    <div className="spy-container">
      <nav className="game-nav">
        <button className="btn btn-secondary" onClick={() => navigate('/')}>{t('spy.nav.exit')}</button>
        <div className="game-badge glass-card">🎯 {t('hunt.badge')}</div>
      </nav>
      {user && !connected && <div className="connection-banner" role="status">{t('spy.connecting')}</div>}
      <main className="game-layout">{renderScreen()}</main>
      <AnimatePresence>
        {errorKey && (
          <Modal key="error">
            <h3>{t('common.error')}</h3>
            <p>{t(errorKey)}</p>
            <div className="modal-actions">
              <button className="btn btn-primary" onClick={clearError}>{t('common.confirm')}</button>
            </div>
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
};

export default HuntGame;

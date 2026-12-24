import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { useTranslation } from '../contexts/LanguageContext';
import Countdown from './Countdown';
import { JoinInput, Menu, Modal, NameInput } from './SpyRoom';
import './CameraGame.css';

// What the games share in which everyone looks at the room through their phone's camera.

export const byScore = (players) => [...players].sort((a, b) => b.score - a.score);

const PlayerName = ({ player, myId }) => {
  const { t } = useTranslation();
  return <>{player.name}{player.userId === myId && ` ${t('spy.game.me')}`}</>;
};

export const PlayerChips = ({ players, myId, before, isDone = p => p.isReady }) => (
  <div className="cam-players">
    {players.map(p => (
      <span key={p.userId} className={`cam-chip ${p.isOnline ? '' : 'offline'}`}>
        {before?.(p)}{p.isHost && '👑 '}<PlayerName player={p} myId={myId} /> {isDone(p) ? '✅' : '⏳'}
      </span>
    ))}
  </div>
);

export const Scoreboard = ({ players, myId, before, after }) => {
  const { t } = useTranslation();
  return (
    <ol className="cam-scoreboard">
      {players.map(p => (
        <li key={p.userId}>
          <div>
            {before?.(p)}
            <span className="cam-name"><PlayerName player={p} myId={myId} /></span>
            <span>{t('camera.points', { count: p.score })}</span>
          </div>
          {after?.(p)}
        </li>
      ))}
    </ol>
  );
};

export const WinnerHeading = ({ players }) => {
  const { t } = useTranslation();
  const [best, second] = byScore(players);
  if (!second) return <h2>🏆 {t('camera.total', { count: best.score })}</h2>;
  return <h2>🏆 {second.score === best.score ? t('camera.tie') : t('camera.winner', { name: best.name })}</h2>;
};

export const AgainButton = ({ isHost, send }) => {
  const { t } = useTranslation();
  return isHost
    ? <button className="btn btn-primary" onClick={() => send('again')}>{t('spy.over.playAgain')}</button>
    : <p>{t('spy.over.waitingHost')}</p>;
};

// With the camera on: try it out, pick how long to play, and start.
export const StartPanel = ({ room, myId, before, hint, options, option, onOption, labelOf, canStart, onStart, children }) => {
  const { t } = useTranslation();
  return (
    <div className="cam-sheet glass-card">
      <PlayerChips players={room.players} myId={myId} before={before} />
      {children}
      <p>{hint}</p>
      {room.players.find(p => p.userId === myId).isHost ? (
        <>
          <div className="cam-options">
            {options.map(value => (
              <button
                key={value} className={`btn btn-sm ${value === option ? 'btn-primary' : 'btn-secondary'}`}
                aria-pressed={value === option} onClick={() => onOption(value)}
              >
                {labelOf(value)}
              </button>
            ))}
          </div>
          <button className="btn btn-primary btn-lg" disabled={!canStart} onClick={onStart}>{t('camera.play')}</button>
        </>
      ) : <p>{t('spy.waiting.waitingHost')}</p>}
    </div>
  );
};

// Before the camera is on: the room code, who is here, how to play (the texts in
// `${game}.steps`), and the button that asks for the camera.
const Lobby = ({ game, steps, room, myId, camera, onOpen, onLeave }) => {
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
      <PlayerChips players={room.players} myId={myId} />
      <div className="cam-intro glass-card">
        {camera.errorCode && <p className="cam-error" role="alert">{t(`camera.errors.${camera.errorCode}`)}</p>}
        <button className="btn btn-primary btn-lg" disabled={camera.isStarting} onClick={onOpen}>
          {t(camera.isStarting ? 'camera.starting' : 'camera.open')}
        </button>
        <p>{t(`${game}.solo`)}</p>
        <h3>{t('camera.howTo')}</h3>
        <ol>{steps.map(step => <li key={step}>{t(`${game}.steps.${step}`)}</li>)}</ol>
        <p className="cam-small">{t(`${game}.privacy`)}</p>
      </div>
      <button className="btn btn-secondary btn-sm" onClick={onLeave}>{t('spy.waiting.leaveRoom')}</button>
    </div>
  );
};

// The camera picture over the whole screen with `children` on top, or the lobby as long
// as the camera is off. `camera` comes from useCamera, `zoom` enlarges its middle.
export const CameraStage = ({
  game, steps, room, myId, camera, connected, title, zoom = 1, onOpen = () => camera.start(), onLeave, children
}) => {
  const { t } = useTranslation();
  const isShown = camera.isOn || camera.isSwitching;
  return (
    <>
      {!isShown && <Lobby game={game} steps={steps} room={room} myId={myId} camera={camera} onOpen={onOpen} onLeave={onLeave} />}
      <div className={`cam-stage ${isShown ? '' : 'hidden'}`}>
        <video
          ref={camera.videoRef} playsInline muted
          style={{ transform: camera.isReady ? `scale(${zoom})` : 'scaleX(-1)' }} // A selfie looks right like in a mirror
        />
        {isShown && (
          <>
            {camera.isOn ? children : <div className="cam-controls">{t('camera.starting')}</div>}
            <div className="cam-top">
              <button className="btn btn-secondary btn-sm" aria-label={t('spy.waiting.leaveRoom')} onClick={onLeave}>✕</button>
              <span className="cam-title">{title}</span>
              {!connected && <span className="cam-error">{t('spy.connecting')}</span>}
              {room.endsAt !== null && <Countdown className="cam-timer" endsAt={room.endsAt} />}
            </div>
          </>
        )}
      </div>
    </>
  );
};

// The page around a room: name, menu, joining and error messages. `game` comes from
// useGameRoom, `children` renders the room.
export const CameraGamePage = ({ icon, badge, game, children }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, room, connected, errorKey, clearError, confirmName, hostRoom, joinRoom } = game;
  const [isJoining, setIsJoining] = useState(false);

  useEffect(() => { if (room) setIsJoining(false); }, [room]);

  const renderScreen = () => {
    if (!user) return <NameInput icon={icon} onConfirm={confirmName} />;
    if (room) return children;
    return isJoining
      ? <JoinInput onBack={() => setIsJoining(false)} onJoin={joinRoom} />
      : <Menu onHost={hostRoom} onJoin={() => setIsJoining(true)} />;
  };

  return (
    <div className="spy-container">
      <nav className="game-nav">
        <button className="btn btn-secondary" onClick={() => navigate('/')}>{t('spy.nav.exit')}</button>
        <div className="game-badge glass-card">{icon} {badge}</div>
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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AgainButton, byScore, CameraGamePage, CameraStage, Scoreboard, StartPanel, WinnerHeading
} from '../components/CameraGame';
import { useTranslation } from '../contexts/LanguageContext';
import { useCamera } from '../hooks/useCamera';
import { useGameRoom } from '../hooks/useGameRoom';
import { loadDetector } from '../shootout/detector';
import { createScope, RELOAD_MS } from '../shootout/scope';
import { shootoutSocket } from '../utils/socket';
import { playDone, playShot, playWaiting } from '../utils/sound';
import './ShootoutGame.css';

const MINUTE_OPTIONS = [1, 2, 3];
const STEPS = ['aim', 'fire', 'dodge', 'fair'];
const CAMERA_SIZE = { width: { ideal: 1920 }, height: { ideal: 1080 } }; // Faces are small from across the room

// data: the bytes of a JPEG, as a Blob or as they came from the server
const Photo = ({ data }) => {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    const objectUrl = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [data]);
  return url && <img src={url} alt="" />;
};

const ShootoutRoom = ({ user, room, photos, connected, send, onLeave }) => {
  const { t } = useTranslation();
  const camera = useCamera({ connected, send, load: loadDetector, size: CAMERA_SIZE });
  const ringRef = useRef(null);
  const scope = useRef(null);
  const [isLocked, setIsLocked] = useState(false); // A face is in the scope
  const [shot, setShot] = useState(null); // The last one: { id, photo (null for a miss) }
  const [isReloading, setIsReloading] = useState(false);
  const [minutes, setMinutes] = useState(2);

  const me = room.players.find(p => p.userId === user.id);
  const { phase } = room;
  const hasScope = camera.isOn && phase !== 'OVER';

  useEffect(() => { loadDetector().catch(() => {}); }, []); // Several megabytes, so start early
  useEffect(() => {
    if (!hasScope) return undefined;
    scope.current = createScope(camera.videoRef.current, ringRef.current, camera.loaded, setIsLocked);
    return () => scope.current.stop();
  }, [hasScope, camera.videoRef, camera.loaded]);

  useEffect(() => {
    setShot(null);
    if (phase === 'PLAYING') playWaiting();
  }, [phase]);
  useEffect(() => {
    if (!isReloading) return undefined;
    const timer = setTimeout(() => setIsReloading(false), RELOAD_MS);
    return () => clearTimeout(timer);
  }, [isReloading]);

  const fire = async () => {
    if (isReloading) return;
    setIsReloading(true);
    playShot();
    const photo = await scope.current.fire();
    setShot({ id: Date.now(), photo });
    if (!photo) return;
    navigator.vibrate?.(120);
    playDone();
    if (phase === 'PLAYING') send('hit', { photo }); // Before that it is only practice
  };

  const fireButton = (
    <button
      className={`shoot-fire ${isReloading ? 'reloading' : ''}`} style={{ '--reload': `${RELOAD_MS}ms` }}
      disabled={!connected} onPointerDown={fire}
    >
      {t('shootout.fire')}
    </button>
  );

  const renderPanel = () => {
    if (phase === 'LOBBY') {
      return (
        <>
          <div className="shoot-practice">{fireButton}</div>
          <StartPanel
            room={room} myId={user.id} hint={t('shootout.warmUp')}
            options={MINUTE_OPTIONS} option={minutes} onOption={setMinutes} labelOf={count => t('shootout.minutes', { count })}
            canStart={connected && me.isReady} onStart={() => send('start', { minutes })}
          />
        </>
      );
    }
    if (phase === 'HEAD_START') return <div className="cam-controls"><h2>{t('shootout.headStart')}</h2></div>;
    if (phase === 'PLAYING') {
      return (
        <div className="cam-controls">
          {fireButton}
          <div className="cam-players">
            {byScore(room.players).map(p => (
              <span key={p.userId} className={`cam-chip ${p.userId === user.id ? 'shoot-me' : ''}`}>{p.name} {p.score}</span>
            ))}
          </div>
        </div>
      );
    }
    return (
      <div className="cam-sheet shoot-over glass-card">
        <WinnerHeading players={room.players} />
        <Scoreboard
          players={byScore(room.players)} myId={user.id}
          after={p => p.score > 0 && (
            <div className="shoot-photos">{photos[p.userId]?.map((photo, i) => <Photo key={i} data={photo} />)}</div>
          )}
        />
        <AgainButton isHost={me.isHost} send={send} />
      </div>
    );
  };

  return (
    <CameraStage
      game="shootout" steps={STEPS} room={room} myId={user.id} camera={camera} connected={connected} onLeave={onLeave}
      title={phase === 'LOBBY' || phase === 'OVER' ? room.gameCode : t('camera.points', { count: me.score })}
    >
      {hasScope && (
        <div ref={ringRef} className={`shoot-scope ${isLocked ? 'locked' : ''}`} />
      )}
      {hasScope && shot && (
        <div key={shot.id} className={`shoot-shot ${shot.photo ? 'hit' : ''}`} role="status">
          {shot.photo && <Photo data={shot.photo} />}
          {t(shot.photo ? 'shootout.hit' : 'shootout.miss')}
        </div>
      )}
      {renderPanel()}
    </CameraStage>
  );
};

const ShootoutGame = () => {
  const { t } = useTranslation();
  const [photos, setPhotos] = useState({}); // userId -> JPEGs of the last round, sent when it is over
  const game = useGameRoom(useMemo(() => ({
    socket: shootoutSocket,
    cookie: 'active_room_code_shootout',
    onState: ({ phase }) => { if (phase === 'LOBBY') setPhotos({}); },
    listeners: { photos: ({ userId, photos: list }) => setPhotos(current => ({ ...current, [userId]: list })) },
  }), []));
  const { user, room, connected, send, leaveRoom } = game;

  return (
    <CameraGamePage icon="🔫" badge={t('shootout.badge')} game={game}>
      {room && (
        <ShootoutRoom
          key={room.gameCode} user={user} room={room} photos={photos} connected={connected} send={send} onLeave={leaveRoom}
        />
      )}
    </CameraGamePage>
  );
};

export default ShootoutGame;

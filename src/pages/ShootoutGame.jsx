import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AgainButton, byScore, CameraGamePage, CameraStage, Scoreboard, StartPanel, WinnerHeading
} from '../components/CameraGame';
import { useTranslation } from '../contexts/LanguageContext';
import { useCamera } from '../hooks/useCamera';
import { useGameRoom } from '../hooks/useGameRoom';
import { createGun } from '../shootout/gun';
import { loadRecognition } from '../shootout/recognition';
import { createScope } from '../shootout/scope';
import { takeSelfie } from '../shootout/selfie';
import WEAPONS from '../shootout/weapons.json';
import { shootoutSocket } from '../utils/socket';
import { playDone, playGotHit, playShot, playWaiting } from '../utils/sound';
import './ShootoutGame.css';

const MINUTE_OPTIONS = [1, 2, 3];
const STEPS = ['selfie', 'aim', 'points', 'judge', 'fair'];
const CAMERA_SIZE = { width: { ideal: 1920 }, height: { ideal: 1080 } }; // Faces are small from across the room
const TRIGGER_CHECK_MS = 30;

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

const Face = ({ photo }) => <span className="shoot-face">{photo ? <Photo data={photo} /> : '❔'}</span>;

// On the front camera: a photo to be recognized by
const SelfieScreen = ({ camera, send, onDone }) => {
  const { t } = useTranslation();
  const [progress, setProgress] = useState(null); // 0 to 1 while it is being taken
  const [hasFailed, setHasFailed] = useState(false);
  const isGone = useRef(false);
  useEffect(() => {
    isGone.current = false;
    return () => { isGone.current = true; };
  }, []);

  const take = async () => {
    setHasFailed(false);
    setProgress(0);
    const selfie = await takeSelfie({
      video: camera.videoRef.current, recognition: camera.loaded, onProgress: setProgress, isCancelled: () => isGone.current
    });
    if (isGone.current) return;
    setProgress(null);
    if (!selfie) {
      setHasFailed(true);
      return;
    }
    send('selfie', selfie);
    playDone();
    onDone();
  };

  return (
    <>
      <div className="shoot-mirror" style={{ '--progress': progress || 0 }} />
      <div className="cam-sheet glass-card">
        {hasFailed && <p className="cam-error" role="alert">{t('shootout.selfie.failed')}</p>}
        <p role="status">{t(progress === null ? 'shootout.selfie.hint' : 'shootout.selfie.turn')}</p>
        <button className="btn btn-primary btn-lg" disabled={progress !== null} onClick={take}>{t('shootout.selfie.take')}</button>
        <button className="btn btn-secondary btn-sm" onClick={onDone}>{t('shootout.selfie.skip')}</button>
      </div>
    </>
  );
};

const ZoomButtons = ({ zooms, zoom, onChange }) => {
  const { t } = useTranslation();
  return (
    <div className="shoot-zooms" role="group" aria-label={t('shootout.zoom')}>
      {zooms.map(value => (
        <button key={value} className={value === zoom ? 'chosen' : ''} aria-pressed={value === zoom} onClick={() => onChange(value)}>
          {value}×
        </button>
      ))}
    </div>
  );
};

const WeaponButtons = ({ weapon, onChange, isSmall }) => {
  const { t } = useTranslation();
  return (
    <div className={`shoot-weapons ${isSmall ? 'small' : ''}`}>
      {WEAPONS.map(w => (
        <button
          key={w.id} className={w === weapon ? 'chosen' : ''} aria-pressed={w === weapon}
          aria-label={t(`shootout.weapons.${w.id}.name`)} onClick={() => onChange(w)}
        >
          <span>{w.icon}</span>{!isSmall && t(`shootout.weapons.${w.id}.name`)}
        </button>
      ))}
    </div>
  );
};

// Fires `weapon` when pressed, and goes on while it is held if the weapon can do that.
// `isEmpty`: it has to be loaded first. Needs a `key` that changes with the weapon.
const FireButton = ({ weapon, isEmpty, disabled, onFire }) => {
  const { t } = useTranslation();
  const gun = useRef(null);
  gun.current ||= createGun(weapon, isEmpty ? performance.now() : null);
  const [{ rounds, reloadsIn }, setStatus] = useState(() => gun.current.status(performance.now()));
  const [isHeld, setIsHeld] = useState(false);
  const latestOnFire = useRef(onFire);
  useEffect(() => { latestOnFire.current = onFire; });

  const shoot = () => {
    if (!gun.current.shoot(performance.now())) return;
    setStatus(gun.current.status(performance.now()));
    latestOnFire.current();
  };
  useEffect(() => {
    if (reloadsIn === 0) return undefined;
    const timer = setTimeout(() => setStatus(gun.current.status(performance.now() + 1)), reloadsIn);
    return () => clearTimeout(timer);
  }, [reloadsIn]);
  useEffect(() => {
    if (!isHeld || disabled) return undefined;
    const timer = setInterval(shoot, TRIGGER_CHECK_MS);
    return () => clearInterval(timer);
  }, [isHeld, disabled]);

  const press = (event) => {
    shoot();
    if (!weapon.isAutomatic) return;
    event.currentTarget.setPointerCapture(event.pointerId); // The finger may slide off
    setIsHeld(true);
  };
  const release = () => setIsHeld(false);

  return (
    <button
      className={`shoot-fire ${reloadsIn > 0 ? 'reloading' : ''}`} style={{ '--reload': `${reloadsIn}ms` }} disabled={disabled}
      onPointerDown={press} onPointerUp={release} onPointerCancel={release} onContextMenu={e => e.preventDefault()}
    >
      {t(weapon.isAutomatic ? 'shootout.hold' : 'shootout.fire')}
      {weapon.magazine > 1 && <small>{rounds} / {weapon.magazine}</small>}
    </button>
  );
};

// For the host: who is on this photo?
const Judge = ({ hit, photo, players, selfies, onAssign }) => {
  const { t } = useTranslation();
  const shooter = players.find(p => p.userId === hit.shooterId);
  return (
    <div className="shoot-judge">
      {photo && <Photo data={photo} />}
      <div>
        <strong>{t('shootout.judge.who', { name: shooter?.name })}</strong>
        {players.filter(p => p !== shooter).map(p => (
          <button
            key={p.userId} className={`btn btn-sm ${p.userId === hit.targetId ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => onAssign(p.userId)}
          >
            <Face photo={selfies[p.userId]} /> {p.name}
          </button>
        ))}
        <button
          className={`btn btn-sm ${hit.verdict === 'INVALID' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => onAssign(null)}
        >
          ✕ {t('shootout.judge.invalid')}
        </button>
      </div>
    </div>
  );
};

const Results = ({ room, me, photos, selfies, send }) => {
  const { t } = useTranslation();
  const sheet = useRef(null);
  const [chosenId, setChosenId] = useState(null); // A photo the host wants to correct
  const { players, hits } = room;
  const open = hits.filter(h => h.verdict === 'OPEN');
  const judged = hits.find(h => h.id === chosenId) || open[0];

  const labelOf = ({ verdict, targetId }) => {
    if (verdict === 'OPEN') return '❔';
    if (verdict === 'INVALID') return `✕ ${t('shootout.judge.invalid')}`;
    return players.find(p => p.userId === targetId)?.name || '✓';
  };
  const choose = (hit) => {
    setChosenId(hit.id);
    sheet.current.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const assign = (targetId) => {
    send('assign', { hitId: judged.id, targetId });
    setChosenId(null);
  };

  return (
    <div ref={sheet} className="cam-sheet shoot-over glass-card">
      {open.length > 0
        ? <h2>{t(me.isHost ? 'shootout.judge.open' : 'shootout.judge.waiting', { count: open.length })}</h2>
        : <WinnerHeading players={players} />}
      {me.isHost && judged && players.length > 1 && (
        <Judge hit={judged} photo={photos[judged.id]} players={players} selfies={selfies} onAssign={assign} />
      )}
      <Scoreboard
        players={byScore(players)} myId={me.userId}
        before={p => <Face photo={selfies[p.userId]} />}
        after={p => (
          <>
            <p className="shoot-tally">{t('shootout.tally', { hits: p.hitCount, gotHit: p.gotHitCount })}</p>
            <div className="shoot-photos">
              {hits.filter(h => h.shooterId === p.userId && photos[h.id]).map(h => (
                <button
                  key={h.id} className={h.verdict === 'VALID' ? '' : 'uncounted'}
                  disabled={!me.isHost || players.length === 1} onClick={() => choose(h)}
                >
                  <Photo data={photos[h.id]} />
                  {h.verdict === 'VALID' && <b>+{h.points}</b>}
                  <span>{labelOf(h)}</span>
                </button>
              ))}
            </div>
          </>
        )}
      />
      {me.isHost && players.length > 1 && hits.length > 0 && <p className="cam-small">{t('shootout.judge.correct')}</p>}
      <AgainButton isHost={me.isHost} send={send} />
    </div>
  );
};

const ShootoutRoom = ({ user, room, photos, selfies, caught, gotHit, connected, send, onLeave }) => {
  const { t } = useTranslation();
  const camera = useCamera({ connected, send, load: loadRecognition, size: CAMERA_SIZE });
  const ringRef = useRef(null);
  const scope = useRef(null);
  const [isLocked, setIsLocked] = useState(false); // A face is in the scope
  const [shot, setShot] = useState(null); // The last one: { id, photo (null for a miss) }
  const [weapon, setWeapon] = useState(WEAPONS[0]);
  const [zoom, setZoom] = useState(WEAPONS[0].zooms[0]);
  const [cameraZoom, setCameraZoom] = useState(1); // How much of that the camera does itself
  const [isDrawing, setIsDrawing] = useState(false); // Changed the weapon during the round
  const [minutes, setMinutes] = useState(2);

  const me = room.players.find(p => p.userId === user.id);
  const { phase } = room;
  const hasScope = camera.isReady && phase !== 'OVER';
  const enlargement = zoom / cameraZoom;

  useEffect(() => { loadRecognition().catch(() => {}); }, []); // Several megabytes, so start early
  useEffect(() => {
    if (!hasScope) return undefined;
    let isCurrent = true;
    camera.zoomTo(zoom).then(reached => { if (isCurrent) setCameraZoom(reached); });
    return () => { isCurrent = false; };
  }, [hasScope, zoom, camera.zoomTo]);
  useEffect(() => {
    if (!hasScope) return undefined;
    scope.current = createScope({
      video: camera.videoRef.current,
      ring: ringRef.current,
      zoom: enlargement,
      catchesAll: weapon.catchesAll,
      recognition: camera.loaded,
      onAim: setIsLocked
    });
    return () => scope.current.stop();
  }, [hasScope, weapon, enlargement, camera.videoRef, camera.loaded]);

  useEffect(() => {
    setShot(null);
    setIsDrawing(false);
    if (phase === 'PLAYING') playWaiting();
  }, [phase]);

  const changeWeapon = (next) => {
    if (next === weapon) return;
    setWeapon(next);
    setZoom(next.zooms[0]);
    setIsDrawing(phase === 'PLAYING');
  };

  const fire = async () => {
    playShot();
    const id = Date.now();
    const faces = await scope.current.fire();
    setShot({ id, photo: faces[0]?.photo });
    if (faces.length === 0) return;
    navigator.vibrate?.(60);
    playDone();
    send('hit', { shotId: id, weapon: weapon.id, faces }); // Before the round it is only practice
  };

  // Who it was, as soon as the server has told
  const shotText = () => {
    if (!shot) return t('shootout.warmUp');
    if (!shot.photo) return t('shootout.miss');
    if (caught?.shotId !== shot.id || room.players.length === 1) return t('shootout.hit');
    const names = room.players.filter(p => p !== me && caught.targetIds.includes(p.userId)).map(p => p.name);
    if (names.length > 0 && caught.targetIds.includes(null)) names.push('❔');
    if (names.length > 0) return t('shootout.hitWho', { name: names.join(' + ') });
    return t(caught.targetIds.includes(me.userId) ? 'shootout.hitMyself' : 'shootout.hitUnknown');
  };

  const fireButton = (
    <FireButton
      key={`${weapon.id} ${phase}`} weapon={weapon} isEmpty={isDrawing} disabled={!connected} onFire={fire}
    />
  );
  const zoomButtons = weapon.zooms.length > 1 && <ZoomButtons zooms={weapon.zooms} zoom={zoom} onChange={setZoom} />;
  const face = p => <Face photo={selfies[p.userId]} />;

  const renderPanel = () => {
    if (!camera.isReady) return <SelfieScreen camera={camera} send={send} onDone={() => camera.start()} />;
    if (phase === 'LOBBY') {
      return (
        <>
          <div className="shoot-practice">
            <button className="btn btn-secondary btn-sm" onClick={() => camera.start('user')}>
              🤳 {t(me.hasSelfie ? 'shootout.selfie.again' : 'shootout.selfie.missing')}
            </button>
            <div>{fireButton}{zoomButtons}</div>
          </div>
          <StartPanel
            room={room} myId={user.id} before={face} hint={t(`shootout.weapons.${weapon.id}.about`)}
            options={MINUTE_OPTIONS} option={minutes} onOption={setMinutes} labelOf={count => t('shootout.minutes', { count })}
            canStart={connected && me.isReady} onStart={() => send('start', { minutes })}
          >
            <WeaponButtons weapon={weapon} onChange={changeWeapon} />
          </StartPanel>
        </>
      );
    }
    if (phase === 'OVER') return <Results room={room} me={me} photos={photos} selfies={selfies} send={send} />;
    return (
      <>
        <WeaponButtons weapon={weapon} onChange={changeWeapon} isSmall />
        {zoomButtons}
        <div className="cam-controls">
          {phase === 'HEAD_START' ? <h2>{t('shootout.headStart')}</h2> : fireButton}
          <div className="cam-players">
            {byScore(room.players).map(p => (
              <span key={p.userId} className={`cam-chip ${p === me ? 'shoot-me' : ''}`}>{p.name} {p.score}</span>
            ))}
          </div>
        </div>
      </>
    );
  };

  return (
    <CameraStage
      game="shootout" steps={STEPS} room={room} myId={user.id} camera={camera} connected={connected} onLeave={onLeave}
      zoom={hasScope ? enlargement : 1} onOpen={() => camera.start(me.hasSelfie ? 'environment' : 'user')}
      title={phase === 'LOBBY' || phase === 'OVER' ? room.gameCode : t('camera.points', { count: me.score })}
    >
      {hasScope && (
        <div ref={ringRef} className={`shoot-scope ${isLocked ? 'locked' : ''}`} style={{ '--scope': weapon.scope }} />
      )}
      {hasScope && (shot || phase === 'LOBBY') && (
        <div key={shot?.id} className={`shoot-shot ${shot ? '' : 'waiting'} ${shot?.photo ? 'hit' : ''}`} role="status">
          {shot?.photo && <Photo data={shot.photo} />}
          {shotText()}
        </div>
      )}
      {phase === 'PLAYING' && gotHit && (
        <div key={gotHit.id} className="shoot-got-hit" role="status">{t('shootout.gotHit', { name: gotHit.by })}</div>
      )}
      {renderPanel()}
    </CameraStage>
  );
};

const ShootoutGame = () => {
  const { t } = useTranslation();
  const [photos, setPhotos] = useState({}); // hit id -> JPEG, of the last round, sent when it is over
  const [selfies, setSelfies] = useState({}); // userId -> JPEG
  const [caught, setCaught] = useState(null); // Who my last shot hit: { shotId, targetIds }
  const [gotHit, setGotHit] = useState(null); // The last time I was hit: { id, by }
  const game = useGameRoom(useMemo(() => ({
    socket: shootoutSocket,
    cookie: 'active_room_code_shootout',
    onState: ({ phase }) => {
      if (phase !== 'LOBBY') return;
      setPhotos({});
      setGotHit(null);
    },
    listeners: {
      photos: (list) => setPhotos(current => ({ ...current, ...Object.fromEntries(list.map(({ id, photo }) => [id, photo])) })),
      selfie: ({ userId, photo }) => setSelfies(current => ({ ...current, [userId]: photo })),
      caught: setCaught,
      'got-hit': ({ by }) => {
        setGotHit({ id: Date.now(), by });
        playGotHit();
        navigator.vibrate?.([150, 60, 150]);
      },
    },
  }), []));
  const { user, room, connected, send, leaveRoom } = game;

  return (
    <CameraGamePage icon="🔫" badge={t('shootout.badge')} game={game}>
      {room && (
        <ShootoutRoom
          key={room.gameCode} user={user} room={room} photos={photos} selfies={selfies} caught={caught} gotHit={gotHit}
          connected={connected} send={send} onLeave={leaveRoom}
        />
      )}
    </CameraGamePage>
  );
};

export default ShootoutGame;

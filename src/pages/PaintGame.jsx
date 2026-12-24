import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { JoinInput, Menu, Modal, NameInput } from '../components/SpyRoom';
import { useTranslation } from '../contexts/LanguageContext';
import { preloadEngine, startAr } from '../paint/arEngine';
import { playDone, playWaiting, unlockSound } from '../paint/sound';
import { usePaintRoom } from '../paint/usePaintRoom';
import { aimAtWall, createTouchDetector, createWallFrame, matchReference, measureDrift } from '../paint/wallFrame';
import { createWallPainting, TEAM_COLORS } from '../paint/wallPainting';
import './PaintGame.css';

const SPRAY_MS = 100;
const SCAN_MS = 4000; // Walking around a little before aligning makes tracking steadier
const METRIC_WAIT_MS = 10000; // How long the engine gets to work out real metres before we do without
// Metres. Painting works a bit beyond the advised distance, because phones
// misjudge it.
const NEAREST = 1;
const FARTHEST = 3.5;
const ADVISED_NEAREST = 1.5;
const ADVISED_FARTHEST = 2.5;

const percent = (share) => `${Math.round(share * 1000) / 10}%`;

// Why painting does not work right now, or null when it does.
const obstacleFor = (isTracking, aim, wall) => {
  if (!isTracking) return 'lost';
  if (!aim) return 'away';
  if (aim.distance < NEAREST) return 'near';
  if (aim.distance > FARTHEST) return 'far';
  if (wall && (aim.x < wall.left || aim.x > wall.right || aim.y < wall.bottom || aim.y > wall.top)) return 'outside';
  return null;
};

const Countdown = ({ endsAt }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, []);
  return <span className="paint-timer">{Math.max(0, Math.ceil((endsAt - now) / 1000))}</span>;
};

const PlayerChips = ({ room, myId }) => {
  const { t } = useTranslation();
  return (
    <div className="paint-players">
      {room.players.map(p => (
        <span key={p.userId} className={`paint-chip ${p.isOnline ? '' : 'offline'}`} style={{ borderColor: TEAM_COLORS[p.team] }}>
          {p.isHost && '👑 '}{p.name}{p.userId === myId && ` ${t('spy.game.me')}`} {p.isAligned ? '✅' : '⏳'}
        </span>
      ))}
    </div>
  );
};

const ScoreBar = ({ room }) => (
  <div className="paint-scores">
    {TEAM_COLORS.map((color, team) => (
      <span key={color} className="paint-score" style={{ background: color }}>{percent(room.scores[team])}</span>
    ))}
  </div>
);

// Before the camera is on: the room code, who is here, and the button that asks
// for camera and motion access.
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
      <div className="paint-intro glass-card">
        {errorCode && <p className="paint-error" role="alert">{t(`paint.arErrors.${errorCode}`)}</p>}
        <button className="btn btn-primary btn-lg" disabled={isStarting} onClick={onStart}>
          {t(isStarting ? 'paint.lobby.starting' : 'paint.lobby.openCamera')}
        </button>
        <p>{t('paint.lobby.solo')}</p>
        <h3>{t('paint.lobby.heading')}</h3>
        <ol>
          {['scan', 'touch', 'paint', 'safety'].map(step => <li key={step}>{t(`paint.lobby.${step}`)}</li>)}
        </ol>
        <p className="paint-small">{t('paint.lobby.privacy')}</p>
      </div>
      <button className="btn btn-secondary btn-sm" onClick={onLeave}>{t('spy.waiting.leaveRoom')}</button>
      <p className="paint-small">
        AR: 8th Wall XR Engine © 2026 Niantic Spatial, Inc. {t('paint.lobby.engineLicense')}{' '}
        <a href="/xr8/LICENSE.txt" target="_blank" rel="noreferrer">XR Engine License Agreement</a>
      </p>
    </div>
  );
};

// After the round: the result, and two measurements that tell how well the
// phones agreed. This is what the test version is for.
const Review = ({ room, myId, isHost, aim, onAim, onTouch, onAgain }) => {
  const { t } = useTranslation();
  const me = room.players.find(p => p.userId === myId);
  const [first, second] = room.scores;
  const reference = room.players.find(p => p.report?.aim);
  const aimError = (player) => {
    if (!player.report?.aim) return '–';
    if (player === reference) return t('paint.review.reference');
    const { x, y } = player.report.aim;
    return `${Math.round(Math.hypot(x - reference.report.aim.x, y - reference.report.aim.y) * 100)} cm`;
  };
  const drift = ({ report }) => (report?.drift ? `${report.drift.cm.toFixed(1)} cm / ${report.drift.deg.toFixed(1)}°` : '–');
  return (
    <div className="paint-sheet glass-card">
      <h3>{first === second ? t('paint.review.tie') : t('paint.review.winner', { team: t(`paint.teams.${first > second ? 0 : 1}`) })}</h3>
      <ScoreBar room={room} />
      {!me.report?.aim ? (
        <>
          <p>{t('paint.review.aimStep')}</p>
          <button className="btn btn-primary" disabled={!aim} onClick={onAim}>{t('paint.review.aimButton')}</button>
        </>
      ) : !me.report.drift && (
        <>
          <p>{t('paint.review.driftStep')}</p>
          <button className="btn btn-primary" onClick={onTouch}>{t('paint.review.driftButton')}</button>
        </>
      )}
      <table className="paint-report">
        <thead>
          <tr>{['player', 'aim', 'drift', 'scale'].map(column => <th key={column}>{t(`paint.review.${column}`)}</th>)}</tr>
        </thead>
        <tbody>
          {room.players.map(p => (
            <tr key={p.userId}>
              <td style={{ color: TEAM_COLORS[p.team] }}>{p.name}</td>
              <td>{aimError(p)}</td>
              <td>{drift(p)}</td>
              <td>{p.scale ? `${Math.round(p.scale * 100)}%` : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {isHost && <button className="btn btn-secondary" onClick={onAgain}>{t('spy.over.playAgain')}</button>}
    </div>
  );
};

const PaintRoom = ({ user, room, connected, painting, send, onLeave }) => {
  const { t } = useTranslation();
  const canvasRef = useRef(null);
  const ar = useRef(null); // What startAr returned
  const live = useRef({ isTracking: false, aim: null }); // Updated for every camera frame
  const [arState, setArState] = useState({ status: 'OFF' }); // OFF (errorCode) | STARTING | ON (scale)
  const [view, setView] = useState({ isTracking: false, reason: null, aim: null }); // `live` for the UI, a few times a second
  const [isScanned, setIsScanned] = useState(false);
  const [touchFrame, setTouchFrame] = useState(null); // The wall in this phone's own coordinates
  const [wasAligned, setWasAligned] = useState(false); // To explain why the wall has to be touched again
  const [touching, setTouching] = useState(null); // null | 'ALIGN' | 'DRIFT'
  const [corner, setCorner] = useState(null); // First corner of the area being chosen
  const [isFraming, setIsFraming] = useState(false);
  const [isSpraying, setIsSpraying] = useState(false);

  const isHost = !!room.players.find(p => p.userId === user.id)?.isHost;
  const { phase, wall, touchHeight } = room;
  const isOn = arState.status === 'ON';

  // The frame callback outlives renders, so it reads what it needs from here.
  const current = useRef({});
  current.current = { touching, corner, touchFrame, touchHeight };
  const frameRef = useRef(null);
  const detector = useRef(null);

  useEffect(() => { preloadEngine(); }, []);

  const stopAr = (errorCode = null) => {
    ar.current?.stop();
    ar.current = null;
    setArState({ status: 'OFF', errorCode });
    setIsScanned(false);
    setTouching(null);
    setTouchFrame(null);
    setWasAligned(false);
  };
  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      ar.current?.stop();
    };
  }, []);

  const finishTouch = (touch) => {
    const { touching: purpose, touchFrame: before, touchHeight: reference } = current.current;
    const after = createWallFrame(touch);
    playDone();
    setTouching(null);
    if (purpose === 'DRIFT' && before) send('report', { drift: measureDrift(matchReference(before, reference), after) });
    setTouchFrame(after); // Measuring the drift also corrects it
    setWasAligned(true);
    send('aligned', { touchHeight: after.origin.y });
  };

  const onFrame = (pose) => {
    // The engine started over with new coordinates (they jump by tens of
    // centimetres), so where the wall was no longer means anything.
    if (!pose.isTracking && pose.reason === 'INITIALIZING' && current.current.touchFrame) setTouchFrame(null);
    const frame = frameRef.current;
    const aim = frame && aimAtWall(frame, pose.position, pose.quaternion);
    live.current = { isTracking: pose.isTracking, reason: pose.reason, aim };
    if (detector.current && pose.isTracking) {
      const touch = detector.current.update(pose);
      if (touch) {
        detector.current = null;
        finishTouch(touch);
      }
    }
    painting.showPreview(current.current.corner, aim);
  };

  const openCamera = async (scale) => {
    try {
      const session = await startAr({
        canvas: canvasRef.current, scale, onFrame, onError: (error) => stopAr(error.code)
      });
      if (!isMounted.current) {
        session.stop();
        return;
      }
      ar.current = session;
      ar.current.wall.add(painting.group);
      setArState({ status: 'ON', scale });
    } catch (error) {
      console.error('Could not start AR:', error);
      stopAr(error.code || 'ENGINE');
    }
  };

  // Real metres make phones agree better, but some phones never work them out.
  const isWaitingForMetres = isOn && arState.scale === 'absolute' && !touchFrame && !view.isTracking;
  useEffect(() => {
    if (!isWaitingForMetres) return undefined;
    const timer = setTimeout(() => {
      ar.current?.stop();
      ar.current = null;
      setTouching(null);
      setIsScanned(false);
      openCamera('responsive');
    }, METRIC_WAIT_MS);
    return () => clearTimeout(timer);
  }, [isWaitingForMetres]);

  // This phone's place on the shared wall
  useEffect(() => {
    frameRef.current = touchFrame && touchHeight ? matchReference(touchFrame, touchHeight) : null;
    ar.current?.setWallFrame(frameRef.current);
  }, [touchFrame, touchHeight]);

  // A reloaded page is still seated on the server, but no longer knows where the wall is.
  useEffect(() => { if (connected && !touchFrame) send('aligned', { touchHeight: null }); }, [connected, touchFrame, send]);

  useEffect(() => {
    if (!isOn) return undefined;
    const lock = navigator.wakeLock?.request('screen').catch(() => null);
    const refresh = setInterval(() => setView({ ...live.current }), 150);
    // The phone lost sight of the room, so it cannot know where it is any more.
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        ar.current?.pause();
        setTouching(null);
        setTouchFrame(null);
      } else {
        ar.current?.resume();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(refresh);
      document.removeEventListener('visibilitychange', onVisibility);
      lock?.then(sentinel => sentinel?.release());
    };
  }, [isOn]);

  // Counts tracked time only, but a short hiccup does not start it over.
  useEffect(() => {
    if (!isOn || isScanned) return undefined;
    let trackedMs = 0;
    const interval = setInterval(() => {
      if (live.current.isTracking) trackedMs += 250;
      if (trackedMs >= SCAN_MS) setIsScanned(true);
    }, 250);
    return () => clearInterval(interval);
  }, [isOn, isScanned]);

  useEffect(() => {
    if (!touching) {
      detector.current = null;
      return undefined;
    }
    detector.current = createTouchDetector();
    const beeps = setInterval(playWaiting, 1000);
    const reports = setInterval(() => {
      if (!detector.current) return;
      const { tiltDeg, heldMs, hasTurned } = detector.current.seen;
      send('progress', { step: `not recognised yet: tilt ${tiltDeg} deg, held ${heldMs} ms, turned ${hasTurned}` });
    }, 4000);
    return () => {
      clearInterval(beeps);
      clearInterval(reports);
    };
  }, [touching, send]);

  useEffect(() => {
    if (!isSpraying || phase !== 'PLAYING') return undefined;
    const spray = () => {
      const { isTracking, aim } = live.current;
      if (!obstacleFor(isTracking, aim, wall)) send('spray', { x: aim.x, y: aim.y });
    };
    spray();
    const interval = setInterval(spray, SPRAY_MS);
    return () => clearInterval(interval);
  }, [isSpraying, phase, wall, send]);

  // The server logs how far everyone gets: on a phone there is no other way to
  // see where someone got stuck.
  const stage = (() => {
    if (!isOn) return `camera ${arState.status} ${arState.errorCode || ''}`;
    if (touching) return `touching ${touching}`;
    if (!isScanned) return 'scanning';
    if (!touchFrame) return 'before touching';
    return phase === 'SETUP' ? `setup, corner ${corner ? 2 : 1}, wall ${wall ? 'yes' : 'no'}` : phase;
  })();
  const step = isOn ? `${stage} (${arState.scale}, ${view.isTracking ? 'tracking' : `not tracking: ${view.reason}`})` : stage;
  useEffect(() => { send('progress', { step }); }, [step, send]);

  const startTouch = (purpose) => {
    unlockSound();
    setTouching(purpose);
  };

  const pickCorner = () => {
    const { aim } = live.current;
    if (!aim) return;
    if (!corner) {
      setCorner({ x: aim.x, y: aim.y });
      return;
    }
    send('set-wall', {
      wall: {
        left: Math.min(corner.x, aim.x), right: Math.max(corner.x, aim.x),
        bottom: Math.min(corner.y, aim.y), top: Math.max(corner.y, aim.y)
      }
    });
    setCorner(null);
    setIsFraming(false);
  };

  const obstacle = obstacleFor(view.isTracking, view.aim, phase === 'PLAYING' ? wall : null);
  const isAligned = !!touchFrame;
  const needsFraming = isHost && phase === 'SETUP' && (isFraming || !wall);

  const renderPanel = () => {
    if (touching) {
      return (
        <div className="paint-touch">
          <div className="paint-touch-icon">📱➡️🧱</div>
          <h2>{t('paint.touch.heading')}</h2>
          <p>{t('paint.touch.instruction')}</p>
          {!view.isTracking && <p className="paint-error">{t('paint.hints.lost')}</p>}
          <button className="btn btn-secondary" onClick={() => setTouching(null)}>{t('common.cancel')}</button>
        </div>
      );
    }
    if (!isScanned) {
      return (
        <div className="paint-sheet glass-card">
          <h3>{t('paint.scan.heading')}</h3>
          <p>{t('paint.scan.instruction')}</p>
          <p className="paint-progress">{t(view.isTracking ? 'paint.scan.found' : 'paint.scan.searching')}</p>
        </div>
      );
    }
    if (!isAligned) {
      return (
        <div className="paint-sheet glass-card">
          <h3>{t('paint.align.heading')}</h3>
          {wasAligned && <p className="paint-error">{t('paint.align.lost')}</p>}
          <p>{t('paint.align.instruction')}</p>
          <button className="btn btn-primary" onClick={() => startTouch('ALIGN')}>{t('paint.align.button')}</button>
        </div>
      );
    }
    if (phase === 'REVIEW') {
      return (
        <Review
          room={room} myId={user.id} isHost={isHost} aim={view.isTracking && view.aim}
          onAim={() => { const { aim } = live.current; if (aim) send('report', { aim: { x: aim.x, y: aim.y } }); }}
          onTouch={() => startTouch('DRIFT')}
          onAgain={() => send('again')}
        />
      );
    }
    if (phase === 'PLAYING') return null;
    return (
      <div className="paint-sheet glass-card">
        <PlayerChips room={room} myId={user.id} />
        {needsFraming ? (
          <>
            <h3>{t(corner ? 'paint.frame.second' : 'paint.frame.first')}</h3>
            <p>{t('paint.frame.instruction')}</p>
            <button className="btn btn-primary" disabled={!view.isTracking || !view.aim} onClick={pickCorner}>
              {t(corner ? 'paint.frame.secondButton' : 'paint.frame.firstButton')}
            </button>
          </>
        ) : (
          <>
            <p>{t('paint.ready.check')}</p>
            {isHost
              ? <button className="btn btn-primary btn-lg" disabled={!connected} onClick={() => send('start')}>{t('paint.ready.start')}</button>
              : <p>{t(wall ? 'spy.waiting.waitingHost' : 'paint.ready.waitingWall')}</p>}
          </>
        )}
        <div className="paint-links">
          <button onClick={() => startTouch('ALIGN')}>{t('paint.align.again')}</button>
          {isHost && wall && !needsFraming && <button onClick={() => setIsFraming(true)}>{t('paint.frame.again')}</button>}
        </div>
      </div>
    );
  };

  const isAdvisedDistance = view.aim && view.aim.distance >= ADVISED_NEAREST && view.aim.distance <= ADVISED_FARTHEST;
  const hint = obstacle || (view.aim && !isAdvisedDistance ? (view.aim.distance < ADVISED_NEAREST ? 'bitNear' : 'bitFar') : null);
  const canSpray = isScanned && isAligned && phase === 'PLAYING' && !touching;
  // The trigger disappears under a finger that is still down, so its release is
  // never reported. Without this the next round would start by itself.
  useEffect(() => { if (!canSpray) setIsSpraying(false); }, [canSpray]);

  return (
    <>
      {arState.status !== 'ON' && (
        <Lobby
          room={room} myId={user.id} isStarting={arState.status === 'STARTING'} errorCode={arState.errorCode}
          onStart={() => {
            unlockSound();
            setArState({ status: 'STARTING' });
            openCamera('absolute');
          }}
          onLeave={onLeave}
        />
      )}
      <div className={`paint-ar ${isOn ? '' : 'hidden'}`} onContextMenu={(e) => e.preventDefault()}>
        <canvas ref={canvasRef} />
        {isOn && (
          <>
            {isScanned && isAligned && !touching && (
              <div className={`paint-crosshair ${isSpraying && canSpray && !obstacle ? 'spraying' : ''} ${obstacle ? 'blocked' : ''}`}>
                <i style={{ borderColor: TEAM_COLORS[room.players.find(p => p.userId === user.id)?.team] }} />
                <span>{view.aim ? `${view.aim.distance.toFixed(1)} m` : ''}{hint && ` · ${t(`paint.hints.${hint}`)}`}</span>
              </div>
            )}
            {canSpray && (
              <div
                className="paint-trigger"
                onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setIsSpraying(true); }}
                onPointerUp={() => setIsSpraying(false)}
                onPointerCancel={() => setIsSpraying(false)}
              >
                <span>{t('paint.play.hold')}</span>
              </div>
            )}
            <div className="paint-top">
              <button className="btn btn-secondary btn-sm" onClick={onLeave}>✕</button>
              <span className="paint-code">{room.gameCode}</span>
              {phase === 'PLAYING' && <><ScoreBar room={room} /><Countdown endsAt={room.endsAt} /></>}
              {!connected && <span className="paint-error">{t('spy.connecting')}</span>}
            </div>
            {renderPanel()}
          </>
        )}
      </div>
    </>
  );
};

const PaintGame = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [painting] = useState(createWallPainting);
  const {
    user, room, connected, errorKey, send, clearError, confirmName, hostRoom, joinRoom, leaveRoom
  } = usePaintRoom(painting);
  const [isJoining, setIsJoining] = useState(false);

  useEffect(() => { if (room) setIsJoining(false); }, [room]);

  const renderScreen = () => {
    if (!user) return <NameInput icon="🖌️" onConfirm={confirmName} />;
    if (room) {
      return (
        <PaintRoom
          key={room.gameCode} user={user} room={room} connected={connected} painting={painting}
          send={send} onLeave={leaveRoom}
        />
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
        <div className="game-badge glass-card">🖌️ {t('paint.badge')}</div>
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

export default PaintGame;

import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { JoinInput, Menu, Modal, NameInput } from '../components/SpyRoom';
import { useTranslation } from '../contexts/LanguageContext';
import { createLiveDrawing } from '../draw/drawing';
import Final from '../draw/Final';
import Lobby from '../draw/Lobby';
import { DrawScreen, GuessScreen, PickScreen, RevealScreen, WaitScreen } from '../draw/TurnScreens';
import { useDrawRoom } from '../draw/useDrawRoom';
import './DrawGame.css';

const KEYBOARD_SHARE = 0.75; // Less of the screen left than this means a keyboard is open

// Keeps the room inside what is visible. Phones slide their keyboard over the
// page without telling the layout. Returns whether someone is typing on it.
const useVisibleArea = (ref) => {
  const [isTyping, setIsTyping] = useState(false);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    let full = { width: 0, height: 0 };
    const update = () => {
      if (Math.abs(viewport.scale - 1) > 0.01) return; // Zoomed in: leave everything where it is
      if (viewport.width !== full.width || viewport.height > full.height) full = { width: viewport.width, height: viewport.height };
      ref.current.style.setProperty('--height', `${viewport.height}px`);
      ref.current.style.setProperty('--top', `${viewport.offsetTop}px`);
      setIsTyping(document.activeElement?.tagName === 'INPUT' && viewport.height < full.height * KEYBOARD_SHARE);
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, [ref]);
  return isTyping;
};

// Guessers look at the screen without touching it for longer than most phones wait.
const useWakeLock = () => {
  useEffect(() => {
    let lock = null;
    let isActive = true;
    const request = async () => {
      if (document.visibilityState !== 'visible') return;
      lock = await navigator.wakeLock?.request('screen').catch(() => null);
      if (!isActive) lock?.release();
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      isActive = false;
      document.removeEventListener('visibilitychange', request);
      lock?.release();
    };
  }, []);
};

const Room = ({ user, room, gallery, drawing, connected, send, onLeave }) => {
  const { t } = useTranslation();
  const frame = useRef(null);
  const isTyping = useVisibleArea(frame);
  const [isLeaving, setIsLeaving] = useState(false);
  useWakeLock();
  useEffect(() => {
    document.body.classList.add('draw-playing');
    return () => document.body.classList.remove('draw-playing');
  }, []);

  const { phase, turn } = room;
  const me = room.players.find(p => p.userId === user.id);
  const isDrawer = turn?.drawerId === user.id;
  const shared = { room, turn, me, drawing, connected, send, onLeave: () => setIsLeaving(true) };

  const renderPhase = () => {
    // Every turn starts with fresh tools and an empty answer
    if (phase === 'PICKING') return isDrawer ? <PickScreen {...shared} /> : <WaitScreen {...shared} />;
    if (phase === 'DRAWING') {
      return isDrawer ? <DrawScreen key={turn.number} {...shared} /> : <GuessScreen key={turn.number} {...shared} isTyping={isTyping} />;
    }
    if (phase === 'REVEAL') return <RevealScreen {...shared} />;
    if (phase === 'FINAL') return <Final {...shared} gallery={gallery} />;
    return <Lobby {...shared} />;
  };

  return (
    <div className="draw-room" ref={frame}>
      {!connected && <div className="draw-offline" role="status">{t('spy.connecting')}</div>}
      {renderPhase()}
      <AnimatePresence>
        {isLeaving && (
          <Modal key="leave">
            <h3>{t('draw.leave.heading')}</h3>
            <p>{t(phase === 'LOBBY' ? 'draw.leave.text' : 'draw.leave.textPlaying', { code: room.gameCode })}</p>
            <div className="modal-actions">
              <button className="btn btn-secondary" onClick={() => setIsLeaving(false)}>{t('common.cancel')}</button>
              <button className="btn btn-primary" onClick={onLeave}>{t('draw.leave.confirm')}</button>
            </div>
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
};

const DrawGame = () => {
  const { t, lang } = useTranslation();
  const navigate = useNavigate();
  const [drawing] = useState(createLiveDrawing);
  const {
    user, room, gallery, connected, errorKey, send, clearError, confirmName, hostRoom, joinRoom, leaveRoom
  } = useDrawRoom(drawing);
  const [isJoining, setIsJoining] = useState(false);

  useEffect(() => { if (room) setIsJoining(false); }, [room]);

  const renderEntrance = () => {
    if (!user) return <NameInput icon="🎨" onConfirm={confirmName} />;
    return isJoining
      ? <JoinInput onBack={() => setIsJoining(false)} onJoin={joinRoom} />
      : <Menu onHost={() => hostRoom({ language: lang })} onJoin={() => setIsJoining(true)} />;
  };

  return (
    <div className="spy-container">
      <nav className="game-nav">
        <button className="btn btn-secondary" onClick={() => navigate('/')}>{t('spy.nav.exit')}</button>
        <div className="game-badge glass-card">🎨 {t('draw.title')}</div>
      </nav>
      {user && !room && !connected && <div className="connection-banner" role="status">{t('spy.connecting')}</div>}
      {room ? (
        <Room
          key={room.gameCode} user={user} room={room} gallery={gallery} drawing={drawing}
          connected={connected} send={send} onLeave={leaveRoom}
        />
      ) : <main className="game-layout">{renderEntrance()}</main>}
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

export default DrawGame;

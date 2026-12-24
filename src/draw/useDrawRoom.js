import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteCookie, getCookie, setCookie } from '../utils/cookieUtils';
import { drawSocket as socket } from '../utils/socket';
import { loadUser, saveUser } from '../utils/user';

const ROOM_COOKIE = 'active_room_code_draw';

const ERROR_KEYS = {
  ROOM_NOT_FOUND: 'errors.roomNotFound',
  ROOM_FULL: 'draw.roomFull',
  SESSION_REPLACED: 'errors.sessionReplaced',
};

// Clocks differ between phones, so the server sends how long is left.
const withDeadlines = (turn) => turn && {
  ...turn,
  endsAt: Date.now() + turn.remainingMs,
  drawerBackBy: turn.drawerAwayMs === null ? null : Date.now() + turn.drawerAwayMs,
};

// My connection and room in Draw & Guess. The server sends a full `state` on every
// change; the UI only renders it. What is being drawn goes straight to `drawing`
// (see createLiveDrawing).
export const useDrawRoom = (drawing) => {
  const [user, setUser] = useState(loadUser);
  const [room, setRoom] = useState(null);
  const [gallery, setGallery] = useState([]);
  const [connected, setConnected] = useState(false);
  const [errorKey, setErrorKey] = useState(null);
  const inRoom = useRef(false); // False once we chose to leave, so late messages are ignored
  // True while going back to the room from last time. Nobody asked for that just now,
  // so if the room is gone by then, the menu simply shows.
  const isReturning = useRef(false);

  const forgetRoom = useCallback(() => {
    inRoom.current = false;
    deleteCookie(ROOM_COOKIE);
    setRoom(null);
  }, []);

  const enterRoom = useCallback((event, payload) => {
    inRoom.current = true;
    socket.emit(event, { userData: { name: user.name, userId: user.id, secret: user.secret }, ...payload });
  }, [user]);

  useEffect(() => {
    if (!user) return undefined;
    const handlers = {
      connect: () => {
        setConnected(true);
        const code = getCookie(ROOM_COOKIE);
        if (!code) return;
        isReturning.current ||= !inRoom.current;
        enterRoom('join-room', { gameCode: code });
      },
      disconnect: () => setConnected(false),
      state: (state) => {
        if (!inRoom.current) return;
        isReturning.current = false;
        setCookie(ROOM_COOKIE, state.gameCode, 1);
        setRoom({ ...state, turn: withDeadlines(state.turn) });
      },
      drawing: drawing.replace,
      ink: drawing.apply,
      gallery: ({ drawings }) => setGallery(drawings),
      error: ({ code }) => {
        if (code === 'SESSION_REPLACED') {
          inRoom.current = false;
          setRoom(null);
        } else if (code === 'ROOM_NOT_FOUND' || code === 'ROOM_FULL') {
          forgetRoom();
          if (isReturning.current) return;
        }
        setErrorKey(ERROR_KEYS[code] || 'errors.unknown');
      },
    };
    Object.entries(handlers).forEach(([event, handler]) => socket.on(event, handler));
    const onVisible = () => {
      if (document.visibilityState === 'visible' && socket.connected) socket.emit('sync-room');
    };
    document.addEventListener('visibilitychange', onVisible);
    socket.connect();
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      Object.entries(handlers).forEach(([event, handler]) => socket.off(event, handler));
      socket.disconnect();
      setConnected(false);
    };
  }, [user, drawing, enterRoom, forgetRoom]);

  // Acting on a stale screen makes no sense, so nothing is queued while offline.
  const send = useCallback((event, payload = {}) => { if (socket.connected) socket.emit(event, payload); }, []);

  return {
    user,
    room,
    gallery,
    connected,
    errorKey,
    send,
    clearError: () => setErrorKey(null),
    confirmName: (name) => setUser(saveUser({ name: name.trim() })),
    hostRoom: (settings) => {
      deleteCookie(ROOM_COOKIE);
      isReturning.current = false;
      enterRoom('create-room', { settings });
    },
    joinRoom: (gameCode) => {
      isReturning.current = false;
      enterRoom('join-room', { gameCode });
    },
    leaveRoom: () => {
      socket.emit('leave-room', { userId: user.id, secret: user.secret });
      forgetRoom();
    },
  };
};

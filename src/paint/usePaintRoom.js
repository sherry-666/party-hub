import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteCookie, getCookie, setCookie } from '../utils/cookieUtils';
import { paintSocket as socket } from '../utils/socket';
import { loadUser, saveUser } from '../utils/user';

const ROOM_COOKIE = 'active_room_code_paint';

const ERROR_KEYS = {
  ROOM_NOT_FOUND: 'errors.roomNotFound',
  ROOM_FULL: 'paint.errors.roomFull',
  SESSION_REPLACED: 'errors.sessionReplaced',
  BAD_WALL: 'paint.errors.badWall',
};

// My connection and room in the wall painting game. The server sends a full
// `state` on every change. The paint itself goes straight to `painting` (see
// createWallPainting), because there is far too much of it to go through React.
export const usePaintRoom = (painting) => {
  const [user, setUser] = useState(loadUser);
  const [room, setRoom] = useState(null);
  const [connected, setConnected] = useState(false);
  const [errorKey, setErrorKey] = useState(null);
  const inRoom = useRef(false); // False once we chose to leave, so late messages are ignored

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
        if (code) enterRoom('join-room', { gameCode: code });
      },
      disconnect: () => setConnected(false),
      state: (state) => {
        if (!inRoom.current) return;
        setCookie(ROOM_COOKIE, state.gameCode, 1);
        painting.setWall(state.wall);
        // Clocks differ between phones, so the server sends how long is left
        setRoom({ ...state, endsAt: state.remainingMs === null ? null : Date.now() + state.remainingMs });
      },
      splats: ({ from, splats, scores }) => {
        if (!inRoom.current) return;
        if (!painting.addSplats(from, splats)) socket.emit('sync-room');
        setRoom(current => current && { ...current, scores });
      },
      error: ({ code }) => {
        if (code === 'SESSION_REPLACED') {
          inRoom.current = false;
          setRoom(null);
        } else if (code === 'ROOM_NOT_FOUND' || code === 'ROOM_FULL') {
          forgetRoom();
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
  }, [user, painting, enterRoom, forgetRoom]);

  // Acting on a stale screen makes no sense, so nothing is queued while offline.
  const send = useCallback((event, payload = {}) => { if (socket.connected) socket.emit(event, payload); }, []);

  return {
    user,
    room,
    connected,
    errorKey,
    send,
    clearError: () => setErrorKey(null),
    confirmName: (name) => setUser(saveUser({ name: name.trim() })),
    hostRoom: () => {
      deleteCookie(ROOM_COOKIE);
      enterRoom('create-room');
    },
    joinRoom: (gameCode) => enterRoom('join-room', { gameCode }),
    leaveRoom: () => {
      socket.emit('leave-room', { userId: user.id, secret: user.secret });
      forgetRoom();
    },
  };
};

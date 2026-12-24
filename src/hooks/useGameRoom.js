import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteCookie, getCookie, setCookie } from '../utils/cookieUtils';
import { loadUser, saveUser } from '../utils/user';

const ERROR_KEYS = {
  ROOM_NOT_FOUND: 'errors.roomNotFound',
  ROOM_FULL: 'errors.roomFull',
  SESSION_REPLACED: 'errors.sessionReplaced',
};

// My connection and room in a game whose rooms are run by server/gameRooms.js. The
// server sends a full `state` on every change. Optional: `errorKeys` for the game's own
// error codes, onState(state) before a state is shown, and `listeners` for its own
// events, each called with (payload, { socket, setRoom }) while in a room. All of these
// have to stay the same between renders.
export const useGameRoom = ({ socket, cookie, errorKeys, onState, listeners }) => {
  const [user, setUser] = useState(loadUser);
  const [room, setRoom] = useState(null);
  const [connected, setConnected] = useState(false);
  const [errorKey, setErrorKey] = useState(null);
  const inRoom = useRef(false); // False once we chose to leave, so late messages are ignored
  // True while going back to the room from last time. Nobody asked for that just now,
  // so if the room is gone by then, the menu simply shows.
  const isReturning = useRef(false);

  const forgetRoom = useCallback(() => {
    inRoom.current = false;
    deleteCookie(cookie);
    setRoom(null);
  }, [cookie]);

  const enterRoom = useCallback((event, payload) => {
    inRoom.current = true;
    socket.emit(event, { userData: { name: user.name, userId: user.id, secret: user.secret }, ...payload });
  }, [socket, user]);

  useEffect(() => {
    if (!user) return undefined;
    const handlers = {
      connect: () => {
        setConnected(true);
        const code = getCookie(cookie);
        if (!code) return;
        isReturning.current ||= !inRoom.current;
        enterRoom('join-room', { gameCode: code });
      },
      disconnect: () => setConnected(false),
      state: (state) => {
        if (!inRoom.current) return;
        isReturning.current = false;
        setCookie(cookie, state.gameCode, 1);
        onState?.(state);
        // Clocks differ between phones, so the server sends how long is left
        setRoom({ ...state, endsAt: state.remainingMs === null ? null : Date.now() + state.remainingMs });
      },
      error: ({ code }) => {
        if (code === 'SESSION_REPLACED') {
          inRoom.current = false;
          setRoom(null);
        } else if (code === 'ROOM_NOT_FOUND' || code === 'ROOM_FULL') {
          forgetRoom();
          if (isReturning.current) return;
        }
        setErrorKey(errorKeys?.[code] || ERROR_KEYS[code] || 'errors.unknown');
      },
    };
    Object.entries(listeners || {}).forEach(([event, listener]) => {
      handlers[event] = (payload) => { if (inRoom.current) listener(payload, { socket, setRoom }); };
    });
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
  }, [socket, cookie, user, errorKeys, onState, listeners, enterRoom, forgetRoom]);

  // Acting on a stale screen makes no sense, so nothing is queued while offline.
  const send = useCallback((event, payload = {}) => { if (socket.connected) socket.emit(event, payload); }, [socket]);

  return {
    user,
    room,
    connected,
    errorKey,
    send,
    clearError: () => setErrorKey(null),
    confirmName: (name) => setUser(saveUser({ name: name.trim() })),
    hostRoom: () => {
      deleteCookie(cookie);
      isReturning.current = false;
      enterRoom('create-room');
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

import { useCallback, useEffect, useRef, useState } from 'react';
import { deleteCookie, getCookie, setCookie } from '../utils/cookieUtils';
import { socket } from '../utils/socket';
import { loadUser, saveUser } from '../utils/user';

const ROOM_COOKIES = { word: 'active_room_code', music: 'active_room_code_music', sketch: 'active_room_code_sketch', act: 'active_room_code_act' };

const ERROR_KEYS = {
  ROOM_NOT_FOUND: 'errors.roomNotFound',
  WRONG_GAME_MODE: 'errors.wrongGameMode',
  SESSION_REPLACED: 'errors.sessionReplaced',
};

// Everything the spy games share: who I am, my connection and my room.
// The server sends a full `room-state` on every change; the UI only renders it.
export const useSpyRoom = (gameType) => {
  const roomCookie = ROOM_COOKIES[gameType];
  const [user, setUser] = useState(loadUser);
  const [room, setRoom] = useState(null);
  const [connected, setConnected] = useState(false);
  const [errorKey, setErrorKey] = useState(null);
  // False once we chose to leave, so a state that was still on its way is ignored.
  const inRoom = useRef(false);
  // True while going back to the room from last time. Nobody asked for that just now,
  // so if the room is gone by then, the menu simply shows.
  const isReturning = useRef(false);

  const forgetRoom = useCallback(() => {
    inRoom.current = false;
    deleteCookie(roomCookie);
    setRoom(null);
  }, [roomCookie]);

  const enterRoom = useCallback((event, payload) => {
    inRoom.current = true;
    socket.emit(event, { userData: { name: user.name, userId: user.id, secret: user.secret }, gameType, ...payload });
  }, [user, gameType]);

  useEffect(() => {
    if (!user) return undefined;

    const handlers = {
      connect: () => {
        setConnected(true);
        // Page load, or the connection came back: take our seat again.
        const code = getCookie(roomCookie);
        if (!code) return;
        isReturning.current ||= !inRoom.current;
        enterRoom('join-room', { gameCode: code });
      },
      disconnect: () => setConnected(false),
      'room-state': (state) => {
        if (!inRoom.current) return;
        isReturning.current = false;
        setCookie(roomCookie, state.gameCode, 1);
        setRoom(state);
      },
      error: ({ code }) => {
        if (code === 'SESSION_REPLACED') {
          // Another tab took over; it still needs the cookie.
          inRoom.current = false;
          setRoom(null);
        } else if (code === 'ROOM_NOT_FOUND' || code === 'WRONG_GAME_MODE') {
          forgetRoom();
          if (isReturning.current) return;
        }
        setErrorKey(ERROR_KEYS[code] || 'errors.unknown');
      },
    };
    Object.entries(handlers).forEach(([event, handler]) => socket.on(event, handler));

    // Phones suspend the page while locked. Asking for the state right away
    // reveals a dead connection instead of waiting for it to time out.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && socket.connected) socket.emit('sync-room');
    };
    document.addEventListener('visibilitychange', onVisible);
    socket.connect();

    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      Object.entries(handlers).forEach(([event, handler]) => socket.off(event, handler));
      // Leaving the page (e.g. browser back): others see us go offline, and coming
      // back within the grace period restores the seat.
      socket.disconnect();
      setConnected(false);
    };
  }, [user, roomCookie, enterRoom, forgetRoom]);

  // Acting on a stale screen makes no sense, so nothing is queued while offline.
  const send = (event, payload = {}) => { if (socket.connected) socket.emit(event, payload); };

  return {
    user,
    room,
    connected,
    errorKey,
    clearError: () => setErrorKey(null),
    confirmName: (name) => setUser(saveUser({ name: name.trim() })),
    hostRoom: (settings) => {
      deleteCookie(roomCookie);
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
    send,
    updateSettings: (settings) => {
      if (!socket.connected) return;
      // Shown right away, so quick successive changes build on each other.
      setRoom(current => ({ ...current, settings: { ...current.settings, ...settings } }));
      send('update-settings', { settings });
    },
    startGame: () => send('start-game'),
    vote: (targetUserId) => send('submit-vote', { targetUserId }),
    nextRound: () => send('next-round'),
    playAgain: () => send('play-again'),
  };
};

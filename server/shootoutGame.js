const { attachGameRooms, startTimer, stopTimer, remainingMs } = require('./gameRooms');

// Shootout: everyone aims at the others through the scope on their phone. If there is a
// face in it when they fire, the phone sends a photo of that face, which is a point. The
// phones only find faces, nobody knows whose they are. After the round everyone gets to
// see all photos. They are kept in memory only, until the next round or until the room
// is gone.
const MAX_PLAYERS = 12;
const MINUTE_OPTIONS = [1, 2, 3];
const RELOAD_MS = 1200; // As in src/shootout/scope.js
const RELOAD_SLACK_MS = 1000; // Two hits can arrive closer together than they were fired
const MAX_PHOTO_BYTES = 40000;
const MAX_PHOTOS = 40; // Per player; further hits still count

const isJpeg = (value) => (
  Buffer.isBuffer(value) && value.length <= MAX_PHOTO_BYTES && value[0] === 0xff && value[1] === 0xd8 && value[2] === 0xff
);

const attachShootoutGame = (namespace, {
  minuteMs = 60000,
  headStartMs = 6000, // To run apart
  reloadMs = RELOAD_MS,
  disconnectGraceMs = 120000,
  log = console.log
} = {}) => {
  // phase: LOBBY -> HEAD_START -> PLAYING -> OVER -> LOBBY
  const createRoom = () => ({
    phase: 'LOBBY',
    endsAt: null,
    timer: null
  });

  const createPlayer = () => ({
    isReady: false, // Camera on and face detection loaded
    score: 0,
    photos: [],
    loadedAt: 0 // When the next hit can count
  });

  const stateOf = (room) => ({ remainingMs: remainingMs(room) });
  const playerStateOf = ({ isReady, score }) => ({ isReady, score });

  // Separately from the state, because they are large and never change.
  const sendPhotos = (room, socket) => {
    if (room.phase !== 'OVER') return;
    room.players.forEach(({ userId, photos }) => {
      if (photos.length > 0) socket.emit('photos', { userId, photos });
    });
  };

  const startRound = (room, minutes) => {
    room.phase = 'HEAD_START';
    startTimer(room, headStartMs, () => {
      room.phase = 'PLAYING';
      startTimer(room, minutes * minuteMs, endRound);
      syncRoom(room);
    });
    syncRoom(room);
  };

  const endRound = (room) => {
    stopTimer(room);
    room.phase = 'OVER';
    syncRoom(room);
    room.players.forEach(p => { if (p.socket) sendPhotos(room, p.socket); });
    log(`[SHOOTOUT] Room ${room.code}: round over, hits ${room.players.map(p => p.score).join(', ')}`);
  };

  const listen = ({ onSeated, onHost }) => {
    onSeated('ready', ({ room, player }, { isReady }) => {
      player.isReady = isReady === true;
      syncRoom(room);
    });

    onHost('start', 'LOBBY', (room, { minutes }) => {
      if (!MINUTE_OPTIONS.includes(minutes) || !room.players.some(p => p.socket && p.isReady)) return;
      log(`[SHOOTOUT] Room ${room.code}: ${minutes} min with ${room.players.length} players`);
      startRound(room, minutes);
    });

    onSeated('hit', ({ room, player }, { photo }) => {
      const now = Date.now();
      if (room.phase !== 'PLAYING' || !isJpeg(photo) || player.loadedAt > now + RELOAD_SLACK_MS) return;
      player.loadedAt = Math.max(now, player.loadedAt) + reloadMs;
      player.score += 1;
      if (player.photos.length < MAX_PHOTOS) player.photos.push(photo);
      syncRoom(room);
    });

    onHost('again', 'OVER', (room) => {
      room.phase = 'LOBBY';
      room.players.forEach(p => Object.assign(p, { score: 0, photos: [], loadedAt: 0 }));
      syncRoom(room);
    });
  };

  const { rooms, syncRoom } = attachGameRooms(namespace, {
    tag: 'SHOOTOUT',
    maxPlayers: MAX_PLAYERS,
    disconnectGraceMs,
    log,
    createRoom,
    createPlayer,
    stateOf,
    playerStateOf,
    onSeated: sendPhotos,
    onEmpty: stopTimer,
    listen
  });

  return rooms;
};

module.exports = { attachShootoutGame };

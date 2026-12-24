const { isColor, randomColor, matchOf } = require('./color');
const { attachGameRooms } = require('./gameRooms');

// Colour hunt: everyone gets the same patch of colour and looks for the thing around
// them that comes closest to it. The phones send the colour their camera saw; the server
// hands out the patches and compares.
const MAX_PLAYERS = 12;
const ROUND_OPTIONS = [3, 5, 10];

const attachHuntGame = (namespace, {
  searchMs = 45000,
  lastCallMs = 10000, // How long is left to improve once everyone has taken a shot
  resultMs = 8000,
  disconnectGraceMs = 120000,
  log = console.log
} = {}) => {
  // phase: LOBBY -> (SEARCH -> RESULT) x rounds -> OVER -> LOBBY
  const createRoom = () => ({
    phase: 'LOBBY',
    rounds: 0,
    round: 0,
    target: null,
    endsAt: null,
    timer: null
  });

  const createPlayer = () => ({
    isReady: false, // Camera on
    score: 0, // Sum of the matches
    shot: null // This round's best { color, match }
  });

  const stateOf = (room) => ({
    rounds: room.rounds,
    round: room.round,
    target: room.target,
    remainingMs: room.endsAt === null ? null : Math.max(0, room.endsAt - Date.now())
  });

  // How close the others got stays open until the round is over.
  const playerStateOf = ({ isReady, score, shot }, { phase }) => ({
    isReady, score, hasShot: shot !== null, shot: phase === 'SEARCH' ? null : shot
  });

  // Tells a phone about its own shots. `target` says which round they belong to.
  const sendShot = (room, socket, latest = socket.data.seat.player.shot) => {
    const { shot: best } = socket.data.seat.player;
    if (best) socket.emit('shot', { target: room.target, latest, best });
  };

  const stopTimer = (room) => {
    clearTimeout(room.timer);
    room.endsAt = null;
  };
  const setTimer = (room, ms, next) => {
    stopTimer(room);
    room.endsAt = Date.now() + ms;
    room.timer = setTimeout(() => next(room), ms);
  };

  const startRound = (room) => {
    room.phase = 'SEARCH';
    room.round += 1;
    room.target = randomColor(room.target);
    room.players.forEach(p => { p.shot = null; });
    setTimer(room, searchMs, endRound);
    syncRoom(room);
  };

  const endRound = (room) => {
    room.phase = 'RESULT';
    room.players.forEach(p => { p.score += p.shot?.match || 0; });
    setTimer(room, resultMs, room.round < room.rounds ? startRound : endGame);
    syncRoom(room);
    const matches = room.players.map(p => (p.shot ? `${p.shot.match}%` : '-')).join(', ');
    log(`[HUNT] Room ${room.code}: ${room.target} in round ${room.round}: ${matches}`);
  };

  const endGame = (room) => {
    stopTimer(room);
    room.phase = 'OVER';
    syncRoom(room);
  };

  // Nobody waits for phones that cannot look for anything.
  const hurryIfAllShot = (room) => {
    if (room.phase !== 'SEARCH' || room.endsAt - Date.now() <= lastCallMs) return;
    const searching = room.players.filter(p => p.socket && p.isReady);
    if (searching.length > 0 && searching.every(p => p.shot)) setTimer(room, lastCallMs, endRound);
  };

  const listen = ({ onSeated, onHost }) => {
    onSeated('ready', ({ room, player }, { isReady }) => {
      player.isReady = isReady === true;
      hurryIfAllShot(room);
      syncRoom(room);
    });

    onHost('start', 'LOBBY', (room, { rounds }) => {
      if (!ROUND_OPTIONS.includes(rounds) || !room.players.some(p => p.socket && p.isReady)) return;
      room.rounds = rounds;
      log(`[HUNT] Room ${room.code}: ${rounds} rounds with ${room.players.length} players`);
      startRound(room);
    });

    // As often as they like: the best one counts.
    onSeated('shoot', ({ room, player }, { color }) => {
      if (room.phase !== 'SEARCH' || !player.isReady || !isColor(color)) return;
      const latest = { color, match: matchOf(color, room.target) };
      if (!player.shot || latest.match > player.shot.match) player.shot = latest;
      sendShot(room, player.socket, latest);
      hurryIfAllShot(room);
      syncRoom(room);
    });

    onHost('again', 'OVER', (room) => {
      Object.assign(room, { phase: 'LOBBY', round: 0, rounds: 0, target: null });
      room.players.forEach(p => Object.assign(p, { score: 0, shot: null }));
      syncRoom(room);
    });
  };

  const { rooms, syncRoom } = attachGameRooms(namespace, {
    tag: 'HUNT',
    maxPlayers: MAX_PLAYERS,
    disconnectGraceMs,
    log,
    createRoom,
    createPlayer,
    stateOf,
    playerStateOf,
    onSeated: sendShot,
    onAbsence: hurryIfAllShot,
    onEmpty: stopTimer,
    listen
  });

  return rooms;
};

module.exports = { attachHuntGame };

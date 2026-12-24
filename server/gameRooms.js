const { isObject, isId, parseUser, generateRoomCode } = require('./common');

const MAX_PROGRESS_LOGS = 300; // Per player

// The clock of a room: one at a time, in `endsAt` and `timer`.
const stopTimer = (room) => {
  clearTimeout(room.timer);
  room.endsAt = null;
};
const startTimer = (room, ms, next) => {
  stopTimer(room);
  room.endsAt = Date.now() + ms;
  room.timer = setTimeout(() => next(room), ms);
};
const remainingMs = (room) => (room.endsAt === null ? null : Math.max(0, room.endsAt - Date.now()));

// Rooms with seats, for the games on their own namespace: creating and joining,
// getting one's seat back after losing the connection, leaving, and passing on the
// host role. What happens inside a room is up to the game.
//
//   createRoom()            the game's own room fields; must include `phase`
//   createPlayer(room)      the game's own player fields
//   stateOf(room)           what everyone in the room gets to see
//   playerStateOf(player, room)  the same for each player
//   onSeated(room, socket)  someone sat down or came back
//   onAbsence(room)         someone left or lost the connection
//   onEmpty(room)           the room is about to disappear
//   listen({ onSeated, onHost, fail })  registers the game's events on a socket
//
// Seats are { userId, secret, name, socket } plus the game's fields; `socket` is null
// while the connection is lost.
const attachGameRooms = (namespace, {
  tag, maxPlayers, disconnectGraceMs, log, createRoom, createPlayer, stateOf, playerStateOf, listen,
  onSeated: onSeatTaken = () => {}, onAbsence = () => {}, onEmpty = () => {}
}) => {
  const rooms = new Map();

  const sendTo = (room, event, payload) => room.players.forEach(p => p.socket?.emit(event, payload));
  const fullStateOf = (room) => ({
    gameCode: room.code,
    phase: room.phase,
    ...stateOf(room),
    players: room.players.map(p => ({
      userId: p.userId,
      name: p.name,
      isHost: p.userId === room.hostUserId,
      isOnline: !!p.socket,
      ...playerStateOf(p, room)
    }))
  });
  const syncRoom = (room) => sendTo(room, 'state', fullStateOf(room));

  const logProgress = (room, player, step) => log(`[${tag}] Room ${room.code}, ${player.name}: ${step}`);

  const removePlayer = (room, player) => {
    clearTimeout(player.removalTimer);
    if (player.socket) player.socket.data.seat = null;
    room.players = room.players.filter(p => p !== player);
    log(`[${tag}] ${player.name} left room ${room.code}`);
    if (room.players.length === 0) {
      onEmpty(room);
      rooms.delete(room.code);
      return;
    }
    if (room.hostUserId === player.userId) {
      room.hostUserId = (room.players.find(p => p.socket) || room.players[0]).userId;
    }
    onAbsence(room);
    syncRoom(room);
  };

  const leaveRooms = (userId, secret, exceptRoom = null) => {
    rooms.forEach(room => {
      if (room === exceptRoom) return;
      const player = room.players.find(p => p.userId === userId && p.secret === secret);
      if (player) removePlayer(room, player);
    });
  };

  const seatPlayer = (room, user, socket) => {
    const player = { ...user, socket, removalTimer: null, progressLogged: 0, ...createPlayer(room) };
    room.players.push(player);
    socket.data.seat = { room, player };
  };

  namespace.on('connection', (socket) => {
    const fail = (code) => socket.emit('error', { code });
    // A malformed payload must never take down the process, which holds every room.
    const on = (event, handler) => socket.on(event, (payload) => {
      try {
        handler(isObject(payload) ? payload : {});
      } catch (err) {
        console.error(`[ERROR] ${tag} ${event}:`, err);
        fail('UNKNOWN');
      }
    });
    const onSeated = (event, handler) => on(event, (payload) => {
      const { seat } = socket.data;
      if (seat) handler(seat, payload);
    });
    const onHost = (event, requiredPhase, handler) => onSeated(event, ({ room, player }, payload) => {
      if (room.hostUserId !== player.userId || room.phase !== requiredPhase) return;
      handler(room, payload);
    });

    on('create-room', ({ userData }) => {
      const user = parseUser(userData);
      if (!user) return fail('BAD_REQUEST');
      leaveRooms(user.userId, user.secret);
      if (socket.data.seat) removePlayer(socket.data.seat.room, socket.data.seat.player);
      const room = { code: generateRoomCode(rooms), hostUserId: user.userId, players: [], ...createRoom() };
      rooms.set(room.code, room);
      seatPlayer(room, user, socket);
      syncRoom(room);
      log(`[${tag}] ${user.name} created room ${room.code}`);
    });

    on('join-room', ({ gameCode, userData }) => {
      const user = parseUser(userData);
      if (!user) return fail('BAD_REQUEST');
      const room = rooms.get(String(gameCode));
      if (!room) return fail('ROOM_NOT_FOUND');
      const seated = room.players.find(p => p.userId === user.userId);
      if (seated && seated.secret !== user.secret) return fail('BAD_REQUEST');
      if (!seated && room.players.length >= maxPlayers) return fail('ROOM_FULL');
      leaveRooms(user.userId, user.secret, room);
      const previous = socket.data.seat;
      if (previous && previous.player !== seated) removePlayer(previous.room, previous.player);

      if (seated) {
        clearTimeout(seated.removalTimer);
        if (seated.socket && seated.socket !== socket) {
          seated.socket.data.seat = null;
          seated.socket.emit('error', { code: 'SESSION_REPLACED' });
        }
        seated.socket = socket;
        socket.data.seat = { room, player: seated };
      } else {
        seatPlayer(room, user, socket);
      }
      syncRoom(room);
      onSeatTaken(room, socket);
      log(`[${tag}] ${user.name} ${seated ? 'is back in' : 'joined'} room ${room.code}`);
    });

    on('leave-room', ({ userId, secret }) => {
      if (isId(userId) && isId(secret)) leaveRooms(userId, secret);
    });

    // A client coming back to the foreground, or one that noticed a gap.
    onSeated('sync-room', ({ room }) => {
      socket.emit('state', fullStateOf(room));
      onSeatTaken(room, socket);
    });

    // How far someone got. Only for the log: there is no other way to see where
    // real phones get stuck.
    onSeated('progress', ({ room, player }, { step }) => {
      if (typeof step !== 'string' || player.progressLogged >= MAX_PROGRESS_LOGS) return;
      player.progressLogged += 1;
      logProgress(room, player, step.slice(0, 100).replace(/[^\w .,:()-]/g, ''));
    });

    listen({ onSeated, onHost, fail });

    socket.on('disconnect', () => {
      const { seat } = socket.data;
      if (!seat) return;
      const { room, player } = seat;
      player.socket = null;
      player.removalTimer = setTimeout(() => removePlayer(room, player), disconnectGraceMs);
      onAbsence(room);
      syncRoom(room);
    });
  });

  return { rooms, syncRoom, sendTo, logProgress };
};

module.exports = { attachGameRooms, startTimer, stopTimer, remainingMs };

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const compression = require('compression');
const path = require('path');
const wordsData = require('../src/assets/spy/words_comprehensive.json');
const musicPairsData = require('./music_pairs.json');
const { isObject, isId, clamp, shuffle, parseUser, generateRoomCode } = require('./common');
const { attachHuntGame } = require('./huntGame');
const { attachPaintGame } = require('./paintGame');
const { attachShootoutGame } = require('./shootoutGame');
const { attachDrawGame } = require('./drawGame');
const sketchGame = require('./sketchGame');
const actGame = require('./actGame');
const { createTurns } = require('./turns');

const DIST_DIR = path.join(__dirname, '../dist');
const AUDIO_BASE_PATH = '/audio/music-spy/';
const MIN_PLAYERS = 3;
const GAME_TYPES = ['word', 'music', 'sketch', 'act'];

// --- Pure helpers ---

const categoriesFor = (language) => wordsData.categories.filter(c => c.language === language);
// [all, the ones a new room starts with]
const categoryNames = (gameType, language) => {
  if (gameType === 'sketch') return [sketchGame.CATEGORIES, sketchGame.DEFAULT_CATEGORIES];
  if (gameType === 'act') return [[], []];
  const categories = categoriesFor(language);
  return [categories.map(c => c.name), categories.filter(c => !c.adult).map(c => c.name)];
};

// How many spies/blanks a game of this size gets. In auto mode the counts follow
// the number of players; otherwise the host's choice is capped so that spies are
// always outnumbered at the start and at least two players share the common word.
const resolveRoleCounts = (settings, playerCount) => {
  const total = Math.max(MIN_PLAYERS, playerCount);
  const maxSpyCount = Math.floor((total - 1) / 2);
  const spyCount = settings.autoRoles
    ? Math.max(1, Math.floor(total / 4))
    : clamp(settings.spyCount, 1, maxSpyCount);
  const maxWhiteboardCount = clamp(total - spyCount - 2, 0, 2);
  const whiteboardCount = settings.autoRoles
    ? (total > 5 ? 1 : 0)
    : clamp(settings.whiteboardCount, 0, maxWhiteboardCount);
  return { spyCount, whiteboardCount, maxSpyCount, maxWhiteboardCount };
};

// Only known, well-formed settings make it into a room.
const applySettings = (gameType, current, incoming, playerCount) => {
  const next = { ...current };
  if (!isObject(incoming)) return next;

  const picksCount = Number.isInteger(incoming.spyCount) || Number.isInteger(incoming.whiteboardCount);
  if (picksCount || incoming.autoRoles === false) {
    // Leaving auto mode (picking a number does too) starts from the counts on screen.
    const shown = resolveRoleCounts(current, playerCount);
    next.autoRoles = false;
    next.spyCount = Number.isInteger(incoming.spyCount) ? incoming.spyCount : shown.spyCount;
    next.whiteboardCount = Number.isInteger(incoming.whiteboardCount) ? incoming.whiteboardCount : shown.whiteboardCount;
  } else if (incoming.autoRoles === true) {
    next.autoRoles = true;
  }
  if (typeof incoming.surpriseMode === 'boolean') next.surpriseMode = incoming.surpriseMode;

  if (incoming.wordbankLanguage === 'zh' || incoming.wordbankLanguage === 'en') {
    if (incoming.wordbankLanguage !== next.wordbankLanguage) {
      next.wordbankLanguage = incoming.wordbankLanguage;
      next.selectedCategories = categoryNames(gameType, incoming.wordbankLanguage)[1];
    }
  }
  if (Array.isArray(incoming.selectedCategories)) {
    const chosen = categoryNames(gameType, next.wordbankLanguage)[0]
      .filter(name => incoming.selectedCategories.includes(name));
    if (chosen.length > 0) next.selectedCategories = chosen;
  }
  return next;
};

const initialSettings = (gameType) => ({
  autoRoles: true,
  spyCount: 1,
  whiteboardCount: 0,
  surpriseMode: false,
  wordbankLanguage: 'zh',
  selectedCategories: categoryNames(gameType, 'zh')[1]
});

// Returns what each side is given: { regular: {word, audioUrl}, spy: {word, audioUrl} }
const drawCards = (gameType, settings) => {
  if (gameType === 'music') {
    const [regular, spy] = shuffle(musicPairsData.songs)
      .map(song => ({ word: song.title, audioUrl: AUDIO_BASE_PATH + song.file }));
    return { regular, spy };
  }
  const pool = categoriesFor(settings.wordbankLanguage).filter(c => settings.selectedCategories.includes(c.name));
  const category = pool[Math.floor(Math.random() * pool.length)];
  const wordSet = category.words[Math.floor(Math.random() * category.words.length)];
  const [regular, spy] = shuffle(wordSet).map(word => ({ word, audioUrl: null }));
  return { regular, spy };
};

const dealRoles = (settings, playerCount) => {
  const { spyCount, whiteboardCount } = resolveRoleCounts(settings, playerCount);
  return shuffle(Array.from({ length: playerCount }, (_, i) => {
    if (i < spyCount) return 'SPY';
    return i < spyCount + whiteboardCount ? 'WHITEBOARD' : 'REGULAR';
  }));
};

// Returns { hands }, one hand { role, cardType, word, audioUrl } per player.
const dealSpyGame = (gameType, settings, playerCount) => {
  const cards = drawCards(gameType, settings);
  const handFor = (role) => {
    if (role === 'WHITEBOARD') return { role, cardType: 'BLANK', word: '', audioUrl: null };
    // Surprise mode: the spy gets nothing to go on, and knows it.
    if (role === 'SPY' && settings.surpriseMode) return { role, cardType: 'BLIND_SPY', word: '', audioUrl: null };
    return { role, cardType: 'NORMAL', ...(role === 'SPY' ? cards.spy : cards.regular) };
  };
  return { hands: dealRoles(settings, playerCount).map(handFor) };
};

// --- Server ---

const createGameServer = ({
  disconnectGraceMs = 120000, // How long a dropped player keeps their seat
  emptyRoomTtlMs = 120000,
  hunt = {}, // Overrides for the color hunt, see attachHuntGame
  paint = {}, // The same for the wall painting game, see attachPaintGame
  shootout = {}, // The same for the shootout, see attachShootoutGame
  draw = {}, // The same for Draw & Guess, see attachDrawGame
  // How long a turn takes in the editions of the spy game in which people take turns
  strokeMs = 30000,
  actMs = 60000,
  pickTwist, // For surprise mode in these editions, see twist.js
  log = console.log
} = {}) => {
  const app = express();
  app.use(cors());
  app.use(compression()); // The AR engine alone is 6.5 MB uncompressed
  app.use(express.static(DIST_DIR));
  // Catch-all route to serve index.html for client-side routing. A path with a
  // file extension is a missing asset, not a page.
  app.get('*', (req, res) => {
    if (path.extname(req.path)) return res.sendStatus(404);
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: '*', // In production, replace with your frontend URL
      methods: ['GET', 'POST']
    }
  });

  // code -> { code, gameType, players, hostUserId, settings, gameState, game, used, expiryTimer }
  //   players: [{ userId, secret, name, socketId, isDisconnected, timeoutAt, removalTimer }]
  //   game:    { roster, votes, phase, roundResult, result }, null while waiting. The
  //            sketch and acting editions add { twist, turns }, the former also { sketch }.
  //   phase:   VOTING -> ROUND_RESULT -> VOTING ... In those two editions, TURNS comes
  //            before every VOTING. OVER at the end.
  //   used:    words or scenes that these two editions have already had in this room
  const rooms = new Map();

  // --- State sent to clients ---

  const onlinePlayers = (room) => room.players.filter(p => !p.isDisconnected);
  const aliveIds = (game) => game.roster.filter(p => p.isAlive).map(p => p.userId);

  // Everything one player may know about the round. Nobody else's role or word is
  // in here, and players are not told their own role unless the rules say so.
  const gameViewFor = (room, userId) => {
    const { game } = room;
    if (!game) return null;
    const me = game.roster.find(p => p.userId === userId && !p.hasLeft);
    return {
      phase: game.phase,
      participants: game.roster.filter(p => !p.hasLeft).map(p => p.userId),
      alivePlayers: aliveIds(game),
      voters: [...game.votes.keys()],
      myVote: game.votes.get(userId) || null,
      myCard: me ? { type: me.cardType, word: me.word, audioUrl: me.audioUrl } : null,
      roundResult: game.phase === 'ROUND_RESULT' ? game.roundResult : null,
      result: game.result,
      turns: game.turns ? turns.viewFor(game) : null,
      sketch: game.sketch ? sketchTable.viewFor(game) : null
    };
  };

  const roomStateFor = (room, userId) => ({
    gameCode: room.code,
    gameType: room.gameType,
    gameState: room.gameState,
    players: room.players.map(p => ({
      userId: p.userId,
      name: p.name,
      isHost: p.userId === room.hostUserId,
      isDisconnected: p.isDisconnected,
      timeoutAt: p.timeoutAt
    })),
    settings: { ...room.settings, ...resolveRoleCounts(room.settings, onlinePlayers(room).length) },
    game: gameViewFor(room, userId)
  });

  // Every change ends here: each player gets their own full snapshot, so a client
  // that refreshed, reconnected or missed something is always brought up to date.
  const syncRoom = (room) => {
    onlinePlayers(room).forEach(p => io.to(p.socketId).emit('room-state', roomStateFor(room, p.userId)));
  };

  const sendAll = (room, event, payload, exceptUserId = null) => {
    onlinePlayers(room).forEach(p => { if (p.userId !== exceptUserId) io.to(p.socketId).emit(event, payload); });
  };
  const turns = createTurns({ syncRoom, onTimeUp: (room) => { if (room.game.sketch) sketchTable.cutOff(room); } });
  const sketchTable = sketchGame.createSketchTable({ turns, syncRoom, sendAll });

  // --- Round logic ---

  const finishGame = (room, winner) => {
    turns.stop(room.game);
    room.gameState = 'GAME_OVER';
    room.game.phase = 'OVER';
    room.game.result = {
      winner,
      twist: room.game.twist,
      players: room.game.roster.map(({ userId, name, role, word, hasLeft }) => ({ userId, name, role, word, hasLeft }))
    };
    log(`[GAME] Room ${room.code}: over, ${winner} win`);
  };

  const findWinner = (game) => {
    const alive = game.roster.filter(p => p.isAlive);
    // Nobody can win a game in which everyone was fooled.
    if (game.twist) return alive.length < MIN_PLAYERS ? 'NOBODY' : null;
    const spies = alive.filter(p => p.role === (game.sketch ? 'WHITEBOARD' : 'SPY')).length;
    if (spies === 0) return 'REGULARS';
    if (spies >= alive.length - spies) return 'SPIES';
    return null;
  };

  const tallyVotes = (room) => {
    const { game } = room;
    const tallies = {};
    game.votes.forEach(target => { tallies[target] = (tallies[target] || 0) + 1; });
    const maxVotes = Math.max(...Object.values(tallies));
    // Pick one randomly if tied
    const [eliminatedUserId] = shuffle(Object.keys(tallies).filter(id => tallies[id] === maxVotes));
    const eliminated = game.roster.find(p => p.userId === eliminatedUserId);
    eliminated.isAlive = false;
    game.votes.clear();

    // The first vote is where a surprise comes out.
    const winner = game.twist ? 'NOBODY' : findWinner(game);
    if (winner) {
      finishGame(room, winner);
    } else {
      game.phase = 'ROUND_RESULT';
      game.roundResult = { eliminatedName: eliminated.name, eliminatedRole: eliminated.role };
    }
  };

  const tallyIfEveryoneVoted = (room) => {
    const { game } = room;
    if (game.phase === 'VOTING' && game.votes.size === aliveIds(game).length) tallyVotes(room);
  };

  // A player who is gone for good can neither vote nor be voted for.
  const dropFromGame = (room, userId) => {
    const { game } = room;
    const entry = game.roster.find(p => p.userId === userId && !p.hasLeft);
    if (!entry) return;
    entry.hasLeft = true;
    entry.isAlive = false;
    game.votes.delete(userId);
    // Whoever voted for them gets to vote again.
    game.votes.forEach((target, voter) => { if (target === userId) game.votes.delete(voter); });

    const winner = findWinner(game);
    if (winner) return finishGame(room, winner);
    if (game.sketch && turns.isCurrent(room, userId)) sketchTable.cutOff(room);
    if (game.turns) turns.drop(room, userId);
    tallyIfEveryoneVoted(room);
  };

  // Returns { hands, twist }
  const deal = ({ gameType, settings, used }, playerCount) => {
    if (gameType === 'sketch') return sketchGame.dealSketch(settings, used, playerCount, pickTwist);
    if (gameType === 'act') return actGame.dealAct(settings, used, dealRoles(settings, playerCount), pickTwist);
    return dealSpyGame(gameType, settings, playerCount);
  };

  const startGame = (room) => {
    const participants = onlinePlayers(room);
    if (participants.length < MIN_PLAYERS) return;

    const { hands, twist = null } = deal(room, participants.length);

    room.gameState = 'IN_GAME';
    room.game = {
      roster: participants.map((p, i) => ({
        userId: p.userId, name: p.name, isAlive: true, hasLeft: false, ...hands[i]
      })),
      votes: new Map(), // voter userId -> target userId
      phase: 'VOTING',
      roundResult: null,
      result: null,
      twist
    };
    if (room.gameType === 'sketch') {
      sketchTable.start(room);
      turns.start(room, strokeMs);
    } else if (room.gameType === 'act') {
      turns.start(room, actMs);
    }
    log(`[GAME] Room ${room.code} (${room.gameType}) started. Players: ${participants.length}`);
  };

  // --- Room membership ---

  const removePlayer = (room, player) => {
    clearTimeout(player.removalTimer);
    room.players = room.players.filter(p => p !== player);
    log(`[ROOM] ${player.name} left room ${room.code}`);

    if (room.players.length === 0) {
      turns.stop(room.game);
      room.hostUserId = null;
      room.gameState = 'WAITING';
      room.game = null;
      room.expiryTimer = setTimeout(() => {
        rooms.delete(room.code);
        log(`[ROOM] Room ${room.code} expired`);
      }, emptyRoomTtlMs);
      return;
    }

    if (room.hostUserId === player.userId) {
      const nextHost = onlinePlayers(room)[0] || room.players[0];
      room.hostUserId = nextHost.userId;
      log(`[ROOM] Room ${room.code}: host is now ${nextHost.name}`);
    }
    if (room.gameState === 'IN_GAME') dropFromGame(room, player.userId);
    syncRoom(room);
  };

  // `secret` never leaves the server, so knowing someone's userId is not enough
  // to remove them or take their seat.
  const leaveRooms = (userId, secret, exceptCode = null) => {
    rooms.forEach(room => {
      if (room.code === exceptCode) return;
      const player = room.players.find(p => p.userId === userId && p.secret === secret);
      if (player) removePlayer(room, player);
    });
  };

  const seatPlayer = (room, user, socket) => {
    // One connection holds one seat.
    rooms.forEach(other => {
      const previous = other.players.find(p => p.socketId === socket.id);
      if (previous) removePlayer(other, previous);
    });
    clearTimeout(room.expiryTimer);
    room.players.push({ ...user, socketId: socket.id, isDisconnected: false, timeoutAt: null, removalTimer: null });
    // The first one into an empty room hosts it, otherwise nobody could start a game.
    if (!room.hostUserId) room.hostUserId = user.userId;
  };

  io.on('connection', (socket) => {
    const fail = (code) => socket.emit('error', { code });

    // Payloads come from the network: a malformed one must never take down the
    // process, which holds every room in memory.
    const on = (event, handler) => socket.on(event, (payload) => {
      try {
        handler(isObject(payload) ? payload : {});
      } catch (err) {
        console.error(`[ERROR] ${event}:`, err);
        fail('UNKNOWN');
      }
    });

    // Who is acting is decided by the connection, never by ids in the payload.
    const locate = () => {
      for (const room of rooms.values()) {
        const player = room.players.find(p => p.socketId === socket.id);
        if (player) return { room, player, isHost: room.hostUserId === player.userId };
      }
      return null;
    };
    const sendDrawing = (room) => {
      if (room.game?.sketch) socket.emit('drawing', sketchTable.drawingOf(room));
    };
    const onHostAction = (event, requiredState, action) => on(event, (payload) => {
      const seat = locate();
      if (!seat || !seat.isHost || seat.room.gameState !== requiredState) return;
      action(seat.room, payload);
      syncRoom(seat.room);
    });

    on('create-room', ({ userData, settings, gameType }) => {
      const user = parseUser(userData);
      if (!user) return fail('BAD_REQUEST');
      leaveRooms(user.userId, user.secret);

      const type = GAME_TYPES.includes(gameType) ? gameType : 'word';
      const room = {
        code: generateRoomCode(rooms),
        gameType: type,
        players: [],
        hostUserId: null,
        settings: applySettings(type, initialSettings(type), settings, 1),
        gameState: 'WAITING',
        game: null,
        used: new Set(),
        expiryTimer: null
      };
      rooms.set(room.code, room);
      seatPlayer(room, user, socket);
      syncRoom(room);
      log(`[ROOM] ${user.name} created ${room.gameType} room ${room.code}`);
    });

    on('join-room', ({ gameCode, userData, gameType }) => {
      const user = parseUser(userData);
      if (!user) return fail('BAD_REQUEST');
      const room = rooms.get(String(gameCode));
      if (!room) return fail('ROOM_NOT_FOUND');
      // Reject joins from the wrong game mode (e.g. a word-game client trying to
      // join a music room via a shared code).
      if (room.gameType !== (gameType || 'word')) return fail('WRONG_GAME_MODE');

      const seated = room.players.find(p => p.userId === user.userId);
      if (seated && seated.secret !== user.secret) return fail('BAD_REQUEST');
      leaveRooms(user.userId, user.secret, room.code);

      if (seated) {
        clearTimeout(seated.removalTimer);
        // The same player opened the room in another tab: only the newest one plays.
        if (seated.socketId !== socket.id && !seated.isDisconnected) {
          io.to(seated.socketId).emit('error', { code: 'SESSION_REPLACED' });
        }
        Object.assign(seated, { socketId: socket.id, isDisconnected: false, timeoutAt: null, removalTimer: null });
        sketchTable.endStroke(room, user.userId); // Begun on the connection that was lost
      } else {
        seatPlayer(room, user, socket);
      }
      sendDrawing(room);
      syncRoom(room);
      log(`[ROOM] ${user.name} ${seated ? 'is back in' : 'joined'} room ${room.code}`);
    });

    on('leave-room', ({ userId, secret }) => {
      if (isId(userId) && isId(secret)) leaveRooms(userId, secret);
    });

    // A client coming back to the foreground asks whether it missed anything.
    on('sync-room', () => {
      const seat = locate();
      if (!seat) return;
      sendDrawing(seat.room);
      socket.emit('room-state', roomStateFor(seat.room, seat.player.userId));
    });

    onHostAction('update-settings', 'WAITING', (room, { settings }) => {
      room.settings = applySettings(room.gameType, room.settings, settings, onlinePlayers(room).length);
    });

    onHostAction('start-game', 'WAITING', startGame);

    on('submit-vote', ({ targetUserId }) => {
      const seat = locate();
      if (!seat || seat.room.gameState !== 'IN_GAME') return;
      const { room, player } = seat;
      const alive = aliveIds(room.game);
      if (room.game.phase !== 'VOTING' || room.game.votes.has(player.userId)) return;
      if (!alive.includes(player.userId) || !alive.includes(targetUserId) || targetUserId === player.userId) return;

      room.game.votes.set(player.userId, targetUserId);
      tallyIfEveryoneVoted(room);
      syncRoom(room);
    });

    onHostAction('next-round', 'IN_GAME', (room) => {
      const { game } = room;
      if (game.phase !== 'ROUND_RESULT') return;
      game.phase = 'VOTING';
      game.roundResult = null;
      if (game.turns) turns.startLap(room);
    });

    on('ink', (payload) => {
      const seat = locate();
      if (seat) sketchTable.addInk(seat.room, seat.player.userId, payload);
    });
    on('end-stroke', () => {
      const seat = locate();
      if (seat) sketchTable.endStroke(seat.room, seat.player.userId);
    });
    // The performer has finished early, or the host moves on because they are offline.
    on('end-turn', () => {
      const seat = locate();
      if (seat?.room.gameType !== 'act' || seat.room.game?.phase !== 'TURNS') return;
      const { room, player, isHost } = seat;
      const performer = room.players.find(p => p.userId === room.game.turns.currentId);
      if (performer !== player && !(isHost && performer?.isDisconnected)) return;
      turns.next(room);
      syncRoom(room);
    });

    onHostAction('play-again', 'GAME_OVER', (room) => {
      room.gameState = 'WAITING';
      room.game = null;
    });

    socket.on('disconnect', () => {
      const seat = locate();
      if (!seat) return;
      const { room, player } = seat;
      sketchTable.endStroke(room, player.userId); // The pen is not coming back up by itself
      player.isDisconnected = true;
      player.timeoutAt = Date.now() + disconnectGraceMs;
      player.removalTimer = setTimeout(() => removePlayer(room, player), disconnectGraceMs);
      syncRoom(room);
      log(`[ROOM] ${player.name} disconnected from room ${room.code}`);
    });
  });

  const huntRooms = attachHuntGame(io.of('/hunt'), { disconnectGraceMs, log, ...hunt });
  const paintRooms = attachPaintGame(io.of('/paint'), { disconnectGraceMs, log, ...paint });
  const shootoutRooms = attachShootoutGame(io.of('/shootout'), { disconnectGraceMs, log, ...shootout });
  const drawRooms = attachDrawGame(io.of('/draw'), { disconnectGraceMs, log, ...draw });

  return { app, server, io, rooms, huntRooms, paintRooms, shootoutRooms, drawRooms };
};

module.exports = { createGameServer, resolveRoleCounts, shuffle };

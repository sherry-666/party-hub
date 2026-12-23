const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const wordsData = require('../src/assets/spy/words_comprehensive.json');
const musicPairsData = require('./music_pairs.json');

const DIST_DIR = path.join(__dirname, '../dist');
const AUDIO_BASE_PATH = '/audio/music-spy/';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excluded O, 0, I, 1 for clarity
const MIN_PLAYERS = 3;
const MAX_NAME_LENGTH = 20;
const MAX_ID_LENGTH = 100;

// --- Pure helpers ---

const isObject = (value) => value !== null && typeof value === 'object';
const isId = (value) => typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

// Fisher-Yates. `sort(() => 0.5 - Math.random())` is not uniform: it made the
// host (always first in the list) the spy far more often than anyone else.
const shuffle = (items) => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

const categoriesFor = (language) => wordsData.categories.filter(c => c.language === language);
const defaultCategoryNames = (language) => categoriesFor(language).filter(c => !c.adult).map(c => c.name);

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
const applySettings = (current, incoming, playerCount) => {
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
      next.selectedCategories = defaultCategoryNames(incoming.wordbankLanguage);
    }
  }
  if (Array.isArray(incoming.selectedCategories)) {
    const chosen = categoriesFor(next.wordbankLanguage)
      .map(c => c.name)
      .filter(name => incoming.selectedCategories.includes(name));
    if (chosen.length > 0) next.selectedCategories = chosen;
  }
  return next;
};

const initialSettings = () => ({
  autoRoles: true,
  spyCount: 1,
  whiteboardCount: 0,
  surpriseMode: false,
  wordbankLanguage: 'zh',
  selectedCategories: defaultCategoryNames('zh')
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

// --- Server ---

const createGameServer = ({
  disconnectGraceMs = 120000, // How long a dropped player keeps their seat
  emptyRoomTtlMs = 120000,
  log = console.log
} = {}) => {
  const app = express();
  app.use(cors());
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

  // code -> { code, gameType, players, hostUserId, settings, gameState, game, expiryTimer }
  //   players: [{ userId, secret, name, socketId, isDisconnected, timeoutAt, removalTimer }]
  //   game:    { roster, votes, phase, roundResult, result }, null while waiting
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
      participants: game.roster.filter(p => !p.hasLeft).map(p => p.userId),
      alivePlayers: aliveIds(game),
      voters: [...game.votes.keys()],
      myVote: game.votes.get(userId) || null,
      myCard: me ? { type: me.cardType, word: me.word, audioUrl: me.audioUrl } : null,
      roundResult: game.phase === 'ROUND_RESULT' ? game.roundResult : null,
      result: game.result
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

  // --- Round logic ---

  const finishGame = (room, winner) => {
    room.gameState = 'GAME_OVER';
    room.game.result = {
      winner,
      players: room.game.roster.map(({ userId, name, role, word, hasLeft }) => ({ userId, name, role, word, hasLeft }))
    };
    log(`[GAME] Room ${room.code}: over, ${winner} win`);
  };

  const findWinner = (game) => {
    const alive = game.roster.filter(p => p.isAlive);
    const spies = alive.filter(p => p.role === 'SPY').length;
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

    const winner = findWinner(game);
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
    if (winner) finishGame(room, winner);
    else tallyIfEveryoneVoted(room);
  };

  const startGame = (room) => {
    const participants = onlinePlayers(room);
    if (participants.length < MIN_PLAYERS) return;

    const { spyCount, whiteboardCount } = resolveRoleCounts(room.settings, participants.length);
    const roles = shuffle(participants.map((_, i) => {
      if (i < spyCount) return 'SPY';
      return i < spyCount + whiteboardCount ? 'WHITEBOARD' : 'REGULAR';
    }));
    const cards = drawCards(room.gameType, room.settings);
    const cardFor = (role) => {
      if (role === 'WHITEBOARD') return { cardType: 'BLANK', word: '', audioUrl: null };
      // Surprise mode: the spy gets nothing to go on, and knows it.
      if (role === 'SPY' && room.settings.surpriseMode) return { cardType: 'BLIND_SPY', word: '', audioUrl: null };
      return { cardType: 'NORMAL', ...(role === 'SPY' ? cards.spy : cards.regular) };
    };

    room.gameState = 'IN_GAME';
    room.game = {
      roster: participants.map((p, i) => ({
        userId: p.userId, name: p.name, role: roles[i], isAlive: true, hasLeft: false, ...cardFor(roles[i])
      })),
      votes: new Map(), // voter userId -> target userId
      phase: 'VOTING',
      roundResult: null,
      result: null
    };
    log(`[GAME] Room ${room.code} (${room.gameType}) started. Players: ${participants.length}, Spies: ${spyCount}, Whiteboards: ${whiteboardCount}`);
  };

  // --- Room membership ---

  const removePlayer = (room, player) => {
    clearTimeout(player.removalTimer);
    room.players = room.players.filter(p => p !== player);
    log(`[ROOM] ${player.name} left room ${room.code}`);

    if (room.players.length === 0) {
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

  const generateRoomCode = () => {
    let code;
    do {
      code = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    } while (rooms.has(code));
    return code;
  };

  const parseUser = (userData) => {
    if (!isObject(userData) || !isId(userData.userId) || !isId(userData.secret) || typeof userData.name !== 'string') return null;
    const name = userData.name.trim().slice(0, MAX_NAME_LENGTH);
    return name ? { userId: userData.userId, secret: userData.secret, name } : null;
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

      const room = {
        code: generateRoomCode(),
        gameType: gameType === 'music' ? 'music' : 'word',
        players: [],
        hostUserId: null,
        settings: applySettings(initialSettings(), settings, 1),
        gameState: 'WAITING',
        game: null,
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
      } else {
        seatPlayer(room, user, socket);
      }
      syncRoom(room);
      log(`[ROOM] ${user.name} ${seated ? 'is back in' : 'joined'} room ${room.code}`);
    });

    on('leave-room', ({ userId, secret }) => {
      if (isId(userId) && isId(secret)) leaveRooms(userId, secret);
    });

    // A client coming back to the foreground asks whether it missed anything.
    on('sync-room', () => {
      const seat = locate();
      if (seat) socket.emit('room-state', roomStateFor(seat.room, seat.player.userId));
    });

    onHostAction('update-settings', 'WAITING', (room, { settings }) => {
      room.settings = applySettings(room.settings, settings, onlinePlayers(room).length);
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

    onHostAction('next-round', 'IN_GAME', ({ game }) => {
      game.phase = 'VOTING';
      game.roundResult = null;
    });

    onHostAction('play-again', 'GAME_OVER', (room) => {
      room.gameState = 'WAITING';
      room.game = null;
    });

    socket.on('disconnect', () => {
      const seat = locate();
      if (!seat) return;
      const { room, player } = seat;
      player.isDisconnected = true;
      player.timeoutAt = Date.now() + disconnectGraceMs;
      player.removalTimer = setTimeout(() => removePlayer(room, player), disconnectGraceMs);
      syncRoom(room);
      log(`[ROOM] ${player.name} disconnected from room ${room.code}`);
    });
  });

  return { app, server, io, rooms };
};

module.exports = { createGameServer, resolveRoleCounts, shuffle };

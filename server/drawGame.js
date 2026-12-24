const { isObject, isId, clamp, parseUser, generateRoomCode } = require('./common');
// language -> category -> [easy, medium, hard] -> words. "a/b/c" is one word that
// is shown as "a" and may also be answered as "b" or "c".
const WORDS = require('./draw_words.json');

const MIN_PLAYERS = 3;
const MAX_PLAYERS = 12;
const TURN_OPTIONS = [1, 2, 3]; // How often everyone draws
const SECONDS_OPTIONS = [60, 80, 100]; // Time per drawing
const CATEGORIES = Object.keys(WORDS.zh);
const DEFAULT_CATEGORIES = ['food', 'animals', 'life', 'idioms'];

const PICK_SECONDS = 15;
const REVEAL_SECONDS = 10;
const DRAWER_GRACE_SECONDS = 20; // How long a turn waits for a drawer who dropped out
const LETTER_HINT_SECONDS = 15;

const MULTIPLIERS = [1, 1.5, 2]; // By difficulty
const GUESS_POINTS = [10, 8, 6];
const LATER_GUESS_POINTS = 4;
const DRAWER_POINTS = 4; // Per player who got it

const MAX_GUESS_LENGTH = 40;
const FEED_LENGTH = 8;
const GUESSES_PER_SECOND = 2;
const GUESS_BURST = 6;

// Drawings live on a square of PAPER x PAPER units, whatever the screen size.
const PAPER = 1000;
const COLOR_COUNT = 17; // The palette plus the eraser
const SIZE_COUNT = 3;
const MAX_BATCH = 600; // Numbers per message: x, y, x, y, ...
const MAX_INK = 60000; // Numbers per drawing, far beyond what fits into 100 seconds
const MAX_ACTIONS = 3000;

// --- Words ---

const answersOf = (entry) => entry.split('/');
const lettersOnly = (text) => text.replace(/[^\p{L}\p{N}]/gu, '');

// What a guess is compared by: no case, spaces or punctuation, and in English no
// leading article or plural "s" either.
const normalize = (text, language) => {
  const plain = text.normalize('NFKC').toLowerCase().trim();
  if (language !== 'en') return lettersOnly(plain);
  const letters = lettersOnly(plain.replace(/^(a|an|the)\s+/, ''));
  return letters.length > 2 ? letters.replace(/s$/, '') : letters;
};

const isOneLetterOff = (a, b) => {
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return Math.max(a.length, b.length) - start - end === 1;
};

// 'right', 'inside' (the answer with something around it), 'close' or 'wrong'
const judgeGuess = (guess, entry, language) => {
  const given = normalize(guess, language);
  const answers = answersOf(entry).map(answer => normalize(answer, language));
  if (answers.includes(given)) return 'right';
  // Short English words turn up inside unrelated ones ("cat" in "catch").
  const tooShort = (answer) => answer.length < (language === 'en' ? 5 : 2);
  if (answers.some(answer => !tooShort(answer) && given.includes(answer))) return 'inside';
  const isClose = language === 'en'
    ? (answer) => answer.length >= 4 && isOneLetterOff(given, answer)
    // Same length only: otherwise single characters could be tried one by one.
    : (answer) => given.length === answer.length && isOneLetterOff(given, answer);
  return answers.some(isClose) ? 'close' : 'wrong';
};

// Which letters of the word the last hint uncovers.
const pickHintPositions = (word, language) => {
  const positions = [...word].map((_, i) => i).filter(i => lettersOnly([...word][i]));
  const count = language === 'en' ? Math.max(1, Math.floor(positions.length / 4)) : 1;
  const chosen = new Set();
  while (chosen.size < count) chosen.add(positions[Math.floor(Math.random() * positions.length)]);
  return chosen;
};

// One entry per character: the character itself, or '' while it is hidden.
const maskWord = (word, shown) => [...word].map((char, i) => (lettersOnly(char) && !shown.has(i) ? '' : char));

// --- Drawing ---

// A drawing is the list of what the drawer did: strokes { c, w, p } with colour,
// size and points, and { clear }. Clearing is an entry like any other, so undo can
// bring everything back.
const visibleStrokes = (actions) => {
  const lastClear = actions.map(a => !!a.clear).lastIndexOf(true);
  return actions.slice(lastClear + 1);
};

const parsePoints = (points) => {
  if (!Array.isArray(points) || points.length % 2 !== 0 || points.length > MAX_BATCH) return null;
  if (!points.every(Number.isFinite)) return null;
  return points.map(v => clamp(Math.round(v), 0, PAPER));
};
const isIndex = (value, count) => Number.isInteger(value) && value >= 0 && value < count;

// Applies one action of the drawer. Returns what the others need to repeat it, or
// null when it makes no sense.
const applyInk = (turn, { type, c, w, p }) => {
  const last = turn.actions[turn.actions.length - 1];
  if (type === 'undo') {
    if (!last) return null;
    turn.actions.pop();
    // Phones forget what was cleared, so they need the whole drawing again.
    return { type: last.clear ? 'restore' : 'undo' };
  }
  if (type === 'clear') {
    if (!last || last.clear) return null;
    turn.actions.push({ clear: true });
    return { type };
  }
  const points = parsePoints(p);
  if (!points || points.length === 0 || turn.inkSize + points.length > MAX_INK) return null;
  if (type === 'start') {
    if (!isIndex(c, COLOR_COUNT) || !isIndex(w, SIZE_COUNT) || turn.actions.length >= MAX_ACTIONS) return null;
    turn.actions.push({ c, w, p: points });
    turn.inkSize += points.length;
    return { type, c, w, p: points };
  }
  if (type === 'more') {
    if (!last || last.clear) return null;
    last.p.push(...points);
    turn.inkSize += points.length;
    return { type, p: points };
  }
  return null;
};

// --- Settings ---

const initialSettings = () => ({ turnsEach: 2, seconds: 80, language: 'zh', categories: DEFAULT_CATEGORIES });

// Only known, well-formed settings make it into a room.
const applySettings = (current, incoming) => {
  const next = { ...current };
  if (!isObject(incoming)) return next;
  if (TURN_OPTIONS.includes(incoming.turnsEach)) next.turnsEach = incoming.turnsEach;
  if (SECONDS_OPTIONS.includes(incoming.seconds)) next.seconds = incoming.seconds;
  if (Object.hasOwn(WORDS, incoming.language)) next.language = incoming.language;
  if (Array.isArray(incoming.categories)) {
    const chosen = CATEGORIES.filter(c => incoming.categories.includes(c));
    if (chosen.length > 0) next.categories = chosen;
  }
  return next;
};

const attachDrawGame = (namespace, {
  secondMs = 1000, // Tests play with shorter seconds
  disconnectGraceMs = 120000,
  log = console.log
} = {}) => {
  // code -> { code, hostUserId, phase, players, settings, game, turn, timer, usedWords }
  //   phase:   LOBBY -> (PICKING -> DRAWING -> REVEAL) per turn -> FINAL -> LOBBY
  //   players: [{ userId, secret, name, color, socket, removalTimer, guessTokens, guessedAt }]
  //   game:    { records, drawn, drawings, favourites }, null in the lobby. A record
  //            outlives its player's seat, so coming back later does not cost the score.
  //   turn:    see startTurn, null unless a turn is on
  const rooms = new Map();

  // --- State sent to clients ---

  const recordOf = (room, player) => room.game.records.get(player.userId);
  const turnsLeftOf = (room, player) => recordOf(room, player).turnsLeft;

  // Everyone draws once before anyone draws again. Players who are offline are
  // passed over, but keep their turn for when they come back.
  const nextDrawer = (room) => {
    const candidates = room.players.filter(p => p.socket && turnsLeftOf(room, p) > 0);
    const most = Math.max(...candidates.map(p => turnsLeftOf(room, p)));
    return candidates.find(p => turnsLeftOf(room, p) === most) || null;
  };

  const timeLeft = (turn) => (turn.resumeBy ? turn.heldMs : Math.max(0, turn.endsAt - Date.now()));

  // What one player may know about the turn. The word is only in here for those
  // who already know it.
  const turnViewFor = (room, userId) => {
    const { turn, phase, game } = room;
    if (!turn) return null;
    const isDrawer = turn.drawerId === userId;
    const knowsWord = phase === 'REVEAL' || (phase === 'DRAWING' && (isDrawer || turn.solved.includes(userId)));
    const view = {
      number: game.drawn,
      total: game.drawn + room.players.reduce((sum, p) => sum + turnsLeftOf(room, p), 0),
      drawerId: turn.drawerId,
      drawerName: turn.drawerName,
      remainingMs: timeLeft(turn),
      drawerAwayMs: turn.resumeBy ? Math.max(0, turn.resumeBy - Date.now()) : null
    };
    if (phase === 'PICKING') {
      if (isDrawer) view.choices = turn.choices.map(({ word }, level) => ({ word, multiplier: MULTIPLIERS[level] }));
      return view;
    }
    Object.assign(view, {
      multiplier: turn.multiplier,
      word: knowsWord ? turn.word : null,
      category: knowsWord || turn.hints > 0 ? turn.category : null,
      mask: maskWord(turn.word, turn.hints > 1 ? turn.hintPositions : new Set()),
      hints: turn.hints,
      solved: turn.solved,
      points: turn.points,
      feed: turn.feed
        // A guess with the answer inside would give it away.
        .filter(entry => entry.kind !== 'inside' || entry.userId === userId || knowsWord)
        .map(entry => (entry.kind === 'close' && entry.userId !== userId ? { ...entry, kind: 'wrong' } : entry))
        .slice(-FEED_LENGTH)
    });
    if (phase === 'REVEAL') view.nextDrawerId = nextDrawer(room)?.userId || null;
    return view;
  };

  const stateFor = (room, userId) => ({
    gameCode: room.code,
    phase: room.phase,
    settings: room.settings,
    minPlayers: MIN_PLAYERS,
    players: room.players.map(p => ({
      userId: p.userId,
      name: p.name,
      color: p.color,
      isHost: p.userId === room.hostUserId,
      isOnline: !!p.socket,
      score: room.game ? recordOf(room, p).score : 0
    })),
    turn: turnViewFor(room, userId),
    result: room.phase === 'FINAL' ? {
      drawn: room.game.drawn,
      votes: room.game.drawings.map((_, i) => [...room.game.favourites.values()].filter(v => v === i).length),
      myFavourite: room.game.favourites.get(userId) ?? null
    } : null
  });

  // Every change ends here: each player gets their own full snapshot. Only the
  // drawings travel separately, because they are much bigger.
  const syncRoom = (room) => room.players.forEach(p => p.socket?.emit('state', stateFor(room, p.userId)));
  const sendAll = (room, event, payload) => room.players.forEach(p => p.socket?.emit(event, payload));
  const drawingOf = ({ turn }) => ({
    strokes: turn ? visibleStrokes(turn.actions) : [],
    canRestore: !!turn && turn.actions.some(a => a.clear)
  });
  const galleryOf = (room) => ({ drawings: room.phase === 'FINAL' ? room.game.drawings : [] });
  const sendEverything = (room, player) => {
    player.socket.emit('drawing', drawingOf(room));
    player.socket.emit('gallery', galleryOf(room));
    player.socket.emit('state', stateFor(room, player.userId));
  };

  // --- Turns ---

  const finishGame = (room) => {
    clearTimeout(room.timer);
    room.phase = 'FINAL';
    room.turn = null;
    sendAll(room, 'gallery', galleryOf(room));
    log(`[DRAW] Room ${room.code}: over after ${room.game.drawn} drawings`);
  };

  // Three words, one per difficulty, that this room has not seen yet.
  const drawChoices = (room) => MULTIPLIERS.map((_, level) => {
    const { language, categories } = room.settings;
    const pool = categories.flatMap(category => WORDS[language][category][level].map(entry => ({ entry, category })));
    let fresh = pool.filter(({ entry }) => !room.usedWords.has(entry));
    if (fresh.length === 0) {
      pool.forEach(({ entry }) => room.usedWords.delete(entry));
      fresh = pool;
    }
    const { entry, category } = fresh[Math.floor(Math.random() * fresh.length)];
    room.usedWords.add(entry);
    return { entry, category, word: answersOf(entry)[0] };
  });

  const startPhase = (room, phase, seconds) => {
    room.phase = phase;
    room.turn.endsAt = Date.now() + seconds * secondMs;
    room.turn.resumeBy = null;
    schedule(room);
  };

  const startTurn = (room) => {
    const drawer = room.players.length > 1 ? nextDrawer(room) : null;
    if (!drawer) return finishGame(room);
    recordOf(room, drawer).turnsLeft--;
    room.game.drawn++;
    room.turn = {
      drawerId: drawer.userId,
      drawerName: drawer.name,
      language: room.settings.language,
      choices: drawChoices(room),
      endsAt: 0,
      heldMs: 0, // Time that was left when the drawer dropped out...
      resumeBy: null, // ...and until when the turn waits for them
      hints: 0, // 1: the category, 2: some letters as well
      actions: [],
      inkSize: 0,
      solved: [], // In the order they got it
      feed: [],
      feedSize: 0,
      points: {} // By userId. The drawer's are added at the end.
    };
    sendAll(room, 'drawing', drawingOf(room));
    startPhase(room, 'PICKING', PICK_SECONDS);
  };

  const pickWord = (room, level) => {
    const { turn } = room;
    const { entry, word, category } = turn.choices[level];
    Object.assign(turn, {
      entry, word, category,
      multiplier: MULTIPLIERS[level],
      hintPositions: pickHintPositions(word, turn.language)
    });
    startPhase(room, 'DRAWING', room.settings.seconds);
  };

  const endTurn = (room) => {
    const { turn, game } = room;
    turn.points[turn.drawerId] = turn.solved.length * DRAWER_POINTS * turn.multiplier;
    Object.entries(turn.points).forEach(([userId, points]) => { game.records.get(userId).score += points; });
    const strokes = visibleStrokes(turn.actions);
    if (strokes.length > 0) game.drawings.push({ word: turn.word, drawerName: turn.drawerName, strokes });
    startPhase(room, 'REVEAL', REVEAL_SECONDS);
  };

  const endTurnIfSolved = (room) => {
    const { turn } = room;
    const guessers = room.players.filter(p => p.socket && p.userId !== turn.drawerId);
    if (guessers.length > 0 && guessers.every(p => turn.solved.includes(p.userId))) endTurn(room);
  };

  // The drawer is gone. Whoever already got the word keeps their points.
  const abandonTurn = (room) => {
    if (room.phase === 'PICKING') startTurn(room);
    else if (room.phase === 'DRAWING') endTurn(room);
  };

  const onTimeUp = (room) => {
    if (room.phase === 'PICKING') pickWord(room, 0);
    else if (room.phase === 'DRAWING') endTurn(room);
    else startTurn(room);
  };

  // One timer per room, set to whatever happens next.
  function schedule(room) {
    clearTimeout(room.timer);
    const { turn } = room;
    const after = (ms, action) => {
      room.timer = setTimeout(() => {
        try {
          action();
          syncRoom(room);
        } catch (err) { // Must never take down the process, which holds every room
          console.error('[ERROR] draw timer:', err);
        }
      }, Math.max(0, ms));
    };
    if (turn.resumeBy) return after(turn.resumeBy - Date.now(), () => abandonTurn(room));
    const left = turn.endsAt - Date.now();
    const hintAt = room.phase === 'DRAWING'
      ? [room.settings.seconds / 2, LETTER_HINT_SECONDS][turn.hints]
      : undefined;
    if (hintAt === undefined) return after(left, () => onTimeUp(room));
    return after(left - hintAt * secondMs, () => {
      turn.hints++;
      schedule(room);
    });
  }

  const holdTurn = (room) => {
    const { turn } = room;
    turn.heldMs = timeLeft(turn);
    turn.resumeBy = Date.now() + DRAWER_GRACE_SECONDS * secondMs;
    schedule(room);
  };

  const resumeTurn = (room) => {
    const { turn } = room;
    turn.endsAt = Date.now() + turn.heldMs;
    turn.resumeBy = null;
    schedule(room);
  };

  const addToFeed = (turn, player, kind, text = null) => {
    turn.feed.push({ id: ++turn.feedSize, userId: player.userId, name: player.name, kind, text });
    // Hidden entries must not push out what others can see, so keep a few more.
    if (turn.feed.length > FEED_LENGTH * 4) turn.feed.shift();
  };

  // --- Room membership ---

  const removePlayer = (room, player) => {
    clearTimeout(player.removalTimer);
    if (player.socket) player.socket.data.seat = null;
    room.players = room.players.filter(p => p !== player);
    log(`[DRAW] ${player.name} left room ${room.code}`);
    if (room.players.length === 0) {
      clearTimeout(room.timer);
      rooms.delete(room.code);
      return;
    }
    if (room.hostUserId === player.userId) {
      room.hostUserId = (room.players.find(p => p.socket) || room.players[0]).userId;
    }
    if (room.turn) {
      if (room.players.length === 1) finishGame(room);
      else if (room.turn.drawerId === player.userId) abandonTurn(room);
      else if (room.phase === 'DRAWING') endTurnIfSolved(room);
    }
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
    const taken = room.players.map(p => p.color);
    const player = {
      ...user,
      color: Array.from({ length: MAX_PLAYERS }, (_, i) => i).find(i => !taken.includes(i)),
      socket,
      removalTimer: null,
      guessTokens: GUESS_BURST,
      guessedAt: 0
    };
    if (room.game && room.game.records.get(user.userId)?.secret !== user.secret) {
      // Joining halfway: they guess right away and draw as often as the others still will.
      const turnsLeft = Math.max(0, ...room.players.map(p => turnsLeftOf(room, p)));
      room.game.records.set(user.userId, { secret: user.secret, score: 0, turnsLeft });
    }
    room.players.push(player);
    socket.data.seat = { room, player };
    if (room.phase === 'DRAWING') addToFeed(room.turn, player, 'joined', room.game.drawn);
  };

  namespace.on('connection', (socket) => {
    const fail = (code) => socket.emit('error', { code });
    // A malformed payload must never take down the process, which holds every room.
    const on = (event, handler) => socket.on(event, (payload) => {
      try {
        handler(isObject(payload) ? payload : {});
      } catch (err) {
        console.error(`[ERROR] draw ${event}:`, err);
        fail('UNKNOWN');
      }
    });
    const onSeated = (event, handler) => on(event, (payload) => {
      const { seat } = socket.data;
      if (seat) handler(seat, payload);
    });
    // Actions of one person in one phase: the host, or whoever draws.
    const onHost = (event, phase, handler) => onSeated(event, ({ room, player }, payload) => {
      if (room.phase !== phase || room.hostUserId !== player.userId) return;
      handler(room, payload);
      syncRoom(room);
    });
    const onDrawer = (event, phase, handler) => onSeated(event, ({ room, player }, payload) => {
      if (room.phase === phase && room.turn.drawerId === player.userId) handler(room, payload);
    });

    on('create-room', ({ userData, settings }) => {
      const user = parseUser(userData);
      if (!user) return fail('BAD_REQUEST');
      leaveRooms(user.userId, user.secret);
      if (socket.data.seat) removePlayer(socket.data.seat.room, socket.data.seat.player);
      const room = {
        code: generateRoomCode(rooms),
        hostUserId: user.userId,
        phase: 'LOBBY',
        players: [],
        settings: applySettings(initialSettings(), settings),
        game: null,
        turn: null,
        timer: null,
        usedWords: new Set()
      };
      rooms.set(room.code, room);
      seatPlayer(room, user, socket);
      syncRoom(room);
      log(`[DRAW] ${user.name} created room ${room.code}`);
    });

    on('join-room', ({ gameCode, userData }) => {
      const user = parseUser(userData);
      if (!user) return fail('BAD_REQUEST');
      const room = rooms.get(String(gameCode));
      if (!room) return fail('ROOM_NOT_FOUND');
      const seated = room.players.find(p => p.userId === user.userId);
      if (seated && seated.secret !== user.secret) return fail('BAD_REQUEST');
      if (!seated && room.players.length >= MAX_PLAYERS) return fail('ROOM_FULL');
      leaveRooms(user.userId, user.secret, room);
      const previous = socket.data.seat;
      if (previous && previous.player !== seated) removePlayer(previous.room, previous.player);

      if (seated) {
        clearTimeout(seated.removalTimer);
        // The same player opened the room in another tab: only the newest one plays.
        if (seated.socket && seated.socket !== socket) {
          seated.socket.data.seat = null;
          seated.socket.emit('error', { code: 'SESSION_REPLACED' });
        }
        seated.socket = socket;
        socket.data.seat = { room, player: seated };
        if (room.turn?.resumeBy && room.turn.drawerId === seated.userId) resumeTurn(room);
      } else {
        seatPlayer(room, user, socket);
      }
      sendEverything(room, socket.data.seat.player);
      syncRoom(room);
      log(`[DRAW] ${user.name} ${seated ? 'is back in' : 'joined'} room ${room.code}`);
    });

    on('leave-room', ({ userId, secret }) => {
      if (isId(userId) && isId(secret)) leaveRooms(userId, secret);
    });

    // A client coming back to the foreground asks whether it missed anything.
    onSeated('sync-room', ({ room, player }) => sendEverything(room, player));

    onHost('update-settings', 'LOBBY', (room, { settings }) => {
      room.settings = applySettings(room.settings, settings);
    });

    onHost('start', 'LOBBY', (room) => {
      if (room.players.filter(p => p.socket).length < MIN_PLAYERS) return;
      const { turnsEach } = room.settings;
      room.game = {
        records: new Map(room.players.map(p => [p.userId, { secret: p.secret, score: 0, turnsLeft: turnsEach }])),
        drawn: 0,
        drawings: [], // [{ word, drawerName, strokes }]
        favourites: new Map() // userId -> index in drawings
      };
      log(`[DRAW] Room ${room.code}: started with ${room.players.length} players`);
      startTurn(room);
    });

    onDrawer('pick-word', 'PICKING', (room, { level }) => {
      if (!isIndex(level, MULTIPLIERS.length)) return;
      pickWord(room, level);
      syncRoom(room);
    });

    onDrawer('ink', 'DRAWING', (room, payload) => {
      const ink = applyInk(room.turn, payload);
      if (!ink) return;
      if (ink.type === 'restore') return sendAll(room, 'drawing', drawingOf(room));
      room.players.forEach(p => { if (p.userId !== room.turn.drawerId) p.socket?.emit('ink', ink); });
    });

    onDrawer('end-turn', 'DRAWING', (room) => {
      endTurn(room);
      syncRoom(room);
    });

    onSeated('guess', ({ room, player }, { text }) => {
      const { turn } = room;
      if (room.phase !== 'DRAWING' || typeof text !== 'string') return;
      if (player.userId === turn.drawerId || turn.solved.includes(player.userId)) return;
      const guess = text.trim().slice(0, MAX_GUESS_LENGTH);
      if (!normalize(guess, turn.language)) return;

      const now = Date.now();
      player.guessTokens = Math.min(GUESS_BURST, player.guessTokens + (now - player.guessedAt) / 1000 * GUESSES_PER_SECOND);
      player.guessedAt = now;
      if (player.guessTokens < 1) return;
      player.guessTokens -= 1;

      const kind = judgeGuess(guess, turn.entry, turn.language);
      if (kind === 'right') {
        addToFeed(turn, player, kind);
        turn.points[player.userId] = (GUESS_POINTS[turn.solved.length] ?? LATER_GUESS_POINTS) * turn.multiplier;
        turn.solved.push(player.userId);
        endTurnIfSolved(room);
      } else {
        addToFeed(turn, player, kind, guess);
      }
      syncRoom(room);
    });

    onHost('next', 'REVEAL', startTurn);

    onSeated('favourite', ({ room, player }, { index }) => {
      if (room.phase !== 'FINAL') return;
      if (index === null) room.game.favourites.delete(player.userId);
      else if (isIndex(index, room.game.drawings.length)) room.game.favourites.set(player.userId, index);
      syncRoom(room);
    });

    onHost('again', 'FINAL', (room) => {
      room.phase = 'LOBBY';
      room.game = null;
      sendAll(room, 'gallery', galleryOf(room));
    });

    socket.on('disconnect', () => {
      const { seat } = socket.data;
      if (!seat) return;
      const { room, player } = seat;
      player.socket = null;
      player.removalTimer = setTimeout(() => removePlayer(room, player), disconnectGraceMs);
      if (room.turn?.drawerId === player.userId && room.phase !== 'REVEAL') holdTurn(room);
      syncRoom(room);
    });
  });

  return rooms;
};

module.exports = { attachDrawGame, judgeGuess, maskWord, CATEGORIES, WORDS };

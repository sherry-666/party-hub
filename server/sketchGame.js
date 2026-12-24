const { shuffle } = require('./common');
const { parsePoints } = require('./ink');
const WORDS = require('./draw_words.json');

// The drawing part of "Who is the Spy: Sketch Edition". Everyone still in the game
// adds one stroke to the same picture, then they vote. Everyone knows the word,
// except for one whiteboard. Rooms, votes and roles are up to gameServer.
const CATEGORIES = Object.keys(WORDS.zh);
const DEFAULT_CATEGORIES = ['food', 'animals', 'life'];
// Everyone draws in a colour of their own. Indexes into COLORS of src/draw/drawing.js,
// leaving out what is hard to see on white.
const INKS = [7, 13, 11, 8, 15, 4, 6, 12, 0, 9, 10, 1];
const PEN_SIZE = 1;
const MIN_STROKE_LENGTH = 30; // In paper units. Less is a slip of the finger.
const MAX_STROKE_NUMBERS = 8000;

// What surprise mode may turn a game into. Nobody is told until it is over, and
// often enough nothing happens, so a card alone never gives it away.
const TWISTS = [null, null, 'ALL_BLANK', 'ALL_DIFFERENT'];
const randomTwist = () => TWISTS[Math.floor(Math.random() * TWISTS.length)];

// Words that are not too hard to draw together, unseen ones first.
const pickWords = ({ wordbankLanguage, selectedCategories }, usedWords, count) => {
  const pool = selectedCategories
    .flatMap(category => WORDS[wordbankLanguage][category].slice(0, 2).flat())
    .map(entry => entry.split('/')[0]);
  const isFresh = (word) => !usedWords.has(word);
  const words = [...shuffle(pool.filter(isFresh)), ...shuffle(pool.filter(word => !isFresh(word)))].slice(0, count);
  words.forEach(word => usedWords.add(word));
  return words;
};

// Returns { twist, hands }, one hand { role, cardType, word } per player.
const dealSketch = (settings, usedWords, playerCount, pickTwist = randomTwist) => {
  const twist = settings.surpriseMode ? pickTwist() : null;
  const blank = { role: 'WHITEBOARD', cardType: 'BLANK', word: '' };
  const knowing = (word) => ({ role: 'REGULAR', cardType: 'NORMAL', word });
  if (twist === 'ALL_BLANK') return { twist, hands: Array(playerCount).fill(blank) };
  if (twist === 'ALL_DIFFERENT') return { twist, hands: pickWords(settings, usedWords, playerCount).map(knowing) };
  const [word] = pickWords(settings, usedWords, 1);
  return { twist, hands: shuffle([blank, ...Array(playerCount - 1).fill(knowing(word))]) };
};

const lengthOf = (points) => {
  let length = 0;
  for (let i = 2; i < points.length; i += 2) length += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1]);
  return length;
};

const createSketchTable = ({ strokeMs, syncRoom, sendAll }) => {
  // game.sketch: { order, colors, lap, queue, drawerId, attempt, strokes, isDrawing, isRetry, endsAt, timer }
  //   queue:   who still draws before the next vote
  //   attempt: goes up whenever someone is asked for a stroke, so that a phone can
  //            tell whether the one it has just sent was already counted
  //   strokes: [{ c, w, p }] of the whole game, oldest first
  const drawingOf = ({ game }) => ({ strokes: game.sketch.strokes, canRestore: false });

  const stop = (game) => clearTimeout(game?.sketch?.timer);

  // Keeps what the drawer has drawn, unless it is hardly anything.
  const finishStroke = (sketch) => {
    if (!sketch.isDrawing) return false;
    sketch.isDrawing = false;
    if (lengthOf(sketch.strokes[sketch.strokes.length - 1].p) >= MIN_STROKE_LENGTH) return true;
    sketch.strokes.pop();
    return false;
  };

  const nextDrawer = (room) => {
    const { game } = room;
    const { sketch } = game;
    stop(game);
    sketch.isRetry = false;
    sketch.drawerId = sketch.queue.shift() || null;
    if (!sketch.drawerId) {
      game.phase = 'VOTING';
      return;
    }
    sketch.attempt++;
    sketch.endsAt = Date.now() + strokeMs;
    sketch.timer = setTimeout(() => {
      try {
        finishStroke(sketch);
        // The drawer's phone may be ahead of what counted
        sendAll(room, 'drawing', drawingOf(room));
        nextDrawer(room);
        syncRoom(room);
      } catch (err) { // Must never take down the process, which holds every room
        console.error('[ERROR] sketch timer:', err);
      }
    }, strokeMs);
  };

  const startLap = (room) => {
    const { game } = room;
    game.phase = 'DRAWING';
    game.sketch.lap++;
    game.sketch.queue = game.sketch.order.filter(id => game.roster.find(p => p.userId === id).isAlive);
    nextDrawer(room);
  };

  const start = (room) => {
    const ids = room.game.roster.map(p => p.userId);
    room.game.sketch = {
      order: shuffle(ids),
      colors: Object.fromEntries(ids.map((id, i) => [id, INKS[i % INKS.length]])),
      lap: 0,
      queue: [],
      drawerId: null,
      attempt: 0,
      strokes: [],
      isDrawing: false,
      isRetry: false,
      endsAt: 0,
      timer: null
    };
    sendAll(room, 'drawing', drawingOf(room));
    startLap(room);
  };

  const isDrawer = ({ game }, userId) => game?.phase === 'DRAWING' && game.sketch.drawerId === userId;

  const endStroke = (room, userId) => {
    if (!isDrawer(room, userId) || !room.game.sketch.isDrawing) return;
    if (finishStroke(room.game.sketch)) {
      nextDrawer(room);
    } else {
      room.game.sketch.isRetry = true;
      room.game.sketch.attempt++;
      sendAll(room, 'drawing', drawingOf(room));
    }
    syncRoom(room);
  };

  // One stroke each: `start` puts the pen down, `more` moves it.
  const addInk = (room, userId, { type, p }) => {
    if (!isDrawer(room, userId)) return;
    const { sketch } = room.game;
    const points = parsePoints(p);
    if (!points) return;
    if (type === 'start' && !sketch.isDrawing) {
      const stroke = { c: sketch.colors[userId], w: PEN_SIZE, p: points };
      sketch.isDrawing = true;
      sketch.strokes.push(stroke);
      sendAll(room, 'ink', { type, ...stroke }, userId);
    } else if (type === 'more' && sketch.isDrawing) {
      const stroke = sketch.strokes[sketch.strokes.length - 1];
      if (stroke.p.length + points.length > MAX_STROKE_NUMBERS) return;
      sendAll(room, 'ink', { type, p: points }, userId);
      stroke.p.push(...points);
    }
  };

  // Someone left for good.
  const drop = (room, userId) => {
    const { game } = room;
    game.sketch.queue = game.sketch.queue.filter(id => id !== userId);
    if (!isDrawer(room, userId)) return;
    finishStroke(game.sketch);
    sendAll(room, 'drawing', drawingOf(room));
    nextDrawer(room);
  };

  const viewFor = ({ sketch, phase }) => ({
    order: sketch.order,
    colors: sketch.colors,
    attempt: sketch.attempt,
    lap: sketch.lap,
    waiting: sketch.queue,
    drawerId: sketch.drawerId,
    isRetry: sketch.isRetry,
    remainingMs: phase === 'DRAWING' ? Math.max(0, sketch.endsAt - Date.now()) : null
  });

  return { start, startLap, stop, addInk, endStroke, drop, viewFor, drawingOf };
};

module.exports = { CATEGORIES, DEFAULT_CATEGORIES, createSketchTable, dealSketch };

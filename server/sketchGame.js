const { shuffle } = require('./common');
const { parsePoints } = require('./ink');
const { randomTwist } = require('./twist');
const WORDS = require('./draw_words.json');

// The drawing part of "Who is the Spy: Sketch Edition". Everyone still in the game
// adds one stroke to the same picture, then they vote. Everyone knows the word,
// except for one whiteboard. Rooms, votes and roles are up to gameServer, and whose
// turn it is to turns.js.
const CATEGORIES = Object.keys(WORDS.zh);
const DEFAULT_CATEGORIES = ['food', 'animals', 'life'];
// Everyone draws in a colour of their own. Indexes into COLORS of src/draw/drawing.js,
// leaving out what is hard to see on white.
const INKS = [7, 13, 11, 8, 15, 4, 6, 12, 0, 9, 10, 1];
const PEN_SIZE = 1;
const MIN_STROKE_LENGTH = 30; // In paper units. Less is a slip of the finger.
const MAX_STROKE_NUMBERS = 8000;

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

const createSketchTable = ({ turns, syncRoom, sendAll }) => {
  // game.sketch: { colors, strokes, isDrawing, isRetry }
  //   strokes: [{ c, w, p }] of the whole game, oldest first
  const drawingOf = ({ game }) => ({ strokes: game.sketch.strokes, canRestore: false });

  const start = (room) => {
    room.game.sketch = {
      colors: Object.fromEntries(room.game.roster.map((p, i) => [p.userId, INKS[i % INKS.length]])),
      strokes: [],
      isDrawing: false,
      isRetry: false
    };
    sendAll(room, 'drawing', drawingOf(room));
  };

  // Keeps what the drawer has drawn, unless it is hardly anything.
  const finishStroke = (sketch) => {
    if (!sketch.isDrawing) return false;
    sketch.isDrawing = false;
    if (lengthOf(sketch.strokes[sketch.strokes.length - 1].p) >= MIN_STROKE_LENGTH) return true;
    sketch.strokes.pop();
    return false;
  };

  // The turn is over without the drawer having lifted the pen.
  const cutOff = (room) => {
    finishStroke(room.game.sketch);
    room.game.sketch.isRetry = false;
    sendAll(room, 'drawing', drawingOf(room)); // The drawer's phone may be ahead of what counted
  };

  const endStroke = (room, userId) => {
    const { sketch } = room.game || {};
    if (!sketch?.isDrawing || !turns.isCurrent(room, userId)) return;
    sketch.isRetry = !finishStroke(sketch);
    if (sketch.isRetry) {
      room.game.turns.attempt++;
      sendAll(room, 'drawing', drawingOf(room));
    } else {
      turns.next(room);
    }
    syncRoom(room);
  };

  // One stroke each: `start` puts the pen down, `more` moves it.
  const addInk = (room, userId, { type, p }) => {
    const { sketch } = room.game || {};
    if (!sketch || !turns.isCurrent(room, userId)) return;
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

  const viewFor = ({ sketch }) => ({ colors: sketch.colors, isRetry: sketch.isRetry });

  return { start, addInk, endStroke, cutOff, viewFor, drawingOf };
};

module.exports = { CATEGORIES, DEFAULT_CATEGORIES, createSketchTable, dealSketch };

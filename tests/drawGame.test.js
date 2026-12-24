import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import gameServer from '../server/gameServer.js';
import drawGame from '../server/drawGame.js';

const { createGameServer } = gameServer;
const { judgeGuess, maskWord, CATEGORIES, WORDS } = drawGame;

let game, url, clients;

const startServer = async ({ secondMs = 1000, disconnectGraceMs = 1000 } = {}) => {
  if (game) await new Promise(resolve => game.io.close(resolve));
  game = createGameServer({ log: () => {}, draw: { secondMs, disconnectGraceMs } });
  await new Promise(resolve => game.server.listen(0, resolve));
  url = `http://localhost:${game.server.address().port}/draw`;
};

beforeEach(async () => {
  clients = [];
  await startServer();
});

afterEach(async () => {
  clients.forEach(c => c.socket.disconnect());
  await new Promise(resolve => game.io.close(resolve));
  game = null;
});

const until = async (check, message = 'condition not met in time') => {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail(message);
};

// Keeps the drawing up to date the way the app does.
const applyInk = (strokes, ink) => {
  if (ink.type === 'start') strokes.push({ c: ink.c, w: ink.w, p: [...ink.p] });
  if (ink.type === 'more') strokes.at(-1).p.push(...ink.p);
  if (ink.type === 'undo') strokes.pop();
  if (ink.type === 'clear') strokes.length = 0;
};

const connect = async (name, secret = `secret-${name}`) => {
  const socket = io(url, { forceNew: true, reconnection: false });
  const client = {
    socket, state: null, strokes: [], gallery: [], errors: [], received: [], user: { userId: `id-${name}`, secret, name },
    send: (event, payload) => socket.emit(event, payload),
    // Everything sent before this has been handled once it resolves.
    settle: async () => {
      client.state = null;
      socket.emit('sync-room');
      return until(() => client.state);
    }
  };
  socket.onAny((event, payload) => client.received.push(JSON.stringify([event, payload])));
  socket.on('state', state => { client.state = state; });
  socket.on('drawing', ({ strokes }) => { client.strokes = strokes; });
  socket.on('ink', ink => applyInk(client.strokes, ink));
  socket.on('gallery', ({ drawings }) => { client.gallery = drawings; });
  socket.on('error', e => client.errors.push(e.code));
  clients.push(client);
  await new Promise(resolve => socket.on('connect', resolve));
  return client;
};

const join = async (client, gameCode) => {
  client.send('join-room', { gameCode, userData: client.user });
  await until(() => client.state);
};

const openRoom = async (names, settings) => {
  const [host, ...guests] = await Promise.all(names.map(name => connect(name)));
  host.send('create-room', { userData: host.user, settings });
  const code = (await until(() => host.state)).gameCode;
  for (const guest of guests) await join(guest, code);
  const ctx = { host, guests, code, all: [host, ...guests], room: game.drawRooms.get(code) };
  ctx.phase = (phase, number) => until(
    () => ctx.all.every(c => !c.socket.connected || (c.state.phase === phase && (!number || c.state.turn.number === number))),
    `never reached ${phase} ${number || ''}`
  );
  ctx.drawer = () => ctx.all.find(c => c.user.userId === ctx.room.turn.drawerId);
  ctx.guessers = () => ctx.all.filter(c => c !== ctx.drawer());
  return ctx;
};

const NAMES = ['Ann', 'Ben', 'Cat', 'Dan'];
const startDrawing = async (settings, { names = NAMES, level = 0 } = {}) => {
  const ctx = await openRoom(names, settings);
  ctx.host.send('start');
  await ctx.phase('PICKING');
  ctx.drawer().send('pick-word', { level });
  await ctx.phase('DRAWING');
  return ctx;
};

const guess = async (client, text) => {
  client.send('guess', { text });
  await client.settle();
};

const pointsOf = (ctx) => Object.fromEntries(ctx.all.map(c => [c.user.name, ctx.room.turn.points[c.user.userId]]));

// --- Words and guesses ---

test('every category has distinct, answerable words for each difficulty', () => {
  for (const [language, categories] of Object.entries(WORDS)) {
    assert.deepEqual(Object.keys(categories), CATEGORIES);
    const seen = new Set();
    for (const levels of Object.values(categories)) {
      assert.equal(levels.length, 3);
      for (const entry of levels.flat()) {
        for (const word of entry.split('/')) {
          assert.equal(judgeGuess(word, entry, language), 'right', word);
          assert.ok(!seen.has(word), `${word} is there twice`);
          seen.add(word);
        }
      }
      levels.forEach(level => assert.ok(level.length >= 10));
    }
  }
});

test('guesses are judged by meaning, not by spelling details', () => {
  const zh = (text, entry) => judgeGuess(text, entry, 'zh');
  assert.equal(zh(' 火锅！', '火锅'), 'right');
  assert.equal(zh('西红柿炒蛋', '番茄炒蛋/西红柿炒蛋'), 'right');
  assert.equal(zh('仙人球', '仙人掌'), 'close');
  assert.equal(zh('仙人', '仙人掌'), 'wrong', 'a missing character is not close');
  assert.equal(zh('是不是仙人掌', '仙人掌'), 'inside');
  assert.equal(zh('大象', '长颈鹿'), 'wrong');

  const en = (text, entry) => judgeGuess(text, entry, 'en');
  assert.equal(en('The Hot-Dogs', 'hot dog'), 'right');
  assert.equal(en('elefant', 'elephant'), 'wrong');
  assert.equal(en('elephnt', 'elephant'), 'close');
  assert.equal(en('it is an elephant', 'elephant'), 'inside');
  assert.equal(en('catch', 'cat'), 'wrong');
});

test('hidden letters stay hidden, spaces and dashes show', () => {
  assert.deepEqual(maskWord('ice-T a', new Set([2])), ['', '', 'e', '-', '', ' ', '']);
});

// --- Room and settings ---

test('needs three players, and only the host starts and changes settings', async () => {
  const { host, guests: [ben], room, code } = await openRoom(['Ann', 'Ben']);
  host.send('start');
  await host.settle();
  assert.equal(room.phase, 'LOBBY');

  host.send('update-settings', { settings: { turnsEach: 1, seconds: 60, categories: ['jobs', 'food', 'nonsense'], language: 'en' } });
  await until(() => ben.state.settings.turnsEach === 1);
  assert.deepEqual(ben.state.settings, { turnsEach: 1, seconds: 60, language: 'en', categories: ['food', 'jobs'] });

  host.send('update-settings', { settings: { turnsEach: 99, seconds: '80', categories: [], language: '__proto__' } });
  ben.send('update-settings', { settings: { turnsEach: 3 } });
  await ben.settle();
  assert.deepEqual(ben.state.settings, { turnsEach: 1, seconds: 60, language: 'en', categories: ['food', 'jobs'] });

  const cat = await connect('Cat');
  await join(cat, code);
  ben.send('start');
  await ben.settle();
  assert.equal(room.phase, 'LOBBY');
  host.send('start');
  await until(() => cat.state.phase === 'PICKING');
  assert.equal(cat.state.turn.total, 3);
});

test('wrong codes, stolen seats and garbage are refused without harm', async () => {
  const { host, code, room } = await openRoom(['Ann', 'Ben', 'Cat']);
  const stranger = await connect('Eve');
  stranger.send('join-room', { gameCode: 'ZZZZ', userData: stranger.user });
  stranger.send('join-room', { gameCode: code, userData: { ...host.user, secret: 'guessed' } });
  stranger.send('create-room', { userData: { name: '' } });
  await until(() => stranger.errors.length === 3);
  assert.deepEqual(stranger.errors, ['ROOM_NOT_FOUND', 'BAD_REQUEST', 'BAD_REQUEST']);

  host.send('start');
  await until(() => room.phase === 'PICKING');
  for (const event of ['ink', 'guess', 'pick-word', 'favourite', 'update-settings', 'join-room', 'next', 'again', 'end-turn']) {
    for (const payload of [undefined, null, 7, 'x', [], { text: {}, level: '0', index: 'a', p: 'x', type: 'more' }]) host.send(event, payload);
  }
  await host.settle();
  assert.equal(room.phase, 'PICKING');
});

// --- A turn ---

test('only the drawer sees the choices, and only those who know it see the word', async () => {
  const ctx = await openRoom(NAMES);
  ctx.host.send('start');
  await ctx.phase('PICKING');
  const drawer = ctx.drawer();
  assert.equal(drawer, ctx.host);
  assert.deepEqual(drawer.state.turn.choices.map(c => c.multiplier), [1, 1.5, 2]);
  ctx.guessers().forEach(c => assert.equal(c.state.turn.choices, undefined));

  const [first, second] = ctx.guessers();
  first.send('pick-word', { level: 0 }); // Not theirs to pick
  await first.settle();
  assert.equal(ctx.room.phase, 'PICKING');

  const { word } = drawer.state.turn.choices[1];
  drawer.send('pick-word', { level: 1 });
  await ctx.phase('DRAWING');
  assert.equal(drawer.state.turn.word, word);
  assert.equal(first.state.turn.word, null);
  assert.equal(first.state.turn.category, null);
  assert.deepEqual(first.state.turn.mask, [...word].map(() => ''));

  await guess(first, `会不会是${word}`);
  assert.equal(first.state.turn.feed.at(-1).kind, 'inside');
  await guess(first, word);
  assert.equal(first.state.turn.word, word);
  await second.settle();
  assert.deepEqual(second.state.turn.feed.map(e => [e.name, e.kind, e.text]), [['Ben', 'right', null]]);
  assert.equal(second.received.some(message => message.includes(word)), false, 'the word reached a guesser');
});

test('a near miss is only pointed out to the player who made it', async () => {
  const ctx = await startDrawing();
  const [ben, cat] = ctx.guessers();
  const { word } = ctx.room.turn;
  const nearMiss = `${word.slice(0, -1)}㐀`;
  await guess(ben, nearMiss);
  await cat.settle();
  assert.equal(ben.state.turn.feed[0].kind, 'close');
  assert.equal(cat.state.turn.feed[0].kind, 'wrong');
  assert.equal(cat.state.turn.feed[0].text, nearMiss);
});

test('points follow the order and the difficulty, and the turn ends when all got it', async () => {
  const ctx = await startDrawing(undefined, { names: [...NAMES, 'Eva', 'Fay'], level: 1 });
  const { word } = ctx.room.turn;
  for (const client of ctx.guessers()) {
    assert.equal(ctx.room.phase, 'DRAWING');
    client.send('guess', { text: word });
    await until(() => ctx.room.turn.solved.includes(client.user.userId));
  }
  await ctx.phase('REVEAL');
  assert.deepEqual(pointsOf(ctx), { Ann: 30, Ben: 15, Cat: 12, Dan: 9, Eva: 6, Fay: 6 });
  assert.equal(ctx.host.state.turn.word, word);
  assert.equal(ctx.host.state.turn.nextDrawerId, 'id-Ben');
  assert.equal(ctx.host.state.players[0].score, 30);
});

test('the drawer can reveal early, and does not guess', async () => {
  const ctx = await startDrawing();
  const { word } = ctx.room.turn;
  await guess(ctx.drawer(), word);
  assert.deepEqual(ctx.room.turn.solved, []);
  ctx.guests[0].send('end-turn');
  await ctx.guests[0].settle();
  assert.equal(ctx.room.phase, 'DRAWING');
  ctx.drawer().send('end-turn');
  await ctx.phase('REVEAL');
  assert.deepEqual(pointsOf(ctx), { Ann: 0, Ben: undefined, Cat: undefined, Dan: undefined });
});

test('flooding guesses is cut off', async () => {
  const ctx = await startDrawing();
  const [ben] = ctx.guessers();
  for (let i = 0; i < 50; i++) ben.send('guess', { text: `flood ${i}` });
  await ben.settle();
  assert.ok(ctx.room.turn.feedSize <= 8, `${ctx.room.turn.feedSize} got through`);
});

// --- Drawing ---

test('everyone sees the same drawing, also after undo, clear and joining late', async () => {
  const ctx = await startDrawing();
  const drawer = ctx.drawer();
  const [ben] = ctx.guessers();
  const ink = (...actions) => actions.forEach(a => drawer.send('ink', a));
  ink(
    { type: 'start', c: 7, w: 1, p: [10, 10] }, { type: 'more', p: [20.4, 20.6, 5000, -3] },
    { type: 'start', c: 16, w: 2, p: [500, 500] }
  );
  await until(() => ben.strokes.length === 2);
  assert.deepEqual(ben.strokes, [{ c: 7, w: 1, p: [10, 10, 20, 21, 1000, 0] }, { c: 16, w: 2, p: [500, 500] }]);

  ink({ type: 'undo' }, { type: 'clear' });
  await until(() => ben.strokes.length === 0);
  const eve = await connect('Eve');
  await join(eve, ctx.code);
  assert.deepEqual(eve.strokes, []);

  ink({ type: 'undo' }); // Brings back what was cleared, also for those who never saw it
  await until(() => eve.strokes.length === 1);
  assert.deepEqual(eve.strokes, [{ c: 7, w: 1, p: [10, 10, 20, 21, 1000, 0] }]);
  assert.deepEqual(ben.strokes, eve.strokes);

  ben.send('ink', { type: 'clear' }); // Not their drawing
  ink({ type: 'start', c: 99, w: 1, p: [1, 1] }, { type: 'start', c: 1, w: 1, p: [1] }, { type: 'start', c: 1, w: 1, p: ['a', 1] });
  await drawer.settle();
  await ben.settle();
  assert.equal(drawer.strokes.length, 1);
});

// --- People coming and going ---

test('someone who joins halfway guesses right away and gets a turn too', async () => {
  const ctx = await startDrawing({ turnsEach: 1 }, { names: ['Ann', 'Ben', 'Cat'] });
  const dan = await connect('Dan');
  await join(dan, ctx.code);
  ctx.all.push(dan);
  assert.equal(dan.state.phase, 'DRAWING');
  assert.deepEqual(dan.state.turn.feed.map(e => [e.kind, e.text]), [['joined', 1]]);
  assert.equal(dan.state.turn.total, 4);
  await guess(dan, ctx.room.turn.word);
  assert.deepEqual(ctx.room.turn.solved, ['id-Dan']);
});

test('the clock stops while the drawer is away, and goes on when they return', async () => {
  const ctx = await startDrawing();
  const drawer = ctx.drawer();
  const [ben] = ctx.guessers();
  drawer.send('ink', { type: 'start', c: 0, w: 0, p: [1, 2] });
  await until(() => ben.strokes.length === 1);
  drawer.socket.disconnect();
  await until(() => ben.state.turn.drawerAwayMs !== null);
  const { remainingMs } = ben.state.turn;
  await new Promise(resolve => setTimeout(resolve, 60));
  await ben.settle();
  assert.equal(ben.state.turn.remainingMs, remainingMs);

  const back = await connect(drawer.user.name);
  await join(back, ctx.code);
  await until(() => ben.state.turn.drawerAwayMs === null);
  assert.ok(back.state.turn.word);
  assert.equal(back.strokes.length, 1);
  assert.ok(remainingMs - back.state.turn.remainingMs < 50);
});

test('a drawer who stays away is skipped, and points already won are kept', async () => {
  await startServer({ secondMs: 10 });
  const ctx = await startDrawing({ seconds: 100 });
  const drawer = ctx.drawer();
  const [ben, cat] = ctx.guessers();
  ben.send('guess', { text: ctx.room.turn.word });
  await until(() => ben.state.turn.solved.length === 1);
  drawer.socket.disconnect();
  await until(() => cat.state.turn.drawerAwayMs !== null);
  await until(() => cat.state.phase === 'REVEAL');
  assert.equal(cat.state.turn.number, 1);
  assert.equal(cat.state.players.find(p => p.name === 'Ben').score, 10);
  await until(() => cat.state.turn.number === 2 && cat.state.phase === 'PICKING');
  assert.equal(cat.state.turn.drawerName, 'Ben');
});

test('a drawer who leaves for good ends the turn at once, and the host role moves on', async () => {
  const ctx = await startDrawing();
  const [ben, cat, dan] = ctx.guests;
  ctx.host.send('leave-room', ctx.host.user);
  await until(() => cat.state.phase === 'REVEAL');
  assert.equal(ben.state.players[0].isHost, true);

  ben.send('next');
  await until(() => dan.state.phase === 'PICKING' && dan.state.turn.drawerName === 'Ben');
  ben.send('leave-room', ben.user); // While picking: straight on to the next one
  await until(() => dan.state.turn?.drawerName === 'Cat');
  cat.send('leave-room', cat.user);
  await until(() => dan.state.phase === 'FINAL', 'one player left cannot go on');
});

test('coming back after leaving keeps the score, and the same seat works in one tab only', async () => {
  const ctx = await startDrawing({ turnsEach: 1 });
  const [ben] = ctx.guests;
  await guess(ben, ctx.room.turn.word);
  ctx.drawer().send('end-turn');
  await ctx.phase('REVEAL');
  ben.send('leave-room', ben.user);
  await until(() => ctx.room.players.length === 3);
  const again = await connect('Ben');
  await join(again, ctx.code);
  assert.equal(again.state.players.find(p => p.name === 'Ben').score, 10);

  const otherTab = await connect('Ben');
  await join(otherTab, ctx.code);
  await until(() => again.errors.includes('SESSION_REPLACED'));
  assert.equal(ctx.room.players.length, 4);
});

// --- Clock ---

test('without anyone doing anything, the whole game plays through', async () => {
  await startServer({ secondMs: 2 });
  const ctx = await openRoom(['Ann', 'Ben', 'Cat'], { turnsEach: 1, seconds: 60, categories: ['places'] });
  const [ben] = ctx.guests;
  const seen = [];
  ben.socket.on('state', ({ phase, turn }) => {
    seen.push(`${phase}${turn ? `${turn.number}/${turn.total}` : ''}${phase === 'DRAWING' ? `:${turn.hints}` : ''}`);
    if (phase !== 'DRAWING' || turn.drawerId === ben.user.userId) return;
    assert.equal(turn.category, turn.hints > 0 ? 'places' : null);
    assert.equal(turn.mask.filter(Boolean).length, turn.hints > 1 ? 1 : 0);
  });
  ctx.host.send('start');
  await ctx.phase('FINAL');
  const turnSteps = [1, 2, 3].flatMap(n => [`PICKING${n}/3`, `DRAWING${n}/3:0`, `DRAWING${n}/3:1`, `DRAWING${n}/3:2`, `REVEAL${n}/3`]);
  assert.deepEqual(seen, [...turnSteps, 'FINAL']);
  assert.equal(ben.state.result.drawn, 3);
  assert.deepEqual(ben.gallery, [], 'blank paper is not worth showing');
});

test('at the end everyone picks a favourite, then the host starts over', async () => {
  const ctx = await openRoom(['Ann', 'Ben', 'Cat'], { turnsEach: 1 });
  const { host, guests: [ben, cat], room } = ctx;
  host.send('start');
  for (let number = 1; number <= 3; number++) {
    await ctx.phase('PICKING', number);
    const drawer = ctx.drawer();
    drawer.send('pick-word', { level: 0 });
    drawer.send('ink', { type: 'start', c: number, w: 0, p: [1, 1] });
    drawer.send('end-turn');
    await ctx.phase('REVEAL', number);
    ben.send('next'); // Only the host may
    await ben.settle();
    assert.equal(room.phase, 'REVEAL');
    host.send('next');
  }
  await ctx.phase('FINAL');
  await until(() => cat.gallery.length === 3);
  assert.deepEqual(cat.gallery.map(d => [d.drawerName, d.strokes[0].c]), [['Ann', 1], ['Ben', 2], ['Cat', 3]]);

  ben.send('favourite', { index: 2 });
  cat.send('favourite', { index: 0 });
  cat.send('favourite', { index: 2 });
  host.send('favourite', { index: 9 });
  await until(() => host.state.result.votes[2] === 2);
  assert.deepEqual(host.state.result, { drawn: 3, votes: [0, 0, 2], myFavourite: null });
  ben.send('favourite', { index: null });
  await until(() => host.state.result.votes[2] === 1);

  host.send('again');
  await ctx.phase('LOBBY');
  assert.deepEqual(cat.state.players.map(p => p.score), [0, 0, 0]);
  assert.deepEqual(cat.gallery, []);
});

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { io } from 'socket.io-client';
import gameServer from '../server/gameServer.js';
import sketchGame from '../server/sketchGame.js';

const STROKE_MS = 250;
const GRACE_MS = 300;
const LONG = [100, 100, 500, 500];
let game, clients;

afterEach(async () => {
  clients.forEach(c => c.socket.disconnect());
  await new Promise(resolve => game.io.close(resolve));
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

const connect = async (user) => {
  const socket = io(`http://localhost:${game.server.address().port}`, { forceNew: true, reconnection: false });
  const client = { id: user.userId, user, socket, state: null, strokes: null, received: [] };
  socket.on('room-state', state => { client.state = state; client.received.push(state); });
  // As the browser does it
  socket.on('drawing', ({ strokes }) => { client.strokes = strokes; });
  socket.on('ink', ({ type, c, w, p }) => {
    if (type === 'start') client.strokes.push({ c, w, p: [...p] });
    else client.strokes[client.strokes.length - 1].p.push(...p);
  });
  clients.push(client);
  await new Promise(resolve => socket.on('connect', resolve));
  return client;
};
const connectAs = (name) => connect({ userId: `id-${name}`, secret: `secret-${name}`, name });
const join = (client, gameCode) => client.socket.emit('join-room', { gameCode, userData: client.user, gameType: 'sketch' });

const play = async (names, { twist = null, strokeMs = 20000, settings = { surpriseMode: twist !== null } } = {}) => {
  game = gameServer.createGameServer({
    disconnectGraceMs: GRACE_MS, emptyRoomTtlMs: GRACE_MS, log: () => {}, sketch: { strokeMs, pickTwist: () => twist }
  });
  await new Promise(resolve => game.server.listen(0, resolve));
  clients = [];
  const players = await Promise.all(names.map(connectAs));
  const [host, ...guests] = players;
  host.socket.emit('create-room', { userData: host.user, settings, gameType: 'sketch' });
  const code = (await until(() => host.state)).gameCode;
  guests.forEach(guest => join(guest, code));
  await until(() => host.state.players.length === names.length);
  host.socket.emit('start-game', {});
  await until(() => players.every(p => p.state?.gameState === 'IN_GAME'));
  return { players, host, code, room: game.rooms.get(code) };
};

const drawerOf = ({ room, players }) => players.find(p => p.id === room.game.sketch.drawerId);
const draw = (player, points = LONG) => {
  player.socket.emit('ink', { type: 'start', p: points.slice(0, 2) });
  player.socket.emit('ink', { type: 'more', p: points.slice(2) });
  player.socket.emit('end-stroke', {});
};
const everyoneDraws = async (ctx) => {
  while (ctx.room.game.phase === 'DRAWING') {
    const drawer = drawerOf(ctx);
    draw(drawer);
    await until(() => drawerOf(ctx) !== drawer);
  }
  await until(() => ctx.players.every(p => p.state.game.phase === 'VOTING'));
};
const everyoneVotes = (voters, target) => voters.forEach(v => {
  v.socket.emit('submit-vote', { targetUserId: (v === target ? voters.find(o => o !== target) : target).id });
});
const byRole = ({ room, players }, role) => players.filter(p => room.game.roster.find(r => r.userId === p.id).role === role);

const FIVE = ['a', 'b', 'c', 'd', 'e'];

test('everyone but one blank gets the same word', async () => {
  const ctx = await play(FIVE);
  const cards = ctx.players.map(p => p.state.game.myCard);
  assert.equal(cards.filter(c => c.type === 'BLANK' && c.word === '').length, 1);
  const words = cards.filter(c => c.type === 'NORMAL').map(c => c.word);
  assert.equal(words.length, 4);
  assert.equal(new Set(words).size, 1);
  assert.ok(words[0]);
});

test('one stroke each, a vote, one more stroke each, until the blank is found', async () => {
  const ctx = await play(FIVE);
  const [blank] = byRole(ctx, 'WHITEBOARD');
  const [out] = byRole(ctx, 'REGULAR');
  await everyoneDraws(ctx);
  assert.equal(ctx.room.game.sketch.strokes.length, 5);
  assert.equal(new Set(ctx.room.game.sketch.strokes.map(s => s.c)).size, 5, 'a colour each');
  await until(() => ctx.players.every(p => p.strokes.length >= 4)); // The last drawer has their own on screen

  everyoneVotes(ctx.players, out);
  await until(() => ctx.players.every(p => p.state.game.roundResult));
  assert.equal(ctx.host.state.game.roundResult.eliminatedName, out.user.name);

  ctx.host.socket.emit('next-round', {});
  await until(() => ctx.host.state.game.phase === 'DRAWING');
  assert.ok(![ctx.room.game.sketch.drawerId, ...ctx.room.game.sketch.queue].includes(out.id), 'who is out does not draw');
  await everyoneDraws(ctx);
  assert.equal(ctx.room.game.sketch.strokes.length, 9, 'the same picture goes on');

  everyoneVotes(ctx.players.filter(p => p !== out), blank);
  await until(() => ctx.players.every(p => p.state.gameState === 'GAME_OVER'));
  assert.equal(ctx.host.state.game.result.winner, 'REGULARS');
  assert.equal(ctx.host.state.game.result.twist, null);

  ctx.host.socket.emit('play-again', {});
  await until(() => ctx.host.state.gameState === 'WAITING');
  ctx.host.socket.emit('start-game', {});
  await until(() => ctx.players.every(p => p.state.gameState === 'IN_GAME'));
  assert.ok(ctx.players.every(p => p.strokes.length === 0), 'the next game starts on clean paper');
});

test('the blank wins once only one other player is left', async () => {
  const ctx = await play(['a', 'b', 'c']);
  await everyoneDraws(ctx);
  everyoneVotes(ctx.players, byRole(ctx, 'REGULAR')[0]);
  await until(() => ctx.host.state.gameState === 'GAME_OVER');
  assert.equal(ctx.host.state.game.result.winner, 'SPIES');
});

test('surprise: everyone is blank, which comes out after the first vote', async () => {
  const ctx = await play(FIVE, { twist: 'ALL_BLANK' });
  assert.ok(ctx.players.every(p => p.state.game.myCard.type === 'BLANK' && p.state.game.myCard.word === ''));
  await everyoneDraws(ctx);
  everyoneVotes(ctx.players, ctx.players[1]);
  await until(() => ctx.host.state.gameState === 'GAME_OVER');
  assert.equal(ctx.host.state.game.result.winner, 'NOBODY');
  assert.equal(ctx.host.state.game.result.twist, 'ALL_BLANK');
});

test('surprise: everyone has a word of their own', async () => {
  const ctx = await play(FIVE, { twist: 'ALL_DIFFERENT' });
  const words = ctx.players.map(p => p.state.game.myCard.word);
  assert.ok(words.every(Boolean));
  assert.equal(new Set(words).size, 5);
  await everyoneDraws(ctx);
  everyoneVotes(ctx.players, ctx.players[1]);
  await until(() => ctx.host.state.gameState === 'GAME_OVER');
  assert.equal(ctx.host.state.game.result.twist, 'ALL_DIFFERENT');
});

test('without surprise mode there is never a twist', async () => {
  const ctx = await play(FIVE, { twist: 'ALL_BLANK', settings: { surpriseMode: false } });
  assert.equal(byRole(ctx, 'WHITEBOARD').length, 1);
});

test('surprise mode by itself is sometimes a normal game, sometimes either twist', () => {
  const settings = { surpriseMode: true, wordbankLanguage: 'zh', selectedCategories: ['food'] };
  const seen = new Set(Array.from({ length: 200 }, () => sketchGame.dealSketch(settings, new Set(), 4).twist));
  assert.deepEqual(seen, new Set([null, 'ALL_BLANK', 'ALL_DIFFERENT']));
});

test('no state sent during a round gives away roles, words or a twist', async () => {
  for (const twist of [null, 'ALL_BLANK', 'ALL_DIFFERENT']) {
    const ctx = await play(FIVE, { twist });
    await everyoneDraws(ctx);
    ctx.players.forEach(p => {
      const ownWord = p.state.game.myCard.word;
      const sent = JSON.stringify(p.received);
      assert.ok(!/"(twist|role|secret)"|WHITEBOARD|REGULAR|ALL_/.test(sent), 'a role or a twist leaked');
      ctx.room.game.roster.filter(r => r.word && r.word !== ownWord).forEach(r => assert.ok(!sent.includes(r.word), 'a word leaked'));
    });
    clients.forEach(c => c.socket.disconnect());
    if (twist !== 'ALL_DIFFERENT') await new Promise(resolve => game.io.close(resolve));
  }
});

test('only the drawer can draw, one stroke, in their own colour, and voting waits', async () => {
  const ctx = await play(['a', 'b', 'c']);
  const drawer = drawerOf(ctx);
  const other = ctx.players.find(p => p !== drawer);
  draw(other);
  other.socket.emit('submit-vote', { targetUserId: drawer.id });
  ctx.host.socket.emit('next-round', {});
  drawer.socket.emit('ink', { type: 'more', p: LONG });
  ['', null, [], [1], [1, 'x'], [1, NaN], Array(5000).fill(1)].forEach(p => drawer.socket.emit('ink', { type: 'start', p }));
  drawer.socket.emit('ink', { type: 'start', p: [-50, 2000], c: 99, w: 99 });
  drawer.socket.emit('ink', { type: 'start', p: [1, 1] });
  await until(() => other.strokes.length > 0);
  await new Promise(resolve => setTimeout(resolve, 50));
  const { sketch, votes, phase } = ctx.room.game;
  assert.deepEqual(sketch.strokes, [{ c: sketch.colors[drawer.id], w: 1, p: [0, 1000] }]);
  assert.equal(sketch.drawerId, drawer.id);
  assert.equal(votes.size, 0);
  assert.equal(phase, 'DRAWING');
});

test('a slip of the finger does not use up the turn', async () => {
  const ctx = await play(['a', 'b', 'c']);
  const drawer = drawerOf(ctx);
  const { attempt } = drawer.state.game.sketch;
  draw(drawer, [100, 100, 105, 105]);
  await until(() => drawer.state.game.sketch.isRetry);
  assert.ok(drawer.state.game.sketch.attempt > attempt, 'the phone must know that it may draw again');
  assert.equal(drawer.state.game.sketch.drawerId, drawer.id);
  assert.ok(ctx.players.every(p => p.strokes.length === 0));
  draw(drawer);
  await until(() => drawerOf(ctx) !== drawer);
  await until(() => drawer.state.game.sketch.isRetry === false);
});

test('running out of time keeps what was drawn, or skips who drew nothing', async () => {
  const ctx = await play(['a', 'b', 'c'], { strokeMs: STROKE_MS });
  const first = drawerOf(ctx);
  first.socket.emit('ink', { type: 'start', p: [100, 100] });
  first.socket.emit('ink', { type: 'more', p: [500, 500] }); // And never lifts the finger
  await until(() => ctx.players.every(p => p.state.game.phase === 'VOTING'));
  assert.equal(ctx.room.game.sketch.strokes.length, 1);
  assert.ok(ctx.players.every(p => p.strokes.length === 1));
});

test('the drawer leaving hands the pen on', async () => {
  const ctx = await play(FIVE);
  // The blank leaving would end the game
  while (drawerOf(ctx) === byRole(ctx, 'WHITEBOARD')[0]) {
    const drawer = drawerOf(ctx);
    draw(drawer);
    await until(() => drawerOf(ctx) !== drawer);
  }
  const drawer = drawerOf(ctx);
  drawer.socket.emit('leave-room', drawer.user);
  await until(() => drawerOf(ctx) && drawerOf(ctx) !== drawer);
  const rest = { ...ctx, players: ctx.players.filter(p => p !== drawer) };
  await everyoneDraws(rest);
  assert.ok(!ctx.room.game.sketch.queue.includes(drawer.id));
});

test('the game ends when the blank leaves, and no clock keeps running', async () => {
  const ctx = await play(FIVE, { strokeMs: STROKE_MS });
  const [blank] = byRole(ctx, 'WHITEBOARD');
  const rest = ctx.players.filter(p => p !== blank);
  blank.socket.emit('leave-room', blank.user);
  await until(() => rest.every(p => p.state.gameState === 'GAME_OVER'));
  const { attempt } = ctx.room.game.sketch;
  rest.forEach(p => draw(p));
  await new Promise(resolve => setTimeout(resolve, STROKE_MS * 1.5));
  assert.equal(ctx.room.gameState, 'GAME_OVER');
  assert.equal(ctx.room.game.sketch.attempt, attempt);
});

test('whoever reconnects or joins late sees the whole picture', async () => {
  const ctx = await play(FIVE);
  const first = drawerOf(ctx);
  draw(first);
  await until(() => drawerOf(ctx) !== first);
  const second = drawerOf(ctx);
  second.socket.emit('ink', { type: 'start', p: [100, 100] });
  second.socket.emit('ink', { type: 'more', p: [500, 500] });
  await until(() => first.strokes.length === 1); // Their own is not sent back to them
  second.socket.disconnect(); // In the middle of a stroke, which then counts
  await until(() => drawerOf(ctx) !== second);

  const back = await connect(second.user);
  join(back, ctx.code);
  const late = await connectAs('late');
  join(late, ctx.code);
  await until(() => back.state && late.state);
  assert.equal(back.strokes.length, 2);
  assert.deepEqual(back.state.game.myCard, second.state.game.myCard);
  assert.equal(late.strokes.length, 2);
  assert.equal(late.state.game.myCard, null);
});

test('every colour handed out exists and shows on white paper', () => {
  const source = readFileSync(new URL('../src/draw/drawing.js', import.meta.url), 'utf8');
  const colors = source.match(/COLORS = \[([^\]]+)\]/)[1].match(/#[0-9a-f]{6}/g);
  const inks = readFileSync(new URL('../server/sketchGame.js', import.meta.url), 'utf8').match(/INKS = \[([^\]]+)\]/)[1].split(',').map(Number);
  assert.equal(new Set(inks).size, inks.length);
  inks.forEach(ink => assert.ok(colors[ink] && !['#ffffff', '#cbd5e1', '#fcd9b6'].includes(colors[ink])));
});

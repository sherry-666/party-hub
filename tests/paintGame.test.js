import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import gameServer from '../server/gameServer.js';
import paintGame from '../server/paintGame.js';

const { createGameServer } = gameServer;
const { createGrid, paintGrid } = paintGame;

const WALL = { left: -1, right: 2, bottom: -1, top: 1 };
let game, url, clients, logs;

beforeEach(async () => {
  logs = [];
  game = createGameServer({ disconnectGraceMs: 200, emptyRoomTtlMs: 200, log: line => logs.push(line), paint: { roundMs: 700, tickMs: 20 } });
  await new Promise(resolve => game.server.listen(0, resolve));
  url = `http://localhost:${game.server.address().port}/paint`;
  clients = [];
});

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

const connect = async (name, secret = `secret-${name}`) => {
  const socket = io(url, { forceNew: true, reconnection: false });
  const client = { socket, state: null, splats: [], gaps: 0, errors: [], user: { userId: `id-${name}`, secret, name } };
  socket.on('state', state => { client.state = state; });
  socket.on('splats', ({ from, splats }) => {
    if (from === 0) client.splats = [];
    if (from !== client.splats.length) client.gaps++;
    client.splats.push(...splats);
  });
  socket.on('error', e => client.errors.push(e.code));
  clients.push(client);
  await new Promise(resolve => socket.on('connect', resolve));
  return client;
};

const join = async (client, gameCode) => {
  client.socket.emit('join-room', { gameCode, userData: client.user });
  await until(() => client.state);
};

const openRoom = async (...names) => {
  const [host, ...guests] = await Promise.all(names.map(name => connect(name)));
  host.socket.emit('create-room', { userData: host.user });
  const code = (await until(() => host.state)).gameCode;
  for (const guest of guests) await join(guest, code);
  return { host, guests, code, all: [host, ...guests], room: game.paintRooms.get(code) };
};

const align = async (client, touchHeight = 1.3) => {
  client.socket.emit('aligned', { touchHeight });
  await until(() => client.state.players.find(p => p.userId === client.user.userId).isAligned);
};

const startRound = async (ctx) => {
  for (const client of ctx.all) await align(client);
  ctx.host.socket.emit('set-wall', { wall: WALL });
  ctx.host.socket.emit('start');
  await until(() => ctx.all.every(c => c.state.phase === 'PLAYING'));
};

test('everyone gets the same paint in the same order, and the score matches it', async () => {
  const ctx = await openRoom('a', 'b');
  await startRound(ctx);
  const [a, b] = ctx.all;
  assert.deepEqual(a.state.players.map(p => p.team), [0, 1]);
  a.socket.emit('spray', { x: 0, y: 0 });
  await until(() => a.splats.length === 1);
  b.socket.emit('spray', { x: 1, y: 0.5 });
  b.socket.emit('spray', { x: 0, y: 0 });
  await until(() => ctx.all.every(c => c.state.phase === 'REVIEW'));
  assert.equal(a.splats.length, 3);
  assert.deepEqual(a.splats, b.splats);
  assert.equal(a.gaps + b.gaps, 0);

  const grid = createGrid(WALL);
  a.splats.forEach(splat => paintGrid(grid, WALL, splat));
  assert.deepEqual(a.state.scores, grid.counts.map(count => count / grid.cells.length));
  assert.ok(a.state.scores[1] > a.state.scores[0], 'b painted over most of a');
});

test('painting over the other team takes the area away from it', () => {
  const grid = createGrid(WALL);
  paintGrid(grid, WALL, [0, 0, 0.2, 0]);
  const area = grid.counts[0] * 0.05 ** 2;
  assert.ok(Math.abs(area - Math.PI * 0.2 ** 2) < 0.01, `area ${area}`);
  paintGrid(grid, WALL, [0, 0, 0.3, 1]);
  assert.equal(grid.counts[0], 0);
  paintGrid(grid, WALL, [WALL.right, WALL.top, 0.3, 0]); // Only a quarter is on the wall
  assert.ok(grid.counts[0] > 0 && grid.counts[0] < grid.counts[1] / 2);
  assert.equal(grid.cells.filter(team => team === 0).length, grid.counts[0]);
});

test('paint counts only during the round, on the wall, from an aligned phone, at a human rate', async () => {
  const ctx = await openRoom('a', 'b');
  const [a, b] = ctx.all;
  await align(a);
  a.socket.emit('spray', { x: 0, y: 0 }); // Not started
  a.socket.emit('set-wall', { wall: WALL });
  a.socket.emit('start');
  await until(() => b.state.phase === 'PLAYING');
  b.socket.emit('spray', { x: 0, y: 0 }); // Not aligned
  for (const bad of [{ x: 5, y: 0 }, { x: 0, y: -3 }, { x: NaN, y: 0 }, { x: '0', y: 0 }, null]) a.socket.emit('spray', bad);
  for (let i = 0; i < 100; i++) a.socket.emit('spray', { x: 0, y: 0 });
  await until(() => a.state.phase === 'REVIEW');
  assert.ok(a.splats.length >= 5 && a.splats.length <= 7, `${a.splats.length} splats`);
});

test('only the host marks the wall and starts, and only a sensible wall', async () => {
  const ctx = await openRoom('a', 'b');
  const [a, b] = ctx.all;
  await align(a);
  a.socket.emit('start'); // No wall yet
  b.socket.emit('set-wall', { wall: WALL });
  a.socket.emit('set-wall', { wall: { left: 0, right: 0.1, bottom: 0, top: 1 } });
  await until(() => a.errors.length === 1);
  assert.deepEqual(a.errors, ['BAD_WALL']);
  assert.equal(ctx.room.wall, null);
  assert.equal(ctx.room.phase, 'SETUP');
});

test('the first phone sets the reference height, and may correct it until it is in use', async () => {
  const ctx = await openRoom('a', 'b');
  const [a, b] = ctx.all;
  await align(a, 2);
  a.socket.emit('aligned', { touchHeight: 1.25 });
  await until(() => a.state.touchHeight === 1.25);
  await align(b, 1.5);
  assert.equal(b.state.touchHeight, 1.25);
  assert.equal(b.state.players[1].scale, 1.2);
  a.socket.emit('aligned', { touchHeight: 1.3 });
  await until(() => a.state.players[0].scale !== 1);
  assert.equal(a.state.touchHeight, 1.25);
});

test('coming back mid-round restores the seat and all the paint', async () => {
  const ctx = await openRoom('a', 'b');
  await startRound(ctx);
  const [a, b] = ctx.all;
  a.socket.emit('spray', { x: 0, y: 0 });
  await until(() => a.splats.length === 1);
  b.socket.disconnect();
  await until(() => !a.state.players[1].isOnline);
  const again = await connect('b');
  await join(again, ctx.code);
  await until(() => again.splats.length === 1);
  assert.equal(again.state.players[1].team, 1);
  assert.ok(again.state.remainingMs > 0 && again.state.remainingMs <= 700);

  const thief = await connect('b', 'wrong');
  thief.socket.emit('join-room', { gameCode: ctx.code, userData: thief.user });
  await until(() => thief.errors.length);
  assert.deepEqual(thief.errors, ['BAD_REQUEST']);
});

test('measurements are shared after the round, and the next one starts on a clean wall', async () => {
  const ctx = await openRoom('a', 'b');
  await startRound(ctx);
  const [a, b] = ctx.all;
  a.socket.emit('spray', { x: 0, y: 0 });
  await until(() => b.state.phase === 'REVIEW');
  b.socket.emit('report', { aim: { x: 0.5, y: 0.25 } });
  b.socket.emit('report', { drift: { cm: 4.2, deg: 0.8 } });
  b.socket.emit('report', { drift: { cm: 'x' } });
  await until(() => a.state.players[1].report?.drift);
  assert.deepEqual(a.state.players[1].report, { aim: { x: 0.5, y: 0.25 }, drift: { cm: 4.2, deg: 0.8 } });
  a.socket.emit('again');
  await until(() => b.state.phase === 'SETUP');
  assert.deepEqual([b.splats, b.state.scores, b.state.wall], [[], [0, 0], WALL]);
});

test('the log tells where a phone got stuck, and cannot be flooded or forged', async () => {
  const { host, code } = await openRoom('a');
  host.socket.emit('progress', { step: 'scanning (absolute, not tracking: INITIALIZING)' });
  host.socket.emit('progress', { step: `x\n[PAINT] fake${'y'.repeat(500)}` });
  host.socket.emit('progress', { step: 7 });
  for (let i = 0; i < 400; i++) host.socket.emit('progress', { step: 'again' });
  await align(host, 1.234);
  const mine = logs.filter(line => line.startsWith(`[PAINT] Room ${code}, a: `));
  assert.equal(mine[0], `[PAINT] Room ${code}, a: scanning (absolute, not tracking: INITIALIZING)`);
  assert.ok(!mine[1].includes('\n') && mine[1].length < 140);
  assert.equal(mine.at(-1), `[PAINT] Room ${code}, a: touched the wall at 1.23 m`);
  assert.equal(mine.length, 301);
});

test('a room survives its host leaving and disappears with its last player', async () => {
  const ctx = await openRoom('a', 'b');
  const [a, b] = ctx.all;
  a.socket.emit('leave-room', { userId: a.user.userId, secret: a.user.secret });
  await until(() => b.state.players.length === 1);
  assert.equal(b.state.players[0].isHost, true);
  b.socket.disconnect();
  await until(() => game.paintRooms.size === 0);
});

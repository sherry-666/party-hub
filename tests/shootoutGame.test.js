import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import gameServer from '../server/gameServer.js';
import { faceInScope } from '../src/shootout/scope.js';

const { createGameServer } = gameServer;

const jpeg = (content, size = 100) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(size - 3, content)]);
let game, url, clients;

const startServer = async (shootout) => {
  game = createGameServer({ disconnectGraceMs: 200, log: () => {}, shootout });
  await new Promise(resolve => game.server.listen(0, resolve));
  url = `http://localhost:${game.server.address().port}/shootout`;
};
const stopServer = async () => {
  clients.forEach(c => c.socket.disconnect());
  await new Promise(resolve => game.io.close(resolve));
};

beforeEach(async () => {
  clients = [];
  await startServer({ minuteMs: 300, headStartMs: 50, reloadMs: 0 });
});
afterEach(stopServer);

const until = async (check, message = 'condition not met in time') => {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail(message);
};

const connect = async (name) => {
  const socket = io(url, { forceNew: true, reconnection: false });
  const client = { socket, state: null, states: [], photos: {}, errors: [], user: { userId: `id-${name}`, secret: `secret-${name}`, name } };
  client.scoreOf = who => client.state.players.find(p => p.name === who).score;
  socket.on('state', state => { client.state = state; client.states.push(state.phase); });
  socket.on('photos', ({ userId, photos }) => { client.photos[userId] = photos; });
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
  const all = await Promise.all(names.map(connect));
  const [host, ...guests] = all;
  host.socket.emit('create-room', { userData: host.user });
  const code = (await until(() => host.state)).gameCode;
  for (const guest of guests) await join(guest, code);
  all.forEach(c => c.socket.emit('ready', { isReady: true }));
  await until(() => all.every(c => c.state?.players.length === all.length && c.state.players.every(p => p.isReady)));
  return { host, guests, code, all, room: game.shootoutRooms.get(code) };
};

const phase = (client, name) => until(() => client.state.phase === name, `never got to ${name}`);
const start = async ({ host, all }, minutes = 1) => {
  host.socket.emit('start', { minutes });
  for (const client of all) await phase(client, 'PLAYING');
};

test('every photographed face is a point, and at the end everyone sees all photos', async () => {
  const ctx = await openRoom('ann', 'bob');
  const { host, guests: [bob] } = ctx;
  await start(ctx);
  assert.ok(host.states.includes('HEAD_START'));
  host.socket.emit('hit', { photo: jpeg(1) });
  host.socket.emit('hit', { photo: jpeg(2) });
  bob.socket.emit('hit', { photo: jpeg(3) });
  await until(() => bob.scoreOf('ann') === 2 && bob.scoreOf('bob') === 1);
  assert.deepEqual(bob.photos, {}); // Not before the end

  await phase(host, 'OVER');
  assert.equal(host.state.remainingMs, null);
  for (const client of ctx.all) {
    await until(() => client.photos['id-ann'] && client.photos['id-bob']);
    assert.deepEqual(client.photos['id-ann'].map(p => p[3]), [1, 2]);
    assert.deepEqual(client.photos['id-bob'], [jpeg(3)]);
  }
});

test('only hits during the round count', async () => {
  const ctx = await openRoom('ann');
  const { host } = ctx;
  host.socket.emit('hit', { photo: jpeg(1) });
  host.socket.emit('start', { minutes: 1 });
  await phase(host, 'HEAD_START');
  host.socket.emit('hit', { photo: jpeg(1) });
  await phase(host, 'OVER');
  host.socket.emit('hit', { photo: jpeg(1) });
  host.socket.emit('sync-room');
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(host.scoreOf('ann'), 0);
});

test('nothing but a small JPEG is taken for a photo', async () => {
  const ctx = await openRoom('ann');
  await start(ctx);
  const { socket } = ctx.host;
  for (const photo of [undefined, null, 'data:image/jpeg;base64,/9j/', {}, [255, 216, 255], Buffer.from('<svg onload=alert(1)>'), Buffer.alloc(0), jpeg(1, 50000)]) {
    socket.emit('hit', { photo });
  }
  socket.emit('hit');
  socket.emit('hit', { photo: jpeg(7) });
  await until(() => ctx.host.scoreOf('ann') === 1);
  assert.equal(ctx.room.players[0].photos.length, 1);
  assert.deepEqual(ctx.host.errors, []);
});

test('nobody can fire faster than the scope reloads', async () => {
  await stopServer();
  await startServer({ minuteMs: 300, headStartMs: 50, reloadMs: 1200 });
  const ctx = await openRoom('ann');
  await start(ctx);
  for (let i = 0; i < 20; i++) ctx.host.socket.emit('hit', { photo: jpeg(i) });
  await phase(ctx.host, 'OVER');
  assert.equal(ctx.host.scoreOf('ann'), 1);
});

test('a room keeps a limited number of photos, but counts all hits', async () => {
  const ctx = await openRoom('ann');
  await start(ctx, 3);
  for (let i = 0; i < 45; i++) ctx.host.socket.emit('hit', { photo: jpeg(i) });
  await until(() => ctx.host.scoreOf('ann') === 45);
  assert.equal(ctx.room.players[0].photos.length, 40);
});

test('coming back after the round shows the photos again; the next round starts without them', async () => {
  const ctx = await openRoom('ann', 'bob');
  await start(ctx);
  ctx.host.socket.emit('hit', { photo: jpeg(1) });
  await phase(ctx.host, 'OVER');
  ctx.guests[0].socket.disconnect();
  const bob = await connect('bob');
  await join(bob, ctx.code);
  await until(() => bob.photos['id-ann']);
  ctx.host.socket.emit('again');
  await phase(bob, 'LOBBY');
  assert.ok(ctx.room.players.every(p => p.photos.length === 0 && p.score === 0));
});

test('only the host starts, only with a camera, and only for a known time', async () => {
  const { host, guests: [bob], room } = await openRoom('ann', 'bob');
  bob.socket.emit('start', { minutes: 1 });
  host.socket.emit('start', { minutes: 600 });
  host.socket.emit('start');
  bob.socket.emit('ready', { isReady: false });
  await until(() => !host.state.players[1].isReady);
  host.socket.emit('ready', { isReady: false });
  host.socket.emit('start', { minutes: 1 });
  await until(() => !bob.state.players[0].isReady);
  assert.equal(room.phase, 'LOBBY');
});

test('the room is gone, with its photos and its clock, once everyone has left', async () => {
  const ctx = await openRoom('ann');
  await start(ctx);
  ctx.host.socket.emit('leave-room', ctx.host.user);
  await until(() => game.shootoutRooms.size === 0);
  await new Promise(resolve => setTimeout(resolve, 350)); // Longer than the round
  assert.equal(ctx.room.phase, 'PLAYING');
});

test('only a face inside the scope counts, and the closest to its middle first', () => {
  const at = (x, y, size = 40) => ({ boundingBox: { originX: x - size / 2, originY: y - size / 2, width: size, height: size } });
  assert.equal(faceInScope([], 390), null);
  assert.equal(faceInScope([at(20, 195)], 390), null); // In view, but outside the ring
  assert.equal(faceInScope([at(60, 60)], 390), null); // The ring is round
  assert.equal(faceInScope([at(60, 195)], 390).x, 60);
  assert.equal(faceInScope([at(90, 195), at(210, 195), at(300, 195)], 390).x, 210);
});

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import gameServer from '../server/gameServer.js';
import color from '../server/color.js';
import { averageColor } from '../src/hunt/watchColor.js';

const { createGameServer } = gameServer;
const { isColor, randomColor, matchOf } = color;

const FAR = '#000000'; // Targets are never this dark
let game, url, clients;

const startServer = async (hunt) => {
  game = createGameServer({ disconnectGraceMs: 200, log: () => {}, hunt });
  await new Promise(resolve => game.server.listen(0, resolve));
  url = `http://localhost:${game.server.address().port}/hunt`;
};

beforeEach(async () => {
  clients = [];
  await startServer({ searchMs: 1500, lastCallMs: 150, resultMs: 100 });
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
  const client = { socket, state: null, states: [], shot: null, errors: [], user: { userId: `id-${name}`, secret, name } };
  client.me = () => client.state.players.find(p => p.userId === client.user.userId);
  socket.on('state', state => { client.state = state; client.states.push(state); });
  socket.on('shot', shot => { client.shot = shot; });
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
  const all = await Promise.all(names.map(name => connect(name)));
  const [host, ...guests] = all;
  host.socket.emit('create-room', { userData: host.user });
  const code = (await until(() => host.state)).gameCode;
  for (const guest of guests) await join(guest, code);
  all.forEach(c => c.socket.emit('ready', { isReady: true }));
  await until(() => all.every(c => c.state?.players.length === all.length && c.state.players.every(p => p.isReady)));
  return { host, guests, code, all, room: game.huntRooms.get(code) };
};

const start = async ({ host, all }, rounds = 3) => {
  host.socket.emit('start', { rounds });
  await until(() => all.every(c => c.state.phase === 'SEARCH'));
};
const phase = (client, name) => until(() => client.state.phase === name, `never got to ${name}`);
const shoot = async (client, shotColor) => {
  client.shot = null;
  client.socket.emit('shoot', { color: shotColor });
  return until(() => client.shot);
};

test('the closest colour is worth the most, and the scores add up over the rounds', async () => {
  const ctx = await openRoom('ann', 'bob');
  const { host, guests: [bob] } = ctx;
  await start(ctx);
  const first = host.state.target;
  assert.ok(isColor(first));
  assert.equal(bob.state.target, first);

  assert.equal((await shoot(host, first)).best.match, 100);
  await shoot(bob, FAR);
  await phase(host, 'RESULT');
  assert.deepEqual(host.me().shot, { color: first, match: 100 });
  assert.equal(host.me().score, 100);
  assert.equal(bob.me().score, matchOf(FAR, first));

  await phase(host, 'SEARCH');
  assert.equal(host.state.round, 2);
  assert.notEqual(host.state.target, first);
  assert.equal(host.me().hasShot, false);
  await shoot(host, host.state.target);
  await shoot(bob, host.state.target);
  await phase(host, 'RESULT');
  assert.equal(host.me().score, 200);
});

test('the best shot counts, not the last one', async () => {
  const ctx = await openRoom('ann', 'bob');
  await start(ctx);
  const { target } = ctx.host.state;
  await shoot(ctx.host, target);
  const shot = await shoot(ctx.host, FAR);
  assert.equal(shot.target, target);
  assert.equal(shot.latest.color, FAR);
  assert.deepEqual(shot.best, { color: target, match: 100 });
});

test('nobody learns how close the others are before the round is over', async () => {
  const ctx = await openRoom('ann', 'bob');
  const { host, guests: [bob] } = ctx;
  await start(ctx);
  await shoot(host, host.state.target);
  await until(() => bob.state.players[0].hasShot);
  assert.equal(bob.shot, null);
  assert.ok(bob.states.filter(s => s.phase === 'SEARCH').every(s => s.players.every(p => p.shot === null && p.score === 0)));
});

test('once everyone has taken a shot, only the last call is left', async () => {
  const ctx = await openRoom('ann', 'bob');
  const { host, guests: [bob] } = ctx;
  await start(ctx);
  await shoot(host, FAR);
  await until(() => host.me().hasShot);
  assert.ok(host.state.remainingMs > 1000);
  await shoot(bob, FAR);
  await until(() => host.state.remainingMs <= 150);
  const { endsAt } = ctx.room;
  await shoot(bob, bob.state.target); // Still allowed, but does not extend it
  assert.equal(ctx.room.endsAt, endsAt);
  await phase(host, 'RESULT');
  assert.equal(host.state.players[1].shot.match, 100);
});

test('a player without a camera or connection does not hold up the others', async () => {
  const ctx = await openRoom('ann', 'bob', 'cat');
  const { host, guests: [bob, cat] } = ctx;
  await start(ctx);
  await shoot(host, FAR);
  bob.socket.emit('ready', { isReady: false });
  await until(() => !host.state.players[1].isReady);
  assert.ok(host.state.remainingMs > 1000);
  cat.socket.disconnect();
  await until(() => host.state.remainingMs <= 150);
});

test('a round without any shot ends when the time is up', async () => {
  const ctx = await openRoom('ann');
  await start(ctx);
  await phase(ctx.host, 'RESULT');
  assert.equal(ctx.host.me().shot, null);
  assert.equal(ctx.host.me().score, 0);
});

test('playing alone, to the end and once more', async () => {
  const ctx = await openRoom('ann');
  const { host } = ctx;
  await start(ctx);
  for (const round of [1, 2, 3]) {
    await until(() => host.state.phase === 'SEARCH' && host.state.round === round);
    await shoot(host, host.state.target);
  }
  await phase(host, 'OVER');
  assert.equal(host.me().score, 300);
  assert.equal(host.state.remainingMs, null);
  host.socket.emit('again');
  await phase(host, 'LOBBY');
  assert.equal(host.me().score, 0);
  assert.equal(host.me().isReady, true);
  await start(ctx, 5);
  assert.equal(host.state.round, 1);
});

test('coming back in the middle of a round keeps the shot', async () => {
  const ctx = await openRoom('ann', 'bob');
  await start(ctx);
  const { target } = ctx.host.state;
  await shoot(ctx.guests[0], target);
  ctx.guests[0].socket.disconnect();
  await until(() => !ctx.host.state.players[1].isOnline);
  const bob = await connect('bob');
  await join(bob, ctx.code);
  await until(() => bob.shot);
  assert.equal(bob.shot.target, target);
  assert.equal(bob.shot.best.match, 100);
});

test('only the host starts, only with a camera, and only with a known number of rounds', async () => {
  const { host, guests: [bob], room } = await openRoom('ann', 'bob');
  bob.socket.emit('start', { rounds: 3 });
  host.socket.emit('start', { rounds: 1000 });
  host.socket.emit('start');
  bob.socket.emit('ready', { isReady: false });
  await until(() => !host.state.players[1].isReady);
  host.socket.emit('ready', { isReady: false });
  host.socket.emit('start', { rounds: 3 });
  await until(() => !bob.state.players[0].isReady);
  assert.equal(room.phase, 'LOBBY');
});

test('shots that are not a colour, or not in a round, are ignored', async () => {
  const ctx = await openRoom('ann');
  const { host } = ctx;
  host.socket.emit('shoot', { color: '#ffffff' });
  await start(ctx);
  for (const bad of [undefined, null, 7, {}, ['#ffffff'], 'red', '#fff', '#GGGGGG', '#ffffff\n']) {
    host.socket.emit('shoot', { color: bad });
  }
  host.socket.emit('shoot', null);
  host.socket.emit('shoot');
  const seen = host.states.length;
  host.socket.emit('sync-room');
  await until(() => host.states.length > seen);
  assert.equal(host.me().hasShot, false);
  assert.deepEqual(host.errors, []);
});

test('the room is gone, with its timer, once everyone has left', async () => {
  const ctx = await openRoom('ann');
  await start(ctx);
  ctx.host.socket.emit('leave-room', ctx.host.user);
  await until(() => game.huntRooms.size === 0);
  await new Promise(resolve => setTimeout(resolve, 1600)); // Longer than the round
  assert.equal(ctx.room.phase, 'SEARCH');
});

test('targets are colours that things have, and never the same twice in a row', () => {
  let previous = null;
  for (let i = 0; i < 500; i++) {
    const next = randomColor(previous);
    assert.ok(isColor(next));
    ['#000000', '#ffffff', '#808080'].forEach(dull => assert.ok(matchOf(next, dull) < 75, `${next} is close to ${dull}`));
    if (previous) assert.ok(matchOf(next, previous) < 85, `${next} after ${previous}`);
    previous = next;
  }
});

test('the match follows the eye', () => {
  assert.equal(matchOf('#c8322f', '#c8322f'), 100);
  assert.ok(matchOf('#c8322f', '#cc3a36') > 90); // Hardly a difference
  assert.ok(matchOf('#c8322f', '#8f2320') > matchOf('#c8322f', '#c8862f')); // In the shade beats another colour
  assert.equal(matchOf('#c8322f', '#3a9a4a'), 0);
});

test('the shot is the average of what is behind the crosshair', () => {
  assert.equal(averageColor([255, 0, 10, 255, 255, 0, 10, 255]), '#ff000a');
  assert.equal(averageColor([255, 0, 10, 255, 1, 100, 10, 255]), '#80320a');
});

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import gameServer from '../server/gameServer.js';
import likenessModule from '../server/likeness.js';
import { alignment } from '../src/shootout/faces.js';
import { createGun } from '../src/shootout/gun.js';
import { facesInScope } from '../src/shootout/scope.js';
import WEAPONS from '../src/shootout/weapons.json' with { type: 'json' };

const { createGameServer } = gameServer;
const { FACE_NUMBERS, parseFace, recognize } = likenessModule;

const jpeg = (content, size = 100) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(size - 3, content)]);
const bytesOf = (numbers) => Buffer.from(Float32Array.from(numbers).buffer);
// Descriptions of different people have nothing in common; `other` mixes in someone else.
const faceOf = (person, other = person, share = 0) => bytesOf(Array.from({ length: FACE_NUMBERS }, (_, i) => (
  (i === person ? 1 - share : 0) + (i === other ? share : 0)
)));
const PEOPLE = { ann: 1, bob: 2, cat: 3 };
const STRANGER = 50;
const hitOn = (person, content = 1) => ({ photo: jpeg(content), face: faceOf(PEOPLE[person] || STRANGER) });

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
  await startServer({ minuteMs: 300, headStartMs: 50 });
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
  const client = {
    socket, state: null, states: [], photos: {}, selfies: {}, caught: [], gotHit: [], errors: [], shots: 0,
    user: { userId: `id-${name}`, secret: `secret-${name}`, name }
  };
  client.of = who => client.state.players.find(p => p.name === who);
  client.fireWith = (weapon, ...faces) => {
    client.shots += 1;
    socket.emit('hit', { shotId: client.shots, weapon, faces });
  };
  client.fire = (...faces) => client.fireWith('pistol', ...faces);
  socket.on('state', state => { client.state = state; client.states.push(state.phase); });
  socket.on('photos', list => list.forEach(({ id, photo }) => { client.photos[id] = photo; }));
  socket.on('selfie', ({ userId, photo }) => { client.selfies[userId] = photo; });
  socket.on('caught', answer => client.caught.push(answer));
  socket.on('got-hit', ({ by }) => client.gotHit.push(by));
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
  all.forEach(({ socket, user }) => {
    socket.emit('selfie', { photo: jpeg(PEOPLE[user.name]), faces: [faceOf(PEOPLE[user.name])] });
    socket.emit('ready', { isReady: true });
  });
  await until(() => all.every(c => c.state?.players.length === all.length && c.state.players.every(p => p.isReady && p.hasSelfie)));
  return { host, guests, code, all, room: game.shootoutRooms.get(code) };
};

const phase = (client, name) => until(() => client.state.phase === name, `never got to ${name}`);
const start = async ({ host, all }, minutes = 1) => {
  host.socket.emit('start', { minutes });
  for (const client of all) await phase(client, 'PLAYING');
};
const settle = async (client) => { // Until everything sent so far has been dealt with
  const count = client.states.length;
  client.socket.emit('sync-room');
  await until(() => client.states.length > count);
};

test('a hit is worth two points, being hit costs one, and both are told', async () => {
  const ctx = await openRoom('ann', 'bob', 'cat');
  const [ann, bob, cat] = ctx.all;
  await start(ctx);
  assert.ok(ann.states.includes('HEAD_START'));
  ann.fire(hitOn('bob'));
  ann.fire(hitOn('cat'));
  bob.fire(hitOn('ann'));
  await until(() => cat.of('ann').score === 3 && cat.of('bob').score === 1 && cat.of('cat').score === -1);
  assert.deepEqual([cat.of('ann').hitCount, cat.of('ann').gotHitCount], [2, 1]);
  assert.deepEqual(ann.caught, [{ shotId: 1, targetIds: ['id-bob'] }, { shotId: 2, targetIds: ['id-cat'] }]);
  assert.deepEqual([ann.gotHit, bob.gotHit, cat.gotHit], [['bob'], ['ann'], ['ann']]);
  assert.deepEqual(cat.photos, {}); // Not before the end
  assert.deepEqual(cat.state.hits, []);
});

test('every weapon has its points, and they stay when the host corrects who it was', async () => {
  const ctx = await openRoom('ann', 'bob', 'cat');
  const [ann, bob] = ctx.all;
  await start(ctx);
  WEAPONS.forEach(({ id }) => ann.fireWith(id, hitOn('bob')));
  await until(() => bob.of('ann').hitCount === 4);
  assert.deepEqual([bob.of('ann').score, bob.of('bob').score], [2 + 2 + 2 + 3, -4]);
  await phase(ann, 'OVER');
  const sniped = ann.state.hits.find(h => h.points === 3);
  ann.socket.emit('assign', { hitId: sniped.id, targetId: 'id-cat' });
  await until(() => bob.of('cat').score === -1);
  assert.deepEqual([bob.of('ann').score, bob.of('bob').score], [9, -3]);
  ann.socket.emit('assign', { hitId: sniped.id, targetId: null });
  await until(() => bob.of('ann').score === 6);
});

test('at the end everyone sees all photos', async () => {
  const ctx = await openRoom('ann', 'bob');
  const [ann, bob] = ctx.all;
  await start(ctx);
  ann.fire(hitOn('bob', 1));
  bob.fire(hitOn('ann', 2));
  await phase(ann, 'OVER');
  assert.equal(ann.state.remainingMs, null);
  for (const client of ctx.all) {
    await until(() => Object.keys(client.photos).length === 2);
    const byShooter = Object.fromEntries(client.state.hits.map(h => [h.shooterId, client.photos[h.id][3]]));
    assert.deepEqual(byShooter, { 'id-ann': 1, 'id-bob': 2 });
    assert.ok(client.state.hits.every(h => h.verdict === 'VALID' && !('photo' in h)));
  }
});

test('photos arrive no matter how many there are', async () => {
  await stopServer();
  await startServer({ minuteMs: 1500, headStartMs: 50 });
  const ctx = await openRoom('ann', 'bob', 'cat');
  await start(ctx);
  ctx.all.forEach(c => { for (let i = 0; i < 10; i++) c.fire(hitOn('nobody', i)); });
  await phase(ctx.host, 'OVER');
  assert.equal(ctx.host.state.hits.length, 30);
  for (const client of ctx.all) {
    await until(() => Object.keys(client.photos).length === 30);
    assert.ok(client.socket.connected);
  }
});

test('one shot can catch several people', async () => {
  const ctx = await openRoom('ann', 'bob', 'cat');
  await start(ctx);
  ctx.host.fire(hitOn('bob'), hitOn('cat'), hitOn('nobody'));
  await until(() => ctx.host.caught.length === 1);
  assert.deepEqual(ctx.host.caught[0].targetIds, ['id-bob', 'id-cat', null]);
  await until(() => ctx.host.of('ann').score === 4);
  ctx.guests[0].fire(...Array(5).fill(hitOn('cat'))); // As many as a phone ever sends
  await until(() => ctx.host.of('bob').hitCount === 5);
});

test('the host decides about faces nobody was recognized on, and can correct the rest', async () => {
  const ctx = await openRoom('ann', 'bob', 'cat');
  const [ann, bob, cat] = ctx.all;
  await start(ctx);
  bob.fire(hitOn('nobody'));
  bob.fire(hitOn('nobody'));
  bob.fire(hitOn('cat'));
  await phase(ann, 'OVER');
  const [first, second, third] = ann.state.hits;
  assert.deepEqual([first, second, third].map(h => h.verdict), ['OPEN', 'OPEN', 'VALID']);
  assert.deepEqual([ann.of('bob').score, ann.of('cat').score], [2, -1]);

  cat.socket.emit('assign', { hitId: first.id, targetId: null }); // Not the host
  ann.socket.emit('assign', { hitId: first.id, targetId: 'id-bob' }); // Nobody shoots themselves
  ann.socket.emit('assign', { hitId: first.id, targetId: 'id-zoe' });
  ann.socket.emit('assign', { hitId: first.id });
  ann.socket.emit('assign', { hitId: 99, targetId: null });
  await settle(cat);
  await settle(ann);
  assert.equal(ann.state.hits[0].verdict, 'OPEN');

  ann.socket.emit('assign', { hitId: first.id, targetId: 'id-ann' });
  ann.socket.emit('assign', { hitId: second.id, targetId: null });
  await until(() => cat.state.hits.every(h => h.verdict !== 'OPEN'));
  assert.deepEqual(['ann', 'bob', 'cat'].map(n => cat.of(n).score), [-1, 4, -1]);

  ann.socket.emit('assign', { hitId: third.id, targetId: 'id-ann' });
  await until(() => cat.of('cat').score === 0);
  assert.deepEqual(['ann', 'bob'].map(n => cat.of(n).score), [-2, 4]);
  assert.deepEqual(ann.errors, []);
});

test('someone without a selfie is left to the host', async () => {
  const ctx = await openRoom('ann', 'bob');
  const cat = await connect('cat');
  await join(cat, ctx.code);
  await start(ctx);
  ctx.host.fire(hitOn('cat'));
  await until(() => ctx.host.caught.length === 1);
  assert.deepEqual(ctx.host.caught[0].targetIds, [null]);
  assert.equal(ctx.host.of('cat').hasSelfie, false);
  assert.equal(ctx.room.hits[0].verdict, 'OPEN');
});

test('the shooter in a mirror does not count, but does for someone who plays alone', async () => {
  const two = await openRoom('ann', 'bob');
  await start(two);
  two.host.fire(hitOn('ann'));
  await until(() => two.host.caught.length === 1);
  assert.equal(two.room.hits[0].verdict, 'INVALID');
  assert.equal(two.host.of('ann').score, 0);
  assert.deepEqual(two.host.gotHit, []);

  const one = await openRoom('cat');
  await start(one);
  one.host.fire(hitOn('cat'));
  one.host.fire(hitOn('nobody'));
  await until(() => one.host.of('cat').score === 4);
  assert.equal(one.host.of('cat').gotHitCount, 0);
});

test('shots before the round are practice: they tell who it is, but do not count', async () => {
  const ctx = await openRoom('ann', 'bob');
  const { host, guests: [bob] } = ctx;
  host.fire(hitOn('bob'), hitOn('ann'));
  await until(() => host.caught.length === 1);
  assert.deepEqual(host.caught[0].targetIds, ['id-bob', 'id-ann']);
  await start(ctx);
  await phase(host, 'OVER');
  host.fire(hitOn('bob'));
  await settle(host);
  assert.equal(host.caught.length, 1);
  assert.equal(host.of('ann').score, 0);
  assert.deepEqual(bob.gotHit, []);
  assert.deepEqual(ctx.room.hits, []);
});

test('nothing but small JPEGs and descriptions of a face are taken', async () => {
  const ctx = await openRoom('ann', 'bob');
  await start(ctx, 3);
  const { host: { socket, ...host } } = ctx;
  for (const photo of [undefined, null, 'data:image/jpeg;base64,/9j/', {}, [255, 216, 255], Buffer.from('<svg onload=alert(1)>'), Buffer.alloc(0), jpeg(1, 30000)]) {
    socket.emit('hit', { shotId: 1, weapon: 'smg', faces: [{ photo, face: faceOf(2) }] });
    socket.emit('selfie', { photo, faces: [faceOf(3)] });
  }
  const faces = [hitOn('bob')];
  for (const payload of [
    undefined, {}, { shotId: 1, weapon: 'smg', faces: 'x' }, { shotId: 1, weapon: 'smg', faces: [null, 7] },
    { shotId: {}, weapon: 'smg', faces }, { shotId: 1, faces }, { shotId: 1, weapon: 'toString', faces }
  ]) {
    socket.emit('hit', payload);
    socket.emit('selfie', payload);
  }
  assert.deepEqual(ctx.room.hits, []);
  // A photo without a proper description is for the host to look at
  for (const face of [undefined, 'x', Buffer.alloc(5), Buffer.alloc(FACE_NUMBERS * 4), bytesOf(Array(FACE_NUMBERS).fill(NaN))]) {
    socket.emit('hit', { shotId: 2, weapon: 'smg', faces: [{ photo: jpeg(1), face }] });
  }
  await until(() => ctx.room.hits.length === 5);
  assert.ok(ctx.room.hits.every(h => h.verdict === 'OPEN'));
  assert.equal(ctx.room.players[0].selfie.photo[3], PEOPLE.ann);
  assert.deepEqual(host.errors, []);
});

test('no phone can send more hits than a weapon can make', async () => {
  const ctx = await openRoom('ann', 'bob');
  await start(ctx);
  for (let i = 0; i < 40; i++) ctx.host.fire(hitOn('bob'));
  await phase(ctx.host, 'OVER');
  assert.ok(ctx.room.hits.length >= 10 && ctx.room.hits.length <= 11, `${ctx.room.hits.length} hits`);
});

test('selfies are shown to everyone, also to those who come later, and go with their owner', async () => {
  const ctx = await openRoom('ann', 'bob');
  await until(() => ctx.all.every(c => Object.keys(c.selfies).length === 2));
  const cat = await connect('cat');
  await join(cat, ctx.code);
  await until(() => Object.keys(cat.selfies).length === 2);
  assert.equal(cat.selfies['id-bob'][3], PEOPLE.bob);
  ctx.guests[0].socket.emit('leave-room', ctx.guests[0].user);
  await until(() => cat.state.players.length === 2);
  assert.ok(ctx.room.players.every(p => p.name !== 'bob'));
});

test('coming back after the round shows the photos again; the next round starts without them', async () => {
  const ctx = await openRoom('ann', 'bob');
  await start(ctx);
  ctx.host.fire(hitOn('bob'));
  await phase(ctx.host, 'OVER');
  ctx.guests[0].socket.disconnect();
  const bob = await connect('bob');
  await join(bob, ctx.code);
  await until(() => Object.keys(bob.photos).length === 1 && Object.keys(bob.selfies).length === 2);
  assert.equal(bob.of('bob').hasSelfie, true); // No need for another one
  ctx.host.socket.emit('again');
  await phase(bob, 'LOBBY');
  assert.deepEqual(ctx.room.hits, []);
  assert.ok(bob.state.players.every(p => p.score === 0));
});

test('nobody has to judge the photos of someone who left', async () => {
  const ctx = await openRoom('ann', 'bob', 'cat');
  await start(ctx);
  const bob = ctx.guests[0];
  bob.fire(hitOn('nobody'));
  bob.fire(hitOn('cat'));
  await phase(ctx.host, 'OVER');
  bob.socket.emit('leave-room', bob.user);
  await until(() => ctx.host.state.players.length === 2);
  assert.deepEqual(ctx.host.state.hits.map(h => h.targetId), ['id-cat']);
  assert.equal(ctx.host.of('cat').score, -1);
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

test('a face belongs to the player it resembles, but only if that is clear', () => {
  const known = [1, 2].map(person => ({ person, faces: [parseFace(faceOf(9)), parseFace(faceOf(person))] }));
  known[1].faces.shift();
  const who = (...args) => recognize(parseFace(faceOf(...args)), known)?.person || null;
  assert.equal(who(1), 1);
  assert.equal(who(2), 2);
  assert.equal(who(9), 1); // Any of the selfie's descriptions will do
  assert.equal(who(3), null);
  assert.equal(who(1, 7, 0.4), 1);
  assert.equal(who(1, 7, 0.8), null); // Too little of a resemblance
  assert.equal(who(1, 2, 0.48), null); // Could be either
  assert.equal(recognize(parseFace(faceOf(1)), []), null);
});

test('only faces inside the scope count, the closest to its middle first', () => {
  const at = (x, y) => ({ x, y, size: 40 });
  const caught = (...faces) => facesInScope(faces, 390, 150).map(f => f.x);
  assert.deepEqual(caught(), []);
  assert.deepEqual(caught(at(20, 195)), []); // In view, but outside the ring
  assert.deepEqual(caught(at(60, 60)), []); // The ring is round
  assert.deepEqual(caught(at(90, 195), at(210, 195), at(300, 195), at(380, 195)), [210, 90, 300]);
});

test('a face is turned, scaled and moved to where the recognition expects it', () => {
  const points = [[38.29, 51.7], [73.53, 51.5], [56.02, 71.74], [56.14, 92.28]];
  const [sin, cos] = [Math.sin(0.4), Math.cos(0.4)];
  const seen = points.map(([x, y]) => [3 * (cos * x - sin * y) + 200, 3 * (sin * x + cos * y) - 40]);
  const [a, b, c, d, e, f] = alignment(seen);
  seen.forEach(([x, y], i) => {
    assert.ok(Math.abs(a * x + c * y + e - points[i][0]) < 1e-9);
    assert.ok(Math.abs(b * x + d * y + f - points[i][1]) < 1e-9);
  });
});

test('weapons fire as fast as they can, then reload', () => {
  const shotsIn = (id, ms) => {
    const gun = createGun(WEAPONS.find(w => w.id === id));
    let shots = 0;
    for (let now = 0; now < ms; now += 10) if (gun.shoot(now)) shots += 1;
    return shots;
  };
  assert.equal(shotsIn('smg', 1600), 6);
  assert.equal(shotsIn('smg', 3890), 6);
  assert.equal(shotsIn('smg', 3910), 7);
  assert.equal(shotsIn('shotgun', 4790), 2);
  assert.ok(shotsIn('pistol', 60000) > shotsIn('sniper', 60000));
  assert.ok(shotsIn('smg', 60000) > shotsIn('pistol', 60000));

  const gun = createGun(WEAPONS.find(w => w.id === 'smg'));
  assert.deepEqual(gun.status(0), { rounds: 6, reloadsIn: 0 });
  for (let i = 0; i < 6; i++) gun.shoot(i * 300);
  assert.deepEqual(gun.status(1500), { rounds: 0, reloadsIn: 2400 });
  assert.deepEqual(gun.status(3900), { rounds: 6, reloadsIn: 0 });
});

test('a weapon that was changed during the round has to be loaded first', () => {
  const gun = createGun(WEAPONS.find(w => w.id === 'shotgun'), 1000);
  assert.deepEqual(gun.status(1000), { rounds: 0, reloadsIn: 2400 });
  assert.equal(gun.shoot(3399), false);
  assert.equal(gun.shoot(3400), true);
});

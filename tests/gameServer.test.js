import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { io } from 'socket.io-client';
import gameServer from '../server/gameServer.js';
import musicPairs from '../server/music_pairs.json' with { type: 'json' };

const { createGameServer, resolveRoleCounts, shuffle } = gameServer;

const GRACE_MS = 300;
let game, url, clients;

beforeEach(async () => {
  game = createGameServer({ disconnectGraceMs: GRACE_MS, emptyRoomTtlMs: GRACE_MS, log: () => {} });
  await new Promise(resolve => game.server.listen(0, resolve));
  url = `http://localhost:${game.server.address().port}`;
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

// A player as the browser sees it: only what the server sent to this connection.
const connect = async (name, { secret = `secret-${name}` } = {}) => {
  const socket = io(url, { forceNew: true, reconnection: false });
  const client = { name, socket, state: null, errors: [], received: [], user: { userId: `id-${name}`, secret, name } };
  socket.on('room-state', state => { client.state = state; client.received.push(state); });
  socket.on('error', e => client.errors.push(e.code));
  clients.push(client);
  await new Promise(resolve => socket.on('connect', resolve));
  return client;
};

const join = (client, gameCode, gameType = 'word') =>
  client.socket.emit('join-room', { gameCode, userData: client.user, gameType });

const openRoom = async (names, settings = {}) => {
  const players = [];
  for (const name of names) players.push(await connect(name));
  const [host, ...guests] = players;
  host.socket.emit('create-room', { userData: host.user, settings, gameType: settings.gameType });
  const code = (await until(() => host.state)).gameCode;
  for (const guest of guests) {
    join(guest, code, settings.gameType);
    await until(() => guest.state);
  }
  await until(() => host.state.players.length === names.length);
  return { players, host, code, room: game.rooms.get(code) };
};

const start = async ({ players, host }) => {
  host.socket.emit('start-game', {});
  await until(() => players.every(p => p.state.gameState === 'IN_GAME'));
};

const byRole = ({ players, room }, role) => {
  const ids = room.game.roster.filter(p => p.role === role).map(p => p.userId);
  return players.filter(p => ids.includes(p.user.userId));
};
const vote = (voter, target) => voter.socket.emit('submit-vote', { targetUserId: target.user.userId });
const everyoneVotes = (voters, target) =>
  voters.forEach(v => vote(v, v === target ? voters.find(o => o !== target) : target));

const SIX = ['a', 'b', 'c', 'd', 'e', 'f'];
const oneSpy = { spyCount: 1, whiteboardCount: 0 };

test('a game can be played over several rounds to the end', async () => {
  const ctx = await openRoom(SIX, oneSpy);
  await start(ctx);
  const [spy] = byRole(ctx, 'SPY');
  const [firstOut] = byRole(ctx, 'REGULAR');

  everyoneVotes(ctx.players, firstOut);
  await until(() => ctx.players.every(p => p.state.game.roundResult));
  assert.equal(ctx.host.state.game.roundResult.eliminatedName, firstOut.name);

  ctx.host.socket.emit('next-round', {});
  await until(() => ctx.players.every(p => p.state.game.roundResult === null), 'guests stuck on the round result');

  everyoneVotes(ctx.players.filter(p => p !== firstOut), spy);
  await until(() => ctx.players.every(p => p.state.gameState === 'GAME_OVER'));
  assert.equal(ctx.host.state.game.result.winner, 'REGULARS');

  ctx.host.socket.emit('play-again', {});
  await until(() => ctx.players.every(p => p.state.gameState === 'WAITING' && p.state.game === null));
});

test('votes are tallied when the last missing voter leaves', async () => {
  const ctx = await openRoom(SIX, oneSpy);
  await start(ctx);
  const [target, leaver] = byRole(ctx, 'REGULAR');
  const rest = ctx.players.filter(p => p !== leaver);
  everyoneVotes(rest, target);
  await until(() => rest[0].state.game.voters.length === 5);
  leaver.socket.emit('leave-room', leaver.user);
  await until(() => rest.every(p => p.state.game.roundResult));
});

test('votes are tallied once an offline player runs out of time', async () => {
  const ctx = await openRoom(SIX, oneSpy);
  await start(ctx);
  const [target, dropped] = byRole(ctx, 'REGULAR');
  const rest = ctx.players.filter(p => p !== dropped);
  dropped.socket.disconnect();
  await until(() => rest[0].state.players.some(p => p.isDisconnected && p.timeoutAt));
  everyoneVotes(rest, target);
  await until(() => rest.every(p => p.state.game.roundResult));
});

test('voting for someone who then leaves gives the vote back', async () => {
  const ctx = await openRoom(SIX, oneSpy);
  await start(ctx);
  const [voter, leaver] = byRole(ctx, 'REGULAR');
  vote(voter, leaver);
  await until(() => voter.state.game.myVote);
  leaver.socket.emit('leave-room', leaver.user);
  await until(() => voter.state.game.myVote === null && voter.state.game.participants.length === 5);
});

test('the game ends when the only spy leaves, and still reveals them', async () => {
  const ctx = await openRoom(SIX, oneSpy);
  await start(ctx);
  const [spy] = byRole(ctx, 'SPY');
  const other = ctx.players.find(p => p !== spy);
  spy.socket.emit('leave-room', spy.user);
  await until(() => other.state.gameState === 'GAME_OVER');
  assert.equal(other.state.game.result.winner, 'REGULARS');
  const revealed = other.state.game.result.players.find(p => p.userId === spy.user.userId);
  assert.deepEqual([revealed.role, revealed.hasLeft], ['SPY', true]);
});

test('a player who reconnects mid-game gets the same card, their vote and their seat back', async () => {
  const ctx = await openRoom(SIX, oneSpy);
  await start(ctx);
  const [, voter, target] = ctx.players;
  vote(voter, target);
  const before = await until(() => voter.state.game.myVote && voter.state);
  voter.socket.disconnect();
  await until(() => ctx.host.state.players.some(p => p.isDisconnected));

  const again = await connect(voter.name);
  join(again, ctx.code);
  await until(() => again.state);
  assert.equal(again.state.gameState, 'IN_GAME');
  assert.deepEqual(again.state.game, before.game);
  await new Promise(resolve => setTimeout(resolve, GRACE_MS + 50));
  assert.equal(ctx.room.players.length, 6);
});

test('the host keeps the crown and the counts across a refresh', async () => {
  const ctx = await openRoom(SIX, oneSpy);
  ctx.host.socket.disconnect();
  const again = await connect('a');
  join(again, ctx.code);
  await until(() => again.state);
  assert.ok(again.state.players.find(p => p.userId === 'id-a').isHost);
  assert.deepEqual([again.state.settings.spyCount, again.state.settings.whiteboardCount], [1, 0]);
});

test('leaving and joining again on the same connection still deals a card', async () => {
  const ctx = await openRoom(['a', 'b', 'c', 'd'], oneSpy);
  const d = ctx.players[3];
  d.socket.emit('leave-room', d.user);
  await until(() => ctx.host.state.players.length === 3);
  join(d, ctx.code);
  await until(() => ctx.host.state.players.length === 4);
  await start(ctx);
  assert.equal(d.state.game.myCard.type, 'NORMAL');
  assert.ok(d.state.game.myCard.word);
});

test('hosting a new room cuts all ties with the old one', async () => {
  const ctx = await openRoom(['a', 'b', 'c', 'd'], oneSpy);
  const d = ctx.players[3];
  d.socket.emit('create-room', { userData: d.user, gameType: 'music' });
  await until(() => d.state.gameType === 'music');
  await until(() => ctx.host.state.players.length === 3);
  d.received.length = 0;
  ctx.host.socket.emit('start-game', {});
  await until(() => ctx.host.state.gameState === 'IN_GAME');
  assert.deepEqual(d.received, []);
});

test('no state sent during a round contains secrets or anyone else\'s card', async () => {
  const ctx = await openRoom(SIX, { spyCount: 1, whiteboardCount: 1 });
  await start(ctx);
  ctx.players[5].socket.disconnect();
  await until(() => ctx.host.state.players.some(p => p.isDisconnected));
  const words = new Set(ctx.room.game.roster.map(p => p.word).filter(Boolean));
  assert.equal(words.size, 2);
  for (const player of ctx.players) {
    const own = ctx.room.game.roster.find(p => p.userId === player.user.userId).word;
    for (const state of player.received) {
      const json = JSON.stringify(state);
      assert.doesNotMatch(json, /secret|"role"|SPY|REGULAR/);
      words.forEach(word => { if (word !== own) assert.ok(!json.includes(JSON.stringify(word))); });
    }
  }
});

test('nobody can vote for, remove or impersonate another player', async () => {
  const ctx = await openRoom(['a', 'b', 'c', 'd'], oneSpy);
  await start(ctx);
  const [a, b] = ctx.players;
  ['a', 'c', 'd'].forEach(n => b.socket.emit('submit-vote', { targetUserId: a.user.userId, myUserId: `id-${n}` }));
  b.socket.emit('leave-room', { userId: a.user.userId, secret: 'guess' });
  b.socket.emit('start-game', {});
  b.socket.emit('next-round', {});
  await until(() => b.state.game.voters.length);
  assert.deepEqual(b.state.game.voters, ['id-b']);
  assert.equal(ctx.room.players.length, 4);

  const thief = await connect('a', { secret: 'guess' });
  join(thief, ctx.code);
  await until(() => thief.errors.length);
  assert.equal(thief.state, null);
});

test('malformed messages do not bring the server down', async () => {
  const ctx = await openRoom(['a', 'b', 'c'], oneSpy);
  const x = await connect('x');
  const events = ['create-room', 'join-room', 'leave-room', 'sync-room', 'update-settings', 'start-game', 'submit-vote', 'next-round', 'play-again'];
  const payloads = [undefined, null, 'text', 7, [], {}, { userData: null }, { userData: { userId: {}, secret: [], name: 1 } }, { settings: 'x' }, { gameCode: '__proto__' }];
  for (const socket of [x.socket, ctx.host.socket]) {
    for (const event of events.filter(e => e !== 'start-game' || socket === x.socket)) {
      payloads.forEach(payload => socket.emit(event, payload));
    }
  }
  join(x, '__proto__');
  await until(() => x.errors.includes('ROOM_NOT_FOUND'));
  assert.ok(!x.errors.includes('UNKNOWN'), 'a handler threw');
  await start(ctx);
});

test('someone joining an abandoned room becomes its host', async () => {
  const ctx = await openRoom(['a']);
  ctx.host.socket.emit('leave-room', ctx.host.user);
  await until(() => ctx.room.players.length === 0);
  const x = await connect('x');
  join(x, ctx.code);
  await until(() => x.state);
  assert.ok(x.state.players[0].isHost);
  await new Promise(resolve => setTimeout(resolve, GRACE_MS + 50));
  assert.ok(game.rooms.has(ctx.code), 'an occupied room must not expire');
});

test('an abandoned room expires', async () => {
  const ctx = await openRoom(['a']);
  ctx.host.socket.disconnect();
  await until(() => !game.rooms.has(ctx.code));
});

test('joining mid-game means watching until the next one', async () => {
  const ctx = await openRoom(['a', 'b', 'c', 'd'], oneSpy);
  await start(ctx);
  const late = await connect('late');
  join(late, ctx.code);
  await until(() => late.state);
  assert.equal(late.state.gameState, 'IN_GAME');
  assert.equal(late.state.game.myCard, null);
  assert.ok(!late.state.game.participants.includes('id-late'));
});

test('offline players are not dealt in', async () => {
  const ctx = await openRoom(['a', 'b', 'c', 'd'], oneSpy);
  ctx.players[3].socket.disconnect();
  await until(() => ctx.host.state.players.some(p => p.isDisconnected));
  ctx.host.socket.emit('start-game', {});
  await until(() => ctx.host.state.gameState === 'IN_GAME');
  assert.deepEqual(ctx.host.state.game.participants, ['id-a', 'id-b', 'id-c']);
});

test('opening the room in a second tab hands the seat over', async () => {
  const ctx = await openRoom(['a', 'b', 'c'], oneSpy);
  const tab2 = await connect('b');
  join(tab2, ctx.code);
  await until(() => tab2.state && ctx.players[1].errors.includes('SESSION_REPLACED'));
  ctx.players[1].socket.disconnect();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(ctx.host.state.players.every(p => !p.isDisconnected));
});

test('rooms of one mode reject clients of the other', async () => {
  const ctx = await openRoom(['a'], { gameType: 'music' });
  const x = await connect('x');
  join(x, ctx.code, 'word');
  join(x, 'NOPE', 'word');
  await until(() => x.errors.length === 2);
  assert.deepEqual(x.errors, ['WRONG_GAME_MODE', 'ROOM_NOT_FOUND']);
});

for (const gameType of ['word', 'music']) {
  test(`surprise mode gives the ${gameType} spy nothing but the news`, async () => {
    const ctx = await openRoom(SIX, { gameType, spyCount: 1, whiteboardCount: 1, surpriseMode: true });
    await start(ctx);
    const cardOf = role => byRole(ctx, role)[0].state.game.myCard;
    assert.deepEqual(cardOf('SPY'), { type: 'BLIND_SPY', word: '', audioUrl: null });
    assert.deepEqual(cardOf('WHITEBOARD'), { type: 'BLANK', word: '', audioUrl: null });
    assert.equal(cardOf('REGULAR').type, 'NORMAL');
  });
}

test('music players get a real audio file', async () => {
  const ctx = await openRoom(['a', 'b', 'c'], { gameType: 'music' });
  await start(ctx);
  const urls = new Set(ctx.players.map(p => p.state.game.myCard.audioUrl));
  assert.equal(urls.size, 2);
  urls.forEach(u => assert.match(u, /^\/audio\/music-spy\/.+\.mp3$/));
});

test('the song list and the audio folder hold the same songs', () => {
  const onDisk = readdirSync(new URL('../public/audio/music-spy/', import.meta.url)).sort();
  assert.deepEqual(musicPairs.songs.map(s => s.file).sort(), onDisk);
  assert.equal(new Set(musicPairs.songs.map(s => s.title)).size, musicPairs.songs.length);
});

test('role counts follow the number of players until the host picks', async () => {
  const ctx = await openRoom(['a', 'b', 'c', 'd']);
  const shown = () => [ctx.host.state.settings.spyCount, ctx.host.state.settings.whiteboardCount];
  assert.deepEqual(shown(), [1, 0]);
  ctx.host.socket.emit('update-settings', { settings: { whiteboardCount: 1 } });
  await until(() => !ctx.host.state.settings.autoRoles);
  assert.deepEqual(shown(), [1, 1]);
  ctx.host.socket.emit('update-settings', { settings: { spyCount: 99, whiteboardCount: 99 } });
  await until(() => ctx.host.state.settings.whiteboardCount === 1);
  assert.deepEqual(shown(), [1, 1]);
  ctx.host.socket.emit('update-settings', { settings: { autoRoles: true } });
  await until(() => ctx.host.state.settings.autoRoles);
  assert.deepEqual(shown(), [1, 0]);
});

test('automatic counts never let the spies win on the first wrong vote with 4+ players', () => {
  for (let n = 4; n <= 20; n++) {
    const { spyCount } = resolveRoleCounts({ autoRoles: true }, n);
    assert.ok(n - 1 - spyCount > spyCount, `${n} players, ${spyCount} spies`);
  }
});

test('adult word banks are off unless chosen', async () => {
  const ctx = await openRoom(['a']);
  assert.ok(!ctx.host.state.settings.selectedCategories.includes('限制级'));
  ctx.host.socket.emit('update-settings', { settings: { wordbankLanguage: 'en' } });
  await until(() => ctx.host.state.settings.wordbankLanguage === 'en');
  assert.ok(!ctx.host.state.settings.selectedCategories.includes('Adults Only'));
  ctx.host.socket.emit('update-settings', { settings: { selectedCategories: ['Adults Only', 'bogus'] } });
  await until(() => ctx.host.state.settings.selectedCategories.length === 1);
  assert.deepEqual(ctx.host.state.settings.selectedCategories, ['Adults Only']);
});

test('shuffle is uniform', () => {
  const runs = 60000, counts = Array(5).fill(0);
  for (let i = 0; i < runs; i++) counts[shuffle(['SPY', 0, 0, 0, 0]).indexOf('SPY')]++;
  counts.forEach(c => assert.ok(Math.abs(c / runs - 0.2) < 0.01, `spy position spread: ${counts}`));
});

test('missing assets are a 404 instead of the app page', async () => {
  assert.equal((await fetch(`${url}/audio/music-spy/nope.wav`)).status, 404);
});

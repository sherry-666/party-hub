import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import gameServer from '../server/gameServer.js';
import actGame from '../server/actGame.js';

const GRACE_MS = 300;
let game, clients;

afterEach(async () => {
  if (!game) return;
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

const connect = async (name) => {
  const socket = io(`http://localhost:${game.server.address().port}`, { forceNew: true, reconnection: false });
  const user = { userId: `id-${name}`, secret: `secret-${name}`, name };
  const client = { id: user.userId, user, socket, state: null, received: [] };
  socket.on('room-state', state => { client.state = state; client.received.push(state); });
  clients.push(client);
  await new Promise(resolve => socket.on('connect', resolve));
  return client;
};

const play = async (names, { twist = null, actMs = 20000, graceMs = GRACE_MS, settings = {} } = {}) => {
  game = gameServer.createGameServer({
    disconnectGraceMs: graceMs, emptyRoomTtlMs: GRACE_MS, log: () => {}, actMs, pickTwist: () => twist
  });
  await new Promise(resolve => game.server.listen(0, resolve));
  clients = [];
  const players = await Promise.all(names.map(connect));
  const [host, ...guests] = players;
  host.socket.emit('create-room', { userData: host.user, settings: { surpriseMode: twist !== null, ...settings }, gameType: 'act' });
  const code = (await until(() => host.state)).gameCode;
  guests.forEach(guest => guest.socket.emit('join-room', { gameCode: code, userData: guest.user, gameType: 'act' }));
  await until(() => host.state.players.length === names.length);
  host.socket.emit('start-game', {});
  await until(() => players.every(p => p.state?.gameState === 'IN_GAME'));
  return { players, host, code, room: game.rooms.get(code) };
};

const performerOf = ({ room, players }) => players.find(p => p.id === room.game.turns.currentId);
const everyoneActs = async (ctx) => {
  const acted = [];
  while (ctx.room.game.phase === 'TURNS') {
    const performer = performerOf(ctx);
    acted.push(performer);
    performer.socket.emit('end-turn', {});
    await until(() => performerOf(ctx) !== performer);
  }
  await until(() => ctx.players.every(p => p.state.game.phase === 'VOTING'));
  return acted;
};
const everyoneVotes = (voters, target) => voters.forEach(v => {
  v.socket.emit('submit-vote', { targetUserId: (v === target ? voters.find(o => o !== target) : target).id });
});
const byRole = ({ room, players }, role) => players.filter(p => room.game.roster.find(r => r.userId === p.id).role === role);
const sceneOf = (text) => actGame.SCENES.findIndex(scene => Object.values(scene).some(({ text: t, details }) => details.some(d => t.replace('{}', d) === text)));

const SIX = ['a', 'b', 'c', 'd', 'e', 'f'];

test('the scenes fit the game', () => {
  assert.ok(actGame.SCENES.length >= 30);
  const texts = [];
  actGame.SCENES.forEach(({ zh, en }) => {
    assert.equal(zh.details.length, en.details.length);
    [zh, en].forEach(({ text, details }) => {
      assert.equal(text.split('{}').length, 2, text);
      assert.ok(details.length >= 10, text);
      texts.push(...details.map(d => text.replace('{}', d)));
    });
  });
  assert.equal(new Set(texts).size, texts.length, 'every scene reads differently');
});

test('the spy gets the same scene with another detail, the whiteboard gets nothing', async () => {
  const ctx = await play(SIX); // Six players: one spy, one whiteboard
  const cardOf = (p) => p.state.game.myCard;
  const [spy] = byRole(ctx, 'SPY');
  const [blank] = byRole(ctx, 'WHITEBOARD');
  const regular = byRole(ctx, 'REGULAR').map(p => cardOf(p).word);
  assert.equal(regular.length, 4);
  assert.equal(new Set(regular).size, 1);
  assert.notEqual(cardOf(spy).word, regular[0]);
  assert.equal(cardOf(spy).type, 'NORMAL', 'spies are not told that they are the spy');
  assert.ok(sceneOf(regular[0]) >= 0);
  assert.equal(sceneOf(cardOf(spy).word), sceneOf(regular[0]));
  assert.deepEqual([cardOf(blank).type, cardOf(blank).word], ['BLANK', '']);
});

test('everyone acts, then votes, then acts again, until the spy is found', async () => {
  const ctx = await play(SIX, { settings: { spyCount: 1, whiteboardCount: 0 } });
  const [spy] = byRole(ctx, 'SPY');
  const [out] = byRole(ctx, 'REGULAR');
  assert.ok(ctx.host.state.game.turns.remainingMs > 0);
  assert.equal(new Set(await everyoneActs(ctx)).size, 6);

  everyoneVotes(ctx.players, out);
  await until(() => ctx.players.every(p => p.state.game.roundResult));
  ctx.host.socket.emit('next-round', {});
  await until(() => ctx.host.state.game.phase === 'TURNS');
  const second = await everyoneActs(ctx);
  assert.equal(second.length, 5);
  assert.ok(!second.includes(out));

  everyoneVotes(ctx.players.filter(p => p !== out), spy);
  await until(() => ctx.players.every(p => p.state.gameState === 'GAME_OVER'));
  assert.equal(ctx.host.state.game.result.winner, 'REGULARS');
});

test('surprise: a detail each, or nothing for anyone', async () => {
  const different = await play(SIX, { twist: 'ALL_DIFFERENT' });
  const words = different.players.map(p => p.state.game.myCard.word);
  assert.equal(new Set(words).size, 6);
  assert.equal(new Set(words.map(sceneOf)).size, 1, 'all of the same scene');
  await everyoneActs(different);
  everyoneVotes(different.players, different.players[1]);
  await until(() => different.host.state.gameState === 'GAME_OVER');
  assert.equal(different.host.state.game.result.winner, 'NOBODY');
  assert.equal(different.host.state.game.result.twist, 'ALL_DIFFERENT');
  clients.forEach(c => c.socket.disconnect());
  await new Promise(resolve => game.io.close(resolve));

  const blank = await play(['a', 'b', 'c'], { twist: 'ALL_BLANK' });
  assert.ok(blank.players.every(p => p.state.game.myCard.type === 'BLANK'));
  await everyoneActs(blank);
  everyoneVotes(blank.players, blank.players[1]);
  await until(() => blank.host.state.gameState === 'GAME_OVER');
  assert.equal(blank.host.state.game.result.twist, 'ALL_BLANK');
});

test('in normal games surprise mode does not tell the spy either', () => {
  const settings = { surpriseMode: true, wordbankLanguage: 'zh' };
  const { hands } = actGame.dealAct(settings, new Set(), ['SPY', 'REGULAR', 'REGULAR'], () => null);
  assert.ok(hands.every(h => h.cardType === 'NORMAL' && h.word));
});

test('a room goes through all scenes before one comes back', () => {
  const settings = { surpriseMode: false, wordbankLanguage: 'en' };
  const used = new Set();
  const deal = () => sceneOf(actGame.dealAct(settings, used, ['SPY', 'REGULAR', 'REGULAR']).hands[1].word);
  const seen = actGame.SCENES.map(deal);
  assert.equal(new Set(seen).size, actGame.SCENES.length);
  assert.ok(deal() >= 0);
});

test('nothing sent during a round gives away a role, a twist or another scene', async () => {
  const ctx = await play(SIX, { twist: 'ALL_DIFFERENT' });
  await everyoneActs(ctx);
  ctx.players.forEach(p => {
    const sent = JSON.stringify(p.received);
    assert.ok(!/"(twist|role|secret)"|WHITEBOARD|REGULAR|ALL_/.test(sent), 'a role or a twist leaked');
    ctx.players.filter(o => o !== p).forEach(o => assert.ok(!sent.includes(o.state.game.myCard.word), 'a scene leaked'));
  });
});

test('time runs out by itself, and only the performer can end a turn early', async () => {
  const ctx = await play(['a', 'b', 'c'], { actMs: 250 });
  const performer = performerOf(ctx);
  ctx.players.filter(p => p !== performer).forEach(p => p.socket.emit('end-turn', {}));
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(performerOf(ctx), performer);
  await until(() => ctx.players.every(p => p.state.game.phase === 'VOTING'));
  assert.equal(ctx.room.game.turns.attempt, 3);
  ctx.players.forEach(p => p.socket.emit('end-turn', {})); // Too late, changes nothing
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(ctx.room.game.phase, 'VOTING');
});

test('the host can move on when the performer is offline, nobody else can', async () => {
  const ctx = await play(['a', 'b', 'c', 'd'], { graceMs: 5000 });
  while (performerOf(ctx) === ctx.host) {
    ctx.host.socket.emit('end-turn', {});
    await until(() => performerOf(ctx) !== ctx.host);
  }
  const performer = performerOf(ctx);
  const guest = ctx.players.find(p => p !== performer && p !== ctx.host);
  performer.socket.disconnect();
  await until(() => ctx.host.state.players.some(p => p.isDisconnected));
  guest.socket.emit('end-turn', {});
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(performerOf(ctx), performer);
  ctx.host.socket.emit('end-turn', {});
  await until(() => performerOf(ctx) !== performer);
});

test('the performer leaving for good passes the turn on', async () => {
  const ctx = await play(SIX, { settings: { spyCount: 2, whiteboardCount: 0 } });
  const performer = performerOf(ctx);
  performer.socket.emit('leave-room', performer.user);
  await until(() => performerOf(ctx) && performerOf(ctx) !== performer);
  assert.equal((await everyoneActs({ ...ctx, players: ctx.players.filter(p => p !== performer) })).length, 5);
});

test('"end turn" means nothing in the other editions', async () => {
  const ctx = await play(['a', 'b', 'c']);
  const other = await connect('x');
  other.socket.emit('create-room', { userData: other.user, gameType: 'sketch' });
  await until(() => other.state);
  other.socket.emit('end-turn', {});
  other.socket.emit('ink', { type: 'start', p: [1, 1] });
  other.socket.emit('end-stroke', {});
  performerOf(ctx).socket.emit('ink', { type: 'start', p: [1, 1] });
  performerOf(ctx).socket.emit('end-stroke', {});
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(ctx.room.game.turns.attempt, 1);
  assert.equal(other.state.gameState, 'WAITING');
});

const { attachGameRooms, startTimer, stopTimer, remainingMs } = require('./gameRooms');
const { parseFace, recognize } = require('./likeness');

// Shootout: everyone aims at the others through the scope on their phone. If there is a
// face in it when they fire, the phone sends a photo and a description of that face. The
// server compares it with the selfies from the start to tell who was hit. After the round
// everyone sees all photos, and the host says who is on those that nobody was recognized
// on. Selfies, descriptions and photos are kept in memory only.
const MAX_PLAYERS = 12;
const MINUTE_OPTIONS = [1, 2, 3];
const HIT_POINTS = { pistol: 2, smg: 2, shotgun: 2, sniper: 3 }; // See src/shootout/weapons.json
const GOT_HIT_POINTS = -1;
const MAX_PHOTO_BYTES = 25000;
const MAX_SELFIE_FACES = 5;
const MAX_FACES_PER_SHOT = 5; // With a photo and a description each, see below
// More than any weapon can do, see src/shootout/weapons.json
const HITS_PER_SECOND = 3;
const HIT_BURST = 10;
const MAX_HITS = 300; // Per player and round
// socket.io drops the connection when a message carries more pieces of binary data
const PHOTOS_PER_MESSAGE = 10;

const isJpeg = (value) => (
  Buffer.isBuffer(value) && value.length <= MAX_PHOTO_BYTES && value[0] === 0xff && value[1] === 0xd8 && value[2] === 0xff
);

const attachShootoutGame = (namespace, {
  minuteMs = 60000,
  headStartMs = 6000, // To run apart
  disconnectGraceMs = 120000,
  log = console.log
} = {}) => {
  // phase: LOBBY -> HEAD_START -> PLAYING -> OVER -> LOBBY
  // hits:  { id, shooterId, targetId, points, verdict, photo }. The verdict is VALID, INVALID, or
  //        OPEN as long as nobody knows who it is. targetId is null unless it is VALID,
  //        and also for someone who plays alone, where every face counts.
  const createRoom = () => ({
    phase: 'LOBBY',
    hits: [],
    lastHitId: 0,
    endsAt: null,
    timer: null
  });

  const createPlayer = () => ({
    isReady: false, // Camera on and face detection loaded
    selfie: null, // { photo, faces }
    hitTokens: HIT_BURST,
    hitAt: 0
  });

  const stateOf = (room) => ({
    remainingMs: remainingMs(room),
    hits: room.phase === 'OVER' ? room.hits.map(({ photo, ...hit }) => hit) : []
  });
  const playerStateOf = ({ userId, isReady, selfie }, { hits }) => {
    const myHits = hits.filter(h => h.shooterId === userId && h.verdict === 'VALID');
    const gotHitCount = hits.filter(h => h.targetId === userId).length;
    return {
      isReady,
      hasSelfie: selfie !== null,
      hitCount: myHits.length,
      gotHitCount,
      score: myHits.reduce((sum, h) => sum + h.points, 0) + gotHitCount * GOT_HIT_POINTS
    };
  };

  // The pictures go separately from the state, because they are large and never change.
  const sendPhotos = (room, socket) => {
    if (room.phase !== 'OVER') return;
    for (let i = 0; i < room.hits.length; i += PHOTOS_PER_MESSAGE) {
      socket.emit('photos', room.hits.slice(i, i + PHOTOS_PER_MESSAGE).map(({ id, photo }) => ({ id, photo })));
    }
  };
  const sendPictures = (room, socket) => {
    room.players.forEach(({ userId, selfie }) => {
      if (selfie) socket.emit('selfie', { userId, photo: selfie.photo });
    });
    sendPhotos(room, socket);
  };

  const startRound = (room, minutes) => {
    room.phase = 'HEAD_START';
    startTimer(room, headStartMs, () => {
      room.phase = 'PLAYING';
      startTimer(room, minutes * minuteMs, endRound);
      syncRoom(room);
    });
    syncRoom(room);
  };

  const endRound = (room) => {
    stopTimer(room);
    room.phase = 'OVER';
    syncRoom(room);
    room.players.forEach(p => { if (p.socket) sendPhotos(room, p.socket); });
    const open = room.hits.filter(h => h.verdict === 'OPEN').length;
    log(`[SHOOTOUT] Room ${room.code}: round over, ${room.hits.length} hits, ${open} of them not recognized`);
  };

  const takeHitToken = (player) => {
    const now = Date.now();
    player.hitTokens = Math.min(HIT_BURST, player.hitTokens + (now - player.hitAt) / 1000 * HITS_PER_SECOND);
    player.hitAt = now;
    if (player.hitTokens < 1) return false;
    player.hitTokens -= 1;
    return true;
  };

  const whoIs = (room, face) => {
    const parsed = parseFace(face);
    const known = room.players.filter(p => p.selfie).map(player => ({ player, faces: player.selfie.faces }));
    return (parsed && recognize(parsed, known)?.player) || null;
  };

  const addHit = (room, shooter, target, points, photo) => {
    let verdict = 'VALID';
    if (room.players.length > 1) {
      if (!target) verdict = 'OPEN';
      if (target === shooter) verdict = 'INVALID'; // In a mirror
    }
    const isSomeoneElse = target !== null && target !== shooter;
    room.lastHitId += 1;
    room.hits.push({
      id: room.lastHitId, shooterId: shooter.userId, targetId: isSomeoneElse ? target.userId : null, points, verdict, photo
    });
    if (isSomeoneElse) target.socket?.emit('got-hit', { by: shooter.name });
  };

  const listen = ({ onSeated, onHost }) => {
    onSeated('ready', ({ room, player }, { isReady }) => {
      player.isReady = isReady === true;
      syncRoom(room);
    });

    onSeated('selfie', ({ room, player }, { photo, faces }) => {
      if (!isJpeg(photo) || !Array.isArray(faces)) return;
      const parsed = faces.slice(0, MAX_SELFIE_FACES).map(parseFace).filter(Boolean);
      if (parsed.length === 0) return;
      player.selfie = { photo, faces: parsed };
      sendTo(room, 'selfie', { userId: player.userId, photo });
      syncRoom(room);
    });

    onHost('start', 'LOBBY', (room, { minutes }) => {
      if (!MINUTE_OPTIONS.includes(minutes) || !room.players.some(p => p.socket && p.isReady)) return;
      log(`[SHOOTOUT] Room ${room.code}: ${minutes} min with ${room.players.length} players`);
      startRound(room, minutes);
    });

    // One shot; some weapons catch several faces at once. Answers with who was hit, also
    // before the round, where it is only practice.
    onSeated('hit', ({ room, player }, { shotId, weapon, faces }) => {
      if (room.phase === 'OVER' || !Object.hasOwn(HIT_POINTS, weapon) || !Number.isSafeInteger(shotId) || !Array.isArray(faces)) return;
      const isPlaying = room.phase === 'PLAYING';
      const count = room.hits.filter(h => h.shooterId === player.userId).length;
      const targets = faces
        .slice(0, Math.min(MAX_FACES_PER_SHOT, MAX_HITS - count))
        .filter(hit => isJpeg(hit?.photo) && takeHitToken(player))
        .map(({ photo, face }) => {
          const target = whoIs(room, face);
          if (isPlaying) addHit(room, player, target, HIT_POINTS[weapon], photo);
          return target;
        });
      if (targets.length === 0) return;
      player.socket.emit('caught', { shotId, targetIds: targets.map(target => target?.userId || null) });
      if (isPlaying) syncRoom(room);
    });

    // targetId: a player, or null if the photo does not count. Also corrects mistakes.
    onHost('assign', 'OVER', (room, { hitId, targetId }) => {
      const hit = room.hits.find(h => h.id === hitId);
      if (!hit) return;
      const isPlayer = targetId !== hit.shooterId && room.players.some(p => p.userId === targetId);
      if (!isPlayer && targetId !== null) return;
      hit.targetId = targetId;
      hit.verdict = isPlayer ? 'VALID' : 'INVALID';
      syncRoom(room);
    });

    onHost('again', 'OVER', (room) => {
      room.phase = 'LOBBY';
      room.hits = [];
      syncRoom(room);
    });
  };

  // Nobody has to say who is on the photos of someone who is gone.
  const dropOpenHits = (room) => {
    room.hits = room.hits.filter(h => h.verdict !== 'OPEN' || room.players.some(p => p.userId === h.shooterId));
  };

  const { rooms, syncRoom, sendTo } = attachGameRooms(namespace, {
    tag: 'SHOOTOUT',
    maxPlayers: MAX_PLAYERS,
    disconnectGraceMs,
    log,
    createRoom,
    createPlayer,
    stateOf,
    playerStateOf,
    onSeated: sendPictures,
    onAbsence: dropOpenHits,
    onEmpty: stopTimer,
    listen
  });

  return rooms;
};

module.exports = { attachShootoutGame };

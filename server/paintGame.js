const { isObject, clamp } = require('./common');
const { attachGameRooms } = require('./gameRooms');

// Wall painting. Every position is in metres on the shared wall: the origin is the
// spot all phones were pressed against, x goes right (facing the wall), y goes up.
const TEAM_COUNT = 2;
const MAX_PLAYERS = 12;
const CELL_SIZE = 0.05;
const MIN_WALL_SIDE = 0.8;
const MAX_WALL_WIDTH = 8;
const MAX_WALL_HEIGHT = 4;
const MAX_WALL_REACH = 10; // How far from the origin the painted area may lie
const SPLAT_RADIUS = 0.13;
const SPLAT_RADIUS_SPREAD = 0.03;
const SPRAYS_PER_SECOND = 12;
const SPRAY_BURST = 5; // Phones on a slow network deliver a few at once

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const round = (value) => Math.round(value * 1000) / 1000;

// Host input -> { left, right, bottom, top }, or null when it makes no sense.
const parseWall = (wall) => {
  if (!isObject(wall)) return null;
  const { left, right, bottom, top } = wall;
  if (![left, right, bottom, top].every(v => isNumber(v) && Math.abs(v) <= MAX_WALL_REACH)) return null;
  const width = right - left;
  const height = top - bottom;
  if (width < MIN_WALL_SIDE || height < MIN_WALL_SIDE) return null;
  if (width > MAX_WALL_WIDTH || height > MAX_WALL_HEIGHT) return null;
  return { left: round(left), right: round(right), bottom: round(bottom), top: round(top) };
};

const createGrid = (wall) => {
  const cols = Math.ceil((wall.right - wall.left) / CELL_SIZE);
  const rows = Math.ceil((wall.top - wall.bottom) / CELL_SIZE);
  return { cols, rows, cells: new Int8Array(cols * rows).fill(-1), counts: Array(TEAM_COUNT).fill(0) };
};

// Paints over whatever was there: every cell whose centre is inside the splat.
const paintGrid = (grid, wall, [x, y, radius, team]) => {
  const cx = (x - wall.left) / CELL_SIZE - 0.5;
  const cy = (y - wall.bottom) / CELL_SIZE - 0.5;
  const reach = radius / CELL_SIZE;
  for (let row = Math.max(0, Math.ceil(cy - reach)); row <= Math.min(grid.rows - 1, Math.floor(cy + reach)); row++) {
    for (let col = Math.max(0, Math.ceil(cx - reach)); col <= Math.min(grid.cols - 1, Math.floor(cx + reach)); col++) {
      if ((col - cx) ** 2 + (row - cy) ** 2 > reach ** 2) continue;
      const index = row * grid.cols + col;
      const before = grid.cells[index];
      if (before === team) continue;
      if (before >= 0) grid.counts[before]--;
      grid.cells[index] = team;
      grid.counts[team]++;
    }
  }
};

// Share of the wall per team, 0..1.
const scoresOf = (room) => (room.grid
  ? room.grid.counts.map(count => count / room.grid.cells.length)
  : Array(TEAM_COUNT).fill(0));

// What a phone measured after the round, shown to everyone in the room.
const parseReport = (payload) => {
  const report = {};
  const { drift, aim } = payload;
  if (isObject(drift) && isNumber(drift.cm) && isNumber(drift.deg)) {
    report.drift = { cm: clamp(drift.cm, 0, 9999), deg: clamp(drift.deg, 0, 180) };
  }
  if (isObject(aim) && isNumber(aim.x) && isNumber(aim.y)) {
    report.aim = { x: clamp(aim.x, -100, 100), y: clamp(aim.y, -100, 100) };
  }
  return report;
};

const attachPaintGame = (namespace, {
  roundMs = 90000,
  tickMs = 100,
  disconnectGraceMs = 120000,
  log = console.log
} = {}) => {
  //   phase:       SETUP -> PLAYING -> REVIEW -> SETUP
  //   touchHeight: height of the shared spot above the floor as the first phone
  //                measured it; the others scale their own measurements to match
  //   splats:      [x, y, radius, team] in the order they landed. Replaying the
  //                list gives every phone the same picture.
  const createRoom = () => ({
    phase: 'SETUP',
    touchHeight: null,
    wall: null,
    grid: null,
    splats: [],
    sent: 0,
    endsAt: null,
    roundTimer: null,
    tickTimer: null
  });

  const createPlayer = (room) => {
    const sizes = Array.from({ length: TEAM_COUNT }, (_, team) => room.players.filter(p => p.team === team).length);
    return {
      team: sizes.indexOf(Math.min(...sizes)),
      touchHeight: null, // null until it was pressed against the shared spot
      report: null,
      sprayTokens: SPRAY_BURST,
      sprayedAt: 0
    };
  };

  const stateOf = (room) => ({
    touchHeight: room.touchHeight,
    wall: room.wall,
    scores: scoresOf(room),
    remainingMs: room.phase === 'PLAYING' ? Math.max(0, room.endsAt - Date.now()) : null
  });

  const playerStateOf = (player, room) => ({
    team: player.team,
    isAligned: player.touchHeight !== null,
    // How this phone's idea of a metre compares to the reference phone's
    scale: player.touchHeight !== null ? player.touchHeight / room.touchHeight : null,
    report: player.report
  });

  // `from` tells a phone where in the list these belong; 0 means "start over".
  const flushSplats = (room) => {
    if (room.sent === room.splats.length) return;
    sendTo(room, 'splats', { from: room.sent, splats: room.splats.slice(room.sent), scores: scoresOf(room) });
    room.sent = room.splats.length;
  };
  const sendAllSplats = (room, socket) => {
    socket.emit('splats', { from: 0, splats: room.splats.slice(0, room.sent), scores: scoresOf(room) });
  };

  const stopTimers = (room) => {
    clearTimeout(room.roundTimer);
    clearInterval(room.tickTimer);
  };

  const clearWall = (room) => {
    room.splats = [];
    room.sent = 0;
    room.grid = room.wall ? createGrid(room.wall) : null;
    sendTo(room, 'splats', { from: 0, splats: [], scores: scoresOf(room) });
  };

  const endRound = (room) => {
    stopTimers(room);
    flushSplats(room);
    room.phase = 'REVIEW';
    syncRoom(room);
    log(`[PAINT] Room ${room.code}: round over, ${scoresOf(room).map(s => `${Math.round(s * 100)}%`).join(' vs ')}`);
  };

  const listen = ({ onSeated, onHost, fail }) => {
    // `touchHeight` is null when the phone lost its place (page reloaded, camera
    // stopped) and has to be pressed against the wall again.
    onSeated('aligned', ({ room, player }, { touchHeight }) => {
      if (touchHeight !== null) {
        if (!isNumber(touchHeight) || touchHeight <= 0 || touchHeight > 5) return;
        // Until anything depends on it, pressing again replaces the reference.
        const isInUse = room.wall || room.players.some(p => p !== player && p.touchHeight !== null);
        if (room.touchHeight === null || !isInUse) room.touchHeight = touchHeight;
      }
      if (touchHeight !== null) logProgress(room, player, `touched the wall at ${touchHeight.toFixed(2)} m`);
      player.touchHeight = touchHeight;
      syncRoom(room);
    });

    onHost('set-wall', 'SETUP', (room, { wall }) => {
      const parsed = parseWall(wall);
      if (!parsed) return fail('BAD_WALL');
      room.wall = parsed;
      clearWall(room);
      syncRoom(room);
    });

    onHost('start', 'SETUP', (room) => {
      if (!room.wall || !room.players.some(p => p.socket && p.touchHeight !== null)) return;
      room.players.forEach(p => { p.report = null; });
      clearWall(room);
      room.phase = 'PLAYING';
      room.endsAt = Date.now() + roundMs;
      room.roundTimer = setTimeout(() => endRound(room), roundMs);
      room.tickTimer = setInterval(() => flushSplats(room), tickMs);
      syncRoom(room);
      log(`[PAINT] Room ${room.code}: round started with ${room.players.length} players`);
    });

    onSeated('spray', ({ room, player }, { x, y }) => {
      if (room.phase !== 'PLAYING' || player.touchHeight === null || !isNumber(x) || !isNumber(y)) return;
      const { left, right, bottom, top } = room.wall;
      if (x < left || x > right || y < bottom || y > top) return;

      const now = Date.now();
      player.sprayTokens = Math.min(SPRAY_BURST, player.sprayTokens + (now - player.sprayedAt) / 1000 * SPRAYS_PER_SECOND);
      player.sprayedAt = now;
      if (player.sprayTokens < 1) return;
      player.sprayTokens -= 1;

      const radius = SPLAT_RADIUS + (Math.random() * 2 - 1) * SPLAT_RADIUS_SPREAD;
      const splat = [round(x), round(y), round(radius), player.team];
      room.splats.push(splat);
      paintGrid(room.grid, room.wall, splat);
    });

    onSeated('report', ({ room, player }, payload) => {
      if (room.phase !== 'REVIEW') return;
      const report = parseReport(payload);
      logProgress(room, player, `measured ${JSON.stringify(report)}`);
      player.report = { ...player.report, ...report };
      syncRoom(room);
    });

    onHost('again', 'REVIEW', (room) => {
      room.phase = 'SETUP';
      clearWall(room);
      syncRoom(room);
    });
  };

  const { rooms, syncRoom, sendTo, logProgress } = attachGameRooms(namespace, {
    tag: 'PAINT',
    maxPlayers: MAX_PLAYERS,
    disconnectGraceMs,
    log,
    createRoom,
    createPlayer,
    stateOf,
    playerStateOf,
    onSeated: sendAllSplats,
    onEmpty: stopTimers,
    listen
  });
  return rooms;
};

module.exports = { attachPaintGame, parseWall, createGrid, paintGrid };

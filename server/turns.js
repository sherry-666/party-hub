const { shuffle } = require('./common');

// Taking turns, in the editions of "Who is the Spy" in which everyone performs one
// after the other before each vote. Rooms, votes and roles are up to gameServer.
//   syncRoom(room) - sends the new state to everyone
//   onTimeUp(room) - before the turn passes on because the time ran out
const createTurns = ({ syncRoom, onTimeUp }) => {
  // game.turns: { turnMs, order, lap, queue, currentId, attempt, endsAt, timer }
  //   queue:   who still has a turn before the next vote
  //   attempt: goes up whenever someone is asked to perform, so that a phone can tell
  //            whether what it has just sent was already counted
  const stop = (game) => clearTimeout(game?.turns?.timer);

  const next = (room) => {
    const { game } = room;
    const { turns } = game;
    stop(game);
    turns.currentId = turns.queue.shift() || null;
    if (!turns.currentId) {
      game.phase = 'VOTING';
      return;
    }
    turns.attempt++;
    turns.endsAt = Date.now() + turns.turnMs;
    turns.timer = setTimeout(() => {
      try {
        onTimeUp(room);
        next(room);
        syncRoom(room);
      } catch (err) { // Must never take down the process, which holds every room
        console.error('[ERROR] turn timer:', err);
      }
    }, turns.turnMs);
  };

  const startLap = (room) => {
    const { game } = room;
    game.phase = 'TURNS';
    game.turns.lap++;
    game.turns.queue = game.turns.order.filter(id => game.roster.find(p => p.userId === id).isAlive);
    next(room);
  };

  const start = (room, turnMs) => {
    room.game.turns = {
      turnMs,
      order: shuffle(room.game.roster.map(p => p.userId)),
      lap: 0,
      queue: [],
      currentId: null,
      attempt: 0,
      endsAt: 0,
      timer: null
    };
    startLap(room);
  };

  const isCurrent = ({ game }, userId) => game?.phase === 'TURNS' && game.turns.currentId === userId;

  // Someone left for good.
  const drop = (room, userId) => {
    const { turns } = room.game;
    turns.queue = turns.queue.filter(id => id !== userId);
    if (isCurrent(room, userId)) next(room);
  };

  const viewFor = ({ turns, phase }) => ({
    order: turns.order,
    lap: turns.lap,
    attempt: turns.attempt,
    waiting: turns.queue,
    currentId: turns.currentId,
    remainingMs: phase === 'TURNS' ? Math.max(0, turns.endsAt - Date.now()) : null
  });

  return { start, startLap, next, stop, isCurrent, drop, viewFor };
};

module.exports = { createTurns };

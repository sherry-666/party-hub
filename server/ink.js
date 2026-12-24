const { clamp } = require('./common');

// Drawings live on a square of PAPER x PAPER units, whatever the screen size.
const PAPER = 1000;
const MAX_BATCH = 600; // Numbers per message: x, y, x, y, ...

// Points from a phone, cleaned up, or null when they make no sense.
const parsePoints = (points) => {
  if (!Array.isArray(points) || points.length === 0 || points.length % 2 !== 0 || points.length > MAX_BATCH) return null;
  if (!points.every(Number.isFinite)) return null;
  return points.map(v => clamp(Math.round(v), 0, PAPER));
};

module.exports = { parsePoints };

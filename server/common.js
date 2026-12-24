// What every game's rooms share: checking payloads, shuffling and making room codes.
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excluded O, 0, I, 1 for clarity
const MAX_NAME_LENGTH = 20;
const MAX_ID_LENGTH = 100;

const isObject = (value) => value !== null && typeof value === 'object';
const isId = (value) => typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

// Fisher-Yates. `sort(() => 0.5 - Math.random())` is not uniform: it made the
// host (always first in the list) the spy far more often than anyone else.
const shuffle = (items) => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

const parseUser = (userData) => {
  if (!isObject(userData) || !isId(userData.userId) || !isId(userData.secret) || typeof userData.name !== 'string') return null;
  const name = userData.name.trim().slice(0, MAX_NAME_LENGTH);
  return name ? { userId: userData.userId, secret: userData.secret, name } : null;
};

const generateRoomCode = (rooms) => {
  let code;
  do {
    code = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
};

module.exports = { isObject, isId, clamp, shuffle, parseUser, generateRoomCode };

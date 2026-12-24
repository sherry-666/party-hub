// Who is on a photo? The phones describe a face as FACE_NUMBERS numbers (see
// src/shootout/faces.js), sent as float32 bytes. The descriptions of one person point in
// about the same direction.
const FACE_NUMBERS = 192;

// Measured with the photos of 329 people from Labeled Faces in the Wild, three of each as
// selfies, the others shrunk and blurred like a face across the room (37 to 55 pixels
// wide), in groups of 3 to 12: of the faces the phone found, 95 to 99% were recognized and
// less than 0.1% taken for somebody else. Of people without a selfie, 1 to 5% were taken
// for a player.
const MIN_LIKENESS = 0.42;
const MIN_LEAD = 0.1; // Over the next best player

// null if it is not a description
const parseFace = (bytes) => {
  if (!Buffer.isBuffer(bytes) || bytes.length !== FACE_NUMBERS * 4) return null;
  const numbers = Array.from({ length: FACE_NUMBERS }, (_, i) => bytes.readFloatLE(i * 4));
  const length = Math.hypot(...numbers);
  return Number.isFinite(length) && length > 0 ? numbers.map(n => n / length) : null;
};

const likeness = (face, other) => face.reduce((sum, n, i) => sum + n * other[i], 0);

// candidates: [{ faces: [face, ...], ... }]. The one that `face` belongs to, or null if
// that is not clear enough.
const recognize = (face, candidates) => {
  const [best, next] = candidates
    .map(candidate => ({ candidate, score: Math.max(...candidate.faces.map(f => likeness(face, f))) }))
    .sort((a, b) => b.score - a.score);
  if (!best || best.score < MIN_LIKENESS || (next && best.score - next.score < MIN_LEAD)) return null;
  return best.candidate;
};

module.exports = { FACE_NUMBERS, parseFace, recognize };

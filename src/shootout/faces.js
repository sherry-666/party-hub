const PHOTO_PIXELS = 200;
const PHOTO_MARGIN = 2; // Photo width in face widths
const PHOTO_LIFT = 0.15; // The detector's box ends at the forehead; this makes room for the hair

const CLOSE_UP = 2.5; // Width in face widths
const CLOSE_UP_PIXELS = 256;

// Where the embedder expects the eyes, the nose and the mouth of a face
const FACE_PIXELS = 112;
const FACE_POINTS = [[38.29, 51.7], [73.53, 51.5], [56.02, 71.74], [56.14, 92.28]];

const newContext = (pixels, options) => {
  const canvas = document.createElement('canvas');
  canvas.width = pixels;
  canvas.height = pixels;
  const context = canvas.getContext('2d', options);
  context.imageSmoothingQuality = 'high';
  return context;
};

// The faces on a square canvas as { x, y, size, points }, all in its pixels. `points` are
// the left and right eye as seen on the picture, the nose and the mouth.
export const findFaces = (detector, canvas) => detector.detect(canvas).detections.map(({ boundingBox: box, keypoints }) => {
  const [eye, otherEye, nose, mouth] = keypoints.map(({ x, y }) => [x * canvas.width, y * canvas.height]);
  return {
    x: box.originX + box.width / 2,
    y: box.originY + box.height / 2,
    size: Math.max(box.width, box.height),
    points: [...[eye, otherEye].sort((a, b) => a[0] - b[0]), nose, mouth]
  };
});

// The same face with its points found again in an enlarged part of the picture: in a small
// face they are too far off to recognize anyone. (Of the faces found that
// were 6% as wide as the picture, this way 96% instead of 68% were recognized.)
export const lookCloser = (detector, canvas, face) => {
  const width = face.size * CLOSE_UP;
  const [left, top] = [face.x - width / 2, face.y - width / 2];
  const context = newContext(CLOSE_UP_PIXELS, { willReadFrequently: true });
  context.drawImage(canvas, left, top, width, width, 0, 0, CLOSE_UP_PIXELS, CLOSE_UP_PIXELS);
  const middle = CLOSE_UP_PIXELS / 2;
  const [closer] = findFaces(detector, context.canvas)
    .sort((a, b) => Math.hypot(a.x - middle, a.y - middle) - Math.hypot(b.x - middle, b.y - middle));
  if (!closer) return face;
  const scale = width / CLOSE_UP_PIXELS;
  return { ...face, points: closer.points.map(([x, y]) => [left + x * scale, top + y * scale]) };
};

const middleOf = (points) => [0, 1].map(axis => points.reduce((sum, p) => sum + p[axis], 0) / points.length);

// Turns, scales and moves a picture so that `points` get as close as possible to
// `targets`: [a, b, c, d, e, f] for setTransform().
export const alignment = (points, targets = FACE_POINTS) => {
  const [mx, my] = middleOf(points);
  const [tx, ty] = middleOf(targets);
  let along = 0;
  let across = 0;
  let spread = 0;
  points.forEach(([px, py], i) => {
    const [x, y, u, v] = [px - mx, py - my, targets[i][0] - tx, targets[i][1] - ty];
    along += x * u + y * v;
    across += x * v - y * u;
    spread += x * x + y * y;
  });
  const a = along / spread;
  const b = across / spread;
  return [a, b, -b, a, tx - a * mx + b * my, ty - b * mx - a * my];
};

// A JPEG of the face with some surroundings
export const photoOf = (canvas, { x, y, size }) => {
  const context = newContext(PHOTO_PIXELS);
  const width = size * PHOTO_MARGIN;
  context.fillRect(0, 0, PHOTO_PIXELS, PHOTO_PIXELS); // JPEG has no transparency
  context.drawImage(canvas, x - width / 2, y - width / 2 - size * PHOTO_LIFT, width, width, 0, 0, PHOTO_PIXELS, PHOTO_PIXELS);
  return new Promise(resolve => { context.canvas.toBlob(resolve, 'image/jpeg', 0.75); });
};

// The face in numbers, for comparing: a Float32Array of length 1 (as a vector)
export const describeFace = (embedder, canvas, { points }) => {
  const context = newContext(FACE_PIXELS, { willReadFrequently: true });
  context.setTransform(...alignment(points));
  context.drawImage(canvas, 0, 0);
  return Float32Array.from(embedder.embed(context.canvas).embeddings[0].floatEmbedding);
};

export const likeness = (face, other) => face.reduce((sum, n, i) => sum + n * other[i], 0);

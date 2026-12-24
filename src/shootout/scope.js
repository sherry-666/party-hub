import { describeFace, findFaces, lookCloser, photoOf } from './faces.js'; // With .js, because the tests load this in Node

const VIEW_MARGIN = 1.3; // The detector sees more than the scope: a face at the edge needs its surroundings
const MIN_VIEW = 0.65; // Share of the screen's width, or a close face would not fit in
const MAX_VIEW_PIXELS = 640;
const LOOK_PAUSE_MS = 70; // Leaves the phone time for the picture and the buttons
const MEMORY_MS = 300; // Pressing the button shakes the phone, so a face seen just before still counts
const MIN_FACE_PIXELS = 20; // Below that, not even a person could tell who it is
const MAX_FACES = 5;

// The faces whose middle is within `radius` of the middle of the view, closest first
export const facesInScope = (faces, viewPixels, radius) => faces
  .map(face => ({ ...face, distance: Math.hypot(face.x - viewPixels / 2, face.y - viewPixels / 2) }))
  .filter(face => face.distance <= radius)
  .sort((a, b) => a.distance - b.distance);

// Watches the part of the video behind `ring` (the scope, in the middle of the video) and
// calls onAim(whether there is a face in it) after every look. fire() resolves to what was
// caught: [{ photo, face }] with a JPEG and a description of the face.
export const createScope = ({ video, ring, zoom, catchesAll, recognition: { detector, embedder }, onAim }) => {
  const newView = () => document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  let view = newView();
  let seen = { view: newView(), faces: [], at: -Infinity }; // The last look with a face in the scope
  let timer = null;

  const look = () => {
    const { videoWidth, videoHeight, clientWidth, clientHeight } = video;
    if (video.readyState < 2 || video.paused || !videoWidth || !clientWidth) return false;
    // The video fills its element (object-fit: cover)
    const scale = Math.max(clientWidth / videoWidth, clientHeight / videoHeight) * zoom;
    const width = Math.max(ring.clientWidth * VIEW_MARGIN, clientWidth * MIN_VIEW);
    const size = Math.min(width / scale, videoWidth, videoHeight);
    const pixels = Math.min(MAX_VIEW_PIXELS, Math.round(size));
    const { canvas } = view;
    if (canvas.width !== pixels) {
      canvas.width = pixels;
      canvas.height = pixels;
    }
    view.drawImage(video, (videoWidth - size) / 2, (videoHeight - size) / 2, size, size, 0, 0, pixels, pixels);
    const radius = ring.clientWidth / 2 / scale * pixels / size;
    const faces = facesInScope(findFaces(detector, canvas), pixels, radius).filter(face => face.size >= MIN_FACE_PIXELS);
    if (faces.length === 0) return false;
    const spare = seen.view;
    seen = { view, faces, at: performance.now() };
    view = spare;
    return true;
  };

  const keepLooking = () => {
    onAim(look());
    timer = setTimeout(keepLooking, LOOK_PAUSE_MS);
  };
  keepLooking();

  return {
    fire: () => {
      look();
      if (performance.now() - seen.at > MEMORY_MS) return Promise.resolve([]);
      const { canvas } = seen.view;
      return Promise.all(seen.faces.slice(0, catchesAll ? MAX_FACES : 1).map(async (face) => {
        const description = describeFace(embedder, canvas, lookCloser(detector, canvas, face));
        return { photo: await photoOf(canvas, face), face: description };
      }));
    },
    stop: () => clearTimeout(timer),
  };
};

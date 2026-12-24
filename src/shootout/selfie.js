import { describeFace, findFaces, likeness, photoOf } from './faces';

const VIEW_PIXELS = 960;
const MIN_FACE = 0.15; // Share of the longer side of the picture
const FACES = 5; // Descriptions to take, from slightly different sides
const INTERVAL_MS = 500;
const LOOK_PAUSE_MS = 100;
const NO_FACE_MS = 6000;
const TURNING_MS = 6000; // After the first one; fewer than FACES will do as well
const SAME_PERSON = 0.45;

const wait = (ms) => new Promise(resolve => { setTimeout(resolve, ms); });

// Takes a photo and then some descriptions while the player turns their head. Resolves to
// { photo, faces }, or to null if there is no face or `isCancelled()`.
export const takeSelfie = async ({ video, recognition: { detector, embedder }, onProgress, isCancelled }) => {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  context.canvas.width = VIEW_PIXELS;
  context.canvas.height = VIEW_PIXELS;
  const faces = [];
  let photo = null;
  let deadline = performance.now() + NO_FACE_MS;
  let nextAt = 0;

  while (faces.length < FACES && performance.now() < deadline) {
    if (isCancelled()) return null;
    const { videoWidth, videoHeight } = video;
    const scale = VIEW_PIXELS / Math.max(videoWidth, videoHeight);
    if (video.readyState >= 2 && videoWidth > 0 && performance.now() >= nextAt) {
      context.drawImage(video, 0, 0, videoWidth * scale, videoHeight * scale);
      const [face] = findFaces(detector, context.canvas).sort((a, b) => b.size - a.size);
      if (face?.size >= MIN_FACE * VIEW_PIXELS) {
        const description = describeFace(embedder, context.canvas, face);
        if (faces.length === 0) {
          photo = photoOf(context.canvas, face);
          deadline = performance.now() + TURNING_MS;
        }
        // Not somebody else who walked in
        if (faces.length === 0 || likeness(faces[0], description) >= SAME_PERSON) {
          faces.push(description);
          onProgress(faces.length / FACES);
          nextAt = performance.now() + INTERVAL_MS;
        }
      }
    }
    await wait(LOOK_PAUSE_MS);
  }
  return photo && { photo: await photo, faces };
};

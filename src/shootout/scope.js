export const RELOAD_MS = 1200; // As in server/shootoutGame.js

const VIEW_SIZE = 1.3; // What the detector sees, in scope widths: a face at the edge needs its surroundings
const MAX_VIEW_PIXELS = 640;
const LOOK_PAUSE_MS = 70; // Leaves the phone time for the picture and the buttons
const PHOTO_PIXELS = 200;
const PHOTO_MARGIN = 2; // Photo width in face widths
const PHOTO_LIFT = 0.15; // The detector's box ends at the forehead; this makes room for the hair
const MEMORY_MS = 300; // Pressing the button shakes the phone, so a face seen just before still counts

// The face closest to the middle, if its centre is inside the scope: { x, y, size } in
// pixels of the square view, or null.
export const faceInScope = (detections, viewPixels) => {
  const middle = viewPixels / 2;
  const [closest] = detections
    .map(({ boundingBox: box }) => {
      const x = box.originX + box.width / 2;
      const y = box.originY + box.height / 2;
      return { x, y, size: Math.max(box.width, box.height), distance: Math.hypot(x - middle, y - middle) };
    })
    .sort((a, b) => a.distance - b.distance);
  return closest && closest.distance <= middle / VIEW_SIZE ? closest : null;
};

// Watches the part of the video behind `ring` (the scope, in the middle of the video) and
// calls onAim(whether there is a face in it) after every look. fire() resolves to a photo
// of that face, or to null.
export const createScope = (video, ring, detector, onAim) => {
  const view = document.createElement('canvas');
  const viewContext = view.getContext('2d', { willReadFrequently: true });
  const photo = document.createElement('canvas');
  photo.width = PHOTO_PIXELS;
  photo.height = PHOTO_PIXELS;
  const photoContext = photo.getContext('2d');
  let seenAt = -Infinity; // When the face in `photo` was seen
  let timer = null;

  const look = () => {
    const { videoWidth, videoHeight, clientWidth, clientHeight } = video;
    if (video.readyState < 2 || video.paused || !videoWidth || !clientWidth) return false;
    // The video fills its element (object-fit: cover)
    const zoom = Math.max(clientWidth / videoWidth, clientHeight / videoHeight);
    const size = Math.min(ring.clientWidth * VIEW_SIZE / zoom, videoWidth, videoHeight);
    const pixels = Math.min(MAX_VIEW_PIXELS, Math.round(size));
    if (view.width !== pixels) {
      view.width = pixels;
      view.height = pixels;
    }
    viewContext.drawImage(video, (videoWidth - size) / 2, (videoHeight - size) / 2, size, size, 0, 0, pixels, pixels);
    const face = faceInScope(detector.detect(view).detections, pixels);
    if (!face) return false;
    const width = face.size * PHOTO_MARGIN;
    photoContext.fillRect(0, 0, PHOTO_PIXELS, PHOTO_PIXELS); // JPEG has no transparency
    photoContext.drawImage(
      view, face.x - width / 2, face.y - width / 2 - face.size * PHOTO_LIFT, width, width, 0, 0, PHOTO_PIXELS, PHOTO_PIXELS
    );
    seenAt = performance.now();
    return true;
  };

  const keepLooking = () => {
    onAim(look());
    timer = setTimeout(keepLooking, LOOK_PAUSE_MS);
  };
  keepLooking();

  return {
    fire: async () => {
      look();
      if (performance.now() - seenAt > MEMORY_MS) return null;
      return new Promise(resolve => { photo.toBlob(resolve, 'image/jpeg', 0.75); });
    },
    stop: () => clearTimeout(timer),
  };
};

import { Quaternion, Vector3 } from 'three';

// How phones agree on where the wall is.
//
// Every phone tracks itself in its own coordinate system. Pressing the screen flat
// against the same spot of the wall, camera facing the room, tells each of them
// where that spot is and which way the wall faces, which is all they need to
// translate their own coordinates into metres on the shared wall.

const UP = new Vector3(0, 1, 0);
const PHONE_THICKNESS = 0.008; // From the camera to the wall behind the screen

// Tuned by reasoning, not yet on real phones.
const HOLD_MS = 1000;
const MAX_SHIFT = 0.012; // Metres the phone may appear to move while held still
const MAX_TURN = 1.0 * Math.PI / 180;
const MAX_TILT = 15 * Math.PI / 180; // The wall is vertical, so the camera looks level
const MIN_TURN = 60 * Math.PI / 180;

export const cameraDirection = (quaternion) => new Vector3(0, 0, -1).applyQuaternion(quaternion);

// Recognises the moment the phone rests against the wall. Feed it every frame from
// the moment someone sets out; it returns the averaged pose once the phone was held
// level and still for a second. Reading the instructions looks just like that, but
// turning the screen from one's face to the wall also turns the camera around.
export const createTouchDetector = () => {
  let samples = [];
  const directions = [];
  const seen = { tiltDeg: null, heldMs: 0, hasTurned: false }; // How close it came, for the log
  return {
    seen,
    update: ({ time, position, quaternion }) => {
      const direction = cameraDirection(quaternion);
      const tilt = Math.asin(Math.max(-1, Math.min(1, direction.y)));
      seen.tiltDeg = Math.round(tilt * 180 / Math.PI);
      directions.push(direction);
      if (Math.abs(tilt) > MAX_TILT) {
        samples = [];
        return null;
      }
      const sample = { time, position: new Vector3().copy(position), quaternion: new Quaternion().copy(quaternion), direction };
      const matches = (s) => (
        s.position.distanceTo(sample.position) <= MAX_SHIFT && s.quaternion.angleTo(sample.quaternion) <= MAX_TURN
      );
      // Keep the unbroken run of samples, up to now, during which nothing moved.
      let start = samples.length;
      while (start > 0 && matches(samples[start - 1])) start--;
      samples = [...samples.slice(start), sample];
      seen.heldMs = Math.max(seen.heldMs, Math.round(time - samples[0].time));
      if (time - samples[0].time < HOLD_MS) return null;
      seen.hasTurned = directions.some(d => d.angleTo(direction) >= MIN_TURN);
      if (!seen.hasTurned) return null;

      const mean = (key) => samples.reduce((sum, s) => sum.add(s[key]), new Vector3()).divideScalar(samples.length);
      return { position: mean('position'), direction: mean('direction').normalize() };
    }
  };
};

// touch: what the detector returned.
export const createWallFrame = (touch) => {
  const normal = new Vector3(touch.direction.x, 0, touch.direction.z).normalize(); // Out of the wall, into the room
  const right = new Vector3().crossVectors(normal.clone().negate(), UP); // As seen by someone facing the wall
  const origin = touch.position.clone().addScaledVector(normal, -PHONE_THICKNESS);
  return { origin, normal, right, scale: 1 };
};

// Phones judge distances slightly differently, but the spot is equally high above
// the floor for everyone, so comparing heights tells by how much.
export const matchReference = (frame, referenceHeight) => ({ ...frame, scale: frame.origin.y / referenceHeight });

// Where the camera's centre meets the wall, in shared metres, and how far the
// phone is from the wall. null when it points away from the wall.
export const aimAtWall = (frame, position, quaternion) => {
  const direction = cameraDirection(quaternion);
  const towards = direction.dot(frame.normal);
  const offset = new Vector3().copy(position).sub(frame.origin);
  const distance = offset.dot(frame.normal);
  if (towards > -0.1 || distance <= 0) return null;
  const hit = offset.addScaledVector(direction, distance / -towards);
  return { x: hit.dot(frame.right) / frame.scale, y: hit.y / frame.scale, distance: distance / frame.scale };
};

// How far the same physical spot moved in the phone's own coordinates: pure
// tracking error, whatever the other phones do.
export const measureDrift = (before, after) => ({
  cm: before.origin.distanceTo(after.origin) / before.scale * 100,
  deg: before.normal.angleTo(after.normal) * 180 / Math.PI
});

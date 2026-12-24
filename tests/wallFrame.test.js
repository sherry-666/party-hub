import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { aimAtWall, createTouchDetector, createWallFrame, matchReference, measureDrift } from '../src/paint/wallFrame.js';

// The real room: the wall is the plane z = 0, people stand at z > 0, floor at y = 0.
const SPOT = new Vector3(0.4, 1.25, 0.008); // The camera while the phone lies against the wall
const FACING_ROOM = new Quaternion().setFromEuler(new Euler(0, Math.PI, 0));

const lookAt = (from, to) => new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(from, to, new Vector3(0, 1, 0)));

// A phone knows only its own coordinates: turned, shifted and scaled at random.
const createPhone = ({ yaw, x, z, scale }) => {
  const turn = new Quaternion().setFromEuler(new Euler(0, yaw, 0));
  return (position, quaternion) => ({
    position: position.clone().applyQuaternion(turn).multiplyScalar(scale).add(new Vector3(x, 0, z)),
    quaternion: turn.clone().multiply(quaternion)
  });
};

const FACING_WALL = new Quaternion();

const touchWith = (phone, position = SPOT, quaternion = FACING_ROOM) => {
  const detector = createTouchDetector();
  detector.update({ time: -100, ...phone(new Vector3(0.4, 1.4, 0.5), FACING_WALL) }); // On the way there
  for (let time = 0; time <= 1200; time += 33) {
    const touch = detector.update({ time, ...phone(position, quaternion) });
    if (touch) return touch;
  }
  return null;
};

const PHONES = [
  { yaw: 0, x: 0, z: 0, scale: 1 },
  { yaw: 2.1, x: -3, z: 1.5, scale: 1.12 },
  { yaw: -0.8, x: 0.7, z: -4, scale: 0.85 }
].map(createPhone);

test('phones with unrelated coordinates agree on every point of the wall', () => {
  const frames = PHONES.map(phone => createWallFrame(touchWith(phone)));
  const reference = frames[0].origin.y;
  const target = new Vector3(2.3, 0.6, 0);
  PHONES.forEach((phone, i) => {
    const eye = new Vector3(1.5 - i * 0.6, 1.4, 1.8 + i * 0.3); // Everyone stands somewhere else
    const { position, quaternion } = phone(eye, lookAt(eye, target));
    const aim = aimAtWall(matchReference(frames[i], reference), position, quaternion);
    assert.ok(Math.abs(aim.x - (target.x - SPOT.x)) < 0.01, `phone ${i}: x ${aim.x}`);
    assert.ok(Math.abs(aim.y - (target.y - SPOT.y)) < 0.01, `phone ${i}: y ${aim.y}`);
    assert.ok(Math.abs(aim.distance - eye.z) < 0.02, `phone ${i}: distance ${aim.distance}`);
  });
});

test('right is right for someone facing the wall', () => {
  const frame = createWallFrame(touchWith(PHONES[0]));
  const eye = new Vector3(0.4, 1.25, 2);
  const aim = aimAtWall(frame, eye, lookAt(eye, new Vector3(1.4, 1.25, 0)));
  assert.ok(Math.abs(aim.x - 1) < 0.01);
});

test('pointing away from the wall aims at nothing', () => {
  const frame = createWallFrame(touchWith(PHONES[0]));
  assert.equal(aimAtWall(frame, new Vector3(0, 1.4, 2), FACING_ROOM), null);
});

test('a touch needs a level phone that is held still for a second', () => {
  const tilted = new Quaternion().setFromEuler(new Euler(-0.5, Math.PI, 0, 'YXZ'));
  assert.equal(touchWith(PHONES[0], SPOT, tilted), null);

  const detector = createTouchDetector();
  detector.update({ time: -100, position: SPOT, quaternion: FACING_WALL });
  let touch = null;
  for (let time = 0; time <= 3000; time += 33) { // Slowly moving hand: 5 cm per second
    touch ||= detector.update({ time, position: new Vector3(time / 20000, 1.25, 0), quaternion: FACING_ROOM });
  }
  assert.equal(touch, null);
  for (let time = 3033; time <= 4100; time += 33) {
    touch ||= detector.update({ time, position: SPOT, quaternion: FACING_ROOM });
  }
  assert.ok(touch, 'recognised once the hand stops');
  assert.ok(touch.position.distanceTo(SPOT) < 0.001, 'without mixing in the movement before');
});

test('standing still to read the instructions is not a touch', () => {
  const detector = createTouchDetector();
  const reading = { position: new Vector3(0, 1.4, 1), quaternion: FACING_WALL };
  for (let time = 0; time <= 5000; time += 33) assert.equal(detector.update({ time, ...reading }), null);
  let touch = null;
  for (let time = 5033; time <= 6200; time += 33) touch ||= detector.update({ time, position: SPOT, quaternion: FACING_ROOM });
  assert.ok(touch?.position.distanceTo(SPOT) < 0.001);
});

test('drift is what the same spot moved in between', () => {
  const before = createWallFrame(touchWith(PHONES[0]));
  const after = createWallFrame(touchWith(PHONES[0], SPOT.clone().add(new Vector3(0.03, 0, 0.04)),
    new Quaternion().setFromEuler(new Euler(0, Math.PI + 2 * Math.PI / 180, 0))));
  const { cm, deg } = measureDrift(before, after);
  assert.ok(Math.abs(cm - 5) < 0.1, `${cm} cm`);
  assert.ok(Math.abs(deg - 2) < 0.05, `${deg} degrees`);
});

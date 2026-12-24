import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';
import { CameraError } from '../utils/camera';

// Measured on photos from COCO: a face as wide as 7% of the view is still found 85% of
// the time, and 1 in 100 views without people counts as a face.
const MIN_CONFIDENCE = 0.6;

let detectorPromise = null;
// Several megabytes, put next to the app by vite.config.js and public/vision. It runs on
// the phone and only finds faces; it cannot tell whose they are.
export const loadDetector = () => {
  detectorPromise ||= FilesetResolver.forVisionTasks('/vision')
    .then(files => FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/vision/blaze_face_full_range.tflite', delegate: 'CPU' },
      runningMode: 'IMAGE',
      minDetectionConfidence: MIN_CONFIDENCE
    }))
    .catch(error => {
      detectorPromise = null; // So that trying again really tries again
      console.error('Could not load the face detection:', error);
      throw new CameraError('MODEL');
    });
  return detectorPromise;
};

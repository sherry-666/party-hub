import { FaceDetector, FilesetResolver, ImageEmbedder } from '@mediapipe/tasks-vision';
import { CameraError } from '../utils/camera';

// Measured on photos from COCO: a face as wide as 7% of the view is still found 85% of
// the time, and 1 in 100 views without people counts as a face.
const MIN_CONFIDENCE = 0.6;

const load = async () => {
  const files = await FilesetResolver.forVisionTasks('/vision');
  const [detector, embedder] = await Promise.all([
    FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/vision/blaze_face_full_range.tflite', delegate: 'CPU' },
      runningMode: 'IMAGE',
      minDetectionConfidence: MIN_CONFIDENCE
    }),
    ImageEmbedder.createFromOptions(files, {
      baseOptions: { modelAssetPath: '/vision/mobilefacenet.tflite', delegate: 'CPU' },
      runningMode: 'IMAGE',
      l2Normalize: true
    })
  ]);
  return { detector, embedder };
};

let promise = null;
// { detector, embedder }: finds faces, and describes one in numbers so that it can be
// compared with others. Several megabytes, put next to the app by vite.config.js and
// public/vision. Both run on the phone.
export const loadRecognition = () => {
  promise ||= load().catch(error => {
    promise = null; // So that trying again really tries again
    console.error('Could not load the face recognition:', error);
    throw new CameraError('MODEL');
  });
  return promise;
};

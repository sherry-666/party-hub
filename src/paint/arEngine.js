import {
  Group, PerspectiveCamera, Scene, Vector3, WebGLRenderer
} from 'three';

// The 8th Wall engine binary, copied next to the app by vite.config.js. It draws
// the camera image and works out where the phone is; three.js draws on top.
const ENGINE_URL = '/xr8/xr.js';
const START_HEIGHT = 1.4; // Metres; roughly where people hold a phone

let enginePromise = null;
const loadEngine = () => {
  enginePromise ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = ENGINE_URL;
    script.dataset.preloadChunks = 'slam';
    window.addEventListener('xrloaded', () => resolve(window.XR8), { once: true });
    script.onerror = () => {
      script.remove();
      enginePromise = null; // So that trying again really tries again
      reject(new ArError('ENGINE'));
    };
    document.head.append(script);
  });
  return enginePromise;
};
export const preloadEngine = () => { loadEngine().catch(() => {}); };

export class ArError extends Error {
  constructor(code) {
    super(code);
    this.code = code; // INSECURE | UNSUPPORTED | CAMERA | MOTION | ENGINE
  }
}

// Only granted from within a tap, so both are asked for at once and before
// anything slow.
const requestMotionAccess = async () => {
  const answers = await Promise.all([window.DeviceMotionEvent, window.DeviceOrientationEvent].map(sensor => (
    sensor?.requestPermission ? sensor.requestPermission().catch(() => 'denied') : 'granted'
  )));
  if (answers.some(answer => answer !== 'granted')) throw new ArError('MOTION');
};

const fitCanvas = (canvas) => {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(canvas.clientWidth * ratio);
  canvas.height = Math.round(canvas.clientHeight * ratio);
};

// The first call has to come from a tap. `scale` is 'absolute' (real metres, but the
// engine first has to work them out, which can take long) or 'responsive' (at once,
// assuming the phone starts START_HEIGHT above the floor); it cannot change while
// running. Calls onFrame({ time, position, quaternion, isTracking, reason }) for
// every camera frame. `wall` is a group whose axes are the shared
// wall's, in metres; place it with setWallFrame (null hides it).
export const startAr = async ({ canvas, scale, onFrame, onError }) => {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new ArError('INSECURE');
  await requestMotionAccess();
  const XR8 = await loadEngine();
  const allowedDevices = XR8.XrConfig.device().MOBILE;
  if (!XR8.XrDevice.isDeviceBrowserCompatible({ allowedDevices })) throw new ArError('UNSUPPORTED');

  const scene = new Scene();
  const wall = new Group();
  wall.matrixAutoUpdate = false;
  wall.visible = false;
  scene.add(wall);
  const camera = new PerspectiveCamera();
  let renderer = null;
  let isStopped = false;

  const fit = () => fitCanvas(canvas);
  fit();
  window.addEventListener('resize', fit);

  const fail = (code) => { if (!isStopped) onError(new ArError(code)); };
  const stop = () => {
    if (isStopped) return;
    isStopped = true;
    window.removeEventListener('resize', fit);
    XR8.stop();
    XR8.clearCameraPipelineModules();
    renderer?.dispose();
  };

  XR8.XrController.configure({ scale, disableWorldTracking: false });
  XR8.addCameraPipelineModules([
    XR8.GlTextureRenderer.pipelineModule(),
    XR8.XrController.pipelineModule(),
    {
      name: 'wall-painting',
      onStart: ({ canvasWidth, canvasHeight, GLctx }) => {
        renderer = new WebGLRenderer({ canvas, context: GLctx, antialias: true });
        renderer.autoClear = false;
        renderer.setSize(canvasWidth, canvasHeight, false);
        // Without this the engine reports an unusable (NaN) projection.
        XR8.XrController.updateCameraProjectionMatrix({
          origin: { x: 0, y: START_HEIGHT, z: 0 },
          facing: { w: 1, x: 0, y: 0, z: 0 },
          cam: { pixelRectWidth: canvasWidth, pixelRectHeight: canvasHeight, nearClipPlane: 0.01, farClipPlane: 100 }
        });
      },
      onCanvasSizeChange: ({ canvasWidth, canvasHeight }) => renderer?.setSize(canvasWidth, canvasHeight, false),
      onUpdate: ({ processCpuResult }) => {
        const reality = processCpuResult.reality;
        if (!reality?.position || !reality.rotation || !reality.intrinsics) return;
        camera.position.copy(reality.position);
        camera.quaternion.copy(reality.rotation);
        camera.projectionMatrix.fromArray(reality.intrinsics);
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        onFrame({
          time: performance.now(),
          position: camera.position,
          quaternion: camera.quaternion,
          isTracking: reality.trackingStatus === 'NORMAL',
          reason: reality.trackingReason
        });
      },
      onRender: () => {
        if (!renderer) return;
        renderer.resetState(); // The engine draws with the same WebGL context
        renderer.clearDepth();
        renderer.render(scene, camera);
        renderer.resetState();
      },
      onCameraStatusChange: ({ status }) => { if (status === 'failed') fail('CAMERA'); },
      onException: (error) => {
        console.error('AR engine:', error);
        fail(error?.type === 'permission' ? 'MOTION' : 'ENGINE');
      }
    }
  ]);
  XR8.run({ canvas, webgl2: true, allowedDevices });

  return {
    wall,
    stop,
    pause: () => XR8.pause(),
    resume: () => XR8.resume(),
    setWallFrame: (frame) => {
      wall.visible = !!frame;
      if (!frame) return;
      const { origin, right, normal, scale: size } = frame;
      wall.matrix
        .makeBasis(right, new Vector3(0, 1, 0), normal)
        .scale(new Vector3(size, size, size))
        .setPosition(origin);
      wall.matrixWorldNeedsUpdate = true;
    }
  };
};

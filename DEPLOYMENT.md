# Deployment Guide (Railway.com) - Unified Service

This project is now configured as a **single, unified service** where the Node.js backend serves the compiled React frontend.

## 1. Railway.com Deployment
- Create a **single service** from your GitHub repo.
- Set **Root Directory** to `.` (the root of the project).
- **Railway will automatically**:
    1. Run `npm install` (root).
    2. Run `npm run postinstall` (which installs server dependencies).
    3. Run `npm run build` (to build the frontend into `/dist`).
    4. Run `npm start` (to start the server).

## 2. Environment Variables
- `PORT`: (Managed by Railway).
- `VITE_SOCKET_URL`: (Optional) Leave empty to automatically use the current window location in production.

---

## Local Development
- **Dev Mode**:
    - Backend: `cd server && npm run dev` (port 3002)
    - Frontend: `npm run dev` (port 3001)
- **Production Simulation**:
    1. `npm run build` (root)
    2. `npm start` (root)
    3. Access the app on the server's port (3002).
- **Tests**: `npm test` (root) plays whole games against a real server on a random port.

## Color Hunt

- Needs the camera, so it only works over `https://` (or on `localhost`), like the wall painting below.
- The phone reads one averaged color from the camera and sends that; the server compares it with the target. To see how rounds went, look for `[HUNT]` in the server log.

## Face Shootout

- Needs the camera, so it only works over `https://` (or on `localhost`).
- Faces are found and described on the phone with MediaPipe (`@mediapipe/tasks-vision`, Apache-2.0). `vite.config.js` copies its engine to `/vision`. The models are in `public/vision`:
    - `blaze_face_full_range.tflite` finds faces. From `https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_full_range/float16/latest/`.
    - `mobilefacenet.tflite` turns a face into 192 numbers. MobileFaceNet from `github.com/sirius-ai/MobileFaceNet_TF` (Apache-2.0), as shipped in the npm package `face-liveness-recognition` 1.2.1; changed: weights converted to float16, and the metadata added that MediaPipe asks for.
- The server compares those numbers with the ones from the selfies (`server/likeness.js`). What it is not sure about is left to the host.
- Selfies, their numbers and the photos of a round are kept in the server's memory only: selfies until the player leaves, photos until the next round starts or the room closes. They are never written to disk or to the log.
- Weapons are in `src/shootout/weapons.json`.
- To see how many faces were not recognized, look for `[SHOOTOUT]` in the server log.

## AR Wall Painting (test version)
- Lives at `/paint`.
- Phones only give a page the camera over `https://`, so test it on a deployed URL. `http://<LAN address>` will not work.
- The AR engine (`@8thwall/engine-binary`) is copied to `/xr8` by `vite.config.js`. Its license allows free products, asks for attribution (shown in the lobby) and does not allow charging for a product that mainly depends on it.

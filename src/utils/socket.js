import { io } from 'socket.io-client';

// In development the server runs next to Vite, on whichever host the page was
// opened from (localhost, or a LAN address when testing with phones).
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL
  || (import.meta.env.PROD ? window.location.origin : `http://${window.location.hostname}:3002`);

const OPTIONS = {
  autoConnect: false,
  reconnection: true,
  reconnectionAttempts: Infinity, // A phone can be locked for longer than any fixed limit
  reconnectionDelay: 1000,
  reconnectionDelayMax: 3000,
};

export const socket = io(SOCKET_URL, OPTIONS);
export const huntSocket = io(`${SOCKET_URL}/hunt`, OPTIONS);
export const paintSocket = io(`${SOCKET_URL}/paint`, OPTIONS);
export const shootoutSocket = io(`${SOCKET_URL}/shootout`, OPTIONS);
export const drawSocket = io(`${SOCKET_URL}/draw`, OPTIONS);

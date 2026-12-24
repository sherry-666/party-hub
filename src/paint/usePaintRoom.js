import { useMemo } from 'react';
import { useGameRoom } from '../hooks/useGameRoom';
import { paintSocket } from '../utils/socket';

// The paint goes straight to `painting` (see createWallPainting), because there is far
// too much of it to go through React.
export const usePaintRoom = (painting) => useGameRoom(useMemo(() => ({
  socket: paintSocket,
  cookie: 'active_room_code_paint',
  errorKeys: { BAD_WALL: 'paint.errors.badWall' },
  onState: ({ wall }) => painting.setWall(wall),
  listeners: {
    splats: ({ from, splats, scores }, { socket, setRoom }) => {
      if (!painting.addSplats(from, splats)) socket.emit('sync-room');
      setRoom(current => current && { ...current, scores });
    },
  },
}), [painting]));

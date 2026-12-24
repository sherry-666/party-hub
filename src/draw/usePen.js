import { useRef } from 'react';
import { PAPER } from './drawing';

const SEND_MS = 50;
const MIN_STEP = 3; // Anything closer to the last point is not worth sending

const clampToPaper = (value) => Math.min(PAPER, Math.max(0, Math.round(value)));

// Turns one finger on the paper into strokes: painted here at once, and sent to
// the others in small batches.
export const usePen = ({ drawing, send, color, size, disabled, onEnd }) => {
  const active = useRef(null); // { pointerId, last: [x, y], pending, timer }

  const flush = (stroke) => {
    clearTimeout(stroke.timer);
    stroke.timer = null;
    if (stroke.pending.length > 0) send('ink', { type: 'more', p: stroke.pending });
    stroke.pending = [];
  };

  const pointAt = (paper, e) => {
    const { left, top, width, height } = paper.getBoundingClientRect();
    return [clampToPaper((e.clientX - left) / width * PAPER), clampToPaper((e.clientY - top) / height * PAPER)];
  };

  const onPointerDown = (e) => {
    if (disabled || active.current || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const point = pointAt(e.currentTarget, e);
    active.current = { pointerId: e.pointerId, last: point, pending: [], timer: null };
    const ink = { type: 'start', c: color, w: size, p: point };
    drawing.apply(ink);
    send('ink', ink);
  };

  const onPointerMove = (e) => {
    const stroke = active.current;
    if (stroke?.pointerId !== e.pointerId) return;
    if (disabled) { // It is no longer our turn, or the connection is gone
      clearTimeout(stroke.timer);
      active.current = null;
      return;
    }
    // Phones report several positions at once; using all of them keeps curves round
    const events = e.nativeEvent.getCoalescedEvents?.() || [];
    const added = [];
    (events.length > 0 ? events : [e]).forEach(event => {
      const [x, y] = pointAt(e.currentTarget, event);
      if (Math.hypot(x - stroke.last[0], y - stroke.last[1]) < MIN_STEP) return;
      stroke.last = [x, y];
      added.push(x, y);
    });
    if (added.length === 0) return;
    drawing.apply({ type: 'more', p: added });
    stroke.pending.push(...added);
    stroke.timer ??= setTimeout(() => flush(stroke), SEND_MS);
  };

  const onPointerEnd = (e) => {
    if (active.current?.pointerId !== e.pointerId) return;
    flush(active.current);
    active.current = null;
    onEnd?.();
  };

  return { onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd };
};

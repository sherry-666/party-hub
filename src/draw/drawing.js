// A drawing is a list of strokes { c, w, p }: colour, size and points x, y, x, y, ...
// on a square of PAPER x PAPER units. The server has the same limits.
export const PAPER = 1000;
export const COLORS = [
  '#111827', '#6b7280', '#cbd5e1', '#ffffff', '#92400e', '#fcd9b6', '#f472b6', '#ef4444',
  '#fb923c', '#facc15', '#4ade80', '#15803d', '#38bdf8', '#2563eb', '#1e3a8a', '#9333ea',
];
export const ERASER = COLORS.length; // Takes the place of a colour
export const SIZES = [9, 16, 40];
const ERASER_SCALE = 3;

// Paints one stroke, or only what was added to it after its first `done` numbers.
const paintStroke = (ctx, { c, w, p }, done = 0) => {
  const isEraser = c === ERASER;
  const color = isEraser ? '#ffffff' : COLORS[c];
  const width = SIZES[w] * (isEraser ? ERASER_SCALE : 1);
  ctx.beginPath();
  if (p.length === 2) {
    ctx.fillStyle = color;
    ctx.arc(p[0], p[1], width / 2, 0, 2 * Math.PI);
    ctx.fill();
    return;
  }
  const start = Math.max(0, done - 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.moveTo(p[start], p[start + 1]);
  for (let i = start + 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  ctx.stroke();
};

// Paints a whole drawing on white paper into the square at x, y.
export const paintDrawing = (ctx, strokes, size, x = 0, y = 0) => {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / PAPER, size / PAPER);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.rect(0, 0, PAPER, PAPER);
  ctx.clip();
  ctx.fill();
  strokes.forEach(stroke => paintStroke(ctx, stroke));
  ctx.restore();
};

// The drawing everyone is looking at. It changes many times per second, so it is
// kept outside React and painted straight onto the canvas.
export const createLiveDrawing = () => {
  let strokes = [];
  let canRestore = false; // Something was cleared that undo can bring back
  let view = { isEmpty: true, canUndo: false };
  let ctx = null;
  const watchers = new Set();

  const updateView = () => {
    const next = { isEmpty: strokes.length === 0, canUndo: strokes.length > 0 || canRestore };
    if (next.isEmpty === view.isEmpty && next.canUndo === view.canUndo) return;
    view = next;
    watchers.forEach(watcher => watcher());
  };
  const paintAll = () => { if (ctx) paintDrawing(ctx, strokes, ctx.canvas.width); };
  const paintNew = (stroke, done) => {
    if (!ctx) return;
    ctx.save();
    ctx.scale(ctx.canvas.width / PAPER, ctx.canvas.width / PAPER);
    paintStroke(ctx, stroke, done);
    ctx.restore();
  };

  return {
    // For useSyncExternalStore
    subscribe: (watcher) => {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    getView: () => view,
    attach: (canvas) => {
      ctx = canvas?.getContext('2d') || null;
      paintAll();
    },
    replace: (drawing) => {
      strokes = drawing.strokes;
      canRestore = drawing.canRestore;
      paintAll();
      updateView();
    },
    apply: ({ type, c, w, p }) => {
      if (type === 'start') {
        strokes.push({ c, w, p: [...p] });
        paintNew(strokes[strokes.length - 1]);
      } else if (type === 'more' && strokes.length > 0) {
        const stroke = strokes[strokes.length - 1];
        const done = stroke.p.length;
        stroke.p.push(...p);
        paintNew(stroke, done);
      } else if (type === 'undo') {
        strokes.pop();
        paintAll();
      } else if (type === 'clear') {
        strokes = [];
        canRestore = true;
        paintAll();
      }
      updateView();
    },
  };
};

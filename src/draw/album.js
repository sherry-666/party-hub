import { paintDrawing } from './drawing';

const COLUMNS = 3;
const TILE = 330;
const GAP = 30;
const MARGIN = 45;
const HEADER = 230;
const CAPTION = 96;
const DISPLAY_FONT = '"ZCOOL KuaiLe", "PingFang SC", "Noto Sans SC", sans-serif';
const TEXT_FONT = 'Outfit, "PingFang SC", "Noto Sans SC", sans-serif';

const fitText = (ctx, text, width) => {
  if (ctx.measureText(text).width <= width) return text;
  const chars = [...text];
  while (chars.length > 0 && ctx.measureText(`${chars.join('')}…`).width > width) chars.pop();
  return `${chars.join('')}…`;
};

// All drawings of a game in one picture. Resolves to a PNG.
export const paintAlbum = async ({ title, heading, summary, drawings, byline }) => {
  // The font arrives in pieces, one per group of characters
  const headline = `54px ${DISPLAY_FONT}`;
  const words = `34px ${DISPLAY_FONT}`;
  await Promise.all([
    document.fonts.load(headline, title + heading),
    document.fonts.load(words, drawings.map(d => d.word).join('')),
  ]).catch(() => {});

  const columns = Math.min(COLUMNS, drawings.length);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2 * MARGIN + columns * TILE + (columns - 1) * GAP, 720);
  canvas.height = HEADER + Math.ceil(drawings.length / columns) * (TILE + CAPTION) + MARGIN / 2;
  const ctx = canvas.getContext('2d');
  const left = (canvas.width - columns * TILE - (columns - 1) * GAP) / 2;
  const text = (content, font, color, x, y, width) => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(fitText(ctx, content, width), x, y);
  };

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';
  const middle = canvas.width / 2;
  const fullWidth = canvas.width - 2 * MARGIN;
  text(title, `28px ${TEXT_FONT}`, '#cbd5e1', middle, 66, fullWidth);
  text(heading, headline, '#fbbf24', middle, 134, fullWidth);
  text(summary, `28px ${TEXT_FONT}`, '#cbd5e1', middle, 184, fullWidth);

  ctx.textAlign = 'left';
  drawings.forEach(({ word, drawerName, strokes }, i) => {
    const x = left + (i % columns) * (TILE + GAP);
    const y = HEADER + Math.floor(i / columns) * (TILE + CAPTION);
    paintDrawing(ctx, strokes, TILE, x, y);
    text(word, words, '#f8fafc', x, y + TILE + 40, TILE);
    text(byline(drawerName), `22px ${TEXT_FONT}`, '#94a3b8', x, y + TILE + 70, TILE);
  });
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The album is too large'))), 'image/png');
  });
};

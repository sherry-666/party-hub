import { CanvasTexture, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';

export const TEAM_COLORS = ['#ff7a1a', '#2f7bff'];

const PIXELS_PER_METRE = 160;
const EDGE_POINTS = 14;
const STRIP_WIDTH = 0.015; // Metres

// Small seeded generator: a splat has to look the same on every phone, so its
// shape follows from its place in the list instead of from Math.random.
const createRandom = (seed) => {
  let state = (seed + 1) * 0x9e3779b9;
  return () => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d);
    state = Math.imul(state ^ (state >>> 12), 0x297a2d39);
    state ^= state >>> 15;
    return (state >>> 0) / 0x100000000;
  };
};

const drawSplat = (context, x, y, radius, random) => {
  // A blob whose outline wobbles around the radius that counts for the score
  const points = Array.from({ length: EDGE_POINTS }, (_, i) => {
    const angle = (i / EDGE_POINTS) * Math.PI * 2;
    const reach = radius * (0.86 + random() * 0.3);
    return [x + Math.cos(angle) * reach, y + Math.sin(angle) * reach];
  });
  const middle = ([ax, ay], [bx, by]) => [(ax + bx) / 2, (ay + by) / 2];
  context.beginPath();
  context.moveTo(...middle(points[EDGE_POINTS - 1], points[0]));
  points.forEach((point, i) => context.quadraticCurveTo(...point, ...middle(point, points[(i + 1) % EDGE_POINTS])));
  context.fill();
  for (let i = 0; i < 4; i++) {
    const angle = random() * Math.PI * 2;
    const reach = radius * (1.1 + random() * 0.35);
    context.beginPath();
    context.arc(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach, radius * (0.05 + random() * 0.09), 0, Math.PI * 2);
    context.fill();
  }
};

// A strip on the wall. WebGL lines are always one pixel wide, too thin to see
// against a camera image.
const createStrip = (color) => {
  const strip = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color, side: DoubleSide }));
  strip.position.z = 0.002; // Just in front of the paint
  return strip;
};
const layStrip = (strip, x, y, width, height) => {
  strip.position.setX(x).setY(y);
  strip.scale.set(width, height, 1);
};

const createOutline = (color) => {
  const strips = Array.from({ length: 4 }, () => createStrip(color));
  return {
    group: new Group().add(...strips),
    place: ({ left, right, bottom, top }) => {
      const [x, y] = [(left + right) / 2, (bottom + top) / 2];
      const [width, height] = [right - left + STRIP_WIDTH, top - bottom + STRIP_WIDTH];
      layStrip(strips[0], x, bottom, width, STRIP_WIDTH);
      layStrip(strips[1], x, top, width, STRIP_WIDTH);
      layStrip(strips[2], left, y, STRIP_WIDTH, height);
      layStrip(strips[3], right, y, STRIP_WIDTH, height);
    }
  };
};

const dispose = (object) => object.traverse(child => {
  child.geometry?.dispose();
  child.material?.map?.dispose();
  child.material?.dispose();
});

// Everything that is drawn on the wall, in shared metres. Add `group` to the wall
// group of arEngine.
export const createWallPainting = () => {
  const group = new Group();
  // Sits on the spot the phones were pressed against: if this is not where the
  // spot really is, neither is the paint.
  const marker = [createStrip('#ffffff'), createStrip('#ffffff')];
  layStrip(marker[0], 0, 0, 0.25, STRIP_WIDTH);
  layStrip(marker[1], 0, 0, STRIP_WIDTH, 0.25);
  group.add(...marker);

  // The area being chosen by the host, stretched between two corners
  const preview = createOutline('#ffe14d');
  preview.group.visible = false;
  group.add(preview.group);

  let area = null; // { group, context, texture, wall }
  let splatCount = 0;

  const isSameWall = (wall) => ['left', 'right', 'bottom', 'top'].every(side => area?.wall[side] === wall?.[side]);

  const setWall = (wall) => {
    if (isSameWall(wall)) return; // Keeps the paint
    if (area) {
      group.remove(area.group);
      dispose(area.group);
      area = null;
    }
    splatCount = 0;
    if (!wall) return;
    const { left, right, bottom, top } = wall;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((right - left) * PIXELS_PER_METRE);
    canvas.height = Math.round((top - bottom) * PIXELS_PER_METRE);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    const surface = new Mesh(
      new PlaneGeometry(right - left, top - bottom),
      new MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.88, depthWrite: false })
    );
    surface.position.set((left + right) / 2, (bottom + top) / 2, 0);
    const outline = createOutline('#ffffff');
    outline.place(wall);
    area = { group: new Group().add(surface, outline.group), context: canvas.getContext('2d'), texture, wall };
    group.add(area.group);
  };

  return {
    group,
    setWall,
    showPreview: (from, to) => {
      preview.group.visible = !!(from && to);
      if (!preview.group.visible) return;
      preview.place({
        left: Math.min(from.x, to.x), right: Math.max(from.x, to.x),
        bottom: Math.min(from.y, to.y), top: Math.max(from.y, to.y)
      });
    },
    // Returns false when splats are missing in between and the full list is needed.
    addSplats: (from, splats) => {
      if (!area) return true;
      if (from === 0) {
        area.context.clearRect(0, 0, area.context.canvas.width, area.context.canvas.height);
        splatCount = 0;
      }
      if (from !== splatCount) return false;
      splats.forEach(([x, y, radius, team]) => {
        area.context.fillStyle = TEAM_COLORS[team];
        drawSplat(
          area.context,
          (x - area.wall.left) * PIXELS_PER_METRE,
          (area.wall.top - y) * PIXELS_PER_METRE,
          radius * PIXELS_PER_METRE,
          createRandom(splatCount)
        );
        splatCount++;
      });
      area.texture.needsUpdate = true;
      return true;
    },
    dispose: () => dispose(group)
  };
};

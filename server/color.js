// Colours as "#rrggbb", compared the way eyes do: in OKLab equal distances look about
// equally different, which they do not in RGB. https://bottosson.github.io/posts/oklab/
const HEX = /^#[0-9a-f]{6}$/;
const isColor = (value) => typeof value === 'string' && HEX.test(value);

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

const toOklab = (color) => {
  const [r, g, b] = [1, 3, 5].map(i => toLinear(parseInt(color.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
};

// null if no screen can show it
const fromOklab = (lightness, a, b) => {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ];
  if (rgb.some(c => c < 0 || c > 1)) return null;
  return `#${rgb.map(c => Math.round(fromLinear(c) * 255).toString(16).padStart(2, '0')).join('')}`;
};

const hueOf = (color) => {
  const [, a, b] = toOklab(color);
  return Math.atan2(b, a) * 180 / Math.PI;
};

// A colour that things at home can have: neither greyish nor neon, neither very dark nor
// very light. Clearly different from `previous`, so that nobody is already aiming at it.
const MIN_HUE_STEP = 50; // Degrees
const randomColor = (previous = null) => {
  for (;;) {
    const lightness = 0.42 + Math.random() * 0.4;
    const chroma = 0.07 + Math.random() * 0.1;
    const hue = Math.random() * 360;
    const step = previous === null ? 180 : Math.abs(((hue - hueOf(previous)) % 360 + 540) % 360 - 180);
    if (step < MIN_HUE_STEP) continue;
    const angle = hue * Math.PI / 180;
    const color = fromOklab(lightness, chroma * Math.cos(angle), chroma * Math.sin(angle));
    if (color) return color;
  }
};

// How alike two colours are, 0 to 100. Light and shadow change the brightness of the same
// thing a lot, so that counts only half.
const UNLIKE = 0.2; // OKLab distance from which on there is nothing alike
const matchOf = (color, other) => {
  const [l1, a1, b1] = toOklab(color);
  const [l2, a2, b2] = toOklab(other);
  const distance = Math.hypot((l1 - l2) / 2, a1 - a2, b1 - b2);
  return Math.round(100 * Math.max(0, 1 - distance / UNLIKE));
};

module.exports = { isColor, randomColor, matchOf };

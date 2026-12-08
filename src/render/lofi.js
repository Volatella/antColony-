// The "moonlit lo-fi" look (⚙ World settings, off by default): the finished world view is shrunk to chunky pixels,
// cooled towards moonlight, cut down to a few shades per channel with an ordered dither, and blown back up with
// hard edges. It runs on the picture alone, after the world is drawn and before the overlay and labels, so every
// building and unit takes the look without being redrawn and the simulation never knows.
export const LOFI_PX = 3;   // screen pixels per chunky pixel
const STEP = 17;            // 16 shades a channel
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);

export class Lofi {
  constructor() {
    this.c = document.createElement('canvas');
    this.x = this.c.getContext('2d', { willReadFrequently: true });
  }
  // ctx must be at the identity transform
  apply(ctx, cv) {
    const P = LOFI_PX, w = Math.ceil(cv.width / P), h = Math.ceil(cv.height / P), c = this.c, x = this.x;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    x.imageSmoothingEnabled = true;
    x.drawImage(cv, 0, 0, w * P, h * P, 0, 0, w, h);
    const img = x.getImageData(0, 0, w, h), d = img.data;
    for (let y = 0, o = 0; y < h; y++) {
      const row = (y & 3) * 4;
      for (let px = 0; px < w; px++, o += 4) {
        const r = d[o], g = d[o + 1], b = d[o + 2], t = BAYER[row + (px & 3)];
        const l = r * 0.3 + g * 0.59 + b * 0.11, k = 0.72;           // drain a little colour...
        const sh = 1 - l / 255;                                       // ...and push the shadows towards violet
        let R = (l + (r - l) * k) * 0.93 + sh * 9, G = (l + (g - l) * k) * 0.96, B = (l + (b - l) * k) * 1.02 + sh * 20;
        R = ((R / STEP + t) | 0) * STEP; G = ((G / STEP + t) | 0) * STEP; B = ((B / STEP + t) | 0) * STEP;
        d[o] = R > 255 ? 255 : R; d[o + 1] = G > 255 ? 255 : G; d[o + 2] = B > 255 ? 255 : B;
      }
    }
    x.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(c, 0, 0, w, h, 0, 0, w * P, h * P);
    ctx.imageSmoothingEnabled = true;
  }
}

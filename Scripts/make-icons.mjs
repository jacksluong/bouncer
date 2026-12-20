// Draws the Bouncer icons: a disc with a bar cut out of it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const OUT = new URL('../src/images/', import.meta.url);
const SAMPLES = 4;

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body));
  return Buffer.concat([head, body, tail]);
}

function png(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function inRoundedSquare(x, y, inset, radius) {
  const dx = Math.max(inset + radius - x, x - (1 - inset - radius), 0);
  const dy = Math.max(inset + radius - y, y - (1 - inset - radius), 0);
  return x >= inset && x <= 1 - inset && y >= inset && y <= 1 - inset && dx * dx + dy * dy <= radius * radius;
}

function inMark(x, y, radius) {
  const inDisc = Math.hypot(x - 0.5, y - 0.5) <= radius;
  const inBar = Math.abs(y - 0.5) <= radius * 0.19 && Math.abs(x - 0.5) <= radius * 0.62;
  return inDisc && !inBar;
}

// layers: list of [test(x, y), [r, g, b]] painted in order.
function draw(size, layers) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = (px + (sx + 0.5) / SAMPLES) / size;
          const y = (py + (sy + 0.5) / SAMPLES) / size;
          let color = null;
          for (const [test, rgb] of layers) if (test(x, y)) color = rgb;
          if (color) {
            r += color[0];
            g += color[1];
            b += color[2];
            a += 1;
          }
        }
      }
      const i = (py * size + px) * 4;
      if (a > 0) rgba.set([Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round((255 * a) / (SAMPLES * SAMPLES))], i);
    }
  }
  return png(size, rgba);
}

mkdirSync(OUT, { recursive: true });
for (const size of [48, 96, 128, 256, 512, 1024]) {
  const icon = draw(size, [
    [(x, y) => inRoundedSquare(x, y, 0.09, 0.19), [20, 23, 29]],
    [(x, y) => inMark(x, y, 0.27), [255, 107, 94]],
  ]);
  writeFileSync(new URL('icon-' + size + '.png', OUT), icon);
}
// Safari tints toolbar icons itself, so these are a black shape on a clear background.
for (const size of [16, 19, 32, 38, 48, 72]) {
  writeFileSync(new URL('toolbar-' + size + '.png', OUT), draw(size, [[(x, y) => inMark(x, y, 0.44), [0, 0, 0]]]));
}

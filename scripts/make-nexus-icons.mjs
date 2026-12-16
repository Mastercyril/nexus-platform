import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";

const BG = [7, 8, 12, 255];
const INK = [126, 224, 198, 255];

function crc(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc(body), 8 + body.length);
  return out;
}

function png(size, maskable) {
  const rows = [];
  const pad = maskable ? Math.round(size * 0.18) : Math.round(size * 0.16);
  const inner = size - pad * 2;
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      const lx = (x - pad) / inner;
      const ly = (y - pad) / inner;
      const on =
        lx >= 0 &&
        lx <= 1 &&
        ly >= 0 &&
        ly <= 1 &&
        ((lx < 0.22 && ly > 0.08 && ly < 0.92) ||
          (lx > 0.78 && ly > 0.08 && ly < 0.92) ||
          (Math.abs(lx - (1 - ly)) < 0.12 && ly > 0.08 && ly < 0.92));
      const px = on ? INK : BG;
      const o = 1 + x * 4;
      row[o] = px[0];
      row[o + 1] = px[1];
      row[o + 2] = px[2];
      row[o + 3] = px[3];
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.concat(rows);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync("public/icons", { recursive: true });
writeFileSync("public/icons/icon-192.png", png(192, false));
writeFileSync("public/icons/icon-512.png", png(512, false));
writeFileSync("public/icons/icon-maskable-192.png", png(192, true));
writeFileSync("public/icons/icon-maskable-512.png", png(512, true));

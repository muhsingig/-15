// Draws the app icon in code (a glowing ring on black) and encodes it as a PNG,
// so the project needs no binary image files.
const zlib = require('zlib');

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function makeIconPng(size = 256) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const c = size / 2;
  const R = size * 0.46;           // outer edge of the rounded square
  const ring = size * 0.27;        // ring radius
  const ringW = size * 0.055;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - c, dy = y + 0.5 - c;
      // rounded-square mask
      const qx = Math.max(Math.abs(dx) - R * 0.62, 0), qy = Math.max(Math.abs(dy) - R * 0.62, 0);
      const sq = Math.hypot(qx, qy) - R * 0.38;
      const inside = Math.min(1, Math.max(0, 0.5 - sq));
      const d = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      // warm-to-pink gradient around the ring
      const tt = (Math.sin(angle * 1 + 0.6) + 1) / 2;
      const col = [255, 90 + 80 * tt, 120 + 100 * (1 - tt)];
      const core = Math.max(0, 1 - Math.abs(d - ring) / ringW);
      const halo = Math.exp(-Math.pow((d - ring) / (size * 0.11), 2)) * 0.55;
      const a = Math.min(1, core + halo);
      const bg = [10, 8, 14];
      const o = y * (size * 4 + 1) + 1 + x * 4;
      for (let i = 0; i < 3; i++) raw[o + i] = Math.round(bg[i] * (1 - a) + col[i] * a);
      raw[o + 3] = Math.round(255 * inside);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

module.exports = { makeIconPng };

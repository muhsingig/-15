// Writes build/icon.png and build/icon.ico (16-256 px) from the icon drawn in src/icon.js,
// so the installer, Start menu and desktop shortcut use the Afterglow ring.
const fs = require('fs');
const path = require('path');
const { makeIconPng } = require('../src/icon');

const out = path.join(__dirname, '..', 'build');
fs.mkdirSync(out, { recursive: true });

const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = sizes.map((s) => makeIconPng(s));
fs.writeFileSync(path.join(out, 'icon.png'), pngs[pngs.length - 1]);

// ICO container holding PNG images (supported since Windows Vista)
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
const dir = Buffer.alloc(16 * sizes.length);
let offset = 6 + dir.length;
sizes.forEach((s, i) => {
  const e = i * 16;
  dir[e] = s >= 256 ? 0 : s; dir[e + 1] = s >= 256 ? 0 : s;
  dir[e + 2] = 0; dir[e + 3] = 0;
  dir.writeUInt16LE(1, e + 4); dir.writeUInt16LE(32, e + 6);
  dir.writeUInt32LE(pngs[i].length, e + 8); dir.writeUInt32LE(offset, e + 12);
  offset += pngs[i].length;
});
fs.writeFileSync(path.join(out, 'icon.ico'), Buffer.concat([header, dir, ...pngs]));
console.log('wrote build/icon.png and build/icon.ico');

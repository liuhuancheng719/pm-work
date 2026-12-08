import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const source = fileURLToPath(new URL('../mac-app/icon-source.jpg', import.meta.url));
const output = process.argv[2]
  ? resolve(process.argv[2])
  : fileURLToPath(new URL('../win-app/app.ico', import.meta.url));
const sizes = [16, 32, 48, 64, 128, 256];

const images = await Promise.all(sizes.map((size) => {
  const radius = size * (185 / 824);
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">` +
    `<rect width="${size}" height="${size}" rx="${radius}" fill="white"/></svg>`,
  );
  return sharp(source)
    .resize(size, size)
    .ensureAlpha()
    .composite([{ input: mask, blend: 'dest-in' }])
    .png()
    .toBuffer();
}));

const directory = Buffer.alloc(6 + sizes.length * 16);
directory.writeUInt16LE(1, 2); // ICO image type
directory.writeUInt16LE(sizes.length, 4);
let offset = directory.length;

for (const [index, size] of sizes.entries()) {
  const entry = 6 + index * 16;
  directory[entry] = directory[entry + 1] = size === 256 ? 0 : size;
  directory.writeUInt16LE(1, entry + 4); // Color planes
  directory.writeUInt16LE(32, entry + 6);
  directory.writeUInt32LE(images[index].length, entry + 8);
  directory.writeUInt32LE(offset, entry + 12);
  offset += images[index].length;
}

await mkdir(dirname(output), { recursive: true });
await writeFile(output, Buffer.concat([directory, ...images]));

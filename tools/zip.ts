/** Packs a built game for upload: `tsx tools/zip.ts <folder> <file.zip>`. The files sit at the top of the zip. */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

const [from, to] = process.argv.slice(2);
if (!from || !to) throw new Error('Usage: tsx tools/zip.ts <folder> <file.zip>');

const files = new Map<string, Buffer>();
for (const f of readdirSync(from, { recursive: true, withFileTypes: true })) {
  if (!f.isFile()) continue;
  const path = join(f.parentPath, f.name);
  files.set(relative(from, path).split(sep).join('/'), readFileSync(path));
}
const page = files.get('index.html')?.toString();
if (!page) throw new Error(`No index.html in ${from}`);
// Portals serve the game from a folder, where a path from the root of the site leads nowhere.
if (/(?:src|href)="\//.test(page)) throw new Error('index.html has a path that starts at the site root');

// The libraries and the font ask for their licences to travel with them.
const at = createRequire(resolve('apps/client/package.json'));
const physics = createRequire(resolve('packages/physics/package.json'));
const notice = (find: NodeJS.Require, name: string, entry = name) => {
  let dir = dirname(find.resolve(entry));
  for (; dir !== dirname(dir); dir = dirname(dir)) {
    const own = readdirSync(dir).find((n) => /^licen[cs]e/i.test(n));
    if (own) return `${name}\n\n${readFileSync(join(dir, own), 'utf8').trim()}\n`;
  }
  throw new Error(`No licence found for ${name}`);
};
files.set(
  'LICENSES.txt',
  Buffer.from(
    [
      `GRAVITY ZERO\n\n${readFileSync('LICENSE', 'utf8').trim()}\n`,
      notice(at, 'three'),
      notice(physics, '@dimforge/rapier3d-compat'),
      notice(at, '@fontsource/saira-condensed', '@fontsource/saira-condensed/latin-500.css'),
    ].join(`\n${'-'.repeat(80)}\n\n`),
  ),
);

const body: Buffer[] = [];
const index: Buffer[] = [];
let offset = 0;
for (const [name, data] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
  const path = Buffer.from(name);
  const packed = deflateRawSync(data, { level: 9 });
  // Version, UTF-8 names, deflate, a fixed date (1 January 2027) so that equal builds give equal zips.
  const head = Buffer.alloc(26);
  [20, 0x800, 8, 0, ((2027 - 1980) << 9) | (1 << 5) | 1].forEach((v, i) => head.writeUInt16LE(v, i * 2));
  head.writeUInt32LE(crc32(data), 10);
  head.writeUInt32LE(packed.length, 14);
  head.writeUInt32LE(data.length, 18);
  head.writeUInt16LE(path.length, 22);
  body.push(Buffer.from('PK\x03\x04', 'latin1'), head, path, packed);
  const where = Buffer.alloc(14);
  where.writeUInt32LE(offset, 10);
  index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), head, where, path);
  offset += 30 + path.length + packed.length;
}
const list = Buffer.concat(index);
const end = Buffer.alloc(18);
end.writeUInt16LE(files.size, 4);
end.writeUInt16LE(files.size, 6);
end.writeUInt32LE(list.length, 8);
end.writeUInt32LE(offset, 12);
mkdirSync(dirname(to), { recursive: true });
const zip = Buffer.concat([...body, list, Buffer.from('PK\x05\x06', 'latin1'), end]);
writeFileSync(to, zip);
console.log(`${to}: ${files.size} files, ${(zip.length / 1e6).toFixed(2)} MB`);

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_ZIP = path.join(ROOT_DIR, 'Genshin_Clean_Project.zip');
const TEMP_ZIP = path.join(ROOT_DIR, '.tmp-project-archive.zip');

// Explicit allowlist: only files and folders that belong to the application
const ALLOWED_ROOT_FILES = [
  '.env.example',
  '.gitignore',
  'bun.lock',
  'eslint.config.mjs',
  'favicon.svg',
  'firebase-applet-config.json',
  'firebase-blueprint.json',
  'firestore.rules',
  'index.html',
  'metadata.json',
  'package.json',
  'PROJECT_MANIFEST.md',
  'README.md',
  'server.ts',
  'tsconfig.json',
  'vite.config.ts',
];

const ALLOWED_ROOT_DIRS = [
  '.github',
  'api',
  'data',
  'scripts',
  'src',
];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function collectAllowedFiles() {
  const files = [];

  for (const relFile of ALLOWED_ROOT_FILES) {
    const full = path.join(ROOT_DIR, relFile);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      files.push({ rel: relFile, full });
    }
  }

  const walkDir = (dir, prefix) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === '.DS_Store' || entry.name.endsWith('.log')) continue;
      const rel = `${prefix}/${entry.name}`;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walkDir(full, rel);
      } else if (entry.isFile()) {
        files.push({ rel, full });
      }
    }
  };

  for (const relDir of ALLOWED_ROOT_DIRS) {
    const full = path.join(ROOT_DIR, relDir);
    if (fs.existsSync(full) && fs.statSync(full).isDirectory()) {
      walkDir(full, relDir);
    }
  }

  files.sort((a, b) => a.rel.localeCompare(b.rel));
  return files;
}

function buildZipBuffer(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const file of files) {
    const raw = fs.readFileSync(file.full);
    const stat = fs.statSync(file.full);
    const compressed = zlib.deflateRawSync(raw, { level: 6 });
    const useStore = compressed.length >= raw.length;
    const method = useStore ? 0 : 8;
    const payload = useStore ? raw : compressed;

    const nameBuf = Buffer.from(file.rel, 'utf8');
    const crc = crc32(raw);
    const { dosTime, dosDate } = toDosTimeDate(stat.mtime);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

const files = collectAllowedFiles();
const zipBuffer = buildZipBuffer(files);

if (fs.existsSync(OUTPUT_ZIP)) {
  fs.unlinkSync(OUTPUT_ZIP);
}
fs.writeFileSync(TEMP_ZIP, zipBuffer);
fs.renameSync(TEMP_ZIP, OUTPUT_ZIP);

console.log(
  `Packed ${files.length} allowlisted files into ${path.basename(OUTPUT_ZIP)} (${(
    zipBuffer.length /
    (1024 * 1024)
  ).toFixed(2)} MB)`
);

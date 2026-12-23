// src/lib/image-size.ts — public/ 配下の画像の実寸を読む（<img> の width/height 用。ビルド時のみ実行）
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function imageSize(src: string): { width?: number; height?: number } {
  if (!src?.startsWith('/')) return {};
  let b: Buffer;
  try { b = readFileSync(join(process.cwd(), 'public', decodeURI(src))); } catch { return {}; }
  // PNG
  if (b.toString('ascii', 1, 4) === 'PNG') return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  // WebP
  if (b.toString('ascii', 8, 12) === 'WEBP') {
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') { const n = b.readUInt32LE(21); return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 }; }
  }
  // JPEG（SOF マーカーを探す。EXIF の回転指定があるものは縦横が入れ替わる点に注意）
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return {};
}

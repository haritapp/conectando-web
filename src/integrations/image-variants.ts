// ビルド後に、HTML の srcset で使われている軽い画像（WebP）を dist に作る。
// 新しい画像を public/images に置くだけで自動で対象になる（手作業なし）。
// 元の画像より重くなった版は使わず、HTML の srcset から外す。
import type { AstroIntegration } from 'astro';
import { readFile, writeFile, readdir, mkdir, stat } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { VARIANT_PREFIX } from '../lib/responsive-image.ts';

const QUALITY = 78;
async function htmlFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((e) => e.isFile() && e.name.endsWith('.html')).map((e) => join(e.parentPath, e.name));
}

export function imageVariants(): AstroIntegration {
  return {
    name: 'image-variants',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const dist = fileURLToPath(dir);
        const pages = new Map<string, string>();
        for (const file of await htmlFiles(dist)) {
          const html = await readFile(file, 'utf8');
          if (html.includes(VARIANT_PREFIX)) pages.set(file, html);
        }

        // 版の URL → 代わりに使う URL（null はその版を外す）。作れた版は登録しない
        const replaced = new Map<string, string | null>();
        const wanted = new Set<string>();
        for (const html of pages.values()) {
          for (const m of html.matchAll(/\/images\/_v\/[^\s",]+\.\d+\.webp/g)) wanted.add(m[0]);
        }
        const queue = [...wanted];
        let made = 0;
        const worker = async () => {
          for (let url = queue.pop(); url; url = queue.pop()) {
            const [, rest, width] = url.slice(VARIANT_PREFIX.length - 1).match(/^\/(.+)\.(\d+)\.webp$/)!;
            const source = join(dist, 'images', rest);
            const image = sharp(source);
            const meta = await image.metadata();
            const data = await image.rotate().resize({ width: Number(width), withoutEnlargement: true }).webp({ quality: QUALITY }).toBuffer();
            if (data.length >= (await stat(source)).size) {
              replaced.set(url, meta.width === Number(width) ? `/images/${rest}` : null);
              continue;
            }
            const out = join(dist, url);
            await mkdir(dirname(out), { recursive: true });
            await writeFile(out, data);
            made++;
          }
        };
        await Promise.all(Array.from({ length: availableParallelism() }, worker));

        for (const [file, html] of pages) {
          const next = html.replace(/ srcset="([^"]*\/images\/_v\/[^"]*)" sizes="([^"]*)"/g, (_, srcset: string, sizes: string) => {
            const list = srcset.split(', ').flatMap((entry) => {
              const [url, descriptor] = entry.split(' ');
              if (!replaced.has(url)) return [entry];
              const other = replaced.get(url);
              return other ? [`${other} ${descriptor}`] : [];
            });
            return list.length ? ` srcset="${list.join(', ')}" sizes="${sizes}"` : '';
          });
          await writeFile(file, next);
        }
        logger.info(`${made} WebP variants written (${replaced.size} skipped: not smaller than the original)`);
      },
    },
  };
}

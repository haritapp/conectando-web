// Build-time cache for og:title / og:description / og:image lookups used by
// the venue-card remark plugin. Successful fetches are persisted to
// src/data/linkcards.json so repeat builds don't hit the network again.
//
// カードの画像は、姉妹サイト（bizintokyo.com）のものだけ、幅480pxまでの WebP を
// public/images/linkcards/ に自動で作って使う（元の画像は1枚数百KBあるため）。
// 記事を足したら手元で一度 `npm run build` し、linkcards.json と新しい画像を一緒にコミットする。
// Cloudflare 上のビルドでは作らない（コミット済みの画像が無いカードは元の画像のまま）。
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import sharp from 'sharp';

const CACHE_PATH = fileURLToPath(new URL('../data/linkcards.json', import.meta.url));

export interface LinkCardData {
  title: string;
  description: string;
  image: string;
  /** サイト内に作った軽い画像（/images/linkcards/…）とその実寸 */
  localImage?: string;
  width?: number;
  height?: number;
}

const OWN_IMAGE_HOSTS = new Set(['bizintokyo.com']);
const publicPath = (p: string) => join(fileURLToPath(new URL('../../public', import.meta.url)), p);

/** 画像のサイト内コピーが無ければ作る。失敗したら元の画像のまま */
async function ensureLocalImage(data: LinkCardData): Promise<void> {
  if (process.env.CF_PAGES || !data.image) return;
  if (data.localImage && existsSync(publicPath(data.localImage))) return;
  try {
    const url = new URL(data.image);
    if (!OWN_IMAGE_HOSTS.has(url.hostname)) return;
    const name = url.pathname.replace(/^\/(images\/)?/, '').replace(/\.\w+$/, '').replace(/[^A-Za-z0-9_-]+/g, '-');
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return;
    const { data: webp, info } = await sharp(Buffer.from(await res.arrayBuffer()))
      .rotate()
      .resize({ width: 480, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer({ resolveWithObject: true });
    mkdirSync(publicPath('/images/linkcards'), { recursive: true });
    data.localImage = `/images/linkcards/${name}.webp`;
    data.width = info.width;
    data.height = info.height;
    writeFileSync(publicPath(data.localImage), webp);
    saveCache();
  } catch {
    // 次のビルドでもう一度試す
  }
}

let cache: Record<string, LinkCardData> | null = null;

function loadCache(): Record<string, LinkCardData> {
  if (cache) return cache;
  if (existsSync(CACHE_PATH)) {
    try {
      cache = JSON.parse(readFileSync(CACHE_PATH, 'utf-8'));
    } catch {
      cache = {};
    }
  } else {
    cache = {};
  }
  return cache!;
}

function saveCache() {
  if (!cache) return;
  writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2) + '\n', 'utf-8');
}

function extractMeta(html: string, property: string): string | undefined {
  // Matches <meta property="og:title" content="..."> in either attribute order.
  // The content value is captured up to its own opening quote character (via
  // backreference), so an apostrophe inside the text (e.g. "Visitor's Guide")
  // does not truncate the match the way a `[^"']*` character class would.
  const patterns = [
    new RegExp(`<meta[^>]*property=["']${property}["'][^>]*content=(["'])(.*?)\\1`, 'i'),
    new RegExp(`<meta[^>]*content=(["'])(.*?)\\1[^>]*property=["']${property}["']`, 'i'),
  ];
  for (const re of patterns) {
    const match = html.match(re);
    if (match) return match[2];
  }
  return undefined;
}

function decodeEntities(str: string): string {
  return str
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/** Returns cached/fetched og data for a URL, or null if it could not be fetched. */
export async function getLinkCardData(url: string): Promise<LinkCardData | null> {
  const store = loadCache();
  if (store[url]) {
    await ensureLocalImage(store[url]);
    return store[url];
  }

  // Cloudflare Pages builds can't reach the outside network reliably (a
  // request can hang well past its abort timeout instead of failing fast).
  // Never fetch there: only cache entries committed ahead of time are used,
  // and anything missing falls back to a photo-less card.
  if (process.env.CF_PAGES) return null;

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; conectando-linkcard-bot)' },
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return null;
    const html = await res.text();

    const title = extractMeta(html, 'og:title');
    if (!title) return null;

    const data: LinkCardData = {
      title: decodeEntities(title),
      description: decodeEntities(extractMeta(html, 'og:description') ?? ''),
      image: extractMeta(html, 'og:image') ?? '',
    };

    store[url] = data;
    await ensureLocalImage(data);
    saveCache();
    return data;
  } catch {
    return null;
  }
}

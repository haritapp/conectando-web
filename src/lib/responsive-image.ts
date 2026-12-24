// /images/ 配下の画像に、画面の幅に合った軽い WebP を選ばせる srcset を作る。
// 画像そのものはビルドの最後に src/integrations/image-variants.ts が作る。
// 開発サーバー（astro dev）では何も付けず、元の画像をそのまま使う。
import { imageSize } from './image-size.ts';

export const VARIANT_PREFIX = '/images/_v/';
const WIDTHS = [480, 960, 1600];

/**
 * ページ側で使う。開発サーバーでは何も付けない。
 * maxWidth は、一覧の小さい写真など大きい版が要らないときの上限。
 */
export function responsive(src: string | undefined, sizes: string, maxWidth = 1600): { srcset?: string; sizes?: string } {
  if (import.meta.env.DEV || !src || !/^\/images\/.+\.(jpe?g|png|webp)$/i.test(src)) return {};
  const { width } = imageSize(src);
  if (!width) return {};
  // 元より大きくはしない（元が 1200px なら 480・960・1200）
  const widths = [...new Set(WIDTHS.filter((w) => w <= maxWidth).map((w) => Math.min(w, width)))];
  const rest = src.slice('/images/'.length);
  return { srcset: widths.map((w) => `${VARIANT_PREFIX}${rest}.${w}.webp ${w}w`).join(', '), sizes };
}

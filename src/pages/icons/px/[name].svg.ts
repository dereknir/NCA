/**
 * /icons/px/<名稱>.svg — 像素圖示的獨立檔 (圖在 src/lib/pixelIcons.ts), 給 public/ 底下的靜態頁用 <img> 引。
 */
import type { APIRoute } from 'astro';
import { PIXEL_ICONS, iconSvg, type PixelIconName } from '../../../lib/pixelIcons';

export const getStaticPaths = () => Object.keys(PIXEL_ICONS).map(name => ({ params: { name } }));

export const GET: APIRoute = ({ params }) =>
  new Response(iconSvg(params.name as PixelIconName), { headers: { 'Content-Type': 'image/svg+xml; charset=utf-8' } });

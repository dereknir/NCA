import siteNav from './data/site-nav.json';

/**
 * 網站配置檔案 - 集中管理所有配置
 */

export const SITE_CONFIG = {
  // 網站基本資訊
  title: "西窗",
  description: "にしな 的非官方粉絲站 - 歌詞中文翻譯、現場影片對照、演出紀錄",
  // 製作者的署名 (頁尾、關於本站、<meta name="author"> 都用這個)
  maker: "derekkk",
  author: "derekkk",

  // にしな 官方連結 (關於本站)
  official: {
    site: "https://nishina247.jp/",
    youtube: "https://www.youtube.com/@nishina__official",
  },

  // 語言設定
  lang: "zh-TW",
  locale: "zh_TW",

  // 預設圖片
  defaultOGImage: "/og/default.png",   // scripts/og-default.mjs 產生 (1200×630 像素風)

  // 社交媒體連結
  social: {
    github: "https://github.com/dereknir",
    email: "dereknir6409@gmail.com",
  },

  // 內容設定
  content: {
    // 首頁顯示數量
    recentTranslations: 3,

    // 分頁設定
    itemsPerPage: 12,
  },

  // SEO 設定
  seo: {
    twitterCard: "summary_large_image",
    ogType: "website",
  },

  // 日期格式選項
  dateFormats: {
    short: { year: 'numeric', month: 'numeric', day: 'numeric' } as Intl.DateTimeFormatOptions,
    long: { year: 'numeric', month: 'long', day: 'numeric' } as Intl.DateTimeFormatOptions,
    full: {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long'
    } as Intl.DateTimeFormatOptions,
  },
} as const;

/**
 * 導航選單配置 — 來源是 src/data/site-nav.json (靜態頁的頁首也讀同一份, 經 /site-index.json)
 * also: 選單上不另外列、但算在這一項裡的清單頁 (完整 Live 的另一邊是留席): 底下的頁都標在這一項, 指令列找得到它
 * sub: 這一頁底下還有的頁, 宇宙選單列在那顆星球旁邊, 指令列也找得到
 */
export const NAV_GROUPS: NavGroup[] = siteNav.groups;
/** 宇宙選單本身 (右上角的小太陽系打開的): 每一站的位置在 src/data/universe.json */
export const UNIVERSE = siteNav.universe;
export const PLANETS = siteNav.planets as Record<string, Planet>;
export const NAVIGATION = NAV_GROUPS.flatMap(g => g.items.map(({ name, href }) => ({ name, href })));

export interface NavPage { name: string; href: string }
export interface NavItem extends NavPage { key: string; planet: string; path: string; also?: NavPage[]; sub?: NavPage[] }
export interface NavGroup { name: string; items: NavItem[] }

export interface Planet {
  ja: string;
  en: string;
  kind: string;
  palette: number[][];
}

/**
 * 內容集合路徑配置
 */
export const CONTENT_PATHS = {
  translations: "src/content/translations",
} as const;

/**
 * 主題顏色配置
 */
export const THEME_COLORS = {
  primary: "#2563eb",
  secondary: "#64748b",
  accent: "#8b5cf6",
  success: "#10b981",
  warning: "#f59e0b",
  error: "#ef4444",
} as const;

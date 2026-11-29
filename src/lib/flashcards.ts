/**
 * 單字卡 (/extras/flashcards/) 的牌組: 從歌詞索引 (src/data/kwic_index.json, scripts/build_kwic.py 產生) 算出來,
 * 跟歌詞頁「點詞」同一份資料。每首歌一副牌: 這首歌用到的詞 (去掉助詞、助動詞、符號),
 * 在全部歌裡越常見的排越前面, 一副最多 40 張; 不到 5 張的歌不做牌。
 * 歌詞頁也用 hasFlashcards() 決定要不要放「單字卡」入口。
 */
import kwic from '../data/kwic_index.json';

type Line = { id: number; song: string; title: string; ja: string; zh?: string };
type Vocab = { lemma: string; lines: number; forms: Record<string, number>; head?: string; read?: string; pos?: string };

export type Card = {
  k: string;      // 原形 (lemma), 進度用它記
  h: string;      // 卡片正面顯示的字
  r: string;      // 讀音
  p: string;      // 詞性
  n: number;      // 全部歌裡出現幾句
  f: string[];    // 常見變化形 (最多 3 個)
  ja: string; zh: string; s: number; e: number;   // 這首歌裡第一次出現的那一句, s..e 是詞的位置
};
export type Deck = { id: string; title: string; cards: Card[] };

const SKIP_POS = new Set(['助詞', '助動詞', '記号', '補助記号']);
const PER_DECK = 40;
const MIN_CARDS = 5;

let cache: Deck[] | null = null;

export function flashcardDecks(): Deck[] {
  if (cache) return cache;
  const lines = kwic.lines as Line[];
  const postings = kwic.postings as unknown as Record<string, [number, number, number][]>;
  const vocab = new Map((kwic.vocab as Vocab[]).map(v => [v.lemma, v]));

  // 每首歌: 詞 → 這首歌裡第一次出現的那一句
  const decks = new Map<string, { title: string; cards: Map<string, { ja: string; zh: string; s: number; e: number; lid: number }> }>();
  for (const [lemma, posts] of Object.entries(postings)) {
    const v = vocab.get(lemma);
    if (!v || SKIP_POS.has(v.pos ?? '')) continue;
    for (const [lid, s, e] of posts) {
      const L = lines[lid];
      if (!L) continue;
      if (!decks.has(L.song)) decks.set(L.song, { title: L.title, cards: new Map() });
      const d = decks.get(L.song)!;
      const prev = d.cards.get(lemma);
      if (!prev || lid < prev.lid) d.cards.set(lemma, { ja: L.ja, zh: L.zh ?? '', s, e, lid });
    }
  }
  cache = [...decks.entries()]
    .map(([id, d]) => ({
      id, title: d.title,
      cards: [...d.cards.entries()]
        // 常見的排前面; 一樣常見就照原形排, 每次 build 順序都一樣
        .sort((a, b) => (vocab.get(b[0])!.lines - vocab.get(a[0])!.lines) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .slice(0, PER_DECK)
        .map(([lemma, c]) => {
          const v = vocab.get(lemma)!;
          return {
            k: lemma, h: v.head || lemma, r: v.read ?? '', p: v.pos ?? '', n: v.lines,
            f: Object.entries(v.forms).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]),
            ja: c.ja, zh: c.zh, s: c.s, e: c.e,
          };
        }),
    }))
    .filter(d => d.cards.length >= MIN_CARDS)
    .sort((a, b) => a.title.localeCompare(b.title, 'ja'));
  return cache;
}

export function hasFlashcards(songId: string): boolean {
  return flashcardDecks().some(d => d.id === songId);
}

/**
 * /extras/flashcards/decks/<歌的 id>.json — 單字卡一首歌一副牌, build 時各產一個檔。
 * 單字卡頁 (extras/flashcards.astro) 選到那首歌才抓, 不再把 42 副牌全部塞進 HTML。
 * 牌怎麼算的看 src/lib/flashcards.ts。
 */
import type { APIRoute, GetStaticPaths } from 'astro';
import { flashcardDecks, type Deck } from '../../../../lib/flashcards';

export const getStaticPaths: GetStaticPaths = () =>
  flashcardDecks().map(deck => ({ params: { slug: deck.id }, props: { deck } }));

export const GET: APIRoute = ({ props }) =>
  new Response(JSON.stringify(props.deck as Deck), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });

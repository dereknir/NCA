/**
 * 一句歌詞可以從哪裡折行 (建站時用)。日文、中文的詞之間沒有空格, 瀏覽器自己折會切在詞的中間 (見え／なくなったら),
 * 所以先在詞組之間放一個看不見的記號 (U+200B), 畫面上只折在記號和空格。字不會變。
 *
 *   1. BudouX 和 Intl.Segmenter 都認為是交界的地方才算, 只有一套這樣切的不用。標點後面、英文或片假名的詞接漢字的地方一定是交界。
 *   2. 助詞、形式名詞 (こと、とき、とこ)、小字、長音、收尾的標點不放在行首; 「この」不放在行尾; 「〜て」和後面的「ゆく、くれる」、數字和量詞不拆開。
 *   3. 一個詞組自己就放不下一行的, 在裡面找一個離中間最近的交界。
 * 兩套都切錯的詞列在 KEEP, 兩套沒有都看出來的交界列在 ALSO。
 */
import { Parser, jaModel, zhHantModel } from 'budoux';
import { BREAK } from './hallWrap.ts';

type Lang = 'ja' | 'zh';
interface Rule { max: number; by: Parser; words: Intl.Segmenter; tail: RegExp }

const segmenter = (locale: string) => new Intl.Segmenter(locale, { granularity: 'word' });
/** max: 最窄的手機 (320) 一行放得下幾個全形字, 沒超過的不用標; tail: 不放在行首的詞 */
const LANG: Record<Lang, Rule> = {
  ja: { max: 11, by: new Parser(jaModel), words: segmenter('ja'), tail: /^(?:[はがをにへともでかなねよさわぞぜのたぬず]|じゃ|って|たって|まで|から|だけ|ほど|くらい|とき|とこ|ところ|こと|もの|まま|うち|ふり|フリ|[時事程様為後頃])$/u },
  zh: { max: 22, by: new Parser(zhHantModel), words: segmenter('zh-TW'), tail: /^[的地得了著過嗎呢吧啊呀話心上下中裡]$/u },
};
const NO_START = /^[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮー々、。，．！？!?,.・…～~」』）)\]”" ]/u;
const NO_END = /[「『（(\[“ ]$|(?:^| )"$/u;
const AUX = /^(?:ゆ[くけ]|い[くけるた]|行[くけ]|くれ|しま|み[るたて]|あげ|欲し|ほし)/u;
/** 兩套都切錯的詞, 整個留在同一行 */
const KEEP = ['しがみついて', '染まりきってる', 'せいはろ', '見せつけ合おうよ', '目つき', '間違え', '引き摺って', '言い聞かした', 'られてたって', 'しくじって', '飼い慣らされない', '半分こじゃない', 'とまんない', 'ざらつき', '八つ当たり', 'ぐだぐだ', '教えあったり', '届かぬ様', '届かぬ程', '現実(りある)', '死なない', 'でしょう', '張り詰めた', '好き勝手', '恋ごっこ', '気持ちよく', '良い子', 'いつの日か', 'なくていい', '点と線', '嫌い嫌いも', 'し終わる',
  'Spaceキー', 'オーバー目', 'ワンクリック', '寂しがり屋たち', 'してこなかった', 'したくなる', '表裏イッタイ', 'ボクノ', 'ナニヲ', 'シッテンノ', 'れいらら', 'ノスタルジック', 'グルービング', 'トゥインクル', '你看', '上下顛倒',
  'たゆたふ', '消えちゃう', 'おー退屈そうじゃん', '為すべきこと', 'いないみたい', '欲しいんだもん', '見えなくなったら', 'いくのでしょう', '笑ってくれた', '教えてくれた', 'その時になれば', 'いい人', '惹人憐愛', '會一直', '月亮上去', '藏著的是', '負面情緒', '懷舊感', '點與線', '告訴你喔', 'きもちがいい'];
/** 兩套沒有都看出來的交界: 前面和後面的中間可以折 */
const ALSO = [['したとこから', 'また'], ['ないよ', '点と線'], ['セブンスター', 'また'], ['叱られる事', '全部'], ['ものね', '恋の'], ['3から', '始まった'],
  ['回り', 'dance'], ['いるのに', 'いない'], ['分かって', '欲しい'], ['愛して', '欲しい'], ['以為', '會一直'], ['ただ', 'たゆたふ'], ['揺られ', 'たゆたふ'], ['呑み込まれて', 'いく'], ['きもちがいい', 'こと'], ['正直', '無駄']];

/** 幾個全形字寬 (半形算半個) */
const wide = (s: string) => [...s].reduce((n, c) => n + (c < '\u2000' ? .5 : 1), 0);
/** 每一段結束在第幾個字 */
const ends = (parts: string[]) => { let n = 0; return parts.map(s => n += s.length); };
/** h 平假名、k 片假名、c 漢字、x 其他 */
const kind = (c: string) => /[ぁ-ん]/u.test(c) ? 'h' : /[ァ-ヶー]/u.test(c) ? 'k' : /\p{Script=Han}/u.test(c) ? 'c' : 'x';

/** 先把整句拆好, 再一個一個問: 第 i 個字前面可不可以折 */
function joints(text: string, { words, tail }: Rule): (i: number) => boolean {
  const parts = [...words.segment(text)].map(s => s.segment), at = ends(['', ...parts]);
  const next = new Map(at.map((n, i) => [n, parts[i] ?? ''])), prev = new Map(at.map((n, i) => [n, parts[i - 1] ?? '']));      // 從那裡開始的詞、在那裡結束的詞
  const kept = KEEP.flatMap(k => [...text.matchAll(new RegExp(k.replace(/[()]/g, '\\$&'), 'gu'))].map(m => [m.index, m.index + k.length]));
  return i => {
    if (!(i > 0 && i < text.length && next.has(i)) || kept.some(([a, b]) => a < i && i < b)) return false;
    const a = text.slice(0, i), b = text.slice(i);
    return !(tail.test(next.get(i)!) && !/^さ[せれ]/u.test(b)) && !NO_START.test(b) && !NO_END.test(a) && !/^[こそあど]の$/u.test(prev.get(i)!)
      && !(/\d$/u.test(a) && 'hc'.includes(kind(b[0]))) && !(/[てで]$/u.test(a) && AUX.test(b));
  };
}

/** 自己就放不下一行的詞組再切開: 離中間最近的交界, 字的種類有變的 (片假名接漢字) 優先 */
function halve(text: string, from: number, to: number, max: number, ok: (i: number) => boolean): number[] {
  const s = text.slice(from, to);
  if (Math.max(...s.split(' ').map(wide)) <= max) return [];
  const far = (i: number) => Math.abs(wide(text.slice(from, i)) - wide(s) / 2) + (kind(text[i]) !== 'h' && kind(text[i - 1]) !== kind(text[i]) ? 0 : 2.5);
  const at = Array.from({ length: to - from - 1 }, (_, i) => from + 1 + i).filter(ok).sort((a, b) => far(a) - far(b))[0];
  return at ? [at, ...halve(text, from, at, max, ok), ...halve(text, at, to, max, ok)] : [];
}

/** 一定是交界的地方: 標點後面、英文或片假名的詞接漢字 */
const SURE = /(?<=[、。，！？!?…])(?=.)|(?<=[a-z]|[ァ-ヶー]{3})(?=\p{Script=Han})/giu;

/** 一句日文 / 中文, 在可以折的地方加上記號。max = 一行放得下幾個全形字 */
export function phrase(text: string, lang: Lang, max = LANG[lang].max): string {
  const rule = LANG[lang];
  if (wide(text) <= max) return text;
  const ok = joints(text, rule), sorted = (q: number[]) => [...new Set(q)].sort((a, b) => a - b);
  const also = ALSO.flatMap(([a, b]) => text.includes(a + b) ? [text.indexOf(a + b) + a.length] : []);
  const at = sorted([...[...ends(rule.by.parse(text)), ...[...text.matchAll(SURE)].map(m => m.index)].filter(ok), ...also]);
  const all = sorted([...at, ...[...at, text.length].flatMap((to, i) => halve(text, at[i - 1] ?? 0, to, max, ok))]);
  return [0, ...all].map((a, i) => text.slice(a, all[i])).join(BREAK);
}

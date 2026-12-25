/** 未完 Live 實際要播的段落 (planOf, 跟播放器同一份) 印成 JSON: node plan.mjs → [{ id, title, need, ref, lines, wait, segs }] */
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { partialSongs, planOf, partialSummary, playable } = await import(pathToFileURL(join(root, 'src/lib/partialLive.ts')).href);
const J = p => JSON.parse(readFileSync(join(root, p), 'utf8'));
process.stdout.write(JSON.stringify(partialSongs(J('src/data/full_live.json').songs, J('src/data/partial_live.json').songs).filter(playable)
  .map(s => ({ ...partialSummary(s), id: s.id, title: s.title, ref: s.ref, lines: s.lines, wait: s.wait, segs: planOf(s) }))));

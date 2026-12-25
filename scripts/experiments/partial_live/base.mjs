/** 未完 Live 現在的排法 (partialBase) 印成 JSON, 給這個資料夾的 python 用。素材 = src/data/full_live.json + partial_live.json
 *  node base.mjs [歌…] → [{ id, title, need, segs: [{ v, from, to, start, end, studio }] }] */
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { partialSongs, partialBase } = await import(pathToFileURL(join(root, 'src/lib/partialLive.ts')).href);
const J = p => JSON.parse(readFileSync(join(root, p), 'utf8'));
const only = process.argv.slice(2);
const out = partialSongs(J('src/data/full_live.json').songs, J('src/data/partial_live.json').songs)
  .filter(s => s.ref && (!only.length || only.includes(s.id)))
  .map(s => ({ id: s.id, title: s.title, need: s.need, segs: partialBase(s).map(g => g.gap ? g : { v: g.v, from: g.from, to: g.to, start: g.start, end: g.end, studio: !!g.studio }) }));
process.stdout.write(JSON.stringify(out));

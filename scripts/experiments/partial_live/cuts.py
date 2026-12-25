"""排法用到的現場片段: 量人聲切點, 找出頭尾沒拍全的句子 → data/partial_live_vocals.json (跟完整 Live 的 vo / vt 同一種量法)

頭尾沒拍全 = 影片從句子中間開始 / 唱到一半就結束 (影片那一刻人聲還在唱, 而且錄音室版時間軸上這句還沒唱完): 那支不唱那句 (no), 免得掉字。
排法會因為新的切點換別支影片, 所以量到沒有新影片為止。

    python cuts.py [歌…]
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / 'scripts')); sys.path.insert(0, str(ROOT / 'scripts/experiments/live_timeline'))
import full_live_vocals as V
import tmap
CACHE = Path.home() / 'nca-audio-cache'
VOC = ROOT / 'data' / 'partial_live_vocals.json'
TL = ROOT / 'data' / 'partial_live_timeline.json'
SONGS = json.loads((HERE / 'songs.json').read_text(encoding='utf-8'))
HEAD, TAIL = 0.15, 0.20            # 少掉的頭 / 尾超過幾秒才算沒拍全

def J(p, d): return json.loads(p.read_text(encoding='utf-8')) if p.exists() else d
def save(p, x): p.write_text(json.dumps(x, ensure_ascii=False, indent=1, default=float) + '\n', encoding='utf-8')
DOC = '未完 Live 的接法 (scripts/experiments/partial_live 產生, 不要手改)。欄位說明見 src/lib/partialLive.ts 的 PLExtra / PLTimeline。'
def save_tl(tl):
    """每段一行, 差異才看得懂"""
    D = lambda x: json.dumps(x, ensure_ascii=False, separators=(',', ':'), default=float)
    out = ['{', f'  "_doc": {json.dumps(DOC, ensure_ascii=False)},', '  "songs": {']; ids = sorted(tl['songs'])
    for k, sid in enumerate(ids):
        s = tl['songs'][sid]; rows = [f'      "{f}": {D(s[f])}' for f in ('ref', 'at', 'wait', 'no', 'base', 'src') if s.get(f)]
        if s.get('segs'): rows.append('      "segs": [\n' + ',\n'.join('        ' + D(g) for g in s['segs']) + '\n      ]')
        out += [f'    {json.dumps(sid)}: {{', ',\n'.join(rows), '    }' + (',' if k < len(ids) - 1 else '')]
    TL.write_text('\n'.join(out + ['  }', '}']) + '\n', encoding='utf-8')
def rebuild(): subprocess.run([sys.executable, str(ROOT / 'scripts' / 'build_full_live.py')], check=True, capture_output=True)
def base(ids): return json.loads(subprocess.run(['node', str(HERE / 'base.mjs'), *ids], check=True, capture_output=True, text=True).stdout)

def main():
    ids = [f'nishina-{x}' for x in sys.argv[1:]] or list(SONGS)
    fl = {s['id']: s for s in J(ROOT / 'src/data/full_live.json', {})['songs']}
    lyr = V.AA.load_songs(); voc = J(VOC, {}); tl = J(TL, {'songs': {}})
    for sid in ids:
        L = J(HERE / 'lines' / f'{sid}.json', None); s = SONGS[sid]
        t = tl['songs'].setdefault(sid, {})
        t['ref'] = {'v': s['ref'], 'title': s['title'], 'dur': s['dur'], 's': max(0.0, L['sound'][0] - 0.1), 'e': L['sound'][1]}
        t['at'] = [x['on'] for x in L['lines']]; t['wait'] = L['wait']; t['no'] = {}
        t['ref']['s'] = round(t['ref']['s'], 2)
    save_tl(tl); save(VOC, voc); rebuild()
    maps = {sid: J(HERE / 'map' / f'{sid}.json', None) for sid in ids}
    done = set()
    for rnd in range(12):
        todo = [(b['id'], v) for b in base(ids) for v in dict.fromkeys(g['v'] for g in b['segs'] if not g.get('gap') and not g['studio']) if (b['id'], v) not in done]
        if not todo: break
        for sid, v in todo:
            done.add((sid, v)); song = fl[sid]; x = next(x for x in song['shorts'] if x['v'] == v); path = CACHE / f'{v}.m4a'
            if v not in voc.get(sid, {}):
                Ls = V.line_lengths(song, lyr[sid]); last = max(k for k, _ in x['am'])
                r = V.measure(x, Ls[last], last == len(Ls) - 1, path, lines_ja=[l['ja'] for l in song['lines']])
                voc.setdefault(sid, {})[v] = {**r, 'sep': 'htdemucs'}
            r = voc[sid][v]
            # 頭尾有沒有拍全: 影片的頭尾換算到錄音室版的時間, 跟那句的起訖比
            c = maps[sid]['clips'].get(v); L = J(HERE / 'lines' / f'{sid}.json', None)['lines']; no = []; note = []
            if c:
                ct, st, _ = tmap.build(c, tmap.song_slope({k: q for k, q in maps[sid]['clips'].items() if q['live']}))
                S = lambda t: float(np.interp(t, ct, st)) if ct[0] <= t <= ct[-1] else float(st[0] + t - ct[0] if t < ct[0] else st[-1] + t - ct[-1])
                db, _ = V.vocal_db(path); dur = len(db) / V.FPS; am = dict(x['am']); fi, la = min(am), max(am)
                f_on = next((o for o in r['on'] if o[0] == fi), None)
                if am[fi] < 0.6 and L[fi] and (db[:12] > V.VOICED_DB).mean() > 0.6:
                    lost = S(0.0) - L[fi]['on']
                    if lost > HEAD: no.append(fi); note.append(f'第 {fi + 1} 句少了頭 {lost:.2f} 秒')
                if L[la] and (db[-25:-8] > V.VOICED_DB).mean() > 0.6:
                    lost = L[la]['off'] - S(dur - 0.12)
                    if lost > TAIL: no.append(la); note.append(f'第 {la + 1} 句少了尾 {lost:.2f} 秒')
            else: note.append('沒有對位')
            if no: tl['songs'][sid]['no'][v] = sorted(set(no))
            print(sid[8:], v, f"起音 {len(r['on'])}/{len(x['am'])} 尾 {r.get('tail')}", ' '.join(note), flush=True)
        save(VOC, voc); save_tl(tl); rebuild()
    for b in base(ids):
        print('==', b['id'][8:], ' '.join(f"{'缺' if g.get('gap') else '錄' if g['studio'] else g['v']}:{g['from'] + 1}-{g['to'] + 1}" for g in b['segs']), flush=True)

if __name__ == '__main__': main()

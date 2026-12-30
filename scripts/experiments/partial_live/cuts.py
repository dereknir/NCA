"""每支現場片段: 量人聲切點 (跟完整 Live 的 vo / vt 同一種量法), 找出頭尾沒拍全的句子 → cuts/<歌>.json; 也把錄音室版和每句的時間寫進資料

頭尾沒拍全 = 影片從句子中間開始 / 唱到一半就結束 (影片那一刻人聲還在唱, 而且照錄音室版的時間軸這句還沒唱完): 那支不唱那句 (no), 免得掉字。

    python cuts.py [歌…]
"""
import contextlib, fcntl, json, subprocess, sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
import full_live_vocals as V
import align as AL
CACHE = Path.home() / 'nca-audio-cache'
OUT = HERE / 'cuts'; OUT.mkdir(exist_ok=True)
VOC = ROOT / 'data' / 'partial_live_vocals.json'
TL = ROOT / 'data' / 'partial_live_timeline.json'
SONGS = json.loads((HERE / 'songs.json').read_text(encoding='utf-8'))
READY = [k for k, s in SONGS.items() if not s.get('align')]      # align = 還差太多, 先只對位
HEAD, TAIL = 0.15, 0.20            # 少掉的頭 / 尾超過幾秒才算沒拍全
DOC = '留席 (還湊不齊的歌) 的接法 (scripts/experiments/partial_live 產生, 不要手改)。欄位說明見 src/lib/partialLive.ts 的 PLExtra / PLTimeline。'

def J(p, d): return json.loads(p.read_text(encoding='utf-8')) if p.exists() else d
def D(x): return json.dumps(x, ensure_ascii=False, separators=(',', ':'), default=float)
def save(p, x):
    """{歌: {影片: …}}: 一支影片一行"""
    p.write_text('{\n' + ',\n'.join(f' {json.dumps(s)}: {{\n' + ',\n'.join(f'  {json.dumps(v)}: {D(c)}' for v, c in q.items()) + '\n }' for s, q in sorted(x.items())) + '\n}\n', encoding='utf-8')
def save_tl(tl):
    """每段一行, 差異才看得懂"""
    out = ['{', f'  "_doc": {json.dumps(DOC, ensure_ascii=False)},', '  "songs": {']; ids = sorted(tl['songs'])
    for k, sid in enumerate(ids):
        s = tl['songs'][sid]; rows = [f'      "{f}": {D(s[f])}' for f in ('hold', 'rate', 'ref', 'at', 'wait', 'no', 'known', 'base', 'src') if s.get(f)]
        if s.get('segs'): rows.append('      "segs": [\n' + ',\n'.join('        ' + D(g) for g in s['segs']) + '\n      ]')
        out += [f'    {json.dumps(sid)}: {{', ',\n'.join(rows), '    }' + (',' if k < len(ids) - 1 else '')]
    TL.write_text('\n'.join(out + ['  }', '}']) + '\n', encoding='utf-8')
@contextlib.contextmanager
def lock():
    """好幾首分開跑的時候, 輪流改 data/ 的檔案"""
    with open(OUT / '.lock', 'w') as f:
        fcntl.flock(f, fcntl.LOCK_EX); yield
def rebuild(): subprocess.run([sys.executable, str(ROOT / 'scripts' / 'build_full_live.py')], check=True, capture_output=True)
def measured(sid): return J(OUT / f'{sid}.json', {'cut': {}, 'no': {}})

def main():
    ids = [f'nishina-{x}' for x in sys.argv[1:]] or READY
    fl = {s['id']: s for s in J(ROOT / 'src/data/full_live.json', {})['songs']}; lyr = V.AA.load_songs()
    for sid in ids:
        song = fl[sid]; LI = J(HERE / 'lines' / f'{sid}.json', None); L = LI['lines']; m = J(HERE / 'map' / f'{sid}.json', None); M = measured(sid); M['no'] = {}; notes = []
        Ls = V.line_lengths(song, lyr[sid]); slope = AL.slope_of(m['clips'])
        for x in song['shorts']:
            v = x['v']; path = CACHE / f'{v}.m4a'
            if not x['live'] or x.get('long') or v not in m['clips']: continue
            if v not in M['cut']:
                last = max(k for k, _ in x['am']); r = V.measure(x, Ls[last], last == len(Ls) - 1, path, lines_ja=[l['ja'] for l in song['lines']]); M['cut'][v] = r
            ct, st, _ = AL.timeline(m['clips'][v], slope); db, _ = V.vocal_db(path); dur = len(db) / V.FPS; am = dict(x['am']); fi, la = min(am), max(am); no = []
            S = lambda t: float(np.interp(t, ct, st)) if ct[0] <= t <= ct[-1] else float(st[0] + t - ct[0] if t < ct[0] else st[-1] + t - ct[-1])
            if am[fi] < 0.6 and L[fi] and (db[:12] > V.VOICED_DB).mean() > 0.6 and S(0.0) - L[fi]['on'] > HEAD: no.append(fi); notes.append(f"{v} 第 {fi + 1} 句少頭 {S(0.0) - L[fi]['on']:.2f}")
            if L[la] and (db[-25:-8] > V.VOICED_DB).mean() > 0.6 and L[la]['off'] - S(dur - 0.12) > TAIL: no.append(la); notes.append(f"{v} 第 {la + 1} 句少尾 {L[la]['off'] - S(dur - 0.12):.2f}")
            if no: M['no'][v] = sorted(set(no))
        (OUT / f'{sid}.json').write_text(json.dumps(M, ensure_ascii=False, default=float), encoding='utf-8')
        s = SONGS[sid]
        with lock():
            tl = J(TL, {'songs': {}}); t = tl['songs'].setdefault(sid, {})
            t['ref'] = {'v': s['ref'], 'title': s['title'], 'dur': s['dur'], 's': round(s.get('from', max(0.0, LI['sound'][0] - 0.1)), 2), 'e': round(s.get('to', LI['sound'][1]), 2)}
            t['at'] = [x['on'] for x in L]; t['wait'] = LI['wait']; t['no'] = M['no']
            save_tl(tl); rebuild()
        print(sid[8:].ljust(24), f"量過 {len(M['cut'])} 支 | 頭尾沒拍全: {'；'.join(notes) or '無'}", flush=True)

if __name__ == '__main__': main()

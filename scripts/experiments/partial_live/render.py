"""照網站實際要播的段落 (plan.mjs) 接成整首音檔, 本機試聽用: 秒數、重疊、空白、每段的音量都跟網站一樣 (YouTube 自己會調的音量也算進去)

    python render.py <輸出資料夾> [歌…]     → <歌>.m4a + <歌>.json (每段從第幾秒開始); 音檔只放本機
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
import loudness as LD
HERE = Path(__file__).parent; SR = LD.SR
def plans(): return json.loads(subprocess.run(['node', str(HERE / 'plan.mjs')], check=True, capture_output=True, text=True).stdout)

def cut(v, a, b, rate=1.0):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', f'{max(0, a):.3f}', '-t', f'{b - max(0, a):.3f}', '-i', str(LD.path(v)), *([] if rate == 1 else ['-af', f'atempo={rate}']), '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()

def render(p, out):
    y = np.zeros((0, 2), np.float32); marks = []; f = int(SR * 0.012)
    for i, s in enumerate(p['segs']):
        r = s.get('rate', 1.0); x = cut(s['v'], s['start'], s['end'], r) * 10 ** (LD.norm(s['v']) / 20) * s.get('gain', 1.0)
        n = int(round(s.get('xf', 0) * SR)) if i else 0
        if s.get('pause'): y[-f:] *= np.linspace(1, 0, f)[:, None]; x[:f] *= np.linspace(0, 1, f)[:, None]; y = np.concatenate([y, np.zeros((int(s['pause'] * SR), 2), np.float32)])
        at = (len(y) - n / 2) / SR
        if n:
            w = np.linspace(0, 1, n)[:, None]; y[-n:] = y[-n:] * np.cos(w * np.pi / 2) + x[:n] * np.sin(w * np.pi / 2); y = np.concatenate([y, x[n:]])
        else: y = np.concatenate([y, x])
        marks.append({'t': round(at, 2), 'v': s['v'], 's': s['start'], 'e': s['end'], 'studio': bool(s.get('studio')), 'fill': s.get('fill'), 'from': s['from'], 'to': s['to'], 'gain': s.get('gain', 1), 'xf': s.get('xf', 0),
                      'cues': [[l, round(at + n / 2 / SR + (t - s['start']) / r, 2)] for l, t in s['cues']]})
    k = min(len(y), int(SR * 0.6)); y[-k:] *= np.linspace(1, 0, k)[:, None]
    pk = float(np.abs(y).max()); y = y * min(1.0, 0.98 / pk)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', str(out / f"{p['id']}.m4a")], input=y.astype(np.float32).tobytes(), check=True)
    (out / f"{p['id']}.json").write_text(json.dumps({'len': round(len(y) / SR, 2), 'marks': marks}, ensure_ascii=False), encoding='utf-8')
    print(p['title'], f'{len(y) / SR:.1f}s', len(marks), '段', flush=True)

if __name__ == '__main__':
    out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True); only = sys.argv[2:]
    for p in plans():
        if not only or p['id'][8:] in only: render(p, out)

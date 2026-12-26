"""沒有人工時間的句子, 用語音辨識再聽一次錄音室版 (人聲軌) → lines/<歌>.asr.json: [[秒, 字], …]

line_times.py 拿來核對 MMS 對出來的時間: 差很多而且字對得上的時候, 用聽到的那個時間。先跑過一次 line_times.py 才知道要聽哪一段。

    python hear.py [歌…]
"""
import json, sys
from pathlib import Path
import numpy as np
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parents[2] / 'scripts'))
import full_live_vocals as V
import align as AL

if __name__ == '__main__':
    from faster_whisper import WhisperModel
    W = WhisperModel('large-v3', device='cpu', compute_type='int8', cpu_threads=8)
    for sid in ([f'nishina-{x}' for x in sys.argv[1:]] or list(AL.SONGS)):
        q = json.loads((HERE / 'lines' / f'{sid}.json').read_text(encoding='utf-8')); L = q['lines']; w = q['wait']; y = V.stem16(AL.src(q['ref']))[0]; y = y / (np.sqrt((y ** 2).mean()) + 1e-6) * 0.05; out = []; i = 0
        while i < len(w):
            j = i
            while j + 1 < len(w) and w[j + 1] == w[j] + 1: j += 1
            a = max(0.0, (L[w[i] - 1]['on'] if w[i] else q['sound'][0]) - 0.5); b = (L[w[j] + 1]['off'] if w[j] + 1 < len(L) else q['sound'][1]) + 0.5
            for s in W.transcribe(y[int(a * 16000):int(b * 16000)], language='ja', word_timestamps=True, condition_on_previous_text=False, beam_size=5)[0]:
                out += [[round(x.start + a, 2), x.word] for x in s.words]
            i = j + 1
        (HERE / 'lines' / f'{sid}.asr.json').write_text(json.dumps(out, ensure_ascii=False), encoding='utf-8'); print(sid[8:], len(out), ''.join(x for _, x in out)[:120], flush=True)

#!/usr/bin/env python3
"""
live_beats.py — 每一支現場影片一分鐘幾拍、第一拍在第幾秒 → data/live_beats.json

為什麼要: 完整 Live 和留席的觀眾席, 唱到的那個人會跟著拍子揮手 (src/lib/hallWave.ts)。手揮到底的那一刻要落在正在播的那一支影片的拍子上。

怎麼量: 兩種方法互相對, 對不上的不用。
  1. beat_this (分辨拍子的模型) 找出每一拍在第幾秒, 收成一條等距的尺 (一分鐘幾拍 + 第一拍在哪); 大部分的拍子要在尺的 0.07 秒內
  2. librosa 從音量突然變大的地方另外算: 速度要一樣 (差兩倍、一半不算錯), 尺上每一格的位置要真的有聲音打下去
同一首歌不同場的速度應該很接近: 先取整首的中間值。
  第一輪收不成尺的 (漏了幾拍、中間多打半拍), 照整首的速度再找一次; 還是有四分之一以上不在尺上, 就是真的忽快忽慢, 不用
  差兩倍的換算過來: 只抓到一半的, 中間各補一拍; 抓成兩倍的, 留下聲音比較大的那一半 (另一半也打在聲音上, 挑錯了手還是在拍子上)
  換算完還差 15% 以上的不用 (多半是抓到三連音)
  songs[歌].tempo   整首的速度: 沒量到、量不穩的影片照它揮, 只是不對拍
  songs[歌].at      {影片: [一分鐘幾拍, 第一拍在第幾秒]}   只有量得準的。長片的第一拍從這首歌開始的地方算
一首歌有好幾支卻只有一支量得準, 不知道對不對, 就不寫, 網站用自己的預設速度。
只讀 nca-audio-cache 裡有的音檔 (長片在 long/, 只量這首歌的那一段), 不下載; 量過的放在 nca-audio-cache/beats/, 重跑不用再量。
這台電腦沒有音檔的影片沿用原本量好的, 那首歌的速度也照原本的; 不再播的影片和歌才拿掉。
只寫 data/live_beats.json, 不碰標註。

環境: pip install beat_this librosa soundfile torch (跟其他腳本分開裝), 要有 ffmpeg
    python scripts/live_beats.py [--new] [--songs nishina-1999,...] [--jobs 3] [--cache 放量過的資料夾]
新加的短片: 每天更新的機器沒有音檔, 由 scripts/local_runner.py 補 (--new): 標註工具按「跑模型」的時候, 順便量上次以後審過的那幾支
"""
import argparse
import json
import os
import subprocess
import tempfile
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path
from zipfile import BadZipFile

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
AUDIO = Path(os.environ.get('LOCALAPPDATA') or Path.home()) / 'nca-audio-cache'
CACHE = AUDIO / 'beats'
OUT = ROOT / 'data' / 'live_beats.json'
SR, HOP = 22050, 256
NEAR = .07                                                  # 一拍離尺多遠還算在尺上 (秒)
FAR = .15                                                   # 跟整首的中間值差多少以內: 有的場次編得比較慢、比較快
HALF = {'4tve1XretCE'}                                      # 量到的差半拍: 前後兩半打下去的聲音一樣重, 跟唱同一段的其他場比開口的位置才知道
DOC = ('現場影片的拍子, scripts/live_beats.py 量的 (做法和取捨寫在那支腳本開頭), 不要手改。'
       'songs[歌].tempo 整首一分鐘幾拍; at[影片] = [一分鐘幾拍, 第一拍在第幾秒], 只有量得準的。')
_model = None


def videos() -> dict[str, dict[str, tuple[float, float] | None]]:
    """每首歌會播到的影片 → 要量哪一段: 短片整支 (None), 長片只量這首歌用到的地方 (前後多 8 秒)"""
    out = {}
    for s in json.loads((ROOT / 'src/data/full_live.json').read_text(encoding='utf-8'))['songs']:
        segs, out[s['id']] = (s.get('tl') or {}).get('segs', []), (here := {x['v']: None for x in s['shorts'] if not x.get('long')})
        used = [(x['v'], x['am'][0][1], x['end']) for x in s['shorts'] if x.get('long')] + [(g['v'], g['s'], g['e']) for g in segs if g['v'] not in here]
        for v in dict.fromkeys(u[0] for u in used):
            here[v] = max(0., min(a for w, a, _ in used if w == v) - 8), max(b for w, _, b in used if w == v) + 8
    return out


def name(sid: str, v: str, part) -> str:
    return f'{v}_{sid}' if part else v


def measure(job, cache: Path = CACHE):
    """一支影片: 每一拍在第幾秒、音量突然變大的程度 (一秒 86 格)、librosa 算的速度, 都從 part 的開頭算起。沒有音檔 → False"""
    sid, v, part = job
    hit, src = cache / f'{name(sid, v, part)}.npz', next((p for p in (AUDIO / f'{v}.m4a', AUDIO / 'long' / f'{v}.m4a') if p.exists()), None)
    if hit.exists() or not src:
        return hit.exists()
    import librosa
    import torch
    from beat_this.inference import File2Beats
    global _model
    if _model is None:
        torch.set_num_threads(3)
        _model = File2Beats(checkpoint_path='final0', device='cpu', dbn=False)
    a, b = part or (0., 420.)
    with tempfile.TemporaryDirectory() as d:
        wav = f'{d}/a.wav'
        try:
            subprocess.run(['ffmpeg', '-v', 'error', '-ss', f'{a:.3f}', '-t', f'{b - a:.3f}', '-i', str(src), '-vn', '-ac', '1', '-ar', str(SR), wav], check=True)
        except subprocess.CalledProcessError as e:          # 這支的音檔壞了: 跳過, 不擋其他的
            print(f'{v}: 音檔讀不出來, 跳過 (ffmpeg {e.returncode})')
            return False
        beats, _ = _model(wav)
        y, _ = librosa.load(wav, sr=SR)
    env = librosa.onset.onset_strength(y=librosa.effects.percussive(y), sr=SR, hop_length=HOP)
    tempo = float(np.atleast_1d(librosa.feature.tempo(onset_envelope=env, sr=SR, hop_length=HOP))[0])
    np.savez_compressed(hit, beats=np.asarray(beats, np.float32), env=env.astype(np.float16), tempo=tempo)
    return True


def load(f: Path):
    """量過的一支。存到一半被關掉留下的半個檔: 拿掉, 當成沒量過, 下次重量"""
    try:
        return np.load(f)
    except (BadZipFile, EOFError, ValueError):
        f.unlink()
        return None


def ruler(beats):
    """把一拍一拍收成等距的尺 → (一分鐘幾拍, 第一拍, 有幾成在尺上)"""
    gap = float(np.median(np.diff(beats)))
    n, first, on = np.concatenate([[0], np.cumsum(np.maximum(1, np.round(np.diff(beats) / gap)))]), 0., np.ones(len(beats), bool)
    for _ in range(6):
        gap, first = np.polyfit(n[on], beats[on], 1)
        off = np.abs(beats - (first + gap * n))
        on = off < max(NEAR, 1.5 * float(np.median(off)))
        if on.sum() < 8:
            return 60 / gap, first, 0.
    return 60 / gap, first, float((off < NEAR).mean())


def search(beats, near):
    """照整首的速度 (和它的一半、兩倍) 找一條最多拍子在上面的尺; 尺上也要有六成的格子真的有拍子, 不然是稀稀落落剛好碰到"""
    best, span = (near, 0., 0.), beats[-1] - beats[0]
    for mid in (near / 2, near, near * 2):
        for bpm in mid * np.exp(np.arange(-FAR, FAR, .02 / span)):
            gap = 60 / bpm
            first = np.angle(np.exp(2j * np.pi * beats / gap).mean()) / 2 / np.pi * gap
            k = np.round((beats - first) / gap)
            on = np.abs(beats - first - k * gap) < NEAR
            if on.mean() > best[2] and len(set(k[on])) > .6 * span / gap:
                best = bpm, first, float(on.mean())
    bpm, first, share = best
    if not share:
        return best
    k = np.round((beats - first) * bpm / 60)
    on = np.abs(beats - first - k * 60 / bpm) < NEAR
    gap, first = np.polyfit(k[on], beats[on], 1)
    return 60 / gap, first, share


def pulse(env, gap):
    """尺放在哪裡, 每一格上打下去的聲音最多: 一格分 24 份, 每一份的平均"""
    t = (np.arange(len(env)) * HOP / SR) / gap % 1
    return np.array([env[np.abs((t - k / 24 + .5) % 1 - .5) < .05].mean() for k in range(24)])


def octave(bpm, near):
    """差兩倍、一半的換到離 near 最近的那一個"""
    return min((bpm / 2, bpm, bpm * 2), key=lambda b: abs(np.log(b / near)))


def apart(a, b):
    return abs(np.log(octave(a, b) / b))


def judge(q, near=None):
    """→ (一分鐘幾拍, 第一拍, 為什麼不用)。能用的第三項是空的。near 整首的速度, 第一輪還不知道"""
    beats, env, other = q['beats'].astype(float), q['env'].astype(float), float(q['tempo'])
    if len(beats) < 12:
        return 0., 0., '拍子太少'
    bpm, first, share = ruler(beats)
    if share < .8 and near:
        bpm, first, share = search(beats, near)
        share += .05                                        # 速度已經知道了, 少一點也算
    if share < .8:
        return bpm, first, '速度不穩'
    if min(apart(other * k, bpm) for k in (1, 1.5, 1 / 1.5)) > .045:
        return bpm, first, '兩種方法的速度不一樣'
    p = pulse(env, 60 / bpm)
    here = p[[(round(first * bpm / 60 % 1 * 24) + d) % 24 for d in (-1, 0, 1, 2)]].max()
    if here < p.mean() * 1.15 or here < p.max() * .55:
        return bpm, first, '拍子上沒有聲音打下去'
    if near and apart(bpm, near) > FAR:
        return bpm, first, '跟這首歌其他場差太多'
    if near and octave(bpm, near) < bpm:                    # 每兩拍留一拍: 從第一拍還是第二拍開始, 打下去的聲音比較大
        p, k = pulse(env, 120 / bpm), round(first * bpm / 120 % 1 * 24)
        first += 60 / bpm * bool(p[k % 24] < p[(k + 12) % 24])
    return octave(bpm, near) if near else bpm, first, ''


def jobs_of(songs, old, new=False) -> list:
    """要量哪幾支 (同一支影片的同一段只量一次); new = 已經有拍子的跳過"""
    return list({name(s, v, part): (s, v, part) for s, vs in songs.items() for v, part in vs.items()
                 if not (new and v in old.get(s, {}).get('at', {}))}.values())


def main():
    a = argparse.ArgumentParser()
    a.add_argument('--songs', default='')
    a.add_argument('--new', action='store_true', help='只量還沒有拍子的')
    a.add_argument('--jobs', type=int, default=3)
    a.add_argument('--cache', type=Path, default=CACHE, help='量過的放哪')
    a = a.parse_args()
    songs = videos()
    if a.songs:
        songs = {k: songs[k] for k in a.songs.split(',')}
    a.cache.mkdir(parents=True, exist_ok=True)
    old = json.loads(OUT.read_text(encoding='utf-8'))['songs'] if OUT.exists() else {}
    with ProcessPoolExecutor(a.jobs) as ex:
        list(ex.map(partial(measure, cache=a.cache), jobs_of(songs, old, a.new), chunksize=4))
    out = {sid: x for sid, x in old.items() if a.songs and sid not in songs}
    why = Counter()
    for sid, vs in songs.items():
        got = {v: q for v, part in vs.items() if (f := a.cache / f'{name(sid, v, part)}.npz').exists() and (q := load(f))}
        good = [g[0] for g in map(judge, got.values()) if not g[2]]
        kept = {v: b for v, b in old.get(sid, {}).get('at', {}).items() if v in vs and v not in got}
        if good or kept:
            mid = old[sid]['tempo'] if kept else float(np.median([octave(b, np.median(good)) for b in good]))
            fin = {v: judge(q, mid) for v, q in got.items()}
            at = kept | {v: [round(b, 3), round((vs[v] or [0])[0] + (f + 30 / b * (v in HALF)) % (60 / b), 3)] for v, (b, f, no) in fin.items() if not no}
            why.update(no for *_, no in fin.values() if no)
            if len(at) >= min(2, len(got) + len(kept)):
                out[sid] = {'tempo': round(mid, 1), 'at': dict(sorted(at.items()))}
        print(f"{sid:36s} {out.get(sid, {}).get('tempo', '—'):>6} 量得準 {len(out.get(sid, {}).get('at', {}))}/{len(vs)}, 沒有音檔 {len(vs) - len(got)} (沿用 {len(kept)})")
    lines = ',\n'.join(f'    {json.dumps(k)}: {json.dumps(x, separators=(",", ":"))}' for k, x in sorted(out.items()))
    OUT.write_text(f'{{\n  "_doc": {json.dumps(DOC, ensure_ascii=False)},\n  "songs": {{\n{lines}\n  }}\n}}\n', encoding='utf-8', newline='\n')
    print(f"✓ data/live_beats.json: {len(out)} 首, {sum(len(x['at']) for x in out.values())} 支影片; 不用的: " + ', '.join(f'{w} {n}' for w, n in why.most_common()))


if __name__ == '__main__':
    main()

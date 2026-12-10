#!/usr/bin/env python3
"""
og_live_frames.py — 完整 Live 分享圖 (底片條) 每一格要用的畫面: 在那一段影片裡挑「有完整人臉」的一幀

本機跑 (要連 YouTube、要 opencv; CI 不跑這支):
    pip install opencv-python-headless
    python scripts/og_live_frames.py            只處理還沒挑過的段落
    python scripts/og_live_frames.py --retry    上次沒找到臉的也再找一次
    python scripts/og_live_frames.py --ids nishina-1999 …   只處理這幾首
跑完接著:  node scripts/og-pages.mjs full      (畫面有換的那幾張卡會重畫)

做法: 每一段用 yt-dlp 只下載那一段 (不是整支影片), 每半秒取一張, 用 YuNet 找人臉;
  臉框跟五個特徵點 (雙眼、鼻尖、兩個嘴角) 都在畫面內、臉寬至少佔畫面 7% 才算「完整人臉」,
  挑 信心 × 臉的大小 × 正面程度 最高的一張, 以臉為中心裁成底片格子的比例。
  找不到臉 (MV 插畫、全景遠拍、歌詞字卡) 的改用那一段裡最亮、對比最高的一幀 (index.json 記 src: frame),
  記 tried, 下次不再重找。

Writes: data/og_live_frames/<影片 id>_<開始秒數>.jpg、data/og_live_frames/index.json
暫存: og_cache/ (gitignored; 模型檔跟下載的影片片段)
"""
import argparse
import json
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRAMES = ROOT / "data" / "og_live_frames"
INDEX = FRAMES / "index.json"
CACHE = ROOT / "og_cache"
MODEL = CACHE / "face_detection_yunet_2023mar.onnx"
MODEL_URL = "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx"
ASPECT = 212 / 250        # 一格的寬高比, 跟 scripts/og-live.mjs 的 CELL 同一個數字
OUT_W, OUT_H = 424, 500   # 存檔尺寸 (顯示的 2 倍)
MIN_SCORE = 0.75          # 低於這個的常常是歌詞字卡、遠景被誤認
MIN_FACE = 0.07           # 臉寬至少佔畫面寬的比例
FPS = 2
DL_TIMEOUT = 150         # 一段影片最多下載這麼久 (秒)


def segments():
    out = subprocess.run(["node", "scripts/og-live.mjs", "--segments"], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    return json.loads(out)


def pick(frames, det, cv2):
    """回傳 (分數, 檔案, 臉框, 信心) 或 None"""
    best = None
    for f in frames:
        img = cv2.imread(str(f))
        if img is None:
            continue
        H, W = img.shape[:2]
        det.setInputSize((W, H))
        _, faces = det.detect(img)
        if faces is None:
            continue
        for fc in faces:
            x, y, w, h = fc[:4]
            score = float(fc[14])
            lm = fc[4:14].reshape(5, 2)
            if x < 0 or y < 0 or x + w > W or y + h > H:
                continue
            if (lm < 0).any() or (lm[:, 0] > W).any() or (lm[:, 1] > H).any():
                continue
            if w < W * MIN_FACE:
                continue
            eye = abs(lm[1, 0] - lm[0, 0]) / w          # 兩眼距離相對臉寬: 越正面越大
            sc = score * (w * h) ** 0.5 / W * (0.5 + min(eye, 0.5))
            if best is None or sc > best[0]:
                best = (sc, f, (x, y, w, h), score)
    return best


def brightest(frames, cv2):
    """沒有人臉時的替代: 亮度夠、對比最高的一幀 (太暗的舞台、全黑的轉場不要)"""
    best = None
    for f in frames:
        img = cv2.imread(str(f))
        if img is None:
            continue
        g = cv2.cvtColor(cv2.resize(img, (160, 90)), cv2.COLOR_BGR2GRAY)
        sc = float(g.std()) * min(1.0, float(g.mean()) / 40)
        if best is None or sc > best[0]:
            best = (sc, f)
    return best[1] if best else None


def crop(img, box, cv2):
    H, W = img.shape[:2]
    x, y, w, h = box
    ch = H
    cw = int(ch * ASPECT)
    if cw > W:
        cw = W
        ch = int(cw / ASPECT)
    cx, cy = x + w / 2, y + h / 2
    x0 = int(min(max(cx - cw / 2, 0), W - cw))
    y0 = int(min(max(cy - ch * 0.38, 0), H - ch))   # 臉放在上面三分之一左右
    return cv2.resize(img[y0:y0 + ch, x0:x0 + cw], (OUT_W, OUT_H), interpolation=cv2.INTER_AREA)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    ap.add_argument("--retry", action="store_true", help="上次沒找到臉的也再找一次")
    ap.add_argument("--ids", nargs="*", help="只處理這幾首歌")
    args = ap.parse_args()
    try:
        import cv2
    except ImportError:
        sys.exit("要先裝 opencv: pip install opencv-python-headless")
    # 跟這支同一個環境裡的 yt-dlp 優先 (版本跟 requirements 一致), 沒有才用系統的
    local = Path(sys.executable).parent / "yt-dlp"
    ytdlp = str(local) if local.exists() else shutil.which("yt-dlp")
    if not ytdlp:
        sys.exit("找不到 yt-dlp")

    FRAMES.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(exist_ok=True)
    if not MODEL.exists():
        urllib.request.urlretrieve(MODEL_URL, MODEL)
    det = cv2.FaceDetectorYN.create(str(MODEL), "", (320, 320), MIN_SCORE, 0.3, 50)
    index = json.loads(INDEX.read_text(encoding="utf-8")) if INDEX.exists() else {}

    todo, seen = [], set()
    for s in segments():
        if s["key"] in seen or (args.ids and s["id"] not in args.ids):
            continue
        seen.add(s["key"])
        e = index.get(s["key"], {})
        if e.get("src") == "face" and (FRAMES / f"{s['key']}.jpg").exists():
            continue
        if e.get("tried") and not args.retry:
            continue
        todo.append(s)
    print(f"要挑畫面的段落: {len(todo)}", flush=True)

    tmp = CACHE / "tmp"
    found = 0
    for n, s in enumerate(todo, 1):
        shutil.rmtree(tmp, ignore_errors=True)
        tmp.mkdir(parents=True)
        # 下載偶爾會卡住不動 (連線沒斷也沒資料): 一段最多等 DL_TIMEOUT 秒, 逾時就跳過, 下次再試
        err = ""
        try:
            r = subprocess.run(
                [ytdlp, "-q", "--no-warnings", "--socket-timeout", "20", "-f", "bv*[height<=1280][ext=mp4]/bv*[height<=1280]/b",
                 "--download-sections", f"*{max(0, s['start']):.1f}-{s['end']:.1f}", "-o", str(tmp / "seg.%(ext)s"),
                 f"https://www.youtube.com/watch?v={s['v']}"], capture_output=True, text=True, timeout=DL_TIMEOUT)
            err = (r.stderr or "").strip()[-80:]
        except subprocess.TimeoutExpired:
            err = f"超過 {DL_TIMEOUT} 秒"
        vids = [f for f in tmp.glob("seg.*") if f.suffix != ".part"]
        if not vids:
            print(f"[{n}/{len(todo)}] {s['id']} {s['key']}: 下載失敗 ({err})", flush=True)
            continue   # 不記 tried, 下次再試
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(vids[0]), "-vf", f"fps={FPS}", "-q:v", "2", str(tmp / "f-%04d.jpg")], check=False)
        frames = sorted(tmp.glob("f-*.jpg"))
        best = pick(frames, det, cv2)
        if best is None:
            # 沒有完整人臉 (MV 插畫、全景遠拍、歌詞字卡): 用這一段裡最亮、對比最高的一幀, 置中裁切。
            # 不用影片縮圖: 長影片的縮圖是整支影片的封面, 跟這一段無關
            f = brightest(frames, cv2)
            if f is None:
                index[s["key"]] = {**index.get(s["key"], {"src": "thumb"}), "tried": True}
                print(f"[{n}/{len(todo)}] {s['id']} {s['key']}: 沒有可用的畫面, 維持影片縮圖", flush=True)
            else:
                img = cv2.imread(str(f))
                H, W = img.shape[:2]
                cv2.imwrite(str(FRAMES / f"{s['key']}.jpg"), crop(img, (W / 2, H * 0.38, 0, 0), cv2), [cv2.IMWRITE_JPEG_QUALITY, 88])
                index[s["key"]] = {"src": "frame", "tried": True}
                print(f"[{n}/{len(todo)}] {s['id']} {s['key']}: {len(frames)} 幀裡沒有完整人臉, 改用最亮的一幀", flush=True)
        else:
            _, f, box, score = best
            cv2.imwrite(str(FRAMES / f"{s['key']}.jpg"), crop(cv2.imread(str(f)), box, cv2), [cv2.IMWRITE_JPEG_QUALITY, 88])
            index[s["key"]] = {"src": "face", "score": round(score, 2)}
            found += 1
            print(f"[{n}/{len(todo)}] {s['id']} {s['key']}: 人臉信心 {score:.2f}", flush=True)
        INDEX.write_text(json.dumps(dict(sorted(index.items())), indent=2) + "\n", encoding="utf-8")
    shutil.rmtree(tmp, ignore_errors=True)
    print(f"完成: {found} / {len(todo)} 段找到完整人臉")


if __name__ == "__main__":
    main()

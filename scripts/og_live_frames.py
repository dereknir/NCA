#!/usr/bin/env python3
"""
og_live_frames.py — 完整 Live 和留席分享圖 (底片條) 每一格要用的畫面: 在那一段影片裡挑「有完整人臉」的一幀

本機跑 (要連 YouTube、要 opencv; CI 不跑這支, 挑好的畫面也只留在本機, 不進 repo):
    pip install opencv-python-headless
    python scripts/og_live_frames.py            只處理還沒挑過的段落
    python scripts/og_live_frames.py --retry    上次沒找到臉的也再找一次
    python scripts/og_live_frames.py --ids nishina-1999 …   只處理這幾首
    python scripts/og_live_frames.py --check    不下載, 只列出現有的畫面裡太暗、有黑邊的 (後面是它們的 key)
    python scripts/og_live_frames.py --keys fbO_LaVBwEk_0 …   指定的這幾格重挑, 不管之前挑過沒有
                                                              後面加 @秒數 就用影片那一秒的畫面 (挑出來的不好時自己指定)
跑完接著:  node scripts/og-live.mjs full      (畫面有換的那幾張卡會重畫, 再 commit public/og/live-full/ 跟 data/og_live_cards.json)
           node scripts/og-live.mjs partial   (留席的: public/og/live-partial/ 跟 data/og_live_partial_cards.json)

做法: 每一段用 yt-dlp 只下載那一段 (不是整支影片), 每半秒取一張, 用 YuNet 找人臉;
  臉框跟五個特徵點 (雙眼、鼻尖、兩個嘴角) 都在畫面內、臉寬至少佔畫面 7% 才算「完整人臉」,
  挑 信心 × 臉的大小 × 正面程度 最高的一張, 以臉為中心裁成底片格子的比例。
  橫式影片放進直式 short 會有上下黑邊 (有時印著歌詞): 先把黑邊切掉再找臉、再裁。
  裁好的那一格太暗 (縮成圖卡只剩一塊黑) 的不要, 往下找下一張; 整段都太暗就連前後各 30 秒一起找。
  找不到臉 (MV 插畫、全景遠拍、歌詞字卡) 的改用那一段裡最亮、對比最高的一幀 (index.json 記 src: frame),
  記 tried, 下次不再重找; 自己指定秒數的記 at, --retry 也不會動它。檔案不見了的都會重挑。
  連最亮的一幀都沒有 (整段全黑) 的記 src: thumb, 重畫分享圖時改抓影片縮圖。
  自動挑的不好 (閉眼、臉上壓著影片裡印的歌詞…) 就在 data/og_live_picks.json 寫「影片: [第幾秒, 左右, 上下, 高]」:
  裁哪一塊用整個畫面的比例寫, 左右 / 上下是那一塊的正中間。寫在那裡的一律照那個裁, 改了會重拿。
  留席還沒有現場的那幾格都是自己指定的, 寫在 data/og_live_faint.json (同一種寫法, 照順序一格一個)。

Writes: data/og_live_frames/<影片 id>_<開始秒數>.jpg、data/og_live_frames/index.json (gitignored)
暫存: og_cache/ (gitignored; 模型檔、下載的影片片段, clips/ 是指定秒數時整支下載的影片, 留著下次用)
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
PICKS = ROOT / "data" / "og_live_picks.json"
CACHE = ROOT / "og_cache"
CLIPS = CACHE / "clips"
MODEL = CACHE / "face_detection_yunet_2023mar.onnx"
MODEL_URL = "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx"
ASPECT = 212 / 250        # 一格的寬高比, 跟 scripts/og-live.mjs 的 CELL 同一個數字
OUT_W, OUT_H = 424, 500   # 存檔尺寸 (顯示的 2 倍)
MIN_SCORE = 0.75          # 低於這個的常常是歌詞字卡、遠景被誤認
MIN_FACE = 0.07           # 臉寬至少佔畫面寬的比例
MIN_LUMA = 28             # 裁好的一格平均亮度 (0-255) 至少要這麼亮
MAX_BLACK = 0.5           # 裁好的一格裡近黑的像素最多佔這麼多
BLACK = 16                # 灰階低於這個算近黑
TEXT_GAP = 0.05           # 黑邊上印的歌詞, 一行字最高佔畫面高的這麼多
WIDEN = 30                # 那一段整段都太暗的時候, 前後各多看幾秒 (同一支影片)
FPS = 2
DL_TIMEOUT = 150         # 一段影片最多下載這麼久 (秒)


def segments():
    out = subprocess.run(["node", "scripts/og-live.mjs", "--segments"], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    return json.loads(out)


def bars(gray):
    """上、下、左、右各有幾列 (行) 是黑邊"""
    H, W = gray.shape
    dark = gray < BLACK

    def run(black, gap):
        """從邊緣往裡, 全黑的列最遠連到哪; 中間不是全黑的 (歌詞的字) 連續不超過 gap 列就算還在黑邊裡"""
        end = 0
        for n in range(len(black)):
            if black[n]:
                end = n + 1
            elif n - end >= gap:
                break
        return end
    rows = dark.mean(axis=1) >= 0.95
    top, bottom = run(rows, int(H * TEXT_GAP)), run(rows[::-1], int(H * TEXT_GAP))
    if top + bottom >= H:
        return top, bottom, 0, 0
    cols = dark[top:H - bottom].mean(axis=0) >= 0.95     # 左右的黑邊沒有字
    return top, bottom, run(cols, 1), run(cols[::-1], 1)


def trim(img, cv2):
    """切掉黑邊; 剩不到三分之一的 (幾乎全黑的畫面) 回傳 None"""
    H, W = img.shape[:2]
    top, bottom, left, right = bars(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY))
    if H - top - bottom < H * 0.3 or W - left - right < W * 0.4:
        return None
    pad = 2      # 邊緣壓縮過會有一兩列半黑
    return img[top + pad * (top > 0):H - bottom - pad * (bottom > 0), left + pad * (left > 0):W - right - pad * (right > 0)]


def light(tile, cv2):
    """(平均亮度, 近黑的比例, 夠不夠亮)"""
    g = cv2.cvtColor(tile, cv2.COLOR_BGR2GRAY)
    mean, black = float(g.mean()), float((g < BLACK).mean())
    return mean, black, mean >= MIN_LUMA and black <= MAX_BLACK


def pick(frames, det, cv2, any_light=False):
    """有完整人臉、裁好之後夠亮的裡面分數最高的: 回傳 (裁好的圖, 信心) 或 None"""
    found = []
    for f in frames:
        img = cv2.imread(str(f))
        img = trim(img, cv2) if img is not None else None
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
            cx, cw = x + w / 2, min(W, H * ASPECT)      # 臉太靠邊, 裁好之後不在格子中間 (段落多的卡兩側還會再裁掉一點)
            off = abs(cx - min(max(cx, cw / 2), W - cw / 2)) / cw
            found.append((score * (w * h) ** 0.5 / W * (0.5 + min(eye, 0.5)) * (1 - min(1.5 * off, 0.7)), f, (x, y, w, h), score))
    for _, f, box, score in sorted(found, key=lambda c: -c[0]):
        tile = crop(trim(cv2.imread(str(f)), cv2), box, cv2)
        if any_light or light(tile, cv2)[2]:
            return tile, score
    return None


def brightest(frames, cv2):
    """沒有人臉時的替代: 亮度夠、對比最高的一幀, 置中裁好 (太暗的舞台、全黑的轉場不要)"""
    best = None
    for f in frames:
        img = cv2.imread(str(f))
        img = trim(img, cv2) if img is not None else None
        if img is None:
            continue
        H, W = img.shape[:2]
        tile = crop(img, (W / 2, H * 0.38, 0, 0), cv2)
        mean, black, _ = light(tile, cv2)
        g = cv2.cvtColor(cv2.resize(tile, (90, 106)), cv2.COLOR_BGR2GRAY)
        sc = float(g.std()) * min(1.0, mean / 40) * (1 - black)
        if best is None or sc > best[0]:
            best = (sc, tile)
    return best[1] if best else None


def check(cv2):
    """現有的畫面: 太暗的、還留著黑邊的列出來"""
    bad = {}
    for s in segments():
        f = FRAMES / f"{s['key']}.jpg"
        if s["key"] in bad or not f.exists():
            continue
        img = cv2.imread(str(f))
        g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        H, W = g.shape
        t, b, le, r = bars(g)
        mean, black, ok = light(img, cv2)
        why = ([] if ok else [f"太暗 (亮度 {mean:.0f}, 近黑 {black:.0%})"]) + \
              ([f"黑邊 上{t} 下{b} 左{le} 右{r}"] if max(t, b) > H * 0.03 or max(le, r) > W * 0.03 else [])
        if why:
            bad[s["key"]] = f"{s['id']} {s['key']}: {'; '.join(why)}"
    print("\n".join(bad.values()))
    print(f"要重挑的 {len(bad)} 格" + (": --keys " + " ".join(bad) if bad else ""))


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


def grab(ytdlp, tmp, v, start, end):
    """下載 start 到 end 那一段, 每秒取 FPS 張; 回傳 (畫面, 錯誤訊息)"""
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    # 下載偶爾會卡住不動 (連線沒斷也沒資料): 一段最多等 DL_TIMEOUT 秒, 逾時就跳過, 下次再試
    err = ""
    try:
        r = subprocess.run(
            [ytdlp, "-q", "--no-warnings", "--socket-timeout", "20", "-f", "bv*[height<=1280][ext=mp4]/bv*[height<=1280]/b",
             "--download-sections", f"*{start:.1f}-{end:.1f}", "-o", str(tmp / "seg.%(ext)s"),
             f"https://www.youtube.com/watch?v={v}"], capture_output=True, text=True, timeout=DL_TIMEOUT)
        err = (r.stderr or "").strip()[-80:]
    except subprocess.TimeoutExpired:
        err = f"超過 {DL_TIMEOUT} 秒"
    vids = [f for f in tmp.glob("seg.*") if f.suffix != ".part"]
    if vids:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(vids[0]), "-vf", f"fps={FPS}", "-q:v", "2", str(tmp / "f-%04d.jpg")], check=False)
    return sorted(tmp.glob("f-*.jpg")), err


def still(ytdlp, tmp, v, spot, cv2):
    """自己指定的那一塊: 整支下載 (shorts 都很小), 才拿得到剛好那一秒; 回傳 (裁好的圖, 錯誤訊息)"""
    sec, cx, cy, tall = spot
    vids = [CLIPS / f"{v}{ext}" for ext in (".mp4", ".webm", ".mkv") if (CLIPS / f"{v}{ext}").exists()]
    if not vids:
        shutil.rmtree(tmp, ignore_errors=True)
        tmp.mkdir(parents=True)
        CLIPS.mkdir(exist_ok=True)
        try:
            r = subprocess.run([ytdlp, "-q", "--no-warnings", "--socket-timeout", "20", "-f", "bv*[height<=1280][ext=mp4]/bv*[height<=1280]/b",
                                "-o", str(tmp / "all.%(ext)s"), f"https://www.youtube.com/watch?v={v}"], capture_output=True, text=True, timeout=DL_TIMEOUT)
        except subprocess.TimeoutExpired:
            return None, f"超過 {DL_TIMEOUT} 秒"
        vids = [f.replace(CLIPS / f"{v}{f.suffix}") for f in tmp.glob("all.*") if f.suffix != ".part"]
        if not vids:
            return None, (r.stderr or "").strip()[-80:]
    cap = cv2.VideoCapture(str(vids[0]))
    cap.set(cv2.CAP_PROP_POS_MSEC, sec * 1000)
    ok, img = cap.read()
    cap.release()
    if not ok:
        return None, f"沒有第 {sec} 秒"
    H, W = img.shape[:2]
    ch, half = tall * H, min(tall * H * ASPECT / 2, cx * W, (1 - cx) * W)      # 靠邊的就裁窄一點, 指定的那一點維持在正中間
    y = min(max(cy * H - ch / 2, 0), H - ch)
    return img[round(y):round(y + ch), round(cx * W - half):round(cx * W + half)], ""


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    ap.add_argument("--retry", action="store_true", help="上次沒找到臉的也再找一次")
    ap.add_argument("--ids", nargs="*", help="只處理這幾首歌")
    ap.add_argument("--keys", nargs="*", help="這幾格重挑, 不管之前挑過沒有")
    ap.add_argument("--check", action="store_true", help="只列出現有的畫面裡太暗、有黑邊的")
    args = ap.parse_args()
    try:
        import cv2
    except ImportError:
        sys.exit("要先裝 opencv: pip install opencv-python-headless")
    if args.check:
        check(cv2)
        return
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
    picks = json.loads(PICKS.read_text(encoding="utf-8"))

    at = dict(k.split("@") for k in args.keys or [] if "@" in k)     # 指定秒數的
    keys = {k.split("@")[0] for k in args.keys or []}
    todo, seen = [], set()
    for s in segments():
        if s["key"] in seen or (args.ids and s["id"] not in args.ids):
            continue
        seen.add(s["key"])
        s["spot"] = s.get("pick") or picks.get(s["v"])      # 自己指定的那一塊: 留席還沒有現場的一定有
        if keys:
            if s["key"] in keys:
                todo.append(s)
            continue
        e = index.get(s["key"], {})
        have = (FRAMES / f"{s['key']}.jpg").exists()
        if s["spot"]:
            if not have or e.get("pick") != s["spot"]:
                todo.append(s)
            continue
        if have and ("at" in e or e.get("src") == "face"):      # 自己指定過秒數的不重找
            continue
        if e.get("tried") and (have or e.get("src") == "thumb") and not args.retry:
            continue
        if "at" in e:      # 檔案不見了: 照上次指定的秒數再拿一次
            at[s["key"]] = e["at"]
        todo.append(s)
    print(f"要挑畫面的段落: {len(todo)}", flush=True)

    tmp = CACHE / "tmp"
    found = 0
    for n, s in enumerate(todo, 1):
        if s["spot"] and s["key"] not in at:
            tile, err = still(ytdlp, tmp, s["v"], s["spot"], cv2)
            if tile is None:
                print(f"[{n}/{len(todo)}] {s['id']} {s['key']}: 下載失敗 ({err})", flush=True)
                continue
            cv2.imwrite(str(FRAMES / f"{s['key']}.jpg"), tile, [cv2.IMWRITE_JPEG_QUALITY, 92])
            index[s["key"]] = {"src": "pick", "pick": s["spot"]}
            INDEX.write_text(json.dumps(dict(sorted(index.items())), indent=2) + "\n", encoding="utf-8")
            found += 1
            print(f"[{n}/{len(todo)}] {s['id']} {s['key']}: 指定的第 {s['spot'][0]} 秒", flush=True)
            continue
        if s["key"] in at:
            sec = float(at[s["key"]])
            frames, err = grab(ytdlp, tmp, s["v"], max(0, sec), sec + 1)
            frames = frames[:1]
            best = pick(frames, det, cv2, any_light=True)
        else:
            frames, err = grab(ytdlp, tmp, s["v"], max(0, s["start"]), s["end"])
            best = pick(frames, det, cv2)
            tile = brightest(frames, cv2) if frames and best is None else None
            if frames and best is None and (tile is None or not light(tile, cv2)[2]):
                frames, err = grab(ytdlp, tmp, s["v"], max(0, s["start"] - WIDEN), s["end"] + WIDEN)
                best = pick(frames, det, cv2)
        if not frames:
            print(f"[{n}/{len(todo)}] {s['id']} {s['key']}: 下載失敗 ({err})", flush=True)
            continue   # 不記 tried, 下次再試
        if best is None:
            # 沒有完整人臉 (MV 插畫、全景遠拍、歌詞字卡): 用這一段裡最亮、對比最高的一幀, 置中裁切。
            # 不用影片縮圖: 長影片的縮圖是整支影片的封面, 跟這一段無關
            tile = brightest(frames, cv2)
            if tile is None:
                index[s["key"]] = {**index.get(s["key"], {"src": "thumb"}), "tried": True}
                print(f"[{n}/{len(todo)}] {s['id']} {s['key']}: 沒有可用的畫面, 重畫分享圖時用影片縮圖", flush=True)
            else:
                cv2.imwrite(str(FRAMES / f"{s['key']}.jpg"), tile, [cv2.IMWRITE_JPEG_QUALITY, 88])
                index[s["key"]] = {"src": "frame", "tried": True}
                print(f"[{n}/{len(todo)}] {s['id']} {s['key']}: " + (f"用指定的 {at[s['key']]} 秒" if s["key"] in at
                      else f"{len(frames)} 幀裡沒有夠亮的完整人臉, 改用最亮的一幀"), flush=True)
        else:
            tile, score = best
            cv2.imwrite(str(FRAMES / f"{s['key']}.jpg"), tile, [cv2.IMWRITE_JPEG_QUALITY, 88])
            index[s["key"]] = {"src": "face", "score": round(score, 2)}
            found += 1
            print(f"[{n}/{len(todo)}] {s['id']} {s['key']}: 人臉信心 {score:.2f}", flush=True)
        if s["key"] in at:
            index[s["key"]]["at"] = float(at[s["key"]])
        INDEX.write_text(json.dumps(dict(sorted(index.items())), indent=2) + "\n", encoding="utf-8")
    shutil.rmtree(tmp, ignore_errors=True)
    print(f"完成: {found} / {len(todo)} 段有指定的畫面或完整人臉")


if __name__ == "__main__":
    main()

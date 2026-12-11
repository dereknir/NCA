"""精確對位的組法: 只用精確點本身連成折線 (片段秒 → 原版秒), 不再疊在粗對位上
(粗對位是 DTW 的階梯狀路徑, 會前後抖幾十毫秒; 之前把修正量加在它上面, 抖動就留在結果裡)"""
import numpy as np

def anchors(c):
    """→ (t, s) 精確點; 先丟掉離群的 (跟整條線差太多、跟前後的點差超過 60 ms)"""
    p = np.array(c['path'], float); f = np.array(c['fine'], float) if c.get('fine') else np.zeros((0, 3))
    if len(f) < 2: return np.zeros(0), np.zeros(0)
    t = f[:, 0]; s = np.interp(t, p[:, 0], p[:, 1]) + f[:, 1]
    a0 = c.get('aslope') or 1.0
    a, b = np.polyfit(t, s, 1) if t[-1] - t[0] >= 6 else (a0, float(np.median(s - a0 * t)))
    r = s - (a * t + b)
    keep = np.array([abs(r[i] - np.median(r[max(0, i - 2):i + 3])) <= 0.06 for i in range(len(r))])
    keep &= np.abs(r - np.median(r)) <= 0.35
    return t[keep], s[keep]

def song_slope(clips):
    v = []
    for c in clips.values():
        t, s = anchors(c)
        if len(t) >= 4 and t[-1] - t[0] >= 10: v.append(np.polyfit(t, s, 1)[0])
    return float(np.median(v)) if v else 1.0

def build(c, slope):
    """→ (ct, st, 精確點的時間)
    兩個精確點之間 (相隔 6.5 秒內): 直接連線; 離最近的精確點 3 秒內: 從那個點照歌的速度推;
    其他地方 (現場的編曲跟原版不一樣、對不到拍的段落, 例如拉長的尾奏): 退回粗對位 + 附近精確點的修正量"""
    p = np.array(c['path'], float)
    nom = np.maximum.accumulate(p[:, 1])
    t, s = anchors(c)
    if len(t) < 2:
        return p[:, 0], nom + np.arange(len(p)) * 1e-6, np.zeros(0)
    a = float(np.polyfit(t, s, 1)[0]) if t[-1] - t[0] >= 10 else (c.get('aslope') or slope)
    if not c.get('aslope'): a = min(max(a, slope - 0.01), slope + 0.01)
    lag = s - np.interp(t, p[:, 0], nom)
    grid = np.unique(np.concatenate([p[:, 0], t, [p[0, 0] - 20, p[-1, 0] + 20]]))
    def S_nom(x):
        if x < p[0, 0]: return nom[0] - (p[0, 0] - x)
        if x > p[-1, 0]: return nom[-1] + (x - p[-1, 0])
        return float(np.interp(x, p[:, 0], nom))
    out = np.empty(len(grid))
    for i, x in enumerate(grid):
        k = int(np.searchsorted(t, x))          # t[k-1] <= x < t[k]
        L = k - 1 if k > 0 else None; R = k if k < len(t) else None
        if L is not None and R is not None and t[R] - t[L] <= 6.5:
            out[i] = s[L] + (s[R] - s[L]) * (x - t[L]) / (t[R] - t[L])
            continue
        dL = x - t[L] if L is not None else 9e9; dR = t[R] - x if R is not None else 9e9
        if min(dL, dR) <= 4.1:
            j = L if dL <= dR else R
            out[i] = s[j] + a * (x - t[j])
        else:
            out[i] = S_nom(x) + float(np.interp(x, t, lag))
    return grid, np.maximum.accumulate(out) + np.arange(len(out)) * 1e-6, t

#!/usr/bin/env python3
"""
check_wording.py — 這個 repo 是公開的: 程式、註解、文件、頁面文字裡不寫站長的工作和私人環境。
擋下來的字眼見 BANNED; 歌詞、翻譯和從歌詞產生的資料檔 (歌裡本來就會唱「上班」) 不檢查, 「唱片公司」這類正常用法放行。

用法: python scripts/check_wording.py      (exit 0 = 沒有問題; check_sync.py 也會呼叫它, 所以 CI 會跑)
"""
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

BANNED = re.compile(
    r'(?<!唱片)(?<!經紀)(?<!製作)(?<!發行)公司'
    r'|上班|下班|老闆|辦公室|摸魚|午休'
    r'|美好金融|goodfinance|good\s*finance'
    r'|boss\s*key',
    re.I)

# 歌詞、翻譯、以及從歌詞產生的資料檔 (內容是歌和解說, 不是站長寫的程式說明)
SKIP_PREFIX = (
    'src/content/translations/', 'src/data/', 'data/', 'public/annotate/lyrics.json', 'public/kwic/',
    'public/star-map/', 'public/lyric-universe/', 'public/gacha/objects.json', 'public/live/', 'live/',
    'scripts/check_wording.py',
)
TEXT_EXT = {'.py', '.js', '.mjs', '.ts', '.astro', '.html', '.css', '.md', '.json', '.yml', '.yaml', '.txt', '.sh', '.toml', '.svg'}


def main() -> int:
    files = subprocess.run(['git', 'ls-files'], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split('\n')
    bad = []
    for f in files:
        if not f or f.startswith(SKIP_PREFIX) or Path(f).suffix.lower() not in TEXT_EXT:
            continue
        try:
            text = (ROOT / f).read_text(encoding='utf-8')
        except (UnicodeDecodeError, FileNotFoundError):
            continue
        for n, line in enumerate(text.split('\n'), 1):
            m = BANNED.search(line)
            if m:
                bad.append(f'{f}:{n}: 「{m.group(0)}」 {line.strip()[:80]}')
    if bad:
        print('✗ 公開 repo 不該出現的字眼 (站長的工作 / 私人環境):')
        for b in bad:
            print('   ' + b)
        return 1
    print('✓ 用字檢查通過')
    return 0


if __name__ == '__main__':
    sys.exit(main())

#!/usr/bin/env python3
"""Check commit messages against the repository format.

Format (Conventional Commits):

    <type>(<scope>): <summary>

    - <change>
    - <change>

- type: feat, fix, perf, test, docs, chore, refactor, style, ci, build, revert
- scope: optional, lowercase ASCII
- subject: at most 72 characters, no trailing period
- second line blank; body lines wrapped at 72 characters
- English, ASCII only. Song titles and text the site displays may keep
  their original script inside straight double quotes: "東京マーブル"
- no trailers that credit tools (Co-Authored-By, Generated with, ...)

Merge commits and git's default revert messages are skipped.

Usage:
    check_commit_msg.py FILE          # commit-msg hook: check one message file
    check_commit_msg.py --range A..B  # CI: check every commit in a range
"""
import hashlib
import re
import subprocess
import sys

TYPES = 'feat|fix|perf|test|docs|chore|refactor|style|ci|build|revert'
SUBJECT = re.compile(rf'^({TYPES})(\([a-z0-9][a-z0-9._/-]*\))?!?: \S.*$')
FORBIDDEN = re.compile(r'co-authored-by|generated with', re.I)
# a few more words the history must not contain, kept as sha256 prefixes
BLOCKED = {'c857d09db23e6822', 'c70eca6b0f88f44d'}
QUOTED = re.compile(r'"[^"\n]*"')
SKIP = re.compile(r'^(Merge |Revert ")')


def check(msg: str) -> list[str]:
    # git keeps comment lines in the file passed to the hook; they are not part of the message
    lines = [ln for ln in msg.replace('\r\n', '\n').split('\n') if not ln.startswith('#')]
    while lines and not lines[-1].strip():
        lines.pop()
    if not lines:
        return ['empty message']
    subj = lines[0]
    if SKIP.match(subj):
        return []
    errs = []
    if not SUBJECT.match(subj):
        errs.append('subject must be "<type>(<scope>): <summary>" with a lowercase ASCII scope; '
                    f'types: {TYPES.replace("|", ", ")}')
    if len(subj) > 72:
        errs.append(f'subject is {len(subj)} characters (max 72)')
    if subj.endswith('.'):
        errs.append('subject ends with a period')
    if len(lines) > 1 and lines[1].strip():
        errs.append('second line must be blank')
    for i, ln in enumerate(lines[2:], start=3):
        # a single long token (URL, path) may exceed the width
        if len(ln) > 72 and not re.search(r'\S{50,}', ln):
            errs.append(f'line {i} is {len(ln)} characters (wrap at 72)')
    text = '\n'.join(lines)
    bad = sorted({c for c in QUOTED.sub('""', text) if ord(c) > 0x7f})
    if bad:
        errs.append('non-ASCII outside double quotes: ' + ' '.join(bad[:12]) +
                    ' (write in English; quote song titles and on-site text)')
    m = FORBIDDEN.search(text)
    if m:
        errs.append(f'remove "{m.group(0)}"')
    for w in sorted(set(re.findall(r'[a-z]+', text.lower()))):
        if hashlib.sha256(w.encode()).hexdigest()[:16] in BLOCKED:
            errs.append(f'remove "{w}"')
    return errs


def git(*args: str) -> str:
    return subprocess.run(['git', *args], check=True, capture_output=True, text=True).stdout


def main() -> int:
    if len(sys.argv) == 3 and sys.argv[1] == '--range':
        shas = git('rev-list', '--no-merges', sys.argv[2]).split()
        failed = 0
        for sha in shas:
            errs = check(git('log', '-1', '--format=%B', sha))
            if errs:
                failed += 1
                print(f'{sha[:10]} {git("log", "-1", "--format=%s", sha).strip()[:70]}')
                for e in errs:
                    print(f'    - {e}')
        print(f'{len(shas)} commits checked, {failed} with problems')
        return 1 if failed else 0
    if len(sys.argv) == 2:
        with open(sys.argv[1], encoding='utf-8') as f:
            errs = check(f.read())
        if errs:
            print('Commit message rejected:', file=sys.stderr)
            for e in errs:
                print(f'  - {e}', file=sys.stderr)
            print('See scripts/check_commit_msg.py for the format.', file=sys.stderr)
            return 1
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == '__main__':
    sys.exit(main())

# -*- coding: utf-8 -*-
"""列出候选仓库的文件清单，寻找考研词库的准确文件名。"""
import json
import sys
import urllib.request

UA = {"User-Agent": "Mozilla/5.0", "Accept": "application/vnd.github+json"}


def fetch_json(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.loads(r.read().decode("utf-8", errors="replace"))


def main():
    repos = [
        ("mahavivo/english-wordlists", ""),
        ("KyleBing/english-vocabulary", ""),
    ]
    for repo, sub in repos:
        try:
            items = fetch_json(
                f"https://api.github.com/repos/{repo}/contents/{sub}")
            print("=" * 20, repo, "=" * 20, flush=True)
            for it in items:
                print(("  [DIR ] " if it["type"] == "dir" else "  [FILE] ") + it["name"], flush=True)
        except Exception as e:
            print(repo, "FAIL", repr(e)[:200], flush=True)


if __name__ == "__main__":
    main()

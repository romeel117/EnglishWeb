# -*- coding: utf-8 -*-
"""列出 KyleBing/english-vocabulary/json 目录内容，寻找考研词库。"""
import json
import urllib.request

UA = {"User-Agent": "Mozilla/5.0", "Accept": "application/vnd.github+json"}


def fetch_json(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.loads(r.read().decode("utf-8", errors="replace"))


def main():
    for sub in ["json", "full_line_jsonl", "full_line_tsv"]:
        try:
            items = fetch_json(
                f"https://api.github.com/repos/KyleBing/english-vocabulary/contents/{sub}")
            print("=" * 15, sub, "=" * 15, flush=True)
            for it in items:
                print(("  [DIR ] " if it["type"] == "dir" else "  [FILE] ") + it["name"], flush=True)
        except Exception as e:
            print(sub, "FAIL", repr(e)[:160], flush=True)


if __name__ == "__main__":
    main()

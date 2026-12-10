# -*- coding: utf-8 -*-
"""下载 rrrryf/japanese-learning 的 JLPT 词表与中文释义，并查看格式。"""
import gzip
import json
import os
import urllib.request

OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "data_raw"))
os.makedirs(OUT, exist_ok=True)
UA = {"User-Agent": "Mozilla/5.0"}
BASE = "https://cdn.jsdelivr.net/gh/rrrryf/japanese-learning@main/data/"
FILES = ["jlpt_words.jsonl.gz", "gloss_zh.jsonl.gz", "gloss_zh_extra.jsonl.gz"]


def fetch(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def main():
    for fn in FILES:
        try:
            data = fetch(BASE + fn)
            path = os.path.join(OUT, fn)
            with open(path, "wb") as f:
                f.write(data)
            print("OK", fn, len(data), "bytes", flush=True)
        except Exception as e:
            print("FAIL", fn, repr(e)[:160], flush=True)

    # 查看格式
    for fn in FILES:
        path = os.path.join(OUT, fn)
        if not os.path.exists(path):
            continue
        try:
            with gzip.open(path, "rt", encoding="utf-8") as f:
                lines = [next(f) for _ in range(3)]
            print("====", fn, "====", flush=True)
            for ln in lines:
                print(ln.strip()[:300], flush=True)
        except Exception as e:
            print(fn, "READ_FAIL", repr(e), flush=True)


if __name__ == "__main__":
    main()

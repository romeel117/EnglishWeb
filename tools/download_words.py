# -*- coding: utf-8 -*-
"""多源下载 CET4/CET6/考研 词库。

源优先级：
1. jsDelivr CDN（国内通常可达）
2. fastly.jsdelivr
3. ghproxy 镜像
4. raw.githubusercontent 直连
先用 jsDelivr 文件清单 API 找出准确的考研词库文件名。
"""
import json
import os
import sys
import urllib.request

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "data_raw"))
os.makedirs(OUT_DIR, exist_ok=True)

UA = {"User-Agent": "Mozilla/5.0"}


def fetch(url, timeout=25):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def fetch_text(url, timeout=25):
    return fetch(url, timeout).decode("utf-8", errors="replace")


def try_sources(path_templates, timeout=25):
    for url in path_templates:
        try:
            data = fetch(url, timeout)
            print("OK:", url, "bytes:", len(data), flush=True)
            return data
        except Exception as e:
            print("FAIL:", url, repr(e)[:160], flush=True)
    return None


def main():
    # 1) 获取仓库文件清单，确认考研词库文件名
    listing = None
    for api in [
        "https://data.jsdelivr.com/v1/package/gh/RealKai42/qwerty-learner@master/flat",
        "https://api.github.com/repos/RealKai42/qwerty-learner/contents/public/dicts",
    ]:
        try:
            text = fetch_text(api, timeout=30)
            print("LIST_OK:", api, flush=True)
            listing = text
            break
        except Exception as e:
            print("LIST_FAIL:", api, repr(e)[:160], flush=True)

    candidates = {}
    if listing:
        try:
            if "files" in listing:  # jsDelivr 格式
                files = [f["name"] for f in json.loads(listing)["files"]]
            else:  # github api 格式
                files = [f["name"] for f in json.loads(listing)]
            for f in files:
                fl = f.lower()
                if "cet4" in fl:
                    candidates.setdefault("cet4", []).append(f)
                if "cet6" in fl:
                    candidates.setdefault("cet6", []).append(f)
                if "kaoyan" in fl:
                    candidates.setdefault("kaoyan", []).append(f)
            print("CANDIDATES:", json.dumps(candidates, ensure_ascii=False), flush=True)
        except Exception as e:
            print("PARSE_FAIL", repr(e), flush=True)

    targets = {
        "cet4": candidates.get("cet4", []) or ["CET4_T.json"],
        "cet6": candidates.get("cet6", []) or ["CET6_T.json"],
        "kaoyan": candidates.get("kaoyan", []) or
                  ["KaoYan_T.json", "KaoYan_2022.json", "KaoYan.json"],
    }

    mirrors = [
        "https://cdn.jsdelivr.net/gh/RealKai42/qwerty-learner@master/public/dicts/{f}",
        "https://fastly.jsdelivr.net/gh/RealKai42/qwerty-learner@master/public/dicts/{f}",
        "https://gcore.jsdelivr.net/gh/RealKai42/qwerty-learner@master/public/dicts/{f}",
        "https://ghproxy.net/https://raw.githubusercontent.com/RealKai42/qwerty-learner/master/public/dicts/{f}",
        "https://gh-proxy.com/https://raw.githubusercontent.com/RealKai42/qwerty-learner/master/public/dicts/{f}",
        "https://raw.githubusercontent.com/RealKai42/qwerty-learner/master/public/dicts/{f}",
    ]

    ok_all = True
    for key, fnames in targets.items():
        saved = False
        for fname in fnames:
            urls = [m.format(f=fname) for m in mirrors]
            data = try_sources(urls)
            if data is None:
                continue
            try:
                parsed = json.loads(data.decode("utf-8"))
                if not isinstance(parsed, list) or not parsed:
                    print(key, "INVALID_SHAPE", flush=True)
                    continue
                with open(os.path.join(OUT_DIR, key + ".json"), "wb") as fh:
                    fh.write(data)
                print(key, "SAVED", fname, "entries:", len(parsed), flush=True)
                saved = True
                break
            except Exception as e:
                print(key, "BAD_JSON", repr(e), flush=True)
        if not saved:
            ok_all = False
            print(key, "ALL_FAILED", flush=True)

    print("RESULT:", "ALL_OK" if ok_all else "PARTIAL", flush=True)
    sys.exit(0 if ok_all else 2)


if __name__ == "__main__":
    main()

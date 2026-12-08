# -*- coding: utf-8 -*-
"""下载考研词库。

优先：qwerty-learner 的 KaoYan 系列（格式与 cet4/cet6 一致）
备选：KyleBing/english-vocabulary/json 目录下的「5-考研-顺序.json」
"""
import json
import os
import sys
import urllib.parse
import urllib.request

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "data_raw"))
os.makedirs(OUT_DIR, exist_ok=True)
UA = {"User-Agent": "Mozilla/5.0", "Accept": "application/vnd.github+json"}


def fetch(url, timeout=40):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def fetch_json(url, timeout=40):
    return json.loads(fetch(url, timeout).decode("utf-8", errors="replace"))


def main():
    # 1) 重试 qwerty-learner dicts 目录清单
    try:
        items = fetch_json(
            "https://api.github.com/repos/RealKai42/qwerty-learner/contents/public/dicts")
        for it in items:
            name = it.get("name", "")
            if "kaoyan" in name.lower():
                print("QWERTY_FOUND:", name, flush=True)
                urls = [
                    "https://cdn.jsdelivr.net/gh/RealKai42/qwerty-learner@master/public/dicts/" + name,
                    "https://fastly.jsdelivr.net/gh/RealKai42/qwerty-learner@master/public/dicts/" + name,
                ]
                for u in urls:
                    try:
                        data = fetch(u)
                        with open(os.path.join(OUT_DIR, "kaoyan.json"), "wb") as fh:
                            fh.write(data)
                        print("KAOYAN_SAVED qwerty:", name, len(json.loads(data.decode('utf-8'))), flush=True)
                        return 0
                    except Exception as e:
                        print("QWERTY_DL_FAIL:", u, repr(e)[:120], flush=True)
    except Exception as e:
        print("QWERTY_LIST_FAIL:", repr(e)[:160], flush=True)

    # 2) KyleBing json 目录
    try:
        items = fetch_json(
            "https://api.github.com/repos/KyleBing/english-vocabulary/contents/json")
        target = None
        for it in items:
            name = it.get("name", "")
            if "考研" in name or "kaoyan" in name.lower() or name.startswith("5-"):
                target = it
                print("KYLEBING_CANDIDATE:", name, flush=True)
        if target:
            dl = target.get("download_url") or ""
            urls = [
                "https://cdn.jsdelivr.net/gh/KyleBing/english-vocabulary@master/json/"
                + urllib.parse.quote(target["name"]),
                "https://fastly.jsdelivr.net/gh/KyleBing/english-vocabulary@master/json/"
                + urllib.parse.quote(target["name"]),
            ]
            if dl:
                urls.insert(0, dl)
            for u in urls:
                try:
                    data = fetch(u)
                    parsed = json.loads(data.decode("utf-8"))
                    with open(os.path.join(OUT_DIR, "kaoyan_raw.json"), "wb") as fh:
                        fh.write(data)
                    print("KAOYAN_SAVED kylebing:", target["name"],
                          "entries:", len(parsed) if isinstance(parsed, list) else "?", flush=True)
                    return 0
                except Exception as e:
                    print("KYLEBING_DL_FAIL:", u, repr(e)[:120], flush=True)
    except Exception as e:
        print("KYLEBING_LIST_FAIL:", repr(e)[:160], flush=True)

    print("KAOYAN_ALL_FAILED", flush=True)
    return 2


if __name__ == "__main__":
    sys.exit(main())

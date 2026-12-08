# -*- coding: utf-8 -*-
"""把 qwerty-learner 原始词库 JSON 转换为游戏用词库。

原始格式: [{"name": "abandon", "trans": ["v. 抛弃", "n. 放纵"], "usphone": "..."}]
目标格式: {"words": [{"word": "...", "meaning": "...", "phonetic": "..."}], "count": N}
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
RAW_DIR = os.path.join(HERE, "..", "data_raw")
OUT_DIR = os.path.join(HERE, "..", "data")

_TAG_RE = re.compile(r"[<\[（(【].*?[>\]）)】]")


def clean_meaning(trans_list):
    """合并并清理中文翻译。"""
    if not trans_list:
        return ""
    parts = []
    for t in trans_list:
        if not t or not isinstance(t, str):
            continue
        t = _TAG_RE.sub("", t).strip()
        t = re.sub(r"\s+", " ", t)
        if t and t not in parts:
            parts.append(t)
    return "；".join(parts[:2])  # 最多保留两条释义


def build(src_key, out_name):
    src = os.path.join(RAW_DIR, src_key + ".json")
    if not os.path.exists(src):
        print("MISSING", src, flush=True)
        return 0
    with open(src, "r", encoding="utf-8") as f:
        raw = json.load(f)
    words = []
    seen = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        word = (item.get("name") or "").strip()
        if not word or word in seen:
            continue
        word = re.sub(r"\s+", " ", word)
        if not re.match(r"^[A-Za-z][A-Za-z' .\-]*$", word):
            continue
        meaning = clean_meaning(item.get("trans") or [])
        if not meaning:
            continue
        phonetic = item.get("usphone") or item.get("ukphone") or ""
        seen.add(word)
        words.append({"word": word, "meaning": meaning, "phonetic": phonetic})
    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, out_name)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump({"words": words, "count": len(words)}, f, ensure_ascii=False)
    print(out_name, "entries:", len(words), flush=True)
    return len(words)


if __name__ == "__main__":
    n1 = build("cet4", "cet4.json")
    n2 = build("cet6", "cet6.json")
    n3 = build("kaoyan", "kaoyan.json")
    if n1 == 0 and n2 == 0 and n3 == 0:
        print("ALL_MISSING", flush=True)
        sys.exit(1)
    print("DONE", flush=True)

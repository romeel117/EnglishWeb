# -*- coding: utf-8 -*-
"""把 JLPT 词表与中文释义合并，生成 data/jp.json（游戏用日语词库）。"""
import gzip
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "..", "data_raw")
OUT = os.path.join(HERE, "..", "data", "jp.json")

LEVEL_ORDER = ["N5", "N4", "N3", "N2", "N1"]


def load_jsonl(path):
    with gzip.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                try:
                    yield json.loads(line)
                except json.JSONDecodeError:
                    continue


def valid_word(w):
    """保留含日文假名/汉字的词条，过滤纯符号、过长条目。"""
    if not w or len(w) > 20:
        return False
    return re.search(r"[\u3040-\u30ff\u3400-\u9fff]", w) is not None


def main():
    glosses = {}
    for fn in ["gloss_zh.jsonl.gz", "gloss_zh_extra.jsonl.gz"]:
        path = os.path.join(RAW, fn)
        if not os.path.exists(path):
            print("[warn] 缺少", fn, flush=True)
            continue
        for entry in load_jsonl(path):
            wf = (entry.get("word_form") or "").strip()
            g = (entry.get("gloss") or "").strip()
            if wf and g:
                glosses.setdefault(wf, [])
                if g not in glosses[wf]:
                    glosses[wf].append(g)

    by_level = {}
    seen = set()
    total = 0
    for entry in load_jsonl(os.path.join(RAW, "jlpt_words.jsonl.gz")):
        wf = (entry.get("word_form") or "").strip()
        level = (entry.get("level") or "N5").strip()
        if not valid_word(wf) or wf in seen:
            continue
        gs = glosses.get(wf)
        if not gs:
            continue
        meaning = "；".join(gs[:3])
        if not meaning:
            continue
        seen.add(wf)
        by_level.setdefault(level, []).append({
            "word": wf,
            "meaning": meaning,
            "phonetic": "",
        })
        total += 1

    words = []
    for lvl in LEVEL_ORDER:
        words.extend(by_level.get(lvl, []))

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"words": words, "count": len(words)}, f, ensure_ascii=False)
    print("jp.json entries:", len(words), flush=True)
    for lvl in LEVEL_ORDER:
        print(" ", lvl, len(by_level.get(lvl, [])), flush=True)


if __name__ == "__main__":
    main()

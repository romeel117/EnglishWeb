# -*- coding: utf-8 -*-
"""扫描模板中带 id 的元素，找出 JS 里从未引用的（可能是没绑定事件的死按钮）。"""
import os
import re

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
html = open(os.path.join(ROOT, "templates", "index.html"), encoding="utf-8").read()
js = ""
for fn in ["api.js", "ui.js", "audio.js", "main.js", "game.js"]:
    js += open(os.path.join(ROOT, "static", "js", fn), encoding="utf-8").read()

ids = re.findall(r'id="([^"]+)"', html)
used = set(re.findall(r'getElementById\(\s*[\'"]?([A-Za-z0-9_-]+)', js))
# onclick 内联引用也算
used |= set(re.findall(r'[\'"]([A-Za-z0-9_-]+)[\'"]', js))
dead = [i for i in ids if i not in used]
print("html ids:", len(ids), "| js-referenced:", len(used))
print("unreferenced ids:", dead)

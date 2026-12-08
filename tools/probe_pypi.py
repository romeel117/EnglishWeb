# -*- coding: utf-8 -*-
"""探测哪些 PyPI 源可达并返回 flask 版本列表。"""
import urllib.request

UA = {"User-Agent": "Mozilla/5.0"}
URLS = [
    "https://pypi.org/simple/flask/",
    "https://mirrors.aliyun.com/pypi/simple/flask/",
    "https://mirrors.163.com/pypi/simple/flask/",
    "https://pypi.mirrors.ustc.edu.cn/simple/flask/",
    "https://mirror.sjtu.edu.cn/pypi/web/simple/flask/",
    "https://mirrors.cloud.tencent.com/pypi/simple/flask/",
]

for u in URLS:
    try:
        req = urllib.request.Request(u, headers=UA)
        with urllib.request.urlopen(req, timeout=15) as r:
            data = r.read(4000)
        txt = data.decode("utf-8", errors="replace")
        ok = "flask" in txt.lower() and "href" in txt.lower()
        print("OK " if ok else "BAD", u, "->", txt[:100].replace("\n", " "), flush=True)
    except Exception as e:
        print("FAIL", u, repr(e)[:140], flush=True)

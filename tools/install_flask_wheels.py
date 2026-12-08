# -*- coding: utf-8 -*-
"""绕过 pip：直接从 PyPI 下载 Flask 及其依赖的 wheel 并解压到 vendor/。

包：flask, werkzeug, jinja2, markupsafe, itsdangerous, click, blinker
优先级：cp312 win_amd64 / abi3 / py3-none-any
"""
import json
import os
import sys
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
VENDOR = os.path.abspath(os.path.join(HERE, "..", "vendor"))
os.makedirs(VENDOR, exist_ok=True)
UA = {"User-Agent": "Mozilla/5.0"}

INDEXES = [
    "https://pypi.org/pypi/{pkg}/json",
    "https://mirrors.aliyun.com/pypi/web/pypi/{pkg}/json",
]


def fetch(url, timeout=60):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def fetch_json(url, timeout=60):
    return json.loads(fetch(url, timeout).decode("utf-8", errors="replace"))


def pick_wheel(release):
    wheels = [f for f in release if f["packagetype"] == "bdist_wheel"]
    def score(f):
        fn = f["filename"]
        s = 0
        if "win_amd64" in fn and "cp312" in fn: s += 100
        elif "win_amd64" in fn and "abi3" in fn: s += 90
        elif "py3-none-any" in fn: s += 70
        elif "py2.py3-none-any" in fn: s += 60
        elif "none-any" in fn: s += 50
        return s
    wheels.sort(key=score, reverse=True)
    return wheels[0] if wheels else None


def install(pkg):
    info = None
    for idx in INDEXES:
        try:
            info = fetch_json(idx.format(pkg=pkg))
            break
        except Exception as e:
            print(pkg, "INDEX_FAIL", idx, repr(e)[:120], flush=True)
    if not info:
        print(pkg, "NO_INDEX", flush=True)
        return False
    version = info["info"]["version"]
    wheel = pick_wheel(info["releases"].get(version, []))
    if not wheel:
        print(pkg, "NO_WHEEL", flush=True)
        return False
    url = wheel["url"]
    print(pkg, "->", wheel["filename"], flush=True)
    data = fetch(url)
    path = os.path.join(VENDOR, wheel["filename"])
    with open(path, "wb") as fh:
        fh.write(data)
    with zipfile.ZipFile(path) as zf:
        zf.extractall(VENDOR)
    os.remove(path)
    print(pkg, "OK", len(data), "bytes", flush=True)
    return True


def main():
    ok = True
    for pkg in ["click", "blinker", "itsdangerous", "markupsafe", "jinja2", "werkzeug", "flask"]:
        if not install(pkg):
            ok = False
    # 验证
    try:
        sys.path.insert(0, VENDOR)
        import flask
        print("FLASK_OK", flask.__version__, flush=True)
    except Exception as e:
        print("FLASK_IMPORT_FAIL", repr(e), flush=True)
        ok = False
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()

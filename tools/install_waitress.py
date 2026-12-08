# -*- coding: utf-8 -*-
"""下载 waitress（纯 Python）到 vendor/，用于生产部署。"""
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


def install(pkg):
    info = None
    for idx in INDEXES:
        try:
            info = json.loads(fetch(idx.format(pkg=pkg)).decode("utf-8", errors="replace"))
            break
        except Exception as e:
            print(pkg, "INDEX_FAIL", repr(e)[:120], flush=True)
    if not info:
        print(pkg, "NO_INDEX", flush=True)
        return False
    version = info["info"]["version"]
    wheels = [f for f in info["releases"].get(version, [])
              if f["packagetype"] == "bdist_wheel" and "py3-none-any" in f["filename"]]
    if not wheels:
        print(pkg, "NO_WHEEL", flush=True)
        return False
    wheel = wheels[0]
    data = fetch(wheel["url"])
    path = os.path.join(VENDOR, wheel["filename"])
    with open(path, "wb") as fh:
        fh.write(data)
    with zipfile.ZipFile(path) as zf:
        zf.extractall(VENDOR)
    os.remove(path)
    print(pkg, "OK", wheel["filename"], len(data), "bytes", flush=True)
    return True


def main():
    ok = install("waitress")
    try:
        sys.path.insert(0, VENDOR)
        import waitress
        print("WAITRESS_OK", waitress.__version__ if hasattr(waitress, "__version__") else "?", flush=True)
    except Exception as e:
        print("IMPORT_FAIL", repr(e), flush=True)
        ok = False
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()

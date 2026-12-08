# -*- coding: utf-8 -*-
"""生产部署入口（域名服务器 / 云主机）。

使用 waitress（已随项目安装在 vendor/）启动，比 Flask 内置服务器稳定。

环境变量：
  XIANXIA_HOST    监听地址，默认 127.0.0.1；服务器上建议 0.0.0.0
  XIANXIA_PORT    监听端口，默认 8000（域名反向代理可继续用 80/443）
  XIANXIA_SECRET  会话签名密钥（生产环境务必设置为随机长串！）
  XIANXIA_HTTPS   设为 1 时启用 Secure Cookie（HTTPS 访问时）

启动示例（Linux/macOS）：
  XIANXIA_HOST=0.0.0.0 XIANXIA_PORT=8000 XIANXIA_SECRET=$(openssl rand -hex 32) \
  python server.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
VENDOR = os.path.join(HERE, "vendor")
if VENDOR not in sys.path:
    sys.path.insert(0, VENDOR)

import database as db
from app import app


def main():
    db.init_db()
    host = os.environ.get("XIANXIA_HOST", "127.0.0.1")
    port = int(os.environ.get("XIANXIA_PORT", "8000"))
    try:
        from waitress import serve
    except ImportError:
        print("[warn] 未找到 waitress，回退到 Flask 内置服务器（仅适合本地测试）")
        app.run(host=host, port=port, debug=False)
        return
    print("=" * 52)
    print("  我靠修仙考上研究生 · 生产模式（waitress）")
    print(f"  监听: http://{host}:{port}")
    print("=" * 52)
    serve(app, host=host, port=port, threads=8, ident="WoKaoXiuXian")


if __name__ == "__main__":
    main()

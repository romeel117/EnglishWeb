# -*- coding: utf-8 -*-
"""验证雷劫各境界配置：题数递增、伤害递增、已背词不足时的处理。"""
import json
import os
import sqlite3
import urllib.request

BASE = "http://127.0.0.1:5000"
DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "instance", "xianxia.db")
UA = {"User-Agent": "Mozilla/5.0"}


def http(path, data=None, cookie=None):
    req = urllib.request.Request(BASE + path, headers=dict(UA))
    if cookie:
        req.add_header("Cookie", cookie)
    body = None
    if data is not None:
        req.add_header("Content-Type", "application/json")
        body = json.dumps(data).encode()
    with urllib.request.urlopen(req, data=body) as r:
        set_cookie = r.headers.get("Set-Cookie", "")
        return json.loads(r.read().decode()), set_cookie


def register(username):
    data, set_cookie = http("/api/register", {"username": username, "password": "123456"})
    cookie = set_cookie.split(";")[0]
    conn = sqlite3.connect(DB)
    uid = conn.execute("SELECT id FROM users WHERE username=?", (username,)).fetchone()[0]
    conn.close()
    user = data["user"]
    user["id"] = uid
    return user, cookie


def set_user(uid, cultivation, realm, learned_count):
    conn = sqlite3.connect(DB)
    conn.execute("UPDATE users SET cultivation=?, realm=? WHERE id=?", (cultivation, realm, uid))
    # 插入已背单词
    words = conn.execute("SELECT category, word FROM words WHERE category='cet4' LIMIT ?",
                         (learned_count,)).fetchall()
    for cat, word in words:
        conn.execute(
            "INSERT OR IGNORE INTO user_words(user_id, category, word, correct_count, wrong_count, first_at, last_at) "
            "VALUES(?,?,?,1,0,0,0)", (uid, cat, word))
    conn.commit()
    conn.close()


def main():
    import time
    suffix = str(int(time.time() * 1000))[-6:]
    tests = [
        # (realm, target_name, 期望题数, 期望伤害, 已背词数)
        (0, 1, 10, 17, 120),
        (1, 2, 25, 22, 120),
        (2, 3, 40, 27, 120),
        (3, 4, 60, 32, 120),
        (4, 5, 100, 37, 120),
        (1, 2, 25, 22, 30),    # 已背词 30 > 25
        (1, 2, 20, 22, 20),    # 已背词 20 < 25 → 用 20 题
    ]
    thresholds = [20, 40, 60, 80, 100]
    ok_all = True
    for idx, (realm, target, exp_words, exp_dmg, learned) in enumerate(tests):
        user, cookie = register(f"tribcfg{idx}_{suffix}")
        uid = user["id"]
        set_user(uid, thresholds[realm], realm, learned)
        data, _ = http("/api/tribulation/start", {}, cookie)
        t = data["tribulation"]
        ok = (t["total"] == exp_words and t["damage"] == exp_dmg)
        ok_all = ok_all and ok
        print(f"realm {realm}->{target}: total={t['total']}(期望{exp_words}) "
              f"damage={t['damage']}(期望{exp_dmg}) hp={t['hp']} "
              f"{'OK' if ok else 'MISMATCH'}")

    # 已背词 < 3 时报错
    user, cookie = register(f"tribcfgsmall_{suffix}")
    set_user(user["id"], 20, 0, 2)
    try:
        http("/api/tribulation/start", {}, cookie)
        print("small-pool: UNEXPECTED OK")
        ok_all = False
    except urllib.error.HTTPError as e:
        body = json.loads(e.read().decode())
        print("small-pool blocked:", body.get("error"))
        ok_all = ok_all and ("不足" in body.get("error", ""))

    # 修为未满时报错
    user, cookie = register(f"tribnotfull_{suffix}")
    set_user(user["id"], 10, 0, 50)
    try:
        http("/api/tribulation/start", {}, cookie)
        print("not-full: UNEXPECTED OK")
        ok_all = False
    except urllib.error.HTTPError as e:
        body = json.loads(e.read().decode())
        print("not-full blocked:", body.get("error"))
        ok_all = ok_all and ("修为未满" in body.get("error", ""))

    print("RESULT:", "ALL_OK" if ok_all else "HAS_ISSUES")


if __name__ == "__main__":
    main()

# -*- coding: utf-8 -*-
"""SQLite 数据层：用户、词库、背诵记录、关卡进度、装备、副本。"""
import json
import os
import random
import re
import sqlite3
import time

from config import (CATEGORIES, CULTIVATION_MAX, DIFFICULTIES, EQUIP_SLOTS,
                    ITEM_TEMPLATES, RARITY_NAMES, RARITY_COLORS,
                    REALM_NAMES, STAGES_PER_REALM, TRIBULATION_FAIL_LOSS,
                    dungeon_loot_tier, realm_start, realm_total, stage_cost,
                    trial_loot_tier)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
INSTANCE_DIR = os.path.join(BASE_DIR, "instance")
DB_PATH = os.path.join(INSTANCE_DIR, "xianxia.db")
DATA_DIR = os.path.join(BASE_DIR, "data")


def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    os.makedirs(INSTANCE_DIR, exist_ok=True)
    conn = get_db()
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        character_name TEXT DEFAULT '',
        cultivation INTEGER DEFAULT 0,
        realm INTEGER DEFAULT 0,
        created_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS words (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        category TEXT NOT NULL,
        word TEXT NOT NULL,
        meaning TEXT NOT NULL,
        phonetic TEXT DEFAULT '',
        UNIQUE(category, word)
    );
    CREATE INDEX IF NOT EXISTS idx_words_cat ON words(category);
    CREATE TABLE IF NOT EXISTS user_words (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        category TEXT NOT NULL,
        word TEXT NOT NULL,
        correct_count INTEGER DEFAULT 0,
        wrong_count INTEGER DEFAULT 0,
        first_at INTEGER,
        last_at INTEGER,
        UNIQUE(user_id, category, word)
    );
    CREATE INDEX IF NOT EXISTS idx_uw_user ON user_words(user_id);
    CREATE TABLE IF NOT EXISTS progress (
        user_id INTEGER NOT NULL,
        category TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        completed_level INTEGER DEFAULT 0,
        last_played_level INTEGER DEFAULT 0,
        PRIMARY KEY (user_id, category, difficulty)
    );
    CREATE TABLE IF NOT EXISTS user_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        slot TEXT NOT NULL,
        rarity INTEGER NOT NULL,
        atk INTEGER DEFAULT 0,
        hp INTEGER DEFAULT 0,
        desc TEXT DEFAULT '',
        equipped INTEGER DEFAULT 0,
        created_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_items_user ON user_items(user_id);
    CREATE TABLE IF NOT EXISTS dungeon_progress (
        user_id INTEGER NOT NULL,
        category TEXT NOT NULL,
        difficulty TEXT NOT NULL DEFAULT 'easy',
        completed INTEGER DEFAULT 0,
        PRIMARY KEY (user_id, category, difficulty)
    );
    """)
    conn.commit()
    # 旧库迁移：补充 realm 列并按修为推导既有境界
    cols = [r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()]
    if "realm" not in cols:
        conn.execute("ALTER TABLE users ADD COLUMN realm INTEGER DEFAULT 0")
        conn.execute("""
            UPDATE users SET realm = CASE
                WHEN cultivation >= 100 THEN 5
                WHEN cultivation >= 80 THEN 4
                WHEN cultivation >= 60 THEN 3
                WHEN cultivation >= 40 THEN 2
                WHEN cultivation >= 20 THEN 1
                ELSE 0 END""")
        conn.commit()
    # 副本进度迁移：旧表无 difficulty 列 → 重建并保留 easy 进度
    dcols = [r["name"] for r in conn.execute("PRAGMA table_info(dungeon_progress)").fetchall()]
    if dcols and "difficulty" not in dcols:
        conn.execute("ALTER TABLE dungeon_progress RENAME TO dungeon_progress_old")
        conn.execute("""CREATE TABLE dungeon_progress (
            user_id INTEGER NOT NULL, category TEXT NOT NULL,
            difficulty TEXT NOT NULL DEFAULT 'easy', completed INTEGER DEFAULT 0,
            PRIMARY KEY (user_id, category, difficulty))""")
        conn.execute("INSERT OR IGNORE INTO dungeon_progress(user_id, category, difficulty, completed) "
                     "SELECT user_id, category, 'easy', completed FROM dungeon_progress_old")
        conn.execute("DROP TABLE dungeon_progress_old")
        conn.commit()
    # 修为语义迁移：旧版修为是"境界内进度"，新版是"累计总修为"
    rows = conn.execute("SELECT id, cultivation, realm FROM users").fetchall()
    for r in rows:
        start = realm_start(r["realm"] or 0)
        if r["cultivation"] < start:
            conn.execute("UPDATE users SET cultivation=? WHERE id=?",
                         (start + min(r["cultivation"], realm_total(r["realm"] or 0)), r["id"]))
    conn.commit()
    conn.close()
    ensure_words_loaded()


def ensure_words_loaded():
    """词库 JSON → words 表（幂等）。"""
    conn = get_db()
    try:
        for cat, meta in CATEGORIES.items():
            count = conn.execute(
                "SELECT COUNT(*) c FROM words WHERE category=?", (cat,)).fetchone()["c"]
            if count:
                continue
            path = os.path.join(DATA_DIR, meta["file"])
            if not os.path.exists(path):
                print("[warn] 词库缺失:", path, flush=True)
                continue
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            rows = [(cat, w["word"], w["meaning"], w.get("phonetic", ""))
                    for w in data.get("words", [])]
            conn.executemany(
                "INSERT OR IGNORE INTO words(category, word, meaning, phonetic) VALUES(?,?,?,?)",
                rows)
            print("[db] 载入词库", cat, len(rows), flush=True)
        conn.commit()
    finally:
        conn.close()


# ---------- 用户 ----------

def register_user(username, password_hash):
    conn = get_db()
    try:
        try:
            cur = conn.execute(
                "INSERT INTO users(username, password_hash, created_at) VALUES(?,?,?)",
                (username, password_hash, int(time.time())))
            conn.commit()
            return cur.lastrowid
        except sqlite3.IntegrityError:
            return None
    finally:
        conn.close()


def get_user_by_name(username):
    conn = get_db()
    try:
        return conn.execute(
            "SELECT * FROM users WHERE username=?", (username,)).fetchone()
    finally:
        conn.close()


def get_user(user_id):
    conn = get_db()
    try:
        return conn.execute(
            "SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
    finally:
        conn.close()


def user_dict(row):
    return {
        "id": row["id"],
        "username": row["username"],
        "character_name": row["character_name"] or "",
        "cultivation": row["cultivation"],
        "created_at": row["created_at"],
    }


def set_character_name(user_id, name):
    name = (name or "").strip()[:12]
    conn = get_db()
    try:
        conn.execute("UPDATE users SET character_name=? WHERE id=?", (name, user_id))
        conn.commit()
    finally:
        conn.close()
    return name


def change_cultivation(user_id, delta):
    """增减修为。修为在到达当前境界大圆满后封顶，渡劫成功后方可继续增长。"""
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT cultivation, realm FROM users WHERE id=?", (user_id,)).fetchone()
        if not row:
            return 0
        realm = row["realm"] or 0
        cap = CULTIVATION_MAX if realm >= len(REALM_NAMES) - 1 else realm_start(realm) + realm_total(realm)
        new_val = max(0, min(cap, row["cultivation"] + int(delta)))
        conn.execute("UPDATE users SET cultivation=? WHERE id=?", (new_val, user_id))
        conn.commit()
        return new_val
    finally:
        conn.close()


def set_realm(user_id, realm):
    conn = get_db()
    try:
        conn.execute("UPDATE users SET realm=? WHERE id=?", (realm, user_id))
        conn.commit()
    finally:
        conn.close()
    return realm


# ---------- 装备 ----------

def add_item(user_id, name, slot, rarity, atk, hp, desc):
    """添加一件装备到背包。"""
    conn = get_db()
    try:
        cur = conn.execute(
            "INSERT INTO user_items(user_id, name, slot, rarity, atk, hp, desc, equipped, created_at) "
            "VALUES(?,?,?,?,?,?,?,0,?)",
            (user_id, name, slot, rarity, atk, hp, desc, int(time.time())))
        conn.commit()
        return dict(conn.execute(
            "SELECT * FROM user_items WHERE id=?", (cur.lastrowid,)).fetchone())
    finally:
        conn.close()


def roll_drop(tier_max):
    """按品阶上限随机生成一件装备（属性在模板范围内随机）。"""
    tier = random.randint(max(1, tier_max - 1), tier_max) if tier_max > 1 else 1
    tier = max(1, min(5, tier))
    candidates = [t for t in ITEM_TEMPLATES if t["rarity"] == tier]
    tpl = random.choice(candidates)
    atk = random.randint(*tpl["atk"])
    hp = random.randint(*tpl["hp"])
    return {"name": tpl["name"], "slot": tpl["slot"], "rarity": tier,
            "atk": atk, "hp": hp, "desc": tpl["desc"]}


def get_items(user_id):
    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT * FROM user_items WHERE user_id=? ORDER BY equipped DESC, rarity DESC, id DESC",
            (user_id,)).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def get_equipped(user_id):
    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT * FROM user_items WHERE user_id=? AND equipped=1", (user_id,)).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def equipped_bonus(user_id):
    """已穿戴装备提供的攻击/生命加成。"""
    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT slot, SUM(atk) a, SUM(hp) h FROM user_items "
            "WHERE user_id=? AND equipped=1 GROUP BY slot", (user_id,)).fetchall()
        atk = sum(r["a"] or 0 for r in rows)
        hp = sum(r["h"] or 0 for r in rows)
        return {"atk_bonus": atk, "hp_bonus": hp}
    finally:
        conn.close()


def equip_item(user_id, item_id):
    """穿戴装备（同槽位自动替换）。"""
    conn = get_db()
    try:
        item = conn.execute(
            "SELECT * FROM user_items WHERE id=? AND user_id=?", (item_id, user_id)).fetchone()
        if not item:
            return None
        conn.execute(
            "UPDATE user_items SET equipped=0 WHERE user_id=? AND slot=?",
            (user_id, item["slot"]))
        conn.execute("UPDATE user_items SET equipped=1 WHERE id=?", (item_id,))
        conn.commit()
        return dict(item)
    finally:
        conn.close()


def unequip_item(user_id, slot):
    conn = get_db()
    try:
        conn.execute(
            "UPDATE user_items SET equipped=0 WHERE user_id=? AND slot=?", (user_id, slot))
        conn.commit()
        return True
    finally:
        conn.close()


# ---------- 副本 ----------

def get_dungeon_info(user_id, category, difficulty="easy"):
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT completed FROM dungeon_progress WHERE user_id=? AND category=? AND difficulty=?",
            (user_id, category, difficulty)).fetchone()
        completed = row["completed"] if row else 0
        size = DIFFICULTIES.get(difficulty, DIFFICULTIES["easy"])["words_per_level"]
        total = max(1, (wordbank_size(category) + size - 1) // size)
        return {"completed": completed, "next": min(completed + 1, total), "total": total,
                "difficulty": difficulty}
    finally:
        conn.close()


def complete_dungeon(user_id, category, difficulty, index):
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT completed FROM dungeon_progress WHERE user_id=? AND category=? AND difficulty=?",
            (user_id, category, difficulty)).fetchone()
        new_completed = max(index, row["completed"] if row else 0)
        if row:
            conn.execute(
                "UPDATE dungeon_progress SET completed=? WHERE user_id=? AND category=? AND difficulty=?",
                (new_completed, user_id, category, difficulty))
        else:
            conn.execute(
                "INSERT INTO dungeon_progress(user_id, category, difficulty, completed) VALUES(?,?,?,?)",
                (user_id, category, difficulty, new_completed))
        conn.commit()
        return get_dungeon_info(user_id, category, difficulty)
    finally:
        conn.close()


def random_words(category, limit=10, exclude=None):
    """从整个词库随机抽词（供自由修炼使用）。"""
    conn = get_db()
    try:
        sql = "SELECT word, meaning, phonetic FROM words WHERE category=?"
        params = [category]
        if exclude:
            placeholders = ",".join("?" * len(exclude))
            sql += f" AND word NOT IN ({placeholders})"
            params += list(exclude)
        sql += " ORDER BY RANDOM() LIMIT ?"
        params.append(limit)
        rows = conn.execute(sql, params).fetchall()
        return [{"word": r["word"], "meaning": r["meaning"], "phonetic": r["phonetic"]}
                for r in rows]
    finally:
        conn.close()


def get_learned_pool(user_id, limit=None, categories=None):
    """已背单词池（随机顺序），供雷劫抽题。categories 可限定语言（如 ["jp"]）。"""
    conn = get_db()
    try:
        where = ["uw.user_id=?", "uw.correct_count>=1"]
        params = [user_id]
        if categories:
            placeholders = ",".join("?" * len(categories))
            where.append(f"uw.category IN ({placeholders})")
            params.extend(categories)
        sql = ("SELECT uw.category, uw.word, w.meaning, w.phonetic FROM user_words uw "
               "JOIN words w ON w.category=uw.category AND w.word=uw.word "
               f"WHERE {' AND '.join(where)} ORDER BY RANDOM()")
        if limit:
            sql += " LIMIT ?"
            params.append(limit)
        rows = conn.execute(sql, params).fetchall()
        return [{"category": r["category"], "word": r["word"],
                 "meaning": r["meaning"], "phonetic": r["phonetic"]} for r in rows]
    finally:
        conn.close()


# ---------- 单词记录 ----------

def record_answer(user_id, category, word, correct):
    """记录一次作答。返回 (correct_count, 是否新掌握)。"""
    now = int(time.time())
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT * FROM user_words WHERE user_id=? AND category=? AND word=?",
            (user_id, category, word)).fetchone()
        if row:
            if correct:
                conn.execute(
                    "UPDATE user_words SET correct_count=correct_count+1, last_at=? WHERE id=?",
                    (now, row["id"]))
            else:
                conn.execute(
                    "UPDATE user_words SET wrong_count=wrong_count+1, last_at=? WHERE id=?",
                    (now, row["id"]))
            new_count = row["correct_count"] + (1 if correct else 0)
            conn.commit()
            return new_count, False
        else:
            conn.execute(
                "INSERT INTO user_words(user_id, category, word, correct_count, wrong_count, first_at, last_at) "
                "VALUES(?,?,?,?,?,?,?)",
                (user_id, category, word, 1 if correct else 0,
                 0 if correct else 1, now, now))
            conn.commit()
            return 1 if correct else 0, bool(correct)
    finally:
        conn.close()


def get_overview(user_id):
    """各词库已背单词数与词库总量。"""
    conn = get_db()
    try:
        result = {"total": 0, "categories": {}}
        for cat in CATEGORIES:
            learned = conn.execute(
                "SELECT COUNT(*) c FROM user_words WHERE user_id=? AND category=? AND correct_count>=1",
                (user_id, cat)).fetchone()["c"]
            total = conn.execute(
                "SELECT COUNT(*) c FROM words WHERE category=?", (cat,)).fetchone()["c"]
            result["categories"][cat] = {"learned": learned, "total": total}
            result["total"] += learned
        return result
    finally:
        conn.close()


def get_learned(user_id, category=None, q=None, limit=50, offset=0, categories=None):
    conn = get_db()
    try:
        where = ["uw.user_id=?", "uw.correct_count>=1"]
        params = [user_id]
        if category:
            where.append("uw.category=?")
            params.append(category)
        elif categories:
            placeholders = ",".join("?" * len(categories))
            where.append(f"uw.category IN ({placeholders})")
            params.extend(categories)
        if q:
            where.append("(uw.word LIKE ? OR w.meaning LIKE ?)")
            params.extend([f"%{q}%", f"%{q}%"])
        where_sql = " AND ".join(where)
        total = conn.execute(
            f"SELECT COUNT(*) c FROM user_words uw JOIN words w "
            f"ON w.category=uw.category AND w.word=uw.word WHERE {where_sql}",
            params).fetchone()["c"]
        rows = conn.execute(
            f"SELECT uw.*, w.meaning, w.phonetic FROM user_words uw "
            f"JOIN words w ON w.category=uw.category AND w.word=uw.word "
            f"WHERE {where_sql} ORDER BY uw.last_at DESC LIMIT ? OFFSET ?",
            params + [limit, offset]).fetchall()
        items = [{
            "word": r["word"],
            "meaning": r["meaning"],
            "phonetic": r["phonetic"],
            "category": r["category"],
            "correct_count": r["correct_count"],
            "wrong_count": r["wrong_count"],
            "first_at": r["first_at"],
            "last_at": r["last_at"],
        } for r in rows]
        return total, items
    finally:
        conn.close()


# ---------- 关卡与题目 ----------

def get_progress(user_id, category, difficulty):
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT * FROM progress WHERE user_id=? AND category=? AND difficulty=?",
            (user_id, category, difficulty)).fetchone()
        if row:
            return {"completed": row["completed_level"], "last_played": row["last_played_level"]}
        return {"completed": 0, "last_played": 0}
    finally:
        conn.close()


def wordbank_size(category):
    conn = get_db()
    try:
        return conn.execute(
            "SELECT COUNT(*) c FROM words WHERE category=?", (category,)).fetchone()["c"]
    finally:
        conn.close()


def get_level_info(user_id, category, difficulty):
    size = DIFFICULTIES[difficulty]["words_per_level"]
    total_words = wordbank_size(category)
    total_levels = max(1, (total_words + size - 1) // size)
    prog = get_progress(user_id, category, difficulty)
    return {
        "words_per_level": size,
        "total_words": total_words,
        "total_levels": total_levels,
        "completed": prog["completed"],
        "next_level": min(prog["completed"] + 1, total_levels),
        "last_played": prog["last_played"],
    }


def level_words(category, difficulty, level):
    size = DIFFICULTIES[difficulty]["words_per_level"]
    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT word, meaning, phonetic FROM words WHERE category=? ORDER BY id LIMIT ? OFFSET ?",
            (category, size, (level - 1) * size)).fetchall()
        return [{"word": r["word"], "meaning": r["meaning"], "phonetic": r["phonetic"]}
                for r in rows]
    finally:
        conn.close()


def random_distractors(category, correct_meaning, n=3):
    """从同词库随机取 n 条互不相同且不等于正确答案的释义。"""
    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT DISTINCT meaning FROM words WHERE category=? AND meaning!=? "
            "ORDER BY RANDOM() LIMIT ?", (category, correct_meaning, n * 6)).fetchall()
        picked, seen = [], {correct_meaning}
        for r in rows:
            m = r["meaning"]
            if m not in seen:
                seen.add(m)
                picked.append(m)
            if len(picked) >= n:
                break
        return picked
    finally:
        conn.close()


def make_questions(category, pool, exclude=None, count=10, review_words=None):
    """为单词池生成四选一题目。review_words 为复习词（已背过）。"""
    exclude = set(exclude or [])
    candidates = [w for w in pool if w["word"] not in exclude]
    if review_words:
        # 混入三成复习词
        review_pick = [w for w in review_words if w["word"] not in exclude]
        random.shuffle(review_pick)
        want_review = min(len(review_pick), max(1, int(count * 0.3)))
        review_chosen = review_pick[:want_review]
        new_pick = [w for w in candidates if w not in review_chosen]
        random.shuffle(new_pick)
        chosen = (new_pick + review_chosen)[:count]
    else:
        random.shuffle(candidates)
        chosen = candidates[:count]
    questions = []
    for w in chosen:
        distractors = random_distractors(category, w["meaning"])
        options = distractors + [w["meaning"]]
        random.shuffle(options)
        correct_index = options.index(w["meaning"])
        questions.append({
            "word": w["word"],
            "phonetic": w.get("phonetic", ""),
            "meaning": w["meaning"],
            "options": options,
            "correct_index": correct_index,
        })
    return questions


def complete_level(user_id, category, difficulty, level):
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT completed_level, last_played_level FROM progress "
            "WHERE user_id=? AND category=? AND difficulty=?",
            (user_id, category, difficulty)).fetchone()
        new_completed = max(level, row["completed_level"] if row else 0)
        if row:
            conn.execute(
                "UPDATE progress SET completed_level=?, last_played_level=? "
                "WHERE user_id=? AND category=? AND difficulty=?",
                (new_completed, max(level, row["last_played_level"]),
                 user_id, category, difficulty))
        else:
            conn.execute(
                "INSERT INTO progress(user_id, category, difficulty, completed_level, last_played_level) "
                "VALUES(?,?,?,?,?)",
                (user_id, category, difficulty, new_completed, level))
        conn.commit()
        info = get_level_info(user_id, category, difficulty)
        return info
    finally:
        conn.close()


def get_review_words(user_id, category, limit=40):
    """该用户在此词库中已背过的词（用于战斗复习）。"""
    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT uw.word, w.meaning, w.phonetic FROM user_words uw "
            "JOIN words w ON w.category=uw.category AND w.word=uw.word "
            "WHERE uw.user_id=? AND uw.category=? AND uw.correct_count>=1 "
            "ORDER BY RANDOM() LIMIT ?", (user_id, category, limit)).fetchall()
        return [{"word": r["word"], "meaning": r["meaning"], "phonetic": r["phonetic"]}
                for r in rows]
    finally:
        conn.close()


# ---------- 存档：导出 / 导入（备份、迁移） ----------

def export_user_data(user_id):
    conn = get_db()
    try:
        user = conn.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
        words = conn.execute(
            "SELECT category, word, correct_count, wrong_count, first_at, last_at "
            "FROM user_words WHERE user_id=? ORDER BY id", (user_id,)).fetchall()
        progress = conn.execute(
            "SELECT category, difficulty, completed_level, last_played_level "
            "FROM progress WHERE user_id=?", (user_id,)).fetchall()
        items = conn.execute(
            "SELECT name, slot, rarity, atk, hp, desc, equipped FROM user_items WHERE user_id=?",
            (user_id,)).fetchall()
        dungeons = conn.execute(
            "SELECT category, difficulty, completed FROM dungeon_progress WHERE user_id=?",
            (user_id,)).fetchall()
        return {
            "username": user["username"],
            "character_name": user["character_name"] or "",
            "cultivation": user["cultivation"],
            "realm": user["realm"] or 0,
            "words": [{"category": r["category"], "word": r["word"],
                       "correct_count": r["correct_count"], "wrong_count": r["wrong_count"],
                       "first_at": r["first_at"], "last_at": r["last_at"]} for r in words],
            "progress": [{"category": r["category"], "difficulty": r["difficulty"],
                          "completed_level": r["completed_level"],
                          "last_played_level": r["last_played_level"]} for r in progress],
            "items": [{"name": r["name"], "slot": r["slot"], "rarity": r["rarity"],
                       "atk": r["atk"], "hp": r["hp"], "desc": r["desc"],
                       "equipped": r["equipped"]} for r in items],
            "dungeons": [{"category": r["category"], "difficulty": r["difficulty"],
                          "completed": r["completed"]} for r in dungeons],
        }
    finally:
        conn.close()


def import_user_data(user_id, data):
    """用存档覆盖当前用户的修为/境界/词库记录/关卡进度/装备/副本（用户名与密码不变）。"""
    words = data.get("words") or []
    progress = data.get("progress") or []
    items = data.get("items") or []
    dungeons = data.get("dungeons") or []
    if not isinstance(words, list) or len(words) > 30000:
        raise ValueError("单词记录数量异常")
    if not isinstance(progress, list) or len(progress) > 200:
        raise ValueError("关卡进度数量异常")
    if not isinstance(items, list) or len(items) > 2000:
        raise ValueError("装备数量异常")
    if not isinstance(dungeons, list) or len(dungeons) > 50:
        raise ValueError("副本进度数量异常")

    realm = max(0, min(len(REALM_NAMES) - 1, int(data.get("realm", 0))))
    cultivation = max(0, int(data.get("cultivation", 0)))
    cap = CULTIVATION_MAX if realm >= len(REALM_NAMES) - 1 else realm_start(realm) + realm_total(realm)
    cultivation = min(max(cultivation, realm_start(realm)), cap)
    character_name = (data.get("character_name") or "").strip()[:12]

    conn = get_db()
    try:
        conn.execute(
            "UPDATE users SET character_name=?, cultivation=?, realm=? WHERE id=?",
            (character_name, cultivation, realm, user_id))
        conn.execute("DELETE FROM user_words WHERE user_id=?", (user_id,))
        conn.execute("DELETE FROM progress WHERE user_id=?", (user_id,))
        conn.execute("DELETE FROM user_items WHERE user_id=?", (user_id,))
        conn.execute("DELETE FROM dungeon_progress WHERE user_id=?", (user_id,))
        for w in words:
            if not isinstance(w, dict):
                continue
            cat = w.get("category")
            word = (w.get("word") or "").strip()
            if cat not in CATEGORIES or not word or not re.fullmatch(
                    r"[A-Za-z0-9\u3040-\u30ff\u3400-\u9fff][A-Za-z0-9\u3040-\u30ff\u3400-\u9fff' .\-]{0,60}",
                    word):
                continue
            try:
                cc = max(0, int(w.get("correct_count", 0)))
                wc = max(0, int(w.get("wrong_count", 0)))
                fa = int(w.get("first_at") or 0)
                la = int(w.get("last_at") or 0)
            except (TypeError, ValueError):
                continue
            conn.execute(
                "INSERT OR IGNORE INTO user_words(user_id, category, word, correct_count, wrong_count, first_at, last_at) "
                "VALUES(?,?,?,?,?,?,?)",
                (user_id, cat, word, cc, wc, fa, la))
        for p in progress:
            if not isinstance(p, dict):
                continue
            cat = p.get("category")
            diff = p.get("difficulty")
            if cat not in CATEGORIES or diff not in DIFFICULTIES:
                continue
            try:
                cl = max(0, min(5000, int(p.get("completed_level", 0))))
                lp = max(0, min(5000, int(p.get("last_played_level", 0))))
            except (TypeError, ValueError):
                continue
            conn.execute(
                "INSERT OR REPLACE INTO progress(user_id, category, difficulty, completed_level, last_played_level) "
                "VALUES(?,?,?,?,?)",
                (user_id, cat, diff, cl, lp))
        for it in items:
            if not isinstance(it, dict):
                continue
            slot = it.get("slot")
            name = (it.get("name") or "").strip()[:40]
            if slot not in EQUIP_SLOTS or not name:
                continue
            try:
                rarity = max(1, min(5, int(it.get("rarity", 1))))
                atk = max(0, min(999, int(it.get("atk", 0))))
                hp = max(0, min(9999, int(it.get("hp", 0))))
            except (TypeError, ValueError):
                continue
            conn.execute(
                "INSERT INTO user_items(user_id, name, slot, rarity, atk, hp, desc, equipped, created_at) "
                "VALUES(?,?,?,?,?,?,?,?,?)",
                (user_id, name, slot, rarity, atk, hp, (it.get("desc") or "")[:200],
                 1 if it.get("equipped") else 0, int(time.time())))
        for d in dungeons:
            if not isinstance(d, dict):
                continue
            cat = d.get("category")
            diff = d.get("difficulty") or "easy"
            if cat not in CATEGORIES or diff not in DIFFICULTIES:
                continue
            try:
                comp = max(0, min(5000, int(d.get("completed", 0))))
            except (TypeError, ValueError):
                continue
            conn.execute(
                "INSERT OR REPLACE INTO dungeon_progress(user_id, category, difficulty, completed) "
                "VALUES(?,?,?,?)",
                (user_id, cat, diff, comp))
        conn.commit()
    finally:
        conn.close()
    return True

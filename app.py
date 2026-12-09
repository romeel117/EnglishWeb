# -*- coding: utf-8 -*-
"""我靠修仙考上研究生 · Flask 主程序。

启动：python app.py  →  http://127.0.0.1:5000
"""
import os
import random
import re
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
VENDOR = os.path.join(HERE, "vendor")
if os.path.isdir(VENDOR) and VENDOR not in sys.path:
    sys.path.insert(0, VENDOR)

try:
    from flask import Flask, jsonify, render_template, request, session
    from werkzeug.security import check_password_hash, generate_password_hash
except ImportError:
    # 例如 Linux 服务器上 vendor/ 里是 Windows 二进制依赖时，回退到系统 pip 安装的包
    if VENDOR in sys.path:
        sys.path.remove(VENDOR)
    from flask import Flask, jsonify, render_template, request, session
    from werkzeug.security import check_password_hash, generate_password_hash

import config
import database as db

app = Flask(__name__)
app.secret_key = os.environ.get("XIANXIA_SECRET", "xiuxian-word-game-2026-secret")
app.config["JSON_AS_ASCII"] = False
try:
    app.json.ensure_ascii = False
except AttributeError:
    pass
# 部署到 HTTPS 域名时设置 XIANXIA_HTTPS=1，让会话 Cookie 走 Secure
if os.environ.get("XIANXIA_HTTPS") == "1":
    app.config["SESSION_COOKIE_SECURE"] = True
    app.config["SESSION_COOKIE_SAMESITE"] = "Lax"

# 雷劫进行中状态（内存态，单进程开发服务器足够）
TRIB_LOCK = threading.Lock()
TRIB_STATE = {}


def realm_name(realm):
    return config.REALM_NAMES[max(0, min(len(config.REALM_NAMES) - 1, int(realm)))]


def login_required(fn):
    def wrapper(*args, **kwargs):
        if not session.get("user_id"):
            return jsonify({"ok": False, "error": "请先登录", "need_login": True}), 401
        return fn(*args, **kwargs)
    wrapper.__name__ = fn.__name__
    return wrapper


def realm_info(user):
    """当前境界、小境界（十阶/大圆满）、突破条件。"""
    realm = user["realm"] or 0
    cult = user["cultivation"]
    stage_info = config.realm_stage_info(cult, realm)
    threshold = (config.realm_start(realm) + config.realm_total(realm))
    return {
        "realm": realm,
        "realm_name": stage_info["realm_name"],
        "stage": stage_info["stage"],
        "stage_name": stage_info["stage_name"],
        "progress": stage_info["progress"],
        "realm_progress": stage_info["realm_progress"],
        "realm_progress_value": stage_info["realm_progress_value"],
        "realm_total": stage_info["realm_total"],
        "stage_cost": stage_info["stage_cost"],
        "cultivation": cult,
        "threshold": threshold,
        "can_breakthrough": stage_info["can_breakthrough"],
        "next_realm_name": (config.REALM_NAMES[realm + 1]
                            if realm < len(config.REALM_NAMES) - 1 else "化境"),
        "max_cultivation": config.CULTIVATION_MAX,
    }


def user_payload(user):
    payload = {
        "username": user["username"],
        "character_name": user["character_name"] or "",
    }
    payload.update(realm_info(user))
    payload["battle_stats"] = battle_stats_payload(user)
    return payload


def battle_stats_payload(user):
    """主角战斗属性（含装备加成）。"""
    bonus = db.equipped_bonus(user["id"])
    stats = config.player_stats(user["cultivation"], bonus["atk_bonus"], bonus["hp_bonus"])
    return {
        "hp": stats["hp"],
        "atk": stats["atk"],
        "atk_bonus": bonus["atk_bonus"],
        "hp_bonus": bonus["hp_bonus"],
    }


def player_battle_payload(user):
    """主角战斗属性（含装备加成）。"""
    bonus = db.equipped_bonus(session["user_id"])
    stats = config.player_stats(user["cultivation"], bonus["atk_bonus"], bonus["hp_bonus"])
    return {
        "hp": stats["hp"],
        "atk": stats["atk"],
        "cultivation": user["cultivation"],
        "seconds": config.answer_seconds(user["cultivation"], mode="player"),
        "realm": realm_name(user["realm"]),
        "realm_index": user["realm"],
        "atk_bonus": bonus["atk_bonus"],
        "hp_bonus": bonus["hp_bonus"],
    }


# ---------- 页面 ----------

@app.route("/")
def index():
    return render_template("index.html")


# ---------- 认证 ----------

@app.post("/api/register")
def api_register():
    data = request.get_json(silent=True) or {}
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""
    if not re.fullmatch(r"[A-Za-z0-9_\u4e00-\u9fa5]{2,20}", username):
        return jsonify({"ok": False, "error": "用户名需为 2-20 位中文、字母、数字或下划线"}), 400
    if len(password) < 6:
        return jsonify({"ok": False, "error": "密码至少 6 位"}), 400
    if db.get_user_by_name(username):
        return jsonify({"ok": False, "error": "该用户名已被占用"}), 409
    uid = db.register_user(username, generate_password_hash(password))
    session["user_id"] = uid
    user = db.get_user(uid)
    return jsonify({"ok": True, "user": user_payload(user)})


@app.post("/api/login")
def api_login():
    data = request.get_json(silent=True) or {}
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""
    user = db.get_user_by_name(username)
    if not user or not check_password_hash(user["password_hash"], password):
        return jsonify({"ok": False, "error": "用户名或密码错误"}), 401
    session["user_id"] = user["id"]
    return jsonify({"ok": True, "user": user_payload(user)})


@app.post("/api/logout")
def api_logout():
    session.clear()
    return jsonify({"ok": True})


@app.get("/api/me")
def api_me():
    uid = session.get("user_id")
    if not uid:
        return jsonify({"ok": True, "logged_in": False})
    user = db.get_user(uid)
    if not user:
        session.clear()
        return jsonify({"ok": True, "logged_in": False})
    return jsonify({"ok": True, "logged_in": True, "user": user_payload(user)})


# ---------- 角色与信息 ----------

@app.post("/api/character")
@login_required
def api_character():
    data = request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()
    if not name:
        return jsonify({"ok": False, "error": "道号不能为空"}), 400
    if len(name) > 12:
        return jsonify({"ok": False, "error": "道号最多 12 个字"}), 400
    name = db.set_character_name(session["user_id"], name)
    user = db.get_user(session["user_id"])
    return jsonify({"ok": True, "character_name": name, "user": user_payload(user)})


@app.get("/api/stats")
def api_stats():
    """词库公开信息。"""
    categories = {}
    for cat, meta in config.CATEGORIES.items():
        categories[cat] = {
            "label": meta["label"],
            "total": db.wordbank_size(cat),
        }
    return jsonify({"ok": True, "categories": categories,
                    "difficulties": {
                        k: {"label": v["label"], "words_per_level": v["words_per_level"]}
                        for k, v in config.DIFFICULTIES.items()}})


@app.get("/api/overview")
@login_required
def api_overview():
    overview = db.get_overview(session["user_id"])
    user = db.get_user(session["user_id"])
    return jsonify({"ok": True, "overview": overview, "user": user_payload(user)})


@app.get("/api/learned")
@login_required
def api_learned():
    category = request.args.get("category") or None
    q = (request.args.get("q") or "").strip() or None
    limit = min(200, max(1, int(request.args.get("limit", 50))))
    offset = max(0, int(request.args.get("offset", 0)))
    total, items = db.get_learned(session["user_id"], category, q, limit, offset)
    return jsonify({"ok": True, "total": total, "items": items,
                    "has_more": offset + len(items) < total})


# ---------- 关卡与题目 ----------

@app.get("/api/levels")
@login_required
def api_levels():
    category = request.args.get("category", "cet4")
    difficulty = request.args.get("difficulty", "easy")
    if category not in config.CATEGORIES:
        return jsonify({"ok": False, "error": "未知词库"}), 400
    if difficulty not in config.DIFFICULTIES:
        return jsonify({"ok": False, "error": "未知难度"}), 400
    info = db.get_level_info(session["user_id"], category, difficulty)
    info["label"] = config.CATEGORIES[category]["label"]
    info["difficulty_label"] = config.DIFFICULTIES[difficulty]["label"]
    return jsonify({"ok": True, "levels": info})


@app.get("/api/quiz")
@login_required
def api_quiz():
    category = request.args.get("category", "cet4")
    difficulty = request.args.get("difficulty", "easy")
    level = max(1, int(request.args.get("level", 1)))
    mode = request.args.get("mode", "cultivate")
    count = min(60, max(1, int(request.args.get("count", 10))))
    exclude = [w for w in (request.args.get("exclude") or "").split(",") if w]
    if category not in config.CATEGORIES or difficulty not in config.DIFFICULTIES:
        return jsonify({"ok": False, "error": "参数错误"}), 400

    # 自由修炼：从整个词库随机抽词，按难度决定题量
    if mode == "practice":
        pool = db.random_words(category, count * 3 + len(exclude), exclude)
        questions = db.make_questions(category, pool, exclude=exclude, count=count)
        user = db.get_user(session["user_id"])
        return jsonify({"ok": True, "questions": questions, "mode": mode,
                        "seconds": config.answer_seconds(user["cultivation"], mode="cultivate")})

    pool = db.level_words(category, difficulty, level)
    if mode == "cultivate":
        questions = db.make_questions(category, pool, exclude=exclude, count=len(pool))
        return jsonify({"ok": True, "questions": questions, "mode": mode,
                        "seconds": config.answer_seconds(
                            db.get_user(session["user_id"])["cultivation"],
                            mode="cultivate")})
    # battle / help：关卡词 + 三成已背复习词
    review = db.get_review_words(session["user_id"], category)
    questions = db.make_questions(category, pool, exclude=exclude,
                                  count=count, review_words=review)
    user = db.get_user(session["user_id"])
    return jsonify({"ok": True, "questions": questions, "mode": mode,
                    "seconds": config.answer_seconds(user["cultivation"], mode=mode)})


@app.post("/api/answer")
@login_required
def api_answer():
    data = request.get_json(silent=True) or {}
    category = data.get("category")
    word = (data.get("word") or "").strip()
    correct = bool(data.get("correct"))
    mode = data.get("mode", "cultivate")
    if category not in config.CATEGORIES or not word:
        return jsonify({"ok": False, "error": "参数错误"}), 400
    uid = session["user_id"]
    old_cult = db.get_user(uid)["cultivation"]
    count, is_new = db.record_answer(uid, category, word, correct)
    want = 0
    if correct:
        want = (config.CULTIVATION_PER_CORRECT if mode == "cultivate"
                else config.CULTIVATION_PER_CORRECT_BATTLE)
    new_cult = db.change_cultivation(uid, want)
    user = db.get_user(uid)
    payload = realm_info(user)
    payload.update({
        "ok": True,
        "cultivation": new_cult,
        "gain": new_cult - old_cult,   # 实际获得的修为（到达瓶颈时为 0）
        "is_new": is_new,
        "battle_stats": battle_stats_payload(user),
    })
    return jsonify(payload)


@app.post("/api/complete")
@login_required
def api_complete():
    data = request.get_json(silent=True) or {}
    category = data.get("category")
    difficulty = data.get("difficulty")
    level = int(data.get("level", 1))
    if category not in config.CATEGORIES or difficulty not in config.DIFFICULTIES:
        return jsonify({"ok": False, "error": "参数错误"}), 400
    info = db.complete_level(session["user_id"], category, difficulty, level)
    return jsonify({"ok": True, "levels": info})


# ---------- 历练（剧情事件） ----------

TRIAL_EVENT_COUNT = {"easy": 3, "medium": 4, "hard": 5}

BEASTS = [
    ("玄甲地龙", "你行至雾隐谷，忽见一株九叶灵芝散发霞光。正要采摘，地面轰然裂开，守护兽【{enemy}】现出身形，朝你发出震天怒吼！唯有战胜它，方能摘得灵草。"),
    ("赤瞳妖狐", "你在落霞涧畔发现一丛凝神草，香气扑鼻。一道红影闪过，守护兽【{enemy}】拦在身前，龇牙低吼，显然不愿让出宝地！"),
    ("铁羽金雕", "山巅之上，一株万年朱果即将成熟。天空一声尖啸，守护兽【{enemy}】俯冲而下，卷起漫天狂风，要与你争夺机缘！"),
    ("碧鳞巨蟒", "寒潭深处有灵泉涌动，潭边灵药丛生。水面骤然炸开，守护兽【{enemy}】昂起头颅，冰冷的目光锁定你的身影！"),
]
BEAST_WIN = "你击败了【{enemy}】，成功摘取灵草！灵物入手，修为略有精进。"
BEAST_LOSE = "你被【{enemy}】一记重击掀飞，只得狼狈遁走……所幸性命无碍，休整后再来挑战吧。"

EVIL_CULTIVATORS = [
    ("血手道人", "阴风骤起，黑雾中走出一名邪修【{enemy}】，狞笑道：『此路是我开！交出储物袋，留你全尸！』话不投机，大战一触即发！"),
    ("噬魂老魔", "你途经乱葬岗，忽闻桀桀怪笑。邪修【{enemy}】拦住去路：『好一具新鲜炉鼎，本座笑纳了！』看来今日难以善了！"),
    ("白骨散人", "官道旁尸气冲天，邪修【{enemy}】正在炼化阴魂，见你路过不由大喜：『又来一个送死的，正好喂我的白骨幡！』"),
    ("毒心娘子", "茶摊旁，一位美妇对你盈盈一笑，袖中却滑出淬毒匕首——正是邪修【{enemy}】！『小道士，借你心头血一用！』"),
]
EVIL_WIN = "你击退了邪修【{enemy}】，浩然正气涤荡四方！此战之后，你对大道感悟更深一分。"
EVIL_LOSE = "你败在【{enemy}】手下，被夺走些许灵力，狼狈遁走……君子报仇，十年不晚！"

HELP_STORIES = [
    "一位落魄散修拦住你的去路，恳求道：『道友留步！我偶得一枚上古玉简，记载着失传丹方，可惜其中文字晦涩难懂。可否助我辨认其中残文？』",
    "路边一位受伤的采药人向你招手：『小友，我在山涧捡到一块刻满外域文字的奇石，据说能解我中的寒毒，你能帮我看看这上面的字吗？』",
    "一位老修士抚须长叹：『老朽参悟这卷残经已有三载，只差最后几句箴言便可突破瓶颈。小友可否为老朽一解疑难？』",
]
HELP_OK = "对方感激涕零：『多谢道友相助！这颗聚气丹聊表谢意，愿道友道途坦荡！』你顿觉心中通明，修为有所长进。"
HELP_MOCK = [
    "对方脸色骤变，讥讽道：『就这水平还出来行侠仗义？回洞府再背两年单词吧！』",
    "对方嗤笑一声：『呵，连这词都不认识，我看你才是需要被帮助的人！』",
    "对方摇头叹道：『四六级都没过的废物，也敢自称修士？笑煞我也！』",
    "对方冷冷道：『还以为遇上了高人，原来是个连残文都不识的草包！』",
]


def make_trial(category, difficulty, level, cultivation, realm, atk_bonus=0, hp_bonus=0):
    """生成一次历练的事件序列（最后一战为压轴）。"""
    n = TRIAL_EVENT_COUNT.get(difficulty, 3)
    kinds = []
    # 前 n-1 个事件：战斗/帮助随机；事件较多时保证至少一次帮助
    for _ in range(n - 1):
        kinds.append(random.choice(["battle", "help"]))
    if n >= 3 and "help" not in kinds:
        kinds[random.randrange(len(kinds))] = "help"
    kinds.append("battle")  # 压轴必为战斗

    events = []
    for kind in kinds:
        if kind == "battle":
            variant = random.choice(["beast", "evil"])
            if variant == "beast":
                name, story = random.choice(BEASTS)
                win, lose = BEAST_WIN, BEAST_LOSE
            else:
                name, story = random.choice(EVIL_CULTIVATORS)
                win, lose = EVIL_WIN, EVIL_LOSE
            stats = config.enemy_stats(level, difficulty)
            jitter = random.uniform(0.9, 1.1)
            events.append({
                "type": "battle",
                "variant": variant,
                "story": story.format(enemy=name),
                "enemy": {
                    "name": name,
                    "cultivation": stats["cultivation"],
                    "hp": int(stats["hp"] * jitter),
                    "atk": round(stats["atk"] * jitter, 1),
                },
                "win_text": win.format(enemy=name),
                "lose_text": lose.format(enemy=name),
            })
        else:
            events.append({
                "type": "help",
                "variant": "help",
                "story": random.choice(HELP_STORIES),
                "ok_text": HELP_OK,
                "mock_texts": HELP_MOCK,
            })

    player = config.player_stats(cultivation, atk_bonus, hp_bonus)
    return {
        "events": events,
        "total_events": len(events),
        "player": {"hp": player["hp"], "atk": player["atk"],
                   "cultivation": cultivation,
                   "seconds": config.answer_seconds(cultivation, mode="player"),
                   "realm": realm_name(realm),
                   "realm_index": realm,
                   "atk_bonus": atk_bonus,
                   "hp_bonus": hp_bonus},
    }


@app.post("/api/trial/start")
@login_required
def api_trial_start():
    data = request.get_json(silent=True) or {}
    category = data.get("category", "cet4")
    difficulty = data.get("difficulty", "easy")
    level = max(1, int(data.get("level", 1)))
    if category not in config.CATEGORIES or difficulty not in config.DIFFICULTIES:
        return jsonify({"ok": False, "error": "参数错误"}), 400
    user = db.get_user(session["user_id"])
    bonus = db.equipped_bonus(session["user_id"])
    trial = make_trial(category, difficulty, level, user["cultivation"], user["realm"] or 0,
                       bonus["atk_bonus"], bonus["hp_bonus"])
    trial["level"] = level
    trial["difficulty"] = difficulty
    trial["category"] = category
    return jsonify({"ok": True, "trial": trial})


@app.post("/api/trial/report")
@login_required
def api_trial_report():
    data = request.get_json(silent=True) or {}
    category = data.get("category", "cet4")
    difficulty = data.get("difficulty", "easy")
    level = max(1, int(data.get("level", 1)))
    event = data.get("event") or {}
    answers = data.get("answers") or []
    complete = bool(data.get("complete"))
    uid = session["user_id"]

    old_cult = db.get_user(uid)["cultivation"]
    gain = 0
    for a in answers:
        word = (a.get("word") or "").strip()
        if not word:
            continue
        correct = bool(a.get("correct"))
        db.record_answer(uid, category, word, correct)
        if correct:
            gain += config.CULTIVATION_PER_CORRECT_BATTLE

    if event.get("type") == "battle" and event.get("won"):
        gain += config.CULTIVATION_TRIAL_WIN
    elif event.get("type") == "help" and event.get("won"):
        gain += config.CULTIVATION_TRIAL_HELP

    cultivation = db.change_cultivation(uid, gain)
    user = db.get_user(uid)
    result = realm_info(user)
    result.update({"ok": True, "cultivation": cultivation, "gain": cultivation - old_cult,
                   "battle_stats": battle_stats_payload(user)})

    # 历练战斗胜利有概率掉落装备
    drops = []
    if event.get("type") == "battle" and event.get("won"):
        if random.random() < config.TRIAL_DROP_CHANCE:
            drop = db.roll_drop(config.trial_loot_tier(user["realm"] or 0))
            item = db.add_item(uid, drop["name"], drop["slot"], drop["rarity"],
                               drop["atk"], drop["hp"], drop["desc"])
            drops.append(item)
    result["drops"] = drops

    if complete:
        result["levels"] = db.complete_level(uid, category, difficulty, level)
    return jsonify(result)


# ---------- 装备 ----------

def item_payload(item):
    item = dict(item)
    item["slot_label"] = config.EQUIP_SLOTS[item["slot"]]["label"]
    item["rarity_name"] = config.RARITY_NAMES.get(item["rarity"], "凡品")
    item["rarity_color"] = config.RARITY_COLORS.get(item["rarity"], "#9aa4b2")
    return item


def equip_payload(uid):
    items = [item_payload(i) for i in db.get_items(uid)]
    bonus = db.equipped_bonus(uid)
    return {
        "items": items,
        "equipped": {i["slot"]: i for i in items if i.get("equipped")},
        "atk_bonus": bonus["atk_bonus"],
        "hp_bonus": bonus["hp_bonus"],
    }


@app.get("/api/equip/list")
@login_required
def api_equip_list():
    payload = equip_payload(session["user_id"])
    payload.update({"ok": True, "slots": config.EQUIP_SLOTS,
                    "rarity_names": config.RARITY_NAMES,
                    "rarity_colors": config.RARITY_COLORS})
    return jsonify(payload)


@app.post("/api/equip/equip")
@login_required
def api_equip_equip():
    data = request.get_json(silent=True) or {}
    try:
        item_id = int(data.get("item_id", 0))
    except (TypeError, ValueError):
        item_id = 0
    if not item_id:
        return jsonify({"ok": False, "error": "参数错误"}), 400
    item = db.equip_item(session["user_id"], item_id)
    if not item:
        return jsonify({"ok": False, "error": "装备不存在"}), 404
    payload = equip_payload(session["user_id"])
    payload["ok"] = True
    return jsonify(payload)


@app.post("/api/equip/unequip")
@login_required
def api_equip_unequip():
    data = request.get_json(silent=True) or {}
    slot = data.get("slot")
    if slot not in config.EQUIP_SLOTS:
        return jsonify({"ok": False, "error": "参数错误"}), 400
    db.unequip_item(session["user_id"], slot)
    payload = equip_payload(session["user_id"])
    payload["ok"] = True
    return jsonify(payload)


# ---------- 副本（多波次战斗 · 关卡模式） ----------

@app.get("/api/dungeon/list")
@login_required
def api_dungeon_list():
    category = request.args.get("category", "cet4")
    difficulty = request.args.get("difficulty", "easy")
    if category not in config.CATEGORIES:
        return jsonify({"ok": False, "error": "未知词库"}), 400
    if difficulty not in config.DIFFICULTIES:
        return jsonify({"ok": False, "error": "未知难度"}), 400
    info = db.get_dungeon_info(session["user_id"], category, difficulty)
    info["category"] = category
    info["label"] = config.CATEGORIES[category]["label"]
    info["difficulty_label"] = config.DIFFICULTIES[difficulty]["label"]
    info["words_per_level"] = config.DIFFICULTIES[difficulty]["words_per_level"]
    info["waves"] = config.DUNGEON_WAVES
    return jsonify({"ok": True, "dungeon": info})


@app.post("/api/dungeon/start")
@login_required
def api_dungeon_start():
    data = request.get_json(silent=True) or {}
    category = data.get("category", "cet4")
    difficulty = data.get("difficulty", "easy")
    index = max(1, int(data.get("index", 1)))
    if category not in config.CATEGORIES or difficulty not in config.DIFFICULTIES:
        return jsonify({"ok": False, "error": "参数错误"}), 400
    uid = session["user_id"]
    info = db.get_dungeon_info(uid, category, difficulty)
    if index > info["completed"] + 1:
        return jsonify({"ok": False, "error": "该关卡尚未解锁"}), 400
    index = min(index, info["total"])

    waves = []
    base = config.enemy_stats(index, difficulty)
    for w in range(1, config.DUNGEON_WAVES + 1):
        hp = int(base["hp"] * (1 + 0.35 * (w - 1)) * random.uniform(0.95, 1.05))
        atk = round(base["atk"] * (1 + 0.2 * (w - 1)) * random.uniform(0.95, 1.05), 1)
        waves.append({
            "wave": w,
            "enemy": {
                "name": f"关卡守卫·第{w}波",
                "hp": hp,
                "atk": atk,
                "cultivation": min(config.ENEMY_MAX_CULTIVATION,
                                   base["cultivation"] + (w - 1) * 3),
            },
        })
    user = db.get_user(uid)
    player = player_battle_payload(user)
    return jsonify({"ok": True, "dungeon": {
        "index": index,
        "category": category,
        "difficulty": difficulty,
        "total_waves": len(waves),
        "waves": waves,
        "player": player,
        "seconds": player["seconds"],
    }})


@app.post("/api/dungeon/report")
@login_required
def api_dungeon_report():
    data = request.get_json(silent=True) or {}
    category = data.get("category", "cet4")
    difficulty = data.get("difficulty", "easy")
    index = max(1, int(data.get("index", 1)))
    wave = max(1, int(data.get("wave", 1)))
    won = bool(data.get("won"))
    if category not in config.CATEGORIES or difficulty not in config.DIFFICULTIES:
        return jsonify({"ok": False, "error": "参数错误"}), 400

    uid = session["user_id"]
    old_cult = db.get_user(uid)["cultivation"]
    gain = 0
    drops = []
    if won:
        gain += config.CULTIVATION_DUNGEON_WAVE
        if random.random() < config.DUNGEON_WAVE_DROP_CHANCE:
            drop = db.roll_drop(config.dungeon_loot_tier(index))
            drops.append(db.add_item(uid, drop["name"], drop["slot"], drop["rarity"],
                                     drop["atk"], drop["hp"], drop["desc"]))
    cleared = False
    if won and wave >= config.DUNGEON_WAVES:
        cleared = True
        gain += config.CULTIVATION_DUNGEON_CLEAR
        drop = db.roll_drop(config.dungeon_loot_tier(index))
        drops.append(db.add_item(uid, drop["name"], drop["slot"], drop["rarity"],
                                 drop["atk"], drop["hp"], drop["desc"]))

    cultivation = db.change_cultivation(uid, gain)
    user = db.get_user(uid)
    result = realm_info(user)
    result.update({
        "ok": True,
        "cultivation": cultivation,
        "gain": cultivation - old_cult,
        "cleared": cleared,
        "drops": drops,
        "battle_stats": battle_stats_payload(user),
    })
    if cleared:
        result["dungeon"] = db.complete_dungeon(uid, category, difficulty, index)
    return jsonify(result)


# ---------- 雷劫渡劫（大境界突破） ----------

@app.post("/api/tribulation/start")
@login_required
def api_tribulation_start():
    """引动雷劫：需大圆满方可尝试；从已背单词随机抽题，题数/伤害随目标境界提升。"""
    uid = session["user_id"]
    user = db.get_user(uid)
    realm = user["realm"] or 0
    if realm >= len(config.REALM_NAMES) - 1:
        return jsonify({"ok": False, "error": "已至炼虚化境，无需再渡雷劫"}), 400
    info = realm_info(user)
    if not info["can_breakthrough"]:
        stage = info["stage_name"]
        return jsonify({"ok": False, "error": f"当前为{info['realm_name']}{stage}，需修至大圆满方可引动雷劫"}), 400

    target = realm + 1
    want = config.TRIBULATION_WORDS[target]
    pool = db.get_learned_pool(uid)
    if len(pool) < 3:
        return jsonify({"ok": False, "error": "已背单词不足 3 个，无法凝聚词盾渡劫"}), 400
    pool = pool[:want]

    questions = []
    for w in pool:
        distractors = db.random_distractors(w["category"], w["meaning"])
        options = distractors + [w["meaning"]]
        random.shuffle(options)
        questions.append({
            "word": w["word"],
            "phonetic": w["phonetic"],
            "category": w["category"],
            "meaning": w["meaning"],
            "options": options,
            "correct_index": options.index(w["meaning"]),
        })

    damage = config.TRIBULATION_DAMAGE[target]
    bonus = db.equipped_bonus(uid)
    hp = config.player_stats(user["cultivation"], bonus["atk_bonus"], bonus["hp_bonus"])["hp"]
    seconds = config.answer_seconds(user["cultivation"], 0, "player")
    state = {
        "questions": questions,
        "index": 0,
        "hp": hp,
        "max_hp": hp,
        "damage": damage,
        "target": target,
        "seconds": seconds,
        "total": len(questions),
        "correct_answers": 0,
    }
    with TRIB_LOCK:
        TRIB_STATE[uid] = state

    return jsonify({"ok": True, "tribulation": {
        "realm": realm,
        "realm_name": realm_name(realm),
        "target_realm": target,
        "target_realm_name": realm_name(target),
        "total": len(questions),
        "damage": damage,
        "hp": hp,
        "max_hp": hp,
        "seconds": seconds,
        "questions": questions,
    }})


@app.post("/api/tribulation/answer")
@login_required
def api_tribulation_answer():
    uid = session["user_id"]
    data = request.get_json(silent=True) or {}
    idx = int(data.get("index", -1))
    choice = data.get("choice")

    with TRIB_LOCK:
        st = TRIB_STATE.get(uid)
        if not st:
            return jsonify({"ok": False, "error": "尚未开始渡劫", "need_start": True}), 409
        if idx != st["index"]:
            return jsonify({"ok": False, "error": "雷劫次序错误"}), 409

        q = st["questions"][idx]
        correct = (choice == q["correct_index"])
        db.record_answer(uid, q["category"], q["word"], correct)
        if not correct:
            st["hp"] = max(0, st["hp"] - st["damage"])
        else:
            st["correct_answers"] += 1
        st["index"] += 1

        finished = False
        success = False
        lose = 0
        if st["hp"] <= 0:
            # 气血归零：渡劫失败，扣除当前修为的 20%
            finished = True
            user = db.get_user(uid)
            lose = int(user["cultivation"] * config.TRIBULATION_FAIL_LOSS)
            db.change_cultivation(uid, -lose)
            del TRIB_STATE[uid]
        elif st["index"] >= st["total"]:
            # 挡下全部雷劫：突破成功
            finished = True
            success = True
            db.set_realm(uid, st["target"])
            del TRIB_STATE[uid]

        user = db.get_user(uid)
        payload = realm_info(user)
        payload.update({
            "ok": True,
            "finished": finished,
            "success": success,
            "correct": correct,
            "hp": st["hp"],
            "max_hp": st["max_hp"],
            "index": st["index"],
            "total": st["total"],
            "target_realm": st["target"],
            "target_realm_name": realm_name(st["target"]),
            "loss": lose,
            "gain": -lose,
            "battle_stats": battle_stats_payload(user),
        })
        return jsonify(payload)


# ---------- 存档（备份 / 迁移） ----------

@app.get("/api/save/export")
@login_required
def api_save_export():
    """导出当前账号的完整存档 JSON。"""
    save = db.export_user_data(session["user_id"])
    save["version"] = 1
    save["exported_at"] = int(time.time())
    return jsonify({"ok": True, "save": save})


@app.post("/api/save/import")
@login_required
def api_save_import():
    """导入存档：覆盖当前账号的修为/境界/已背单词/关卡进度。"""
    body = request.get_json(silent=True) or {}
    save = body.get("save")
    if not isinstance(save, dict):
        return jsonify({"ok": False, "error": "存档格式无效"}), 400
    try:
        db.import_user_data(session["user_id"], save)
    except ValueError as e:
        return jsonify({"ok": False, "error": "存档格式无效：" + str(e)}), 400
    user = db.get_user(session["user_id"])
    return jsonify({"ok": True, "user": user_payload(user)})


if __name__ == "__main__":
    db.init_db()
    host = os.environ.get("XIANXIA_HOST", "127.0.0.1")
    port = int(os.environ.get("XIANXIA_PORT", "5000"))
    print("=" * 52)
    print("  我靠修仙考上研究生 · 启动")
    print(f"  访问地址: http://{'127.0.0.1' if host in ('0.0.0.0', '127.0.0.1') else host}:{port}")
    print("=" * 52)
    app.run(host=host, port=port, debug=False)

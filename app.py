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
import hashlib
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
VENDOR = os.path.join(HERE, "vendor")
if os.path.isdir(VENDOR) and VENDOR not in sys.path:
    sys.path.insert(0, VENDOR)

try:
    from flask import Flask, jsonify, render_template, request, session, send_file
    from werkzeug.security import check_password_hash, generate_password_hash
except ImportError:
    # 例如 Linux 服务器上 vendor/ 里是 Windows 二进制依赖时，回退到系统 pip 安装的包
    if VENDOR in sys.path:
        sys.path.remove(VENDOR)
    from flask import Flask, jsonify, render_template, request, session, send_file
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

# ---------- 单词发音音频（服务端代理 + 本地缓存；供微信等不支持 TTS 的浏览器使用） ----------
TTS_CACHE_DIR = os.path.join(HERE, "instance", "tts_cache")
TTS_WORD_RE = re.compile(r"[A-Za-z0-9\u3040-\u30ff\u3400-\u9fff' .\-]{1,80}")
TTS_UA = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                   "(KHTML, like Gecko) Chrome/120.0 Safari/537.36"),
    "Referer": "https://dict.youdao.com/",
}
TTS_UPSTREAM = {
    "en": "https://dict.youdao.com/dictvoice?audio={w}&type=2",
    "ja": "https://dict.youdao.com/dictvoice?audio={w}&le=jap",
}


@app.get("/api/tts")
def api_tts():
    """单词发音（英文/日文），带磁盘缓存。"""
    word = (request.args.get("w") or "").strip()
    lang = request.args.get("lang", "en")
    if not word or lang not in TTS_UPSTREAM or not TTS_WORD_RE.fullmatch(word):
        return jsonify({"ok": False, "error": "参数错误"}), 400
    digest = hashlib.md5(f"{lang}|{word}".encode("utf-8")).hexdigest()
    path = os.path.join(TTS_CACHE_DIR, digest + ".mp3")
    if os.path.exists(path) and os.path.getsize(path) > 100:
        return send_file(path, mimetype="audio/mpeg", max_age=604800)
    url = TTS_UPSTREAM[lang].format(w=urllib.parse.quote(word))
    try:
        req = urllib.request.Request(url, headers=TTS_UA)
        with urllib.request.urlopen(req, timeout=6) as resp:
            data = resp.read()
        if len(data) < 100:
            raise ValueError("empty audio")
        os.makedirs(TTS_CACHE_DIR, exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
        return send_file(path, mimetype="audio/mpeg", max_age=604800)
    except Exception:
        app.logger.warning("TTS 获取失败: %s %s", lang, word)
        return jsonify({"ok": False, "error": "发音获取失败"}), 502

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
    lang = request.args.get("lang") or None
    q = (request.args.get("q") or "").strip() or None
    limit = min(200, max(1, int(request.args.get("limit", 50))))
    offset = max(0, int(request.args.get("offset", 0)))
    categories = None
    if lang == "jp":
        categories = ["jp"]
    elif lang == "en":
        categories = ["cet4", "cet6", "kaoyan"]
    total, items = db.get_learned(session["user_id"], category, q, limit, offset, categories)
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
    ("幽冥狼王", "月色下，你误入狼谷。守护兽【{enemy}】率领狼群将你围住，幽绿的双眼在暗处次第亮起。"),
    ("金晴蟾王", "灵泉边蛙鸣四起。守护兽【{enemy}】鼓着金瞳拦在泉口，吐出一口毒雾，潭水瞬间泛起异色。"),
    ("火麟兽", "火山口旁的万年火莲即将成熟。守护兽【{enemy}】踩着岩浆缓缓现身，一声怒吼震得山石滚落。"),
    ("冰晶蛛母", "寒潭深处结出千年冰髓。守护兽【{enemy}】从冰层下爬出，蛛丝上挂满霜刃，寒气逼人。"),
    ("墨羽夜枭", "古木参天的林间，月华如洗。守护兽【{enemy}】自树冠悄无声息地掠下，羽间带着寒光。"),
    ("百眼蜈蚣", "地脉灵穴中灵液涌动。守护兽【{enemy}】从岩缝中钻出，百足踏地如闷雷，毒气四溢。"),
    ("银背雷猿", "雷霆崖上雷木将熟。守护兽【{enemy}】捶胸咆哮，引动漫天雷光，崖顶云层翻滚不息。"),
    ("珊瑚龙龟", "海底珊瑚宫藏有一颗避水珠。守护兽【{enemy}】缓缓浮起，甲壳上流转着幽蓝水光，挡住去路。"),
]
BEAST_WIN_TEXTS = [
    "你击败了【{enemy}】，成功摘取灵草！灵物入手，修为略有精进。",
    "【{enemy}】轰然倒地，灵药化作一道清光没入你的丹田。",
    "你以巧劲破开【{enemy}】的守势，宝物到手，山风都为之一清。",
]
BEAST_LOSE_TEXTS = [
    "你被【{enemy}】一记重击掀飞，只得狼狈遁走……所幸性命无碍，休整后再来挑战吧。",
    "【{enemy}】凶威太盛，你且战且退，最终带着一身伤退出了灵谷。",
]

EVIL_CULTIVATORS = [
    ("血手道人", "阴风骤起，黑雾中走出一名邪修【{enemy}】，狞笑道：『此路是我开！交出储物袋，留你全尸！』话不投机，大战一触即发！"),
    ("噬魂老魔", "你途经乱葬岗，忽闻桀桀怪笑。邪修【{enemy}】拦住去路：『好一具新鲜炉鼎，本座笑纳了！』看来今日难以善了！"),
    ("白骨散人", "官道旁尸气冲天，邪修【{enemy}】正在炼化阴魂，见你路过不由大喜：『又来一个送死的，正好喂我的白骨幡！』"),
    ("毒心娘子", "茶摊旁，一位美妇对你盈盈一笑，袖中却滑出淬毒匕首——正是邪修【{enemy}】！『小道士，借你心头血一用！』"),
    ("千面书生", "客栈中，一位温文尔雅的书生对你举杯相邀。杯中酒光一闪，映出的却是邪修【{enemy}】的冷笑。"),
    ("阴魂童子", "荒村雾起，一个垂髫童子蹦跳着拦住你，转眼化作邪修【{enemy}】，拍手笑道：『陪我玩呀，玩到死为止！』"),
    ("鬼医迷罗", "医馆招牌下，邪修【{enemy}】正替人『看病』，药方上写的却是夺命蛊虫。见你揭穿，他索性撕下伪装。"),
    ("煞星老鬼", "乱葬岗煞气冲天，邪修【{enemy}】自坟茔之间升起，身周缠绕着尸山血海般的煞气。"),
    ("万毒蛛娘", "毒雾谷中蛛网密布，邪修【{enemy}】倚着巨蛛笑盈盈道：『来都来了，就留下做我的养料吧。』"),
    ("炼尸真君", "停尸洞内阴火摇曳，邪修【{enemy}】正在炼尸，见你闯入大喜：『正好缺一具上等的材料！』"),
    ("剑魔孤鸿", "断桥之上剑意森然，剑魔【{enemy}】横剑而立：『留下你的剑道心得，饶你不死！』"),
    ("摄魂妖道", "灵田上空阴风阵阵，妖道【{enemy}】正摄人魂魄，听见脚步声缓缓回头，眼中血光一闪。"),
]
EVIL_WIN_TEXTS = [
    "你击退了邪修【{enemy}】，浩然正气涤荡四方！此战之后，你对大道感悟更深一分。",
    "邪修【{enemy}】见势不妙，抛下一句狠话狼狈遁走。你收剑而立，剑心愈发通透。",
    "【{enemy}】的邪术被一一破去，最终被你打得魂飞魄散，天地为之一净。",
]
EVIL_LOSE_TEXTS = [
    "你败在【{enemy}】手下，被夺走些许灵力，狼狈遁走……君子报仇，十年不晚！",
    "【{enemy}】的邪术层出不穷，你一时不察吃了大亏，只得先行撤退。",
]

HELP_STORIES = [
    "一位落魄散修拦住你的去路，恳求道：『道友留步！我偶得一枚上古玉简，记载着失传丹方，可惜其中文字晦涩难懂。可否助我辨认其中残文？』",
    "路边一位受伤的采药人向你招手：『小友，我在山涧捡到一块刻满外域文字的奇石，据说能解我中的寒毒，你能帮我看看这上面的字吗？』",
    "一位老修士抚须长叹：『老朽参悟这卷残经已有三载，只差最后几句箴言便可突破瓶颈。小友可否为老朽一解疑难？』",
    "渡口的老艄公拦住你：『年轻人，这石碑上的洋文我看不懂，你能帮我念念吗？』",
    "小庙里的小和尚捧着经书发愁：『施主，这段外文经文我参不透，可否指点一二？』",
    "集市上，一位货郎对着一封外域商队的信直挠头：『帮帮忙，这信里说的到底是什么意思？』",
    "一位走火入魔的散修拦住你，满头冷汗：『快……帮我念出这行字，若能镇压心魔，必有重谢！』",
    "山道上，采药老妪向你招手：『小友，这株灵草旁的木牌写着啥？老身不识字啊。』",
    "一位落魄书生在破庙前踱步：『道友，这残卷上的洋文若解不出，我就要错过科考了！』",
    "一只传讯纸鹤落在你肩头，上面写着你读不懂的外域文字，一位路过的修士请你帮忙辨认。",
    "灵兽园里，驯兽师正对着一块兽皮发愁：『这兽皮上的字谁认得？急死我了！』",
    "一位丹师捧着丹方急得团团转：『这丹方少一味药，偏偏药名是我不识的古文！』",
]
HELP_OK = "对方感激涕零：『多谢道友相助！这颗聚气丹聊表谢意，愿道友道途坦荡！』你顿觉心中通明，修为有所长进。"
HELP_OK_TEXTS = [
    "对方感激涕零：『多谢道友相助！这颗聚气丹聊表谢意。』你顿觉心中通明，修为有所长进。",
    "对方长舒一口气：『道友真是深藏不露！这枚灵石请务必收下。』你道心愈发澄澈。",
    "对方连连作揖：『若不是道友，我今日便要出大丑了！』一股暖意在你心中流转。",
]
HELP_MOCK = [
    "对方脸色骤变，讥讽道：『就这水平还出来行侠仗义？回洞府再背两年单词吧！』",
    "对方嗤笑一声：『呵，连这词都不认识，我看你才是需要被帮助的人！』",
    "对方摇头叹道：『四六级都没过的废物，也敢自称修士？笑煞我也！』",
    "对方冷冷道：『还以为遇上了高人，原来是个连残文都不识的草包！』",
    "对方上下打量你一番：『就这点墨水，也学人出来结善缘？』",
    "对方撇撇嘴：『我还以为遇上了隐世高人，原来是个半桶水。』",
    "对方阴阳怪气：『哟，这位道友的学识，怕是连山门口的告示都看不懂吧？』",
    "对方叹气摆手：『罢了罢了，指望你不如去求菩萨。』",
]

# 秘境寻宝（新事件类型：解出外域文字即可获得机缘）
TREASURES = [
    {"name": "秘境古玉简", "story": "你在秘境深处拾到一枚上古玉简，其上用外域古文刻着一行字。若解出其意，或可得一份传承。",
     "ok_text": "玉简化作一道流光没入你的眉心，传承入脑，修为大增！",
     "fail_text": "古文之意未能解出，玉简灵光渐渐黯淡，传承与你失之交臂。"},
    {"name": "洞府残卷", "story": "废弃洞府的蒲团下压着半卷残经，墨迹里混着一行洋文，似乎藏着一段被遗忘的玄机。",
     "ok_text": "残经上的文字化作点点星光没入识海，你顿觉灵台清明。",
     "fail_text": "你琢磨半晌也没解出其中真意，残经无风自燃，化作灰烬。"},
    {"name": "海市残碑", "story": "海市蜃楼散去后，沙滩上留下一块刻满外域文字的石碑，灵光隐隐，似在等待有缘人。",
     "ok_text": "石碑应声碎裂，一缕古老传承没入你的眉心。",
     "fail_text": "碑上灵光散去，化作一块寻常顽石，被潮水渐渐淹没。"},
    {"name": "灵泉石匣", "story": "灵泉底沉着一只石匣，匣盖上刻着一句谜语般的洋文——解不开，便打不开。",
     "ok_text": "石匣咔哒一声开启，里面静静躺着灵石与一卷古法。",
     "fail_text": "匣盖上的灵纹一闪而灭，任凭你如何推拉，石匣纹丝不动。"},
    {"name": "古塔壁画", "story": "荒废古塔的壁画角落有一行世人难辨的文字，据说是塔主留下的钥匙。",
     "ok_text": "壁画上的文字亮起，一幅行功图卷凭空浮现，没入你的丹田。",
     "fail_text": "壁画上的文字渐渐隐去，行功图卷消散无踪，只余斑驳墙影。"},
    {"name": "星陨碎片", "story": "天外陨石表面浮着一行奇异的符文，似有灵智，仿佛正等着能读懂它的人回应。",
     "ok_text": "陨石轻鸣，星辉涌入你的丹田，修为又一次精进。",
     "fail_text": "陨石上的符文黯淡下去，整块碎片缓缓沉入土中，再无动静。"},
    {"name": "药园木牌", "story": "隐世药园的木牌上写着外域文字的警示，读懂它，才能安全入内采药。",
     "ok_text": "木牌上的警示化作一道结界，为你敞开药园之门，灵药任采。",
     "fail_text": "药园结界骤然合拢，将你挡在门外，只能望药兴叹。"},
    {"name": "剑冢残铭", "story": "剑冢中一柄断剑插入巨石，剑身铭文古怪，读懂了或可唤醒沉睡的剑灵。",
     "ok_text": "断剑铮鸣，剑灵认你为主，一缕剑意直入心间。",
     "fail_text": "断剑剑鸣一滞，重新归于沉寂，剑灵终究没有苏醒。"},
    {"name": "鱼腹信笺", "story": "你剖开一尾灵鱼，鱼腹中竟藏着一封写满外域文字的旧信。",
     "ok_text": "旧信展开，其中记载着一门秘术，你小心收好，受益匪浅。",
     "fail_text": "旧信在你手中自燃成灰，被一阵江风吹散。"},
    {"name": "雾中楼阁", "story": "雾中若隐若现的楼阁门上挂着一副洋文对联，读懂了，门便会自行开启。",
     "ok_text": "楼阁之门吱呀开启，里面宝物满堂，灵光扑面而来。",
     "fail_text": "楼阁之门重新隐入雾中，仿佛从未出现过一般。"},
]


def make_trial(category, difficulty, level, cultivation, realm, atk_bonus=0, hp_bonus=0):
    """生成一次历练的事件序列（战斗 / 帮助 / 秘境寻宝，最后一战为压轴）。"""
    n = TRIAL_EVENT_COUNT.get(difficulty, 3)
    kinds = []
    # 前 n-1 个事件：战斗/帮助/寻宝随机；事件较多时保证至少一次非战斗事件
    for _ in range(n - 1):
        kinds.append(random.choices(["battle", "help", "treasure"],
                                    weights=[5, 3, 2])[0])
    if n >= 3 and "help" not in kinds and "treasure" not in kinds:
        kinds[random.randrange(len(kinds))] = random.choice(["help", "treasure"])
    kinds.append("battle")  # 压轴必为战斗

    events = []
    for kind in kinds:
        if kind == "battle":
            variant = random.choice(["beast", "evil"])
            if variant == "beast":
                name, story = random.choice(BEASTS)
                win_pool, lose_pool = BEAST_WIN_TEXTS, BEAST_LOSE_TEXTS
            else:
                name, story = random.choice(EVIL_CULTIVATORS)
                win_pool, lose_pool = EVIL_WIN_TEXTS, EVIL_LOSE_TEXTS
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
                "win_text": random.choice(win_pool).format(enemy=name),
                "lose_text": random.choice(lose_pool).format(enemy=name),
            })
        elif kind == "help":
            events.append({
                "type": "help",
                "variant": "help",
                "story": random.choice(HELP_STORIES),
                "ok_text": random.choice(HELP_OK_TEXTS),
                "mock_texts": HELP_MOCK,
            })
        else:
            t = random.choice(TREASURES)
            events.append({
                "type": "treasure",
                "variant": "treasure",
                "name": t["name"],
                "story": t["story"],
                "ok_text": t["ok_text"],
                "fail_text": t["fail_text"],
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
    elif event.get("type") == "treasure" and event.get("won"):
        gain += config.CULTIVATION_TREASURE_OK

    cultivation = db.change_cultivation(uid, gain)
    user = db.get_user(uid)
    result = realm_info(user)
    result.update({"ok": True, "cultivation": cultivation, "gain": cultivation - old_cult,
                   "battle_stats": battle_stats_payload(user)})

    # 历练掉落：战斗胜利 / 秘境寻宝成功均有概率
    drops = []
    if event.get("type") == "battle" and event.get("won"):
        if random.random() < config.TRIAL_DROP_CHANCE:
            drop = db.roll_drop(config.trial_loot_tier(user["realm"] or 0))
            drops.append(db.add_item(uid, drop["name"], drop["slot"], drop["rarity"],
                                     drop["atk"], drop["hp"], drop["desc"]))
    elif event.get("type") == "treasure" and event.get("won"):
        if random.random() < config.TREASURE_DROP_CHANCE:
            drop = db.roll_drop(config.trial_loot_tier(user["realm"] or 0))
            drops.append(db.add_item(uid, drop["name"], drop["slot"], drop["rarity"],
                                     drop["atk"], drop["hp"], drop["desc"]))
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
    """引动雷劫：需大圆满方可尝试；只从当前语言词库的已背单词抽题。"""
    uid = session["user_id"]
    user = db.get_user(uid)
    realm = user["realm"] or 0
    if realm >= len(config.REALM_NAMES) - 1:
        return jsonify({"ok": False, "error": "已至炼虚化境，无需再渡雷劫"}), 400
    info = realm_info(user)
    if not info["can_breakthrough"]:
        stage = info["stage_name"]
        return jsonify({"ok": False, "error": f"当前为{info['realm_name']}{stage}，需修至大圆满方可引动雷劫"}), 400

    data = request.get_json(silent=True) or {}
    lang = data.get("lang") or ""
    categories = None
    lang_label = ""
    if lang == "jp":
        categories = ["jp"]
        lang_label = "日语"
    elif lang == "en":
        categories = ["cet4", "cet6", "kaoyan"]
        lang_label = "英语"

    target = realm + 1
    want = config.TRIBULATION_WORDS[target]
    pool = db.get_learned_pool(uid, categories=categories)
    if len(pool) < 3:
        return jsonify({"ok": False,
                        "error": f"{lang_label}已背单词不足 3 个，无法凝聚词盾渡劫"}), 400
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

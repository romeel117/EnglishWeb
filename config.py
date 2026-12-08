# -*- coding: utf-8 -*-
"""游戏全局配置：难度、计时规则、修为成长等。"""

# 难度配置：每关单词数
DIFFICULTIES = {
    "easy":   {"label": "简单", "words_per_level": 10, "enemy_bonus": 0},
    "medium": {"label": "中等", "words_per_level": 20, "enemy_bonus": 8},
    "hard":   {"label": "困难", "words_per_level": 50, "enemy_bonus": 16},
}

# 词库类别
CATEGORIES = {
    "cet4":   {"label": "四级词汇", "file": "cet4.json"},
    "cet6":   {"label": "六级词汇", "file": "cet6.json"},
    "kaoyan": {"label": "考研词汇", "file": "kaoyan.json"},
}

# 计时规则：答题时长恒在 [MIN_ANSWER_SECONDS, MAX_ANSWER_SECONDS] 之间
MIN_ANSWER_SECONDS = 6
MAX_ANSWER_SECONDS = 15

# 修为影响系数：每 1 点修为使倒计时缩短 0.2 秒（45 点修为即达 6 秒下限）
CULTIVATION_TIME_STEP = 0.2
# 敌人修为影响系数（敌人修为越高，倒计时越短）
ENEMY_TIME_STEP = 0.2

# 修为成长
CULTIVATION_PER_CORRECT = 2      # 修炼模式答对一题
CULTIVATION_PER_CORRECT_BATTLE = 1   # 战斗/帮助中答对一题
CULTIVATION_BATTLE_WIN = 6       # 战斗胜利额外奖励
CULTIVATION_HELP_OK = 4          # 帮助成功奖励
CULTIVATION_MAX = 120

# ---------- 境界与突破 ----------
REALM_NAMES = ["炼气期", "筑基期", "金丹期", "元婴期", "化神期", "炼虚期"]
# 每个境界突破所需修为：炼气 20 → 筑基 40 → 金丹 60 → 元婴 80 → 化神 100 → 炼虚
THRESHOLDS = [20, 40, 60, 80, 100]

# ---------- 雷劫（大境界突破） ----------
# 目标境界 -> 需要挡下的雷劫单词数（境界越高越多，最多 100）
TRIBULATION_WORDS = {1: 10, 2: 25, 3: 40, 4: 60, 5: 100}
# 目标境界 -> 每道雷劫伤害（境界越高伤害越高）
TRIBULATION_DAMAGE = {1: 17, 2: 22, 3: 27, 4: 32, 5: 37}
# 渡劫失败扣除修为比例
TRIBULATION_FAIL_LOSS = 0.2

# 主角战斗属性
PLAYER_BASE_HP = 100
PLAYER_BASE_ATK = 12
PLAYER_ATK_PER_CULTIVATION = 0.7
PLAYER_HP_PER_CULTIVATION = 0.8

# 敌人属性（与关卡及难度挂钩，由前端计算，此处提供基准）
ENEMY_BASE_HP = 60
ENEMY_BASE_ATK = 10
ENEMY_HP_PER_LEVEL = 10
ENEMY_ATK_PER_LEVEL = 1.2
ENEMY_CULTIVATION_PER_LEVEL = 4   # 敌人修为 = 关卡 × 此值（越深敌人越强，倒计时越短）
ENEMY_MAX_CULTIVATION = 90

# 战斗伤害浮动
DAMAGE_FLOAT = 0.15


def answer_seconds(cultivation, enemy_cultivation=0, mode="cultivate"):
    """根据修为计算答题倒计时（秒），恒在 [6, 15] 之间。

    - 修炼/帮助：自身修为越高思考时间越短
    - 战斗-敌人回合：敌人修为越高倒计时越短
    - 战斗-主角回合：自身修为越高思考时间越短
    """
    if mode == "enemy":
        t = MAX_ANSWER_SECONDS - enemy_cultivation * ENEMY_TIME_STEP
    else:
        t = MAX_ANSWER_SECONDS - cultivation * CULTIVATION_TIME_STEP
    return max(MIN_ANSWER_SECONDS, min(MAX_ANSWER_SECONDS, round(t, 1)))


def enemy_stats(level, difficulty):
    """根据关卡与难度计算敌人属性（修为、气血、攻击力）。"""
    diff = DIFFICULTIES.get(difficulty, DIFFICULTIES["easy"])
    cultivation = min(ENEMY_MAX_CULTIVATION,
                      level * ENEMY_CULTIVATION_PER_LEVEL + diff["enemy_bonus"])
    hp = int(ENEMY_BASE_HP + (level - 1) * ENEMY_HP_PER_LEVEL + diff["enemy_bonus"] * 2)
    atk = round(ENEMY_BASE_ATK + (level - 1) * ENEMY_ATK_PER_LEVEL + diff["enemy_bonus"] * 0.5, 1)
    return {"cultivation": int(cultivation), "hp": hp, "atk": atk}


def player_stats(cultivation):
    """根据修为计算主角战斗属性。"""
    hp = int(PLAYER_BASE_HP + cultivation * PLAYER_HP_PER_CULTIVATION)
    atk = round(PLAYER_BASE_ATK + cultivation * PLAYER_ATK_PER_CULTIVATION, 1)
    return {"hp": hp, "atk": atk}

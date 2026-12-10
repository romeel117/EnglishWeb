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
    "jp":     {"label": "日语词汇", "file": "jp.json"},
}

# 计时规则：答题时长恒在 [MIN_ANSWER_SECONDS, MAX_ANSWER_SECONDS] 之间
MIN_ANSWER_SECONDS = 6
MAX_ANSWER_SECONDS = 15

# 修为影响系数：每 1 点修为使倒计时缩短 0.02 秒（450 点修为即达 6 秒下限）
CULTIVATION_TIME_STEP = 0.02
# 敌人修为影响系数（敌人修为越高，倒计时越短）
ENEMY_TIME_STEP = 0.2

# 修为成长（修炼是主来源，远大于历练/副本）
CULTIVATION_PER_CORRECT = 5          # 修炼模式答对一题
CULTIVATION_PER_CORRECT_BATTLE = 1   # 历练/副本战斗中答对一题
CULTIVATION_TRIAL_WIN = 2            # 历练战斗胜利
CULTIVATION_TRIAL_HELP = 2           # 历练帮助成功
CULTIVATION_DUNGEON_WAVE = 2         # 副本每波胜利
CULTIVATION_DUNGEON_CLEAR = 10       # 副本通关

# ---------- 境界与十阶小境界 ----------
REALM_NAMES = ["炼气期", "筑基期", "金丹期", "元婴期", "化神期", "炼虚期"]
STAGES_PER_REALM = 10


def stage_cost(realm):
    """第 realm 个境界中，每提升一个小境界（阶）所需修为。"""
    return 10 * (realm + 1)


def realm_total(realm):
    """第 realm 个境界从一阶到大圆满所需总修为。"""
    return stage_cost(realm) * STAGES_PER_REALM


def realm_start(realm):
    """进入第 realm 个境界时的累计修为。"""
    return sum(realm_total(i) for i in range(realm))


CULTIVATION_MAX = realm_start(len(REALM_NAMES))   # 总修为上限（炼虚大圆满）


def realm_stage_info(cultivation, realm):
    """计算小境界信息：stage 0-9 表示一阶到十阶，10 表示大圆满。"""
    realm = max(0, min(len(REALM_NAMES) - 1, int(realm)))
    start = realm_start(realm)
    total = realm_total(realm)
    cost = stage_cost(realm)
    prog = max(0, min(total, cultivation - start))
    stage = min(STAGES_PER_REALM, prog // cost)
    if stage >= STAGES_PER_REALM:
        stage_name = "大圆满"
        stage_progress = 100
    else:
        stage_name = f"{'一二三四五六七八九十'[stage]}阶"
        stage_progress = round((prog - stage * cost) / cost * 100)
    return {
        "realm": realm,
        "realm_name": REALM_NAMES[realm],
        "stage": stage,
        "stage_name": stage_name,
        "progress": stage_progress,
        "realm_progress": round(prog / total * 100),
        "realm_progress_value": prog,
        "realm_total": total,
        "stage_cost": cost,
        "can_breakthrough": realm < len(REALM_NAMES) - 1 and stage >= STAGES_PER_REALM,
    }

# ---------- 雷劫（大境界突破，需大圆满） ----------
# 目标境界 -> 需要挡下的雷劫单词数（境界越高越多，最多 100）
TRIBULATION_WORDS = {1: 10, 2: 25, 3: 40, 4: 60, 5: 100}
# 目标境界 -> 每道雷劫伤害（境界越高伤害越高）
TRIBULATION_DAMAGE = {1: 17, 2: 22, 3: 27, 4: 32, 5: 37}
# 渡劫失败扣除修为比例
TRIBULATION_FAIL_LOSS = 0.2

# ---------- 装备 ----------
EQUIP_SLOTS = {
    "weapon": {"label": "武器", "icon": "🗡️"},
    "armor": {"label": "护甲", "icon": "🛡️"},
    "talisman": {"label": "法宝", "icon": "🔮"},
}
RARITY_NAMES = {1: "凡品", 2: "灵品", 3: "玄品", 4: "地品", 5: "天品"}
RARITY_COLORS = {1: "#9aa4b2", 2: "#4ade80", 3: "#60a5fa", 4: "#c084fc", 5: "#f0d77b"}

# 每件装备模板：种类、品阶、基础属性与描述（描述为游戏内风味文案）
ITEM_TEMPLATES = [
    # ---- 武器（攻击） ----
    {"name": "青锋剑", "slot": "weapon", "rarity": 1, "atk": (3, 6), "hp": (0, 0),
     "desc": "凡铁所铸的入门长剑，剑身泛着淡淡青光，聊胜于无。"},
    {"name": "铁木刀", "slot": "weapon", "rarity": 1, "atk": (3, 6), "hp": (0, 0),
     "desc": "铁木削成的厚背刀，朴实无华，胜在结实耐用。"},
    {"name": "竹节棍", "slot": "weapon", "rarity": 1, "atk": (2, 5), "hp": (0, 0),
     "desc": "山中老竹削制，节节发力，是散修常用的兵器。"},
    {"name": "短匕", "slot": "weapon", "rarity": 1, "atk": (4, 7), "hp": (0, 0),
     "desc": "藏于袖中的短匕，出人意料，适合近身偷袭。"},
    {"name": "玄铁重剑", "slot": "weapon", "rarity": 2, "atk": (6, 10), "hp": (0, 0),
     "desc": "玄铁铸就，重逾百斤。剑未出鞘，已有沉雄之势。"},
    {"name": "寒铁枪", "slot": "weapon", "rarity": 2, "atk": (6, 10), "hp": (0, 0),
     "desc": "寒铁打造的长枪，枪尖泛着霜意，一枪既出如龙出水。"},
    {"name": "青竹剑", "slot": "weapon", "rarity": 2, "atk": (5, 9), "hp": (0, 0),
     "desc": "以百年灵竹炼制的软剑，轻灵飘逸，剑随身走。"},
    {"name": "灵纹匕首", "slot": "weapon", "rarity": 2, "atk": (7, 11), "hp": (0, 0),
     "desc": "刃上刻有灵纹的匕首，出手无声，专破护体罡气。"},
    {"name": "流云枪", "slot": "weapon", "rarity": 3, "atk": (12, 16), "hp": (0, 0),
     "desc": "枪出如云卷，一抹寒星去复来。金丹修士方能驾驭。"},
    {"name": "紫电刀", "slot": "weapon", "rarity": 3, "atk": (12, 16), "hp": (0, 0),
     "desc": "刀身缠绕紫电，劈砍之间雷光迸射，威势惊人。"},
    {"name": "霜华剑", "slot": "weapon", "rarity": 3, "atk": (11, 15), "hp": (0, 0),
     "desc": "剑锋所过结成霜花，寒气逼人，可冻结对手气血。"},
    {"name": "玄风双刃", "slot": "weapon", "rarity": 3, "atk": (13, 17), "hp": (0, 0),
     "desc": "双刃交错，快若旋风，防守反击皆宜。"},
    {"name": "赤霄剑", "slot": "weapon", "rarity": 4, "atk": (18, 24), "hp": (0, 0),
     "desc": "剑成之日，天降赤霞。斩妖除魔，锐不可当。"},
    {"name": "裂空刀", "slot": "weapon", "rarity": 4, "atk": (18, 24), "hp": (0, 0),
     "desc": "一刀斩出可裂虚空，刀鸣如雷，震慑四方。"},
    {"name": "惊鸿枪", "slot": "weapon", "rarity": 4, "atk": (17, 23), "hp": (0, 0),
     "desc": "枪若惊鸿，一瞬千里，元婴修士的成名之兵。"},
    {"name": "天罡剑", "slot": "weapon", "rarity": 4, "atk": (19, 25), "hp": (0, 0),
     "desc": "引天罡星力入剑，一剑既出，群邪避让。"},
    {"name": "斩仙飞刀", "slot": "weapon", "rarity": 5, "atk": (26, 34), "hp": (0, 0),
     "desc": "传说中曾斩落仙人的一柄飞刀，出鞘必见血。"},
    {"name": "诛魔剑", "slot": "weapon", "rarity": 5, "atk": (26, 34), "hp": (0, 0),
     "desc": "以魔血淬成的神剑，专克邪祟，戾气冲天。"},
    {"name": "焚天戟", "slot": "weapon", "rarity": 5, "atk": (25, 33), "hp": (0, 0),
     "desc": "戟身缠绕焚天之火，一击可烧尽百里山林。"},
    {"name": "无相剑", "slot": "weapon", "rarity": 5, "atk": (28, 36), "hp": (0, 0),
     "desc": "剑无形无相，随心而发，乃剑道至高之境。"},
    # ---- 护甲（生命） ----
    {"name": "粗布道袍", "slot": "armor", "rarity": 1, "atk": (0, 0), "hp": (10, 18),
     "desc": "最普通的粗布道袍，胜在轻便，能挡些山风碎石。"},
    {"name": "妖兽皮甲", "slot": "armor", "rarity": 1, "atk": (0, 0), "hp": (11, 19),
     "desc": "以低阶妖兽皮缝制，柔韧耐磨，可挡寻常刀剑。"},
    {"name": "竹甲", "slot": "armor", "rarity": 1, "atk": (0, 0), "hp": (9, 16),
     "desc": "老竹片串成的护甲，轻巧便宜，散修人手一件。"},
    {"name": "麻衣", "slot": "armor", "rarity": 1, "atk": (0, 0), "hp": (10, 17),
     "desc": "寻常麻衣，质朴无华，穿久了却自有一股道韵。"},
    {"name": "玄龟甲", "slot": "armor", "rarity": 2, "atk": (0, 0), "hp": (25, 35),
     "desc": "以千年玄龟之甲炼制，坚若磐石，护体宁神。"},
    {"name": "灵纹软甲", "slot": "armor", "rarity": 2, "atk": (0, 0), "hp": (24, 34),
     "desc": "软甲内绣灵纹，可卸去三成外力，行动自如。"},
    {"name": "青铜护心镜", "slot": "armor", "rarity": 2, "atk": (0, 0), "hp": (26, 36),
     "desc": "古战场遗落的护心镜，能挡致命一击。"},
    {"name": "虎皮战袍", "slot": "armor", "rarity": 2, "atk": (0, 0), "hp": (25, 35),
     "desc": "妖虎皮毛制成，兼具防御与威风。"},
    {"name": "紫金鳞衣", "slot": "armor", "rarity": 3, "atk": (0, 0), "hp": (45, 60),
     "desc": "紫金鳞片片相扣，水火不侵，是金丹修士的体面。"},
    {"name": "玄铁重甲", "slot": "armor", "rarity": 3, "atk": (0, 0), "hp": (48, 62),
     "desc": "玄铁锻打的重甲，刀枪不入，代价是略显笨重。"},
    {"name": "云纹法袍", "slot": "armor", "rarity": 3, "atk": (0, 0), "hp": (44, 58),
     "desc": "袍上云纹流转，可化虚为实，化解法术伤害。"},
    {"name": "赤炎战甲", "slot": "armor", "rarity": 3, "atk": (0, 0), "hp": (46, 60),
     "desc": "甲面赤纹如焰，灼热之气护体，近身者皆被烫退。"},
    {"name": "天蚕宝衣", "slot": "armor", "rarity": 4, "atk": (0, 0), "hp": (70, 90),
     "desc": "天蚕吐丝千年织就，轻如无物，却能抵挡元婴之怒。"},
    {"name": "地煞玄甲", "slot": "armor", "rarity": 4, "atk": (0, 0), "hp": (72, 92),
     "desc": "引地煞之气入甲，防御如大地般厚重不摧。"},
    {"name": "星辰战袍", "slot": "armor", "rarity": 4, "atk": (0, 0), "hp": (68, 88),
     "desc": "袍上点缀星辰碎屑，可借星光护体，越夜越坚。"},
    {"name": "修罗血甲", "slot": "armor", "rarity": 4, "atk": (0, 0), "hp": (74, 94),
     "desc": "血炼之甲，越战越强，煞气护体难以近身。"},
    {"name": "九霄羽衣", "slot": "armor", "rarity": 5, "atk": (0, 0), "hp": (110, 140),
     "desc": "以九霄雷羽织成，穿上便觉身轻如燕，雷劫难伤。"},
    {"name": "混元仙甲", "slot": "armor", "rarity": 5, "atk": (0, 0), "hp": (112, 142),
     "desc": "混元一气凝成的仙甲，万法不侵，唯有心魔可破。"},
    {"name": "太虚道袍", "slot": "armor", "rarity": 5, "atk": (0, 0), "hp": (108, 138),
     "desc": "道袍内藏太虚之气，攻守之间自成一方天地。"},
    {"name": "不灭金身甲", "slot": "armor", "rarity": 5, "atk": (0, 0), "hp": (115, 145),
     "desc": "传闻穿上此甲者，可修成不灭金身，肉身成圣。"},
    # ---- 法宝（攻击+生命） ----
    {"name": "聚灵珠", "slot": "talisman", "rarity": 1, "atk": (2, 4), "hp": (6, 10),
     "desc": "聚敛天地灵气的小珠子，日用不辍可养气安神。"},
    {"name": "护身符", "slot": "talisman", "rarity": 1, "atk": (2, 4), "hp": (6, 10),
     "desc": "长辈所赐的护身符，蕴含一缕清风护体。"},
    {"name": "引气铃", "slot": "talisman", "rarity": 1, "atk": (2, 3), "hp": (7, 11),
     "desc": "摇动时可引动四周灵气，助人入定。"},
    {"name": "灵纹玉佩", "slot": "talisman", "rarity": 1, "atk": (3, 5), "hp": (5, 9),
     "desc": "刻着灵纹的旧玉佩，触手温润，自有灵性。"},
    {"name": "八卦镜", "slot": "talisman", "rarity": 2, "atk": (4, 6), "hp": (12, 18),
     "desc": "照妖辨邪，镜光所及，邪祟退避三舍。"},
    {"name": "招魂铃", "slot": "talisman", "rarity": 2, "atk": (4, 6), "hp": (12, 18),
     "desc": "铃声可摄敌心神，也能镇住自身杂念。"},
    {"name": "风灵玉", "slot": "talisman", "rarity": 2, "atk": (4, 6), "hp": (11, 17),
     "desc": "内蕴风灵之力，可让持有者身轻如风。"},
    {"name": "五行石", "slot": "talisman", "rarity": 2, "atk": (5, 7), "hp": (12, 18),
     "desc": "五行之气环绕的小石，攻守兼资。"},
    {"name": "山河扇", "slot": "talisman", "rarity": 3, "atk": (7, 9), "hp": (22, 30),
     "desc": "扇面绘着万里山河，一扇动而风云变。"},
    {"name": "紫金葫芦", "slot": "talisman", "rarity": 3, "atk": (7, 9), "hp": (22, 30),
     "desc": "葫芦口可收人收物，内里别有洞天。"},
    {"name": "雷鸣珠", "slot": "talisman", "rarity": 3, "atk": (8, 10), "hp": (20, 28),
     "desc": "圆珠内蕴雷音，催动时雷鸣滚滚。"},
    {"name": "幻月镜", "slot": "talisman", "rarity": 3, "atk": (7, 9), "hp": (23, 31),
     "desc": "镜面如月，可幻化出虚实难辨的影像。"},
    {"name": "混元葫芦", "slot": "talisman", "rarity": 4, "atk": (10, 13), "hp": (36, 48),
     "desc": "内藏混元一气，收人收物，玄妙无穷。"},
    {"name": "星辰盘", "slot": "talisman", "rarity": 4, "atk": (10, 13), "hp": (36, 48),
     "desc": "星盘转动，可借星力布阵，攻防一体。"},
    {"name": "乾坤袋", "slot": "talisman", "rarity": 4, "atk": (9, 12), "hp": (38, 50),
     "desc": "袋中乾坤自成一方小世界，可纳百物。"},
    {"name": "太极印", "slot": "talisman", "rarity": 4, "atk": (11, 14), "hp": (36, 48),
     "desc": "阴阳太极流转，化力卸力，四两拨千斤。"},
    {"name": "阴阳轮", "slot": "talisman", "rarity": 5, "atk": (14, 18), "hp": (55, 75),
     "desc": "阴阳二气轮转不息，攻守兼备的无上法宝。"},
    {"name": "造化玉碟", "slot": "talisman", "rarity": 5, "atk": (14, 18), "hp": (55, 75),
     "desc": "传说中记载造化之妙的玉碟，持之可窥天机。"},
    {"name": "诛仙剑阵图", "slot": "talisman", "rarity": 5, "atk": (15, 19), "hp": (52, 72),
     "desc": "图录中藏着一座杀阵，展开便是剑雨如虹。"},
    {"name": "太初铃", "slot": "talisman", "rarity": 5, "atk": (14, 18), "hp": (58, 78),
     "desc": "太初第一声铃响，可镇万法，可醒沉沦。"},
]

# 掉落概率
TRIAL_DROP_CHANCE = 0.35        # 历练战斗胜利掉落装备概率
TREASURE_DROP_CHANCE = 0.45     # 秘境寻宝成功掉落装备概率
DUNGEON_WAVE_DROP_CHANCE = 0.2  # 副本波次胜利掉落概率
DUNGEON_WAVES = 3               # 每个副本的波次数量

# 秘境寻宝修为奖励
CULTIVATION_TREASURE_OK = 4

# 掉落品阶上限：历练按境界，副本按副本序号
def trial_loot_tier(realm):
    return max(1, min(5, realm + 1))


def dungeon_loot_tier(dungeon_index):
    return max(1, min(5, 1 + (dungeon_index - 1) // 4))

# 主角战斗属性
PLAYER_BASE_HP = 100
PLAYER_BASE_ATK = 12
PLAYER_ATK_PER_CULTIVATION = 0.08
PLAYER_HP_PER_CULTIVATION = 0.1

# 敌人属性（与关卡及难度挂钩，由前端计算，此处提供基准）
ENEMY_BASE_HP = 60
ENEMY_BASE_ATK = 10
ENEMY_HP_PER_LEVEL = 10
ENEMY_ATK_PER_LEVEL = 1.2
ENEMY_CULTIVATION_PER_LEVEL = 4   # 敌人修为 = 关卡 × 此值（越深敌人越强，倒计时越短）
ENEMY_MAX_CULTIVATION = 90
ENEMY_STAT_LEVEL_CAP = 50          # 敌人属性成长按关卡封顶，避免深关数值失控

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
    lv = min(level, ENEMY_STAT_LEVEL_CAP)
    cultivation = min(ENEMY_MAX_CULTIVATION,
                      lv * ENEMY_CULTIVATION_PER_LEVEL + diff["enemy_bonus"])
    hp = int(ENEMY_BASE_HP + (lv - 1) * ENEMY_HP_PER_LEVEL + diff["enemy_bonus"] * 2)
    atk = round(ENEMY_BASE_ATK + (lv - 1) * ENEMY_ATK_PER_LEVEL + diff["enemy_bonus"] * 0.5, 1)
    return {"cultivation": int(cultivation), "hp": hp, "atk": atk}


def player_stats(cultivation, atk_bonus=0, hp_bonus=0):
    """根据修为与装备加成计算主角战斗属性。"""
    hp = int(PLAYER_BASE_HP + cultivation * PLAYER_HP_PER_CULTIVATION) + int(hp_bonus)
    atk = round(PLAYER_BASE_ATK + cultivation * PLAYER_ATK_PER_CULTIVATION, 1) + atk_bonus
    return {"hp": hp, "atk": round(atk, 1)}


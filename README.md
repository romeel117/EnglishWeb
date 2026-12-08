# 仙途词录 · 修仙背单词游戏（Flask）

一个「Flask 风格」的修仙题材背单词网页游戏：以词入道，以考渡劫，以历练证长生。

## 启动

双击 `run.bat`（或执行 `python app.py`），浏览器访问 **http://127.0.0.1:5000**

> 依赖说明：Flask / waitress 已安装在项目内的 `vendor/` 目录（无需全局安装、无需 venv）。
> 若换用其它 Python 环境，需自行 `pip install flask`。

## 功能一览

| 需求 | 实现 |
| --- | --- |
| 登录 / 注册 | 弹窗式登录注册（SQLite 存储，密码哈希） |
| 登录后填写主角名字（道号） | 登录/注册后自动弹出起名框，可随机道号，个人中心可修改 |
| 左上角选择词库 | 四级(2607词) / 六级(2345词) / 考研(6705词) 三个词库切换 |
| 右上角个人中心 | 道号修改、境界/修为、各词库已背数、已背单词详情（搜索/筛选/分页）、**存档导出/导入** |
| 中间「开始游戏」与已背单词数 | 未登录显示「🔒 登录后可见」，登录后显示当前词库已背数 |
| 开始游戏 → 选难度 | 简单(10词/关)、中等(20词/关)、困难(50词/关) |
| 关卡列表 | 从第 1 关到已通关关卡，可下滑滚动；已通关/可挑战/未解锁标识 |
| 修炼玩法 | 单词 + 四个中文释义四选一，答对修为 +2，逐关推进；**修炼界面显示突破进度条** |
| 错词重背 | **答错/超时的单词自动排到队尾，稍后重新参悟**（修炼与历练问答均生效），直到答对才算掌握 |
| 突破与雷劫 | 修为达到当前境界上限（炼气20/筑基40/金丹60/元婴80/化神100）自动引动雷劫：从**已背单词**随机抽题，境界越高题数越多（10/25/40/60/100，上限100）、雷劫伤害越高；气血归零则**渡劫失败，扣除当前修为 20%**；挡下全部雷劫则晋升下一境界 |
| 历练玩法 | 剧情事件：守护兽战斗、邪修战斗、帮助他人（失败被嘲讽） |
| 回合制战斗 | 敌方出词你选释义（答对闪避/答错或超时受伤）→ 你出词（答对攻击/答错落空），HP 归零判定胜负 |
| 退出保留 | **退出修炼/历练后，已获得的修为、已背过的单词、关卡进度全部保留**（每次作答即时写入数据库） |
| 倒计时 | 所有答题环节 6~15 秒：敌人修为越高时间越短；自身修为越高思考时间越短 |
| 修为境界 | 炼气 → 筑基 → 金丹 → 元婴 → 化神 → 炼虚 |
| 存档系统 | 每次作答**自动保存**到 SQLite；个人中心可**导出 JSON 存档**（备份）与**导入存档**（迁移/恢复） |

## 存档系统与数据保存

- **自动保存**：所有进度（修为、境界、已背单词、关卡通关）在每次作答/通关时立即写入 `instance/xianxia.db`（SQLite），刷新页面、退出游戏、重启服务器都不会丢失。
- **导出存档**：个人中心 →「💾 导出存档」，得到 `xianxia_save_<用户名>_<日期>.json`，可备份。
- **导入存档**：个人中心 →「📂 导入存档」，选择导出的 JSON，即可把修为/境界/已背单词/关卡进度恢复到当前账号（覆盖当前进度，用户名密码不变）。
- **服务器备份**：直接复制 `instance/xianxia.db` 文件即可（建议停止服务器后复制）。

> 注意：导入存档会覆盖当前账号的进度；存档不包含密码，无法跨服务器转移登录账号，只转移游戏数据。

## 部署到域名服务器（可选）

项目已内置生产启动入口 `server.py`（使用 waitress，纯 Python，已装进 vendor/）。

```bash
# 1. 上传整个项目目录到服务器（包含 vendor/、data/、instance/）
# 2. 设置环境变量并启动：
export XIANXIA_SECRET="请替换为随机长串（openssl rand -hex 32）"
export XIANXIA_HOST="0.0.0.0"      # 监听所有网卡
export XIANXIA_PORT="8000"         # 端口（域名反代可继续用 80/443）
python server.py

# 或使用 server.bat（Windows）
```

环境变量说明：

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `XIANXIA_HOST` | 监听地址 | `127.0.0.1` |
| `XIANXIA_PORT` | 监听端口 | `8000`（app.py 为 5000） |
| `XIANXIA_SECRET` | 会话签名密钥，**生产必须设置** | 内置默认值（仅测试） |
| `XIANXIA_HTTPS` | 设为 `1` 时 Cookie 走 Secure（HTTPS 部署必开） | 关闭 |

生产建议：

1. 用 Nginx / Caddy 反向代理到 `127.0.0.1:8000`，并配置 HTTPS（Let's Encrypt）。
2. 把 `instance/xianxia.db` 放在持久磁盘上，不要随代码重新部署覆盖。
3. 定期备份 `instance/xianxia.db`（或用页面导出存档做用户级备份）。
4. 如用域名 + HTTPS，务必设置 `XIANXIA_SECRET` 和 `XIANXIA_HTTPS=1`。

## 项目结构

```
app.py                  Flask 主程序（页面 + 全部 API）
server.py               生产部署入口（waitress）
config.py               难度、计时、战斗属性、修为成长、雷劫配置
database.py             SQLite 数据层（用户/词库/记录/进度/存档导入导出）
data/cet4|cet6|kaoyan.json   游戏词库（构建产物）
data_raw/               原始下载词库
templates/index.html    单页前端
static/css/style.css    修仙风格样式
static/js/api.js|ui.js|main.js|game.js   前端逻辑与游戏引擎
tools/                  词库下载/构建、冒烟测试脚本
instance/xianxia.db     SQLite 数据库（自动创建，自动保存）
vendor/                 Flask、waitress 及依赖（本地，免安装）
```

## 词库来源

- 四级 / 六级：[qwerty-learner](https://github.com/RealKai42/qwerty-learner) `CET4_T.json` / `CET6_T.json`
- 考研：[qwerty-learner](https://github.com/RealKai42/qwerty-learner) `2025KaoYanHongBaoShu.json`（2025 红宝书）

重新构建：`python tools/download_words.py && python tools/build_wordbank.py`

## 主要 API

- `POST /api/register` `POST /api/login` `POST /api/logout` `GET /api/me`
- `POST /api/character` 设置道号
- `GET /api/overview` 已背单词统计（需登录）
- `GET /api/learned` 已背单词详情（搜索/筛选/分页）
- `GET /api/levels` 关卡信息（需登录）
- `GET /api/quiz` 生成四选一题目（修炼/战斗混卷）
- `POST /api/answer` 记录作答并结算修为（修为到达瓶颈时封顶，gain 返回实际增量）
- `POST /api/complete` 关卡通关
- `POST /api/trial/start` 生成历练事件序列（剧情+敌人属性）
- `POST /api/trial/report` 历练事件结算
- `POST /api/tribulation/start` 引动雷劫（修为已满时）：从已背单词随机抽题，返回题数/伤害/气血
- `POST /api/tribulation/answer` 雷劫逐题作答（服务端判定对错、扣血、渡劫成败，失败扣 20% 修为）
- `GET /api/save/export` 导出当前账号存档（JSON）
- `POST /api/save/import` 导入存档（覆盖修为/境界/已背单词/关卡进度）

## 境界与雷劫数值（config.py）

| 突破 | 需求修为 | 雷劫题数 | 每道雷劫伤害 |
| --- | --- | --- | --- |
| 炼气 → 筑基 | 20 | 10 | 17 |
| 筑基 → 金丹 | 40 | 25 | 22 |
| 金丹 → 元婴 | 60 | 40 | 27 |
| 元婴 → 化神 | 80 | 60 | 32 |
| 化神 → 炼虚 | 100 | 100 | 37 |

> 雷劫题目从「已背过的单词」中随机抽取；若已背单词不足目标题数，则以实际已背单词数为准（至少需 3 个单词才能渡劫）。
> 渡劫失败扣除当前修为的 20%，境界不变，可重新修炼再来。

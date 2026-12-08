# 我靠修仙考上研究生 · 修仙背单词游戏（Flask）

一个「Flask 风格」的修仙题材背单词网页游戏：以词入道，以考渡劫，以历练证长生。手机浏览器也能流畅游玩。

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
| 移动端适配 | **手机浏览器自动适配**：响应式布局（顶栏换行、选项单列、按钮加大触控区、弹窗自适应），iOS/Android 均可流畅游玩 |

## 存档系统与数据保存

- **自动保存**：所有进度（修为、境界、已背单词、关卡通关）在每次作答/通关时立即写入 `instance/xianxia.db`（SQLite），刷新页面、退出游戏、重启服务器都不会丢失。
- **导出存档**：个人中心 →「💾 导出存档」，得到 `xianxia_save_<用户名>_<日期>.json`，可备份。
- **导入存档**：个人中心 →「📂 导入存档」，选择导出的 JSON，即可把修为/境界/已背单词/关卡进度恢复到当前账号（覆盖当前进度，用户名密码不变）。
- **服务器备份**：直接复制 `instance/xianxia.db` 文件即可（建议停止服务器后复制）。

> 注意：导入存档会覆盖当前账号的进度；存档不包含密码，无法跨服务器转移登录账号，只转移游戏数据。

## 部署到域名服务器（可选）

> **只租域名还不够**：域名只是「门牌号」，还需要一台能运行 Python 的服务器（或托管平台）来跑程序。
> 项目已自带生产启动入口与部署配套文件。

### 路线 A：云服务器 / VPS（推荐，完全可控）

1. 购买一台 Linux 云服务器（阿里云/腾讯云/华为云，或海外 Vultr/DigitalOcean 等），装 Python 3.10+
2. 上传项目（二选一）：
   - **Git 克隆（推荐）**：`git clone https://gitee.com/romeel/english-web.git /opt/EnglishWeb`（需先在本地 `git push` 最新代码；私有仓库需配置访问令牌或 SSH 密钥）
   - **scp 上传**：`scp -r D:\EnglishWeb root@服务器IP:/opt/`（上传后得到 `/opt/EnglishWeb`）
3. 安装依赖（Linux 上 vendor 是 Windows 依赖，装系统包即可，代码会自动回退到系统包）：
   ```bash
   cd /opt/EnglishWeb
   sudo apt install -y python3-venv
   python3 -m venv .venv && source .venv/bin/activate
   pip install flask waitress
   ```
4. 设置环境变量并启动：
   ```bash
   export XIANXIA_SECRET="$(openssl rand -hex 32)"   # 会话密钥，生产必设
   export XIANXIA_HOST="127.0.0.1"
   export XIANXIA_PORT="8000"
   export XIANXIA_HTTPS="1"                          # 走 HTTPS 时开启
   python3 server.py
   ```
5. 用 Nginx 反向代理并配置 HTTPS：参考 [deploy/nginx.conf](deploy/nginx.conf)（含 80→443 跳转、证书示例）
6. 用 systemd 守护进程防崩溃：参考 [deploy/xianxia.service](deploy/xianxia.service)
7. 域名 DNS 解析到服务器公网 IP；国内服务器记得完成**域名备案**

> 更新代码：服务器上执行 `cd /opt/EnglishWeb && git pull`，然后 `sudo systemctl restart xianxia`。

### 路线 B：托管平台（省事，无需运维）

Railway / Render / Fly.io 等支持 Python 的平台也可以直接跑：
- 启动命令填 `python server.py`（或 `python app.py`）
- 设置环境变量 `XIANXIA_SECRET`、`XIANXIA_HOST=0.0.0.0`、`XIANXIA_PORT=<平台指定端口>`
- 务必挂载**持久磁盘**并把 `instance/` 放到持久卷上（SQLite 数据不能丢）
- ⚠️ Vercel / Netlify 这类纯静态/无状态平台**不适合**本游戏（需要常驻 Python 进程 + 持久 SQLite）

### 环境变量说明

| 变量 | 说明 | 默认 |
| --- | --- | --- |
| `XIANXIA_HOST` | 监听地址 | `127.0.0.1` |
| `XIANXIA_PORT` | 监听端口 | `8000`（app.py 为 5000） |
| `XIANXIA_SECRET` | 会话签名密钥，**生产必须设置** | 内置默认值（仅测试） |
| `XIANXIA_HTTPS` | 设为 `1` 时 Cookie 走 Secure（HTTPS 部署必开） | 关闭 |

### 生产注意事项

1. 用 Nginx / Caddy 反向代理到 `127.0.0.1:8000`，并配置 HTTPS（Let's Encrypt 免费证书）。
2. 把 `instance/xianxia.db` 放在持久磁盘上，**不要随代码重新部署覆盖**。
3. 定期备份 `instance/xianxia.db`（或用个人中心「导出存档」做用户级备份）。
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

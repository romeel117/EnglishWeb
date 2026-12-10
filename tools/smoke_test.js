/* Node 冒烟测试：最小 DOM 桩 + 真实服务器 API，驱动前端主流程。
   运行：node tools/smoke_test.js [base_url]
*/
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SERVER = process.argv[2] || 'http://127.0.0.1:5000';

function makeEl() {
  const el = {
    children: [],
    style: {},
    dataset: {},
    _handlers: {},
    _classes: new Set(),
    _text: '',
    _html: '',
    classList: {
      add: (c) => { el._classes.add(c); },
      remove: (c) => { el._classes.delete(c); },
      toggle: (c, f) => {
        const v = f !== undefined ? f : !el._classes.has(c);
        if (v) el._classes.add(c); else el._classes.delete(c);
        return v;
      },
      contains: (c) => el._classes.has(c),
    },
    addEventListener: (ev, fn) => {
      (el._handlers[ev] = el._handlers[ev] || []).push(fn);
    },
    appendChild: (c) => { el.children.push(c); return c; },
    insertBefore: (n, ref) => { el.children.push(n); return n; },
    removeChild: (c) => c,
    remove: () => {},
    querySelectorAll: () => el.children.slice(),
    querySelector: () => makeEl(),
    insertAdjacentHTML: () => {},
    set innerHTML(v) { el._html = String(v); },
    get innerHTML() { return el._html; },
    set textContent(v) { el._text = String(v); },
    get textContent() { return el._text; },
    set value(v) { el._value = String(v); },
    get value() { return el._value || ''; },
    set title(v) {},
    disabled: false,
    offsetHeight: 0,
    onclick: null,
  };
  return el;
}

const elements = new Map();
function el(id) {
  if (!elements.has(id)) elements.set(id, makeEl());
  return elements.get(id);
}

const docListeners = [];
global.document = {
  addEventListener: (ev, fn) => docListeners.push([ev, fn]),
  getElementById: (id) => el(id),
  querySelectorAll: () => [],
  querySelector: () => makeEl(),
  createElement: () => makeEl(),
  createTextNode: (t) => ({ textContent: t }),
  body: makeEl(),
};
global.window = {
  addEventListener: () => {},
  dispatchEvent: () => {},
  scrollTo: () => {},
};
global.performance = global.performance || { now: () => Date.now() };
if (!global.performance.now) global.performance.now = () => Date.now();
global.location = { href: SERVER + '/' };
const nativeFetch = global.fetch;
let jar = '';
global.fetch = async (url, opts) => {
  const headers = Object.assign({}, (opts && opts.headers) || {});
  if (jar) headers['Cookie'] = jar;
  const res = await nativeFetch(SERVER + url, Object.assign({}, opts, { headers }));
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie()
    : (res.headers.get('set-cookie') || '');
  const cookies = Array.isArray(raw) ? raw : raw ? [raw] : [];
  for (const c of cookies) {
    const entry = c.split(';')[0];
    const name = entry.split('=')[0].trim();
    const re = new RegExp('(^|;\\s*)' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=[^;]*');
    if (re.test(jar)) jar = jar.replace(re, () => entry);
    else jar = jar ? jar + '; ' + entry : entry;
  }
  return res;
};

const scripts = ['api.js', 'ui.js', 'audio.js', 'main.js', 'game.js']
  .map(f => fs.readFileSync(path.join(ROOT, 'static', 'js', f), 'utf-8'))
  .join('\n;\n');

const driver = `
;(async function driver() {
  const log = (...args) => console.log('SMOKE:', ...args);
  const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT FAIL: ' + msg); };
  const clickResultOk = () => {
    const handlers = (document.getElementById('resultOk')._handlers || {}).click || [];
    for (const fn of handlers) fn();
  };
  const waitFor = async (fn, timeoutMs, step) => {
    timeoutMs = timeoutMs || 20000; step = step || 200;
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) { if (fn()) return true; await sleep(step); }
    return false;
  };
  toast = (msg, cls) => console.log('TOAST[' + (cls || '') + ']:', msg);
  log('node', process.version);

  // 1) 初始化
  const ready = docListeners.filter(([ev]) => ev === 'DOMContentLoaded');
  for (const [, fn] of ready) await fn();
  await sleep(600);
  assert(S.stats && Object.keys(S.stats.categories).length === 4, 'stats loaded (4 wordbanks)');
  assert(S.stats.categories.jp && S.stats.categories.jp.total > 1000, 'japanese wordbank loaded');
  log('stats ok:', Object.keys(S.stats.categories).join(','),
      'japanese words:', S.stats.categories.jp.total);

  // 2) 注册 + 道号
  const uname = 'mem' + Date.now();
  const reg = await httpPost('/api/register', { username: uname, password: '123456' });
  assert(reg.ok, 'register');
  S.user = reg.user;
  const charRes = await httpPost('/api/character', { name: '\\u4e39\\u9752\\u5b50' });
  S.user = charRes.user;
  await refreshMe();
  assert(S.user.character_name === '\\u4e39\\u9752\\u5b50', 'character name');
  assert(S.user.realm === 0 && S.user.stage === 0, 'fresh realm/stage');
  assert(S.user.battle_stats && S.user.battle_stats.atk === 12, 'battle stats');
  log('register ok:', S.user.character_name, realmDisplay(S.user), 'atk', S.user.battle_stats.atk);

  // 2.1) 日语题库抽查
  const jq = await httpGet('/api/quiz?category=jp&difficulty=easy&mode=practice&count=5');
  assert(jq.questions.length === 5, 'jp quiz questions');
  assert(/[\u3040-\u30ff\u3400-\u9fff]/.test(jq.questions[0].word), 'jp word contains kana/kanji');
  assert(jq.questions[0].options.length === 4, 'jp quiz 4 options');
  log('jp quiz ok:', jq.questions[0].word);

  // 3) 未到大圆满时渡劫被拒绝
  try {
    await httpPost('/api/tribulation/start', {});
    assert(false, 'tribulation should be rejected before 大圆满');
  } catch (e) {
    assert(String(e.message).includes('大圆满'), 'gating message: ' + e.message);
  }

  // 4) 修炼：自由参悟（无关卡），10 词全对 → 修为 +50
  setNav('train');
  assert(document.getElementById('trainDiffs').children.length >= 3, 'train difficulty pills');
  await startCultivate();
  assert(Cult.questions.length === 10, 'practice 10 questions');

  // 4.0a) 修炼中切换到其他功能 → 自动取消修炼
  setNav('home');
  await sleep(200);
  assert(Cult.active === false, 'switching nav auto-cancels cultivation');
  assert(S.nav === 'home', 'nav switched to home');
  setNav('train');
  await sleep(200);
  await startCultivate();
  assert(Cult.questions.length === 10, 'practice restarted after nav cancel');
  log('nav switch auto-cancels cultivation ok');

  // 4.0) 「结束修炼」按钮：已绑定且能正常结束本次修炼
  const exitHandlers = (document.getElementById('cultExit')._handlers || {}).click || [];
  assert(exitHandlers.length > 0, 'cultExit button bound');
  for (const fn of exitHandlers) fn();
  await sleep(300);
  assert(document.getElementById('resultTitle').textContent.includes('结束修炼'),
    'exit cultivation shows result, got ' + document.getElementById('resultTitle').textContent);
  assert(Cult.active === false, 'cultivation ended by exit button');
  clickResultOk();
  await sleep(700);
  await startCultivate();
  assert(Cult.questions.length === 10, 'practice restarted after exit');
  log('cultivate exit button ok');

  for (let i = 0; i < Cult.questions.length; i++) {
    await onCultivateAnswer(Cult.questions[i].correct_index);
  }
  await sleep(300);
  assert(Cult.mastered.size === 10, '10 words mastered');
  assert(S.user.cultivation === 50, 'cultivation 50, got ' + S.user.cultivation);
  assert(S.user.stage === 5, 'stage 5 (六阶), got ' + S.user.stage);
  assert(S.user.realm === 0, 'still realm 0');
  assert(document.getElementById('cultProgressNum').textContent === '50/100',
    'realm progress 50/100, got ' + document.getElementById('cultProgressNum').textContent);
  clickResultOk();
  await sleep(700);
  log('cultivate (free practice) ok. cult 50, stage', S.user.stage_name);

  // 4.1) 已背单词按语言分开统计
  let enLearned = await httpGet('/api/learned?lang=en');
  assert(enLearned.total === 10, 'en learned 10, got ' + enLearned.total);
  let jpLearned = await httpGet('/api/learned?lang=jp');
  assert(jpLearned.total === 0, 'jp learned 0 before jp practice, got ' + jpLearned.total);
  const jpWord = (await httpGet('/api/quiz?category=jp&difficulty=easy&mode=practice&count=1')).questions[0];
  await httpPost('/api/answer', { category: 'jp', word: jpWord.word, correct: true, mode: 'cultivate' });
  jpLearned = await httpGet('/api/learned?lang=jp');
  assert(jpLearned.total === 1, 'jp learned 1 after answering, got ' + jpLearned.total);
  assert(jpLearned.items[0].category === 'jp', 'jp learned item category');
  enLearned = await httpGet('/api/learned?lang=en');
  assert(enLearned.total === 10, 'en learned unchanged, got ' + enLearned.total);
  log('learned split ok. en', enLearned.total, 'jp', jpLearned.total);

  // 4.2) 个人中心：英语/日语两个模块
  await openProfile();
  await sleep(900);
  assert(document.getElementById('learnedListEn').children.length > 0, 'profile en module rendered');
  assert(document.getElementById('learnedListJp').children.length > 0, 'profile jp module rendered');
  assert(document.getElementById('lmEnCount').textContent === '10',
    'en module count 10, got ' + document.getElementById('lmEnCount').textContent);
  assert(document.getElementById('lmJpCount').textContent === '1',
    'jp module count 1, got ' + document.getElementById('lmJpCount').textContent);
  log('profile split ok. en module', document.getElementById('learnedListEn').children.length,
      'jp module', document.getElementById('learnedListJp').children.length);

  // 5) 副本（关卡模式）：第 1 关 3 波战斗 → 通关 + 掉落
  setNav('dungeon');
  await waitFor(() => document.getElementById('dungeonList').children.length > 0);
  assert(S.dungeonInfo && S.dungeonInfo.total > 0, 'dungeon info');
  assert(document.getElementById('dungeonDiffs').children.length >= 3, 'dungeon difficulty pills');
  await startDungeon(1);
  assert(Battle.active, 'dungeon battle active');
  assert(Dun.waves.length === 3, '3 waves');
  Dun.player.atk = 99999;
  Battle.playerAtk = 99999;
  let guard = 0;
  while (!Dun.ended && guard < 200) {
    guard++;
    if (!Battle.active) { await sleep(250); continue; }
    Battle.playerAtk = 99999;
    if (!Battle.currentQ) { await sleep(120); continue; }
    await onBattleAnswer(Battle.currentQ.correct_index);
    await sleep(120);
  }
  await sleep(400);
  clickResultOk();
  await sleep(900);
  assert(S.dungeonInfo.completed === 1, 'dungeon 1 cleared, got ' + JSON.stringify(S.dungeonInfo));
  await loadEquipData();
  assert(S.equip && S.equip.items.length > 0, 'dungeon drops received');
  log('dungeon ok. cleared 1, items', S.equip.items.length, 'cult', S.user.cultivation);

  // 6) 装备穿戴 → 属性加成
  const item = S.equip.items.find(i => !i.equipped) || S.equip.items[0];
  await equipItem(item.id);
  await sleep(200);
  assert(S.equip.atk_bonus + S.equip.hp_bonus > 0, 'equip bonus applied');
  assert(S.user.battle_stats.atk_bonus + S.user.battle_stats.hp_bonus > 0 ||
         S.user.battle_stats.atk > 12 || S.user.battle_stats.hp > 100, 'battle stats boosted');
  log('equip ok. bonus atk', S.equip.atk_bonus, 'hp', S.equip.hp_bonus);

  // 7) 历练：完整跑完（战斗 + 帮助）
  setNav('trial');
  renderTrialDiffs();
  await startTrial();
  let tguard = 0;
  while (tguard < 16 && Trial.idx < Trial.events.length) {
    tguard++;
    const ev = Trial.events[Trial.idx];
    const ok = await waitFor(() =>
      !document.getElementById('trialNext').classList.contains('hidden') &&
      typeof document.getElementById('trialNext').onclick === 'function', 20000);
    if (!ok) break;
    Trial.playerAtk = 99999;
    document.getElementById('trialNext').onclick();
    await sleep(400);
    if (ev.type === 'battle') {
      let bg = 0;
      while (Battle.active && bg < 100) {
        bg++;
        if (!Battle.currentQ) { await sleep(120); continue; }
        await onBattleAnswer(Battle.currentQ.correct_index);
        await sleep(120);
      }
    } else {
      await waitFor(() => !!Trial.currentQ, 8000);
      if (Trial.currentQ) await onHelpAnswer(Trial.currentQ.correct_index);
    }
    await sleep(4500);
  }
  assert(Trial.idx >= Trial.events.length, 'trial finished, idx ' + Trial.idx + '/' + Trial.events.length);
  clickResultOk();
  await sleep(600);
  log('trial ok. events', Trial.events.length, 'cult', S.user.cultivation);

  // 8) 修为补满至大圆满 → 引雷劫 → 突破
  let me = await httpGet('/api/me');
  let fillGuard = 0;
  while (me.user.cultivation < me.user.threshold && fillGuard < 50) {
    fillGuard++;
    const pool = (await httpGet('/api/quiz?category=cet4&difficulty=easy&level=2&mode=cultivate')).questions;
    await httpPost('/api/answer', { category: 'cet4', word: pool[0].word, correct: true, mode: 'cultivate' });
    me = await httpGet('/api/me');
  }
  assert(me.user.can_breakthrough, 'can_breakthrough at 大圆满, cult ' + me.user.cultivation);
  // 8.0) 雷劫按当前语言抽题：日语已背太少应被拒绝
  try {
    await httpPost('/api/tribulation/start', { lang: 'jp' });
    assert(false, 'jp tribulation should be rejected (only 1 jp word)');
  } catch (e) {
    assert(String(e.message).includes('日语'), 'jp tribulation message: ' + e.message);
  }
  await refreshMe();
  assert(canBreakthrough(), 'ui canBreakthrough');
  await startTribulation(() => {});
  assert(Trib.state, 'tribulation started');
  assert(Trib.state.questions.every(q => q.category !== 'jp'),
    'tribulation uses english words only');
  let tg = 0;
  while (Trib.state && tg < 200) {
    tg++;
    const tq = Trib.state.questions[Trib.idx];
    await onTribAnswer(tq.correct_index);
  }
  assert(!Trib.state, 'tribulation finished');
  clickResultOk();
  await sleep(500);
  assert(S.user.realm === 1, 'realm advanced to 1, got ' + S.user.realm);
  assert(S.user.stage_name === '一阶', 'new realm starts at 一阶, got ' + S.user.stage_name);
  log('tribulation ok. realm', S.user.realm_name, S.user.stage_name, 'cult', S.user.cultivation);

  // 9) 存档导出/导入
  const exp = await httpGet('/api/save/export');
  assert(exp.save.words.length > 0, 'export includes words');
  assert(Array.isArray(exp.save.items) && exp.save.items.length > 0, 'export includes items');
  assert(exp.save.realm === 1, 'export realm 1');
  const imp = await httpPost('/api/save/import', { save: exp.save });
  assert(imp.ok && imp.user.realm === 1, 'import ok');
  await refreshMe();
  assert(S.equip && S.equip.items.length > 0, 'items restored');
  log('save export/import ok. words', exp.save.words.length, 'items', exp.save.items.length);

  log('SMOKE_ALL_PASS');
  process.exit(0);
})().catch((e) => { console.error('SMOKE_FAIL:', e && e.stack || e); process.exit(1); });
`;

new Function('docListeners', scripts + driver)(docListeners);

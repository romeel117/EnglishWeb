/* Node 冒烟测试：最小 DOM 桩 + 真实服务器 API，驱动前端主流程并断言关键结果。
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
    _text: '',
    _html: '',
    classList: {
      add: () => {}, remove: () => {},
      toggle: (c, f) => (f !== undefined ? f : true),
      contains: () => false,
    },
    addEventListener: (ev, fn) => {
      (el._handlers[ev] = el._handlers[ev] || []).push(fn);
    },
    appendChild: (c) => { el.children.push(c); return c; },
    insertBefore: (n, ref) => { el.children.push(n); return n; },
    removeChild: (c) => c,
    remove: () => {},
    querySelectorAll: (sel) => el.children.slice(),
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
// 保留 Node 原生 performance（undici fetch 依赖），前端只需 now()
global.performance = global.performance || { now: () => Date.now() };
if (!global.performance.now) global.performance.now = () => Date.now();
global.location = { href: SERVER + '/' };
const nativeFetch = global.fetch;
// Cookie 罐：模拟浏览器会话持久化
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

// ---------- 拼接全部前端脚本与测试驱动（共享同一作用域，模拟浏览器） ----------
const scripts = ['api.js', 'ui.js', 'main.js', 'game.js']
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
  toast = (msg, cls) => console.log('TOAST[' + (cls || '') + ']:', msg);
  log('node', process.version);

  // 1) 初始化
  const ready = docListeners.filter(([ev]) => ev === 'DOMContentLoaded');
  assert(ready.length >= 1, 'DOMContentLoaded handlers');
  for (const [, fn] of ready) await fn();
  await sleep(600);
  assert(S.stats && Object.keys(S.stats.categories).length === 3, 'stats loaded');
  log('stats ok:', Object.keys(S.stats.categories).join(','));

  // 2) 注册 + 道号
  const uname = 'smoke' + Date.now();
  const reg = await httpPost('/api/register', { username: uname, password: '123456' });
  assert(reg.ok, 'register');
  S.user = reg.user;
  const charRes = await httpPost('/api/character', { name: '\\u70df\\u96e8\\u884c\\u8005' });
  S.user = charRes.user;
  await refreshOverview();
  assert(S.user.character_name === '\\u70df\\u96e8\\u884c\\u8005', 'character name');
  log('user:', S.user.username, 'name:', S.user.character_name, 'overview:', JSON.stringify(S.overview));

  // 3) 难度 + 关卡
  await renderDiffGrid();
  assert(document.getElementById('diffGrid').children.length === 3, 'diff cards');
  S.difficulty = 'easy';
  showView('viewLevels');
  await loadLevels('easy');
  assert(document.getElementById('levelList').children.length > 0, 'level items');
  assert(S.levels.next_level === 1, 'next level 1');
  log('levels total:', S.levels.total_levels, 'completed:', S.levels.completed);

  // 4) 修炼整关（第 10 题时修为到 20 → 触发雷劫）
  S.level = 1;
  await startCultivate();
  const totalQ = Cult.questions.length;
  assert(totalQ === 10, 'cultivate 10 questions');
  for (let i = 0; i < totalQ; i++) await onCultivateAnswer(Cult.questions[i].correct_index);
  await sleep(300);
  assert(Cult.correctTotal === totalQ, 'all cultivate correct');
  // 4.1) 突破进度条应显示瓶颈已满
  assert(canBreakthrough(), 'bottleneck detected');
  assert(document.getElementById('cultProgressNum').textContent === '20/20',
    'progress num full, got ' + document.getElementById('cultProgressNum').textContent);
  // 4.2) 雷劫已自动引动，全部答对 → 突破成功
  for (let w = 0; w < 50 && !Trib.state; w++) await sleep(200);
  assert(Trib.state, 'tribulation started after cap');
  const tribTotal = Trib.state.total;
  assert(tribTotal === 10, 'tribulation draws 10 learned words, got ' + tribTotal);
  let tg = 0;
  while (Trib.state && tg < 200) {
    tg++;
    const tq = Trib.state.questions[Trib.idx];
    await onTribAnswer(tq.correct_index);
  }
  assert(!Trib.state, 'tribulation finished');
  clickResultOk();       // 渡劫成功
  await sleep(900);
  clickResultOk();       // 修炼结束
  await sleep(900);
  assert(S.user.realm === 1, 'realm advanced to 1, got ' + S.user.realm);
  assert(S.user.realm_name === REALM_NAMES[1], 'realm name upgraded');
  assert(S.user.cultivation === 20, 'cultivation stays at threshold, got ' + S.user.cultivation);
  assert(S.levels.completed === 1, 'level 1 completed by cultivate');
  await refreshOverview();
  assert(S.overview.total >= 10, 'learned words recorded');
  log('cultivate+tribulation ok. realm:', S.user.realm_name, 'completed:', S.levels.completed, 'learned:', S.overview.total);

  // 5) 历练整关（第 2 关，全部胜利）
  S.level = 2;
  await startTrial();
  await sleep(200);
  let guard = 0;
  while (Trial.idx < Trial.events.length && guard < 80) {
    guard++;
    const ev = Trial.events[Trial.idx];
    for (let w = 0; w < 40; w++) {
      if (typeof document.getElementById('trialNext').onclick === 'function') break;
      await sleep(250);
    }
    document.getElementById('trialNext').onclick();
    await sleep(250);
    if (ev.type === 'help') {
      await onHelpAnswer(Trial.currentQ.correct_index);
      await sleep(3200);
    } else {
      Trial.playerAtk = 99999;
      let round = 0;
      while (Trial.enemyHp > 0 && Trial.playerHp > 0 && Trial.mode === 'battle' && round < 40) {
        round++;
        await onBattleAnswer(Trial.currentQ.correct_index);
      }
      await sleep(4500);
    }
  }
  await sleep(800);
  assert(S.levels.completed === 2, 'trial completed level 2');
  log('trial ok. events:', Trial.events.length, 'completed:', S.levels.completed, 'cultivation:', S.user.cultivation);

  // 6) 强制战败 + 帮助失败嘲讥（分别用独立循环覆盖两个分支）
  // 6a) 帮助失败嘲讥
  let helpMockOk = false;
  for (let attempt = 0; attempt < 8 && !helpMockOk; attempt++) {
    S.level = 3;
    await startTrial();
    await sleep(200);
    if (Trial.events[0].type !== 'help') { continue; }
    const ev = Trial.events[0];
    await ensureQuiz();
    startHelp(ev);
    const wrongIdx = Trial.currentQ.correct_index === 0 ? 1 : 0;
    await onHelpAnswer(wrongIdx);
    const fbHtml = document.getElementById('helpFeedback').innerHTML;
    helpMockOk = Array.isArray(ev.mock_texts) && ev.mock_texts.some(t => fbHtml.includes(t.slice(0, 6)));
    assert(helpMockOk, 'help fail mock text shown');
    log('help-fail mock ok, attempt', attempt);
    await sleep(2500);  // 等待 finishTrialEvent 完成，避免影响下一轮
  }
  assert(helpMockOk, 'help fail mock tested');

  // 6b) 战斗失败
  let lossDone = false;
  for (let attempt = 0; attempt < 8 && !lossDone; attempt++) {
    S.level = 3;
    await startTrial();
    await sleep(200);
    if (Trial.events[0].type !== 'battle') { continue; }
    const ev = Trial.events[0];
    await ensureQuiz();
    startBattle(ev);
    Trial.playerHp = 1;
    const wrongIdx = Trial.currentQ.correct_index === 0 ? 1 : 0;
    await onBattleAnswer(wrongIdx);
    let shown = false;
    for (let w = 0; w < 60; w++) {
      if (document.getElementById('resultTitle').textContent === '历练失败') { shown = true; break; }
      await sleep(300);
    }
    assert(shown, 'battle loss result shown');
    log('battle-loss result ok, attempt', attempt);
    clickResultOk();
    lossDone = true;
  }
  assert(lossDone, 'battle loss tested');
  assert(S.levels.completed === 2, 'loss did not complete level');
  await sleep(300);

  // 7) 个人中心已背详情
  showOverlay('profileOverlay');
  await loadLearned(false);
  const learnedItems = document.getElementById('learnedList').children.length;
  assert(learnedItems > 0, 'learned list rendered');
  log('learned items:', learnedItems, 'total:', document.getElementById('profileTotal').textContent);

  // 8) 用户2：渡劫失败 → 扣除当前修为 20%
  await httpPost('/api/logout', {});
  const uname2 = 'smoke2' + Date.now();
  const reg2 = await httpPost('/api/register', { username: uname2, password: '123456' });
  S.user = reg2.user;
  await refreshOverview();
  S.category = 'cet4';
  S.difficulty = 'easy';
  S.level = 1;
  await startCultivate();
  for (let i = 0; i < Cult.questions.length; i++) {
    await onCultivateAnswer(Cult.questions[i].correct_index);
  }
  for (let w = 0; w < 50 && !Trib.state; w++) await sleep(200);
  assert(Trib.state, 'user2 tribulation started');
  let tg2 = 0;
  while (Trib.state && tg2 < 200) {
    tg2++;
    const tq = Trib.state.questions[Trib.idx];
    const wrong = (tq.correct_index + 1) % 4;
    await onTribAnswer(wrong);
  }
  assert(!Trib.state, 'user2 tribulation ended');
  clickResultOk();       // 渡劫失败
  await sleep(900);
  clickResultOk();       // 修炼结束
  await sleep(900);
  assert(S.user.realm === 0, 'user2 realm unchanged, got ' + S.user.realm);
  assert(S.user.cultivation === 16, 'user2 cultivation 20->16, got ' + S.user.cultivation);
  log('tribulation failure ok. realm:', S.user.realm_name, 'cultivation:', S.user.cultivation);

  // 9) 用户3：错词重排 + 退出修炼保留修为/已背词 + 退出历练刷新统计
  await httpPost('/api/logout', {});
  const uname3 = 'smoke3' + Date.now();
  const reg3 = await httpPost('/api/register', { username: uname3, password: '123456' });
  S.user = reg3.user;
  await refreshOverview();
  S.category = 'cet4';
  S.difficulty = 'easy';
  S.level = 1;
  await startCultivate();
  assert(Cult.levelWordCount === 10, 'level 1 has 10 words');
  const q1 = Cult.questions[0];
  await onCultivateAnswer(q1.correct_index);
  assert(Cult.mastered.size === 1, 'first word mastered');
  const q2 = Cult.questions[1];
  const wrongIdx2 = (q2.correct_index + 1) % 4;
  await onCultivateAnswer(wrongIdx2);
  assert(Cult.questions.length === 11, 'wrong word requeued, got ' + Cult.questions.length);
  assert(Cult.questions[10].word === q2.word, 'requeued word placed at end');
  assert(!Cult.mastered.has(q2.word), 'wrong word not mastered');
  assert(document.getElementById('cultIdx').textContent === '1', 'progress shows 1 mastered');
  log('wrong-word requeue ok. queue:', Cult.questions.length);
  // 退出修炼后修为与已背词保留
  const cultBeforeExit = S.user.cultivation;
  exitCultivate();
  await sleep(500);
  clickResultOk();
  await sleep(900);
  assert(S.user.cultivation === cultBeforeExit, 'cultivation preserved after exit, got ' + S.user.cultivation);
  assert(S.overview.total >= 1, 'learned words preserved after exit, got ' + S.overview.total);
  log('exit-cultivate preserve ok. cultivation:', S.user.cultivation, 'learned:', S.overview.total);

  // 退出历练：练习过的词自动保存（退出时刷新统计）
  const quizNew = await httpGet('/api/quiz?category=cet4&difficulty=easy&level=9&mode=cultivate');
  await httpPost('/api/answer', {
    category: 'cet4', word: quizNew.questions[0].word, correct: true, mode: 'cultivate',
  });
  const beforeExitTotal = S.overview.total;
  S.level = 2;
  await startTrial();
  await sleep(200);
  exitTrial();
  await sleep(500);
  clickResultOk();
  await sleep(1000);
  assert(S.overview.total === beforeExitTotal + 1,
    'trial exit refreshed learned count, got ' + S.overview.total + ' vs ' + (beforeExitTotal + 1));
  log('exit-trial refresh ok. learned:', S.overview.total);

  log('SMOKE_ALL_PASS');
  process.exit(0);
})().catch((e) => { console.error('SMOKE_FAIL:', e && e.stack || e); process.exit(1); });
`;

new Function('docListeners', scripts + driver)(docListeners);

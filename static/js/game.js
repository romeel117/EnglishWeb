/* ============ 游戏引擎：修炼 / 历练 / 副本 / 雷劫 / 装备 ============ */

/* ---------- 结算弹窗 ---------- */
let _resultCb = null;
function showResult(icon, title, html, cb) {
  document.getElementById('resultIcon').textContent = icon;
  document.getElementById('resultTitle').textContent = title;
  document.getElementById('resultText').innerHTML = html;
  _resultCb = cb || null;
  showOverlay('resultOverlay');
}
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('resultOk').addEventListener('click', () => {
    hideOverlay('resultOverlay');
    const cb = _resultCb;
    _resultCb = null;
    if (cb) cb();
  });
  document.getElementById('battleClose').addEventListener('click', () => {
    if (Battle.active) battleEnd(false);
  });
  document.getElementById('trialAbandon1').addEventListener('click', abandonTrial);
  document.getElementById('trialAbandon2').addEventListener('click', abandonTrial);
});

/* 放弃历练：保留已获得的修为/单词记录，回到历练面板 */
function abandonTrial() {
  if (Trial.helpCountdown) Trial.helpCountdown.cancel();
  Trial.helpCountdown = null;
  document.getElementById('trialStoryWrap').classList.add('hidden');
  document.getElementById('trialHelpWrap').classList.add('hidden');
  document.getElementById('trialIntro').classList.remove('hidden');
  document.getElementById('trialNext').classList.add('hidden');
  Trial.idx = Trial.events.length;
  refreshMe().then(() => toast('已放弃本次历练，进度已保存'));
}

function applyUserResp(resp) {
  if (!resp) return;
  ['cultivation', 'realm', 'realm_name', 'stage', 'stage_name', 'progress',
   'realm_progress', 'realm_progress_value', 'realm_total', 'stage_cost',
   'threshold', 'can_breakthrough', 'battle_stats'].forEach(k => {
    if (resp[k] !== undefined) S.user[k] = resp[k];
  });
  if (typeof updateTopbar === 'function') updateTopbar();
}

function canBreakthrough() {
  return !!(S.user && S.user.can_breakthrough);
}

/* ---------- 修炼 ---------- */
const Cult = {
  questions: [], idx: 0, levelWordCount: 0, level: 1,
  mastered: new Set(), correctTotal: 0, wrongTotal: 0, gainTotal: 0,
  countdown: null, locked: false, active: false,
};

function makeRetryQuestion(q) {
  const options = q.options.slice();
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  return {
    word: q.word, phonetic: q.phonetic, meaning: q.meaning,
    options, correct_index: options.indexOf(q.meaning),
  };
}

async function startCultivate() {
  try {
    const size = S.stats.difficulties[S.trainDifficulty].words_per_level;
    const data = await httpGet(
      `/api/quiz?category=${S.category}&difficulty=${S.trainDifficulty}&mode=practice&count=${size}`);
    if (!data.questions.length) { toast('词库暂无单词'); return; }
    Cult.questions = data.questions;
    Cult.idx = 0;
    Cult.level = null;
    Cult.levelWordCount = data.questions.length;
    Cult.mastered = new Set();
    Cult.correctTotal = 0;
    Cult.wrongTotal = 0;
    Cult.gainTotal = 0;
    Cult.locked = false;
    Cult.active = true;
    Cult.countdown = new Countdown(document.getElementById('cultCountdown'), () => onCultivateAnswer(-1));
    document.getElementById('cultIdx').textContent = '0';
    document.getElementById('cultTotal').textContent = Cult.levelWordCount;
    document.getElementById('cultVal').textContent = S.user.cultivation;
    updateCultProgress();
    setNav('practice');
    showCultivateQuestion();
  } catch (e) {
    toast('加载失败：' + e.message);
  }
}

function updateCultProgress() {
  if (!S.user) return;
  const el = document.getElementById('cultRealmNow');
  if (!el) return;
  const u = S.user;
  el.textContent = realmShort(u.realm_name) + (u.stage >= 10 ? '大圆满' : u.stage_name);
  document.getElementById('cultRealmNext').textContent =
    u.realm < REALM_NAMES.length - 1 ? REALM_NAMES[u.realm + 1] : '化境';
  document.getElementById('cultProgressNum').textContent = `${u.realm_progress_value}/${u.realm_total}`;
  document.getElementById('cultProgressFill').style.width = (u.realm_progress || 0) + '%';
  const hint = document.getElementById('cultBreakHint');
  hint.classList.toggle('hidden', !u.can_breakthrough);
  hint.textContent = u.can_breakthrough ? '⚡ 大圆满 · 可引雷劫突破' : '';
}

function showCultivateQuestion() {
  const q = Cult.questions[Cult.idx];
  document.getElementById('cultIdx').textContent = Cult.mastered.size;
  document.getElementById('cultWord').textContent = q.word;
  document.getElementById('cultPhonetic').textContent = q.phonetic ? `/${q.phonetic}/` : '';
  const opts = document.getElementById('cultOptions');
  opts.innerHTML = '';
  q.options.forEach((m, i) => {
    const b = document.createElement('button');
    b.className = 'option-btn';
    b.textContent = m;
    b.addEventListener('click', () => onCultivateAnswer(i));
    opts.appendChild(b);
  });
  const fb = document.getElementById('cultFeedback');
  fb.className = 'feedback';
  fb.textContent = '';
  Cult.locked = false;
  updateCultProgress();
  AudioMgr.speak(q.word); // 单词标准读音
  Cult.countdown.start(answerSeconds(S.user.cultivation, 0, 'cultivate'));
}

async function onCultivateAnswer(choice) {
  if (Cult.locked) return;
  Cult.locked = true;
  Cult.countdown.cancel();
  const q = Cult.questions[Cult.idx];
  const correct = choice === q.correct_index;
  const fb = document.getElementById('cultFeedback');
  const buttons = document.getElementById('cultOptions').querySelectorAll('.option-btn');
  buttons.forEach((b, i) => {
    b.disabled = true;
    if (i === q.correct_index) b.classList.add('correct');
  });
  if (choice >= 0 && choice !== q.correct_index) buttons[choice].classList.add('wrong');

  try {
    const resp = await httpPost('/api/answer', {
      category: S.category, word: q.word, correct, mode: 'cultivate',
    });
    if (correct) {
      Cult.correctTotal++;
      Cult.mastered.add(q.word);
      Cult.gainTotal += resp.gain;
      AudioMgr.sfx('correct');
      fb.className = 'feedback ok';
      fb.innerHTML = `参悟成功！「${esc(q.word)}」—— ${esc(q.meaning)}<br>` +
        (resp.gain > 0
          ? `<span class="gain">灵气入体，修为 +${resp.gain}（当前 ${resp.cultivation}）</span>`
          : `<span class="gain">大圆满已至，需引雷劫突破方可精进！</span>`);
      document.getElementById('cultAura').style.animation = 'none';
      void document.getElementById('cultAura').offsetHeight;
      document.getElementById('cultAura').style.animation = '';
    } else {
      Cult.wrongTotal++;
      AudioMgr.sfx('wrong');
      fb.className = 'feedback bad';
      fb.innerHTML = (choice === -1
        ? `时间已到，未能参悟…… 正确释义：${esc(q.meaning)}`
        : `参悟失败…… 正确释义：${esc(q.meaning)}`) +
        `<br><span style="color:#a9a38f">该词已排到队尾，稍后重新参悟</span>`;
    }
    applyUserResp(resp);
    document.getElementById('cultVal').textContent = resp.cultivation;
    updateCultProgress();
    if (resp.is_new) toast(`新词入册：「${q.word}」`, 'gain');
  } catch (e) {
    fb.className = 'feedback bad';
    fb.textContent = '记录失败：' + e.message;
  }

  await sleep(correct ? 1400 : 2300);
  if (!correct) Cult.questions.push(makeRetryQuestion(q));
  Cult.idx++;
  if (canBreakthrough()) {
    const resume = () => {
      if (Cult.idx >= Cult.questions.length) finishCultivate();
      else showCultivateQuestion();
    };
    await startTribulation(resume);
    return;
  }
  if (Cult.idx >= Cult.questions.length) finishCultivate();
  else showCultivateQuestion();
}

async function finishCultivate() {
  Cult.active = false;
  const icon = Cult.wrongTotal === 0 ? '🏆' : '📜';
  showResult(icon, '修炼结束',
    `本次参悟 <b>${Cult.mastered.size}/${Cult.levelWordCount}</b> 词，` +
    `答对 <b>${Cult.correctTotal}</b> 次、答错 <b>${Cult.wrongTotal}</b> 次，` +
    `共得修为 <b>+${Cult.gainTotal}</b>。<br>` +
    `修炼为自由参悟，关卡进度请前往副本挑战。`,
    async () => {
      await refreshMe();
      setNav('train');
      renderTrainView();
    });
}

function exitCultivate() {
  if (!Cult.active) return;
  Cult.active = false;
  if (Cult.countdown) Cult.countdown.cancel();
  showResult('🧘', '结束修炼',
    '此次打坐中止——<b>已参悟的单词与获得的修为均已自动保存</b>。',
    async () => {
      await refreshMe();
      setNav('train');
      renderTrainView();
    });
}

/** 离开修炼界面（切到其他功能/词库）时自动结束修炼：静默取消，已获得的修为与单词均已保存。 */
function cancelCultivation() {
  if (!Cult.active) return false;
  Cult.active = false;
  Cult.locked = true;
  if (Cult.countdown) Cult.countdown.cancel();
  const fb = document.getElementById('cultFeedback');
  if (fb) { fb.className = 'feedback'; fb.textContent = ''; }
  return true;
}

/* ---------- 通用战斗弹窗（历练 / 副本共用） ---------- */
const Battle = {
  active: false, title: '', waveText: '', avatar: '🐉',
  playerHp: 0, playerMaxHp: 0, playerAtk: 0,
  enemy: null, enemyHp: 0, enemyMaxHp: 0,
  quiz: null, queue: [], usedWords: new Set(),
  countdown: null, locked: false, enemyAttacking: false, currentQ: null,
  onWin: null, onLose: null,
};

function openBattle(opts) {
  Battle.title = opts.title || '战斗';
  Battle.waveText = opts.waveText || '';
  Battle.avatar = opts.avatar || '🐉';
  Battle.enemy = opts.enemy;
  Battle.enemyMaxHp = opts.enemy.hp;
  Battle.enemyHp = opts.enemy.hp;
  Battle.playerMaxHp = opts.player.hp;
  Battle.playerHp = opts.player.hp;
  Battle.playerAtk = opts.player.atk;
  Battle.quiz = opts.quiz;
  Battle.onWin = opts.onWin || null;
  Battle.onLose = opts.onLose || null;
  Battle.queue = [];
  Battle.usedWords = new Set();
  Battle.locked = false;
  Battle.active = true;
  Battle.countdown = new Countdown(document.getElementById('battleCountdown'), () => onBattleAnswer(-1));
  document.getElementById('battleTitle').textContent = Battle.title;
  document.getElementById('battleWave').textContent = Battle.waveText;
  document.getElementById('enemyName').textContent =
    `${Battle.enemy.name} · 修为${Battle.enemy.cultivation}`;
  document.getElementById('enemyAvatar').textContent = Battle.avatar;
  document.getElementById('playerName').textContent =
    (S.user.character_name || S.user.username) + ' · ' + realmDisplay(S.user);
  updateBattleHp();
  showOverlay('battleOverlay');
  AudioMgr.sfx('battleStart');
  AudioMgr.play('battle', 1.0);   // 日常音乐提前淡出，切入战斗音乐
  enemyTurn();
}

function updateBattleHp() {
  document.getElementById('enemyHpFill').style.width =
    Math.max(0, (Battle.enemyHp / Battle.enemyMaxHp) * 100) + '%';
  document.getElementById('playerHpFill').style.width =
    Math.max(0, (Battle.playerHp / Battle.playerMaxHp) * 100) + '%';
  document.getElementById('enemyHpText').textContent =
    `${Math.max(0, Math.round(Battle.enemyHp))} / ${Battle.enemyMaxHp}`;
  document.getElementById('playerHpText').textContent =
    `${Math.max(0, Math.round(Battle.playerHp))} / ${Battle.playerMaxHp}`;
}

function rollDamage(atk) {
  return Math.max(1, Math.round(atk * (0.85 + Math.random() * 0.3)));
}

async function ensureBattleQuiz() {
  if (Battle.queue.length >= 6 || !Battle.quiz) return;
  try {
    const exclude = [...Battle.usedWords].join(',');
    const q = Battle.quiz;
    const data = await httpGet(
      `/api/quiz?category=${q.category}&difficulty=${q.difficulty}&level=${q.level}` +
      `&mode=mixed&count=24&exclude=${encodeURIComponent(exclude)}`);
    const fresh = (data.questions || []).filter(x => !Battle.usedWords.has(x.word));
    Battle.queue.push(...fresh);
  } catch (e) {
    toast('取词失败：' + e.message);
  }
}

function takeBattleQuestion() {
  if (Battle.queue.length === 0) return null;
  const q = Battle.queue.shift();
  Battle.usedWords.add(q.word);
  return q;
}

function renderBattleOptions(q) {
  const opts = document.getElementById('battleOptions');
  opts.innerHTML = '';
  q.options.forEach((m, i) => {
    const b = document.createElement('button');
    b.className = 'option-btn';
    b.textContent = m;
    b.addEventListener('click', () => onBattleAnswer(i));
    opts.appendChild(b);
  });
}

async function enemyTurn() {
  await ensureBattleQuiz();
  const q = takeBattleQuestion();
  if (!q) { toast('词库已尽，战斗结束'); battleEnd(false); return; }
  Battle.currentQ = q;
  Battle.enemyAttacking = true;
  document.getElementById('turnBanner').textContent = '敌方回合 · 出招！';
  document.getElementById('battleSpeaker').textContent = Battle.enemy.name + ' 念出一段咒文：';
  document.getElementById('battleWord').textContent = q.word;
  const fb = document.getElementById('battleFeedback');
  fb.className = 'feedback'; fb.textContent = '';
  renderBattleOptions(q);
  Battle.locked = false;
  AudioMgr.speak(q.word);
  Battle.countdown.start(answerSeconds(S.user.cultivation, Battle.enemy.cultivation, 'enemy'));
}

async function playerTurn() {
  await ensureBattleQuiz();
  const q = takeBattleQuestion();
  if (!q) { toast('词库已尽，战斗结束'); battleEnd(false); return; }
  Battle.currentQ = q;
  Battle.enemyAttacking = false;
  document.getElementById('turnBanner').textContent = '你的回合 · 蓄力出招！';
  document.getElementById('battleSpeaker').textContent = '你凝神诵诀，剑随心动：';
  document.getElementById('battleWord').textContent = q.word;
  const fb = document.getElementById('battleFeedback');
  fb.className = 'feedback'; fb.textContent = '';
  renderBattleOptions(q);
  Battle.locked = false;
  AudioMgr.speak(q.word);
  Battle.countdown.start(answerSeconds(S.user.cultivation, 0, 'player'));
}

async function onBattleAnswer(choice) {
  if (Battle.locked || !Battle.active) return;
  Battle.locked = true;
  Battle.countdown.cancel();
  const q = Battle.currentQ;
  if (!q) return;
  const word = q.word;
  const correct = choice === q.correct_index;
  const fb = document.getElementById('battleFeedback');
  const buttons = document.getElementById('battleOptions').querySelectorAll('.option-btn');
  buttons.forEach((b, i) => {
    b.disabled = true;
    if (i === q.correct_index) b.classList.add('correct');
  });
  if (choice >= 0 && choice !== q.correct_index) buttons[choice].classList.add('wrong');

  let resp = null;
  try {
    resp = await httpPost('/api/answer', {
      category: Battle.quiz.category, word, correct, mode: 'battle',
    });
    applyUserResp(resp);
  } catch (e) { /* 记录失败不中断战斗 */ }

  const gainHtml = (r) => {
    if (!r) return '';
    if (r.gain > 0) return `<br><span class="gain">修为 +${r.gain}</span>`;
    if (r.can_breakthrough) return `<br><span class="gain">修为已满，待渡雷劫</span>`;
    return '';
  };
  const field = document.getElementById('battleBubble');
  const enemyCard = document.querySelector('#battleOverlay .fighter.enemy');
  const playerCard = document.querySelector('#battleOverlay .fighter.player');

  if (Battle.enemyAttacking) {
    if (correct) {
      fb.className = 'feedback ok';
      fb.innerHTML = `身法如电，成功闪避！「${esc(word)}」—— ${esc(q.meaning)}` + gainHtml(resp);
      AudioMgr.sfx('dodge');
      floatText(playerCard, '闪避!', 'dodge');
    } else {
      const dmg = rollDamage(Battle.enemy.atk);
      Battle.playerHp = Math.max(0, Battle.playerHp - dmg);
      fb.className = 'feedback bad';
      fb.innerHTML = (choice === -1 ? '躲闪不及，被击中！' : '回答错误，受到攻击！') +
        `受到 <b>${dmg}</b> 点伤害。正确释义：${esc(q.meaning)}`;
      AudioMgr.sfx('hit');
      playerCard.classList.add('hit');
      setTimeout(() => playerCard.classList.remove('hit'), 500);
      floatText(playerCard, '-' + dmg, 'dmg');
      updateBattleHp();
    }
    await sleep(1500);
    if (Battle.playerHp <= 0) { battleEnd(false); return; }
    playerTurn();
  } else {
    if (correct) {
      const dmg = rollDamage(Battle.playerAtk);
      Battle.enemyHp = Math.max(0, Battle.enemyHp - dmg);
      fb.className = 'feedback ok';
      fb.innerHTML = `剑光如虹，命中要害！对敌人造成 <b>${dmg}</b> 点伤害。` + gainHtml(resp);
      AudioMgr.sfx('hit');
      floatText(enemyCard, '-' + dmg, 'dmg');
      updateBattleHp();
    } else {
      fb.className = 'feedback bad';
      fb.innerHTML = (choice === -1 ? '犹豫过久，招式落空！' : '判断失误，攻击落空！') +
        `正确释义：${esc(q.meaning)}`;
    }
    await sleep(1500);
    if (Battle.enemyHp <= 0) { battleEnd(true); return; }
    enemyTurn();
  }
}

function battleEnd(won) {
  if (!Battle.active) return;
  Battle.active = false;
  Battle.locked = true;
  if (Battle.countdown) Battle.countdown.cancel();
  hideOverlay('battleOverlay');
  AudioMgr.play('daily', 1.2);   // 战斗音乐淡出，回到日常音乐
  AudioMgr.sfx(won ? 'victory' : 'defeat');
  if (won) {
    if (Battle.onWin) Battle.onWin();
  } else {
    if (Battle.onLose) Battle.onLose();
  }
}

/* ---------- 历练 ---------- */
const Trial = {
  events: [], idx: 0, mode: null, level: 1, difficulty: 'easy',
  playerHp: 0, playerAtk: 0,
  quizQueue: [], usedWords: new Set(),
  helpCountdown: null, locked: false, busy: false,
};

async function startTrial() {
  const info = await ensureDungeonInfo();
  if (!info) { toast('加载失败'); return; }
  try {
    const data = await httpPost('/api/trial/start', {
      category: S.category, difficulty: S.trialDifficulty, level: info.next,
    });
    const t = data.trial;
    Trial.events = t.events;
    Trial.idx = 0;
    Trial.level = info.next;
    Trial.difficulty = S.trialDifficulty;
    Trial.playerHp = t.player.hp;
    Trial.playerAtk = t.player.atk;
    Trial.quizQueue = [];
    Trial.usedWords = new Set();
    Trial.locked = false;
    Trial.helpCountdown = new Countdown(document.getElementById('helpCountdown'), () => onHelpAnswer(-1));
    document.getElementById('trialIntro').classList.add('hidden');
    setNav('trial');
    showTrialEvent();
  } catch (e) {
    toast('加载失败：' + e.message);
  }
}

async function ensureTrialQuiz() {
  if (Trial.quizQueue.length >= 6) return;
  try {
    const exclude = [...Trial.usedWords].join(',');
    const data = await httpGet(
      `/api/quiz?category=${S.category}&difficulty=${Trial.difficulty}&level=${Trial.level}` +
      `&mode=mixed&count=24&exclude=${encodeURIComponent(exclude)}`);
    const fresh = (data.questions || []).filter(q => !Trial.usedWords.has(q.word));
    Trial.quizQueue.push(...fresh);
  } catch (e) {
    toast('取词失败：' + e.message);
  }
}

function takeTrialQuestion() {
  if (Trial.quizQueue.length === 0) return null;
  const q = Trial.quizQueue.shift();
  Trial.usedWords.add(q.word);
  return q;
}

async function showTrialEvent() {
  const ev = Trial.events[Trial.idx];
  const storyEl = document.getElementById('trialStory');
  const nextBtn = document.getElementById('trialNext');
  document.getElementById('trialIntro').classList.add('hidden');
  document.getElementById('trialStoryWrap').classList.remove('hidden');
  document.getElementById('trialHelpWrap').classList.add('hidden');
  nextBtn.classList.add('hidden');
  await ensureTrialQuiz();
  await typeText(storyEl, `【第 ${Trial.idx + 1} 境】\n${ev.story}`, 28);
  await sleep(300);
  nextBtn.textContent = ev.type === 'battle' ? '迎 战 ⚔️'
    : (ev.type === 'treasure' ? '探 寻 机 缘 💎' : '出 手 相 助 🙏');
  nextBtn.classList.remove('hidden');
  nextBtn.onclick = () => {
    nextBtn.classList.add('hidden');
    document.getElementById('trialStoryWrap').classList.add('hidden');
    if (ev.type === 'battle') {
      openBattle({
        title: '历练 · 战斗',
        waveText: '',
        enemy: ev.enemy,
        player: { hp: Trial.playerHp, atk: Trial.playerAtk },
        quiz: { category: S.category, difficulty: Trial.difficulty, level: Trial.level },
        onWin: () => trialEventWon(ev),
        onLose: () => trialEventLost(ev),
      });
    } else {
      startHelp(ev);
    }
  };
}

async function trialEventWon(ev) {
  let resp = null;
  try {
    resp = await httpPost('/api/trial/report', {
      category: S.category, difficulty: Trial.difficulty, level: Trial.level,
      event: { type: 'battle', won: true }, answers: [], complete: false,
    });
    applyUserResp(resp);
  } catch (e) { /* ignore */ }
  const drops = (resp && resp.drops) || [];
  if (drops.length) AudioMgr.sfx('loot');
  const storyEl = document.getElementById('trialStory');
  document.getElementById('trialStoryWrap').classList.remove('hidden');
  await typeText(storyEl,
    ev.win_text + (drops.length ? `\n\n🎁 获得装备：${drops.map(d => d.name).join('、')}` : ''), 28);
  drops.forEach(d => toast(`获得装备：${d.name}`, 'gain'));
  document.getElementById('trialNext').textContent = '继 续 ➤';
  document.getElementById('trialNext').classList.remove('hidden');
  document.getElementById('trialNext').onclick = () => advanceTrial();
}

async function trialEventLost(ev) {
  try {
    await httpPost('/api/trial/report', {
      category: S.category, difficulty: Trial.difficulty, level: Trial.level,
      event: { type: 'battle', won: false }, answers: [], complete: false,
    });
  } catch (e) { /* ignore */ }
  const storyEl = document.getElementById('trialStory');
  document.getElementById('trialStoryWrap').classList.remove('hidden');
  await typeText(storyEl, ev.lose_text + '\n\n你重伤倒地，被路过的散修救回洞府，此次历练失败……', 28);
  showResult('💀', '历练失败',
    '你在战斗中落败。已背过的单词与获得的修为均已保存，休整后再来挑战吧。',
    async () => {
      await refreshMe();
      setNav('trial');
      document.getElementById('trialIntro').classList.remove('hidden');
      document.getElementById('trialStoryWrap').classList.add('hidden');
    });
}

async function startHelp(ev) {
  Trial.mode = 'help';
  await ensureTrialQuiz();
  const q = takeTrialQuestion();
  if (!q) { toast('词库已尽'); trialReportHelp(ev, false); return; }
  Trial.currentQ = q;
  const isTreasure = ev.type === 'treasure';
  document.getElementById('helpPerson').textContent = isTreasure ? '💎' : '🙏';
  document.getElementById('trialHelpWrap').classList.remove('hidden');
  document.getElementById('helpBubble').textContent = isTreasure
    ? `你凝视着${ev.name}上的外域文字：「${q.word}」—— 其意为？`
    : `对方指着玉简上的一个词问道：「此词何解？」—— ${q.word}`;
  const fb = document.getElementById('helpFeedback');
  fb.className = 'feedback'; fb.textContent = '';
  AudioMgr.speak(q.word);
  const opts = document.getElementById('helpOptions');
  opts.innerHTML = '';
  q.options.forEach((m, i) => {
    const b = document.createElement('button');
    b.className = 'option-btn';
    b.textContent = m;
    b.addEventListener('click', () => onHelpAnswer(i));
    opts.appendChild(b);
  });
  Trial.locked = false;
  Trial.helpCountdown.start(answerSeconds(S.user.cultivation, 0, 'player'));
}

async function onHelpAnswer(choice) {
  if (Trial.locked || Trial.mode !== 'help') return;
  Trial.locked = true;
  Trial.helpCountdown.cancel();
  const ev = Trial.events[Trial.idx];
  const q = Trial.currentQ;
  if (!q) return;
  const correct = choice === q.correct_index;
  const fb = document.getElementById('helpFeedback');
  const buttons = document.getElementById('helpOptions').querySelectorAll('.option-btn');
  buttons.forEach((b, i) => {
    b.disabled = true;
    if (i === q.correct_index) b.classList.add('correct');
  });
  if (choice >= 0 && choice !== q.correct_index) buttons[choice].classList.add('wrong');

  let resp = null;
  try {
    resp = await httpPost('/api/answer', {
      category: S.category, word: q.word, correct, mode: 'battle',
    });
    applyUserResp(resp);
  } catch (e) { /* ignore */ }

  const isTreasure = ev.type === 'treasure';
  if (correct) {
    AudioMgr.sfx('correct');
    fb.className = 'feedback ok';
    fb.innerHTML = (isTreasure ? '传承入怀！<br>' : '对方露出喜色：多谢道友！<br>') +
      esc(ev.ok_text) +
      (resp && resp.gain > 0 ? `<span class="gain">修为 +${resp.gain}</span>`
        : (resp && resp.can_breakthrough ? `<span class="gain">修为已满，待渡雷劫</span>` : ''));
  } else {
    AudioMgr.sfx('wrong');
    fb.className = 'feedback bad';
    if (isTreasure) {
      fb.innerHTML = (choice === -1 ? '你迟迟未能参透……<br>' : '你解错了文字之意……<br>') +
        esc(ev.fail_text) + `<br><span style="color:#a9a38f">正确释义：${esc(q.meaning)}</span>`;
    } else {
      const mock = ev.mock_texts[Math.floor(Math.random() * ev.mock_texts.length)];
      fb.innerHTML = (choice === -1 ? '你迟迟不语……<br>' : '你答错了……<br>') +
        esc(mock) + `<br><span style="color:#a9a38f">正确释义：${esc(q.meaning)}</span>`;
    }
  }
  await sleep(2400);
  await trialReportHelp(ev, correct);
}

async function trialReportHelp(ev, won) {
  let resp = null;
  try {
    resp = await httpPost('/api/trial/report', {
      category: S.category, difficulty: Trial.difficulty, level: Trial.level,
      event: { type: ev.type, won }, answers: [], complete: false,
    });
    applyUserResp(resp);
  } catch (e) { /* ignore */ }
  ((resp && resp.drops) || []).forEach(d => toast(`获得装备：${d.name}`, 'gain'));
  if (resp && resp.drops && resp.drops.length) AudioMgr.sfx('loot');
  document.getElementById('trialHelpWrap').classList.add('hidden');
  document.getElementById('trialStoryWrap').classList.remove('hidden');
  document.getElementById('trialNext').classList.add('hidden');
  advanceTrial();
}

async function advanceTrial() {
  document.getElementById('trialNext').classList.add('hidden');
  Trial.idx++;
  if (Trial.idx >= Trial.events.length) {
    await refreshMe();
    showResult('🏆', '历练圆满！',
      `你历经奇遇，道心愈发坚定。<br>已获得的修为与装备均已保存。`,
      async () => {
        setNav('trial');
        document.getElementById('trialIntro').classList.remove('hidden');
        document.getElementById('trialStoryWrap').classList.add('hidden');
        document.getElementById('trialHelpWrap').classList.add('hidden');
        updateHub();
      });
    return;
  }
  document.getElementById('trialStoryWrap').classList.remove('hidden');
  showTrialEvent();
}

/* ---------- 副本（关卡模式） ---------- */
const Dun = { index: 1, waves: [], waveIdx: 0, player: null,
  category: 'cet4', difficulty: 'easy', ended: false };

async function startDungeon(index) {
  try {
    const data = await httpPost('/api/dungeon/start', {
      category: S.category, difficulty: S.dungeonDifficulty, index,
    });
    Dun.index = data.dungeon.index;
    Dun.waves = data.dungeon.waves;
    Dun.waveIdx = 0;
    Dun.player = data.dungeon.player;
    Dun.category = S.category;
    Dun.difficulty = S.dungeonDifficulty;
    Dun.ended = false;
    setNav('dungeon');
    openDungeonWave();
  } catch (e) {
    toast('关卡开启失败：' + e.message);
  }
}

function openDungeonWave() {
  const wave = Dun.waves[Dun.waveIdx];
  openBattle({
    title: `第 ${Dun.index} 关 · 副本`,
    waveText: `第 ${Dun.waveIdx + 1}/${Dun.waves.length} 波`,
    avatar: '🐉',
    enemy: wave.enemy,
    player: { hp: Dun.player.hp, atk: Dun.player.atk },
    quiz: { category: Dun.category, difficulty: Dun.difficulty, level: Dun.index },
    onWin: () => dungeonWaveWon(),
    onLose: () => dungeonWaveLost(),
  });
}

async function dungeonWaveWon() {
  if (Dun.ended) return;
  let resp = null;
  try {
    resp = await httpPost('/api/dungeon/report', {
      category: Dun.category, difficulty: Dun.difficulty,
      index: Dun.index, wave: Dun.waveIdx + 1, won: true,
    });
    applyUserResp(resp);
  } catch (e) { /* ignore */ }
  const drops = (resp && resp.drops) || [];
  if (drops.length) AudioMgr.sfx('loot');
  drops.forEach(d => toast(`获得装备：${d.name}`, 'gain'));
  Dun.waveIdx++;
  if (resp && resp.cleared) { dungeonComplete(resp); return; }
  await sleep(1100);
  openDungeonWave();
}

async function dungeonWaveLost() {
  if (Dun.ended) return;
  Dun.ended = true;
  try {
    await httpPost('/api/dungeon/report', {
      category: Dun.category, difficulty: Dun.difficulty,
      index: Dun.index, wave: Dun.waveIdx + 1, won: false,
    });
  } catch (e) { /* ignore */ }
  showResult('💀', `第 ${Dun.index} 关挑战失败`,
    `你在第 ${Dun.waveIdx + 1} 波被守卫击败，休整后可以再来挑战。<br>已获得的修为与装备均已保存。`,
    async () => {
      await refreshMe();
      renderDungeonView();
    });
}

async function dungeonComplete(resp) {
  Dun.ended = true;
  if (resp.dungeon) S.dungeonInfo = resp.dungeon;
  await refreshOverview();
  const drops = resp.drops || [];
  const dropHtml = drops.length
    ? `<br>🎁 获得装备：<b style="color:${drops[0].rarity_color || '#f0d77b'}">${drops.map(d => esc(d.name)).join('、')}</b>`
    : '';
  showResult('🏆', `第 ${Dun.index} 关通关！`,
    `获得修为 <b>+${resp.gain}</b>。<br>本关已通关，下一关已解锁。${dropHtml}`,
    async () => {
      await refreshMe();
      setNav('dungeon');
      renderDungeonView();
    });
}

/* ---------- 装备操作 ---------- */
async function equipItem(id) {
  try {
    const data = await httpPost('/api/equip/equip', { item_id: id });
    if (data.ok) {
      S.equip = data;
      await refreshMe();
      renderEquipView();
      toast('已穿戴，属性提升！', 'gain');
    }
  } catch (e) {
    toast('穿戴失败：' + e.message);
  }
}

async function unequipSlot(slot) {
  try {
    const data = await httpPost('/api/equip/unequip', { slot });
    if (data.ok) {
      S.equip = data;
      await refreshMe();
      renderEquipView();
      toast('已卸下');
    }
  } catch (e) {
    toast('卸下失败：' + e.message);
  }
}

/* ---------- 雷劫渡劫 ---------- */
const Trib = { state: null, idx: 0, countdown: null, locked: false, onDone: null };

async function startTribulation(onDone) {
  if (Trib.state) return;
  Trib.onDone = onDone || null;
  try {
    const data = await httpPost('/api/tribulation/start',
      { lang: S.category === 'jp' ? 'jp' : 'en' });
    const t = data.tribulation;
    Trib.state = t;
    Trib.idx = 0;
    Trib.locked = false;
    document.getElementById('tribTarget').textContent =
      `境界突破：${realmShort(t.realm_name)}大圆满 → ${realmShort(t.target_realm_name)}一阶 · 需挡下 ${t.total} 道雷劫`;
    document.getElementById('tribTotal').textContent = t.total;
    document.getElementById('tribIdx').textContent = 0;
    document.getElementById('tribDmg').textContent = t.damage;
    document.getElementById('tribHpText').textContent = `${t.hp} / ${t.max_hp}`;
    document.getElementById('tribHpFill').style.width = '100%';
    Trib.countdown = new Countdown(document.getElementById('tribCountdown'), () => onTribAnswer(null));
    AudioMgr.sfx('thunder');
    AudioMgr.play('battle', 0.8);
    showOverlay('tribulationOverlay');
    renderTribQuestion();
  } catch (e) {
    toast('引动雷劫失败：' + e.message);
    Trib.state = null;
    const cb = Trib.onDone;
    Trib.onDone = null;
    if (cb) cb();
  }
}

function renderTribQuestion() {
  const t = Trib.state;
  const q = t.questions[Trib.idx];
  document.getElementById('tribIdx').textContent = Trib.idx + 1;
  document.getElementById('tribWord').textContent = q.word;
  document.getElementById('tribPhonetic').textContent = q.phonetic ? `/${q.phonetic}/` : '';
  const opts = document.getElementById('tribOptions');
  opts.innerHTML = '';
  q.options.forEach((m, i) => {
    const b = document.createElement('button');
    b.className = 'option-btn';
    b.textContent = m;
    b.addEventListener('click', () => onTribAnswer(i));
    opts.appendChild(b);
  });
  const fb = document.getElementById('tribFeedback');
  fb.className = 'feedback';
  fb.textContent = '';
  Trib.locked = false;
  AudioMgr.speak(q.word);
  Trib.countdown.start(t.seconds);
}

async function onTribAnswer(choice) {
  if (Trib.locked || !Trib.state) return;
  Trib.locked = true;
  Trib.countdown.cancel();
  const q = Trib.state.questions[Trib.idx];
  const buttons = document.getElementById('tribOptions').querySelectorAll('.option-btn');
  buttons.forEach((b, i) => {
    b.disabled = true;
    if (i === q.correct_index) b.classList.add('correct');
  });
  if (choice !== null && choice !== q.correct_index) buttons[choice].classList.add('wrong');

  let resp = null;
  try {
    resp = await httpPost('/api/tribulation/answer', { index: Trib.idx, choice });
  } catch (e) {
    toast('雷劫结算异常：' + e.message);
    Trib.state = null;
    hideOverlay('tribulationOverlay');
    const cb = Trib.onDone;
    Trib.onDone = null;
    if (cb) cb();
    return;
  }

  const fb = document.getElementById('tribFeedback');
  if (resp.correct) {
    fb.className = 'feedback ok';
    fb.innerHTML = `词盾凝成，雷劫被挡下！「${esc(q.word)}」`;
    AudioMgr.sfx('correct');
  } else {
    fb.className = 'feedback bad';
    fb.innerHTML = `雷劫加身，气血受损 <b>${Trib.state.damage}</b> 点！正确释义：${esc(q.meaning || '')}`;
    AudioMgr.sfx('thunder');
  }
  document.getElementById('tribHpFill').style.width =
    Math.max(0, (resp.hp / resp.max_hp) * 100) + '%';
  document.getElementById('tribHpText').textContent = `${resp.hp} / ${resp.max_hp}`;
  const modal = document.querySelector('.trib-modal');
  if (modal) {
    modal.classList.add('shake');
    setTimeout(() => modal.classList.remove('shake'), 450);
  }

  await sleep(1100);
  if (resp.finished) {
    finishTribulation(resp);
    return;
  }
  Trib.idx = resp.index;
  renderTribQuestion();
}

function finishTribulation(resp) {
  Trib.state = null;
  Trib.locked = true;
  hideOverlay('tribulationOverlay');
  AudioMgr.play('daily', 1.2);
  AudioMgr.sfx(resp.success ? 'victory' : 'defeat');
  applyUserResp(resp);
  if (typeof updateCultProgress === 'function') updateCultProgress();
  updateHub();
  if (resp.success) {
    showResult('⚡', '渡劫成功！',
      `九霄雷劫散去，你成功突破至 <b>${realmShort(resp.realm_name)}一阶</b>！<br>道心通明，仙途更进一步。`,
      () => {
        const cb = Trib.onDone; Trib.onDone = null;
        if (cb) cb();
      });
  } else {
    showResult('💀', '渡劫失败',
      `你在雷劫中身负重伤，堪堪散去修为保住性命。<br>` +
      `损失修为 <b>${resp.loss}</b> 点（当前 ${resp.cultivation}）。<br>修至大圆满后可再度引动雷劫。`,
      () => {
        const cb = Trib.onDone; Trib.onDone = null;
        if (cb) cb();
      });
  }
}

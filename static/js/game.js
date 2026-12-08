/* ============ 游戏引擎：修炼与历练 ============ */

/* ---------- 模式选择 ---------- */
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('btnCultivate').addEventListener('click', startCultivate);
  document.getElementById('btnTrial').addEventListener('click', startTrial);
  document.getElementById('cultExit').addEventListener('click', exitCultivate);
  document.getElementById('trialExit').addEventListener('click', exitTrial);
});

/* ---------- 修炼 ---------- */
const Cult = {
  questions: [], idx: 0,
  levelWordCount: 0, mastered: new Set(),
  correctTotal: 0, wrongTotal: 0, gainTotal: 0,
  countdown: null, locked: false,
};

/* 生成同一单词的重背题目（选项重新打乱） */
function makeRetryQuestion(q) {
  const options = q.options.slice();
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  return {
    word: q.word,
    phonetic: q.phonetic,
    meaning: q.meaning,
    options,
    correct_index: options.indexOf(q.meaning),
  };
}

/* 更新修炼界面的突破进度条 */
function updateCultProgress() {
  if (!S.user) return;
  const nowEl = document.getElementById('cultRealmNow');
  if (!nowEl) return;
  const realm = S.user.realm;
  const cult = S.user.cultivation;
  nowEl.textContent = S.user.realm_name || realmName(realm);
  document.getElementById('cultRealmNext').textContent =
    realm < THRESHOLDS.length ? REALM_NAMES[realm + 1] : '化境';
  document.getElementById('cultProgressNum').textContent =
    realm < THRESHOLDS.length ? `${cult}/${THRESHOLDS[realm]}` : `${cult}`;
  const fill = document.getElementById('cultProgressFill');
  fill.style.width = realmProgress(cult, realm) + '%';
  const full = canBreakthrough();
  fill.classList.toggle('full', full);
  document.getElementById('cultBreakHint').classList.toggle('hidden', !full);
}

async function startCultivate() {
  try {
    const data = await httpGet(
      `/api/quiz?category=${S.category}&difficulty=${S.difficulty}&level=${S.level}&mode=cultivate`);
    if (!data.questions.length) { toast('本关无单词'); return; }
    Cult.questions = data.questions;
    Cult.idx = 0;
    Cult.levelWordCount = data.questions.length;
    Cult.mastered = new Set();
    Cult.correctTotal = 0;
    Cult.wrongTotal = 0;
    Cult.gainTotal = 0;
    Cult.locked = false;
    Cult.countdown = new Countdown(document.getElementById('cultCountdown'), () => {
      onCultivateAnswer(-1);
    });
    document.getElementById('cultIdx').textContent = '0';
    document.getElementById('cultTotal').textContent = Cult.levelWordCount;
    document.getElementById('cultVal').textContent = S.user.cultivation;
    updateCultProgress();
    showView('viewCultivate');
    showCultivateQuestion();
  } catch (e) {
    toast('加载失败：' + e.message);
  }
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
  const seconds = answerSeconds(S.user.cultivation, 0, 'cultivate');
  Cult.countdown.start(seconds);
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
  if (choice >= 0 && choice !== q.correct_index) {
    buttons[choice].classList.add('wrong');
  }

  let resp = null;
  try {
    resp = await httpPost('/api/answer', {
      category: S.category, word: q.word, correct, mode: 'cultivate',
    });
    if (correct) {
      Cult.correctTotal++;
      Cult.mastered.add(q.word);
      Cult.gainTotal += resp.gain;
      fb.className = 'feedback ok';
      fb.innerHTML = `参悟成功！「${esc(q.word)}」—— ${esc(q.meaning)}<br>` +
        (resp.gain > 0
          ? `<span class="gain">灵气入体，修为 +${resp.gain}（当前 ${resp.cultivation}）</span>`
          : `<span class="gain">灵气已满，瓶颈已至！（修为 ${resp.cultivation}）</span>`);
      document.getElementById('cultAura').style.animation = 'none';
      void document.getElementById('cultAura').offsetHeight;
      document.getElementById('cultAura').style.animation = '';
    } else {
      Cult.wrongTotal++;
      fb.className = 'feedback bad';
      fb.innerHTML = (choice === -1
        ? `时间已到，未能参悟…… 正确释义：${esc(q.meaning)}`
        : `参悟失败…… 正确释义：${esc(q.meaning)}`) +
        `<br><span style="color:#a9a38f">该词已排到队尾，稍后重新参悟</span>`;
    }
    S.user.cultivation = resp.cultivation;
    S.user.realm = resp.realm;
    S.user.realm_name = resp.realm_name;
    S.user.threshold = resp.threshold;
    S.user.can_breakthrough = resp.can_breakthrough;
    document.getElementById('cultVal').textContent = resp.cultivation;
    updateCultProgress();
    if (resp.is_new) toast(`新词入册：「${q.word}」`, 'gain');
  } catch (e) {
    fb.className = 'feedback bad';
    fb.textContent = '记录失败：' + e.message;
  }

  await sleep(correct ? 1500 : 2400);
  // 背错：把错词重新排到队尾，稍后重新背诵
  if (!correct) {
    Cult.questions.push(makeRetryQuestion(q));
  }
  Cult.idx++;
  // 修为已满 → 大境界突破需渡雷劫（课程结束或中途均可触发）
  if (canBreakthrough()) {
    const resume = () => {
      if (Cult.idx >= Cult.questions.length) finishCultivate();
      else showCultivateQuestion();
    };
    await startTribulation(resume);
    return;
  }
  if (Cult.idx >= Cult.questions.length) {
    finishCultivate();
  } else {
    showCultivateQuestion();
  }
}

async function finishCultivate() {
  let completed = false;
  try {
    const data = await httpPost('/api/complete', {
      category: S.category, difficulty: S.difficulty, level: S.level,
    });
    S.levels = data.levels;
    completed = true;
  } catch (e) { /* ignore */ }
  const icon = Cult.wrongTotal === 0 ? '🏆' : '📜';
  showResult(
    icon,
    '修炼结束',
    `本关参悟 <b>${Cult.mastered.size}/${Cult.levelWordCount}</b> 词，` +
    `答对 <b>${Cult.correctTotal}</b> 次、答错 <b>${Cult.wrongTotal}</b> 次，` +
    `共得修为 <b>+${Cult.gainTotal}</b>。<br>` +
    (completed ? `第 <b>${S.level}</b> 关已通关！` : ''),
    async () => {
      await refreshOverview();
      if (S.difficulty) {
        showView('viewLevels');
        await loadLevels(S.difficulty);
      } else {
        showView('viewHome');
      }
    });
}

function exitCultivate() {
  if (Cult.countdown) Cult.countdown.cancel();
  showResult('🧘', '退出修炼',
    '此次打坐中止——<b>已参悟的单词与获得的修为均已自动保存</b>，下次继续即可。',
    async () => {
      await refreshOverview();
      showView('viewLevels');
      if (S.difficulty) await loadLevels(S.difficulty);
    });
}

/* ---------- 雷劫渡劫 ---------- */
const Trib = { state: null, idx: 0, countdown: null, locked: false, onDone: null };

async function startTribulation(onDone) {
  if (Trib.state) return;
  Trib.onDone = onDone || null;
  try {
    const data = await httpPost('/api/tribulation/start', {});
    const t = data.tribulation;
    Trib.state = t;
    Trib.idx = 0;
    Trib.locked = false;
    document.getElementById('tribTarget').textContent =
      `境界突破：${t.realm_name} → ${t.target_realm_name} · 需挡下 ${t.total} 道雷劫`;
    document.getElementById('tribTotal').textContent = t.total;
    document.getElementById('tribIdx').textContent = 0;
    document.getElementById('tribDmg').textContent = t.damage;
    document.getElementById('tribHpText').textContent = `${t.hp} / ${t.max_hp}`;
    document.getElementById('tribHpFill').style.width = '100%';
    Trib.countdown = new Countdown(document.getElementById('tribCountdown'), () => onTribAnswer(null));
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
  } else {
    fb.className = 'feedback bad';
    fb.innerHTML = `雷劫加身，气血受损 <b>${Trib.state.damage}</b> 点！正确释义：${esc(q.meaning || '')}`;
  }
  updateTribHp(resp.hp, resp.max_hp);
  const modal = document.querySelector('.trib-modal');
  if (modal) {
    modal.classList.add('shake');
    setTimeout(() => modal.classList.remove('shake'), 450);
  }

  await sleep(1300);
  if (resp.finished) {
    finishTribulation(resp);
    return;
  }
  Trib.idx = resp.index;
  renderTribQuestion();
}

function updateTribHp(hp, maxHp) {
  document.getElementById('tribHpFill').style.width = Math.max(0, (hp / maxHp) * 100) + '%';
  document.getElementById('tribHpText').textContent = `${hp} / ${maxHp}`;
}

function finishTribulation(resp) {
  Trib.state = null;
  Trib.locked = true;
  hideOverlay('tribulationOverlay');
  S.user.cultivation = resp.cultivation;
  S.user.realm = resp.realm;
  S.user.realm_name = resp.realm_name;
  S.user.threshold = resp.threshold;
  S.user.can_breakthrough = resp.can_breakthrough;
  updateCultProgress();
  if (resp.success) {
    showResult('⚡', '渡劫成功！',
      `九霄雷劫散去，你成功突破至 <b>${resp.target_realm_name}</b>！<br>道心通明，仙途更进一步。`,
      () => {
        const cb = Trib.onDone; Trib.onDone = null;
        if (cb) cb();
      });
  } else {
    showResult('💀', '渡劫失败',
      `你在雷劫中身负重伤，堪堪散去修为保住性命。<br>` +
      `损失修为 <b>${resp.loss}</b> 点（剩余 ${resp.cultivation} 点）。<br>` +
      `休整之后，可再度引动雷劫。`,
      () => {
        const cb = Trib.onDone; Trib.onDone = null;
        if (cb) cb();
      });
  }
}

/* ---------- 历练 ---------- */
const Trial = {
  events: [], idx: 0, mode: null,
  playerHp: 0, playerMaxHp: 0, playerAtk: 0,
  enemy: null, enemyHp: 0, enemyMaxHp: 0,
  quizQueue: [], usedWords: new Set(),
  battleAnswers: [], helpAnswers: [],
  countdownBattle: null, countdownHelp: null,
  locked: false, busy: false, enemyAttacking: false,
  currentQ: null,
};

const ENEMY_AVATARS = { beast: '🐉', evil: '👹' };

async function startTrial() {
  try {
    const data = await httpPost('/api/trial/start', {
      category: S.category, difficulty: S.difficulty, level: S.level,
    });
    const t = data.trial;
    Trial.events = t.events;
    Trial.idx = 0;
    Trial.playerMaxHp = t.player.hp;
    Trial.playerHp = t.player.hp;
    Trial.playerAtk = t.player.atk;
    Trial.quizQueue = [];
    Trial.usedWords = new Set();
    Trial.battleAnswers = [];
    Trial.helpAnswers = [];
    Trial.busy = false;
    Trial.countdownBattle = new Countdown(document.getElementById('battleCountdown'), () => {
      if (Trial.mode === 'battle') onBattleAnswer(-1);
    });
    Trial.countdownHelp = new Countdown(document.getElementById('helpCountdown'), () => {
      if (Trial.mode === 'help') onHelpAnswer(-1);
    });
    document.getElementById('trialTotal').textContent = t.total_events;
    document.getElementById('trialCultVal').textContent = S.user.cultivation;
    document.getElementById('playerName').textContent =
      (S.user.character_name || S.user.username) + ' · ' + (S.user.realm_name || realmName(S.user.realm));
    showView('viewTrial');
    showTrialEvent();
  } catch (e) {
    toast('加载失败：' + e.message);
  }
}

async function showTrialEvent() {
  const ev = Trial.events[Trial.idx];
  document.getElementById('trialIdx').textContent = Trial.idx + 1;
  document.getElementById('trialStoryWrap').classList.remove('hidden');
  document.getElementById('trialBattleWrap').classList.add('hidden');
  document.getElementById('trialHelpWrap').classList.add('hidden');

  // 补充题目库存
  await ensureQuiz();

  const storyEl = document.getElementById('trialStory');
  const nextBtn = document.getElementById('trialNext');
  nextBtn.classList.add('hidden');
  const intro = ev.type === 'battle'
    ? `【第 ${Trial.idx + 1} 境】\n${ev.story}`
    : `【第 ${Trial.idx + 1} 境】\n${ev.story}`;
  await typeText(storyEl, intro, 30);
  await sleep(350);
  nextBtn.textContent = ev.type === 'battle' ? '迎 战 ⚔️' : '出 手 相 助 🙏';
  nextBtn.classList.remove('hidden');

  nextBtn.onclick = () => {
    document.getElementById('trialStoryWrap').classList.add('hidden');
    if (ev.type === 'battle') startBattle(ev);
    else startHelp(ev);
  };
}

async function ensureQuiz() {
  if (Trial.quizQueue.length >= 6) return;
  try {
    const exclude = [...Trial.usedWords].join(',');
    const data = await httpGet(
      `/api/quiz?category=${S.category}&difficulty=${S.difficulty}&level=${S.level}` +
      `&mode=mixed&count=24&exclude=${encodeURIComponent(exclude)}`);
    const fresh = (data.questions || []).filter(q => !Trial.usedWords.has(q.word));
    Trial.quizQueue.push(...fresh);
  } catch (e) {
    toast('取词失败：' + e.message);
  }
}

function takeQuestion() {
  if (Trial.quizQueue.length === 0) return null;
  const q = Trial.quizQueue.shift();
  Trial.usedWords.add(q.word);
  return q;
}

/* ---------- 战斗 ---------- */
function startBattle(ev) {
  Trial.mode = 'battle';
  Trial.enemy = ev.enemy;
  Trial.enemyMaxHp = ev.enemy.hp;
  Trial.enemyHp = ev.enemy.hp;
  document.getElementById('enemyName').textContent =
    `${ev.enemy.name} · ${realmOf(ev.enemy.cultivation)}`;
  document.getElementById('enemyAvatar').textContent = ENEMY_AVATARS[ev.variant] || '🐉';
  document.getElementById('trialBattleWrap').classList.remove('hidden');
  updateHpBars();
  enemyTurn(ev);
}

function updateHpBars() {
  document.getElementById('enemyHpFill').style.width =
    Math.max(0, (Trial.enemyHp / Trial.enemyMaxHp) * 100) + '%';
  document.getElementById('playerHpFill').style.width =
    Math.max(0, (Trial.playerHp / Trial.playerMaxHp) * 100) + '%';
  document.getElementById('enemyHpText').textContent =
    `${Math.max(0, Trial.enemyHp)} / ${Trial.enemyMaxHp}`;
  document.getElementById('playerHpText').textContent =
    `${Math.max(0, Trial.playerHp)} / ${Trial.playerMaxHp}`;
}

function enemyTurn(ev) {
  const q = takeQuestion();
  if (!q) { toast('词库已尽，本次历练结束'); finishTrialEvent(ev, false); return; }
  Trial.currentQ = q;
  Trial.enemyAttacking = true;
  document.getElementById('turnBanner').textContent = '敌方回合 · ' + ev.enemy.name + ' 出招！';
  document.getElementById('battleSpeaker').textContent = ev.enemy.name + ' 念出一段咒文：';
  document.getElementById('battleWord').textContent = q.word;
  const fb = document.getElementById('battleFeedback');
  fb.className = 'feedback'; fb.textContent = '';
  renderOptions('battleOptions', q, (i) => onBattleAnswer(i));
  Trial.locked = false;
  const seconds = answerSeconds(S.user.cultivation, Trial.enemy.cultivation, 'enemy');
  Trial.countdownBattle.start(seconds);
}

function playerTurn(ev) {
  const q = takeQuestion();
  if (!q) { toast('词库已尽，本次历练结束'); finishTrialEvent(ev, false); return; }
  Trial.currentQ = q;
  Trial.enemyAttacking = false;
  document.getElementById('turnBanner').textContent = '你的回合 · 蓄力出招！';
  document.getElementById('battleSpeaker').textContent = '你凝神诵诀，剑随心动：';
  document.getElementById('battleWord').textContent = q.word;
  const fb = document.getElementById('battleFeedback');
  fb.className = 'feedback'; fb.textContent = '';
  renderOptions('battleOptions', q, (i) => onBattleAnswer(i));
  Trial.locked = false;
  const seconds = answerSeconds(S.user.cultivation, 0, 'player');
  Trial.countdownBattle.start(seconds);
}

async function onBattleAnswer(choice) {
  if (Trial.locked || Trial.mode !== 'battle') return;
  Trial.locked = true;
  Trial.countdownBattle.cancel();
  const ev = Trial.events[Trial.idx];
  const q = Trial.currentQ;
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

  const isEnemyTurn = Trial.enemyAttacking;
  let resp = null;
  try {
    resp = await httpPost('/api/answer', {
      category: S.category, word, correct, mode: 'battle',
    });
    S.user.cultivation = resp.cultivation;
    S.user.realm = resp.realm;
    S.user.realm_name = resp.realm_name;
    S.user.can_breakthrough = resp.can_breakthrough;
    document.getElementById('trialCultVal').textContent = resp.cultivation;
  } catch (e) { /* 记录失败不中断战斗 */ }

  const gainHtml = (r) => {
    if (!r) return '';
    if (r.gain > 0) return `<span class="gain">修为 +${r.gain}</span>`;
    if (r.can_breakthrough) return `<span class="gain">修为已满，待渡雷劫</span>`;
    return '';
  };

  Trial.battleAnswers.push({ word, correct });
  // 答错：把错词排到队列末尾，稍后重新出现
  if (!correct) Trial.quizQueue.push(makeRetryQuestion(q));
  const field = document.querySelector('.battle-field');
  const playerCard = field.querySelector('.fighter.player');

  if (isEnemyTurn) {
    if (correct) {
      fb.className = 'feedback ok';
      fb.innerHTML = `身法如电，成功闪避！「${esc(word)}」—— ${esc(q.meaning)}` +
        (gainHtml(resp) ? `<br>${gainHtml(resp)}` : '');
      floatText(playerCard, '闪避!', 'dodge');
    } else {
      const dmg = rollDamage(Trial.enemy.atk);
      Trial.playerHp = Math.max(0, Trial.playerHp - dmg);
      fb.className = 'feedback bad';
      fb.innerHTML = choice === -1
        ? `躲闪不及，被击中！受到 <b>${dmg}</b> 点伤害。正确释义：${esc(q.meaning)}`
        : `回答错误，受到 <b>${dmg}</b> 点伤害。正确释义：${esc(q.meaning)}`;
      playerCard.classList.add('hit');
      setTimeout(() => playerCard.classList.remove('hit'), 500);
      floatText(playerCard, '-' + dmg, 'dmg');
      updateHpBars();
    }
    await sleep(1600);
    if (Trial.playerHp <= 0) {
      finishTrialEvent(ev, false);
      return;
    }
    playerTurn(ev);
  } else {
    if (correct) {
      const dmg = rollDamage(Trial.playerAtk);
      Trial.enemyHp = Math.max(0, Trial.enemyHp - dmg);
      fb.className = 'feedback ok';
      fb.innerHTML = `剑光如虹，命中要害！对敌人造成 <b>${dmg}</b> 点伤害。` +
        gainHtml(resp);
      floatText(field.querySelector('.fighter.enemy'), '-' + dmg, 'dmg');
      updateHpBars();
    } else {
      fb.className = 'feedback bad';
      fb.innerHTML = choice === -1
        ? `犹豫过久，招式落空！正确释义：${esc(q.meaning)}`
        : `判断失误，攻击落空！正确释义：${esc(q.meaning)}`;
    }
    await sleep(1600);
    if (Trial.enemyHp <= 0) {
      finishTrialEvent(ev, true);
      return;
    }
    enemyTurn(ev);
  }
}

function rollDamage(atk) {
  return Math.max(1, Math.round(atk * (0.85 + Math.random() * 0.3)));
}

/* ---------- 帮助他人 ---------- */
function startHelp(ev) {
  Trial.mode = 'help';
  const q = takeQuestion();
  if (!q) { toast('词库已尽'); finishTrialEvent(ev, true); return; }
  Trial.currentQ = q;
  document.getElementById('trialHelpWrap').classList.remove('hidden');
  document.getElementById('helpBubble').textContent =
    `对方指着玉简上的一个词问道：「此词何解？」—— ${q.word}`;
  const fb = document.getElementById('helpFeedback');
  fb.className = 'feedback'; fb.textContent = '';
  renderOptions('helpOptions', q, (i) => onHelpAnswer(i));
  Trial.locked = false;
  const seconds = answerSeconds(S.user.cultivation, 0, 'player');
  Trial.countdownHelp.start(seconds);
}

async function onHelpAnswer(choice) {
  if (Trial.locked || Trial.mode !== 'help') return;
  Trial.locked = true;
  Trial.countdownHelp.cancel();
  const ev = Trial.events[Trial.idx];
  const q = Trial.currentQ;
  if (!q) return;
  const word = q.word;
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
      category: S.category, word, correct, mode: 'battle',
    });
    S.user.cultivation = resp.cultivation;
    S.user.realm = resp.realm;
    S.user.realm_name = resp.realm_name;
    S.user.can_breakthrough = resp.can_breakthrough;
    document.getElementById('trialCultVal').textContent = resp.cultivation;
  } catch (e) { /* ignore */ }

  Trial.helpAnswers.push({ word, correct });
  // 答错：把错词排到队列末尾，稍后重新出现
  if (!correct) Trial.quizQueue.push(makeRetryQuestion(q));

  if (correct) {
    fb.className = 'feedback ok';
    fb.innerHTML = `对方露出喜色：多谢道友！<br>${esc(ev.ok_text)}` +
      (resp && resp.gain > 0 ? `<span class="gain">修为 +${resp.gain}</span>`
        : (resp && resp.can_breakthrough ? `<span class="gain">修为已满，待渡雷劫</span>` : ''));
  } else {
    const mock = ev.mock_texts[Math.floor(Math.random() * ev.mock_texts.length)];
    fb.className = 'feedback bad';
    fb.innerHTML = (choice === -1 ? '你迟迟不语……<br>' : '你答错了……<br>') +
      esc(mock) + `<br><span style="color:#a9a38f">正确释义：${esc(q.meaning)}</span>`;
  }
  await sleep(2600);
  finishTrialEvent(ev, correct);
}

/* ---------- 历练事件结算 ---------- */
async function finishTrialEvent(ev, won) {
  if (Trial.busy) return;
  Trial.busy = true;
  try {
    const resp = await httpPost('/api/trial/report', {
      category: S.category, difficulty: S.difficulty, level: S.level,
      event: { type: ev.type, won },
      answers: [],  // 已通过 /api/answer 逐题记录
      complete: false,
    });
    if (resp) {
      S.user.cultivation = resp.cultivation;
      S.user.realm = resp.realm;
      S.user.realm_name = resp.realm_name;
      S.user.can_breakthrough = resp.can_breakthrough;
      document.getElementById('trialCultVal').textContent = resp.cultivation;
    }
  } catch (e) { /* ignore */ }
  Trial.busy = false;

  const storyEl = document.getElementById('trialStory');
  document.getElementById('trialBattleWrap').classList.add('hidden');
  document.getElementById('trialHelpWrap').classList.add('hidden');
  document.getElementById('trialStoryWrap').classList.remove('hidden');
  document.getElementById('trialNext').classList.add('hidden');

  if (ev.type === 'battle' && !won) {
    // 战败：历练失败
    await typeText(storyEl, ev.lose_text + '\n\n你重伤倒地，被路过的散修救回洞府，此次历练以失败告终……', 30);
    showResult('💀', '历练失败', `你在第 ${Trial.idx + 1} 境战败。` +
      `<br>重整旗鼓，再来挑战第 <b>${S.level}</b> 关吧！`, () => {
        showView('viewLevels');
      });
    return;
  }

  if (ev.type === 'battle') {
    await typeText(storyEl, ev.win_text, 30);
  }
  await sleep(500);
  Trial.idx++;

  if (Trial.idx >= Trial.events.length) {
    // 全部完成
    let completed = false;
    try {
      const data = await httpPost('/api/complete', {
        category: S.category, difficulty: S.difficulty, level: S.level,
      });
      S.levels = data.levels;
      completed = true;
    } catch (e) { /* ignore */ }
    const battleCorrect = Trial.battleAnswers.filter(a => a.correct).length;
    const helpCorrect = Trial.helpAnswers.filter(a => a.correct).length;
    showResult('🏆', '历练圆满！',
      `此役共答对 <b>${battleCorrect + helpCorrect}</b> 题。` +
      (completed ? `<br>第 <b>${S.level}</b> 关历练通关，道心愈发坚定！` : ''),
      async () => {
        await refreshOverview();
        showView('viewLevels');
        await loadLevels(S.difficulty);
      });
  } else {
    showTrialEvent();
  }
}

function exitTrial() {
  if (Trial.countdownBattle) Trial.countdownBattle.cancel();
  if (Trial.countdownHelp) Trial.countdownHelp.cancel();
  showResult('⚔️', '退出历练',
    '你御剑归山，此次历练中止。<br><b>已获得的修为与已背过的单词均已自动保存</b>，不会丢失。',
    async () => {
      await refreshOverview();
      showView('viewLevels');
      if (S.difficulty) await loadLevels(S.difficulty);
    });
}

/* ---------- 选项渲染 ---------- */
function renderOptions(containerId, q, onClick) {
  const opts = document.getElementById(containerId);
  opts.innerHTML = '';
  q.options.forEach((m, i) => {
    const b = document.createElement('button');
    b.className = 'option-btn';
    b.textContent = m;
    b.addEventListener('click', () => onClick(i));
    opts.appendChild(b);
  });
}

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
});

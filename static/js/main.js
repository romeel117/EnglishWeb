/* ============ 我靠修仙考上研究生 · 全局状态与界面 ============ */

const REALM_NAMES = ['炼气期', '筑基期', '金丹期', '元婴期', '化神期', '炼虚期'];
const STAGES_PER_REALM = 10;

function stageCost(realm) { return 10 * (realm + 1); }
function realmTotal(realm) { return stageCost(realm) * STAGES_PER_REALM; }
function realmStart(realm) { let s = 0; for (let i = 0; i < realm; i++) s += realmTotal(i); return s; }
function realmShort(name) { return (name || '').replace('期', ''); }

/* 显示用：炼气一阶 / 筑基大圆满 */
function realmDisplay(user) {
  if (!user) return '未入道';
  const stage = user.stage >= 10 ? '大圆满' : user.stage_name;
  return realmShort(user.realm_name) + stage;
}

/* 倒计时规则（与后端 config.py 一致）：恒在 6~15 秒之间 */
function answerSeconds(cultivation, enemyCultivation, mode) {
  let t;
  if (mode === 'enemy') t = 15 - enemyCultivation * 0.2;
  else t = 15 - cultivation * 0.02;
  return Math.max(6, Math.min(15, Math.round(t * 10) / 10));
}

const RANDOM_NAMES = [
  '青莲剑客', '紫霄散人', '云隐子', '听风剑', '墨竹居士', '赤霄真人',
  '白鹤道人', '无尘子', '沧海客', '星河散人', '丹青子', '玄冰客',
  '踏雪寻梅', '一剑封喉', '半盏清茶', '山野樵夫',
];

const S = {
  user: null,
  category: 'cet4',
  trainDifficulty: 'easy',
  trialDifficulty: 'easy',
  dungeonDifficulty: 'easy',
  stats: null,
  overview: null,
  levels: null,
  dungeonInfo: null,
  equip: null,
  nav: 'home',
  pendingStart: false,
};

/* ---------- 初始化 ---------- */
document.addEventListener('DOMContentLoaded', init);

async function init() {
  bindNav();
  bindAuth();
  bindProfile();
  bindNameModal();
  bindTrialPanel();
  bindTrainPanel();
  bindSound();
  bindStartScreen();
  window.addEventListener('xianxia:needLogin', () => {
    toast('请先登录', '');
    showOverlay('authOverlay');
  });
  try {
    S.stats = await httpGet('/api/stats');
    renderCategoryTabs();
  } catch (e) {
    toast('加载词库信息失败：' + e.message);
  }
  await refreshMe(true);
  setNav('home');
}

/* ---------- 开始菜单（登录前） ---------- */
function bindStartScreen() {
  document.getElementById('btnStartGame').addEventListener('click', () => {
    AudioMgr.sfx('click');
    renderBankGrid();
    showOverlay('bankOverlay');
  });
}

function renderBankGrid() {
  const grid = document.getElementById('bankGrid');
  grid.innerHTML = '';
  const meta = [
    ['cet4', '📘', '四级词汇'],
    ['cet6', '📗', '六级词汇'],
    ['kaoyan', '📕', '考研词汇'],
    ['jp', '🇯🇵', '日语词汇'],
  ];
  for (const [cat, icon, label] of meta) {
    const total = S.stats ? S.stats.categories[cat].total : '—';
    const card = document.createElement('button');
    card.className = 'bank-card';
    card.innerHTML = `<span class="bank-icon">${icon}</span>
      <span class="bank-name">${label}</span>
      <span class="bank-count">共 ${total} 词</span>`;
    card.addEventListener('click', () => chooseBank(cat));
    grid.appendChild(card);
  }
}

function chooseBank(cat) {
  S.category = cat;
  renderCategoryTabs();
  hideOverlay('bankOverlay');
  AudioMgr.sfx('click');
  if (S.user) {
    enterGame();
  } else {
    S.pendingStart = true;
    showOverlay('authOverlay');
  }
}

function enterGame() {
  S.pendingStart = false;
  document.body.classList.remove('start-mode');
  document.getElementById('startScreen').classList.add('hidden');
  setNav('home');
  AudioMgr.play('daily', 1.2);
  if (S.user && !S.user.character_name) showOverlay('nameOverlay');
}

/* ---------- 声音系统 ---------- */
function bindSound() {
  AudioMgr.loadPrefs();
  const menu = document.getElementById('soundMenu');
  const btn = document.getElementById('btnSound');
  const syncUI = () => {
    document.getElementById('optBgm').checked = AudioMgr.bgmOn;
    document.getElementById('optSfx').checked = AudioMgr.sfxOn;
    document.getElementById('optSpeak').checked = AudioMgr.speakOn;
    btn.textContent = AudioMgr.bgmOn || AudioMgr.sfxOn ? '🔊' : '🔇';
  };
  syncUI();
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    menu.classList.toggle('hidden');
    AudioMgr.sfx('click');
  });
  document.addEventListener('pointerdown', (e) => {
    if (!menu.classList.contains('hidden') && !menu.contains(e.target)) {
      menu.classList.add('hidden');
    }
  });
  document.getElementById('optBgm').addEventListener('change', (e) => {
    AudioMgr.setBgm(e.target.checked);
    syncUI();
  });
  document.getElementById('optSfx').addEventListener('change', (e) => {
    AudioMgr.setSfx(e.target.checked);
    syncUI();
  });
  document.getElementById('optSpeak').addEventListener('change', (e) => {
    AudioMgr.setSpeak(e.target.checked);
    syncUI();
  });
  // 浏览器限制自动播放：首次交互后再播放日常 BGM，并解锁语音/音频
  const kick = () => {
    AudioMgr.ensure();
    AudioMgr.unlockSpeech();
    if (AudioMgr.bgmOn) AudioMgr.play('daily', 1.4);
    document.removeEventListener('pointerdown', kick);
  };
  document.addEventListener('pointerdown', kick, { once: true });
  // 微信内置浏览器：音频通道需在 WeixinJSBridge 就绪后解锁
  if (AudioMgr.isWeChat()) {
    document.addEventListener('WeixinJSBridgeReady', () => {
      AudioMgr.unlockAudio();
    }, false);
  }
  // 试听读音（诊断用）
  document.getElementById('btnSpeakTest').addEventListener('click', () => {
    AudioMgr.unlockSpeech();
    const mode = AudioMgr.speakMode();
    if (mode === 'tts' && !AudioMgr.ttsAvailable()) {
      toast('当前浏览器不支持语音朗读，请换用 Chrome / Edge / Safari');
      return;
    }
    const sample = S.category === 'jp' ? 'こんにちは' : 'hello';
    const ok = AudioMgr.speak(sample);
    const modeText = mode === 'wechat-audio' ? '微信模式下使用服务器发音'
      : (mode === 'audio' ? '浏览器无语音引擎，使用服务器发音' : '使用浏览器语音朗读');
    toast(ok ? `正在朗读 ${sample}…（${modeText}）` : '朗读调用失败，请查看浏览器控制台日志');
  });
  console.log('[TTS] 语音朗读可用:', AudioMgr.ttsAvailable(), '当前开关:', AudioMgr.speakOn);
  // 预加载英文语音列表（部分浏览器异步返回）
  if (typeof window !== 'undefined' && window.speechSynthesis && window.speechSynthesis.getVoices) {
    try {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        try { window.speechSynthesis.getVoices(); } catch (e) { /* ignore */ }
      };
    } catch (e) { /* ignore */ }
  }
  // 点击单词可重新朗读
  document.addEventListener('click', (e) => {
    const el = e.target.closest('.word-card, .bubble-word, .trib-word');
    if (el) AudioMgr.speak(el.textContent);
  });
}

/* ---------- 导航 ---------- */
function bindNav() {
  document.getElementById('logoBtn').addEventListener('click', () => setNav('home'));
  document.querySelectorAll('.side-btn').forEach(btn => {
    btn.addEventListener('click', () => setNav(btn.dataset.nav));
  });
  document.querySelectorAll('.hub-card, .hub-nav-btn').forEach(btn => {
    btn.addEventListener('click', () => setNav(btn.dataset.nav));
  });

  document.getElementById('categoryTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.cat-btn');
    if (!btn) return;
    const wasPractice = S.nav === 'practice';
    S.category = btn.dataset.cat;
    renderCategoryTabs();
    S.dungeonInfo = null;
    updateHub();
    if (wasPractice) {
      // 修炼中切换词库：自动结束当前修炼并回到修炼面板
      cancelCultivation();
      setNav('train');
      toast('已切换词库，本次修炼已自动结束', 'gain');
      return;
    }
    if (S.nav === 'train') renderTrainView();
    if (S.nav === 'dungeon') renderDungeonView();
    if (S.nav === 'equip') renderEquipView();
  });

  document.getElementById('btnProfile').addEventListener('click', () => {
    if (!S.user) { toast('请先登录', ''); showOverlay('authOverlay'); return; }
    openProfile();
  });
  document.getElementById('btnAuth').addEventListener('click', () => showOverlay('authOverlay'));
  document.getElementById('btnLogout').addEventListener('click', doLogout);

  document.getElementById('btnHomeTribulation').addEventListener('click', async () => {
    if (!S.user) { showOverlay('authOverlay'); return; }
    await startTribulation(async () => {
      await refreshMe();
      updateHub();
    });
  });
}

function setNav(name) {
  // 离开修炼界面（切到其他功能）→ 自动结束当前修炼
  if (S.nav === 'practice' && name !== 'practice' &&
      typeof cancelCultivation === 'function' && cancelCultivation()) {
    toast('已自动结束本次修炼，已获得的修为已保存', 'gain');
  }
  S.nav = name;
  const sidebarNav = (name === 'practice') ? 'train' : name;
  document.querySelectorAll('.side-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.nav === sidebarNav);
  });
  document.querySelectorAll('main.content .view').forEach(v => v.classList.add('hidden'));
  const map = {
    home: 'viewHome', train: 'viewTrain', practice: 'viewPractice',
    trial: 'viewTrial', dungeon: 'viewDungeon', equip: 'viewEquip',
  };
  const el = document.getElementById(map[name]);
  if (el) el.classList.remove('hidden');
  window.scrollTo({ top: 0 });
  if (name === 'home') updateHub();
  if (name === 'train') renderTrainView();
  if (name === 'trial') renderTrialDiffs();
  if (name === 'dungeon') renderDungeonView();
  if (name === 'equip') renderEquipView();
}

function renderCategoryTabs() {
  const labels = { cet4: '四级', cet6: '六级', kaoyan: '考研', jp: '日语' };
  document.querySelectorAll('.cat-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.cat === S.category);
    btn.textContent = labels[btn.dataset.cat];
    if (S.stats) btn.title = `${labels[btn.dataset.cat]}词库（${S.stats.categories[btn.dataset.cat].total} 词）`;
  });
}

/* ---------- 用户信息 ---------- */
function renderUserChip() {
  const chip = document.getElementById('userChip');
  const btnAuth = document.getElementById('btnAuth');
  const btnLogout = document.getElementById('btnLogout');
  if (S.user) {
    const name = S.user.character_name || S.user.username;
    chip.innerHTML = `🧙 ${esc(name)} <span class="realm-tag">${esc(realmDisplay(S.user))}</span>`;
    btnAuth.classList.add('hidden');
    btnLogout.classList.remove('hidden');
  } else {
    chip.textContent = '未登录';
    btnAuth.classList.remove('hidden');
    btnLogout.classList.add('hidden');
  }
}

function updateTopbar() {
  renderUserChip();
  const u = S.user;
  document.getElementById('chipRealm').textContent = u ? realmDisplay(u) : '未入道';
  document.getElementById('chipCult').textContent = u
    ? `修为 ${u.cultivation}/${u.threshold}`
    : '修为 —';
  const stats = u && u.battle_stats ? u.battle_stats : null;
  document.getElementById('chipAtk').textContent = stats ? `🗡️ ${stats.atk}` : '🗡️ —';
  document.getElementById('chipHp').textContent = stats ? `❤️ ${stats.hp}` : '❤️ —';
}

async function refreshMe(first) {
  try {
    const data = await httpGet('/api/me');
    if (data.logged_in) {
      S.user = data.user;
      updateTopbar();
      await refreshOverview();
      await loadEquipData();
      await ensureDungeonInfo();
      updateHub();
      // 开始菜单阶段不弹出起名，进入游戏后再提示
      if (first && !S.user.character_name && !document.body.classList.contains('start-mode')) {
        showOverlay('nameOverlay');
      }
    } else {
      S.user = null;
      S.overview = null;
      S.equip = null;
      updateTopbar();
      updateHub();
    }
  } catch (e) {
    toast('获取用户信息失败：' + e.message);
  }
}

async function refreshOverview() {
  if (!S.user) { S.overview = null; updateHub(); return; }
  try {
    const data = await httpGet('/api/overview');
    S.overview = data.overview;
    if (data.user) S.user = data.user;
    updateTopbar();
    updateHub();
  } catch (e) { /* 401 已处理 */ }
}

/* ---------- 洞府主页 ---------- */
function updateHub() {
  const u = S.user;
  const nameEl = document.getElementById('homeCharName');
  const stageEl = document.getElementById('homeRealmStage');
  const btnTrib = document.getElementById('btnHomeTribulation');
  if (!u) {
    nameEl.textContent = '未登录';
    stageEl.textContent = '登录后开始修仙';
    document.getElementById('hubAtk').textContent = '—';
    document.getElementById('hubHp').textContent = '—';
    document.getElementById('homeRealmName').textContent = '炼气期';
    document.getElementById('homeNextRealm').textContent = '筑基期';
    document.getElementById('homeCultText').textContent = '修为 0/100';
    document.getElementById('homeCultFill').style.width = '0%';
    document.getElementById('homeCultHint').textContent = '登录后开始积累修为';
    document.getElementById('homeCultHint').classList.remove('warn');
    document.getElementById('homeLearned').textContent = '🔒';
    document.getElementById('homeItemCount').textContent = '—';
    document.getElementById('homeDungeon').textContent = '—';
    btnTrib.classList.add('hidden');
    return;
  }
  nameEl.textContent = u.character_name || u.username;
  stageEl.textContent = `${realmDisplay(u)} · 修为 ${u.cultivation}/${u.threshold}`;
  const stats = u.battle_stats || { atk: 0, hp: 0 };
  document.getElementById('hubAtk').textContent = stats.atk;
  document.getElementById('hubHp').textContent = stats.hp;
  document.getElementById('homeRealmName').textContent = realmShort(u.realm_name) + '期';
  document.getElementById('homeNextRealm').textContent =
    u.realm < REALM_NAMES.length - 1 ? REALM_NAMES[u.realm + 1] : '化境';
  document.getElementById('homeCultFill').style.width = u.realm_progress + '%';
  document.getElementById('homeCultText').textContent =
    `修为 ${u.realm_progress_value}/${u.realm_total}`;
  const hintEl = document.getElementById('homeCultHint');
  if (u.can_breakthrough) {
    hintEl.textContent = '⚡ 已至大圆满，可引动雷劫突破！';
    hintEl.classList.add('warn');
    btnTrib.classList.remove('hidden');
  } else {
    hintEl.classList.remove('warn');
    btnTrib.classList.add('hidden');
    if (u.realm >= REALM_NAMES.length - 1) {
      hintEl.textContent = '已至化境，修为可继续精进';
    } else {
      const inStage = u.realm_progress_value - u.stage * u.stage_cost;
      hintEl.textContent = `距离下一小境界还需 ${Math.max(0, u.stage_cost - inStage)} 修为`;
    }
  }
  const cat = S.overview ? S.overview.categories[S.category] : null;
  document.getElementById('homeLearned').textContent = cat ? `${cat.learned}/${cat.total}` : '—';
  document.getElementById('homeItemCount').textContent = S.equip ? S.equip.items.length : '—';
  document.getElementById('homeDungeon').textContent =
    S.dungeonInfo ? `${S.dungeonInfo.completed}/${S.dungeonInfo.total}` : (S.user ? '—' : '—');
}

/* ---------- 修炼面板（自由修炼，无关卡） ---------- */
function bindTrainPanel() {
  document.getElementById('btnStartCultivate').addEventListener('click', () => {
    if (!S.user) { toast('请先登录', ''); showOverlay('authOverlay'); return; }
    startCultivate();
  });
  // 修炼界面「结束修炼」按钮
  document.getElementById('cultExit').addEventListener('click', () => {
    if (typeof exitCultivate === 'function') exitCultivate();
  });
}
function renderTrainView() {
  const diffRow = document.getElementById('trainDiffs');
  diffRow.innerHTML = '';
  for (const [key, diff] of Object.entries(S.stats.difficulties)) {
    const b = document.createElement('button');
    b.className = 'pill' + (S.trainDifficulty === key ? ' active' : '');
    b.textContent = `${diff.label}（${diff.words_per_level}词）`;
    b.addEventListener('click', () => {
      S.trainDifficulty = key;
      renderTrainView();
    });
    diffRow.appendChild(b);
  }
  document.getElementById('trainSub').textContent =
    `本次参悟 ${S.stats.difficulties[S.trainDifficulty].words_per_level} 个单词 · 答对 +5 修为 · 错词自动排到队尾重背`;
}

/* ---------- 副本面板（关卡模式） ---------- */
async function ensureDungeonInfo() {
  if (S.dungeonInfo && S.dungeonInfo.category === S.category &&
      S.dungeonInfo.difficulty === S.dungeonDifficulty) {
    return S.dungeonInfo;
  }
  try {
    const data = await httpGet(
      `/api/dungeon/list?category=${S.category}&difficulty=${S.dungeonDifficulty}`);
    S.dungeonInfo = data.dungeon;
    updateHub();
    return S.dungeonInfo;
  } catch (e) {
    toast('加载副本失败：' + e.message);
    return null;
  }
}

async function renderDungeonView() {
  const list = document.getElementById('dungeonList');
  const sub = document.getElementById('dungeonSub');
  const diffRow = document.getElementById('dungeonDiffs');
  diffRow.innerHTML = '';
  for (const [key, diff] of Object.entries(S.stats.difficulties)) {
    const b = document.createElement('button');
    b.className = 'pill' + (S.dungeonDifficulty === key ? ' active' : '');
    b.textContent = `${diff.label}（${diff.words_per_level}词/关）`;
    b.addEventListener('click', () => {
      S.dungeonDifficulty = key;
      S.dungeonInfo = null;
      renderDungeonView();
    });
    diffRow.appendChild(b);
  }
  list.innerHTML = '<div class="item-empty">正在查看关卡……</div>';
  const info = await ensureDungeonInfo();
  if (!info) return;
  sub.textContent = `每关 ${info.waves} 波守卫 · 已通关 ${info.completed}/${info.total}`;
  list.innerHTML = '';
  for (let i = 1; i <= info.total; i++) {
    const item = document.createElement('div');
    item.className = 'level-item';
    let cls, badge;
    if (i <= info.completed) { cls = 'done'; badge = '✓ 已通关'; }
    else if (i === info.next) { cls = 'current'; badge = '⚡ 可挑战'; }
    else { cls = 'locked'; badge = '🔒 未解锁'; }
    item.classList.add(cls);
    item.innerHTML = `<div class="lv-num">第 ${i} 关</div><div class="lv-badge">${badge}</div>`;
    if (cls !== 'locked') item.addEventListener('click', () => startDungeon(i));
    list.appendChild(item);
  }
}

/* ---------- 装备面板 ---------- */
async function loadEquipData() {
  if (!S.user) { S.equip = null; return null; }
  try {
    S.equip = await httpGet('/api/equip/list');
    return S.equip;
  } catch (e) {
    S.equip = null;
    return null;
  }
}

async function renderEquipView() {
  const slotsEl = document.getElementById('equipSlots');
  const listEl = document.getElementById('itemList');
  const bonusEl = document.getElementById('equipBonusLine');
  slotsEl.innerHTML = '';
  listEl.innerHTML = '<div class="item-empty">正在查看行囊……</div>';
  const data = await loadEquipData();
  if (!data) { listEl.innerHTML = '<div class="item-empty">加载失败</div>'; return; }
  bonusEl.textContent = `攻击加成 +${data.atk_bonus} · 生命加成 +${data.hp_bonus}`;

  const slotOrder = ['weapon', 'armor', 'talisman'];
  for (const slot of slotOrder) {
    const meta = data.slots[slot];
    const item = data.equipped[slot];
    const div = document.createElement('div');
    div.className = 'equip-slot' + (item ? ' filled' : '');
    if (item) {
      div.innerHTML = `<div class="slot-name">${meta.icon} ${meta.label}</div>
        <div class="slot-item" style="color:${item.rarity_color}">${esc(item.name)}</div>
        <div class="slot-stats">${item.atk ? '攻击 +' + item.atk : ''} ${item.hp ? '生命 +' + item.hp : ''}</div>
        <button class="btn btn-sm" data-unequip="${slot}">卸下</button>`;
    } else {
      div.innerHTML = `<div class="slot-name">${meta.icon} ${meta.label}</div>
        <div class="slot-item" style="color:#5b6478">— 空 —</div>`;
    }
    slotsEl.appendChild(div);
  }
  slotsEl.querySelectorAll('[data-unequip]').forEach(btn => {
    btn.addEventListener('click', () => unequipSlot(btn.dataset.unequip));
  });

  const items = data.items || [];
  if (!items.length) {
    listEl.innerHTML = '<div class="item-empty">行囊空空如也，去历练或副本碰碰运气吧</div>';
    return;
  }
  listEl.innerHTML = '';
  for (const it of items) {
    const row = document.createElement('div');
    row.className = 'item-row';
    row.innerHTML = `<span class="item-name" style="color:${it.rarity_color}">${esc(it.name)}</span>
      <span class="item-slot">${it.slot_label} · ${it.rarity_name}</span>
      <span class="item-stats">${it.atk ? '🗡️+' + it.atk : ''} ${it.hp ? '❤️+' + it.hp : ''}</span>
      <span class="item-desc">${esc(it.desc)}</span>`;
    const btn = document.createElement('button');
    btn.className = 'btn btn-sm item-btn';
    btn.textContent = it.equipped ? '已穿戴' : '穿戴';
    btn.disabled = !!it.equipped;
    btn.addEventListener('click', () => equipItem(it.id));
    row.appendChild(btn);
    listEl.appendChild(row);
  }
}

/* ---------- 历练面板 ---------- */
function bindTrialPanel() {
  document.getElementById('btnStartTrial').addEventListener('click', () => {
    if (!S.user) { toast('请先登录', ''); showOverlay('authOverlay'); return; }
    startTrial();
  });
}

function renderTrialDiffs() {
  const row = document.getElementById('trialDiffs');
  row.innerHTML = '';
  for (const [key, diff] of Object.entries(S.stats.difficulties)) {
    const b = document.createElement('button');
    b.className = 'pill' + (S.trialDifficulty === key ? ' active' : '');
    b.textContent = diff.label;
    b.addEventListener('click', () => {
      S.trialDifficulty = key;
      renderTrialDiffs();
    });
    row.appendChild(b);
  }
}

/* ---------- 认证 ---------- */
function bindAuth() {
  let mode = 'login';
  const tabLogin = document.getElementById('tabLogin');
  const tabRegister = document.getElementById('tabRegister');
  const pwd2 = document.getElementById('authPassword2');
  const submit = document.getElementById('authSubmit');

  function setMode(m) {
    mode = m;
    tabLogin.classList.toggle('active', m === 'login');
    tabRegister.classList.toggle('active', m === 'register');
    pwd2.classList.toggle('hidden', m !== 'register');
    submit.textContent = m === 'login' ? '登 录' : '注 册';
    document.getElementById('authError').textContent = '';
  }
  tabLogin.addEventListener('click', () => setMode('login'));
  tabRegister.addEventListener('click', () => setMode('register'));
  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => hideOverlay(btn.dataset.close));
  });

  submit.addEventListener('click', async () => {
    const username = document.getElementById('authUsername').value.trim();
    const password = document.getElementById('authPassword').value;
    const errEl = document.getElementById('authError');
    errEl.textContent = '';
    if (!username || !password) { errEl.textContent = '请填写用户名和密码'; return; }
    if (mode === 'register') {
      const p2 = document.getElementById('authPassword2').value;
      if (password !== p2) { errEl.textContent = '两次输入的密码不一致'; return; }
    }
    submit.disabled = true;
    try {
      const data = mode === 'login'
        ? await httpPost('/api/login', { username, password })
        : await httpPost('/api/register', { username, password });
      S.user = data.user;
      hideOverlay('authOverlay');
      document.getElementById('authPassword').value = '';
      document.getElementById('authPassword2').value = '';
      updateTopbar();
      await refreshOverview();
      await loadEquipData();
      updateHub();
      toast(mode === 'register' ? '注册成功，欢迎踏入仙途！' : '欢迎回来，道友！');
      if (S.pendingStart) {
        enterGame();
        if (!S.user.character_name) showOverlay('nameOverlay');
      } else {
        if (!S.user.character_name) showOverlay('nameOverlay');
        setNav('home');
      }
    } catch (e) {
      errEl.textContent = e.message;
    } finally {
      submit.disabled = false;
    }
  });
}

async function doLogout() {
  try { await httpPost('/api/logout', {}); } catch (e) { /* ignore */ }
  S.user = null;
  S.overview = null;
  S.equip = null;
  S.dungeonInfo = null;
  S.pendingStart = false;
  updateTopbar();
  updateHub();
  // 回到开始菜单
  document.body.classList.add('start-mode');
  document.getElementById('startScreen').classList.remove('hidden');
  AudioMgr.sfx('click');
  toast('已退出登录，后会有期');
}

/* ---------- 起名 ---------- */
function bindNameModal() {
  document.getElementById('btnRandomName').addEventListener('click', () => {
    document.getElementById('nameInput').value =
      RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)];
  });
  document.getElementById('btnSaveName').addEventListener('click', saveName);
  document.getElementById('nameInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') saveName();
  });
}

async function saveName() {
  const name = document.getElementById('nameInput').value.trim();
  if (!name) { toast('道号不能为空'); return; }
  try {
    const data = await httpPost('/api/character', { name });
    S.user = data.user;
    hideOverlay('nameOverlay');
    updateTopbar();
    updateHub();
    toast(`道号「${data.character_name}」已定，道途坦荡！`, 'gain');
  } catch (e) {
    toast(e.message);
  }
}

/* ---------- 个人中心 ---------- */
const learnedOffset = { en: 0, jp: 0 };

function bindProfile() {
  document.getElementById('btnProfileSaveName').addEventListener('click', async () => {
    const name = document.getElementById('profileName').value.trim();
    if (!name) { toast('道号不能为空'); return; }
    try {
      const data = await httpPost('/api/character', { name });
      S.user = data.user;
      updateTopbar();
      updateHub();
      toast('道号已更新');
    } catch (e) { toast(e.message); }
  });

  document.getElementById('btnMoreEn').addEventListener('click', () => loadLearned('en', true));
  document.getElementById('btnMoreJp').addEventListener('click', () => loadLearned('jp', true));
  document.getElementById('learnedSearch').addEventListener('input', debounce(() => {
    learnedOffset.en = 0;
    learnedOffset.jp = 0;
    loadLearned('en', false);
    loadLearned('jp', false);
  }, 400));

  document.getElementById('btnExportSave').addEventListener('click', exportSave);
  document.getElementById('btnImportSave').addEventListener('click', () => {
    document.getElementById('importFile').click();
  });
  document.getElementById('importFile').addEventListener('change', importSave);
}

async function openProfile() {
  showOverlay('profileOverlay');
  document.getElementById('profileName').value = S.user.character_name || '';
  document.getElementById('profileRealm').textContent = realmDisplay(S.user);
  document.getElementById('profileCult').textContent =
    `${S.user.cultivation}/${S.user.threshold}`;
  document.getElementById('profileTotal').textContent = S.overview ? S.overview.total : '—';
  const cats = document.getElementById('profileCats');
  cats.innerHTML = '';
  const labels = { cet4: '四级', cet6: '六级', kaoyan: '考研', jp: '日语' };
  for (const [cat, meta] of Object.entries(S.overview.categories)) {
    cats.innerHTML += `<span class="cat-stat">${labels[cat] || cat}：<b>${meta.learned}</b>/${meta.total}</span>`;
  }
  learnedOffset.en = 0;
  learnedOffset.jp = 0;
  loadLearned('en', false);
  loadLearned('jp', false);
}

async function loadLearned(lang, append) {
  const isJp = lang === 'jp';
  const list = document.getElementById(isJp ? 'learnedListJp' : 'learnedListEn');
  const moreWrap = document.getElementById(isJp ? 'learnedMoreJp' : 'learnedMoreEn');
  const countEl = document.getElementById(isJp ? 'lmJpCount' : 'lmEnCount');
  const q = document.getElementById('learnedSearch').value.trim();
  if (!append) list.innerHTML = '<div class="item-empty">正在查看玉简……</div>';
  try {
    const params = new URLSearchParams({ lang, limit: 50, offset: learnedOffset[lang] });
    if (q) params.set('q', q);
    const data = await httpGet('/api/learned?' + params.toString());
    if (!append) list.innerHTML = '';
    const labels = { cet4: '四级', cet6: '六级', kaoyan: '考研', jp: '日语' };
    if (!data.items.length) {
      if (!append) {
        list.innerHTML = `<div class="item-empty">还没有背下${isJp ? '日语' : '英语'}单词，快去修炼吧！</div>`;
      }
    } else {
      for (const w of data.items) {
        const div = document.createElement('div');
        div.className = 'learned-item';
        div.innerHTML = `
          <span class="lw-cat">${labels[w.category] || w.category}</span>
          <span class="lw-word">${esc(w.word)}</span>
          <span class="lw-meaning">${esc(w.meaning)}${w.phonetic ? '<br><span style="color:#a9a38f">/' + esc(w.phonetic) + '/</span>' : ''}</span>
          <span class="lw-meta">答对 ${w.correct_count} · 答错 ${w.wrong_count}<br>${fmtTime(w.first_at)}</span>`;
        list.appendChild(div);
      }
      learnedOffset[lang] += data.items.length;
    }
    countEl.textContent = data.total;
    moreWrap.style.display = data.has_more ? 'block' : 'none';
  } catch (e) {
    list.innerHTML = `<div class="item-empty">加载失败：${esc(e.message)}</div>`;
  }
}

/* 导出存档 */
async function exportSave() {
  try {
    const data = await httpGet('/api/save/export');
    const save = data.save;
    const blob = new Blob([JSON.stringify(save, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `xianxia_save_${save.username}_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    toast('存档已导出，请妥善保管');
  } catch (e) {
    toast('导出失败：' + e.message);
  }
}

/* 导入存档 */
async function importSave(evt) {
  const file = evt.target.files && evt.target.files[0];
  evt.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const save = parsed && parsed.save ? parsed.save : parsed;
    const data = await httpPost('/api/save/import', { save });
    if (data.user) S.user = data.user;
    await refreshMe();
    await loadLearned(false);
    document.getElementById('profileName').value = S.user.character_name || '';
    document.getElementById('profileRealm').textContent = realmDisplay(S.user);
    document.getElementById('profileCult').textContent = `${S.user.cultivation}/${S.user.threshold}`;
    document.getElementById('profileTotal').textContent = S.overview ? S.overview.total : '—';
    toast('存档导入成功！', 'gain');
  } catch (e) {
    toast('导入失败：' + e.message);
  }
}

function debounce(fn, ms) {
  let t = null;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

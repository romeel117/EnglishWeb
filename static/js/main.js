/* ============ 全局状态与导航、认证、个人中心 ============ */

const REALM_NAMES = ['炼气期', '筑基期', '金丹期', '元婴期', '化神期', '炼虚期'];
const THRESHOLDS = [20, 40, 60, 80, 100];   // 各境界突破阈值：炼气20→筑基40→金丹60→元婴80→化神100→炼虚
const CULTIVATION_MAX = 120;

const RANDOM_NAMES = [
  '青莲剑客', '紫霄散人', '云隐子', '听风剑', '墨竹居士', '赤霄真人',
  '白鹤道人', '无尘子', '沧海客', '星河散人', '丹青子', '玄冰客',
  '踏雪寻梅', '一剑封喉', '半盏清茶', '山野樵夫',
];

const S = {
  user: null,          // 登录用户信息
  category: 'cet4',    // 当前词库
  difficulty: null,    // 当前难度
  level: null,         // 当前关卡
  overview: null,      // 已背单词统计
  stats: null,         // 词库公开信息
  levels: null,        // 当前关卡信息
};

/* ---------- 修为/境界 ---------- */
function realmName(realm) {
  return REALM_NAMES[Math.max(0, Math.min(REALM_NAMES.length - 1, realm || 0))];
}

/* 按修为估算境界（用于敌人等展示） */
function realmOf(cult) {
  let idx = 0;
  for (let i = 0; i < THRESHOLDS.length; i++) if (cult >= THRESHOLDS[i]) idx = i + 1;
  return realmName(idx);
}

/* 当前境界内的突破进度（0-100） */
function realmProgress(cult, realm) {
  if (realm >= THRESHOLDS.length) return Math.min(100, Math.round((cult / CULTIVATION_MAX) * 100));
  const lo = realm > 0 ? THRESHOLDS[realm - 1] : 0;
  const hi = THRESHOLDS[realm];
  return Math.max(0, Math.min(100, Math.round(((cult - lo) / (hi - lo)) * 100)));
}

/* 是否已至瓶颈（可引动雷劫） */
function canBreakthrough() {
  return !!(S.user && S.user.realm < THRESHOLDS.length &&
            S.user.cultivation >= THRESHOLDS[S.user.realm]);
}

/* ---------- 计时规则（与后端 config.py 一致） ---------- */
function answerSeconds(cultivation, enemyCultivation, mode) {
  let t;
  if (mode === 'enemy') t = 15 - enemyCultivation * 0.2;
  else t = 15 - cultivation * 0.2;
  return Math.max(6, Math.min(15, Math.round(t * 10) / 10));
}

/* ---------- 初始化 ---------- */
document.addEventListener('DOMContentLoaded', init);

async function init() {
  bindNav();
  bindAuth();
  bindProfile();
  bindNameModal();
  bindHome();
  window.addEventListener('xianxia:needLogin', () => {
    toast('请先登录', '');
    showOverlay('authOverlay');
  });

  try {
    const stats = await httpGet('/api/stats');
    S.stats = stats;
    renderCategoryTabs();
  } catch (e) {
    toast('加载词库信息失败：' + e.message);
  }
  await refreshMe(true);
}

/* ---------- 顶部导航 ---------- */
function bindNav() {
  document.getElementById('categoryTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.cat-btn');
    if (!btn) return;
    S.category = btn.dataset.cat;
    renderCategoryTabs();
    updateHomeStats();
    if (!document.getElementById('viewLevels').classList.contains('hidden') && S.difficulty) {
      loadLevels(S.difficulty);
    }
  });

  document.getElementById('btnProfile').addEventListener('click', () => {
    if (!S.user) { toast('请先登录', ''); showOverlay('authOverlay'); return; }
    openProfile();
  });
  document.getElementById('btnAuth').addEventListener('click', () => showOverlay('authOverlay'));
  document.getElementById('btnLogout').addEventListener('click', doLogout);

  document.querySelectorAll('.btn-back').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.back;
      if (target === 'home') showView('viewHome');
      else if (target === 'difficulty') { S.difficulty = null; showView('viewDifficulty'); }
      else if (target === 'levels') showView('viewLevels');
    });
  });
}

function renderCategoryTabs() {
  const labels = { cet4: '四级', cet6: '六级', kaoyan: '考研' };
  document.querySelectorAll('.cat-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.cat === S.category);
    if (S.stats) {
      btn.textContent = labels[btn.dataset.cat];
      btn.title = `${labels[btn.dataset.cat]}词库（${S.stats.categories[btn.dataset.cat].total} 词）`;
    }
  });
  document.getElementById('catLabelHome').textContent = labels[S.category];
}

function renderUserChip() {
  const chip = document.getElementById('userChip');
  const btnAuth = document.getElementById('btnAuth');
  const btnLogout = document.getElementById('btnLogout');
  if (S.user) {
    const name = S.user.character_name || S.user.username;
    chip.innerHTML = `🧙 ${esc(name)} <span class="realm-tag">${esc(S.user.realm_name || realmName(S.user.realm))}</span>`;
    chip.title = `修为 ${S.user.cultivation}`;
    btnAuth.classList.add('hidden');
    btnLogout.classList.remove('hidden');
  } else {
    chip.textContent = '未登录';
    btnAuth.classList.remove('hidden');
    btnLogout.classList.add('hidden');
  }
}

/* ---------- 用户信息 ---------- */
async function refreshMe(first) {
  try {
    const data = await httpGet('/api/me');
    if (data.logged_in) {
      S.user = data.user;
      renderUserChip();
      await refreshOverview();
      if (first && !S.user.character_name) {
        showOverlay('nameOverlay');
      }
    } else {
      S.user = null;
      S.overview = null;
      renderUserChip();
      updateHomeStats();
    }
  } catch (e) {
    toast('获取用户信息失败：' + e.message);
  }
}

async function refreshOverview() {
  if (!S.user) { S.overview = null; updateHomeStats(); return; }
  try {
    const data = await httpGet('/api/overview');
    S.overview = data.overview;
    S.user = data.user;
    renderUserChip();
    updateHomeStats();
  } catch (e) { /* 401 已由 api 层处理 */ }
}

/* ---------- 主页 ---------- */
function bindHome() {
  document.getElementById('btnStart').addEventListener('click', async () => {
    if (!S.user) {
      toast('请先登录，方能踏入仙途', '');
      showOverlay('authOverlay');
      return;
    }
    showView('viewDifficulty');
    await renderDiffGrid();
  });

  // 主页「渡劫突破」：修为已满时直接引动雷劫
  document.getElementById('btnHomeTribulation').addEventListener('click', async () => {
    if (!S.user) { showOverlay('authOverlay'); return; }
    await startTribulation(async () => {
      await refreshOverview();
      updateHomeStats();
    });
  });
}

function updateHomeStats() {
  const el = document.getElementById('homeLearned');
  const realmEl = document.getElementById('homeRealm');
  const wrap = document.getElementById('homeCultWrap');
  const tribBtn = document.getElementById('btnHomeTribulation');
  if (!S.user) {
    el.textContent = '🔒 登录后可见';
    realmEl.textContent = '未入道';
    wrap.classList.add('hidden');
    if (tribBtn) tribBtn.classList.add('hidden');
    return;
  }
  const cat = S.overview ? S.overview.categories[S.category] : null;
  if (cat) {
    el.textContent = `${cat.learned} / ${cat.total}`;
  } else {
    el.textContent = '0';
  }
  realmEl.textContent = S.user.realm_name || realmName(S.user.realm);
  wrap.classList.remove('hidden');
  document.getElementById('homeCultFill').style.width =
    realmProgress(S.user.cultivation, S.user.realm) + '%';
  document.getElementById('homeRealmName').textContent = S.user.realm_name || realmName(S.user.realm);
  document.getElementById('homeNextRealm').textContent =
    S.user.realm < THRESHOLDS.length ? REALM_NAMES[S.user.realm + 1] : '化境';
  document.getElementById('homeCultVal').textContent =
    S.user.realm < THRESHOLDS.length
      ? `修为 ${S.user.cultivation}/${THRESHOLDS[S.user.realm]}`
      : `修为 ${S.user.cultivation}`;
  if (tribBtn) tribBtn.classList.toggle('hidden', !canBreakthrough());
}

/* ---------- 难度选择 ---------- */
async function renderDiffGrid() {
  if (!S.stats) {
    try { S.stats = await httpGet('/api/stats'); } catch (e) {
      toast('加载词库信息失败：' + e.message); return;
    }
  }
  const grid = document.getElementById('diffGrid');
  grid.innerHTML = '';
  const catLabel = S.stats.categories[S.category].label;
  document.getElementById('diffCatLabel').textContent = catLabel;
  const icons = { easy: '🌱', medium: '🔥', hard: '☠️' };
  const descs = {
    easy: '适合初入仙途的道友',
    medium: '稍有根基者可挑战',
    hard: '九死一生的考验',
  };
  for (const [key, diff] of Object.entries(S.stats.difficulties)) {
    const card = document.createElement('div');
    card.className = 'diff-card';
    card.innerHTML = `
      <div class="diff-icon">${icons[key]}</div>
      <div class="diff-name">${esc(diff.label)}</div>
      <div class="diff-words">每关 <b>${diff.words_per_level}</b> 词<br>${descs[key]}</div>`;
    card.addEventListener('click', () => {
      S.difficulty = key;
      showView('viewLevels');
      loadLevels(key);
    });
    grid.appendChild(card);
  }
}

/* ---------- 关卡列表 ---------- */
async function loadLevels(difficulty) {
  try {
    const data = await httpGet(`/api/levels?category=${S.category}&difficulty=${difficulty}`);
    S.levels = data.levels;
    renderLevelList();
  } catch (e) {
    toast('加载关卡失败：' + e.message);
  }
}

function renderLevelList() {
  const list = document.getElementById('levelList');
  const info = S.levels;
  list.innerHTML = '';
  document.getElementById('levelSub').textContent =
    `${info.difficulty_label} · 共 ${info.total_levels} 关 · 已通 ${info.completed} 关`;

  for (let i = 1; i <= info.total_levels; i++) {
    const item = document.createElement('div');
    item.className = 'level-item';
    let badge, cls = '';
    if (i <= info.completed) {
      cls = 'done';
      badge = '✓ 已通关';
    } else if (i === info.next_level) {
      cls = 'current';
      badge = '⚡ 可挑战';
    } else {
      cls = 'locked';
      badge = '🔒 未解锁';
    }
    item.classList.add(cls);
    item.innerHTML = `<div class="lv-num">第 ${i} 关</div><div class="lv-badge">${badge}</div>`;
    if (cls !== 'locked') {
      item.addEventListener('click', () => openModeSelect(i));
    }
    list.appendChild(item);
  }
}

function openModeSelect(level) {
  S.level = level;
  document.getElementById('modeLevelNum').textContent = level;
  showView('viewMode');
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
      renderUserChip();
      await refreshOverview();
      toast(mode === 'register' ? '注册成功，欢迎踏入仙途！' : '欢迎回来，道友！');
      if (!S.user.character_name) showOverlay('nameOverlay');
    } catch (e) {
      errEl.textContent = e.message;
    } finally {
      submit.disabled = false;
    }
  });
}

async function doLogout() {
  try {
    await httpPost('/api/logout', {});
  } catch (e) { /* ignore */ }
  S.user = null;
  S.overview = null;
  renderUserChip();
  updateHomeStats();
  showView('viewHome');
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
    renderUserChip();
    updateHomeStats();
    toast(`道号「${data.character_name}」已定，道途坦荡！`, 'gain');
  } catch (e) {
    toast(e.message);
  }
}

/* ---------- 个人中心 ---------- */
let learnedOffset = 0;
let learnedTotal = 0;

function bindProfile() {
  document.getElementById('btnProfileSaveName').addEventListener('click', async () => {
    const name = document.getElementById('profileName').value.trim();
    if (!name) { toast('道号不能为空'); return; }
    try {
      const data = await httpPost('/api/character', { name });
      S.user = data.user;
      renderUserChip();
      updateHomeStats();
      toast('道号已更新');
    } catch (e) { toast(e.message); }
  });

  document.getElementById('btnLoadMore').addEventListener('click', () => loadLearned(true));
  document.getElementById('learnedSearch').addEventListener('input', debounce(() => {
    learnedOffset = 0;
    loadLearned(false);
  }, 400));
  document.getElementById('learnedFilter').addEventListener('change', () => {
    learnedOffset = 0;
    loadLearned(false);
  });

  // 存档导出 / 导入
  document.getElementById('btnExportSave').addEventListener('click', exportSave);
  document.getElementById('btnImportSave').addEventListener('click', () => {
    document.getElementById('importFile').click();
  });
  document.getElementById('importFile').addEventListener('change', importSave);
}

/* 导出存档（下载 JSON） */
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

/* 导入存档（覆盖当前账号进度） */
async function importSave(evt) {
  const file = evt.target.files && evt.target.files[0];
  evt.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const save = parsed && parsed.save ? parsed.save : parsed;
    const data = await httpPost('/api/save/import', { save });
    if (data.user) {
      S.user = data.user;
      renderUserChip();
      updateHomeStats();
      document.getElementById('profileName').value = S.user.character_name || '';
      document.getElementById('profileRealm').textContent = S.user.realm_name;
      document.getElementById('profileCult').textContent = S.user.cultivation;
    }
    await refreshOverview();
    learnedOffset = 0;
    await loadLearned(false);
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

async function openProfile() {
  showOverlay('profileOverlay');
  document.getElementById('profileName').value = S.user.character_name || '';
  document.getElementById('profileRealm').textContent = S.user.realm_name || realmName(S.user.realm);
  document.getElementById('profileCult').textContent =
    S.user.realm < THRESHOLDS.length
      ? `${S.user.cultivation}/${THRESHOLDS[S.user.realm]}（瓶颈需渡雷劫）`
      : `${S.user.cultivation}`;
  document.getElementById('profileTotal').textContent = S.overview ? S.overview.total : '—';
  const cats = document.getElementById('profileCats');
  cats.innerHTML = '';
  const labels = { cet4: '四级', cet6: '六级', kaoyan: '考研' };
  for (const [cat, meta] of Object.entries(S.overview.categories)) {
    cats.innerHTML += `<span class="cat-stat">${labels[cat]}：<b>${meta.learned}</b>/${meta.total}</span>`;
  }
  learnedOffset = 0;
  loadLearned(false);
}

async function loadLearned(append) {
  const q = document.getElementById('learnedSearch').value.trim();
  const filter = document.getElementById('learnedFilter').value;
  const list = document.getElementById('learnedList');
  if (!append) {
    list.innerHTML = '<div class="learned-empty">正在查看玉简……</div>';
  }
  try {
    const params = new URLSearchParams({ limit: 50, offset: learnedOffset });
    if (filter) params.set('category', filter);
    if (q) params.set('q', q);
    const data = await httpGet('/api/learned?' + params.toString());
    learnedTotal = data.total;
    if (!append) list.innerHTML = '';
    if (data.items.length === 0) {
      if (!append) {
        list.innerHTML = '<div class="learned-empty">尚未背下任何单词，快去修炼吧！</div>';
      }
    } else {
      const labels = { cet4: '四级', cet6: '六级', kaoyan: '考研' };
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
      learnedOffset += data.items.length;
    }
    const moreWrap = document.getElementById('learnedMoreWrap');
    moreWrap.style.display = data.has_more ? 'block' : 'none';
    document.querySelectorAll('.learned-total-line').forEach(el => el.remove());
    document.getElementById('learnedList').insertAdjacentHTML('beforeend',
      `<div class="learned-empty learned-total-line" style="padding:8px;font-size:12px">共 ${data.total} 词</div>`);
  } catch (e) {
    list.innerHTML = `<div class="learned-empty">加载失败：${esc(e.message)}</div>`;
  }
}

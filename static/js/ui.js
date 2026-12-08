/* ============ UI 工具 ============ */

/* Toast 提示 */
let _toastTimer = null;
function toast(msg, cls) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast' + (cls ? ' ' + cls : '');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

/* 视图切换 */
function showView(id) {
  document.querySelectorAll('main.view').forEach(v => v.classList.add('hidden'));
  const el = document.getElementById(id);
  if (el) el.classList.remove('hidden');
  window.scrollTo({ top: 0 });
}

/* 弹窗 */
function showOverlay(id) {
  document.getElementById(id).classList.remove('hidden');
}
function hideOverlay(id) {
  document.getElementById(id).classList.add('hidden');
}

/* 倒计时条控制器 */
class Countdown {
  constructor(el, onTimeout) {
    this.el = el;
    this.onTimeout = onTimeout;
    this.total = 0;
    this.remaining = 0;
    this.timer = null;
    this.running = false;
  }
  start(seconds) {
    this.cancel();
    this.total = seconds;
    this.remaining = seconds;
    this.running = true;
    this.el.style.width = '100%';
    this.el.classList.remove('urgent');
    const t0 = performance.now();
    this.timer = setInterval(() => {
      const elapsed = (performance.now() - t0) / 1000;
      this.remaining = Math.max(0, this.total - elapsed);
      const pct = (this.remaining / this.total) * 100;
      this.el.style.width = pct + '%';
      if (this.remaining <= 3) this.el.classList.add('urgent');
      if (this.remaining <= 0) {
        this.cancel();
        if (this.onTimeout) this.onTimeout();
      }
    }, 100);
  }
  cancel() {
    this.running = false;
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    this.el.style.width = '0%';
  }
}

/* 打字机效果 */
async function typeText(el, text, speed) {
  el.textContent = '';
  const cursor = document.createElement('span');
  cursor.className = 'typing-cursor';
  cursor.textContent = '▌';
  el.appendChild(cursor);
  speed = speed || 34;
  for (const ch of text) {
    el.insertBefore(document.createTextNode(ch), cursor);
    await sleep(speed + Math.random() * 30);
  }
  cursor.remove();
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/* 伤害飘字 */
function floatText(parent, text, cls) {
  const el = document.createElement('div');
  el.className = 'float-dmg ' + (cls || 'dmg');
  el.textContent = text;
  el.style.left = (35 + Math.random() * 30) + '%';
  el.style.top = '35%';
  parent.appendChild(el);
  setTimeout(() => el.remove(), 1200);
}

/* 时间格式化 */
function fmtTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* 转义 HTML */
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

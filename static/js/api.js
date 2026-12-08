/* ============ API 封装 ============ */
async function api(path, opts) {
  opts = opts || {};
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* ignore */ }
  if (res.status === 401 && data && data.need_login) {
    window.dispatchEvent(new CustomEvent('xianxia:needLogin'));
    throw new Error(data.error || '请先登录');
  }
  if (!res.ok) {
    throw new Error((data && data.error) || ('请求失败 (' + res.status + ')'));
  }
  return data;
}

const httpGet = (path) => api(path);
const httpPost = (path, body) => api(path, { method: 'POST', body });

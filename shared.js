/* Shared publications for both sections. The public key is intended for browser use. */
const XijingCloud = (() => {
  const endpoint = 'https://uxgpptprtkqlrpkocfos.supabase.co/rest/v1/guestbook';
  const key = 'sb_publishable_jsWKUIDC2Ss7cRkXthPPjA_l4Z7hwk_';
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  const cache = new Map();
  const listeners = new Map();
  let refreshing = null;
  const image = value => typeof value === 'string' && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(value) ? value : '';
  const string = (value, length) => typeof value === 'string' ? value.slice(0, length) : '';
  const number = (value, fallback) => Number.isFinite(value) ? Math.max(-100000, Math.min(100000, value)) : fallback;

  function clean(kind, data) {
    if (!data || typeof data !== 'object') return null;
    if (kind === 'timeline') {
      if (typeof data.date !== 'string' || !/^\d{4}(\.\d{1,2}){0,2}$/.test(data.date) || !string(data.text, 2000).trim()) return null;
      return { date: data.date, text: string(data.text, 2000), image: image(data.image) };
    }
    if (kind !== 'guestbook') return null;
    const text = string(data.text, 300);
    const picture = image(data.image);
    if (!text.trim() && !picture) return null;
    return {
      x: number(data.x, 0), y: number(data.y, 0), r: number(data.r, 0),
      paper: ['#fff', '#ffffff', '#fff4cd', '#e3edff', '#ffe5ed'].includes(data.paper) ? data.paper : '#fff',
      name: string(data.name, 40), text, image: picture
    };
  }

  async function request(query, options = {}) {
    const response = await fetch(endpoint + query, {
      ...options, headers: { ...headers, ...options.headers },
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw Error('云端连接失败（' + response.status + '），请稍后重试。');
    return response.status === 204 ? null : response.json();
  }

  function notify() {
    for (const [kind, listener] of listeners) {
      const entries = Array.from(cache.values()).filter(row => row.content?.kind === kind)
        .map(row => {
          const data = clean(kind, row.content.data);
          return data && { ...data, id: row.id };
        }).filter(Boolean);
      listener(entries);
    }
  }

  async function refresh() {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      const ids = [];
      const previousIds = Array.from(cache.keys());
      for (let offset = 0; ; offset += 500) {
        const page = await request('?select=id&order=id.asc&limit=500&offset=' + offset);
        ids.push(...page.map(row => row.id));
        if (page.length < 500) break;
      }
      const missing = ids.filter(id => !cache.has(id));
      const loaded = [];
      for (let i = 0; i < missing.length; i += 20) {
        const batch = missing.slice(i, i + 20);
        loaded.push(...await request('?select=id,content&order=id.asc&id=in.(' + batch.join(',') + ')'));
      }
      const present = new Set(ids);
      for (const id of previousIds) if (!present.has(id)) cache.delete(id);
      for (const row of loaded) cache.set(row.id, row);
      notify();
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  async function publish(kind, data, id = crypto.randomUUID()) {
    const cleanData = clean(kind, data);
    if (!cleanData) throw Error('请检查发布内容。');
    const row = { id, content: { kind, data: cleanData } };
    // Same UUID on retry prevents duplicate inserts after a lost response.
    await request('?on_conflict=id', {
      method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(row)
    });
    cache.set(id, row);
    notify();
    return id;
  }

  async function migrate(kind, storageKey) {
    let items;
    try { items = JSON.parse(localStorage.getItem(storageKey) || '[]'); } catch { return; }
    if (!Array.isArray(items) || !items.length) return;
    if (!confirm('此设备有 ' + items.length + ' 条旧内容。是否将其公开同步给所有访客？')) return;
    for (const item of items) item.cloudId ||= crypto.randomUUID();
    try { localStorage.setItem(storageKey, JSON.stringify(items)); }
    catch { alert('无法保存旧内容迁移进度，请稍后重试。'); return; }
    for (const item of [...items]) {
      try {
        await publish(kind, item, item.cloudId);
        items = items.filter(entry => entry !== item);
        localStorage.setItem(storageKey, JSON.stringify(items));
      } catch (error) {
        alert('部分旧内容尚未同步，下次打开可继续。' + error.message);
        return;
      }
    }
  }

  function subscribe(kind, listener) {
    listeners.set(kind, listener);
    refresh().catch(() => {});
  }
  setInterval(() => { if (!document.hidden) refresh().catch(() => {}); }, 5000);
  window.addEventListener('online', () => refresh().catch(() => {}));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh().catch(() => {}); });
  return { publish, subscribe, migrate, refresh };
})();

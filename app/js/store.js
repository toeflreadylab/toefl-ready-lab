// Persistence. Everything is stored as JSON files in <folder>/database/store through the local
// server, so progress travels with the portable folder. If the server API cannot be reached
// (for example the page was opened some other way), the browser's localStorage is used instead
// and the app says so in Settings.
//
// Keys:  settings | history | vocab | sess_<id> (unfinished session) | att_<id> (finished attempt)

const HEAD = { 'X-TOEFL-App': '1' };
let serverOk = false;
const cache = new Map();

async function api(method, path, body) {
  const res = await fetch('/api/' + path, {
    method, headers: body !== undefined ? { ...HEAD, 'Content-Type': 'application/json' } : HEAD,
    body: body === undefined ? undefined : (typeof body === 'string' || body instanceof Blob ? body : JSON.stringify(body)),
  });
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status}`);
  return res;
}

export const store = {
  get backend() { return serverOk ? 'folder' : 'browser'; },

  async init() {
    try {
      const r = await fetch('/api/ping', { cache: 'no-store' });
      serverOk = r.ok && (await r.json()).app === 'toefl-prep';
    } catch { serverOk = false; }
    return serverOk;
  },

  async get(key, fallback = null) {
    if (cache.has(key)) return cache.get(key);
    let v = null;
    try {
      if (serverOk) v = await (await api('GET', 'store/' + key)).json();
      else { const s = localStorage.getItem('toefl:' + key); v = s ? JSON.parse(s) : null; }
    } catch (e) { console.warn('store.get failed', key, e); }
    if (v === null || v === undefined) v = fallback;
    cache.set(key, v);
    return v;
  },

  async set(key, value) {
    cache.set(key, value);
    try {
      if (serverOk) await api('PUT', 'store/' + key, value);
      else localStorage.setItem('toefl:' + key, JSON.stringify(value));
      return true;
    } catch (e) { console.error('store.set failed', key, e); return false; }
  },

  async del(key) {
    cache.delete(key);
    try {
      if (serverOk) await api('DELETE', 'store/' + key);
      else localStorage.removeItem('toefl:' + key);
    } catch (e) { console.warn('store.del failed', key, e); }
  },

  async keys() {
    try {
      if (serverOk) return await (await api('GET', 'store')).json();
      return Object.keys(localStorage).filter((k) => k.startsWith('toefl:')).map((k) => k.slice(6));
    } catch { return []; }
  },

  /** Save a voice recording. Returns a URL that can be played back, or null. */
  async saveRecording(name, blob) {
    if (!serverOk) return null;
    try { await api('PUT', 'recordings/' + name, blob); return '/recordings/' + name; }
    catch (e) { console.error('recording save failed', e); return null; }
  },
  async deleteRecording(name) { if (serverOk) { try { await api('DELETE', 'recordings/' + name); } catch { /* ignore */ } } },

  async exportAll() {
    const out = { app: 'toefl-prep', version: 1, exported: new Date().toISOString(), data: {} };
    for (const k of await this.keys()) { cache.delete(k); out.data[k] = await this.get(k); }
    return out;
  },
  async importAll(bundle, { replace = true } = {}) {
    if (!bundle || bundle.app !== 'toefl-prep' || typeof bundle.data !== 'object') throw new Error('This file is not a TOEFL Prep backup.');
    if (replace) for (const k of await this.keys()) await this.del(k);
    for (const [k, v] of Object.entries(bundle.data)) if (/^[A-Za-z0-9_.-]{1,80}$/.test(k)) await this.set(k, v);
    cache.clear();
  },
  async backupToFolder() {
    if (!serverOk) return null;
    const res = await api('POST', 'backup', await this.exportAll());
    return (await res.json()).name;
  },
  async listBackups() { if (!serverOk) return []; try { return await (await api('GET', 'backups')).json(); } catch { return []; } },
  async readBackup(name) { return (await api('GET', 'backups/' + name)).json(); },
  async shutdownServer() { if (serverOk) { try { await api('POST', 'shutdown', {}); } catch { /* ignore */ } } },
};

export const DEFAULT_SETTINGS = {
  name: '', theme: 'light', fontScale: 100, defaultMode: 'exam', defaultForm: 'adaptive',
  speechRecognition: 'off', // 'off' | 'browser' (online service used by the browser)
  showTimerDigits: true, autoBackup: true, micDeviceId: '',
};

export async function getSettings() { return { ...DEFAULT_SETTINGS, ...(await store.get('settings', {})) }; }
export async function saveSettings(s) { await store.set('settings', s); applySettings(s); }
export function applySettings(s) {
  document.documentElement.dataset.theme = s.theme === 'dark' ? 'dark' : 'light';
  document.documentElement.style.setProperty('--base', Math.round(16 * (s.fontScale || 100) / 100) + 'px');
}

// ---- history helpers -----------------------------------------------------------------------

export async function getHistory() { return (await store.get('history', [])) || []; }

export async function addAttempt(summary, detail) {
  await store.set('att_' + summary.id, detail);
  const hist = (await getHistory()).filter((a) => a.id !== summary.id);
  hist.push(summary);
  hist.sort((a, b) => a.finishedAt - b.finishedAt);
  await store.set('history', hist);
}
export async function getAttempt(id) { return store.get('att_' + id); }
export async function deleteAttempt(id) {
  const detail = await getAttempt(id);
  if (detail && detail.recordings) for (const name of Object.values(detail.recordings)) await store.deleteRecording(name);
  await store.del('att_' + id);
  await store.set('history', (await getHistory()).filter((a) => a.id !== id));
}

export async function listSessions() {
  const out = [];
  for (const k of await store.keys()) if (k.startsWith('sess_')) { const s = await store.get(k); if (s) out.push(s); }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function saveSession(s) { s.updatedAt = Date.now(); return store.set('sess_' + s.id, s); }
export async function deleteSession(id) { await store.del('sess_' + id); }

/**
 * CloudAdapter · A股每日工作台分片按需加载与多端存储适配器
 * 目标：省流量（首屏 <120KB）、省额度（数据与代码分离）、支持本地/GitHub/自定义云端读写
 */
(function (global) {
  'use strict';

  const IDB_NAME = 'ashare_wb_cloud_v1';
  const IDB_STORE = 'shards';
  const CFG_KEY = 'ashare_cloud_config_v1';
  const AUTH_TOKEN_KEY = 'ashare_wb_auth_token_v1';

  function getAuthToken() {
    try {
      return localStorage.getItem(AUTH_TOKEN_KEY) || '';
    } catch (e) {
      return '';
    }
  }

  function setAuthToken(token) {
    try {
      if (token) localStorage.setItem(AUTH_TOKEN_KEY, token);
      else localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch (e) {}
  }

  function clearAuthToken() {
    setAuthToken('');
  }

  function notifyAuthRequired() {
    try {
      global.dispatchEvent(new CustomEvent('wb-auth-required'));
    } catch (e) {}
  }

  function isCloudHost() {
    try {
      const h = (global.location && global.location.hostname) || '';
      if (!h) return false;
      if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return false;
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.)/.test(h)) return false;
      return h.endsWith('.github.io') || h.endsWith('.pages.dev') || h.endsWith('.tcloudbaseapp.com');
    } catch (e) {
      return false;
    }
  }

  function isReadOnlyCloud() {
    return isCloudHost();
  }

  const defaultConfig = {
    mode: isCloudHost() ? 'github' : 'auto', // 'auto' (本地 /api/save-shard) | 'github' (云端直连私有库) | 'worker'
    githubOwner: 'lookatmyeyestellmewhy',
    githubRepo: 'Daily-Market',
    githubBranch: 'main',
    githubToken: '',
    workerUrl: '',
    workerToken: ''
  };

  function loadConfig() {
    try {
      const raw = localStorage.getItem(CFG_KEY);
      const merged = raw ? Object.assign({}, defaultConfig, JSON.parse(raw)) : Object.assign({}, defaultConfig);
      if (isCloudHost() && merged.mode !== 'worker') {
        merged.mode = 'github';
        if (!merged.githubOwner) merged.githubOwner = defaultConfig.githubOwner;
        if (!merged.githubRepo) merged.githubRepo = defaultConfig.githubRepo;
        if (!merged.githubBranch) merged.githubBranch = defaultConfig.githubBranch;
      }
      return merged;
    } catch (e) {
      return Object.assign({}, defaultConfig);
    }
  }

  function saveConfig(cfg) {
    try {
      localStorage.setItem(CFG_KEY, JSON.stringify(Object.assign({}, defaultConfig, cfg)));
    } catch (e) {}
  }

  // IndexedDB 轻量封装（缓存分片 + 离线待同步队列）
  let dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (!global.indexedDB) return resolve(null);
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'path' });
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = () => resolve(null);
    });
    return dbPromise;
  }

  async function idbGet(storeName, key) {
    const db = await openDB();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }

  async function idbPut(storeName, key, val) {
    const db = await openDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readwrite');
        if (storeName === 'queue') tx.objectStore(storeName).put(val);
        else tx.objectStore(storeName).put(val, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (e) { resolve(); }
    });
  }

  async function idbAllQueue() {
    const db = await openDB();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('queue', 'readonly');
        const req = tx.objectStore('queue').getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (e) { resolve([]); }
    });
  }

  async function idbDelQueue(path) {
    const db = await openDB();
    if (!db) return;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction('queue', 'readwrite');
        tx.objectStore('queue').delete(path);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (e) { resolve(); }
    });
  }

  const memCache = new Map();
  const inflight = new Map();

  async function fetchShard(relPath, options = {}) {
    if (!options.force && memCache.has(relPath)) return memCache.get(relPath);
    if (!options.force && inflight.has(relPath)) return inflight.get(relPath);

    const p = (async () => {
      // 1. 先检查是否有未同步的本地修改（优先展示用户最新编辑；云端只读模式跳过离线队列直读最新仓库）
      if (!isReadOnlyCloud()) {
        const queued = await idbGet('queue', relPath);
        if (queued && queued.data && !options.ignoreLocal) {
          memCache.set(relPath, queued.data);
          return queued.data;
        }
      }

      // 2. 从静态分片或云端（GitHub 私有库 / Worker / 本地服务）拉取
      const cfg = loadConfig();
      let url = './data/' + relPath;
      const headers = {};
      let isGhRead = false;
      if (cfg.mode === 'github' && cfg.githubOwner && cfg.githubRepo) {
        if (!cfg.githubToken) {
          notifyAuthRequired();
          return null;
        }
        isGhRead = true;
        const branch = cfg.githubBranch || 'main';
        const encPath = relPath.split('/').map(encodeURIComponent).join('/');
        url = `https://api.github.com/repos/${cfg.githubOwner}/${cfg.githubRepo}/contents/data/${encPath}?ref=${encodeURIComponent(branch)}`;
        headers['Authorization'] = 'Bearer ' + cfg.githubToken;
        headers['Accept'] = 'application/vnd.github.raw+json';
      } else if (cfg.mode === 'worker' && cfg.workerUrl) {
        url = cfg.workerUrl.replace(/\/$/, '') + '/shard/' + relPath;
        if (cfg.workerToken) headers['Authorization'] = 'Bearer ' + cfg.workerToken;
      } else {
        const tok = getAuthToken();
        if (tok) headers['Authorization'] = 'Bearer ' + tok;
      }

      try {
        const res = await fetch(url, {
          cache: 'no-store',
          credentials: isGhRead ? 'omit' : 'same-origin',
          headers
        });
        if (res.status === 401 || (isGhRead && res.status === 403)) {
          notifyAuthRequired();
          return null;
        }
        if (res.ok) {
          const data = await res.json();
          memCache.set(relPath, data);
          await idbPut(IDB_STORE, relPath, { data, ts: Date.now() });
          return data;
        }
      } catch (e) {
        // 网络异常时尝试读 IndexedDB 离线缓存
      }

      const cached = await idbGet(IDB_STORE, relPath);
      if (cached && cached.data) {
        memCache.set(relPath, cached.data);
        return cached.data;
      }
      return null;
    })();

    inflight.set(relPath, p);
    try {
      return await p;
    } finally {
      inflight.delete(relPath);
    }
  }

  // 将单个分片写回后端（本地 Python / GitHub API / Worker）
  async function pushShardToRemote(relPath, data) {
    if (isReadOnlyCloud()) {
      return { ok: false, backend: 'readonly', readOnly: true, error: '云端查阅模式不支持写入' };
    }
    const cfg = loadConfig();
    const jsonStr = JSON.stringify(data);

    // 模式 1：GitHub Contents API 直连（云端静态托管读写私有库，自动处理 409 sha 冲突重试）
    if (cfg.mode === 'github' && cfg.githubOwner && cfg.githubRepo && cfg.githubToken) {
      const encPath = relPath.split('/').map(encodeURIComponent).join('/');
      const apiBase = `https://api.github.com/repos/${cfg.githubOwner}/${cfg.githubRepo}/contents/data/${encPath}`;
      const branch = cfg.githubBranch || 'main';
      const headers = {
        'Authorization': 'Bearer ' + cfg.githubToken,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json'
      };
      const b64 = btoa(unescape(encodeURIComponent(jsonStr)));

      for (let attempt = 0; attempt < 2; attempt++) {
        let sha = undefined;
        const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}`, { headers, cache: 'no-store' });
        if (getRes.status === 401 || getRes.status === 403) {
          notifyAuthRequired();
          throw new Error('GitHub 密钥失效，请重新验证');
        }
        if (getRes.ok) {
          const meta = await getRes.json();
          sha = meta.sha;
        }
        const putRes = await fetch(apiBase, {
          method: 'PUT',
          headers,
          body: JSON.stringify({
            message: `mobile-save: update ${relPath}`,
            content: b64,
            branch,
            sha
          })
        });
        if (putRes.ok) return { ok: true, backend: 'github' };
        if (putRes.status === 409 && attempt === 0) continue; // sha 冲突时自动重拉一次再写
        const errText = await putRes.text();
        throw new Error('GitHub 保存失败: ' + putRes.status + ' ' + errText.slice(0, 120));
      }
    }

    // 模式 2：自定义 Cloudflare Worker / REST API
    if (cfg.mode === 'worker' && cfg.workerUrl) {
      const url = cfg.workerUrl.replace(/\/$/, '') + '/shard/' + relPath;
      const headers = { 'Content-Type': 'application/json' };
      if (cfg.workerToken) headers['Authorization'] = 'Bearer ' + cfg.workerToken;
      const res = await fetch(url, { method: 'PUT', headers, body: jsonStr });
      if (!res.ok) throw new Error('Worker 保存失败: HTTP ' + res.status);
      return { ok: true, backend: 'worker' };
    }

    // 模式 3：本地开发服务器 (/api/save-shard)
    try {
      const headers = { 'Content-Type': 'application/json' };
      const tok = getAuthToken();
      if (tok) headers['Authorization'] = 'Bearer ' + tok;
      const res = await fetch('/api/save-shard', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ path: relPath, data })
      });
      if (res.status === 401) {
        notifyAuthRequired();
        throw new Error('需要重新登录');
      }
      if (res.ok) return { ok: true, backend: 'local' };
    } catch (e) {
      if (e && e.message === '需要重新登录') throw e;
    }

    return { ok: false, backend: 'offline' };
  }

  async function saveShard(relPath, data) {
    if (isReadOnlyCloud()) {
      return { ok: false, backend: 'readonly', readOnly: true, error: '云端查阅模式不支持写入' };
    }
    memCache.set(relPath, data);
    await idbPut(IDB_STORE, relPath, { data, ts: Date.now() });
    await idbPut('queue', relPath, { path: relPath, data, ts: Date.now() });

    try {
      const res = await pushShardToRemote(relPath, data);
      if (res.ok) {
        await idbDelQueue(relPath);
        return res;
      }
      return { ok: true, backend: 'idb-queue', offline: true };
    } catch (err) {
      return { ok: false, backend: 'idb-queue', error: err.message };
    }
  }

  async function flushQueue() {
    if (isReadOnlyCloud()) return { total: 0, okCount: 0, failCount: 0, readOnly: true };
    const items = await idbAllQueue();
    let okCount = 0, failCount = 0;
    for (const item of items) {
      try {
        const res = await pushShardToRemote(item.path, item.data);
        if (res.ok) {
          await idbDelQueue(item.path);
          okCount++;
        } else {
          failCount++;
        }
      } catch (e) {
        failCount++;
      }
    }
    return { total: items.length, okCount, failCount };
  }

  global.CloudAdapter = {
    isCloudHost,
    isReadOnlyCloud,
    loadConfig,
    saveConfig,
    getAuthToken,
    setAuthToken,
    clearAuthToken,
    fetchShard,
    saveShard,
    flushQueue,
    getQueueCount: async () => (await idbAllQueue()).length,
    clearMemCache: () => memCache.clear()
  };
})(window);

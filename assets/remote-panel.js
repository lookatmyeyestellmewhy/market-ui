/**
 * 远程登录鉴权与 Mac 分析任务调度面板
 */
(function (global) {
  'use strict';

  let authPromise = null;
  let pollTimer = null;

  function authHeaders(extra) {
    const h = Object.assign({}, extra || {});
    if (global.CloudAdapter && typeof global.CloudAdapter.getAuthToken === 'function') {
      const tok = global.CloudAdapter.getAuthToken();
      if (tok) h['Authorization'] = 'Bearer ' + tok;
    }
    return h;
  }

  async function apiFetch(url, options) {
    const opts = Object.assign({ credentials: 'same-origin' }, options || {});
    opts.headers = authHeaders(opts.headers);
    const res = await fetch(url, opts);
    if (res.status === 401 && url !== '/api/auth/login' && url !== '/api/auth/status') {
      try {
        global.dispatchEvent(new CustomEvent('wb-auth-required'));
      } catch (e) {}
    }
    let json = null;
    try {
      json = await res.json();
    } catch (e) {}
    return { status: res.status, ok: res.ok, data: json };
  }

  function updateAuthButton(isLocal, authenticated) {
    const btn = document.getElementById('btnAuth');
    if (!btn) return;
    btn.style.display = !isLocal && authenticated ? '' : 'none';
  }

  function showAuthModal(msg) {
    const modal = document.getElementById('authModal');
    const errEl = document.getElementById('authError');
    const input = document.getElementById('authPassInput');
    if (!modal) return;
    if (errEl) errEl.textContent = msg || '';
    modal.classList.add('on');
    setTimeout(() => {
      if (input) input.focus();
    }, 60);
  }

  function hideAuthModal() {
    const modal = document.getElementById('authModal');
    const input = document.getElementById('authPassInput');
    const errEl = document.getElementById('authError');
    if (modal) modal.classList.remove('on');
    if (input) input.value = '';
    if (errEl) errEl.textContent = '';
  }

  async function verifyGitHubToken(cfg, tok) {
    try {
      const res = await fetch(`https://api.github.com/repos/${cfg.githubOwner}/${cfg.githubRepo}`, {
        cache: 'no-store',
        headers: {
          'Authorization': 'Bearer ' + tok,
          'Accept': 'application/vnd.github+json'
        }
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  }

  function lockCloudReadOnlyDOM(root) {
    const scope = root || document.querySelector('.wrap') || document.body;
    if (!scope) return;
    scope.querySelectorAll('textarea, input').forEach((el) => {
      if (el.id === 'v2q' || el.closest('#authModal')) return;
      el.readOnly = true;
      el.setAttribute('readonly', 'readonly');
      el.tabIndex = -1;
    });
    scope.querySelectorAll('select').forEach((el) => {
      if (el.closest('#authModal')) return;
      el.disabled = true;
    });
    scope.querySelectorAll('[contenteditable="true"]').forEach((el) => {
      if (el.closest('#authModal')) return;
      el.setAttribute('contenteditable', 'false');
    });
  }

  let cloudRoObserver = null;
  function applyCloudModeUI() {
    document.body.classList.add('cloud-readonly');
    ['btnAiRemote', 'btnSave', 'btnImport'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
    const stxt = document.getElementById('stxt');
    if (stxt) stxt.textContent = '只读查阅';
    const modal = document.getElementById('authModal');
    if (modal) {
      const h3 = modal.querySelector('h3');
      const desc = modal.querySelector('.desc');
      const lab = modal.querySelector('label[for="authPassInput"]');
      const inp = document.getElementById('authPassInput');
      const btn = document.getElementById('btnAuthLogin');
      const cfg = global.CloudAdapter.loadConfig();
      if (h3) h3.textContent = '云端只读查阅 · 解锁';
      if (desc) desc.textContent = `直连你的私有库 ${cfg.githubOwner}/${cfg.githubRepo}（仅限查阅，禁止修改写入，密钥仅存本机）。`;
      if (lab) lab.textContent = 'GitHub 私有访问令牌 (Token)';
      if (inp) inp.placeholder = '粘贴 github_pat_...（仅需填一次，自动记住）';
      if (btn) btn.textContent = '解锁查阅';
    }
    lockCloudReadOnlyDOM();
    if (!cloudRoObserver && typeof MutationObserver !== 'undefined') {
      const target = document.querySelector('.wrap') || document.body;
      cloudRoObserver = new MutationObserver(() => lockCloudReadOnlyDOM(target));
      cloudRoObserver.observe(target, { childList: true, subtree: true });
    }
  }

  async function ensureWorkbenchAuth() {
    if (authPromise) return authPromise;

    const isCloud = !!(global.CloudAdapter && typeof global.CloudAdapter.isCloudHost === 'function' && global.CloudAdapter.isCloudHost());
    if (isCloud) {
      applyCloudModeUI();
      authPromise = (async () => {
        const cfg = global.CloudAdapter.loadConfig();
        if (cfg.githubToken) {
          const ok = await verifyGitHubToken(cfg, cfg.githubToken);
          if (ok) return true;
        }
        showAuthModal(cfg.githubToken ? '令牌已失效或无权限，请重新输入' : '');
        return new Promise((resolve) => {
          const btn = document.getElementById('btnAuthLogin');
          const input = document.getElementById('authPassInput');
          const errEl = document.getElementById('authError');
          if (!btn || !input) { resolve(false); return; }
          let submitting = false;
          async function doGhSubmit() {
            if (submitting) return;
            const tok = input.value.trim();
            if (!tok) {
              if (errEl) errEl.textContent = '请粘贴 GitHub 访问令牌';
              input.focus();
              return;
            }
            submitting = true;
            btn.disabled = true;
            btn.textContent = '验证中…';
            if (errEl) errEl.textContent = '';
            try {
              const cur = global.CloudAdapter.loadConfig();
              const ok = await verifyGitHubToken(cur, tok);
              if (ok) {
                cur.mode = 'github';
                cur.githubToken = tok;
                global.CloudAdapter.saveConfig(cur);
                global.CloudAdapter.clearMemCache();
                hideAuthModal();
                cleanup();
                resolve(true);
              } else {
                if (errEl) errEl.textContent = '令牌无效或未授予 Daily-Market 仓库权限';
                input.select();
              }
            } catch (e) {
              if (errEl) errEl.textContent = '无法连接 GitHub，请确认已开启 VPN';
            } finally {
              submitting = false;
              btn.disabled = false;
              btn.textContent = '验证并进入';
            }
          }
          function onKeyDown(e) { if (e.key === 'Enter') doGhSubmit(); }
          function cleanup() {
            btn.removeEventListener('click', doGhSubmit);
            input.removeEventListener('keydown', onKeyDown);
            authPromise = null;
          }
          btn.addEventListener('click', doGhSubmit);
          input.addEventListener('keydown', onKeyDown);
        });
      })();
      return authPromise;
    }

    authPromise = (async () => {
      try {
        const st = await apiFetch('/api/auth/status');
        if (st.ok && st.data && st.data.authenticated) {
          updateAuthButton(st.data.isLocal, true);
          return true;
        }
      } catch (e) {
        // 如果离线或服务异常，允许由后续逻辑处理
        return false;
      }

      updateAuthButton(false, false);
      showAuthModal('');

      return new Promise((resolve) => {
        const btn = document.getElementById('btnAuthLogin');
        const input = document.getElementById('authPassInput');
        const errEl = document.getElementById('authError');
        if (!btn || !input) {
          resolve(false);
          return;
        }

        let submitting = false;
        async function doSubmit() {
          if (submitting) return;
          const passcode = input.value.trim();
          if (!passcode) {
            if (errEl) errEl.textContent = '请输入访问密码';
            input.focus();
            return;
          }
          submitting = true;
          btn.disabled = true;
          btn.textContent = '验证中…';
          if (errEl) errEl.textContent = '';

          try {
            const res = await apiFetch('/api/auth/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ passcode })
            });
            if (res.ok && res.data && res.data.ok) {
              if (res.data.token && global.CloudAdapter && global.CloudAdapter.setAuthToken) {
                global.CloudAdapter.setAuthToken(res.data.token);
              }
              hideAuthModal();
              updateAuthButton(false, true);
              cleanup();
              resolve(true);
            } else {
              const msg = (res.data && res.data.error) || '密码错误，请重试';
              if (errEl) errEl.textContent = msg;
              input.select();
            }
          } catch (err) {
            if (errEl) errEl.textContent = '无法连接 Mac 服务，请检查网络或 Tailscale';
          } finally {
            submitting = false;
            btn.disabled = false;
            btn.textContent = '解锁工作台';
          }
        }

        function onKey(e) {
          if (e.key === 'Enter') {
            e.preventDefault();
            doSubmit();
          }
        }

        function cleanup() {
          btn.removeEventListener('click', doSubmit);
          input.removeEventListener('keydown', onKey);
        }

        btn.addEventListener('click', doSubmit);
        input.addEventListener('keydown', onKey);
      });
    })();

    try {
      return await authPromise;
    } finally {
      authPromise = null;
    }
  }

  async function loadRemoteSysInfo() {
    const infoEl = document.getElementById('remoteSysInfo');
    if (!infoEl) return;
    infoEl.textContent = '正在读取 Mac 状态…';
    try {
      const [sysRes, listRes] = await Promise.all([
        apiFetch('/api/system/info'),
        apiFetch('/api/tasks')
      ]);
      if (!sysRes.ok || !sysRes.data) {
        infoEl.textContent = '无法读取本机状态（可能未登录或连接中断）';
        return;
      }
      const d = sysRes.data;
      const parts = [];
      parts.push(`最新行情日：<b>${d.latestMarketDate || '-'}</b> · 个股：<b>${d.stockCount || 0}</b> 只`);
      const urls = [];
      if (d.tailscaleIp) urls.push(`Tailscale：<code>http://${d.tailscaleIp}:${d.port}</code>`);
      if (d.lanIp) urls.push(`同 Wi-Fi：<code>http://${d.lanIp}:${d.port}</code>`);
      if (urls.length) parts.push(urls.join(' ｜ '));
      parts.push(`数据源：备用通道 ${d.venvBackupReady ? '已就绪' : '未配置'} · 同花顺 ${d.hithinkReady ? '已安装' : '未找到'}`);
      infoEl.innerHTML = parts.join('<br>');

      if (listRes.ok && listRes.data && Array.isArray(listRes.data.tasks) && listRes.data.tasks.length) {
        renderTaskBox(listRes.data.tasks[0]);
      }
    } catch (e) {
      infoEl.textContent = '读取状态失败：' + e.message;
    }
  }

  function renderTaskBox(task) {
    const stEl = document.getElementById('remoteTaskStatus');
    const logEl = document.getElementById('remoteTaskLog');
    if (!stEl || !logEl || !task) return;

    const statusLabel = {
      running: '运行中…',
      success: '已完成',
      error: '执行失败'
    }[task.status] || task.status;

    const extra = task.durationMs != null ? `（耗时 ${(task.durationMs / 1000).toFixed(1)}s）` : '';
    stEl.textContent = `任务：${task.task} · 状态：${statusLabel}${extra} · ${task.createdAt || ''}`;
    stEl.className = 'remote-task-st ' + (task.status || '');
    logEl.textContent = task.output || '';
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function startPolling(taskId) {
    stopPolling();
    pollTimer = setInterval(async () => {
      try {
        const res = await apiFetch('/api/tasks/' + encodeURIComponent(taskId));
        if (res.ok && res.data && res.data.task) {
          const t = res.data.task;
          renderTaskBox(t);
          if (t.status !== 'running') {
            stopPolling();
            if (typeof global.toast === 'function') {
              global.toast(t.status === 'success' ? 'Mac 任务执行完成' : 'Mac 任务执行失败');
            }
            loadRemoteSysInfo();
          }
        }
      } catch (e) {}
    }, 1000);
  }

  async function triggerTask(taskName, params) {
    const stEl = document.getElementById('remoteTaskStatus');
    const logEl = document.getElementById('remoteTaskLog');
    if (stEl) stEl.textContent = `正在发送任务 ${taskName}…`;
    if (logEl) logEl.textContent = '';

    try {
      const res = await apiFetch('/api/tasks/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: taskName, params: params || {} })
      });
      if (res.ok && res.data && res.data.task) {
        renderTaskBox(res.data.task);
        startPolling(res.data.task.id);
      } else {
        const errMsg = (res.data && res.data.error) || '触发失败';
        if (stEl) stEl.textContent = errMsg;
        if (res.status === 409 && res.data && res.data.taskId) {
          startPolling(res.data.taskId);
        }
      }
    } catch (e) {
      if (stEl) stEl.textContent = '请求失败：' + e.message;
    }
  }

  function bindRemotePanel() {
    const remoteModal = document.getElementById('remoteModal');
    const btnRemote = document.getElementById('btnRemote');
    const btnRemoteClose = document.getElementById('btnRemoteClose');
    const btnAuth = document.getElementById('btnAuth');

    if (btnRemote && remoteModal) {
      btnRemote.addEventListener('click', () => {
        remoteModal.classList.add('on');
        loadRemoteSysInfo();
      });
    }
    if (btnRemoteClose && remoteModal) {
      btnRemoteClose.addEventListener('click', () => {
        stopPolling();
        remoteModal.classList.remove('on');
      });
    }

    document.querySelectorAll('[data-remote-task]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const taskName = btn.getAttribute('data-remote-task');
        if (taskName) triggerTask(taskName, {});
      });
    });

    const btnStock = document.getElementById('btnRemoteStockRun');
    const stockInput = document.getElementById('remoteStockCode');
    if (btnStock && stockInput) {
      btnStock.addEventListener('click', () => {
        const code = stockInput.value.trim();
        if (!/^\d{6}$/.test(code)) {
          const stEl = document.getElementById('remoteTaskStatus');
          if (stEl) stEl.textContent = '请输入 6 位数字股票代码（例如 600519）';
          stockInput.focus();
          return;
        }
        triggerTask('fetch_stock', { code });
      });
    }

    const btnReload = document.getElementById('btnRemoteReload');
    if (btnReload) {
      btnReload.addEventListener('click', () => {
        if (global.CloudAdapter && global.CloudAdapter.clearMemCache) {
          global.CloudAdapter.clearMemCache();
        }
        global.location.reload();
      });
    }

    const btnTopRefresh = document.getElementById('btnRefreshPage');
    if (btnTopRefresh) {
      btnTopRefresh.addEventListener('click', async () => {
        btnTopRefresh.disabled = true;
        btnTopRefresh.textContent = '刷新中';
        try {
          if (global.CloudAdapter && global.CloudAdapter.flushQueue) {
            await global.CloudAdapter.flushQueue();
          }
          if (global.CloudAdapter && global.CloudAdapter.clearMemCache) {
            global.CloudAdapter.clearMemCache();
          }
        } catch (e) {}
        global.location.reload();
      });
    }

    if (btnAuth) {
      btnAuth.addEventListener('click', async () => {
        await apiFetch('/api/auth/logout', { method: 'POST' });
        if (global.CloudAdapter && global.CloudAdapter.clearAuthToken) {
          global.CloudAdapter.clearAuthToken();
        }
        updateAuthButton(false, false);
        ensureWorkbenchAuth();
      });
    }

    global.addEventListener('wb-auth-required', () => {
      if (global.CloudAdapter && global.CloudAdapter.clearAuthToken) {
        global.CloudAdapter.clearAuthToken();
      }
      ensureWorkbenchAuth();
    });

    bindAiPanel();
  }

  // ===== AI 遥控面板（直连本机 Antigravity） =====
  let aiPollTimer = null;
  let activeAiConvId = '';

  function stopAiPolling() {
    if (aiPollTimer) {
      clearInterval(aiPollTimer);
      aiPollTimer = null;
    }
  }

  function renderAiDetail(detail) {
    const stEl = document.getElementById('aiRunStatus');
    const boxEl = document.getElementById('aiReplyBox');
    if (!stEl || !boxEl || !detail) return;

    const running = detail.runState === 'RUN_STATE_RUNNING';
    const stateTxt = running
      ? `执行中 · ${detail.lastStep || 'AI 正在思考…'}`
      : (detail.runState === 'RUN_STATE_IDLE' ? '已完成' : (detail.runState || '已更新'));
    const stepsTxt = detail.stepCount ? `（共 ${detail.stepCount} 步）` : '';

    stEl.textContent = `${detail.title || '手机遥控任务'} · ${stateTxt}${stepsTxt}`;
    stEl.className = 'remote-task-st ' + (running ? 'running' : 'success');

    if (detail.reply) {
      boxEl.textContent = detail.reply;
    } else if (running) {
      boxEl.textContent = (detail.lastStep || '等待 AI 响应中…') + '\n（每 2 秒自动刷新进度）';
    } else {
      boxEl.textContent = detail.summary || '（本次会话暂无文本回复）';
    }
  }

  async function refreshAiStatus() {
    const bridgeEl = document.getElementById('aiBridgeStatus');
    if (!bridgeEl) return;
    bridgeEl.textContent = '正在检测本机 Antigravity 连接…';

    try {
      const stRes = await apiFetch('/api/ai/status');
      if (stRes.ok && stRes.data && stRes.data.bridgeOnline) {
        bridgeEl.textContent = '已连接电脑端 Antigravity（随时可发指令）';
        bridgeEl.className = 'ai-status ok';
      } else {
        const reason = (stRes.data && stRes.data.error) || '请确认电脑端 Antigravity 处于打开状态';
        bridgeEl.textContent = '未连接到 Antigravity（若电脑重启过 Antigravity，对电脑说一声「刷新遥控连接」即可） · ' + reason;
        bridgeEl.className = 'ai-status err';
      }
    } catch (e) {
      bridgeEl.textContent = '连接状态检查失败：' + e.message;
      bridgeEl.className = 'ai-status err';
    }
  }

  function startAiPolling(convId) {
    stopAiPolling();
    activeAiConvId = convId;
    aiPollTimer = setInterval(async () => {
      try {
        const res = await apiFetch('/api/ai/conversation/' + encodeURIComponent(convId));
        if (res.ok && res.data && res.data.ok) {
          renderAiDetail(res.data);
          if (res.data.runState !== 'RUN_STATE_RUNNING') {
            stopAiPolling();
            if (typeof global.toast === 'function') {
              global.toast('AI 已完成回复');
            }
          }
        }
      } catch (e) {}
    }, 2000);
  }

  function bindAiPanel() {
    const aiModal = document.getElementById('aiModal');
    const btnAiRemote = document.getElementById('btnAiRemote');
    const btnAiClose = document.getElementById('btnAiClose');
    const btnAiSend = document.getElementById('btnAiSend');
    const promptInput = document.getElementById('aiPromptInput');
    const modelSelect = document.getElementById('aiModelSelect');

    if (btnAiRemote && aiModal) {
      btnAiRemote.addEventListener('click', () => {
        aiModal.classList.add('on');
        refreshAiStatus();
      });
    }
    if (btnAiClose && aiModal) {
      btnAiClose.addEventListener('click', () => {
        stopAiPolling();
        aiModal.classList.remove('on');
      });
    }

    async function submitAiPrompt() {
      if (!promptInput || !btnAiSend) return;
      const prompt = promptInput.value.trim();
      if (!prompt) {
        const stEl = document.getElementById('aiRunStatus');
        if (stEl) stEl.textContent = '请先输入你想让电脑做的事情';
        promptInput.focus();
        return;
      }
      const model = modelSelect ? modelSelect.value : 'pro';
      btnAiSend.disabled = true;
      btnAiSend.textContent = '正在发送…';
      const stEl = document.getElementById('aiRunStatus');
      const boxEl = document.getElementById('aiReplyBox');
      if (stEl) {
        stEl.textContent = '正在把指令发给家里电脑…';
        stEl.className = 'remote-task-st running';
      }
      if (boxEl) boxEl.textContent = '已发送，正在唤醒 Antigravity…';

      try {
        const res = await apiFetch('/api/ai/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt, model })
        });
        if (res.ok && res.data && res.data.conversation && res.data.conversation.id) {
          const conv = res.data.conversation;
          promptInput.value = '';
          activeAiConvId = conv.id;
          if (stEl) stEl.textContent = `${conv.title} · 执行中…`;
          startAiPolling(conv.id);
        } else {
          const msg = (res.data && res.data.error) || '发送失败';
          if (stEl) {
            stEl.textContent = msg;
            stEl.className = 'remote-task-st error';
          }
        }
      } catch (e) {
        if (stEl) {
          stEl.textContent = '发送失败：' + e.message;
          stEl.className = 'remote-task-st error';
        }
      } finally {
        btnAiSend.disabled = false;
        btnAiSend.textContent = '发送指令给电脑';
      }
    }

    if (btnAiSend) btnAiSend.addEventListener('click', submitAiPrompt);
    if (promptInput) {
      promptInput.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault();
          submitAiPrompt();
        }
      });
    }
  }

  global.__ensureWorkbenchAuth = ensureWorkbenchAuth;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindRemotePanel);
  } else {
    bindRemotePanel();
  }
})(window);

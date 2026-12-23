'use strict';

(function () {
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const VAULT_KEY = 'nirvanaEncryptedVaultV4';

  let currentState = null;
  let activeTab = null;
  let activeSitePaused = false;
  let focusMinutes = 25;
  let focusTickTimer = null;

  let unlockedMaster = '';
  let unlockedItems = [];

  function sendMsg(payload) {
    return new Promise((resolve) => {
      try {
        const res = api.runtime.sendMessage(payload, (data) => resolve(data || {}));
        if (res && typeof res.then === 'function') {
          res.then((data) => resolve(data || {})).catch(() => resolve({}));
        }
      } catch (_) {
        resolve({});
      }
    });
  }

  function storageGet(key) {
    return new Promise((resolve) => {
      try {
        const res = api.storage.local.get([key], (items) => resolve((items && items[key]) || null));
        if (res && typeof res.then === 'function') {
          res.then((items) => resolve((items && items[key]) || null)).catch(() => resolve(null));
        }
      } catch (_) {
        resolve(null);
      }
    });
  }

  function storageSet(obj) {
    return new Promise((resolve) => {
      try {
        const res = api.storage.local.set(obj, () => resolve(true));
        if (res && typeof res.then === 'function') {
          res.then(() => resolve(true)).catch(() => resolve(false));
        }
      } catch (_) {
        resolve(false);
      }
    });
  }

  function clearNode(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function switchPanel(name) {
    const map = [
      { btn: 'navShield', sec: 'secShield', name: 'shield' },
      { btn: 'navVault', sec: 'secVault', name: 'vault' },
      { btn: 'navSettings', sec: 'secSettings', name: 'settings' },
    ];
    for (let i = 0; i < map.length; i++) {
      const m = map[i];
      const b = document.getElementById(m.btn);
      const s = document.getElementById(m.sec);
      if (m.name === name) {
        b.classList.add('btn-active');
        s.classList.remove('hidden');
      } else {
        b.classList.remove('btn-active');
        s.classList.add('hidden');
      }
    }
  }

  function formatRemaining(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const ss = String(totalSec % 60).padStart(2, '0');
    return mm + ':' + ss;
  }

  function renderFocusTimer() {
    const timerEl = document.getElementById('focusTimer');
    const btn = document.getElementById('focusToggleBtn');
    const statsEl = document.getElementById('focusStats');
    if (!currentState) return;
    const f = currentState.focus || {};
    statsEl.textContent = (f.completedSessions || 0) + ' done · ' + (f.totalMinutes || 0) + 'm';

    if (f.active && Number(f.endTime || 0) > Date.now()) {
      timerEl.textContent = formatRemaining(Number(f.endTime) - Date.now());
      btn.textContent = '⏹ Stop Focus';
    } else {
      timerEl.textContent = String(focusMinutes).padStart(2, '0') + ':00';
      btn.textContent = '▶ Start Focus';
    }
  }

  function renderState(res) {
    if (!res || !res.state) return;
    currentState = res.state;
    activeTab = res.activeTab || activeTab;
    if (typeof res.activeSitePaused === 'boolean') activeSitePaused = res.activeSitePaused;

    const st = currentState;
    document.getElementById('statAds').textContent = String((st.stats && st.stats.adsBlocked) || 0);
    document.getElementById('statParams').textContent = String((st.stats && st.stats.paramsStripped) || 0);
    document.getElementById('statPhish').textContent = String((st.stats && st.stats.phishingBlocked) || 0);
    document.getElementById('statSlept').textContent = String((st.stats && st.stats.tabsSlept) || 0);

    document.getElementById('toggleAdblockBtn').textContent = 'Ads: ' + (st.settings.adblockEnabled ? 'ON' : 'OFF');
    document.getElementById('toggleStripBtn').textContent = 'URLs: ' + (st.settings.stripTracking ? 'ON' : 'OFF');
    document.getElementById('togglePhishBtn').textContent = 'Phish: ' + (st.settings.phishingGuard ? 'ON' : 'OFF');
    document.getElementById('pauseSiteBtn').textContent = activeSitePaused ? 'Resume This Site' : 'Pause This Site';

    const wsGrid = document.getElementById('workspaceGrid');
    clearNode(wsGrid);
    const keys = Object.keys(st.workspaces || {});
    for (let i = 0; i < keys.length; i++) {
      const ws = st.workspaces[keys[i]];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn' + (st.activeWorkspace === ws.id ? ' btn-active' : '');
      btn.textContent = ws.emoji + ' ' + ws.name;
      btn.addEventListener('click', async () => {
        const next = await sendMsg({ type: 'switchWorkspace', id: ws.id });
        renderState(next);
      });
      wsGrid.appendChild(btn);
    }

    document.getElementById('cfgApiBase').value = st.settings.apiBase || 'https://nirvana-edge-api.sanoop6027.workers.dev';
    document.getElementById('cfgByokProvider').value = st.settings.byokProvider || '';
    document.getElementById('cfgByokKey').value = st.settings.byokKey || '';

    renderFocusTimer();
  }

  // ---- Web Crypto PBKDF2 + AES-256-GCM Encrypted Vault ----
  function bytesToBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deriveVaultKey(password, saltBytes) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBytes, iterations: 120000, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  async function encryptVaultItems(password, items) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveVaultKey(password, salt);
    const plaintext = new TextEncoder().encode(JSON.stringify(items));
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
    return {
      v: 1,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      data: bytesToBase64(new Uint8Array(cipherBuf)),
    };
  }

  async function decryptVaultEnvelope(password, env) {
    if (!env || !env.salt || !env.iv || !env.data) return [];
    const key = await deriveVaultKey(password, base64ToBytes(env.salt));
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(env.iv) },
      key,
      base64ToBytes(env.data)
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
    return Array.isArray(parsed) ? parsed : [];
  }

  function renderVaultList() {
    const listEl = document.getElementById('vaultList');
    clearNode(listEl);
    if (unlockedItems.length === 0) {
      const m = document.createElement('div');
      m.className = 'muted';
      m.textContent = 'No secrets saved yet.';
      listEl.appendChild(m);
      return;
    }
    for (let i = 0; i < unlockedItems.length; i++) {
      const item = unlockedItems[i];
      const row = document.createElement('div');
      row.className = 'vault-row';
      const label = document.createElement('span');
      label.textContent = item.title;
      const btns = document.createElement('div');
      btns.className = 'row';
      btns.style.gap = '4px';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn';
      copyBtn.style.padding = '3px 6px';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', () => {
        if (navigator.clipboard) navigator.clipboard.writeText(item.value).catch(() => {});
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger';
      delBtn.style.padding = '3px 6px';
      delBtn.textContent = '✕';
      delBtn.addEventListener('click', async () => {
        unlockedItems = unlockedItems.filter((x) => x.id !== item.id);
        const env = await encryptVaultItems(unlockedMaster, unlockedItems);
        await storageSet({ [VAULT_KEY]: env });
        renderVaultList();
      });

      btns.appendChild(copyBtn);
      btns.appendChild(delBtn);
      row.appendChild(label);
      row.appendChild(btns);
      listEl.appendChild(row);
    }
  }

  // ---- Wire Events ----
  document.getElementById('navShield').addEventListener('click', () => switchPanel('shield'));
  document.getElementById('navVault').addEventListener('click', () => switchPanel('vault'));
  document.getElementById('navSettings').addEventListener('click', () => switchPanel('settings'));

  document.getElementById('openSidebarBtn').addEventListener('click', () => {
    sendMsg({ type: 'openSidebar' }).then(() => window.close());
  });

  document.getElementById('toggleAdblockBtn').addEventListener('click', async () => {
    if (!currentState) return;
    renderState(await sendMsg({ type: 'updateSettings', patch: { adblockEnabled: !currentState.settings.adblockEnabled } }));
  });

  document.getElementById('toggleStripBtn').addEventListener('click', async () => {
    if (!currentState) return;
    renderState(await sendMsg({ type: 'updateSettings', patch: { stripTracking: !currentState.settings.stripTracking } }));
  });

  document.getElementById('togglePhishBtn').addEventListener('click', async () => {
    if (!currentState) return;
    renderState(await sendMsg({ type: 'updateSettings', patch: { phishingGuard: !currentState.settings.phishingGuard } }));
  });

  document.getElementById('pauseSiteBtn').addEventListener('click', async () => {
    if (!activeTab || !activeTab.url) return;
    const res = await sendMsg({ type: 'toggleSitePause', url: activeTab.url });
    if (res && res.ok) {
      activeSitePaused = res.paused;
      renderState(res);
    }
  });

  document.getElementById('sleepTabsBtn').addEventListener('click', async () => {
    const res = await sendMsg({ type: 'sleepInactiveTabs', forceAll: true });
    if (res && res.ok && currentState) {
      currentState.stats.tabsSlept = res.totalSlept;
      document.getElementById('statSlept').textContent = String(res.totalSlept);
    }
  });

  document.getElementById('pinTabBtn').addEventListener('click', async () => {
    renderState(await sendMsg({ type: 'pinCurrentTab' }));
  });

  const presetBtns = document.querySelectorAll('.focus-preset');
  for (let i = 0; i < presetBtns.length; i++) {
    presetBtns[i].addEventListener('click', (e) => {
      focusMinutes = Number(e.currentTarget.getAttribute('data-mins')) || 25;
      for (let j = 0; j < presetBtns.length; j++) presetBtns[j].classList.remove('btn-active');
      e.currentTarget.classList.add('btn-active');
      renderFocusTimer();
    });
  }

  document.getElementById('focusToggleBtn').addEventListener('click', async () => {
    if (!currentState) return;
    const isRunning = currentState.focus && currentState.focus.active && Number(currentState.focus.endTime || 0) > Date.now();
    renderState(await sendMsg({ type: 'setFocus', active: !isRunning, minutes: focusMinutes, completed: false }));
  });

  document.getElementById('vaultUnlockBtn').addEventListener('click', async () => {
    const pw = document.getElementById('vaultMasterInput').value;
    const status = document.getElementById('vaultStatus');
    if (!pw || pw.length < 4) {
      status.textContent = 'Enter a master password (min 4 chars).';
      return;
    }
    const existing = await storageGet(VAULT_KEY);
    try {
      unlockedItems = existing ? await decryptVaultEnvelope(pw, existing) : [];
      unlockedMaster = pw;
      status.textContent = 'Vault unlocked (AES-256-GCM active).';
      document.getElementById('vaultUnlockedArea').classList.remove('hidden');
      renderVaultList();
    } catch (_) {
      status.textContent = 'Wrong master password.';
    }
  });

  document.getElementById('vaultLockBtn').addEventListener('click', () => {
    unlockedMaster = '';
    unlockedItems = [];
    document.getElementById('vaultMasterInput').value = '';
    document.getElementById('vaultUnlockedArea').classList.add('hidden');
    document.getElementById('vaultStatus').textContent = 'Vault is locked.';
  });

  document.getElementById('vaultSaveBtn').addEventListener('click', async () => {
    if (!unlockedMaster) return;
    const title = document.getElementById('vaultTitleInput').value.trim();
    const value = document.getElementById('vaultSecretInput').value;
    if (!title || !value) return;
    unlockedItems.unshift({ id: 'v_' + Date.now(), title, value });
    const env = await encryptVaultItems(unlockedMaster, unlockedItems);
    await storageSet({ [VAULT_KEY]: env });
    document.getElementById('vaultTitleInput').value = '';
    document.getElementById('vaultSecretInput').value = '';
    renderVaultList();
  });

  document.getElementById('saveSettingsBtn').addEventListener('click', async () => {
    const patch = {
      apiBase: document.getElementById('cfgApiBase').value,
      byokProvider: document.getElementById('cfgByokProvider').value,
      byokKey: document.getElementById('cfgByokKey').value,
    };
    const res = await sendMsg({ type: 'updateSettings', patch });
    renderState(res);
    document.getElementById('settingsStatus').textContent = res && res.ok ? 'Saved!' : 'Save failed.';
  });

  sendMsg({ type: 'getState' }).then(renderState);
  focusTickTimer = setInterval(renderFocusTimer, 1000);
  window.addEventListener('unload', () => clearInterval(focusTickTimer));
})();

'use strict';

if (typeof globalThis.NirvanaPrivacyCore === 'undefined' && typeof importScripts === 'function') {
  try {
    importScripts('shared/privacy_core.js');
  } catch (e) {
    console.error('[Nirvana] Failed to load privacy_core.js:', e);
  }
}

const api = typeof browser !== 'undefined' ? browser : chrome;
const core = globalThis.NirvanaPrivacyCore;

const DEFAULT_WORKSPACES = {
  study: {
    id: 'study',
    name: 'Study',
    emoji: '📚',
    pinned: [
      { title: 'Google Scholar', url: 'https://scholar.google.com/' },
      { title: 'arXiv', url: 'https://arxiv.org/' },
    ],
  },
  coding: {
    id: 'coding',
    name: 'Coding',
    emoji: '💻',
    pinned: [
      { title: 'GitHub', url: 'https://github.com/' },
      { title: 'MDN Docs', url: 'https://developer.mozilla.org/' },
    ],
  },
  research: {
    id: 'research',
    name: 'Research',
    emoji: '🔬',
    pinned: [
      { title: 'IEEE Xplore', url: 'https://ieeexplore.ieee.org/' },
      { title: 'Papers With Code', url: 'https://paperswithcode.com/' },
    ],
  },
  personal: {
    id: 'personal',
    name: 'Personal',
    emoji: '🏠',
    pinned: [
      { title: 'Gmail', url: 'https://mail.google.com/' },
      { title: 'YouTube', url: 'https://www.youtube.com/' },
    ],
  },
};

const EDGE_API_DEFAULT = 'https://nirvana-edge-api.sanoop6027.workers.dev';

const DEFAULT_STATE = {
  deviceId: '',
  settings: {
    apiBase: EDGE_API_DEFAULT,
    apiToken: '',
    byokProvider: '',
    byokKey: '',
    adblockEnabled: true,
    stripTracking: true,
    phishingGuard: true,
    autoSleepMinutes: 15,
    pausedSites: [],
  },
  stats: {
    adsBlocked: 0,
    paramsStripped: 0,
    phishingBlocked: 0,
    tabsSlept: 0,
  },
  activeWorkspace: 'study',
  workspaces: DEFAULT_WORKSPACES,
  focus: {
    active: false,
    endTime: 0,
    completedSessions: 0,
    totalMinutes: 0,
  },
  clips: [],
};

const tabActivity = new Map();
const allowOnceHosts = new Set();
let stateCache = null;

function storageGet(keys) {
  return new Promise((resolve) => {
    try {
      const result = api.storage.local.get(keys, (items) => resolve(items || {}));
      if (result && typeof result.then === 'function') {
        result.then((items) => resolve(items || {})).catch(() => resolve({}));
      }
    } catch (_) {
      resolve({});
    }
  });
}

function storageSet(payload) {
  return new Promise((resolve) => {
    try {
      const result = api.storage.local.set(payload, () => resolve(true));
      if (result && typeof result.then === 'function') {
        result.then(() => resolve(true)).catch(() => resolve(false));
      }
    } catch (_) {
      resolve(false);
    }
  });
}

function cloneDefaultState() {
  return JSON.parse(JSON.stringify(DEFAULT_STATE));
}

async function getState() {
  if (stateCache) return stateCache;
  const saved = await storageGet(['nirvanaState']);
  const base = cloneDefaultState();
  const raw = saved && saved.nirvanaState;
  if (raw && typeof raw === 'object') {
    base.deviceId = typeof raw.deviceId === 'string' ? raw.deviceId : '';
    base.settings = Object.assign({}, base.settings, raw.settings || {});
    if (!base.settings.apiBase || base.settings.apiBase === 'http://127.0.0.1:8888') {
      base.settings.apiBase = EDGE_API_DEFAULT;
    }
    if (!Array.isArray(base.settings.pausedSites)) base.settings.pausedSites = [];
    base.stats = Object.assign({}, base.stats, raw.stats || {});
    base.activeWorkspace = raw.activeWorkspace && base.workspaces[raw.activeWorkspace] ? raw.activeWorkspace : 'study';
    if (raw.workspaces && typeof raw.workspaces === 'object') {
      base.workspaces = Object.assign({}, base.workspaces, raw.workspaces);
    }
    base.focus = Object.assign({}, base.focus, raw.focus || {});
    base.clips = Array.isArray(raw.clips) ? raw.clips : [];
  }
  if (!base.deviceId) {
    base.deviceId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : 'nrv_' + Date.now() + '_' + Math.floor(Math.random() * 1e9);
  }
  stateCache = base;
  return stateCache;
}

async function persistState() {
  if (!stateCache) return;
  await storageSet({ nirvanaState: stateCache });
}

function isSitePaused(url, settings) {
  if (!core || !settings || !Array.isArray(settings.pausedSites)) return false;
  const host = core.normalizeHost(url);
  if (!host) return false;
  const reg = core.getRegistrableDomain(host);
  return settings.pausedSites.some((p) => p === host || p === reg);
}

async function syncDnrRuleset(enabled) {
  if (!api.declarativeNetRequest || typeof api.declarativeNetRequest.updateEnabledRulesets !== 'function') {
    return;
  }
  try {
    await api.declarativeNetRequest.updateEnabledRulesets(
      enabled
        ? { enableRulesetIds: ['adblock_rules'], disableRulesetIds: [] }
        : { enableRulesetIds: [], disableRulesetIds: ['adblock_rules'] }
    );
  } catch (e) {
    console.warn('[Nirvana] DNR ruleset sync skipped:', e && e.message ? e.message : e);
  }
}

function buildBlockedUrl(type, reason, targetUrl) {
  const params = new URLSearchParams({
    type: String(type || 'phishing'),
    reason: String(reason || 'Blocked by Nirvana Shield'),
    url: String(targetUrl || ''),
  });
  return api.runtime.getURL('blocked.html?' + params.toString());
}

function maybeCheckMainFrameNavigation(url, tabId, state) {
  if (!core || !url || (!url.startsWith('http://') && !url.startsWith('https://'))) return null;
  const host = core.normalizeHost(url);
  if (!host) return null;

  // Never intercept Google or protected OAuth flows
  if (core.isProtectedAuthUrl(url)) return null;

  // Phishing guard runs unless temporarily allowed once by user
  if (state.settings.phishingGuard && !allowOnceHosts.has(host)) {
    const phish = core.checkPhishingUrl(url);
    if (phish.isPhishing) {
      state.stats.phishingBlocked += 1;
      persistState();
      return buildBlockedUrl('phishing', phish.reason, url);
    }
  }

  // Deep Focus 2.0 distraction block
  if (state.focus && state.focus.active) {
    if (Date.now() >= Number(state.focus.endTime || 0)) {
      state.focus.active = false;
      persistState();
    } else if (!allowOnceHosts.has(host) && core.isFocusDistraction(url)) {
      return buildBlockedUrl('focus', 'Deep Focus session is active — stay locked in!', url);
    }
  }

  // Strip tracking query params on clean navigations
  if (state.settings.stripTracking && !isSitePaused(url, state.settings)) {
    const stripped = core.stripTrackingParams(url);
    if (stripped.changed && stripped.cleanedUrl !== url) {
      state.stats.paramsStripped += stripped.removedCount;
      persistState();
      return stripped.cleanedUrl;
    }
  }

  if (typeof tabId === 'number' && tabId >= 0) {
    tabActivity.set(tabId, Date.now());
  }
  return null;
}

function setupGeckoWebRequestBlocking() {
  const isGeckoBlocking =
    typeof browser !== 'undefined' &&
    api.webRequest &&
    api.webRequest.onBeforeRequest &&
    !api.declarativeNetRequest;

  if (!isGeckoBlocking) return false;

  api.webRequest.onBeforeRequest.addListener(
    (details) => {
      if (!stateCache || !core) return {};
      const url = details.url || '';
      if (!url.startsWith('http://') && !url.startsWith('https://')) return {};

      if (details.type === 'main_frame') {
        const redirectTarget = maybeCheckMainFrameNavigation(url, details.tabId, stateCache);
        if (redirectTarget) {
          return { redirectUrl: redirectTarget };
        }
        return {};
      }

      if (!stateCache.settings.adblockEnabled) return {};
      const initiator = details.originUrl || details.documentUrl || '';
      if (initiator && isSitePaused(initiator, stateCache.settings)) return {};

      if (core.shouldBlockAdOrTracker(url, initiator)) {
        stateCache.stats.adsBlocked += 1;
        persistState();
        return { cancel: true };
      }
      return {};
    },
    { urls: ['<all_urls>'] },
    ['blocking']
  );

  return true;
}

function setupTabGuards() {
  if (!api.tabs || !api.tabs.onUpdated) return;

  api.tabs.onActivated.addListener((info) => {
    if (info && typeof info.tabId === 'number') {
      tabActivity.set(info.tabId, Date.now());
    }
  });

  api.tabs.onRemoved.addListener((tabId) => {
    tabActivity.delete(tabId);
  });

  api.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    const navUrl = changeInfo && changeInfo.url ? changeInfo.url : '';
    if (!navUrl) return;
    tabActivity.set(tabId, Date.now());

    // Always redirect Firefox Home / default blank home to Nirvana Dashboard
    if (navUrl === 'about:home') {
      try {
        await api.tabs.update(tabId, { url: api.runtime.getURL('newtab.html') });
      } catch (_) {}
      return;
    }

    // Only redirect in onUpdated when Gecko blocking listener is not already doing it
    if (typeof browser !== 'undefined' && !api.declarativeNetRequest) return;

    const state = await getState();
    const redirectTarget = maybeCheckMainFrameNavigation(navUrl, tabId, state);
    if (redirectTarget && redirectTarget !== (tab && tab.url)) {
      try {
        await api.tabs.update(tabId, { url: redirectTarget });
      } catch (_) {}
    }
  });
}

async function queryTabs(queryInfo) {
  return new Promise((resolve) => {
    try {
      const res = api.tabs.query(queryInfo, (tabs) => resolve(Array.isArray(tabs) ? tabs : []));
      if (res && typeof res.then === 'function') {
        res.then((tabs) => resolve(Array.isArray(tabs) ? tabs : [])).catch(() => resolve([]));
      }
    } catch (_) {
      resolve([]);
    }
  });
}

async function discardTab(tabId) {
  if (!api.tabs || typeof api.tabs.discard !== 'function') return false;
  return new Promise((resolve) => {
    try {
      const res = api.tabs.discard(tabId, () => {
        const hasErr = Boolean(api.runtime && api.runtime.lastError);
        resolve(!hasErr);
      });
      if (res && typeof res.then === 'function') {
        res.then(() => resolve(true)).catch(() => resolve(false));
      }
    } catch (_) {
      resolve(false);
    }
  });
}

async function sleepInactiveTabs(forceAll) {
  const state = await getState();
  const minIdleMs = Math.max(1, Number(state.settings.autoSleepMinutes || 15)) * 60 * 1000;
  const now = Date.now();
  const tabs = await queryTabs({});
  let slept = 0;

  for (let i = 0; i < tabs.length; i++) {
    const t = tabs[i];
    if (!t || t.active || t.pinned || t.audible || t.discarded) continue;
    const url = String(t.url || '');
    if (!url.startsWith('http://') && !url.startsWith('https://')) continue;
    const last = tabActivity.get(t.id) || t.lastAccessed || 0;
    if (forceAll || (last > 0 && now - last >= minIdleMs)) {
      const ok = await discardTab(t.id);
      if (ok) slept += 1;
    }
  }

  if (slept > 0) {
    state.stats.tabsSlept += slept;
    await persistState();
  }
  return { slept, totalSlept: state.stats.tabsSlept };
}

async function getActiveTabInfo() {
  const tabs = await queryTabs({ active: true, currentWindow: true });
  return tabs && tabs.length > 0 ? tabs[0] : null;
}

async function extractActivePageText() {
  const tab = await getActiveTabInfo();
  if (!tab || !tab.id) {
    return { ok: false, error: 'No active tab found.' };
  }
  const url = String(tab.url || '');
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return { ok: false, error: 'Open a web page (http/https) first.' };
  }
  try {
    const execResult = await api.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const selected = window.getSelection ? String(window.getSelection()).trim() : '';
        const bodyText = document.body && document.body.innerText ? document.body.innerText : '';
        return {
          title: document.title || '',
          url: window.location.href || '',
          selection: selected.slice(0, 4000),
          text: bodyText.slice(0, 12000),
        };
      },
    });
    const payload = execResult && execResult[0] && execResult[0].result ? execResult[0].result : null;
    if (!payload) return { ok: false, error: 'Could not read page text.' };
    return { ok: true, ...payload };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
}

async function openSidebarPanel() {
  try {
    if (api.sidebarAction && typeof api.sidebarAction.open === 'function') {
      await api.sidebarAction.open();
      return { ok: true };
    }
    if (api.sidePanel && typeof api.sidePanel.open === 'function') {
      const tab = await getActiveTabInfo();
      if (tab && typeof tab.windowId === 'number') {
        await api.sidePanel.open({ windowId: tab.windowId });
        return { ok: true };
      }
    }
  } catch (_) {}
  await api.tabs.create({ url: api.runtime.getURL('sidebar.html') });
  return { ok: true, fallbackTab: true };
}

function formatClipsMarkdown(clips) {
  const lines = ['# Nirvana Web Clips Vault', ''];
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    lines.push('## ' + (c.title || 'Untitled Clip'));
    if (c.url) lines.push('- **Source:** ' + c.url);
    if (c.createdAt) lines.push('- **Saved:** ' + c.createdAt);
    if (c.quote) lines.push('> ' + String(c.quote).replace(/\n/g, '\n> '));
    if (c.note) lines.push('\n' + c.note);
    lines.push('');
  }
  return lines.join('\n');
}

async function handleMessage(msg) {
  const state = await getState();
  const type = msg && msg.type ? String(msg.type) : '';

  if (type === 'getState') {
    if (state.focus.active && Date.now() >= Number(state.focus.endTime || 0)) {
      state.focus.active = false;
      await persistState();
    }
    const activeTab = await getActiveTabInfo();
    return {
      ok: true,
      state,
      activeTab: activeTab ? { id: activeTab.id, title: activeTab.title || '', url: activeTab.url || '' } : null,
      activeSitePaused: activeTab ? isSitePaused(activeTab.url || '', state.settings) : false,
    };
  }

  if (type === 'updateSettings') {
    const patch = (msg && msg.patch) || {};
    const prevAdblock = state.settings.adblockEnabled;
    if (typeof patch.apiBase === 'string') {
      state.settings.apiBase = patch.apiBase.trim().replace(/\/+$/, '') || EDGE_API_DEFAULT;
    }
    if (typeof patch.apiToken === 'string') state.settings.apiToken = patch.apiToken.trim();
    if (typeof patch.byokProvider === 'string') state.settings.byokProvider = patch.byokProvider.trim();
    if (typeof patch.byokKey === 'string') state.settings.byokKey = patch.byokKey.trim();
    if (typeof patch.adblockEnabled === 'boolean') state.settings.adblockEnabled = patch.adblockEnabled;
    if (typeof patch.stripTracking === 'boolean') state.settings.stripTracking = patch.stripTracking;
    if (typeof patch.phishingGuard === 'boolean') state.settings.phishingGuard = patch.phishingGuard;
    if (typeof patch.autoSleepMinutes === 'number' && patch.autoSleepMinutes >= 1) {
      state.settings.autoSleepMinutes = Math.min(180, Math.round(patch.autoSleepMinutes));
    }
    await persistState();
    if (prevAdblock !== state.settings.adblockEnabled) {
      await syncDnrRuleset(state.settings.adblockEnabled);
    }
    return { ok: true, state };
  }

  if (type === 'toggleSitePause') {
    const host = core.normalizeHost(msg && msg.url ? msg.url : '');
    if (!host) return { ok: false, error: 'Invalid site URL' };
    const idx = state.settings.pausedSites.indexOf(host);
    let paused;
    if (idx >= 0) {
      state.settings.pausedSites.splice(idx, 1);
      paused = false;
    } else {
      state.settings.pausedSites.push(host);
      paused = true;
    }
    await persistState();
    return { ok: true, paused, host, state };
  }

  if (type === 'allowHostOnce') {
    const host = core.normalizeHost(msg && msg.url ? msg.url : '');
    if (host) allowOnceHosts.add(host);
    return { ok: true, host };
  }

  if (type === 'sleepInactiveTabs') {
    return Object.assign({ ok: true }, await sleepInactiveTabs(Boolean(msg && msg.forceAll)));
  }

  if (type === 'switchWorkspace') {
    const id = String((msg && msg.id) || 'study');
    if (!state.workspaces[id]) return { ok: false, error: 'Unknown workspace' };
    state.activeWorkspace = id;
    await persistState();
    return { ok: true, state };
  }

  if (type === 'pinCurrentTab') {
    const tab = await getActiveTabInfo();
    if (!tab || !tab.url || !tab.url.startsWith('http')) {
      return { ok: false, error: 'Open a valid http/https page first.' };
    }
    const ws = state.workspaces[state.activeWorkspace];
    const exists = ws.pinned.some((p) => p.url === tab.url);
    if (!exists) {
      ws.pinned.unshift({
        title: String(tab.title || tab.url).slice(0, 64),
        url: tab.url,
      });
      await persistState();
    }
    return { ok: true, state };
  }

  if (type === 'unpinTab') {
    const url = String((msg && msg.url) || '');
    const ws = state.workspaces[state.activeWorkspace];
    ws.pinned = ws.pinned.filter((p) => p.url !== url);
    await persistState();
    return { ok: true, state };
  }

  if (type === 'setFocus') {
    const active = Boolean(msg && msg.active);
    const minutes = Math.max(1, Math.min(180, Number((msg && msg.minutes) || 25)));
    if (active) {
      state.focus.active = true;
      state.focus.endTime = Date.now() + minutes * 60 * 1000;
    } else {
      if (msg && msg.completed) {
        state.focus.completedSessions += 1;
        state.focus.totalMinutes += minutes;
      }
      state.focus.active = false;
      state.focus.endTime = 0;
    }
    await persistState();
    return { ok: true, state };
  }

  if (type === 'saveClip') {
    const input = (msg && msg.clip) || {};
    const title = String(input.title || 'Untitled Clip').trim().slice(0, 120);
    const url = String(input.url || '').trim().slice(0, 1000);
    const quote = String(input.quote || '').trim().slice(0, 4000);
    const note = String(input.note || '').trim().slice(0, 2000);
    const record = {
      id: 'clip_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
      title,
      url,
      quote,
      note,
      createdAt: new Date().toISOString(),
    };
    state.clips.unshift(record);
    await persistState();
    return { ok: true, clip: record, clips: state.clips };
  }

  if (type === 'deleteClip') {
    const id = String((msg && msg.id) || '');
    state.clips = state.clips.filter((c) => c.id !== id);
    await persistState();
    return { ok: true, clips: state.clips };
  }

  if (type === 'exportClipsMd') {
    return { ok: true, markdown: formatClipsMarkdown(state.clips) };
  }

  if (type === 'getActivePageText') {
    return extractActivePageText();
  }

  if (type === 'openSidebar') {
    return openSidebarPanel();
  }

  if (type === 'openUrl') {
    const target = String((msg && msg.url) || '');
    if (target.startsWith('http://') || target.startsWith('https://')) {
      await api.tabs.create({ url: target });
      return { ok: true };
    }
    return { ok: false, error: 'Blocked unsafe URL scheme' };
  }

  return { ok: false, error: 'Unknown message type: ' + type };
}

api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handleMessage(msg)
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
  return true;
});

if (api.alarms && api.alarms.onAlarm) {
  api.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === 'nirvana-tab-sleeper') {
      sleepInactiveTabs(false).catch(() => {});
    }
  });
}

async function redirectDefaultHomeTabs() {
  const nirvanaNewTab = api.runtime.getURL('newtab.html');
  const tabs = await queryTabs({});
  for (let i = 0; i < tabs.length; i++) {
    const t = tabs[i];
    const u = String((t && t.url) || '');
    if (t && typeof t.id === 'number' && (u === 'about:home' || u === 'about:newtab' || u === 'about:blank')) {
      try {
        await api.tabs.update(t.id, { url: nirvanaNewTab });
      } catch (_) {}
    }
  }
}

async function init() {
  const state = await getState();
  await syncDnrRuleset(state.settings.adblockEnabled);
  setupGeckoWebRequestBlocking();
  setupTabGuards();
  await redirectDefaultHomeTabs();
  if (api.alarms && typeof api.alarms.create === 'function') {
    api.alarms.create('nirvana-tab-sleeper', { periodInMinutes: 5 });
  }
}

init().catch((err) => console.error('[Nirvana init error]:', err));

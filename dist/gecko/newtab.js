'use strict';

(function () {
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const core = globalThis.NirvanaPrivacyCore;

  const SPEED_DIALS = [
    { name: 'Google', icon: 'G', url: 'https://www.google.com/' },
    { name: 'Gmail', icon: '✉️', url: 'https://mail.google.com/' },
    { name: 'YouTube', icon: '▶', url: 'https://www.youtube.com/' },
    { name: 'GitHub', icon: 'GH', url: 'https://github.com/' },
    { name: 'Gemini', icon: '✦', url: 'https://gemini.google.com/' },
    { name: 'Scholar', icon: '🎓', url: 'https://scholar.google.com/' },
  ];

  let apiBase = 'http://127.0.0.1:8888';
  let apiToken = '';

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

  function clearNode(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
  }

  function renderSpeedDials() {
    const grid = document.getElementById('dialGrid');
    clearNode(grid);
    for (let i = 0; i < SPEED_DIALS.length; i++) {
      const item = SPEED_DIALS[i];
      const a = document.createElement('a');
      a.className = 'dial-tile';
      a.href = item.url;
      const icon = document.createElement('span');
      icon.className = 'dial-icon';
      icon.textContent = item.icon;
      const label = document.createElement('span');
      label.textContent = item.name;
      a.appendChild(icon);
      a.appendChild(label);
      grid.appendChild(a);
    }
  }

  function renderState(data) {
    if (!data || !data.state) return;
    const st = data.state;
    apiBase = (st.settings && st.settings.apiBase) || 'http://127.0.0.1:8888';
    apiToken = (st.settings && st.settings.apiToken) || '';

    const shieldPill = document.getElementById('shieldPill');
    const ads = (st.stats && st.stats.adsBlocked) || 0;
    const params = (st.stats && st.stats.paramsStripped) || 0;
    shieldPill.textContent = '🛡️ ' + ads + ' blocked · ' + params + ' cleaned';

    const ws = st.workspaces && st.workspaces[st.activeWorkspace];
    const wsPill = document.getElementById('workspacePill');
    if (ws) {
      wsPill.textContent = ws.emoji + ' ' + ws.name;
      const pinnedWrap = document.getElementById('pinnedWrap');
      const pinnedRow = document.getElementById('pinnedRow');
      const pinnedTitle = document.getElementById('pinnedTitle');
      clearNode(pinnedRow);
      if (Array.isArray(ws.pinned) && ws.pinned.length > 0) {
        pinnedWrap.classList.remove('hidden');
        pinnedTitle.textContent = ws.emoji + ' ' + ws.name + ' · Pinned Tabs';
        for (let i = 0; i < ws.pinned.length; i++) {
          const p = ws.pinned[i];
          const link = document.createElement('a');
          link.className = 'btn';
          link.href = p.url;
          link.textContent = p.title || p.url;
          pinnedRow.appendChild(link);
        }
      } else {
        pinnedWrap.classList.add('hidden');
      }
    }
  }

  function isDirectUrl(input) {
    const s = String(input || '').trim();
    if (/^https?:\/\//i.test(s)) return s;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(s) && !s.includes(' ')) {
      return 'https://' + s;
    }
    return '';
  }

  function renderRichResults(query, payload) {
    const area = document.getElementById('resultsArea');
    clearNode(area);

    if (payload.instant_widget && payload.instant_widget.value) {
      const card = document.createElement('div');
      card.className = 'card card-accent';
      const label = document.createElement('div');
      label.className = 'muted';
      label.textContent = 'Instant Result';
      const val = document.createElement('div');
      val.style.cssText = 'font-size:20px; font-weight:800; color:#50e3c2; margin-top:2px;';
      val.textContent = String(payload.instant_widget.value);
      card.appendChild(label);
      card.appendChild(val);
      area.appendChild(card);
    }

    if (payload.ai_summary || (payload.knowledge_panel && payload.knowledge_panel.extract)) {
      const card = document.createElement('div');
      card.className = 'card card-accent';
      const heading = document.createElement('div');
      heading.style.cssText = 'font-size:12px; font-weight:700; color:#50e3c2; margin-bottom:6px;';
      heading.textContent = payload.ai_summary ? '✨ Nirvana Grounded Overview' : '📘 Knowledge Panel';
      card.appendChild(heading);

      const text = payload.ai_summary || payload.knowledge_panel.extract;
      const blocks = core ? core.parseSafeMarkdownBlocks(text) : [{ type: 'paragraph', segments: [{ text, bold: false }] }];
      for (let i = 0; i < blocks.length; i++) {
        const b = blocks[i];
        const p = document.createElement('p');
        p.className = 'md-para';
        for (let j = 0; j < b.segments.length; j++) {
          const seg = b.segments[j];
          if (seg.bold) {
            const strong = document.createElement('strong');
            strong.textContent = seg.text;
            p.appendChild(strong);
          } else {
            p.appendChild(document.createTextNode(seg.text));
          }
        }
        card.appendChild(p);
      }
      area.appendChild(card);
    }

    const list = Array.isArray(payload.results) ? payload.results : [];
    for (let i = 0; i < list.length && i < 8; i++) {
      const r = list[i];
      const href = String(r.url || r.href || '');
      if (!href.startsWith('http://') && !href.startsWith('https://')) continue;
      const card = document.createElement('div');
      card.className = 'card';
      const a = document.createElement('a');
      a.className = 'res-link';
      a.href = href;
      a.textContent = String(r.title || href);
      const u = document.createElement('div');
      u.className = 'res-url';
      u.textContent = href;
      const sn = document.createElement('div');
      sn.className = 'muted';
      sn.textContent = String(r.snippet || r.body || '');
      card.appendChild(a);
      card.appendChild(u);
      card.appendChild(sn);
      area.appendChild(card);
    }

    const fallbackRow = document.createElement('div');
    fallbackRow.className = 'row';
    const gBtn = document.createElement('a');
    gBtn.className = 'btn';
    gBtn.href = 'https://www.google.com/search?q=' + encodeURIComponent(query);
    gBtn.textContent = 'Open "' + query + '" on Google →';
    fallbackRow.appendChild(gBtn);
    area.appendChild(fallbackRow);
  }

  async function runSearch(rawQuery) {
    const query = String(rawQuery || '').trim();
    if (!query) return;

    const direct = isDirectUrl(query);
    if (direct) {
      window.location.href = direct;
      return;
    }

    const area = document.getElementById('resultsArea');
    clearNode(area);
    const loading = document.createElement('div');
    loading.className = 'card muted';
    loading.textContent = 'Searching Nirvana Rich Search...';
    area.appendChild(loading);

    try {
      const headers = {};
      if (apiToken) headers['X-Nirvana-Token'] = apiToken;
      const res = await fetch(apiBase + '/api/search?q=' + encodeURIComponent(query), { headers });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const payload = await res.json();
      renderRichResults(query, payload || {});
    } catch (_) {
      window.location.href = 'https://www.google.com/search?q=' + encodeURIComponent(query);
    }
  }

  function startStarfield() {
    const canvas = document.getElementById('starCanvas');
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    let stars = [];
    let timerId = null;

    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      stars = [];
      for (let i = 0; i < 42; i++) {
        stars.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          r: Math.random() * 1.4 + 0.4,
          vy: Math.random() * 0.25 + 0.08,
        });
      }
    }

    function tick() {
      if (document.hidden) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'rgba(80, 227, 194, 0.35)';
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        s.y += s.vy;
        if (s.y > canvas.height) {
          s.y = 0;
          s.x = Math.random() * canvas.width;
        }
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    resize();
    window.addEventListener('resize', resize);
    timerId = setInterval(tick, 60);
    window.addEventListener('beforeunload', () => clearInterval(timerId));
  }

  renderSpeedDials();
  startStarfield();
  sendMsg({ type: 'getState' }).then(renderState);

  document.getElementById('searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch(document.getElementById('searchInput').value);
  });

  document.getElementById('openSidebarBtn').addEventListener('click', () => {
    sendMsg({ type: 'openSidebar' });
  });
})();

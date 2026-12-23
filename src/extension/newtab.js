'use strict';

(function () {
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const core = globalThis.NirvanaPrivacyCore;

  const SPEED_DIALS = [
    { name: 'Google', icon: 'G', url: 'https://www.google.com/' },
    { name: 'Gmail', icon: '✉', url: 'https://mail.google.com/' },
    { name: 'YouTube', icon: '▶', url: 'https://www.youtube.com/' },
    { name: 'GitHub', icon: '</>', url: 'https://github.com/' },
    { name: 'Gemini', icon: '✦', url: 'https://gemini.google.com/' },
    { name: 'Scholar', icon: '🎓', url: 'https://scholar.google.com/' },
  ];

  let apiBase = 'https://nirvana-edge-api.sanoop6027.workers.dev';
  let apiToken = '';
  let deviceId = '';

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
    apiBase = (st.settings && st.settings.apiBase) || 'https://nirvana-edge-api.sanoop6027.workers.dev';
    apiToken = (st.settings && st.settings.apiToken) || '';
    deviceId = st.deviceId || '';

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
      if (deviceId) headers['X-Nirvana-Device'] = deviceId;
      const res = await fetch(apiBase + '/api/search?q=' + encodeURIComponent(query), { headers });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const payload = await res.json();
      renderRichResults(query, payload || {});
    } catch (_) {
      window.location.href = 'https://www.google.com/search?q=' + encodeURIComponent(query);
    }
  }

  function startWireframeOrb() {
    const canvas = document.getElementById('orbCanvas');
    if (!canvas || !canvas.getContext) return;
    const ctx = canvas.getContext('2d');
    let stars = [];
    let angle = 0;
    let timerId = null;

    const orbNodes = [];
    const rings = 7;
    const segs = 12;
    for (let r = 1; r < rings; r++) {
      const lat = (r / rings) * Math.PI - Math.PI / 2;
      for (let s = 0; s < segs; s++) {
        const lon = (s / segs) * Math.PI * 2;
        orbNodes.push({
          x: Math.cos(lat) * Math.cos(lon),
          y: Math.sin(lat),
          z: Math.cos(lat) * Math.sin(lon),
        });
      }
    }

    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      stars = [];
      for (let i = 0; i < 48; i++) {
        stars.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          r: Math.random() * 1.4 + 0.4,
          vy: Math.random() * 0.22 + 0.05,
        });
      }
    }

    function tick() {
      if (document.hidden) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Ambient drifting stars
      ctx.fillStyle = 'rgba(80, 227, 194, 0.28)';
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

      // Lightweight 2D projected rotating wireframe orb behind NIRVANA title
      angle += 0.012;
      const cx = canvas.width / 2;
      const cy = Math.min(canvas.height * 0.43, 310);
      const radius = Math.min(canvas.width, canvas.height) * 0.22;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const tilt = 0.35;
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);

      const projected = [];
      for (let i = 0; i < orbNodes.length; i++) {
        const n = orbNodes[i];
        const rx = n.x * cosA - n.z * sinA;
        const rz0 = n.x * sinA + n.z * cosA;
        const ry = n.y * cosT - rz0 * sinT;
        const rz = n.y * sinT + rz0 * cosT;
        const depth = 1 / (2.4 - rz * 0.65);
        projected.push({
          px: cx + rx * radius * depth * 2.1,
          py: cy + ry * radius * depth * 2.1,
          rz,
        });
      }

      ctx.strokeStyle = 'rgba(80, 227, 194, 0.12)';
      ctx.lineWidth = 1;
      for (let i = 0; i < projected.length; i++) {
        const a = projected[i];
        const nextInRing = (i + 1) % segs === 0 ? i - segs + 1 : i + 1;
        if (nextInRing < projected.length) {
          const b = projected[nextInRing];
          ctx.beginPath();
          ctx.moveTo(a.px, a.py);
          ctx.lineTo(b.px, b.py);
          ctx.stroke();
        }
        if (i + segs < projected.length) {
          const c = projected[i + segs];
          ctx.beginPath();
          ctx.moveTo(a.px, a.py);
          ctx.lineTo(c.px, c.py);
          ctx.stroke();
        }
      }

      for (let i = 0; i < projected.length; i++) {
        const p = projected[i];
        ctx.fillStyle = p.rz > 0 ? 'rgba(80, 227, 194, 0.45)' : 'rgba(168, 85, 247, 0.22)';
        ctx.beginPath();
        ctx.arc(p.px, p.py, p.rz > 0 ? 2.1 : 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    resize();
    window.addEventListener('resize', resize);
    timerId = setInterval(tick, 50);
    window.addEventListener('beforeunload', () => clearInterval(timerId));
  }

  renderSpeedDials();
  startWireframeOrb();
  sendMsg({ type: 'getState' }).then(renderState);

  document.getElementById('searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch(document.getElementById('searchInput').value);
  });

  document.getElementById('openSidebarBtn').addEventListener('click', () => {
    sendMsg({ type: 'openSidebar' });
  });
})();

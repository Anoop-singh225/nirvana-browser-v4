'use strict';

(function () {
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const core = globalThis.NirvanaPrivacyCore;

  let settings = { apiBase: 'https://nirvana-edge-api.sanoop6027.workers.dev', apiToken: '', byokProvider: '', byokKey: '' };
  let deviceId = '';
  let allClips = [];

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

  function appendSegments(parent, segments) {
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg.bold) {
        const strong = document.createElement('strong');
        strong.style.color = '#f8fafc';
        strong.textContent = seg.text;
        parent.appendChild(strong);
      } else {
        parent.appendChild(document.createTextNode(seg.text));
      }
    }
  }

  function renderSafeMarkdown(container, mdText) {
    clearNode(container);
    const blocks = core
      ? core.parseSafeMarkdownBlocks(mdText)
      : [{ type: 'paragraph', segments: [{ text: String(mdText || ''), bold: false }] }];

    let activeUl = null;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.type === 'bullet') {
        if (!activeUl) {
          activeUl = document.createElement('ul');
          activeUl.className = 'md-list';
          container.appendChild(activeUl);
        }
        const li = document.createElement('li');
        appendSegments(li, b.segments);
        activeUl.appendChild(li);
      } else {
        activeUl = null;
        const p = document.createElement('p');
        p.className = 'md-para';
        appendSegments(p, b.segments);
        container.appendChild(p);
      }
    }
  }

  async function callByokLlm(systemPrompt, userPrompt) {
    const provider = String(settings.byokProvider || '').toLowerCase();
    const key = String(settings.byokKey || '').trim();
    if (!provider || !key) return null;

    if (provider === 'groq') {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + key,
        },
        body: JSON.stringify({
          model: 'llama-3.3-70b-versatile',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          max_tokens: 550,
          temperature: 0.3,
        }),
      });
      if (!res.ok) throw new Error('Groq HTTP ' + res.status);
      const data = await res.json();
      return data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : '';
    }

    if (provider === 'gemini') {
      const endpoint =
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=' +
        encodeURIComponent(key);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ parts: [{ text: userPrompt }] }],
        }),
      });
      if (!res.ok) throw new Error('Gemini HTTP ' + res.status);
      const data = await res.json();
      const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
      return parts && parts[0] ? parts[0].text : '';
    }

    return null;
  }

  async function streamFromBackend(payload, outEl) {
    const headers = { 'Content-Type': 'application/json' };
    if (settings.apiToken) headers['X-Nirvana-Token'] = settings.apiToken;
    if (deviceId) headers['X-Nirvana-Device'] = deviceId;
    const res = await fetch(settings.apiBase + '/api/aji/text_stream', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const remaining = res.headers.get('X-Nirvana-Quota-Remaining');
    const limit = res.headers.get('X-Nirvana-Quota-Limit');
    if (remaining !== null && limit !== null) {
      const badge = document.getElementById('backendBadge');
      if (badge) badge.textContent = 'AI Left: ' + remaining + '/' + limit;
    }
    if (res.status === 429) {
      let msg = 'Daily free AI limit reached. Add a free Groq/Gemini BYOK key in Popup Settings.';
      try {
        const errJson = await res.json();
        if (errJson && errJson.error) msg = errJson.error;
      } catch (_) {}
      renderSafeMarkdown(outEl, '- **Quota Reached:** ' + msg);
      return msg;
    }
    if (!res.ok || !res.body) throw new Error('Backend HTTP ' + res.status);

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let fullText = '';
    let done = false;

    while (!done) {
      const chunkRes = await reader.read();
      done = chunkRes.done;
      if (chunkRes.value) {
        buffer += decoder.decode(chunkRes.value, { stream: !done });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (!line.startsWith('data: ')) continue;
          const dataStr = line.slice(6).trim();
          if (!dataStr || dataStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(dataStr);
            if (parsed.chunk) {
              fullText += parsed.chunk;
              renderSafeMarkdown(outEl, fullText);
            }
          } catch (_) {}
        }
      }
    }
    return fullText;
  }

  function setActiveTab(name) {
    const tabs = [
      { id: 'tabTldr', pane: 'paneTldr', name: 'tldr' },
      { id: 'tabAji', pane: 'paneAji', name: 'aji' },
      { id: 'tabClips', pane: 'paneClips', name: 'clips' },
    ];
    for (let i = 0; i < tabs.length; i++) {
      const t = tabs[i];
      const btn = document.getElementById(t.id);
      const pane = document.getElementById(t.pane);
      if (t.name === name) {
        btn.classList.add('btn-active');
        pane.classList.remove('hidden');
      } else {
        btn.classList.remove('btn-active');
        pane.classList.add('hidden');
      }
    }
  }

  function renderClips(filterText) {
    const container = document.getElementById('clipsList');
    clearNode(container);
    const q = String(filterText || '').trim().toLowerCase();
    const list = q
      ? allClips.filter((c) => (c.title + ' ' + c.quote + ' ' + c.note + ' ' + c.url).toLowerCase().includes(q))
      : allClips;

    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'muted';
      empty.style.marginTop = '8px';
      empty.textContent = 'No clips saved yet.';
      container.appendChild(empty);
      return;
    }

    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const card = document.createElement('div');
      card.className = 'clip-card';
      const title = document.createElement('div');
      title.style.cssText = 'font-weight:700; font-size:12.5px; color:#50e3c2;';
      title.textContent = c.title || 'Untitled';
      card.appendChild(title);

      if (c.quote) {
        const quote = document.createElement('div');
        quote.className = 'muted';
        quote.style.marginTop = '4px';
        quote.textContent = '"' + c.quote.slice(0, 180) + (c.quote.length > 180 ? '...' : '') + '"';
        card.appendChild(quote);
      }
      if (c.note) {
        const note = document.createElement('div');
        note.style.cssText = 'font-size:12px; color:#e2e8f0; margin-top:4px;';
        note.textContent = c.note;
        card.appendChild(note);
      }
      const actions = document.createElement('div');
      actions.className = 'row between';
      actions.style.marginTop = '6px';
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn';
      openBtn.textContent = 'Open';
      openBtn.addEventListener('click', () => sendMsg({ type: 'openUrl', url: c.url }));
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-danger';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async () => {
        const r = await sendMsg({ type: 'deleteClip', id: c.id });
        if (r && Array.isArray(r.clips)) {
          allClips = r.clips;
          renderClips(document.getElementById('clipFilterInput').value);
        }
      });
      actions.appendChild(openBtn);
      actions.appendChild(delBtn);
      card.appendChild(actions);
      container.appendChild(card);
    }
  }

  async function refreshState() {
    const res = await sendMsg({ type: 'getState' });
    if (res && res.state) {
      settings = Object.assign({}, settings, res.state.settings || {});
      deviceId = res.state.deviceId || '';
      allClips = Array.isArray(res.state.clips) ? res.state.clips : [];
      const badge = document.getElementById('backendBadge');
      badge.textContent = settings.byokKey ? 'BYOK: ' + settings.byokProvider.toUpperCase() : 'Edge Ready';
      renderClips(document.getElementById('clipFilterInput').value);
    }
  }

  document.getElementById('tabTldr').addEventListener('click', () => setActiveTab('tldr'));
  document.getElementById('tabAji').addEventListener('click', () => setActiveTab('aji'));
  document.getElementById('tabClips').addEventListener('click', () => setActiveTab('clips'));

  async function runStudyMode(mode) {
    const out = document.getElementById('tldrOutput');
    renderSafeMarkdown(out, mode === 'quiz' ? 'Generating 3 active-recall flashcards...' : 'Reading active page...');
    const page = await sendMsg({ type: 'getActivePageText' });
    if (!page.ok) {
      renderSafeMarkdown(out, page.error || 'Could not read active tab.');
      return;
    }

    const sysPrompt = mode === 'quiz'
      ? 'You are Nirvana Study Coach. Create exactly 3 active-recall Q&A flashcards formatted as "- **Q1:** <question> **A:** <short answer>". Never refuse markdown.'
      : 'You are Nirvana Magic TL;DR. Summarize the webpage in exactly 3 concise Markdown bullet points starting with "- " and **bold** key terms. Never refuse markdown.';
    const userPrompt = 'URL: ' + page.url + '\n\nContent:\n' + String(page.text || '').slice(0, 10000);

    try {
      const byokResult = await callByokLlm(sysPrompt, userPrompt);
      if (byokResult) {
        renderSafeMarkdown(out, byokResult);
        return;
      }
      await streamFromBackend(
        {
          mode,
          prompt: mode === 'quiz'
            ? 'Generate 3 active-recall flashcards from this page.'
            : 'Summarize this page in 3 concise Markdown bullet points.',
          context_text: String(page.text || '').slice(0, 12000),
          context_url: page.url,
        },
        out
      );
    } catch (_) {
      renderSafeMarkdown(
        out,
        '- **Backend unreachable:** Check `' +
          settings.apiBase +
          '` OR set your free Gemini/Groq key in the Popup **Backend** tab.'
      );
    }
  }

  document.getElementById('runTldrBtn').addEventListener('click', () => runStudyMode('tldr'));
  document.getElementById('runQuizBtn').addEventListener('click', () => runStudyMode('quiz'));

  document.getElementById('runAjiBtn').addEventListener('click', async () => {
    const q = document.getElementById('ajiPrompt').value.trim();
    const out = document.getElementById('ajiOutput');
    if (!q) return;
    renderSafeMarkdown(out, 'Thinking...');
    const page = await sendMsg({ type: 'getActivePageText' });
    const ctxText = page && page.ok ? String(page.text || '').slice(0, 9000) : '';
    const ctxUrl = page && page.ok ? String(page.url || '') : '';

    try {
      const byokResult = await callByokLlm(
        'You are Aji 3 inside Nirvana Browser. Give concise, helpful answers grounded in the active webpage.',
        'URL: ' + ctxUrl + '\nPage Context:\n' + ctxText + '\n\nUser Question: ' + q
      );
      if (byokResult) {
        renderSafeMarkdown(out, byokResult);
        return;
      }
      await streamFromBackend({ mode: 'chat', prompt: q, context_text: ctxText, context_url: ctxUrl }, out);
    } catch (_) {
      renderSafeMarkdown(out, 'Could not connect to AI backend. Add a BYOK key in Popup Settings or start local backend.');
    }
  });

  document.getElementById('clipCaptureBtn').addEventListener('click', async () => {
    const page = await sendMsg({ type: 'getActivePageText' });
    if (!page.ok) return;
    const note = document.getElementById('clipNoteInput').value.trim();
    const res = await sendMsg({
      type: 'saveClip',
      clip: {
        title: page.title || page.url,
        url: page.url,
        quote: page.selection || String(page.text || '').slice(0, 240),
        note,
      },
    });
    if (res && Array.isArray(res.clips)) {
      allClips = res.clips;
      document.getElementById('clipNoteInput').value = '';
      renderClips(document.getElementById('clipFilterInput').value);
    }
  });

  document.getElementById('clipFilterInput').addEventListener('input', (e) => {
    renderClips(e.target.value);
  });

  document.getElementById('clipExportBtn').addEventListener('click', async () => {
    const res = await sendMsg({ type: 'exportClipsMd' });
    if (!res || !res.markdown) return;
    const blob = new Blob([res.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nirvana_clips.md';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });

  refreshState();
})();

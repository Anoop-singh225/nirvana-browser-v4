'use strict';

(function () {
  const api = typeof browser !== 'undefined' ? browser : chrome;
  const params = new URLSearchParams(window.location.search);
  const blockType = params.get('type') || 'phishing';
  const reason = params.get('reason') || 'This site triggered Nirvana protection.';
  const targetUrl = params.get('url') || '';

  const panel = document.getElementById('blockPanel');
  const badge = document.getElementById('blockBadge');
  const title = document.getElementById('blockTitle');
  const reasonEl = document.getElementById('blockReason');
  const urlEl = document.getElementById('blockUrl');

  if (blockType === 'focus') {
    panel.classList.add('focus-mode');
    badge.classList.add('focus-mode');
    badge.textContent = 'DEEP FOCUS 2.0 ACTIVE';
    title.textContent = 'Distraction Paused';
  }

  reasonEl.textContent = reason;
  urlEl.textContent = targetUrl || 'Unknown URL';

  document.getElementById('goBackBtn').addEventListener('click', () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.href = api.runtime.getURL('newtab.html');
    }
  });

  document.getElementById('proceedBtn').addEventListener('click', () => {
    if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) return;
    api.runtime.sendMessage({ type: 'allowHostOnce', url: targetUrl }, () => {
      window.location.href = targetUrl;
    });
  });
})();

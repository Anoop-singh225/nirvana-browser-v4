// Nirvana Browser v4.0.2 — Scalable Cloudflare Workers Edge Backend
// Features: Global KV Search & TL;DR Cache, Fair Per-Device Daily Limits,
// Safe Math/Unit Instant Widget, Federated Free Search + Optional Serper/Tavily,
// Multi-LLM Failover Waterfall (Groq -> Gemini -> OpenRouter) with SSE Streaming.

const SEARCH_CACHE_TTL_SEC = 21600; // 6 hours
const TLDR_CACHE_TTL_SEC = 86400; // 24 hours
const QUOTA_TTL_SEC = 90000; // 25 hours
const MAX_CONTEXT_CHARS = 12000;
const MAX_PROMPT_CHARS = 2000;
const MAX_QUERY_CHARS = 240;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Nirvana-Device, X-Nirvana-Token',
  'Access-Control-Expose-Headers': 'X-Nirvana-Quota-Remaining, X-Nirvana-Quota-Limit, X-Nirvana-Cache',
};

function jsonResponse(body, status = 200, extraHeaders = {}) {
  const headers = Object.assign(
    { 'Content-Type': 'application/json; charset=utf-8' },
    CORS_HEADERS,
    extraHeaders
  );
  return new Response(JSON.stringify(body), { status, headers });
}

function logJson(level, payload) {
  const line = JSON.stringify(Object.assign({ ts: new Date().toISOString() }, payload));
  if (level === 'error') console.error(line);
  else console.log(line);
}

// ---------------------------------------------------------------------------
// Safe Recursive-Descent Arithmetic Evaluator (Zero eval / Zero Function)
// ---------------------------------------------------------------------------
function evalSafeArithmetic(expr) {
  const src = String(expr || '').replace(/\s+/g, '');
  if (!src || src.length > 80) return null;
  if (!/^[0-9+\-*/().%^]+$/.test(src)) return null;
  // Require at least one operator so plain numbers don't trigger calc card
  if (!/[+\-*/%^]/.test(src)) return null;

  let pos = 0;

  function peek() {
    return pos < src.length ? src[pos] : '';
  }

  function parseNumber() {
    const start = pos;
    let seenDot = false;
    while (pos < src.length) {
      const ch = src[pos];
      if (ch >= '0' && ch <= '9') {
        pos += 1;
      } else if (ch === '.' && !seenDot) {
        seenDot = true;
        pos += 1;
      } else {
        break;
      }
    }
    if (pos === start) throw new Error('Expected number');
    const val = Number(src.slice(start, pos));
    if (!Number.isFinite(val)) throw new Error('Invalid number');
    return val;
  }

  function parsePrimary() {
    if (peek() === '(') {
      pos += 1;
      const val = parseExpression();
      if (peek() !== ')') throw new Error('Missing )');
      pos += 1;
      return val;
    }
    return parseNumber();
  }

  function parseUnary() {
    if (peek() === '+') {
      pos += 1;
      return parseUnary();
    }
    if (peek() === '-') {
      pos += 1;
      return -parseUnary();
    }
    return parsePrimary();
  }

  function parsePower() {
    let left = parseUnary();
    if (peek() === '^') {
      pos += 1;
      const right = parsePower();
      left = Math.pow(left, right);
    }
    return left;
  }

  function parseTerm() {
    let left = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = src[pos];
      pos += 1;
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left /= right;
      } else {
        if (right === 0) throw new Error('Modulo by zero');
        left %= right;
      }
    }
    return left;
  }

  function parseExpression() {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = src[pos];
      pos += 1;
      const right = parseTerm();
      if (op === '+') left += right;
      else left -= right;
    }
    return left;
  }

  try {
    const result = parseExpression();
    if (pos !== src.length || !Number.isFinite(result)) return null;
    const rounded = Math.abs(result - Math.round(result)) < 1e-10
      ? String(Math.round(result))
      : String(Number(result.toPrecision(10)));
    return rounded;
  } catch (_) {
    return null;
  }
}

const UNIT_CONVERSIONS = {
  'km:mi': (v) => (v * 0.621371).toFixed(4).replace(/\.?0+$/, '') + ' mi',
  'km:miles': (v) => (v * 0.621371).toFixed(4).replace(/\.?0+$/, '') + ' miles',
  'mi:km': (v) => (v * 1.60934).toFixed(4).replace(/\.?0+$/, '') + ' km',
  'miles:km': (v) => (v * 1.60934).toFixed(4).replace(/\.?0+$/, '') + ' km',
  'kg:lb': (v) => (v * 2.20462).toFixed(4).replace(/\.?0+$/, '') + ' lb',
  'kg:lbs': (v) => (v * 2.20462).toFixed(4).replace(/\.?0+$/, '') + ' lbs',
  'lb:kg': (v) => (v * 0.453592).toFixed(4).replace(/\.?0+$/, '') + ' kg',
  'lbs:kg': (v) => (v * 0.453592).toFixed(4).replace(/\.?0+$/, '') + ' kg',
  'c:f': (v) => ((v * 9) / 5 + 32).toFixed(2).replace(/\.?0+$/, '') + ' °F',
  'f:c': (v) => (((v - 32) * 5) / 9).toFixed(2).replace(/\.?0+$/, '') + ' °C',
  'gb:mb': (v) => (v * 1024).toFixed(2).replace(/\.?0+$/, '') + ' MB',
  'mb:gb': (v) => (v / 1024).toFixed(4).replace(/\.?0+$/, '') + ' GB',
  'tb:gb': (v) => (v * 1024).toFixed(2).replace(/\.?0+$/, '') + ' GB',
  'm:ft': (v) => (v * 3.28084).toFixed(4).replace(/\.?0+$/, '') + ' ft',
  'ft:m': (v) => (v * 0.3048).toFixed(4).replace(/\.?0+$/, '') + ' m',
  'cm:in': (v) => (v * 0.393701).toFixed(4).replace(/\.?0+$/, '') + ' in',
  'in:cm': (v) => (v * 2.54).toFixed(4).replace(/\.?0+$/, '') + ' cm',
};

export function computeInstantWidget(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (!q || q.length > 100) return null;

  const convMatch = q.match(/^(-?\d+(?:\.\d+)?)\s*(km|mi|miles|kg|lb|lbs|c|f|gb|mb|tb|m|ft|cm|in)\s+(?:to|in)\s+(km|mi|miles|kg|lb|lbs|c|f|gb|mb|tb|m|ft|cm|in)$/i);
  if (convMatch) {
    const num = Number(convMatch[1]);
    const from = convMatch[2].toLowerCase();
    const to = convMatch[3].toLowerCase();
    const fn = UNIT_CONVERSIONS[from + ':' + to];
    if (fn && Number.isFinite(num)) {
      return {
        type: 'conversion',
        label: q,
        value: fn(num),
      };
    }
  }

  const calc = evalSafeArithmetic(q);
  if (calc !== null) {
    return {
      type: 'calculator',
      label: q + ' =',
      value: calc,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Crypto & Fair Per-Device Daily Rate Limiting
// ---------------------------------------------------------------------------
async function sha256Hex(input) {
  const data = new TextEncoder().encode(String(input || ''));
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function getClientKey(request) {
  const rawDevice = (request.headers.get('X-Nirvana-Device') || '').trim();
  const cleanDevice = rawDevice.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (cleanDevice.length >= 8) return 'dev:' + cleanDevice;
  const ip = (request.headers.get('CF-Connecting-IP') || 'anon').trim();
  return 'ip:' + ip;
}

function getLimitValue(env, key, fallback) {
  const n = Number(env && env[key]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

async function checkAndIncrementQuota(env, ctx, kind, clientKey) {
  const limit = kind === 'ai'
    ? getLimitValue(env, 'DAILY_AI_LIMIT', 25)
    : getLimitValue(env, 'DAILY_SEARCH_LIMIT', 80);

  if (!env || !env.NIRVANA_KV) {
    return { allowed: true, remaining: limit, limit };
  }

  const day = new Date().toISOString().slice(0, 10);
  const clientHash = (await sha256Hex(clientKey)).slice(0, 24);
  const kvKey = 'rl:' + kind + ':' + day + ':' + clientHash;

  const raw = await env.NIRVANA_KV.get(kvKey);
  const count = raw ? parseInt(raw, 10) || 0 : 0;

  if (count >= limit) {
    return { allowed: false, remaining: 0, limit };
  }

  const next = count + 1;
  const writePromise = env.NIRVANA_KV.put(kvKey, String(next), { expirationTtl: QUOTA_TTL_SEC });
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(writePromise);
  } else {
    await writePromise;
  }

  return { allowed: true, remaining: Math.max(0, limit - next), limit };
}

// ---------------------------------------------------------------------------
// Federated Rich Search Providers
// ---------------------------------------------------------------------------
async function fetchJsonBounded(url, options = {}, timeoutMs = 4500) {
  const opts = Object.assign({}, options);
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    opts.signal = AbortSignal.timeout(timeoutMs);
  }
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

async function fetchWikipediaSummary(q) {
  const slug = encodeURIComponent(q.replace(/\s+/g, '_'));
  const data = await fetchJsonBounded(
    'https://en.wikipedia.org/api/rest_v1/page/summary/' + slug,
    { headers: { 'User-Agent': 'NirvanaBrowserEdge/4.0.2 (https://github.com/Anoop-singh225/nirvana-browser-v4)' } }
  );
  if (!data || data.type === 'disambiguation' || !data.extract) return null;
  return {
    title: data.title || q,
    description: data.description || '',
    extract: String(data.extract).slice(0, 700),
    url: (data.content_urls && data.content_urls.desktop && data.content_urls.desktop.page) || '',
  };
}

async function fetchWikipediaOpenSearch(q) {
  const url =
    'https://en.wikipedia.org/w/api.php?action=opensearch&limit=5&namespace=0&format=json&search=' +
    encodeURIComponent(q);
  const data = await fetchJsonBounded(url, {
    headers: { 'User-Agent': 'NirvanaBrowserEdge/4.0.2' },
  });
  if (!Array.isArray(data) || data.length < 4) return [];
  const titles = data[1] || [];
  const descs = data[2] || [];
  const urls = data[3] || [];
  const out = [];
  for (let i = 0; i < titles.length; i++) {
    if (urls[i]) {
      out.push({
        title: String(titles[i]),
        url: String(urls[i]),
        snippet: String(descs[i] || 'Wikipedia reference article'),
        source: 'wikipedia',
      });
    }
  }
  return out;
}

async function fetchDuckDuckGoInstant(q) {
  const url =
    'https://api.duckduckgo.com/?q=' +
    encodeURIComponent(q) +
    '&format=json&no_redirect=1&no_html=1';
  const data = await fetchJsonBounded(url);
  const out = [];
  if (data && data.AbstractURL && data.AbstractText) {
    out.push({
      title: String(data.Heading || q),
      url: String(data.AbstractURL),
      snippet: String(data.AbstractText).slice(0, 320),
      source: 'ddg',
    });
  }
  const topics = (data && Array.isArray(data.RelatedTopics)) ? data.RelatedTopics : [];
  for (let i = 0; i < topics.length && out.length < 5; i++) {
    const t = topics[i];
    if (t && t.FirstURL && t.Text) {
      out.push({
        title: String(t.Text).split(' - ')[0].slice(0, 80),
        url: String(t.FirstURL),
        snippet: String(t.Text).slice(0, 260),
        source: 'ddg',
      });
    }
  }
  return out;
}

async function fetchGitHubTopRepo(q) {
  const url =
    'https://api.github.com/search/repositories?per_page=1&sort=stars&q=' +
    encodeURIComponent(q);
  const data = await fetchJsonBounded(url, {
    headers: {
      'User-Agent': 'NirvanaBrowserEdge/4.0.2',
      Accept: 'application/vnd.github+json',
    },
  });
  const repo = data && Array.isArray(data.items) && data.items[0];
  if (!repo || !repo.html_url) return null;
  return {
    title: repo.full_name + ' (GitHub · ★ ' + repo.stargazers_count + ')',
    url: repo.html_url,
    snippet: String(repo.description || 'Open-source repository on GitHub').slice(0, 260),
    source: 'github',
  };
}

async function fetchSerperSearch(q, apiKey) {
  const data = await fetchJsonBounded('https://google.serper.dev/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': apiKey,
    },
    body: JSON.stringify({ q, num: 8 }),
  });
  const organic = (data && Array.isArray(data.organic)) ? data.organic : [];
  return organic
    .filter((r) => r && r.link)
    .map((r) => ({
      title: String(r.title || r.link),
      url: String(r.link),
      snippet: String(r.snippet || ''),
      source: 'serper',
    }));
}

async function fetchTavilySearch(q, apiKey) {
  const data = await fetchJsonBounded('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: apiKey, query: q, max_results: 6 }),
  });
  const items = (data && Array.isArray(data.results)) ? data.results : [];
  return items
    .filter((r) => r && r.url)
    .map((r) => ({
      title: String(r.title || r.url),
      url: String(r.url),
      snippet: String(r.content || '').slice(0, 300),
      source: 'tavily',
    }));
}

async function handleSearch(request, env, ctx, url) {
  const q = (url.searchParams.get('q') || '').trim().slice(0, MAX_QUERY_CHARS);
  if (!q) {
    return jsonResponse({ error: 'Missing query parameter ?q=' }, 400);
  }

  const instantWidget = computeInstantWidget(q);
  if (instantWidget) {
    return jsonResponse(
      { query: q, instant_widget: instantWidget, knowledge_panel: null, results: [] },
      200,
      { 'X-Nirvana-Cache': 'INSTANT' }
    );
  }

  const quota = await checkAndIncrementQuota(env, ctx, 'search', getClientKey(request));
  const quotaHeaders = {
    'X-Nirvana-Quota-Remaining': String(quota.remaining),
    'X-Nirvana-Quota-Limit': String(quota.limit),
  };
  if (!quota.allowed) {
    return jsonResponse(
      {
        error: 'Daily free search quota reached (' + quota.limit + '/day). Add your own key or try again tomorrow.',
      },
      429,
      quotaHeaders
    );
  }

  const cacheKey = 'search:' + (await sha256Hex(q.toLowerCase())).slice(0, 32);
  if (env && env.NIRVANA_KV) {
    const cached = await env.NIRVANA_KV.get(cacheKey, 'json');
    if (cached && typeof cached === 'object') {
      return jsonResponse(
        cached,
        200,
        Object.assign({ 'X-Nirvana-Cache': 'HIT' }, quotaHeaders)
      );
    }
  }

  const tasks = [
    fetchWikipediaSummary(q).catch(() => null),
    fetchWikipediaOpenSearch(q).catch(() => []),
    fetchDuckDuckGoInstant(q).catch(() => []),
    fetchGitHubTopRepo(q).catch(() => null),
  ];

  const hasSerper = Boolean(env && env.SERPER_API_KEY);
  const hasTavily = Boolean(env && env.TAVILY_API_KEY);
  if (hasSerper) tasks.push(fetchSerperSearch(q, env.SERPER_API_KEY).catch(() => []));
  if (hasTavily) tasks.push(fetchTavilySearch(q, env.TAVILY_API_KEY).catch(() => []));

  const settled = await Promise.all(tasks);
  const wikiPanel = settled[0];
  const wikiList = settled[1] || [];
  const ddgList = settled[2] || [];
  const ghRepo = settled[3];
  const serperList = hasSerper ? (settled[4] || []) : [];
  const tavilyList = hasTavily ? (settled[hasSerper ? 5 : 4] || []) : [];

  const seen = new Set();
  const merged = [];
  const pushUnique = (item) => {
    if (!item || !item.url) return;
    const key = item.url.replace(/\/+$/, '').toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(item);
  };

  for (const r of serperList) pushUnique(r);
  for (const r of tavilyList) pushUnique(r);
  if (ghRepo) pushUnique(ghRepo);
  for (const r of ddgList) pushUnique(r);
  for (const r of wikiList) pushUnique(r);

  const payload = {
    query: q,
    instant_widget: null,
    knowledge_panel: wikiPanel,
    results: merged.slice(0, 10),
  };

  if (env && env.NIRVANA_KV && (wikiPanel || merged.length > 0)) {
    const putPromise = env.NIRVANA_KV.put(cacheKey, JSON.stringify(payload), {
      expirationTtl: SEARCH_CACHE_TTL_SEC,
    });
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(putPromise);
    } else {
      await putPromise;
    }
  }

  return jsonResponse(
    payload,
    200,
    Object.assign({ 'X-Nirvana-Cache': 'MISS' }, quotaHeaders)
  );
}

// ---------------------------------------------------------------------------
// Multi-LLM Failover Waterfall (SSE Streaming)
// ---------------------------------------------------------------------------
function buildAiPrompts(mode, userPrompt, contextUrl, contextText) {
  const cleanUrl = String(contextUrl || '').trim();
  const cleanText = String(contextText || '').trim().slice(0, MAX_CONTEXT_CHARS);
  const cleanPrompt = String(userPrompt || '').trim().slice(0, MAX_PROMPT_CHARS);

  if (mode === 'tldr') {
    return {
      system:
        'You are Nirvana Magic TL;DR, a precise webpage and research paper summarizer. ' +
        'Output ONLY exactly 3 concise, high-signal Markdown bullet points starting with "- " ' +
        'and **bold** key terms grounded strictly in the page content. Never refuse markdown.',
      user:
        'Page URL: ' + cleanUrl + '\n\nPage Content:\n' + cleanText +
        '\n\nSummarize this page in exactly 3 Markdown bullet points.',
    };
  }

  if (mode === 'quiz') {
    return {
      system:
        'You are Nirvana Study Coach. Create exactly 3 active-recall flashcard Q&A items ' +
        'strictly grounded in the provided page content. Format each line as: ' +
        '"- **Q1:** <question> **A:** <short crisp answer>". Never refuse markdown.',
      user:
        'Page URL: ' + cleanUrl + '\n\nPage Content:\n' + cleanText +
        '\n\nGenerate 3 crisp active-recall quiz flashcards from this page.',
    };
  }

  return {
    system:
      'You are Aji 3 inside Nirvana Browser — a sharp, helpful AI companion. ' +
      'Give concise, accurate answers grounded in the active webpage context when provided. ' +
      'Keep replies crisp and easy to read.',
    user:
      (cleanUrl ? 'Page URL: ' + cleanUrl + '\n' : '') +
      (cleanText ? 'Page Context:\n' + cleanText + '\n\n' : '') +
      'User Question: ' + cleanPrompt,
  };
}

async function emitSseEvent(writer, encoder, obj) {
  await writer.write(encoder.encode('data: ' + JSON.stringify(obj) + '\n\n'));
}

async function streamFromOpenAiCompatible(endpoint, apiKey, model, systemPrompt, userPrompt, writer, encoder) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + apiKey,
    },
    body: JSON.stringify({
      model,
      stream: true,
      max_tokens: 600,
      temperature: 0.3,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  while (true) {
    const step = await reader.read();
    if (step.done) break;
    buffer += decoder.decode(step.value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line.startsWith('data:')) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === '[DONE]') continue;
      try {
        const parsed = JSON.parse(dataStr);
        const delta =
          parsed.choices &&
          parsed.choices[0] &&
          parsed.choices[0].delta &&
          parsed.choices[0].delta.content;
        if (delta) {
          fullText += delta;
          await emitSseEvent(writer, encoder, { chunk: delta });
        }
      } catch (_) {}
    }
  }
  return fullText;
}

async function callGemini(apiKey, systemPrompt, userPrompt, writer, encoder) {
  const endpoint =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' +
    encodeURIComponent(apiKey);
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ parts: [{ text: userPrompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 600 },
    }),
  });
  if (!res.ok) throw new Error('Gemini HTTP ' + res.status);
  const data = await res.json();
  const parts =
    data.candidates &&
    data.candidates[0] &&
    data.candidates[0].content &&
    data.candidates[0].content.parts;
  const text = parts && parts[0] && parts[0].text ? String(parts[0].text) : '';
  if (!text) throw new Error('Empty Gemini response');
  await emitSseEvent(writer, encoder, { chunk: text });
  return text;
}

function makeSseHeaders(extraHeaders = {}) {
  return Object.assign(
    {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
    CORS_HEADERS,
    extraHeaders
  );
}

async function handleAiStream(request, env, ctx) {
  let body;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }

  const mode = String((body && body.mode) || 'chat').trim().toLowerCase();
  const safeMode = mode === 'tldr' || mode === 'quiz' ? mode : 'chat';
  const contextUrl = String((body && body.context_url) || '').trim();
  const contextText = String((body && body.context_text) || '').trim().slice(0, MAX_CONTEXT_CHARS);
  const prompt = String((body && body.prompt) || '').trim().slice(0, MAX_PROMPT_CHARS);

  // Global URL-level TL;DR cache — 1 LLM call serves every user visiting the same URL
  const tldrCacheKey =
    safeMode === 'tldr' && /^https?:\/\//i.test(contextUrl)
      ? 'tldr:' + (await sha256Hex(contextUrl)).slice(0, 32)
      : '';

  if (tldrCacheKey && env && env.NIRVANA_KV) {
    const cachedTldr = await env.NIRVANA_KV.get(tldrCacheKey);
    if (cachedTldr) {
      const encoder = new TextEncoder();
      const { readable, writable } = new TransformStream();
      const writer = writable.getWriter();
      const p = (async () => {
        try {
          await emitSseEvent(writer, encoder, { chunk: cachedTldr });
          await emitSseEvent(writer, encoder, { chunk: '', done: true });
        } finally {
          await writer.close();
        }
      })();
      if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(p);
      return new Response(readable, {
        status: 200,
        headers: makeSseHeaders({ 'X-Nirvana-Cache': 'HIT' }),
      });
    }
  }

  const quota = await checkAndIncrementQuota(env, ctx, 'ai', getClientKey(request));
  const quotaHeaders = {
    'X-Nirvana-Quota-Remaining': String(quota.remaining),
    'X-Nirvana-Quota-Limit': String(quota.limit),
  };
  if (!quota.allowed) {
    return jsonResponse(
      {
        error: 'Daily free AI limit reached (' + quota.limit + '/day). Add a free Groq/Gemini BYOK key in Popup Settings for unlimited use.',
      },
      429,
      quotaHeaders
    );
  }

  const prompts = buildAiPrompts(safeMode, prompt, contextUrl, contextText);
  const hasAnyProvider = Boolean(
    env && (env.GROQ_API_KEY || env.GEMINI_API_KEY || env.OPENROUTER_API_KEY)
  );

  const encoder = new TextEncoder();
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();

  const streamTask = (async () => {
    let fullText = '';
    try {
      if (!hasAnyProvider) {
        await emitSseEvent(writer, encoder, {
          chunk:
            '- **Cloud AI Ready:** Edge Worker is live, but no provider key secret (`GROQ_API_KEY` or `GEMINI_API_KEY`) is attached yet.\n' +
            '- **Instant Option:** Add your free Groq/Gemini key in **Popup -> Backend**, or sync secrets to Cloudflare Workers.',
        });
        await emitSseEvent(writer, encoder, { chunk: '', done: true });
        return;
      }

      if (env.GROQ_API_KEY && !fullText) {
        const groqModels = ['openai/gpt-oss-20b', 'openai/gpt-oss-120b'];
        for (let i = 0; i < groqModels.length && !fullText; i++) {
          try {
            fullText = await streamFromOpenAiCompatible(
              'https://api.groq.com/openai/v1/chat/completions',
              env.GROQ_API_KEY,
              groqModels[i],
              prompts.system,
              prompts.user,
              writer,
              encoder
            );
          } catch (err) {
            logJson('error', { event: 'groq_failed', model: groqModels[i], error: err instanceof Error ? err.message : String(err) });
          }
        }
      }

      if (env.GEMINI_API_KEY && !fullText) {
        try {
          fullText = await callGemini(env.GEMINI_API_KEY, prompts.system, prompts.user, writer, encoder);
        } catch (err) {
          logJson('error', { event: 'gemini_failed', error: err instanceof Error ? err.message : String(err) });
        }
      }

      if (env.OPENROUTER_API_KEY && !fullText) {
        try {
          fullText = await streamFromOpenAiCompatible(
            'https://openrouter.ai/api/v1/chat/completions',
            env.OPENROUTER_API_KEY,
            'openrouter/free',
            prompts.system,
            prompts.user,
            writer,
            encoder
          );
        } catch (err) {
          logJson('error', { event: 'openrouter_failed', error: err instanceof Error ? err.message : String(err) });
        }
      }

      if (!fullText) {
        await emitSseEvent(writer, encoder, {
          chunk: '- **Temporary Issue:** All upstream AI providers are busy right now. Please retry in a few seconds.',
        });
      } else if (tldrCacheKey && env && env.NIRVANA_KV) {
        await env.NIRVANA_KV.put(tldrCacheKey, fullText, { expirationTtl: TLDR_CACHE_TTL_SEC });
      }

      await emitSseEvent(writer, encoder, { chunk: '', done: true });
    } catch (err) {
      logJson('error', { event: 'stream_error', error: err instanceof Error ? err.message : String(err) });
    } finally {
      await writer.close();
    }
  })();

  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(streamTask);
  }

  return new Response(readable, {
    status: 200,
    headers: makeSseHeaders(Object.assign({ 'X-Nirvana-Cache': 'MISS' }, quotaHeaders)),
  });
}

// ---------------------------------------------------------------------------
// Main Worker Entrypoint
// ---------------------------------------------------------------------------
export function createHandler() {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      logJson('info', {
        event: 'request',
        method: request.method,
        path: url.pathname,
      });

      if (url.pathname === '/' && request.method === 'GET') {
        return jsonResponse({
          status: 'ok',
          service: 'nirvana-edge-api',
          version: (env && env.SERVICE_VERSION) || '4.0.2',
          kvBound: Boolean(env && env.NIRVANA_KV),
          endpoints: {
            health: '/health',
            search: '/api/search?q=pytorch',
            aiStream: 'POST /api/aji/text_stream',
          },
          limits: {
            dailyAi: getLimitValue(env, 'DAILY_AI_LIMIT', 25),
            dailySearch: getLimitValue(env, 'DAILY_SEARCH_LIMIT', 80),
          },
        });
      }

      if (url.pathname === '/health' && request.method === 'GET') {
        return jsonResponse({
          status: 'ok',
          service: 'nirvana-edge-api',
          version: (env && env.SERVICE_VERSION) || '4.0.2',
          kvBound: Boolean(env && env.NIRVANA_KV),
          providers: {
            groq: Boolean(env && env.GROQ_API_KEY),
            gemini: Boolean(env && env.GEMINI_API_KEY),
            openrouter: Boolean(env && env.OPENROUTER_API_KEY),
            serper: Boolean(env && env.SERPER_API_KEY),
            tavily: Boolean(env && env.TAVILY_API_KEY),
          },
          limits: {
            dailyAi: getLimitValue(env, 'DAILY_AI_LIMIT', 25),
            dailySearch: getLimitValue(env, 'DAILY_SEARCH_LIMIT', 80),
          },
        });
      }

      if (url.pathname === '/api/search' && request.method === 'GET') {
        return handleSearch(request, env, ctx, url);
      }

      if (url.pathname === '/api/aji/text_stream' && request.method === 'POST') {
        return handleAiStream(request, env, ctx);
      }

      return jsonResponse({ error: 'Not found', path: url.pathname }, 404);
    },
  };
}

export default createHandler();

'use strict';

(function (root) {
  const AD_TRACKER_DOMAINS = [
    'doubleclick.net',
    'googlesyndication.com',
    'googleadservices.com',
    'google-analytics.com',
    'googletagmanager.com',
    'pagead2.googlesyndication.com',
    'taboola.com',
    'outbrain.com',
    'criteo.com',
    'scorecardresearch.com',
    'hotjar.com',
    'mixpanel.com',
    'segment.io',
    'adnxs.com',
    'pubmatic.com',
    'rubiconproject.com',
    'connect.facebook.net',
    'ads-twitter.com',
    'quantserve.com',
    'amazon-adsystem.com',
  ];

  const AD_TRACKER_SET = new Set(AD_TRACKER_DOMAINS);

  const TRACKING_QUERY_PARAMS = new Set([
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
    'utm_id', 'utm_name', 'utm_cid', 'utm_reader',
    'fbclid', 'gclid', 'dclid', 'gbraid', 'wbraid', 'yclid', 'msclkid',
    'mc_cid', 'mc_eid', 'igshid', 'igsh', 'si', 'spm', 'ref_src', 'ref_url',
    '_hsenc', '_hsmi', 'mkt_tok', 'twclid', 'scid',
  ]);

  const SAFE_GOOGLE_EXT_ROOTS = [
    'googleapis.com',
    'gstatic.com',
    'googleusercontent.com',
    'youtube.com',
    'youtu.be',
    'ytimg.com',
    'ggpht.com',
    'gvt1.com',
    'gvt2.com',
    'withgoogle.com',
    'firebaseapp.com',
    'web.app',
  ];

  const SAFE_BRAND_ROOTS = [
    'google.com', 'youtube.com', 'github.com', 'microsoft.com', 'live.com',
    'apple.com', 'icloud.com', 'paypal.com', 'amazon.com', 'amazon.in',
    'hdfcbank.com', 'onlinesbi.sbi', 'icicibank.com', 'wikipedia.org',
    'stackoverflow.com', 'ieee.org', 'arxiv.org',
  ];

  const PROTECTED_EXACT_AUTH_HOSTS = new Set([
    'accounts.youtube.com',
    'login.microsoftonline.com',
    'login.live.com',
    'appleid.apple.com',
  ]);

  const PHISH_BRAND_KEYWORDS = [
    'paypal', 'google', 'apple', 'microsoft', 'amazon',
    'hdfc', 'sbi', 'icici', 'bank', 'login', 'verify', 'secure',
  ];

  const PHISH_FREE_TLDS = ['.tk', '.ml', '.ga', '.cf', '.gq'];

  const BRAND_SUBDOMAIN_TOKENS = [
    'google.com', 'accounts.google.com', 'youtube.com', 'github.com',
    'microsoft.com', 'microsoftonline.com', 'apple.com', 'paypal.com',
    'amazon.com', 'amazon.in', 'hdfcbank.com', 'icicibank.com',
  ];

  const FOCUS_DISTRACTION_ROOTS = [
    'instagram.com',
    'facebook.com',
    'x.com',
    'twitter.com',
    'reddit.com',
    'tiktok.com',
    'netflix.com',
    'twitch.tv',
  ];

  const TWO_PART_PUBLIC_SUFFIXES = new Set([
    'co.in', 'org.in', 'net.in', 'gov.in', 'ac.in',
    'co.uk', 'org.uk', 'gov.uk', 'ac.uk',
    'com.au', 'net.au', 'org.au', 'co.jp', 'com.br',
  ]);

  const GOOGLE_REGIONAL_HOST_RE = /^(?:[a-z0-9-]+\.)*google\.[a-z]{2,3}(?:\.[a-z]{2})?$/i;

  function normalizeHost(rawUrlOrHost) {
    const s = String(rawUrlOrHost || '').trim();
    if (!s) return '';
    if (
      s.startsWith('chrome://') ||
      s.startsWith('edge://') ||
      s.startsWith('about:') ||
      s.startsWith('moz-extension://') ||
      s.startsWith('chrome-extension://') ||
      s.startsWith('file://') ||
      s.startsWith('devtools://')
    ) {
      return '';
    }
    try {
      const parsed = s.includes('://') ? new URL(s) : new URL('https://' + s);
      return (parsed.hostname || '').toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    } catch (_) {
      return s.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    }
  }

  function isLocalHostName(host) {
    const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
    if (!h || h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
    if (/^127\.\d+\.\d+\.\d+$/.test(h)) return true;
    if (/^10\.\d+\.\d+\.\d+$/.test(h)) return true;
    if (/^192\.168\.\d+\.\d+$/.test(h)) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/.test(h)) return true;
    return false;
  }

  function getRegistrableDomain(hostname) {
    const h = normalizeHost(hostname);
    if (!h || /^\d+\.\d+\.\d+\.\d+$/.test(h)) return h;
    const parts = h.split('.');
    if (parts.length <= 2) return h;
    const lastTwo = parts.slice(-2).join('.');
    if (TWO_PART_PUBLIC_SUFFIXES.has(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join('.');
    }
    return lastTwo;
  }

  function matchesRoot(hostname, rootDomain) {
    const h = normalizeHost(hostname);
    const r = normalizeHost(rootDomain);
    if (!h || !r) return false;
    return h === r || h.endsWith('.' + r);
  }

  function matchesDomainSet(hostname, domainSet) {
    let h = normalizeHost(hostname);
    if (!h) return false;
    while (h) {
      if (domainSet.has(h)) return true;
      const dot = h.indexOf('.');
      if (dot === -1) break;
      h = h.slice(dot + 1);
    }
    return false;
  }

  function isGoogleEcosystemHost(hostname) {
    const h = normalizeHost(hostname);
    if (!h) return false;
    if (PHISH_FREE_TLDS.some((tld) => h.endsWith(tld))) return false;
    if (GOOGLE_REGIONAL_HOST_RE.test(h)) return true;
    for (let i = 0; i < SAFE_GOOGLE_EXT_ROOTS.length; i++) {
      const rootDomain = SAFE_GOOGLE_EXT_ROOTS[i];
      if (h === rootDomain || h.endsWith('.' + rootDomain)) return true;
    }
    return false;
  }

  function isAuthPath(pathname) {
    const p = String(pathname || '').toLowerCase();
    return (
      p.includes('/oauth') ||
      p.includes('/login') ||
      p.includes('/signin') ||
      p.includes('/auth/') ||
      p.includes('/callback') ||
      p.includes('servicelogin') ||
      p.includes('v3/signin') ||
      p.includes('cookiemismatch')
    );
  }

  function isProtectedAuthUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    let parsed;
    try {
      parsed = rawUrl.includes('://') ? new URL(rawUrl) : new URL('https://' + rawUrl);
    } catch (_) {
      return false;
    }
    const h = (parsed.hostname || '').toLowerCase().replace(/\.$/, '');
    if (!h) return false;
    if (
      h.startsWith('accounts.google.') ||
      h.includes('.accounts.google.') ||
      h.startsWith('consent.google.') ||
      h.startsWith('myaccount.google.') ||
      h.startsWith('ogs.google.') ||
      h.startsWith('gds.google.') ||
      PROTECTED_EXACT_AUTH_HOSTS.has(h)
    ) {
      return true;
    }
    if (isAuthPath(parsed.pathname)) return true;
    return false;
  }

  function stripTrackingParams(rawUrl) {
    const untouched = { changed: false, cleanedUrl: rawUrl, removedCount: 0, removedParams: [] };
    if (!rawUrl || typeof rawUrl !== 'string') return untouched;
    if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) return untouched;

    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch (_) {
      return untouched;
    }

    const host = (parsed.hostname || '').toLowerCase();
    if (isLocalHostName(host) || isProtectedAuthUrl(rawUrl)) {
      return untouched;
    }

    const keysToRemove = [];
    for (const key of parsed.searchParams.keys()) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lower)) {
        keysToRemove.push(key);
      }
    }
    if (keysToRemove.length === 0) return untouched;

    const uniqueKeys = Array.from(new Set(keysToRemove));
    const removedParams = [];
    for (let i = 0; i < uniqueKeys.length; i++) {
      const k = uniqueKeys[i];
      const vals = parsed.searchParams.getAll(k);
      for (let j = 0; j < vals.length; j++) removedParams.push(k);
      parsed.searchParams.delete(k);
    }

    const cleanedUrl = parsed.toString();
    if (cleanedUrl === rawUrl) return untouched;
    return {
      changed: true,
      cleanedUrl,
      removedCount: removedParams.length,
      removedParams,
    };
  }

  function checkPhishingUrl(rawUrl) {
    const safe = { isPhishing: false, reason: '' };
    if (!rawUrl || typeof rawUrl !== 'string') return safe;
    if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) return safe;

    const rawAuthMatch = rawUrl.match(/^https?:\/\/([^/?#]+)/i);
    const rawHostLower = rawAuthMatch ? rawAuthMatch[1].toLowerCase() : '';

    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch (_) {
      if (rawHostLower.includes('xn--') && PHISH_BRAND_KEYWORDS.some((kw) => rawHostLower.includes(kw))) {
        return {
          isPhishing: true,
          reason: 'Possible punycode/IDN homograph spoofing a trusted brand',
        };
      }
      return safe;
    }

    const host = (parsed.hostname || '').toLowerCase().replace(/\.$/, '');
    if (!host || isLocalHostName(host)) return safe;

    if (parsed.username || parsed.password) {
      return {
        isPhishing: true,
        reason: 'Suspicious embedded credentials (@) in URL authority',
      };
    }

    if (isGoogleEcosystemHost(host) || SAFE_BRAND_ROOTS.some((r) => matchesRoot(host, r))) {
      return safe;
    }

    const pathLower = (parsed.pathname || '').toLowerCase();

    if (
      (host.includes('xn--') || rawHostLower.includes('xn--')) &&
      PHISH_BRAND_KEYWORDS.some((kw) => host.includes(kw) || rawHostLower.includes(kw))
    ) {
      return {
        isPhishing: true,
        reason: 'Possible punycode/IDN homograph spoofing a trusted brand',
      };
    }

    for (let i = 0; i < BRAND_SUBDOMAIN_TOKENS.length; i++) {
      const brand = BRAND_SUBDOMAIN_TOKENS[i];
      if (host.includes(brand + '.')) {
        return {
          isPhishing: true,
          reason: 'Brand-impersonating subdomain (' + brand + ') on untrusted domain',
        };
      }
    }

    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
      const hasLoginPath = ['/login', '/signin', '/verify', '/wallet', '/bank', '/account'].some((p) =>
        pathLower.includes(p)
      );
      if (hasLoginPath) {
        return {
          isPhishing: true,
          reason: 'Raw public IP address requesting login/account verification',
        };
      }
    }

    if (PHISH_FREE_TLDS.some((tld) => host.endsWith(tld))) {
      const hitCount = PHISH_BRAND_KEYWORDS.filter((kw) => host.includes(kw)).length;
      if (hitCount >= 2 || (hitCount >= 1 && isAuthPath(pathLower))) {
        return {
          isPhishing: true,
          reason: 'High-risk free TLD impersonating a brand or login portal',
        };
      }
    }

    return safe;
  }

  function shouldBlockAdOrTracker(requestUrl, firstPartyUrl) {
    if (!requestUrl || typeof requestUrl !== 'string') return false;
    if (!requestUrl.startsWith('http://') && !requestUrl.startsWith('https://')) return false;

    const reqHost = normalizeHost(requestUrl);
    if (!reqHost || isLocalHostName(reqHost)) return false;

    if (isProtectedAuthUrl(requestUrl)) return false;
    if (firstPartyUrl && isProtectedAuthUrl(firstPartyUrl)) return false;

    if (
      reqHost.startsWith('accounts.google.') ||
      reqHost.includes('.accounts.google.') ||
      reqHost.startsWith('consent.google.') ||
      reqHost.startsWith('ogs.google.') ||
      reqHost.startsWith('gds.google.') ||
      reqHost === 'gstatic.com' ||
      reqHost.endsWith('.gstatic.com') ||
      reqHost === 'googleapis.com' ||
      reqHost.endsWith('.googleapis.com')
    ) {
      return false;
    }

    return matchesDomainSet(reqHost, AD_TRACKER_SET);
  }

  function isFocusDistraction(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return false;
    if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) return false;
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch (_) {
      return false;
    }
    const host = normalizeHost(parsed.hostname);
    if (!host) return false;
    if (FOCUS_DISTRACTION_ROOTS.some((rootDomain) => matchesRoot(host, rootDomain))) {
      return true;
    }
    if ((host === 'youtube.com' || host.endsWith('.youtube.com')) && parsed.pathname.toLowerCase().startsWith('/shorts')) {
      return true;
    }
    return false;
  }

  function parseInlineSegments(lineText) {
    const text = String(lineText || '');
    const segments = [];
    const boldRe = /\*\*([^*]+)\*\*/g;
    let lastIndex = 0;
    let match;
    while ((match = boldRe.exec(text)) !== null) {
      if (match.index > lastIndex) {
        segments.push({ text: text.slice(lastIndex, match.index), bold: false });
      }
      segments.push({ text: match[1], bold: true });
      lastIndex = boldRe.lastIndex;
    }
    if (lastIndex < text.length) {
      segments.push({ text: text.slice(lastIndex), bold: false });
    }
    if (segments.length === 0) {
      segments.push({ text: '', bold: false });
    }
    return segments;
  }

  function parseSafeMarkdownBlocks(mdText) {
    const lines = String(mdText || '').replace(/\r\n/g, '\n').split('\n');
    const blocks = [];
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (!trimmed) continue;
      const bulletMatch = trimmed.match(/^(?:[-*•]|\d+\.)\s+(.*)$/);
      if (bulletMatch) {
        blocks.push({
          type: 'bullet',
          segments: parseInlineSegments(bulletMatch[1]),
        });
      } else {
        const cleaned = trimmed.replace(/^#{1,6}\s+/, '');
        blocks.push({
          type: 'paragraph',
          segments: parseInlineSegments(cleaned),
        });
      }
    }
    return blocks;
  }

  const exported = {
    AD_TRACKER_DOMAINS,
    TRACKING_QUERY_PARAMS,
    normalizeHost,
    getRegistrableDomain,
    isGoogleEcosystemHost,
    isProtectedAuthUrl,
    stripTrackingParams,
    checkPhishingUrl,
    shouldBlockAdOrTracker,
    isFocusDistraction,
    parseSafeMarkdownBlocks,
  };

  if (typeof globalThis !== 'undefined') {
    globalThis.NirvanaPrivacyCore = exported;
  } else if (root) {
    root.NirvanaPrivacyCore = exported;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof self !== 'undefined' ? self : this);

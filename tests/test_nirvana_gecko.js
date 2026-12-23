'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC_EXT = path.join(ROOT, 'src', 'extension');
const DIST_EDGE = path.join(ROOT, 'dist', 'edge-chrome');
const DIST_GECKO = path.join(ROOT, 'dist', 'gecko');
const core = require(path.join(SRC_EXT, 'shared', 'privacy_core.js'));

let passed = 0;

function test(name, fn) {
  fn();
  passed += 1;
  console.log('[PASS] ' + name);
}

function collectJsFiles(dir, out) {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const full = path.join(dir, e.name);
    if (e.isDirectory()) collectJsFiles(full, out);
    else if (e.name.endsWith('.js')) out.push(full);
  }
  return out;
}

test('Google regional hosts & ecosystem allowed, spoofed domains rejected', () => {
  const validGoogle = [
    'www.google.com',
    'www.google.co.uk',
    'www.google.co.in',
    'accounts.google.com',
    'accounts.google.co.uk',
    'mail.google.com',
    'ogs.google.com',
    'consent.google.com',
    'gstatic.com',
    'googleapis.com',
    'www.youtube.com',
  ];
  for (const h of validGoogle) {
    assert.strictEqual(core.isGoogleEcosystemHost(h), true, 'Expected Google host: ' + h);
  }
  assert.strictEqual(core.isGoogleEcosystemHost('accounts.google.com.evil.xyz'), false);
  assert.strictEqual(core.isGoogleEcosystemHost('google.tk'), false);
  assert.strictEqual(core.isGoogleEcosystemHost('google.co.ml'), false);
});

test('Ad/tracker blocking blocks trackers and NEVER blocks Google Sign-In', () => {
  const blocked = [
    ['https://doubleclick.net/pixel.js', 'https://news.example.com/article'],
    ['https://www.google-analytics.com/analytics.js', 'https://example.org/'],
    ['https://cdn.taboola.com/libtrc/loader.js', 'https://blog.example.com/'],
    ['https://static.hotjar.com/c/hotjar-1.js', 'https://shop.example.com/'],
    ['https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js', 'https://tech.example.com/'],
  ];
  for (const [req, fp] of blocked) {
    assert.strictEqual(core.shouldBlockAdOrTracker(req, fp), true, 'Expected block: ' + req);
  }

  const allowed = [
    ['https://accounts.google.com/ServiceLogin', 'https://www.google.co.uk/'],
    ['https://accounts.google.co.uk/CheckCookie', 'https://accounts.google.com/'],
    ['https://ogs.google.com/widget/app', 'https://mail.google.com/'],
    ['https://www.gstatic.com/identity/boq.js', 'https://accounts.google.com/'],
    ['https://www.google-analytics.com/analytics.js', 'https://accounts.google.com/signin'],
    ['http://127.0.0.1:8888/api/search?q=pytorch', 'https://example.com/'],
  ];
  for (const [req, fp] of allowed) {
    assert.strictEqual(core.shouldBlockAdOrTracker(req, fp), false, 'Expected allow: ' + req + ' from ' + fp);
  }
});

test('Tracking parameter stripper cleans junk while keeping auth/search params', () => {
  const cleaned = core.stripTrackingParams(
    'https://example.com/post?id=7&utm_source=x&fbclid=abc&gclid=xyz&si=track99'
  );
  assert.strictEqual(cleaned.changed, true);
  assert.strictEqual(cleaned.removedCount, 4);
  assert.strictEqual(cleaned.cleanedUrl, 'https://example.com/post?id=7');

  const yt = core.stripTrackingParams('https://www.youtube.com/watch?v=abc123&t=42&si=zzz');
  assert.strictEqual(yt.changed, true);
  assert.ok(yt.cleanedUrl.includes('v=abc123'));
  assert.ok(yt.cleanedUrl.includes('t=42'));
  assert.ok(!yt.cleanedUrl.includes('si='));

  const gSearch = core.stripTrackingParams('https://www.google.com/search?q=gecko&utm_campaign=ref');
  assert.strictEqual(gSearch.changed, true);
  assert.ok(gSearch.cleanedUrl.includes('q=gecko'));

  const authUrls = [
    'https://accounts.google.com/o/oauth2/v2/auth?client_id=1&utm_source=keep&si=keep',
    'https://accounts.google.co.uk/ServiceLogin?continue=https://mail.google.com&fbclid=keep',
    'https://login.microsoftonline.com/common/oauth2/authorize?utm_source=keep',
    'http://127.0.0.1:8888/api/search?q=test&utm_source=keep',
  ];
  for (const u of authUrls) {
    assert.strictEqual(core.stripTrackingParams(u).changed, false, 'Must not strip auth/local: ' + u);
  }
});

test('Phishing guard catches threats with zero Google/docs false positives', () => {
  const bad = [
    'https://paypal.com@evil.net/login',
    'https://xn--paypal-abc.com/verify',
    'https://accounts.google.com.evil.xyz/signin',
    'http://45.1.2.3/login/account',
    'https://hdfc-login.tk/verify',
  ];
  for (const u of bad) {
    const r = core.checkPhishingUrl(u);
    assert.strictEqual(r.isPhishing, true, 'Expected phishing block: ' + u);
  }

  const good = [
    'https://www.google.co.uk/',
    'https://www.google.co.in/search?q=test',
    'https://accounts.google.com/ServiceLogin',
    'https://accounts.google.co.uk/v3/signin',
    'https://mail.google.com/mail/u/0/',
    'https://github.com/mozilla/gecko-dev',
    'https://ieeexplore.ieee.org/document/12345',
  ];
  for (const u of good) {
    const r = core.checkPhishingUrl(u);
    assert.strictEqual(r.isPhishing, false, 'Expected safe URL: ' + u + ' (' + r.reason + ')');
  }
});

test('Deep Focus distraction detector works accurately', () => {
  assert.strictEqual(core.isFocusDistraction('https://www.instagram.com/reels/'), true);
  assert.strictEqual(core.isFocusDistraction('https://x.com/home'), true);
  assert.strictEqual(core.isFocusDistraction('https://www.youtube.com/shorts/xyz'), true);
  assert.strictEqual(core.isFocusDistraction('https://www.youtube.com/watch?v=lecture'), false);
  assert.strictEqual(core.isFocusDistraction('https://arxiv.org/abs/2401.00001'), false);
  assert.strictEqual(core.isFocusDistraction('https://developer.mozilla.org/en-US/'), false);
});

test('Safe Markdown parser produces structured tokens', () => {
  const blocks = core.parseSafeMarkdownBlocks('- **Key:** explanation here\n- Second point\nPlain text');
  assert.strictEqual(blocks.length, 3);
  assert.strictEqual(blocks[0].type, 'bullet');
  assert.strictEqual(blocks[0].segments[0].bold, true);
  assert.strictEqual(blocks[0].segments[0].text, 'Key:');
  assert.strictEqual(blocks[1].type, 'bullet');
  assert.strictEqual(blocks[2].type, 'paragraph');
});

test('Dist manifests, DNR ruleset, and policies.json are valid and complete', () => {
  const edgeManifest = JSON.parse(fs.readFileSync(path.join(DIST_EDGE, 'manifest.json'), 'utf8'));
  assert.strictEqual(edgeManifest.manifest_version, 3);
  assert.ok(edgeManifest.background.service_worker);
  assert.ok(fs.existsSync(path.join(DIST_EDGE, edgeManifest.background.service_worker)));
  assert.ok(fs.existsSync(path.join(DIST_EDGE, edgeManifest.side_panel.default_path)));
  assert.ok(fs.existsSync(path.join(DIST_EDGE, edgeManifest.action.default_popup)));
  assert.ok(fs.existsSync(path.join(DIST_EDGE, edgeManifest.chrome_url_overrides.newtab)));
  assert.ok(fs.existsSync(path.join(DIST_EDGE, edgeManifest.icons['128'])));

  const dnrRules = JSON.parse(fs.readFileSync(path.join(DIST_EDGE, 'rules_adblock.json'), 'utf8'));
  assert.ok(Array.isArray(dnrRules) && dnrRules.length >= 15);
  for (const r of dnrRules) {
    assert.ok(!r.condition.resourceTypes.includes('main_frame'), 'DNR must exclude main_frame');
    assert.ok(r.condition.excludedInitiatorDomains.includes('accounts.google.com'));
  }

  const geckoManifest = JSON.parse(fs.readFileSync(path.join(DIST_GECKO, 'manifest.json'), 'utf8'));
  assert.strictEqual(geckoManifest.manifest_version, 3);
  assert.strictEqual(geckoManifest.browser_specific_settings.gecko.id, 'nirvana-core@nirvanabrowser.app');
  assert.ok(Array.isArray(geckoManifest.background.scripts));
  for (const s of geckoManifest.background.scripts) {
    assert.ok(fs.existsSync(path.join(DIST_GECKO, s)), 'Missing Gecko script: ' + s);
  }
  assert.ok(fs.existsSync(path.join(DIST_GECKO, geckoManifest.sidebar_action.default_panel)));

  const policies = JSON.parse(fs.readFileSync(path.join(ROOT, 'gecko-config', 'policies', 'policies.json'), 'utf8'));
  assert.strictEqual(policies.policies.DisableTelemetry, true);
  assert.strictEqual(policies.policies.HTTPSOnlyMode, 'enabled');
});

test('All JS files pass node --check and zero .innerHTML exists in src/extension', () => {
  const srcJs = collectJsFiles(SRC_EXT, []);
  const allJs = [
    ...srcJs,
    ...collectJsFiles(path.join(ROOT, 'scripts'), []),
    ...collectJsFiles(path.join(ROOT, 'tests'), []),
    ...collectJsFiles(DIST_EDGE, []),
    ...collectJsFiles(DIST_GECKO, []),
  ];

  for (const file of allJs) {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  }

  for (const file of srcJs) {
    const content = fs.readFileSync(file, 'utf8');
    assert.ok(!content.includes('.innerHTML'), 'Forbidden .innerHTML found in ' + file);
  }
});

test('Microsoft Store PNG assets have exact IHDR dimensions and valid nirvana.ico', () => {
  const pngSpecs = [
    ['StoreLogo.png', 50, 50],
    ['Square44x44Logo.png', 44, 44],
    ['Square150x150Logo.png', 150, 150],
    ['Square310x310Logo.png', 310, 310],
    ['Wide310x150Logo.png', 310, 150],
  ];
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  for (const [name, expW, expH] of pngSpecs) {
    const p = path.join(ROOT, 'branding', 'nirvana', 'Assets', name);
    assert.ok(fs.existsSync(p), 'Missing asset: ' + name);
    const buf = fs.readFileSync(p);
    assert.ok(buf.length > 24 && buf.subarray(0, 8).equals(pngSig), 'Invalid PNG signature: ' + name);
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    assert.strictEqual(w, expW, name + ' width mismatch');
    assert.strictEqual(h, expH, name + ' height mismatch');
  }

  const icoPath = path.join(ROOT, 'branding', 'nirvana', 'nirvana.ico');
  assert.ok(fs.existsSync(icoPath), 'Missing nirvana.ico');
  const icoBuf = fs.readFileSync(icoPath);
  assert.ok(icoBuf.length > 64, 'nirvana.ico unexpectedly small');
  assert.ok(icoBuf.subarray(0, 4).equals(Buffer.from([0x00, 0x00, 0x01, 0x00])), 'Invalid ICO header');
});

test('Gecko XPI archive is valid ZIP with manifest.json at root and POSIX slashes', () => {
  const xpiPath = path.join(ROOT, 'dist', 'nirvana-core@nirvanabrowser.app.xpi');
  assert.ok(fs.existsSync(xpiPath), 'Missing Gecko XPI archive');
  const pyCheck =
    "import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); names = z.namelist(); " +
    "assert 'manifest.json' in names, 'manifest.json missing at root'; " +
    "assert all('\\\\' not in n for n in names), 'backslash found in XPI path'; " +
    "assert z.testzip() is None, 'corrupt zip entry'";
  execFileSync('python', ['-c', pyCheck, xpiPath], { stdio: 'pipe' });
});

test('Standalone launcher, AutoConfig, AppXManifest, and cloud MSIX workflow wiring', () => {
  const launcher = fs.readFileSync(path.join(ROOT, 'launcher', 'NirvanaLauncher.cs'), 'utf8');
  assert.ok(launcher.includes('firefox.exe'));
  assert.ok(launcher.includes('nirvana-core@nirvanabrowser.app.xpi'));
  assert.ok(launcher.includes('nirvana_version.txt'));

  const autoconfig = fs.readFileSync(path.join(ROOT, 'gecko-config', 'autoconfig', 'autoconfig.js'), 'utf8');
  assert.ok(autoconfig.includes('nirvana.cfg'));

  const nirvanaCfg = fs.readFileSync(path.join(ROOT, 'gecko-config', 'autoconfig', 'nirvana.cfg'), 'utf8');
  assert.ok(nirvanaCfg.includes('xpinstall.signatures.required'));
  assert.ok(nirvanaCfg.includes('browser.tabs.unloadOnLowMemory'));
  assert.ok(nirvanaCfg.includes('identity.fxaccounts.enabled'));
  assert.ok(nirvanaCfg.includes('browser.toolbars.bookmarks.visibility'));

  const newtabHtml = fs.readFileSync(path.join(SRC_EXT, 'newtab.html'), 'utf8');
  assert.ok(newtabHtml.includes('<link rel="icon"'), 'newtab.html must define Nirvana favicon');

  const bgJs = fs.readFileSync(path.join(SRC_EXT, 'background.js'), 'utf8');
  assert.ok(bgJs.includes("about:home") && bgJs.includes("newtab.html"), 'background.js must redirect about:home to newtab.html');

  const manifestXml = fs.readFileSync(path.join(ROOT, 'branding', 'nirvana', 'AppXManifest.xml'), 'utf8');
  for (const tok of ['NirvanaBrowser.exe', 'StoreLogo.png', 'Square44x44Logo.png', 'Square150x150Logo.png', 'Wide310x150Logo.png', 'Square310x310Logo.png']) {
    assert.ok(manifestXml.includes(tok), 'Missing token in AppXManifest.xml: ' + tok);
  }
  const xmlCheck =
    "import sys, xml.etree.ElementTree as ET; " +
    "ET.parse(sys.argv[1])";
  execFileSync('python', ['-c', xmlCheck, path.join(ROOT, 'branding', 'nirvana', 'AppXManifest.xml')], { stdio: 'pipe' });
  const internetIdx = manifestXml.indexOf('<Capability Name="internetClient"');
  const rescapIdx = manifestXml.indexOf('<rescap:Capability Name="runFullTrust"');
  assert.ok(internetIdx > 0 && rescapIdx > internetIdx, 'AppXManifest.xml must list internetClient before rescap:Capability runFullTrust');

  const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'build-windows-msix.yml'), 'utf8');
  for (const tok of ['makeappx.exe', 'NirvanaBrowser.exe', 'package-xpi.py', 'generate_assets.py', 'NirvanaBrowser-x64.msix', 'NirvanaBrowser-x64-Portable.zip', 'rcedit', 'NirvanaBrowser-Portable-x64', 'NirvanaBrowser-MSIX-x64']) {
    assert.ok(workflow.includes(tok), 'Missing token in workflow: ' + tok);
  }
  assert.ok(!workflow.includes("-replace 'Version="), 'Workflow must not regex-replace Version= across XML');
  assert.ok(workflow.includes('$manifestDoc.Package.Identity.Version'), 'Workflow must update Identity.Version via XML DOM');

  const policies = JSON.parse(fs.readFileSync(path.join(ROOT, 'gecko-config', 'policies', 'policies.json'), 'utf8'));
  assert.strictEqual(policies.policies.DisableAppUpdate, true);
  assert.ok(policies.policies.ExtensionSettings['nirvana-core@nirvanabrowser.app']);
});

console.log('\n=== ALL ' + passed + '/' + passed + ' NIRVANA v4.0 TESTS PASSED ===');

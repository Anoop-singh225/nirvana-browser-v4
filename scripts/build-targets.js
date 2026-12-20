'use strict';

const fs = require('fs');
const path = require('path');
const core = require('../src/extension/shared/privacy_core.js');

const ROOT = path.resolve(__dirname, '..');
const SRC_EXT = path.join(ROOT, 'src', 'extension');
const DIST_EDGE = path.join(ROOT, 'dist', 'edge-chrome');
const DIST_GECKO = path.join(ROOT, 'dist', 'gecko');

function resetDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function buildDnrRules() {
  const excludedInitiators = [
    'accounts.google.com',
    'accounts.google.co.in',
    'accounts.google.co.uk',
    'consent.google.com',
    'myaccount.google.com',
    'accounts.youtube.com',
    'login.microsoftonline.com',
    'login.live.com',
    'appleid.apple.com',
  ];

  const resourceTypes = [
    'script',
    'image',
    'xmlhttprequest',
    'sub_frame',
    'stylesheet',
    'font',
    'media',
    'ping',
    'beacon',
    'other',
  ];

  return core.AD_TRACKER_DOMAINS.map((domain, index) => ({
    id: index + 1,
    priority: 1,
    action: { type: 'block' },
    condition: {
      urlFilter: '||' + domain + '^',
      resourceTypes,
      excludedInitiatorDomains: excludedInitiators,
    },
  }));
}

function buildEdgeManifest() {
  return {
    manifest_version: 3,
    name: 'Nirvana Browser v4 Core',
    version: '4.0.0',
    description: 'Zero-bloat Nirvana AI, Rich Search, Privacy Shield, Workspaces, Deep Focus & Encrypted Vault — with 100% native Google Sign-In.',
    icons: {
      '16': 'icons/icon.svg',
      '48': 'icons/icon.svg',
      '128': 'icons/icon.svg',
    },
    permissions: [
      'tabs',
      'activeTab',
      'storage',
      'scripting',
      'alarms',
      'sidePanel',
      'declarativeNetRequest',
    ],
    host_permissions: ['<all_urls>'],
    background: {
      service_worker: 'background.js',
    },
    action: {
      default_popup: 'popup.html',
      default_title: 'Nirvana Control Center',
      default_icon: 'icons/icon.svg',
    },
    side_panel: {
      default_path: 'sidebar.html',
    },
    chrome_url_overrides: {
      newtab: 'newtab.html',
    },
    declarative_net_request: {
      rule_resources: [
        {
          id: 'adblock_rules',
          enabled: true,
          path: 'rules_adblock.json',
        },
      ],
    },
    web_accessible_resources: [
      {
        resources: ['blocked.html', 'blocked.js', 'styles.css'],
        matches: ['<all_urls>'],
      },
    ],
  };
}

function buildGeckoManifest() {
  return {
    manifest_version: 3,
    name: 'Nirvana Browser v4 Core',
    version: '4.0.0',
    description: 'Zero-bloat Nirvana AI, Rich Search, Privacy Shield, Workspaces, Deep Focus & Encrypted Vault on Gecko.',
    browser_specific_settings: {
      gecko: {
        id: 'nirvana-core@nirvanabrowser.app',
        strict_min_version: '128.0',
      },
    },
    icons: {
      '16': 'icons/icon.svg',
      '48': 'icons/icon.svg',
      '128': 'icons/icon.svg',
    },
    permissions: [
      'tabs',
      'activeTab',
      'storage',
      'scripting',
      'alarms',
      'webRequest',
      'webRequestBlocking',
    ],
    host_permissions: ['<all_urls>'],
    background: {
      scripts: ['shared/privacy_core.js', 'background.js'],
    },
    action: {
      default_popup: 'popup.html',
      default_title: 'Nirvana Control Center',
      default_icon: 'icons/icon.svg',
    },
    sidebar_action: {
      default_panel: 'sidebar.html',
      default_title: 'Nirvana AI Sidekick',
      default_icon: 'icons/icon.svg',
    },
    chrome_url_overrides: {
      newtab: 'newtab.html',
    },
    web_accessible_resources: [
      {
        resources: ['blocked.html', 'blocked.js', 'styles.css'],
        matches: ['<all_urls>'],
      },
    ],
  };
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function main() {
  resetDir(DIST_EDGE);
  copyDir(SRC_EXT, DIST_EDGE);
  writeJson(path.join(DIST_EDGE, 'rules_adblock.json'), buildDnrRules());
  writeJson(path.join(DIST_EDGE, 'manifest.json'), buildEdgeManifest());

  resetDir(DIST_GECKO);
  copyDir(SRC_EXT, DIST_GECKO);
  writeJson(path.join(DIST_GECKO, 'manifest.json'), buildGeckoManifest());

  console.log('[BUILD] Nirvana v4.0 targets built successfully:');
  console.log('  - Edge / Chrome (0 MB dev):', DIST_EDGE);
  console.log('  - Gecko / Firefox + Cloud MSIX:', DIST_GECKO);
}

main();

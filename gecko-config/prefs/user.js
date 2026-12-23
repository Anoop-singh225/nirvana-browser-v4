// Nirvana Browser v4.0.1 — Low-RAM Gecko Profile Preferences
// Keeps Google Sign-In, Add Account, Gmail, YouTube & Widevine DRM 100% native.

// Low-RAM & automatic tab unloading
user_pref("browser.tabs.unloadOnLowMemory", true);
user_pref("dom.ipc.processCount", 4);
user_pref("browser.sessionhistory.max_total_viewers", 2);

// Enable Nirvana userChrome.css styling & dark theme
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
user_pref("browser.theme.content-theme", 0);
user_pref("browser.theme.toolbar-theme", 0);
user_pref("extensions.activeThemeID", "firefox-compact-dark@mozilla.org");

// Hide Firefox UI clutter & keep Nirvana clean on boot
user_pref("browser.toolbars.bookmarks.visibility", "never");
user_pref("identity.fxaccounts.enabled", false);
user_pref("browser.tabs.firefox-view", false);
user_pref("browser.startup.homepage", "about:newtab");
user_pref("browser.startup.page", 1);

// Allow bundled Nirvana Core extension inside standalone / dev build
user_pref("xpinstall.signatures.required", false);
user_pref("extensions.autoDisableScopes", 0);

// Disable bloat & telemetry
user_pref("toolkit.telemetry.enabled", false);
user_pref("datareporting.healthreport.uploadEnabled", false);
user_pref("extensions.pocket.enabled", false);
user_pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
user_pref("browser.newtabpage.activity-stream.showSponsored", false);
user_pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);
user_pref("browser.aboutwelcome.enabled", false);

// Strong privacy WITHOUT breaking Google Sign-In
user_pref("network.cookie.cookieBehavior", 5);
user_pref("dom.security.https_only_mode", true);
user_pref("privacy.trackingprotection.enabled", true);

// Nirvana Browser v4.0 — Low-RAM Gecko Profile Preferences
// Keeps Google Sign-In, Add Account, Gmail, YouTube & Widevine DRM 100% native.

// Low-RAM & automatic tab unloading
user_pref("browser.tabs.unloadOnLowMemory", true);
user_pref("dom.ipc.processCount", 4);
user_pref("browser.sessionhistory.max_total_viewers", 2);

// Enable Nirvana userChrome.css styling
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);

// Allow local unsigned dev extension inside Developer Edition test profile
user_pref("xpinstall.signatures.required", false);

// Disable bloat & telemetry
user_pref("toolkit.telemetry.enabled", false);
user_pref("datareporting.healthreport.uploadEnabled", false);
user_pref("extensions.pocket.enabled", false);
user_pref("browser.newtabpage.activity-stream.feeds.section.topstories", false);
user_pref("browser.newtabpage.activity-stream.showSponsored", false);
user_pref("browser.newtabpage.activity-stream.showSponsoredTopSites", false);

// Strong privacy WITHOUT breaking Google Sign-In
user_pref("network.cookie.cookieBehavior", 5);
user_pref("dom.security.https_only_mode", true);
user_pref("privacy.trackingprotection.enabled", true);

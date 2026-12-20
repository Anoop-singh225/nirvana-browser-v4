# Nirvana Browser v4.0 (Standalone Gecko Edition — Microsoft Store MSIX)

Zero-Electron standalone Gecko browser with **100% native Google Sign-In, Add Account, Gmail, YouTube & Widevine DRM**, built completely on **GitHub Actions cloud runners** (**0 MB local build download, 0 GB local compile RAM**).

## 3 Steps to Build `NirvanaBrowser.exe` & Microsoft Store `.msix`
1. **Push this repo to GitHub:**
   ```powershell
   git remote add origin https://github.com/<your-username>/nirvana-browser-v4.git
   git push -u origin main
   ```
2. **Download Cloud Build Artifacts:**
   - Open your GitHub repo → **Actions** tab → click the latest **Build Nirvana Browser v4.0** run.
   - Under **Artifacts**, download **`NirvanaBrowser-v4-Windows-x64`**, which contains:
     - `NirvanaBrowser-x64.msix` — Ready to upload to **Microsoft Partner Center**!
     - `NirvanaBrowser-x64-Portable.zip` — Unzip and double-click `NirvanaBrowser.exe` to test directly (no install required!).
     - `nirvana-core@nirvanabrowser.app.xpi` — Bundled Gecko extension.
     - `nirvana-v4-edge-chrome.zip` — Cross-browser bundle for instant Edge/Chrome preview.
3. **Publish to Microsoft Store:**
   - Run the GitHub Action manually (**Actions → Run workflow**) with your **Partner Center Publisher ID** (e.g. `CN=XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX`) and version (e.g. `4.0.0.0`).
   - Upload `NirvanaBrowser-x64.msix` directly to Partner Center (Store signs it automatically — start with a **Package Flight** beta ring for 10–20 testers before public rollout!).

## What's Inside This Repo
- `launcher/NirvanaLauncher.cs` — Native Win32 GUI launcher (`NirvanaBrowser.exe`, zero NuGet dependencies) managing isolated profile `%LOCALAPPDATA%\NirvanaBrowser\Profile` and auto-seeding updates.
- `src/extension/` — Unified Nirvana v4 Core (Ad/Tracker Shield, Google-safe URL Cleaner, Phishing Guard, Workspaces, Deep Focus 2.0, Magic TL;DR, Aji 3, Web Clipper, Web Crypto AES-256-GCM Vault).
- `gecko-config/` — AutoConfig (`autoconfig.js`, `nirvana.cfg`), Enterprise Policies (`policies.json`), low-RAM `user.js`, and dark cyan `userChrome.css`.
- `branding/nirvana/` — Microsoft Store PNG tiles (`50x50`, `44x44`, `150x150`, `310x310`, `310x150`), multi-res `nirvana.ico`, `AppXManifest.xml`, `branding.ftl`, and optional `mozconfig`/`configure.sh`.
- `.github/workflows/build-windows-msix.yml` — Automated free `windows-latest` cloud build pipeline.

## Local Verification (0 MB Internet)
```powershell
node scripts/build-targets.js
python scripts/generate_assets.py
python scripts/package-xpi.py
node tests/test_nirvana_gecko.js
```

## Stage 2 — Scalable Backend Split (Cloudflare Workers)
Open **Nirvana Popup → ⚙ Backend** and swap `apiBase` from `http://127.0.0.1:8888` to your Cloudflare Workers URL (or add your free **Gemini / Groq BYOK** key for ₹0 server cost).

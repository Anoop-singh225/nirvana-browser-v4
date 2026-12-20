#!/usr/bin/env python3
"""Package dist/gecko into a Gecko-compliant XPI with POSIX forward slashes."""

from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parent.parent
GECKO_DIR = ROOT / "dist" / "gecko"
OUT_XPI = ROOT / "dist" / "nirvana-core@nirvanabrowser.app.xpi"


def main() -> None:
    if not (GECKO_DIR / "manifest.json").is_file():
        raise FileNotFoundError(f"Missing {GECKO_DIR / 'manifest.json'} — run node scripts/build-targets.js first.")

    OUT_XPI.parent.mkdir(parents=True, exist_ok=True)
    if OUT_XPI.exists():
        OUT_XPI.unlink()

    file_count = 0
    with zipfile.ZipFile(OUT_XPI, mode="w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for file_path in sorted(GECKO_DIR.rglob("*")):
            if not file_path.is_file():
                continue
            rel_posix = file_path.relative_to(GECKO_DIR).as_posix()
            if "\\" in rel_posix:
                raise ValueError(f"Unexpected backslash in archive path: {rel_posix}")
            zf.write(file_path, arcname=rel_posix)
            file_count += 1

    print(f"[XPI] Packaged {file_count} files -> {OUT_XPI} ({OUT_XPI.stat().st_size} bytes)")


if __name__ == "__main__":
    main()

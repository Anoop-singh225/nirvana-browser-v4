#!/usr/bin/env python3
"""Generate Microsoft Store MSIX PNG assets and multi-resolution nirvana.ico."""

from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BRAND_DIR = ROOT / "branding" / "nirvana"
ASSETS_DIR = BRAND_DIR / "Assets"


def lerp_color(c1, c2, t):
    return tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(len(c1)))


def draw_nirvana_tile(width: int, height: int, pad_ratio: float = 0.0) -> Image.Image:
    """Render a crisp dark-navy + neon cyan/violet Nirvana 'N' prism icon/tile."""
    scale = 4
    w, h = width * scale, height * scale
    img = Image.new("RGBA", (w, h), (7, 11, 20, 255))
    draw = ImageDraw.Draw(img)

    # Subtle diagonal dark-navy background gradient
    bg_top = (11, 18, 36, 255)
    bg_bot = (6, 9, 17, 255)
    for y in range(h):
        t = y / max(1, h - 1)
        draw.line([(0, y), (w, y)], fill=lerp_color(bg_top, bg_bot, t))

    # Centered square emblem region
    side = min(w, h) * (1.0 - pad_ratio * 2.0)
    ox = (w - side) / 2.0
    oy = (h - side) / 2.0

    # Neon rounded border
    radius = int(side * 0.22)
    border_w = max(2, int(side * 0.042))
    box = [ox + border_w, oy + border_w, ox + side - border_w, oy + side - border_w]

    # Render neon gradient mask for frame + N prism
    grad = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    c_cyan = (80, 227, 194, 255)
    c_sky = (56, 189, 248, 255)
    c_violet = (168, 85, 247, 255)
    for y in range(h):
        t = y / max(1, h - 1)
        col = lerp_color(c_cyan, c_sky, t * 2.0) if t < 0.5 else lerp_color(c_sky, c_violet, (t - 0.5) * 2.0)
        gd.line([(0, y), (w, y)], fill=col)

    mask = Image.new("L", (w, h), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle(box, radius=radius, outline=255, width=border_w)

    # Geometric 'N' prism inside the emblem
    ix0 = ox + side * 0.27
    ix1 = ox + side * 0.73
    iy0 = oy + side * 0.26
    iy1 = oy + side * 0.74
    stroke = side * 0.115

    # Left stem
    md.rectangle([ix0, iy0, ix0 + stroke, iy1], fill=255)
    # Right stem
    md.rectangle([ix1 - stroke, iy0, ix1, iy1], fill=255)
    # Diagonal bar
    md.polygon(
        [
            (ix0, iy0),
            (ix0 + stroke * 1.12, iy0),
            (ix1, iy1),
            (ix1 - stroke * 1.12, iy1),
        ],
        fill=255,
    )

    # Soft cyan inner glow behind emblem
    glow_box = [ox + border_w * 2, oy + border_w * 2, ox + side - border_w * 2, oy + side - border_w * 2]
    draw.rounded_rectangle(glow_box, radius=max(4, radius - border_w), fill=(15, 23, 42, 230))

    img.paste(grad, (0, 0), mask)
    return img.resize((width, height), Image.Resampling.LANCZOS)


def main() -> None:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)

    specs = [
        ("StoreLogo.png", 50, 50, 0.04),
        ("Square44x44Logo.png", 44, 44, 0.04),
        ("Square150x150Logo.png", 150, 150, 0.14),
        ("Square310x310Logo.png", 310, 310, 0.18),
        ("Wide310x150Logo.png", 310, 150, 0.14),
    ]

    for filename, w, h, pad in specs:
        out_path = ASSETS_DIR / filename
        tile = draw_nirvana_tile(w, h, pad_ratio=pad)
        tile.save(out_path, format="PNG")
        print(f"[ASSET] Wrote {out_path.name} ({w}x{h})")

    # Multi-resolution Windows ICO
    ico_base = draw_nirvana_tile(256, 256, pad_ratio=0.04)
    ico_path = BRAND_DIR / "nirvana.ico"
    ico_sizes = [(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    ico_base.save(ico_path, format="ICO", sizes=ico_sizes)
    print(f"[ASSET] Wrote {ico_path.name} (multi-res: {', '.join(str(s[0]) for s in ico_sizes)})")


if __name__ == "__main__":
    main()

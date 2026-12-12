#!/usr/bin/env python3
"""Write the app icon SVGs (frontend/public). PNGs and favicon.ico: scripts/icons/render-icons.mjs.

The mark is a board: tiles on a 3 by 5 grid arranged as a P (violet stem, gold bowl), in the colours of
the LANTIX stripes. The favicon uses a chunkier 3 by 4 grid so it stays legible at 16 px.
"""

from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "frontend" / "public"
BG, VIOLET, GOLD = "#1a1814", "#8b62c8", "#a48b40"

P5 = {(0, r): VIOLET for r in range(5)} | {(1, 0): GOLD, (2, 0): GOLD, (2, 1): GOLD, (1, 2): GOLD, (2, 2): GOLD}
P4 = {(0, r): VIOLET for r in range(4)} | {(1, 0): GOLD, (2, 0): GOLD, (2, 1): GOLD, (1, 2): GOLD, (2, 2): GOLD}


def tiles(cells, size, w, h, gap, radius, scale=1.0, fill=None):
    """Centred tile grid inside a size x size box; scale shrinks it (maskable safe zone)."""
    cols, rows = 3, max(r for _, r in cells) + 1
    tw, th = cols * w + (cols - 1) * gap, rows * h + (rows - 1) * gap
    x0, y0 = (size - tw * scale) / 2, (size - th * scale) / 2
    out = []
    for (c, r), colour in cells.items():
        x, y = x0 + c * (w + gap) * scale, y0 + r * (h + gap) * scale
        out.append(
            f'<rect x="{x:g}" y="{y:g}" width="{w * scale:g}" height="{h * scale:g}" '
            f'rx="{radius * scale:g}" fill="{fill or colour}"/>'
        )
    return "".join(out)


def svg(size, body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}">{body}</svg>\n'


def main() -> None:
    # Any: rounded square, the full P.
    (OUT / "icon.svg").write_text(
        svg(512, f'<rect width="512" height="512" rx="112" fill="{BG}"/>' + tiles(P5, 512, 96, 62, 14, 15))
    )
    # Maskable and Apple touch: full bleed (the system applies its own mask), P inside the 80% safe zone.
    full = f'<rect width="512" height="512" fill="{BG}"/>' + tiles(P5, 512, 96, 62, 14, 15, scale=0.84)
    (OUT / "icon-maskable.svg").write_text(svg(512, full))
    # Favicon: 3 by 4 grid, larger tiles, little padding.
    (OUT / "favicon.svg").write_text(
        svg(32, f'<rect width="32" height="32" rx="7" fill="{BG}"/>' + tiles(P4, 32, 7.4, 5.4, 1.6, 1.4))
    )
    # Notification badge: white tiles on transparent (the system tints it).
    (OUT / "badge.svg").write_text(svg(96, tiles(P5, 96, 28, 17, 3.5, 4, scale=0.95, fill="#fff")))


if __name__ == "__main__":
    main()

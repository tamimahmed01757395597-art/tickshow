"""Generate TickShow favicon sizes and the local Open Graph image.

Run from the repository root:
    python scripts/generate-brand-images.py

Only Pillow is required. Generated files are committed so the Vite build does
not depend on Python or on this script at deploy time.
"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
LOGO_DIR = ROOT / "Logo"
MOBILE_ASSETS = ROOT / "mobile" / "assets"


def main() -> None:
    PUBLIC.mkdir(parents=True, exist_ok=True)
    MOBILE_ASSETS.mkdir(parents=True, exist_ok=True)

    logo = Image.open(LOGO_DIR / "TickShow-Logo.png").convert("RGBA")
    logo.save(PUBLIC / "TickShow-Logo.png", optimize=True)
    (PUBLIC / "favicon.svg").write_text(
        (LOGO_DIR / "TickShow-Logo.svg").read_text(encoding="utf-8"),
        encoding="utf-8",
    )

    for size in (16, 32, 48, 180, 192, 512):
        canvas = Image.new("RGBA", (size, size), (0, 0, 0, 255))
        fitted = logo.copy()
        fitted.thumbnail((int(size * 0.82), int(size * 0.82)), Image.Resampling.LANCZOS)
        canvas.alpha_composite(fitted, ((size - fitted.width) // 2, (size - fitted.height) // 2))
        canvas.save(PUBLIC / f"favicon-{size}.png", optimize=True)

    Image.open(PUBLIC / "favicon-48.png").save(
        PUBLIC / "favicon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
    )

    open_graph = Image.new("RGB", (1200, 630), (0, 0, 0))
    fitted = logo.copy()
    fitted.thumbnail((980, 500), Image.Resampling.LANCZOS)
    open_graph.paste(fitted, ((1200 - fitted.width) // 2, (630 - fitted.height) // 2), fitted)
    open_graph.save(PUBLIC / "og-image.jpg", format="JPEG", quality=92, optimize=True, progressive=True)

    icon = Image.new("RGBA", (1024, 1024), (0, 0, 0, 255))
    fitted = logo.copy()
    fitted.thumbnail((900, 900), Image.Resampling.LANCZOS)
    icon.alpha_composite(fitted, ((1024 - fitted.width) // 2, (1024 - fitted.height) // 2))
    icon.convert("RGB").save(MOBILE_ASSETS / "icon.png", quality=95)

    adaptive = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    fitted = logo.copy()
    fitted.thumbnail((760, 760), Image.Resampling.LANCZOS)
    adaptive.alpha_composite(fitted, ((1024 - fitted.width) // 2, (1024 - fitted.height) // 2))
    adaptive.save(MOBILE_ASSETS / "adaptive-icon.png", optimize=True)

    splash = Image.new("RGBA", (1200, 1200), (7, 9, 7, 255))
    fitted = logo.copy()
    fitted.thumbnail((720, 720), Image.Resampling.LANCZOS)
    splash.alpha_composite(fitted, ((1200 - fitted.width) // 2, (1200 - fitted.height) // 2))
    splash.convert("RGB").save(MOBILE_ASSETS / "splash.png", quality=95)

    manifest = """{
  "name": "TickShow",
  "short_name": "TickShow",
  "description": "Discover and book live events in Manikganj and Dhaka.",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#000000",
  "theme_color": "#000000",
  "icons": [
    { "src": "/favicon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any maskable" },
    { "src": "/favicon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable" }
  ]
}
"""
    (PUBLIC / "site.webmanifest").write_text(manifest, encoding="utf-8")

    print("Generated favicon set, site.webmanifest and og-image.jpg in public/")


if __name__ == "__main__":
    main()

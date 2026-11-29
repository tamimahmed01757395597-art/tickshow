"""Generate TickShow favicon sizes and the local Open Graph image.

Run from the repository root:
    python scripts/generate-brand-images.py

Only Pillow is required. Generated files are committed so the Vite build does
not depend on Python or on this script at deploy time.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"

BLACK = "#000000"
LIME = "#a9dd36"
CREAM = "#fffdf6"


def font_path(bold: bool = True) -> str | None:
    candidates = [
        r"C:\Windows\Fonts\arialbd.ttf" if bold else r"C:\Windows\Fonts\arial.ttf",
        r"C:\Windows\Fonts\segoeuib.ttf" if bold else r"C:\Windows\Fonts\segoeui.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
        if bold
        else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for candidate in candidates:
        if Path(candidate).exists():
            return candidate
    return None


def load_font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    path = font_path(bold)
    if path:
        return ImageFont.truetype(path, size)
    return ImageFont.load_default(size=size)


def rounded(draw: ImageDraw.ImageDraw, box, fill, radius: int):
    draw.rounded_rectangle(box, radius=radius, fill=fill)


def draw_ticket(draw: ImageDraw.ImageDraw, box, accent: str, ink: str, notch: int, label: str | None = None):
    x0, y0, x1, y1 = box
    radius = max(4, int((y1 - y0) * 0.12))
    rounded(draw, box, accent, radius)
    mid_y = (y0 + y1) / 2
    draw.ellipse((x0 - notch, mid_y - notch, x0 + notch, mid_y + notch), fill=ink)
    draw.ellipse((x1 - notch, mid_y - notch, x1 + notch, mid_y + notch), fill=ink)
    if label:
        font = load_font(int((y1 - y0) * 0.42), bold=True)
        left, top, right, bottom = draw.textbbox((0, 0), label, font=font)
        draw.text(
            ((x0 + x1 - (right - left)) / 2, (y0 + y1 - (bottom - top)) / 2 - top),
            label,
            font=font,
            fill=ink,
        )


def make_icon(size: int) -> Image.Image:
    image = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    rounded(draw, (0, 0, size - 1, size - 1), BLACK, max(2, int(size * 0.22)))
    draw_ticket(
        draw,
        (int(size * 0.18), int(size * 0.28), int(size * 0.82), int(size * 0.72)),
        LIME,
        BLACK,
        max(1, int(size * 0.055)),
        "T" if size >= 48 else None,
    )
    return image


def make_open_graph() -> Image.Image:
    width, height = 1200, 630
    image = Image.new("RGB", (width, height), BLACK)
    draw = ImageDraw.Draw(image)

    draw.rectangle((0, 0, 14, height), fill=LIME)
    draw.rectangle((0, 0, width, 14), fill=LIME)

    draw.text((58, 58), "TICKSHOW / LIVE EVENTS", font=load_font(34), fill=LIME)

    headline = "Your city.\nYour events.\nYour moments."
    draw.multiline_text((58, 142), headline, font=load_font(84), fill=CREAM, spacing=10)
    draw.text((62, 548), "Manikganj · Dhaka, Bangladesh", font=load_font(30, bold=False), fill=CREAM)

    draw_ticket(
        draw,
        (800, 118, 1130, 492),
        LIME,
        BLACK,
        20,
        "TS",
    )
    draw.text((866, 382), "ADMIT ONE", font=load_font(26), fill=BLACK)
    draw.rectangle((800, 118, 1130, 492), outline=CREAM, width=4)

    return image


def main() -> None:
    PUBLIC.mkdir(parents=True, exist_ok=True)

    for size in (16, 32, 48, 180, 192, 512):
        make_icon(size).save(PUBLIC / f"favicon-{size}.png", optimize=True)

    make_icon(48).save(
        PUBLIC / "favicon.ico",
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
    )

    make_open_graph().save(PUBLIC / "og-image.jpg", format="JPEG", quality=88, optimize=True, progressive=True)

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

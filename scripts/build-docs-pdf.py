"""Render a Markdown document to PDF with the TickShow documentation style.

Requires:
    python -m pip install markdown xhtml2pdf

Run from the repository root:
    python scripts/build-docs-pdf.py
    python scripts/build-docs-pdf.py --source OVERVIEW.md --output OVERVIEW.pdf
"""

from __future__ import annotations

import argparse
import os
import shutil
from pathlib import Path

import markdown
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from xhtml2pdf import pisa

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "PROJECT_DOCUMENTATION.md"
OUTPUT = ROOT / "PROJECT_DOCUMENTATION.pdf"


def find_unicode_font() -> Path | None:
    """Find a Unicode-capable font so ৳, arrows and em dashes render."""
    candidates = [
        Path(r"C:\Windows\Fonts\ARIALUNI.TTF"),
        Path(r"C:\Windows\Fonts\arial.ttf"),
    ]
    return next((path for path in candidates if path.exists()), None)


def register_fonts(font_path: Path | None) -> None:
    if font_path is None:
        return

    if "DocUnicode" not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont("DocUnicode", str(font_path)))
    if "DocUnicode-Bold" not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont("DocUnicode-Bold", str(font_path)))


CSS = """
@page {
  size: A4;
  margin: 18mm 16mm 20mm 16mm;
  @bottom-center {
    content: counter(page) " / " counter(pages);
    font-family: DocUnicode;
    font-size: 8pt;
    color: #777777;
  }
}

body {
  font-family: DocUnicode;
  font-size: 9.5pt;
  line-height: 1.48;
  color: #1d2421;
}

h1 {
  font-family: DocUnicode-Bold;
  font-size: 23pt;
  color: #10291c;
  margin: 0 0 4mm 0;
  padding-bottom: 3mm;
  border-bottom: 2px solid #a9dd36;
}

h2 {
  font-family: DocUnicode-Bold;
  font-size: 15pt;
  color: #17432b;
  margin-top: 9mm;
  margin-bottom: 3mm;
  border-bottom: 1px solid #d8e6cd;
  padding-bottom: 1.5mm;
}

h3 {
  font-family: DocUnicode-Bold;
  font-size: 11.5pt;
  color: #26623c;
  margin-top: 6mm;
  margin-bottom: 2mm;
}

h4 {
  font-family: DocUnicode-Bold;
  font-size: 10pt;
  color: #26623c;
  margin-top: 4mm;
  margin-bottom: 1.5mm;
}

p, li {
  orphans: 2;
  widows: 2;
}

ul, ol {
  margin-top: 1.5mm;
  margin-bottom: 2.5mm;
}

a {
  color: #1c6b3a;
  text-decoration: none;
}

code {
  font-family: DocUnicode;
  font-size: 8.2pt;
  background-color: #f1f4ef;
  color: #17311f;
}

pre {
  font-family: DocUnicode;
  font-size: 7.8pt;
  line-height: 1.32;
  background-color: #f4f6f2;
  border-left: 2px solid #a9dd36;
  padding: 3mm;
  margin: 2mm 0 4mm 0;
  white-space: pre-wrap;
}

table {
  width: 100%;
  border-collapse: collapse;
  margin: 2mm 0 4mm 0;
  font-size: 8.3pt;
}

th {
  background-color: #eaf4dc;
  color: #12301f;
  text-align: left;
  font-family: DocUnicode-Bold;
  border: 0.5px solid #b9cbb0;
  padding: 1.8mm 2mm;
}

td {
  border: 0.5px solid #d5ddd2;
  padding: 1.6mm 2mm;
  vertical-align: top;
}

tr {
  page-break-inside: avoid;
}

blockquote {
  border-left: 2px solid #a9dd36;
  margin-left: 0;
  padding-left: 4mm;
  color: #4a554e;
}

hr {
  border: none;
  border-top: 1px solid #dde5da;
  margin: 5mm 0;
}
"""


def build(source: Path, output: Path) -> None:
    markdown_text = source.read_text(encoding="utf-8")
    html_body = markdown.markdown(
        markdown_text,
        extensions=[
            "tables",
            "fenced_code",
            "sane_lists",
            "attr_list",
            "codehilite",
        ],
        extension_configs={"codehilite": {"guess_lang": False}},
    )

    font_path = find_unicode_font()
    font_face = ""
    if font_path is not None:
        # xhtml2pdf only reads files inside the working directory, so stage a
        # copy of the system font in the ignored .firecrawl folder.
        staging_dir = ROOT / ".firecrawl"
        staging_dir.mkdir(exist_ok=True)
        staged_font = staging_dir / "DocUnicode.ttf"
        shutil.copy2(font_path, staged_font)
        font_face = """
@font-face {
  font-family: DocUnicode;
  src: url(".firecrawl/DocUnicode.ttf");
}
@font-face {
  font-family: DocUnicode-Bold;
  src: url(".firecrawl/DocUnicode.ttf");
}
"""

    html = f"""<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>{font_face}{CSS}</style>
</head>
<body>
{html_body}
</body>
</html>
"""

    output.parent.mkdir(parents=True, exist_ok=True)
    register_fonts(font_path)
    with output.open("wb") as target:
        result = pisa.CreatePDF(html, dest=target, encoding="utf-8")

    if result.err:
        raise SystemExit(f"PDF generation failed with {result.err} error(s)")

    size_kb = output.stat().st_size / 1024
    try:
        label = output.relative_to(ROOT)
    except ValueError:
        label = output
    print(f"Wrote {label} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    os.chdir(ROOT)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=SOURCE, help="Markdown source file")
    parser.add_argument("--output", type=Path, default=OUTPUT, help="PDF output file")
    args = parser.parse_args()
    build(args.source.resolve(), args.output.resolve())

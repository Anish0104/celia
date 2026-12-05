"""Draw shared/fixtures/check_demo.png: an obviously fake demo check matching check_demo.json.

    python -m server.reader.make_check_demo

No real bank, no account or routing numbers: the bottom line says SAMPLE in place of the digits.
"""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parents[2] / "shared" / "fixtures" / "check_demo.png"


def _font(size: int, bold: bool = False):
    names = (["Arial Bold.ttf", "DejaVuSans-Bold.ttf"] if bold else ["Arial.ttf", "DejaVuSans.ttf"])
    for base in ("/System/Library/Fonts/Supplemental/", "/Library/Fonts/", "/usr/share/fonts/truetype/dejavu/", ""):
        for n in names:
            try:
                return ImageFont.truetype(base + n, size)
            except OSError:
                continue
    return ImageFont.load_default(size)


def draw(out: Path = OUT) -> Path:
    W, H = 1500, 660
    img = Image.new("RGB", (W, H), (236, 244, 238))
    d = ImageDraw.Draw(img)
    for y in range(0, H, 6):  # faint guilloche-style lines
        d.line([(0, y), (W, y)], fill=(226, 238, 230))
    d.rectangle([10, 10, W - 10, H - 10], outline=(60, 90, 70), width=4)
    # watermark
    wm = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(wm).text((180, 250), "SAMPLE - NOT A REAL CHECK", font=_font(84, True), fill=(200, 60, 60, 60))
    img.paste(wm.rotate(8, center=(W // 2, H // 2)), (0, 0), wm.rotate(8, center=(W // 2, H // 2)))

    dark = (25, 35, 30)
    d.text((50, 40), "Acme Corp", font=_font(40, True), fill=dark)
    d.text((50, 90), "100 Example Street, Demo City", font=_font(24), fill=dark)
    d.text((1280, 40), "0187", font=_font(40, True), fill=dark)
    d.text((1010, 130), "Date", font=_font(26), fill=dark)
    d.text((1090, 118), "12/20/2026", font=_font(38), fill=(20, 40, 120))
    d.line([(1085, 165), (1430, 165)], fill=dark, width=2)

    d.text((50, 220), "PAY TO THE", font=_font(22), fill=dark)
    d.text((50, 246), "ORDER OF", font=_font(22), fill=dark)
    d.text((200, 222), "Your Company Inc", font=_font(42), fill=(20, 40, 120))
    d.line([(190, 280), (1150, 280)], fill=dark, width=2)
    d.rectangle([1180, 215, 1440, 285], outline=dark, width=3)
    d.text((1195, 228), "$ 32,000.00", font=_font(38, True), fill=(20, 40, 120))

    d.text((60, 320), "Thirty-two thousand and 00/100", font=_font(38), fill=(20, 40, 120))
    d.line([(50, 370), (1300, 370)], fill=dark, width=2)
    d.text((1310, 335), "DOLLARS", font=_font(24), fill=dark)

    d.text((50, 420), "DEMO BANK (fictional)", font=_font(26, True), fill=dark)
    d.text((50, 490), "MEMO", font=_font(24), fill=dark)
    d.text((150, 478), "Invoice INV-4471", font=_font(36), fill=(20, 40, 120))
    d.line([(140, 525), (700, 525)], fill=dark, width=2)
    d.text((900, 470), "D. Example", font=_font(40), fill=(20, 40, 120))
    d.line([(880, 525), (1430, 525)], fill=dark, width=2)

    d.text((50, 580), "SAMPLE  SAMPLE  SAMPLE   (demo check: no account or routing number)",
           font=_font(28), fill=(90, 90, 90))
    out.parent.mkdir(parents=True, exist_ok=True)
    img.save(out, "PNG", optimize=True)
    return out


if __name__ == "__main__":
    print(draw())

"""Generate required PNG PWA compatibility icons from the provisional mark."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1] / "public"
OUT = ROOT / "icons"
FONT_CANDIDATES = [
    Path("C:/Windows/Fonts/arialbd.ttf"),
    Path("C:/Windows/Fonts/segoeuib.ttf"),
    Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
]
FONT = next((path for path in FONT_CANDIDATES if path.exists()), None)


def render(size: int, maskable: bool = False) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), "#0B0B0B")
    draw = ImageDraw.Draw(canvas)
    margin = 0 if maskable else round(size * 0.075)
    corner = round(size * 0.23)
    draw.rounded_rectangle((margin, margin, size - margin, size - margin), radius=corner, fill="#101010")
    font = ImageFont.truetype(str(FONT), round(size * 0.48)) if FONT else ImageFont.load_default()
    mark = "ee"
    box = draw.textbbox((0, 0), mark, font=font, stroke_width=0)
    width, height = box[2] - box[0], box[3] - box[1]
    origin = ((size - width) / 2 - box[0], (size - height) / 2 - box[1] - size * 0.025)
    draw.text(origin, mark, font=font, fill="#F2C053", stroke_width=max(1, round(size * 0.008)), stroke_fill="#F2C053")
    y = round(size * 0.51)
    draw.rounded_rectangle((round(size * 0.27), y, round(size * 0.73), y + max(2, round(size * 0.014))), radius=max(1, size // 100), fill="#F2C053")
    return canvas.convert("RGB")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    render(192).save(OUT / "deelow-192.png", optimize=True)
    render(512).save(OUT / "deelow-512.png", optimize=True)
    render(512, maskable=True).save(OUT / "deelow-maskable-512.png", optimize=True)
    render(180).save(ROOT / "apple-touch-icon.png", optimize=True)


if __name__ == "__main__":
    main()

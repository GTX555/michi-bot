from pathlib import Path
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps

ROOT = Path(r"c:\dev\Michi_Bot")
SRC = ROOT / "src" / "assets" / "michi" / "source.jpg"
OUT_DIR = ROOT / "src" / "assets" / "michi"
ICON_OUT = ROOT / "src-tauri" / "icons" / "app-icon.png"
PREVIEW_OUT = Path(
    r"C:\Users\luis-\.gemini\antigravity\brain\cd38f77a-0aa2-4e08-8626-dae6a9ad5a55\scratch\michi-variants-preview.png"
)

AVATAR_SIZE = 256
ICON_SIZE = 1024


def load_base(size: int = AVATAR_SIZE) -> Image.Image:
    im = Image.open(SRC).convert("RGB")
    # Slight clean crop to frame Michi's portrait tighter and crop out ceiling hook distraction
    w, h = im.size
    crop_box = (int(w * 0.06), int(h * 0.06), int(w * 0.94), int(h * 0.94))
    im = im.crop(crop_box)
    return im.resize((size, size), Image.Resampling.LANCZOS)


def make_app_icon(base_1024: Image.Image) -> Image.Image:
    size = ICON_SIZE
    # Subtle studio vignette around edges
    vignette = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    vdraw = ImageDraw.Draw(vignette)
    for i in range(0, 140, 4):
        alpha = int((140 - i) * 0.55)
        vdraw.rectangle([i, i, size - i, size - i], outline=(8, 8, 12, alpha), width=4)

    img = base_1024.convert("RGBA")
    img = Image.alpha_composite(img, vignette)

    # Rounded squircle alpha mask
    mask = Image.new("L", (size, size), 0)
    mdraw = ImageDraw.Draw(mask)
    pad = int(size * 0.04)
    radius = int(size * 0.22)
    mdraw.rounded_rectangle([pad, pad, size - pad, size - pad], radius=radius, fill=255)

    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)

    # Crisp subtle 1px border rim
    rim = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    rdraw = ImageDraw.Draw(rim)
    rdraw.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=radius,
        outline=(255, 255, 255, 42),
        width=8,
    )
    out = Image.alpha_composite(out, rim)
    return out


def variant_classic(base: Image.Image) -> Image.Image:
    im = ImageEnhance.Contrast(base).enhance(1.06)
    im = ImageEnhance.Sharpness(im).enhance(1.12)
    return im.convert("RGBA")


def variant_noir(base: Image.Image) -> Image.Image:
    gray = ImageOps.grayscale(base)
    gray = ImageEnhance.Contrast(gray).enhance(1.16)
    gray = ImageEnhance.Brightness(gray).enhance(0.96)
    return gray.convert("RGBA")


def variant_shades(base: Image.Image) -> Image.Image:
    s = AVATAR_SIZE * 2
    im = base.resize((s, s), Image.Resampling.LANCZOS).convert("RGBA")
    overlay = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    left_lens = [int(s * 0.335), int(s * 0.338), int(s * 0.485), int(s * 0.418)]
    right_lens = [int(s * 0.525), int(s * 0.338), int(s * 0.675), int(s * 0.418)]

    d.line(
        [(int(s * 0.29), int(s * 0.362)), (left_lens[0], int(s * 0.365))],
        fill=(14, 14, 18, 255),
        width=9,
    )
    d.line(
        [(right_lens[2], int(s * 0.365)), (int(s * 0.72), int(s * 0.362))],
        fill=(14, 14, 18, 255),
        width=9,
    )
    d.rectangle(
        [int(s * 0.478), int(s * 0.348), int(s * 0.532), int(s * 0.368)],
        fill=(14, 14, 18, 255),
    )

    d.rounded_rectangle(left_lens, radius=12, fill=(10, 10, 14, 250), outline=(55, 55, 65, 255), width=4)
    d.rounded_rectangle(right_lens, radius=12, fill=(10, 10, 14, 250), outline=(55, 55, 65, 255), width=4)

    d.line(
        [(int(s * 0.358), int(s * 0.354)), (int(s * 0.39), int(s * 0.402))],
        fill=(255, 255, 255, 130),
        width=5,
    )
    d.line(
        [(int(s * 0.548), int(s * 0.354)), (int(s * 0.58), int(s * 0.402))],
        fill=(255, 255, 255, 130),
        width=5,
    )

    out = Image.alpha_composite(im, overlay)
    return out.resize((AVATAR_SIZE, AVATAR_SIZE), Image.Resampling.LANCZOS)


def variant_pixel(base: Image.Image) -> Image.Image:
    small = base.resize((32, 32), Image.Resampling.BILINEAR)
    quant = small.quantize(colors=24, method=Image.Quantize.MEDIANCUT).convert("RGB")
    return quant.resize((AVATAR_SIZE, AVATAR_SIZE), Image.Resampling.NEAREST).convert("RGBA")


def variant_coder(base: Image.Image) -> Image.Image:
    s = AVATAR_SIZE * 2
    im = base.resize((s, s), Image.Resampling.LANCZOS).convert("RGBA")
    overlay = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    d.arc(
        [int(s * 0.24), int(s * 0.05), int(s * 0.75), int(s * 0.60)],
        start=186,
        end=354,
        fill=(22, 22, 28, 255),
        width=22,
    )
    d.arc(
        [int(s * 0.252), int(s * 0.062), int(s * 0.738), int(s * 0.588)],
        start=192,
        end=348,
        fill=(140, 140, 155, 140),
        width=4,
    )

    left_cup = [int(s * 0.205), int(s * 0.34), int(s * 0.285), int(s * 0.525)]
    right_cup = [int(s * 0.705), int(s * 0.34), int(s * 0.785), int(s * 0.525)]
    d.rounded_rectangle(left_cup, radius=20, fill=(18, 18, 24, 255), outline=(72, 72, 86, 255), width=4)
    d.rounded_rectangle(right_cup, radius=20, fill=(18, 18, 24, 255), outline=(72, 72, 86, 255), width=4)

    d.rounded_rectangle(
        [int(s * 0.22), int(s * 0.38), int(s * 0.255), int(s * 0.485)],
        radius=10,
        fill=(48, 48, 58, 255),
    )
    d.rounded_rectangle(
        [int(s * 0.735), int(s * 0.38), int(s * 0.77), int(s * 0.485)],
        radius=10,
        fill=(48, 48, 58, 255),
    )

    out = Image.alpha_composite(im, overlay)
    return out.resize((AVATAR_SIZE, AVATAR_SIZE), Image.Resampling.LANCZOS)


def variant_boss(base: Image.Image) -> Image.Image:
    s = AVATAR_SIZE * 2
    im = base.resize((s, s), Image.Resampling.LANCZOS).convert("RGBA")
    overlay = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    pts = [
        (int(s * 0.37), int(s * 0.148)),
        (int(s * 0.355), int(s * 0.04)),
        (int(s * 0.435), int(s * 0.098)),
        (int(s * 0.50), int(s * 0.024)),
        (int(s * 0.565), int(s * 0.098)),
        (int(s * 0.645), int(s * 0.04)),
        (int(s * 0.63), int(s * 0.148)),
    ]
    d.polygon(pts, fill=(214, 186, 122, 252), outline=(45, 36, 18, 220))
    d.rectangle(
        [int(s * 0.37), int(s * 0.132), int(s * 0.63), int(s * 0.156)],
        fill=(182, 152, 86, 255),
    )
    for cx, cy in [(0.355, 0.04), (0.50, 0.024), (0.645, 0.04)]:
        r = 6
        d.ellipse([int(s * cx) - r, int(s * cy) - r, int(s * cx) + r, int(s * cy) + r], fill=(248, 232, 178, 255))

    out = Image.alpha_composite(im, overlay)
    return out.resize((AVATAR_SIZE, AVATAR_SIZE), Image.Resampling.LANCZOS)


def variant_sketch(base: Image.Image) -> Image.Image:
    gray = ImageOps.grayscale(base)
    edges = gray.filter(ImageFilter.FIND_EDGES)
    edges = ImageOps.invert(edges)
    poster = ImageOps.posterize(gray, 3)
    blended = Image.blend(poster, edges, 0.32)
    blended = ImageEnhance.Contrast(blended).enhance(1.35)
    return blended.convert("RGBA")


def variant_film(base: Image.Image) -> Image.Image:
    gray = ImageOps.grayscale(base)
    # Subtle warm silver gelatin tint
    sepia = ImageOps.colorize(gray, black="#121110", white="#F2ECE4")
    sepia = ImageEnhance.Contrast(sepia).enhance(1.15)
    return sepia.convert("RGBA")


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    ICON_OUT.parent.mkdir(parents=True, exist_ok=True)
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)

    base = load_base(AVATAR_SIZE)
    base_1024 = load_base(ICON_SIZE)

    app_icon = make_app_icon(base_1024)
    app_icon.save(ICON_OUT, "PNG")

    variants = [
        ("classic", variant_classic(base)),
        ("noir", variant_noir(base)),
        ("shades", variant_shades(base)),
        ("pixel", variant_pixel(base)),
        ("coder", variant_coder(base)),
        ("boss", variant_boss(base)),
        ("sketch", variant_sketch(base)),
        ("film", variant_film(base)),
    ]

    for name, img in variants:
        img.save(OUT_DIR / f"{name}.png", "PNG")

    # Build 4x2 contact sheet preview
    cell_w, cell_h = 280, 310
    sheet = Image.new("RGB", (cell_w * 4, cell_h * 2), (16, 16, 20))
    draw = ImageDraw.Draw(sheet)
    for idx, (name, img) in enumerate(variants):
        col = idx % 4
        row = idx // 4
        x0 = col * cell_w + 12
        y0 = row * cell_h + 12
        sheet.paste(img.convert("RGB"), (x0, y0))
        draw.text((x0 + 4, y0 + 264), name, fill=(235, 235, 240))
    sheet.save(PREVIEW_OUT, "PNG")
    print(f"Generated app icon + {len(variants)} Michi variants. Preview: {PREVIEW_OUT}")


if __name__ == "__main__":
    main()

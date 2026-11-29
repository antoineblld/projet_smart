#!/usr/bin/env python3
"""Refait toutes les icônes de Tableau à partir de assets/icon.svg et assets/icon-maskable.svg.

Usage : npm run icons      (macOS : qlmanage ; Python : Pillow et numpy)

qlmanage dessine toujours sur un fond blanc. On dessine donc aussi sur un fond noir :
la différence entre les deux images donne la transparence exacte (coins arrondis, ombre
douce). Sans ça, l'icône garde des coins blancs et apparaît comme un carré blanc dans le Dock.
"""

import pathlib
import subprocess
import tempfile

import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
SIZE = 1024


def render(svg: str, tmp: pathlib.Path, name: str) -> Image.Image:
    src = tmp / f"{name}.svg"
    src.write_text(svg, encoding="utf-8")
    subprocess.run(["qlmanage", "-t", "-s", str(SIZE), "-o", str(tmp), str(src)], check=True, capture_output=True)
    return Image.open(tmp / f"{name}.svg.png").convert("RGB")


def with_transparency(svg: str, tmp: pathlib.Path) -> Image.Image:
    white = np.asarray(render(svg, tmp, "blanc"), dtype=np.float64)
    on_black = svg.replace("<defs>", f'<rect width="{SIZE}" height="{SIZE}" fill="#000000"/>\n  <defs>', 1)
    black = np.asarray(render(on_black, tmp, "noir"), dtype=np.float64)
    alpha = np.clip(255 - (white - black).mean(axis=2), 0, 255)
    a = alpha[..., None] / 255
    color = np.clip(np.where(a > 0.002, black / np.maximum(a, 1e-6), 0), 0, 255)
    return Image.fromarray(np.dstack([color, alpha]).round().astype(np.uint8))


def shrink(img: Image.Image, size: int) -> Image.Image:
    # en couleurs « prémultipliées » : pas de liseré sombre au bord des zones transparentes
    return img.convert("RGBa").resize((size, size), Image.LANCZOS).convert("RGBA")


def main() -> None:
    with tempfile.TemporaryDirectory() as t:
        tmp = pathlib.Path(t)
        icon = with_transparency((ROOT / "assets/icon.svg").read_text(encoding="utf-8"), tmp)
        icon.save(ROOT / "assets/icon.png", optimize=True)
        shrink(icon, 512).save(ROOT / "public/icon-512.png", optimize=True)
        shrink(icon, 192).save(ROOT / "public/icon-192.png", optimize=True)

        # Plein cadre : le téléphone découpe lui-même la forme (rond, carré arrondi…)
        full = render((ROOT / "assets/icon-maskable.svg").read_text(encoding="utf-8"), tmp, "plein")
        full.save(ROOT / "assets/icon-maskable.png", optimize=True)
        full.resize((512, 512), Image.LANCZOS).save(ROOT / "public/icon-maskable-512.png", optimize=True)
        full.resize((180, 180), Image.LANCZOS).save(ROOT / "public/apple-touch-icon.png", optimize=True)
    print("✓ Icônes refaites. Pour l'icône de Tableau.app : npm run app")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Cut one item's sprite out of the Tibia client's assets, as a PNG cropped to what's drawn.

The client keeps its appearances in a protobuf file and its sprites in LZMA-packed BMP sheets
(`catalog-content.json` lists both). This reads an object's first frame group, takes the sprite
at `index` (an item hung on a wall has one per orientation), and writes it unscaled: the site
scales sprites up by whole multiples itself.

Usage (from apps/web):
  python3 scripts/item-sprite.py <client assets dir> <item id> <index> <out.png>

  e.g. the Demon Trophy hung facing down, for the Tibiadrome card:
  python3 scripts/item-sprite.py \
    ~/Library/Application\\ Support/CipSoft\\ GmbH/Tibia/packages/Tibia.app/Contents/Resources/assets \
    7393 1 public/images/demon-trophy.png
"""
from __future__ import annotations

import io
import json
import lzma
import sys
from pathlib import Path

from PIL import Image

# Sheet tile size by `spritetype`.
TILE = {0: (32, 32), 1: (32, 64), 2: (64, 32), 3: (64, 64)}


def varint(b: bytes, i: int) -> tuple[int, int]:
    r = s = 0
    while True:
        c = b[i]
        i += 1
        r |= (c & 0x7F) << s
        s += 7
        if c < 0x80:
            return r, i


def fields(b: bytes):
    """(field, wire type, value) of a protobuf message, without a schema."""
    i = 0
    while i < len(b):
        k, i = varint(b, i)
        f, w = k >> 3, k & 7
        if w == 0:
            v, i = varint(b, i)
        elif w == 2:
            n, i = varint(b, i)
            v, i = b[i : i + n], i + n
        elif w == 5:
            v, i = b[i : i + 4], i + 4
        elif w == 1:
            v, i = b[i : i + 8], i + 8
        else:
            raise ValueError(f"wire type {w}")
        yield f, w, v


def sprite_ids(appearances: bytes, item: int) -> list[int]:
    """The sprite ids of an object's first frame group (Appearances.object → frame_group → sprite_info)."""
    for f, _, obj in fields(appearances):
        if f != 1:
            continue
        if next((v for g, _, v in fields(obj) if g == 1), None) != item:
            continue
        group = next(v for g, _, v in fields(obj) if g == 2)
        info = next(v for g, _, v in fields(group) if g == 3)
        ids: list[int] = []
        for h, w, v in fields(info):
            if h != 5:
                continue
            if w == 2:  # packed
                j = 0
                while j < len(v):
                    s, j = varint(v, j)
                    ids.append(s)
            else:
                ids.append(v)
        return ids
    raise SystemExit(f"no object {item} in the appearances")


def sheet_image(path: Path) -> Image.Image:
    """A CIP sprite sheet: zero padding, a 5-byte signature, the packed size, then raw LZMA1."""
    raw = path.read_bytes()
    i = 0
    while raw[i] == 0:
        i += 1
    _, i = varint(raw, i + 5)
    props, dict_size = raw[i], int.from_bytes(raw[i + 1 : i + 5], "little")
    i += 5 + 8  # props, dictionary size, then an uncompressed size the client doesn't fill in
    lc, rest = props % 9, props // 9
    bmp = lzma.decompress(
        raw[i:],
        format=lzma.FORMAT_RAW,
        filters=[{"id": lzma.FILTER_LZMA1, "dict_size": dict_size, "lc": lc, "lp": rest % 5, "pb": rest // 5}],
    )
    return Image.open(io.BytesIO(bmp)).convert("RGBA")


def main() -> None:
    assets, item, index, out = Path(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), Path(sys.argv[4])
    catalog = json.loads((assets / "catalog-content.json").read_text())
    appearances = next(x for x in catalog if x["type"] == "appearances")
    sid = sprite_ids((assets / appearances["file"]).read_bytes(), item)[index]
    sheet = next(x for x in catalog if x["type"] == "sprite" and x["firstspriteid"] <= sid <= x["lastspriteid"])
    img = sheet_image(assets / sheet["file"])
    tw, th = TILE[sheet["spritetype"]]
    cols, k = img.width // tw, sid - sheet["firstspriteid"]
    tile = img.crop(((k % cols) * tw, (k // cols) * th, (k % cols + 1) * tw, (k // cols + 1) * th))
    box = tile.getbbox()
    (tile.crop(box) if box else tile).save(out)
    print(f"{out}: item {item} sprite {sid}, {tile.crop(box).size if box else tile.size}")


if __name__ == "__main__":
    main()

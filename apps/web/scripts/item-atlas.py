#!/usr/bin/env python3
"""Pack every loot item's picture into one atlas, for the Cyclopedia-style loot grid (EntryDetails).

Reads the loot names in `public/data/monsters.json` (TibiaWiki's item names), finds each in the
Tibia client's appearances by name (case-insensitive; a trailing wiki parenthetical such as
"(Item)" is dropped when the full name isn't there), and draws the object's first sprite, the one
the client shows for a single item, into a 32×32 cell (larger sprites are scaled down to fit).
When several objects share a name, a market item wins, then one you can pick up, then the lowest id.

Writes:
  public/items/atlas.webp   cells (lossless WebP, half the PNG) of `size`×`size`, `cols` per row
  public/items/index.json   {"size": 32, "cols": n, "items": {"<lowercase wiki name>": cell}}

Usage (from apps/web, after `bun run site:data` so monsters.json exists):
  python3 scripts/item-atlas.py \
    ~/Library/Application\\ Support/CipSoft\\ GmbH/Tibia/packages/Tibia.app/Contents/Resources/assets
"""
from __future__ import annotations

import importlib.util
import json
import re
import sys
from pathlib import Path

from PIL import Image

WEB = Path(__file__).resolve().parent.parent
MONSTERS = WEB / "public/data/monsters.json"
DEST = WEB / "public/items"
SIZE = 32
COLS = 48

# The sprite reading lives in item-sprite.py (a hyphenated name, so loaded by path).
_spec = importlib.util.spec_from_file_location("item_sprite", Path(__file__).with_name("item-sprite.py"))
sprite = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(sprite)  # type: ignore[union-attr]

# AppearanceFlags field numbers (appearances.proto).
FLAG_TAKE = 18
FLAG_MARKET = 36


def objects(appearances: bytes):
    """(id, lowercase name, first sprite id, rank) for each named object; lower rank wins a name."""
    for f, _, obj in sprite.fields(appearances):
        if f != 1:
            continue
        oid = name = first = None
        flags: set[int] = set()
        for g, w, v in sprite.fields(obj):
            if g == 1:
                oid = v
            elif g == 4 and w == 2:
                name = v.decode("utf8", "replace").strip().lower()
            elif g == 3 and w == 2:
                flags = {h for h, _, _ in sprite.fields(v)}
            elif g == 2 and w == 2 and first is None:
                info = next((x for h, _, x in sprite.fields(v) if h == 3), None)
                if info is not None:
                    for h, hw, x in sprite.fields(info):
                        if h == 5:
                            first = sprite.varint(x, 0)[0] if hw == 2 else x
                            break
        if oid is None or not name or first is None:
            continue
        rank = 0 if FLAG_MARKET in flags else 1 if FLAG_TAKE in flags else 2
        yield oid, name, first, rank


def main() -> None:
    assets = Path(sys.argv[1])
    catalog = json.loads((assets / "catalog-content.json").read_text())
    app = next(x for x in catalog if x["type"] == "appearances")
    best: dict[str, tuple[int, int, int]] = {}  # name -> (rank, id, sprite)
    for oid, name, first, rank in objects((assets / app["file"]).read_bytes()):
        if name not in best or (rank, oid) < best[name][:2]:
            best[name] = (rank, oid, first)

    loot = sorted({n for m in json.loads(MONSTERS.read_text()).values() for n, _ in m.get("loot", [])})
    picked: dict[str, int] = {}
    missing: list[str] = []
    for n in loot:
        key = n.lower()
        hit = best.get(key) or best.get(re.sub(r"\s*\([^)]*\)$", "", key))
        if hit:
            picked[key] = hit[2]
        else:
            missing.append(n)

    sheets = [x for x in catalog if x["type"] == "sprite"]
    cache: dict[str, Image.Image] = {}

    def tile(sid: int) -> Image.Image:
        sheet = next(x for x in sheets if x["firstspriteid"] <= sid <= x["lastspriteid"])
        if sheet["file"] not in cache:
            cache[sheet["file"]] = sprite.sheet_image(assets / sheet["file"])
        img = cache[sheet["file"]]
        tw, th = sprite.TILE[sheet["spritetype"]]
        cols, k = img.width // tw, sid - sheet["firstspriteid"]
        return img.crop(((k % cols) * tw, (k // cols) * th, (k % cols + 1) * tw, (k // cols + 1) * th))

    names = sorted(picked)
    rows = (len(names) + COLS - 1) // COLS
    atlas = Image.new("RGBA", (COLS * SIZE, rows * SIZE))
    for i, name in enumerate(names):
        t = tile(picked[name])
        if t.width > SIZE or t.height > SIZE:
            # A large item: scale what's drawn down to the cell.
            box = t.getbbox()
            t = t.crop(box) if box else t
            t.thumbnail((SIZE, SIZE), Image.LANCZOS)
        # Sprites sit in the bottom-right of their tile, as the client draws them.
        x, y = (i % COLS) * SIZE + SIZE - t.width, (i // COLS) * SIZE + SIZE - t.height
        atlas.alpha_composite(t, (x, y))

    DEST.mkdir(parents=True, exist_ok=True)
    atlas.save(DEST / "atlas.webp", lossless=True, method=6)
    index = {"size": SIZE, "cols": COLS, "items": {n: i for i, n in enumerate(names)}}
    (DEST / "index.json").write_text(json.dumps(index, separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"{len(names)} items, {len(missing)} not in the client: {', '.join(missing[:20])}{' …' if len(missing) > 20 else ''}")


if __name__ == "__main__":
    main()

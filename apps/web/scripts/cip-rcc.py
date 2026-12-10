#!/usr/bin/env python3
"""Copy the Tibia client's interface graphics we use out of `graphics_resources.rcc`, keeping the
client's own paths.

The RCC is a Qt resource bundle: the client's interface graphics (skins, Cyclopedia and Bosstiary
icons, cursors, tutorial art), about a thousand files under paths like `images/indicator_soulcore.png`
(`:/images/indicator_soulcore.png` in the client). Game sprites are not in it; they come from the
appearances and sprite sheets (see `outfit-sprites.py`).

  scripts/cip-rcc-keep.txt        what we keep: one RCC path or glob per line (`images/icon-*.png`)
  public/<rcc path>               each kept file, byte for byte, at its RCC path
  scripts/generated/cip-rcc.json  client version, RCC hash, and a hash per kept file

A few icons the client only has inside bigger images are cut out of them (`DERIVED`, below; needs
Pillow): written to public/images/derived/ and hashed in the manifest like the rest.

To use another file, add its path (or a glob) to the keep list and rerun. After a client update,
rerun: it reports which kept files changed and which the new RCC no longer has, and removes files
the keep list no longer matches.

Usage (from apps/web): python3 scripts/cip-rcc.py [<graphics_resources.rcc, or a Tibia client folder>]
  If omitted, searches the default official Tibia client location for your OS.
  --list prints every path in the RCC (with sizes) instead, to pick from.
"""
from __future__ import annotations

import fnmatch
import hashlib
import json
import re
import struct
import sys
import zlib
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent
KEEP = WEB / "scripts/cip-rcc-keep.txt"
DEST = WEB / "public"
MANIFEST = WEB / "scripts/generated/cip-rcc.json"

FLAG_ZLIB, FLAG_DIR, FLAG_ZSTD = 1, 2, 4

# Icons cut out of bigger client images: output path -> (RCC source, crop box (left, top, right,
# bottom), the backdrop to clear around the figure: "grey", "corner" or None to keep the crop).
DERIVED: dict[str, tuple[str, tuple[int, int, int, int], str | None]] = {
    # The hat and the horse off the hunting-task shop's outfit and mount banners (the client has no
    # small mount icon, and its outfit one is the character panel's, shared with mounts).
    "images/derived/icon-outfit.png": ("images/taskboard/backdrop_huntingtaskpoint_shop_outfit.png", (14, 4, 32, 22), "grey"),
    "images/derived/icon-mount.png": ("images/taskboard/backdrop_huntingtaskpoint_shop_Mount.png", (14, 4, 32, 22), "grey"),
    # The "!" quest flag the client shows over NPCs (cell 18 of its 11px strip).
    "images/derived/icon-quest.png": ("images/creatures/hud/flags/quests.png", (198, 0, 209, 11), None),
    # The Cyclopedia's corner marks without their orange corner: the soul core (Animus Mastery
    # unlocked) and the charm star (the creature's Echo Warden, "leader", killed).
    "images/derived/icon-animus.png": ("images/indicator_soulcore.png", (0, 0, 11, 11), "corner"),
    "images/derived/icon-echo.png": ("images/indicator_charmpoints.png", (10, 0, 20, 11), "corner"),
}


def read_rcc(data: bytes) -> dict[str, bytes]:
    """Every file in a Qt RCC (format 1-3), by path without the leading `:/`."""
    if data[:4] != b"qres":
        raise ValueError("not a Qt RCC file (no 'qres' magic)")
    version, tree, payload, names = struct.unpack(">IIII", data[4:20])
    node_size = 14 if version == 1 else 22  # format 2+ adds a last-modified stamp

    def name(offset: int) -> str:
        (length,) = struct.unpack(">H", data[names + offset : names + offset + 2])
        start = names + offset + 6  # length, then a 4-byte hash, then UTF-16 BE
        return data[start : start + 2 * length].decode("utf-16-be")

    out: dict[str, bytes] = {}

    def walk(index: int, path: str) -> None:
        at = tree + index * node_size
        name_offset, flags = struct.unpack(">IH", data[at : at + 6])
        here = f"{path}/{name(name_offset)}" if index else ""
        if flags & FLAG_DIR:
            count, first = struct.unpack(">II", data[at + 6 : at + 14])
            for k in range(count):
                walk(first + k, here)
            return
        (offset,) = struct.unpack(">I", data[at + 10 : at + 14])
        (size,) = struct.unpack(">I", data[payload + offset : payload + offset + 4])
        body = data[payload + offset + 4 : payload + offset + 4 + size]
        if flags & FLAG_ZLIB:
            body = zlib.decompress(body[4:])  # qCompress: 4-byte expected length, then zlib
        elif flags & FLAG_ZSTD:
            raise ValueError(f"{here}: zstd-compressed entries are not supported")
        out[here.lstrip("/")] = body

    walk(0, "")
    return out


def find_rcc(arg: Path) -> Path:
    if arg.is_file():
        return arg
    hits = sorted(arg.rglob("graphics_resources.rcc"))
    if not hits:
        sys.exit(f"no graphics_resources.rcc under {arg}")
    return hits[0]


def client_version(rcc: Path) -> str | None:
    """The client version the RCC came from, from the official client's package.json (or MANIFEST.json)."""
    for parent in rcc.parents:
        pkg = parent / "package.json"
        if pkg.exists():
            try:
                ver = json.loads(pkg.read_text()).get("version")
                if isinstance(ver, str) and ver:
                    return ver
            except Exception:
                pass
        manifest = parent / "MANIFEST.json"
        if manifest.exists():
            pin = json.loads(manifest.read_text()).get("pin") or {}
            if pin.get("cip_version"):
                return str(pin["cip_version"])
    return None


def keep_patterns() -> list[str]:
    lines = (l.split("#", 1)[0].strip() for l in KEEP.read_text().splitlines())
    return [l.lstrip("/") for l in lines if l]


def derive(source: bytes, box: tuple[int, int, int, int], clear: str | None) -> bytes:
    """`box` out of `source` (a PNG). With `clear`, the backdrop around the figure goes transparent,
    from the edges in: for "grey" (a banner) every greyish (unsaturated, not black) pixel, so the
    figure's black outline and everything inside it stay; for "corner" (the Cyclopedia's corner
    marks) the corner's orange and brown, its highlights, frame and black edge included. Trimmed to what's left."""
    import colorsys
    import io

    from PIL import Image

    img = Image.open(io.BytesIO(source)).convert("RGBA").crop(box)
    if clear:
        w, h = img.size
        px = img.load()

        def backdrop(x: int, y: int) -> bool:
            r, g, b, a = px[x, y]
            hue, sat, val = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if clear == "corner":
                return a == 0 or val < 0.1 or (0.03 < hue < 0.17 and sat > 0.1)
            return a == 0 or (sat < 0.45 and val > 0.1)

        todo = [(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)]
        seen: set[tuple[int, int]] = set()
        while todo:
            x, y = todo.pop()
            if (x, y) in seen or not (0 <= x < w and 0 <= y < h) or not backdrop(x, y):
                continue
            seen.add((x, y))
            todo += [(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)]
        for xy in seen:
            px[xy] = (0, 0, 0, 0)
        img = img.crop(img.getbbox())
    out = io.BytesIO()
    img.save(out, "PNG", optimize=True)
    return out.getvalue()


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:16]


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1:
        sys.exit(__doc__)
    rcc = find_rcc(Path(args[0]).resolve())
    raw = rcc.read_bytes()
    files = read_rcc(raw)
    if "--list" in sys.argv:
        for path in sorted(files):
            print(f"{len(files[path]):8d}  {path}")
        return

    patterns = keep_patterns()
    kept = {p: files[p] for p in sorted(files) if any(fnmatch.fnmatchcase(p, g) for g in patterns)}
    unmatched = [g for g in patterns if not any(fnmatch.fnmatchcase(p, g) for p in files)]
    for out, (source, box, clear) in DERIVED.items():
        if source in files:
            kept[out] = derive(files[source], box, clear)
        else:
            unmatched.append(source)

    before = json.loads(MANIFEST.read_text()).get("files", {}) if MANIFEST.exists() else {}
    hashes = {p: sha(b) for p, b in kept.items()}
    added = [p for p in hashes if p not in before]
    changed = [p for p in hashes if p in before and before[p] != hashes[p]]
    removed = [p for p in before if p not in hashes]

    for path, body in kept.items():
        target = DEST / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(body)
    for path in removed:
        (DEST / path).unlink(missing_ok=True)

    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    manifest = {"client": client_version(rcc), "rcc": sha(raw), "files": hashes}
    MANIFEST.write_text(json.dumps(manifest, indent=1) + "\n")

    print(f"{rcc}: {len(files)} files, kept {len(kept)} → {DEST}")
    for label, paths in (("added", added), ("changed", changed), ("removed", removed)):
        if paths:
            print(f"{label}: {', '.join(paths)}")
    if unmatched:
        print(f"WARNING: not in this RCC (renamed or dropped by the client?): {', '.join(unmatched)}")
        sys.exit(1)


if __name__ == "__main__":
    main()
